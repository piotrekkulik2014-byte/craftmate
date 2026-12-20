// RUCH jak prawdziwy gracz: dokładny pathfinding, sprint, pływanie, drzwi (otwiera, przechodzi, zamyka),
// zapamiętane szlaki, wyjście tą samą drogą (okruszki). Domyślnie NIE kopie i NIE stawia (nie niszczy budowli,
// nie robi dziur). Kopanie tylko gdy zadanie ma zgodę (opts.dig), nigdy w dół pod siebie i nigdy bloków chronionych.
'use strict'
const { Movements, goals } = require('mineflayer-pathfinder')
const U = require('./util')
const { Vec3 } = U

// NIEBEZPIECZNE BLOKI – jedna lista dla całego bota. Wartość = jak bardzo boli „na dłuższą metę” (koszt przejścia).
// Śmiertelne (lawa, ogień) – nigdy. Reszta – omijaj; gdy to jedyna droga (np. ucieczka), idź tędy, gdzie boli najmniej.
const DANGER = { lava: Infinity, fire: Infinity, soul_fire: Infinity, campfire: 60, soul_campfire: 60, magma_block: 40, cactus: 40, powder_snow: 30, wither_rose: 30, sweet_berry_bush: 25, pointed_dripstone: 20, cobweb: 15 }
// miękkie i bezpieczne do zniszczenia ręką: lepiej je usunąć niż przez nie przechodzić
const BREAKABLE_DANGER_RE = /^(sweet_berry_bush|cobweb|wither_rose)$/
const SCAFFOLD_RE = /^(dirt|coarse_dirt|cobblestone|cobbled_deepslate|netherrack|andesite|diorite|granite|tuff)$/

function createMove (bot, world, sharedTick) {
  const reg = bot.registry
  // 3.4.0: stany bloku lawy (wszystkie poziomy) – do taniego sprawdzania „lawa obok” przy każdym kroku pathfindera
  const lavaStates = reg.blocksByName.lava ? new Set(Array.from({ length: reg.blocksByName.lava.maxStateId - reg.blocksByName.lava.minStateId + 1 }, (_, i) => reg.blocksByName.lava.minStateId + i)) : null
  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  const doorIds = new Set(Object.values(reg.blocksByName).filter(b => world.isOpenableDoor(b.name)).map(b => b.id))

  // Drzwi: pathfinder z biblioteki umie tylko furtki. Tu: otwarte drzwi = przejście; zamknięte = „otwórz i przejdź”
  // (dolna połowa do otwarcia, górna nie blokuje). Żelaznych nie rusza.
  // NAJPIERW ZNISZCZ, POTEM IDŹ: krzak malin / pajęczyna / róża witherowa na drodze to dla pathfindera blok „do wykopania”,
  // więc niszczy go (ręką, w ułamku sekundy) ZANIM wejdzie na to pole – a nie wchodzi, obrywa i dopiero wtedy niszczy.
  const preclear = (b) => !!b && b.name && BREAKABLE_DANGER_RE.test(b.name) && U.flag('preclear') && !(b.position && world.isProtected(b.position, b.name))
  const breakableDanger = new Set(Object.values(reg.blocksByName).filter(b => BREAKABLE_DANGER_RE.test(b.name)).map(b => b.id))
  const Block = require('prismarine-block')(reg)
  // 3.4 (wydajność): szukanie drogi pyta o tysiące bloków na sekundę. bot.blockAt budował za każdym razem pełny blok
  // (biom, światło, dane bloku) – to był główny koszt CPU w ruchu (~80% rdzenia przy długiej trasie). Teraz: numer stanu
  // prosto z chunka + gotowy szablon dla każdego stanu (nazwa, kształt, cechy dla pathfindera liczone raz).
  //
  // Ostatni chunk z rzędu (sąsiednie pola trasy leżą zwykle w tym samym) – bez szukania w mapie świata za każdym razem
  let lastW = null, lastCx = 0, lastCz = 0, lastCol = null
  const dropCol = () => { lastW = null; lastCol = null }
  bot.on('chunkColumnLoad', dropCol); bot.on('chunkColumnUnload', dropCol)
  const stateAt = (x, y, z) => {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16)
    let col
    if (lastW === bot.world && cx === lastCx && cz === lastCz) col = lastCol
    else { col = bot.world.getColumn?.(cx, cz); if (col) { lastW = bot.world; lastCx = cx; lastCz = cz; lastCol = col } } // brak chunka nie jest zapamiętywany
    if (!col || !col.getBlockStateId) return null
    if (col.minY != null && (y < col.minY || y >= col.minY + col.worldHeight)) return 0 // poza światem = powietrze (tak samo jak w bibliotece)
    return col.getBlockStateId({ x: x & 15, y, z: z & 15 })
  }
  // klucz pola dla istot: x i z względem bota (±2048), y świata (±2048) – mieści się w zwykłej liczbie
  const entKey = (x, y, z) => (x < -2048 || x >= 2048 || z < -2048 || z >= 2048 || y < -2048 || y >= 2048) ? null : ((x + 2048) * 4096 + (z + 2048)) * 4096 + (y + 2048)
  const noBlock = (dy) => ({ replaceable: false, canFall: false, safe: false, physical: false, liquid: false, climbable: false, height: dy, openable: false })
  class BotMoves extends Movements {
    // cechy jednego stanu bloku dla tego zestawu ruchów (listy blocksToAvoid itd. są ustawione w mk() przed pierwszą trasą)
    _tpl (sid) {
      const cache = this._tpls || (this._tpls = new Map())
      let t = cache.get(sid)
      if (t) return t
      const b = Block.fromStateId(sid, 0)
      const climbable = this.climbables.has(b.type)
      const physical = b.boundingBox === 'block' && !this.fences.has(b.type)
      let top = 0
      for (const shape of b.shapes) top = Math.max(top, shape[4])
      t = {
        proto: b, top, climbable, physical,
        safe: (b.boundingBox === 'empty' || climbable || this.carpets.has(b.type)) && !this.blocksToAvoid.has(b.type),
        replaceable: this.replaceables.has(b.type) && !physical,
        liquid: this.liquids.has(b.type),
        canFall: this.gravityBlocks.has(b.type),
        openable: this.openable.has(b.type),
        door: doorIds.has(b.type) ? b.getProperties() : null,
        danger: breakableDanger.has(b.type)
      }
      cache.set(sid, t)
      return t
    }
    getBlock (pos, dx, dy, dz) {
      if (!pos) return noBlock(dy)
      const x = pos.x + dx, y = pos.y + dy, z = pos.z + dz
      const sid = stateAt(x, y, z)
      if (sid == null) return noBlock(dy)
      const t = this._tpl(sid)
      const b = Object.create(t.proto) // nazwa, typ, kształty, getProperties(), digTime() – ze wspólnego szablonu
      b.position = new Vec3(x, y, z)
      b.climbable = t.climbable; b.safe = t.safe; b.physical = t.physical; b.replaceable = t.replaceable
      b.liquid = t.liquid; b.canFall = t.canFall; b.openable = t.openable; b.height = y + t.top
      if (t.door) {
        const pr = t.door
        if (pr.open === true || pr.open === 'true') { b.safe = true; b.physical = false; b.openable = false } else if (pr.half === 'upper') { b.safe = true; b.physical = false } else { b.openable = true }
      }
      if (this.walkOnly && b.openable) b.openable = false
      if (t.danger && preclear(b)) b.safe = false // nie przechodzi przez to – usuwa
      return b
    }
    // istoty na drodze: biblioteka składała tekst „x,y,z” dla każdego sprawdzanego kroku (kilka razy na krok).
    // Teraz liczba z pozycji względem bota (istoty są zawsze blisko) – ten sam wynik, bez tworzenia napisów.
    updateCollisionIndex () {
      super.updateCollisionIndex()
      const me = this.bot.entity && this.bot.entity.position
      const base = this._entBase = me ? { x: Math.floor(me.x), z: Math.floor(me.z) } : { x: 0, z: 0 }
      const idx = this._entIdx = new Map()
      for (const k in this.entityIntersections) {
        const [x, y, z] = k.split(',').map(Number)
        const key = entKey(x - base.x, y, z - base.z)
        if (key != null) idx.set(key, this.entityIntersections[k])
      }
    }
    clearCollisionIndex () { super.clearCollisionIndex(); this._entIdx = null }
    getNumEntitiesAt (pos, dx, dy, dz) {
      if (this.allowEntityDetection === false || !pos) return 0
      const idx = this._entIdx
      if (!idx) return super.getNumEntitiesAt(pos, dx, dy, dz)
      if (!idx.size) return 0
      const key = entKey(pos.x + dx - this._entBase.x, pos.y + dy, pos.z + dz - this._entBase.z)
      return key == null ? super.getNumEntitiesAt(pos, dx, dy, dz) : idx.get(key) ?? 0
    }
    safeToBreak (block) { return !this.walkOnly && (preclear(block) || super.safeToBreak(block)) }
    // PRZEJŚCIE PO SKOSIE: biblioteka puszcza ruch po przekątnej, gdy wolna jest tylko JEDNA strona – ciało (0,6 bloku)
    // zahacza wtedy o róg bloku na wysokości głowy/stóp i bot staje. Po skosie tylko, gdy obie strony są wolne.
    getMoveDiagonal (node, dir, neighbors) {
      if (U.flag('stuckfix')) {
        const y = this.getBlock(node, dir.x, 0, dir.z).physical ? 1 : 0
        for (const [dx, dz] of [[dir.x, 0], [0, dir.z]]) for (const dy of [y, y + 1]) { const b = this.getBlock(node, dx, dy, dz); if (b && b.physical) return }
      }
      return super.getMoveDiagonal(node, dir, neighbors)
    }
  }
  const mk = (o) => {
    const m = new BotMoves(bot)
    m.canOpenDoors = true
    m.allowParkour = false
    m.allowFreeMotion = false
    // 3.3 (nadzór): sprint na długich trasach zjadał resztę głodu – przy głodzie < 12 chodzi (ucieczka i tak sprintuje osobno)
    Object.defineProperty(m, 'allowSprinting', { get: () => !(bot.food < 12), set: () => {}, configurable: true })
    m.digCost = 12 // kopanie terenu bardzo drogie -> obchodzi, wchodzi drzwiami
    m.placeCost = 4
    m.maxDropDown = 3
    m.getMoveDown = () => {} // NIGDY nie kopie się pionowo w dół
    // chronione (budowle, rzeczy właściciela) nie do rozkopania nawet „po drodze” – koszt praktycznie nieskończony
    m.exclusionAreasBreak.push((b) => (b && b.position && world.isProtected(b.position, b.name)) ? 1e6 : 0)
    // śmiertelne: zakaz; reszta: koszt (pathfinder obejdzie, a gdy nie ma innej drogi – wybierze najmniej bolesną)
    m.blocksToAvoid.delete(reg.blocksByName.cobweb && reg.blocksByName.cobweb.id)
    for (const [n, cost] of Object.entries(DANGER)) { const b = reg.blocksByName[n]; if (b && cost === Infinity) m.blocksToAvoid.add(b.id) }
    // (sprawdzane przy każdym kroku, więc przełączenie algorytmów w zakładce „Alfa” działa od razu; 2.1 = praktycznie zakaz)
    m.exclusionAreasStep.push((b) => { const c = b && DANGER[b.name]; if (c && c !== Infinity && bot.health <= 6) return 1e6; return !c || c === Infinity || preclear(b) ? 0 : (U.flag('danger') ? c : 1e6) }) // 3.3: mało HP = omijaj zawsze (bot zginął w krzaku jagód)
    // 3.4.0: krok tuż przy lawie (bok bloku na wysokości stóp albo głowy) – ciało ma 0,6 bloku i zahacza o lawę obok,
    // a bot na brzegu jeziora lawy ginął, stojąc „na powietrzu”. Drogo, ale nie zakaz (czasem to jedyne wyjście).
    if (lavaStates) m.exclusionAreasStep.push((b) => {
      if (!b || !b.position) return 0
      const { x, y, z } = b.position
      for (const [dx, dz] of SIDES) for (let dy = 0; dy <= 1; dy++) if (lavaStates.has(stateAt(x + dx, y + dy, z + dz))) return 25
      return 0
    })
    // „nie wchodź do domu”: środek budowli z zakazem jest dla pathfindera nie do przejścia
    m.exclusionAreasStep.push((b) => !b || !b.position ? 0 : world.noEnterAt(b.position) ? 1e6 : 0)
    // rusztowanie po drodze: ziemia (i kamienie), NIGDY deski – deski to materiał domu (wstawione w ścianę/podłogę
    // wyglądały jak dom, a sprzątanie robiło potem dziury) i rusztowanie od razu widać jako „nie budowla”
    m.scafoldingBlocks = Object.values(reg.itemsByName).filter(i => SCAFFOLD_RE.test(i.name)).map(i => i.id)
    // przy budowie: rusztowanie TYLKO poza obrysem domu (z okapem) – w środku i na ścianach nigdy
    m.exclusionAreasPlace.push((b) => { const z = M.noPlaceZone; if (!z || !b || !b.position) return 0; const p = b.position; return p.x >= z.min[0] && p.x <= z.max[0] && p.y >= z.min[1] && p.y <= z.max[1] && p.z >= z.min[2] && p.z <= z.max[2] ? 1e6 : 0 })
    Object.assign(m, o)
    return m
  }
  const M = {}
  // PRZYCZYNA „kupek drewna/ziemi w losowych miejscach”: pathfinder stawiał rusztowanie (deski, ziemia) po drodze,
  // a świat nie wiedział, że to bot – blok uchodził za cudzy i nikt go nie sprzątał. Teraz każdy blok postawiony
  // bez zapowiedzi (czyli przez pathfinder) jest blokiem roboczym bota i znika przy sprzątaniu po zadaniu.
  if (bot.placeBlock && !bot.placeBlock.__tracked) {
    const orig = bot.placeBlock.bind(bot)
    const wrapped = async (ref, face, ...rest) => {
      try { const p = ref.position.plus(face); if (U.flag('tidy') && !world.isExpected(p)) world.expect(p, 'rusztowanie po drodze', 'temp') } catch (e) {}
      return orig(ref, face, ...rest)
    }
    wrapped.__tracked = true
    bot.placeBlock = wrapped
  }
  M.moves = {
    safe: mk({ canDig: false, allow1by1towers: false }), // domyślny: bez kopania i stawiania
    walk: mk({ walkOnly: true, canDig: false, canOpenDoors: false, scafoldingBlocks: [], allow1by1towers: false }),
    work: mk({ canDig: true, allow1by1towers: true }) // tylko gdy zadanie ma zgodę
  }
  bot.pathfinder.thinkTimeout = 10000
  // 3.4: najwyżej 15 ms szukania drogi na tick (było 35 ms = do 70% rdzenia i zacięcia ~50 ms przy każdej trudnej trasie).
  // Sprawdzanie bloków jest teraz ~2–3× szybsze, więc trasa liczy się mniej więcej tak samo szybko jak wcześniej.
  bot.pathfinder.tickTimeout = 15
  M.state = { moving: false, target: null, why: null }

  // ---------- pływanie: sprint w wodzie, bezczynnie utrzymuj się na powierzchni ----------
  const onTick = (headName) => {
    const e = bot.entity; if (!e) return
    const inWater = e.isInWater || (headName === undefined ? bot.blockAt(e.position.offset(0, 1, 0))?.name : headName) === 'water'
    if (inWater) {
      if (bot.getControlState('forward')) bot.setControlState('sprint', true)
      if (!bot.pathfinder.isMoving() && !M.diving) bot.setControlState('jump', true)
      M._swim = true
    } else if (M._swim) { M._swim = false; if (!bot.pathfinder.isMoving()) bot.setControlState('jump', false) }
  }
  M.physics = onTick
  if (!sharedTick) bot.on('physicsTick', onTick)

  // ---------- zamykanie drzwi za sobą ----------
  let afterOpen
  const doorWatch = new Map() // klucz -> {closedSeen, openedByMe, t, pos}
  // drzwi otwarte przez bota (także przez pathfinder) – zapamiętaj, żeby na pewno zamknąć za sobą
  if (bot.activateBlock && !bot.activateBlock.__doors) {
    const origA = bot.activateBlock.bind(bot)
    const wa = async (b, ...rest) => {
      try { if (b && doorIds.has(b.type)) { const pr = b.getProperties(); const base = pr.half === 'upper' ? b.position.offset(0, -1, 0) : b.position; if (!pr.open) doorWatch.set(U.key(base), { pos: base, t: Date.now(), closedSeen: true, openedByMe: true, byMe: true }) } } catch (e) {}
      if (sharedTick && doorWatch.size && !afterOpen) {
        afterOpen = setTimeout(() => { afterOpen = null; M.doors(Date.now()) }, doorInterval)
      }
      return origA(b, ...rest)
    }
    wa.__doors = true; bot.activateBlock = wa
  }
  let doorOrigin, nearbyDoors, nextCheck = 0
  const invalidateDoors = () => { doorOrigin = null }
  const forgetDoors = world.onBlockChanged?.(p => {
    if (doorOrigin && p.distanceTo(doorOrigin) <= 5) invalidateDoors()
  })
  bot.on('chunkColumnLoad', invalidateDoors)
  // 3.4.0 (#20): drzwi otwarte przez bota, a już za zasięgiem ręki (odbiegł, jadł w marszu, ręce zajęte) – nie znikają
  // po 20 s z pamięci, tylko czekają tu, aż bot będzie wolny; wtedy wraca je zamknąć (routineStep w core.js)
  M.missedDoors = new Map() // klucz -> {pos, t}
  function checkDoors () {
    if (!bot.entity) return
    const me = bot.entity.position
    if (!doorOrigin || !me.equals(doorOrigin) || Date.now() >= nextCheck) {
      nearbyDoors = bot.findBlocks({ matching: [...doorIds], maxDistance: 3, count: 6 })
      doorOrigin = me.clone()
      nextCheck = Date.now() + (nearbyDoors.length ? 3000 : 15000)
    }
    for (const p of nearbyDoors) {
      const bl = bot.blockAt(p); if (!bl) continue
      const pr = bl.getProperties(); if (pr.half === 'upper') continue
      const k = U.key(p); const w = doorWatch.get(k) || { pos: p, t: Date.now() }
      w.t = Date.now()
      if (!pr.open) { w.closedSeen = true; w.openedByMe = false; w.byMe = false } else if (w.closedSeen && (w.byMe || !ownerNear(p, 3))) w.openedByMe = true
      doorWatch.set(k, w)
    }
    for (const [k, w] of doorWatch) {
      const d = w.pos.offset(0.5, 0, 0.5).distanceTo(me)
      const bl = bot.blockAt(w.pos)
      if (!bl || !doorIds.has(bl.type) || !bl.getProperties().open) { doorWatch.delete(k); M.missedDoors.delete(k); continue }
      if (w.openedByMe && !M.noClose && d >= 4.4) { doorWatch.delete(k); M.missedDoors.set(k, { pos: w.pos, t: Date.now() }); continue }
      if (Date.now() - w.t > 20000) { doorWatch.delete(k); continue }
      if (!w.openedByMe || M.noClose || M.handsBusy) continue
      // zamknij, gdy już przeszedł (nie stoi w drzwiach), a jeszcze sięga ręką; nie zamykaj komuś przed nosem (ktoś w progu)
      if (d > (U.flag('doors') ? 1.4 : 1.8) && d < 4.4 && !ownerNear(w.pos, U.flag('doors') ? 0.9 : 1.5)) {
        const close = () => bot.activateBlock(bl)
        const work = M.closeDoor ? M.closeDoor(close) : close()
        if (work) { doorWatch.delete(k); M.missedDoors.delete(k); work.catch(() => {}) }
      }
    }
  }
  const doorInterval = U.flag('doors') ? 150 : 300
  let nextDoorTick = 0
  M.doors = now => {
    if (now < nextDoorTick) return
    nextDoorTick = now + doorInterval
    if (!doorWatch.size && doorOrigin && bot.entity?.position.equals(doorOrigin) && now < nextCheck) return
    if (M.prof) M.prof.measure('Drzwi', checkDoors)
    else checkDoors()
  }
  const doorTimer = sharedTick ? null : setInterval(checkDoors, doorInterval)
  const ownerNear = (p, r) => Object.values(bot.players).some(pl => pl.entity && pl.username !== bot.username && pl.entity.position.distanceTo(p.offset(0.5, 0, 0.5)) < r)

  // ---------- CIAŁO 2 bloki wysokości: jedna miara „czy się tu zmieszczę” dla całego bota ----------
  const SOFT_RE = /_leaves$|^(short_grass|tall_grass|fern|large_fern|vine|snow|dead_bush|sweet_berry_bush|cobweb)$/
  const BAD_RE = new RegExp('^(' + Object.keys(DANGER).join('|') + ')$')
  const free = (b) => !!b && b.boundingBox === 'empty' && !BAD_RE.test(b.name) && !/water/.test(b.name)
  /** Czy bot (stopy + głowa) zmieści się w p i ma tam bezpieczne podłoże? */
  M.fits = (p) => {
    p = U.v(p).floored()
    const floor = bot.blockAt(p.offset(0, -1, 0)), feet = bot.blockAt(p), head = bot.blockAt(p.offset(0, 1, 0))
    return !!floor && floor.boundingBox === 'block' && !BAD_RE.test(floor.name) && free(feet) && free(head)
  }
  /** Ile „boli” stanie w p (stopy + głowa): 0 = bezpiecznie, Infinity = śmiertelne. */
  M.danger = (p) => {
    p = U.v(p).floored()
    let d = 0
    for (const c of [p, p.offset(0, 1, 0)]) { const b = bot.blockAt(c); if (b && DANGER[b.name]) d = Math.max(d, DANGER[b.name]) }
    const floor = bot.blockAt(p.offset(0, -1, 0)); if (floor && (floor.name === 'magma_block' || floor.name === 'campfire')) d = Math.max(d, DANGER[floor.name])
    return d
  }
  M.DANGER = DANGER
  /** Najpierw usuń: krzaki malin, pajęczyny, róże witherowe przy ciele (nie chronione) – zamiast przez nie iść. */
  M.clearDanger = async (sig, r) => {
    const me = bot.entity.position.floored(); let n = 0
    for (let dx = -(r || 1); dx <= (r || 1); dx++) for (let dz = -(r || 1); dz <= (r || 1); dz++) for (const dy of [0, 1]) {
      if (sig && sig.aborted) return n
      const b = bot.blockAt(me.offset(dx, dy, dz))
      if (b && BREAKABLE_DANGER_RE.test(b.name) && !world.isProtected(b.position, b.name)) { try { await bot.dig(b, true); n++ } catch (e) {} }
    }
    return n
  }

  /** Co blokuje przejście do p: lista bloków na wysokości stóp/głowy (i nad głową przy wskakiwaniu). */
  M.blockers = (p, jump) => {
    p = U.v(p).floored()
    const cells = [p, p.offset(0, 1, 0)].concat(jump ? [bot.entity.position.floored().offset(0, 2, 0)] : [])
    return cells.map(c => bot.blockAt(c)).filter(b => b && !free(b))
  }

  /**
   * Odklinuj się jak gracz – patrząc, gdzie ciało się zmieści (stopy + głowa + podłoże), a nie na ślepo:
   * krok obok / wskoczenie o blok (wolne nad głową) / zejście o blok; gdy wszędzie ciasno – wykop miękkie
   * (liście, trawa, śnieg, pajęczyna) na wysokości stóp lub głowy, nigdy budowli.
   */
  M.unstuck = async (sig) => {
    if (bot.isSleeping) { await bot.wake().catch(() => {}); await U.sleep(400) }
    if (!U.flag('body')) return unstuck20(sig)
    bot.pathfinder.setGoal(null)
    const me = bot.entity.position.floored()
    const p0 = bot.entity.position.clone()
    const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
    const walk = async (target, jump) => {
      await bot.lookAt(target.offset(0.5, 1.6, 0.5), true).catch(() => {})
      bot.setControlState('forward', true); if (jump) bot.setControlState('jump', true)
      await U.sleep(jump ? 550 : 450); bot.clearControlStates(); await U.sleep(150)
      return bot.entity.position.distanceTo(p0) > 0.8
    }
    // własna głowa w czymś miękkim (np. liście nad głową w 1-blokowej szczelinie) – najpierw to
    const myHead = bot.blockAt(me.offset(0, 1, 0))
    if (myHead && !free(myHead) && SOFT_RE.test(myHead.name) && !world.isProtected(myHead.position, myHead.name)) await bot.dig(myHead, true).catch(() => {})
    const headroom = free(bot.blockAt(me.offset(0, 2, 0)))
    for (const [dx, dz] of DIRS) { // 1) krok obok, 2) wskoczenie o blok, 3) zejście o blok
      if (sig && sig.aborted) return false
      const t = me.offset(dx, 0, dz)
      if (M.fits(t) && await walk(t, false)) return true
      if (headroom && M.fits(t.offset(0, 1, 0)) && await walk(t.offset(0, 1, 0), true)) return true
      if (M.fits(t.offset(0, -1, 0)) && free(bot.blockAt(t.offset(0, 1, 0))) && await walk(t.offset(0, -1, 0), false)) return true
    }
    for (const [dx, dz] of DIRS.slice(0, 4)) { // wszędzie ciasno: wykop miękkie przeszkody (stopy + głowa)
      if (sig && sig.aborted) return false
      const t = me.offset(dx, 0, dz)
      const bl = M.blockers(t, false)
      if (!bl.length || !bl.every(b => SOFT_RE.test(b.name) && !world.isProtected(b.position, b.name))) continue
      const floor = bot.blockAt(t.offset(0, -1, 0)); if (!floor || floor.boundingBox !== 'block') continue
      for (const b of bl) await bot.dig(b, true).catch(() => {})
      if (await walk(t, false)) return true
    }
    return false
  }

  /**
   * ZAWIESZENIE: bot stoi, choć ma iść. Patrzy w stronę celu i sprawdza pola przed sobą (prosto i oba skosy,
   * stopy + głowa): co jest fizycznym blokiem, który można bezpiecznie zdjąć (natura/miękkie, nie budowla,
   * nie cudze), to niszczy. Robi też zdjęcie oczami (wtyczka widok → widok/zawieszenie.png) do analizy.
   */
  const NATURAL_RE = /_leaves$|^(short_grass|tall_grass|fern|large_fern|vine|snow|dead_bush|sweet_berry_bush|cobweb|dirt|coarse_dirt|grass_block|podzol|mycelium|rooted_dirt|sand|red_sand|gravel|clay|moss_block|.*_log|.*_stem|bamboo|sugar_cane|mushroom_stem|brown_mushroom_block|red_mushroom_block)$/
  M.clearBlocker = async (sig, goal) => {
    const e = bot.entity; if (!e) return false
    const me = e.position.floored()
    let dx = 0, dz = 0
    if (goal && goal.x != null && goal.z != null) { dx = goal.x - e.position.x; dz = goal.z - e.position.z } else { dx = -Math.sin(e.yaw); dz = -Math.cos(e.yaw) }
    const len = Math.hypot(dx, dz); if (len < 0.5) return false
    const sx = Math.abs(dx / len) > 0.38 ? Math.sign(dx) : 0, sz = Math.abs(dz / len) > 0.38 ? Math.sign(dz) : 0
    const cols = [[sx, sz]]; if (sx && sz) cols.push([sx, 0], [0, sz])
    const found = []
    for (const [cx, cz] of cols) for (const dy of [0, 1]) {
      const b = bot.blockAt(me.offset(cx, dy, cz))
      if (b && b.boundingBox === 'block' && NATURAL_RE.test(b.name) && !world.isProtected(b.position, b.name) && !world.buildingAt(b.position, 0)) found.push(b)
    }
    bot.emit('claude_stuck', { pos: U.arr(me), blocks: found.map(b => b.name + ' ' + U.fmt(b.position)) })
    if (!found.length) return false
    U.log('zawieszenie: usuwam ' + found.map(b => b.name).join(', ') + ' z drogi')
    for (const b of found) { if (sig && sig.aborted) return false; const t = bot.pathfinder.bestHarvestTool(b); if (t) await bot.equip(t, 'hand').catch(() => {}); world.expect(b.position, 'blokowało drogę'); await bot.dig(b, true).catch(() => {}) }
    return true
  }

  // algorytmy 2.0 (zakładka „Alfa”): stare odklinowanie na ślepo – do porównania
  async function unstuck20 (sig) {
    const tries = [['jump', 'forward'], ['back', 'jump'], ['left', 'jump'], ['right', 'jump']]
    const p0 = bot.entity.position.clone()
    for (const t of tries) {
      if (sig && sig.aborted) break
      bot.pathfinder.setGoal(null)
      for (const k of t) bot.setControlState(k, true)
      await U.sleep(450); bot.clearControlStates(); await U.sleep(150)
      if (bot.entity.position.distanceTo(p0) > 1.2) return true
    }
    const head = bot.blockAt(bot.entity.position.offset(0, 1, 0))
    if (head && SOFT_RE.test(head.name) && !world.isProtected(head.position, head.name)) { await bot.dig(head, true).catch(() => {}); return true }
    return false
  }

  async function pf (sig, goal, moves, o) {
    o = o || {}
    if (bot.isSleeping) { await bot.wake().catch(() => {}); await U.sleep(400) } // najpierw wstań z łóżka
    bot.pathfinder.setMovements(moves || M.moves.safe)
    let last = bot.entity.position.clone(); let lastMove = Date.now(); let why = null
    const watch = setInterval(() => {
      if (sig && sig.aborted) { why = 'abort'; bot.pathfinder.setGoal(null); return }
      const p = bot.entity.position
      if (p.distanceTo(last) > 0.4) { last = p.clone(); lastMove = Date.now() } else if (Date.now() - lastMove > (o.stuckMs || 9000)) {
        why = 'utknąłem'; bot.pathfinder.setGoal(null)
      }
      if (o.maxMs && Date.now() - t0 > o.maxMs) { why = 'za długo idę'; bot.pathfinder.setGoal(null) }
    }, 250)
    const t0 = Date.now()
    try {
      await bot.pathfinder.goto(goal)
    } catch (e) {
      if (why === 'abort') throw new U.Abort(sig.why)
      if (!why) why = e.name === 'NoPath' ? 'nie widzę drogi' : e.name === 'Timeout' ? 'nie wymyśliłem drogi na czas' : (e.message || 'przerwane')
    } finally { clearInterval(watch); bot.clearControlStates() }
    if (sig && sig.aborted) throw new U.Abort(sig.why)
    const at = goal.isEnd(bot.entity.position.floored())
    if (!at && why === 'utknąłem' && !o.retried && moves !== M.moves.walk) { // zaciął się: zobacz, co blokuje, usuń to albo odklinuj się i spróbuj jeszcze raz
      if ((U.flag('stuckfix') && await M.clearBlocker(sig, goal)) || await M.unstuck(sig)) return pf(sig, goal, moves, Object.assign({}, o, { retried: true }))
    }
    return at ? { ok: true } : { ok: false, why: why || 'nie doszedłem' }
  }
  M.pf = async (sig, goal, moves, o) => {
    const hands = moves === M.moves.safe && !M.handsBusy && M.walkHands?.()
    if (hands) {
      // Pathfinder używa nóg i głowy, ale na tej trasie nie otwiera drzwi, nie kopie i nie stawia.
      // Przed każdą następną akcją ręce muszą wrócić do głównego zadania.
      const stop = U.signal()
      let work
      M.handsBusy = hands.kind
      const watch = setInterval(() => {
        if (sig?.aborted || work || !bot.pathfinder.isMoving()) return
        work = Promise.resolve().then(() => (M.runWalkHands?.(hands, stop) || hands.run(stop))).catch(e => { if (!e.abort) U.log('ręce w marszu: ' + e.message) })
      }, 100)
      let r
      try {
        r = await pf(sig, goal, M.moves.walk, o)
      } finally {
        clearInterval(watch)
        stop.abort('koniec marszu')
        try { await work } finally { M.handsBusy = null }
      }
      if (r.ok) return r
      U.check(sig)
    }
    return pf(sig, goal, moves, o)
  }
  const PF = (...a) => M.pf(...a) // przez właściwość (testy/wtyczki mogą podmienić)

  const near = (T, range) => (p) => p.distanceTo(T) <= range + 0.5
  const goalFor = (T, range) => range <= 0 ? new goals.GoalBlock(T.x, T.y, T.z) : new goals.GoalNear(T.x, T.y, T.z, range)

  /** Wyjście z jaskini/budynku tą samą drogą, którą bot wszedł (okruszki od ostatniego miejsca pod gołym niebem). */
  async function exitByCrumbs (sig) {
    const cr = world.crumbs()
    if (cr.length < 3) return false
    const back = cr.slice().reverse()
    for (let i = 1; i < back.length; i += 2) {
      U.check(sig)
      const p = U.v(back[i])
      if (p.distanceTo(bot.entity.position) < 2) continue
      const r = await PF(sig, new goals.GoalNear(p.x, p.y, p.z, 1), M.moves.safe, { maxMs: 20000 })
      if (!r.ok) return false
    }
    return true
  }

  // Przejścia bez otwierania drzwi, kopania i stawiania bloków.
  const walkable = (p) => M.fits(p) && !M.danger(p) && !world.buildingAt(p, 0)?.noEnter
  const canStep = (from, to) => {
    if (!walkable(to)) return false
    const dy = to.y - from.y
    if (!dy) return true
    return free(bot.blockAt((dy > 0 ? from : to).offset(0, 2, 0)))
  }
  const stepsFrom = (start, allow, end) => {
    const queue = [{ p: start, parent: null, depth: 0 }]
    const seen = new Set([U.key(start)])
    for (let i = 0; i < queue.length && i < 700; i++) {
      const current = queue[i]
      if (end && current.p.equals(end)) break
      for (const [x, z] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        for (const y of [0, 1, -1]) {
          const p = current.p.offset(x, y, z)
          const key = U.key(p)
          if (seen.has(key) || !canStep(current.p, p) || !allow(current, p)) continue
          seen.add(key)
          queue.push({ p, parent: current, depth: current.depth + 1 })
        }
      }
    }
    return queue
  }
  const routeTo = (end) => {
    const path = []
    for (let node = end; node?.parent; node = node.parent) path.push(node.p)
    return path.reverse()
  }
  M.localRoute = (start, end) => {
    if (!walkable(start) || !walkable(end) || start.distanceTo(end) > 16) return null
    const queue = stepsFrom(start, (current, p) => p.distanceTo(start) <= 18, end)
    const goal = queue.find(node => node.p.equals(end))
    return goal ? routeTo(goal) : null
  }

  const clearance = (p, threats) => Math.min(...threats.map(e => p.offset(0.5, 0, 0.5).distanceTo(e.position)))
  const canRetreatStep = (from, to, threats) => threats.every(e => {
    const before = from.offset(0.5, 0, 0.5).distanceTo(e.position)
    const after = to.offset(0.5, 0, 0.5).distanceTo(e.position)
    const radius = e.name === 'creeper' ? 6 : 3
    return after >= Math.min(before, radius) - (before < radius ? 0.1 : 0)
  })
  M.retreatRoute = (start, threats) => {
    if (!walkable(start) || !threats.length) return null
    const nodes = stepsFrom(start, (current, p) => current.depth < 8 && canRetreatStep(current.p, p, threats))
    let best = null
    const minimum = clearance(start, threats) + 1
    for (const node of nodes) {
      const distance = clearance(node.p, threats)
      if (distance < minimum) continue
      const score = distance - node.depth * 0.25
      if (!best || score > best.score) best = { node, score }
    }
    return best ? routeTo(best.node) : null
  }
  M.retreatFromGroup = (sig, threats) => walkLocal(sig, null, threats)

  async function walkLocal (sig, target, threats) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let previous = bot.entity.position.floored()
      const path = threats ? M.retreatRoute(previous, threats()) : M.localRoute(previous, target)
      if (!path) return false
      const destination = path.at(-1) || previous
      const canProceed = p => canStep(previous, p) && (!threats || canRetreatStep(previous, p, threats()))
      const remaining = new Set([previous, ...path].flatMap(p => [-1, 0, 1, 2].map(y => U.key(p.offset(0, y, 0)))))
      let changed = false
      const unsubscribe = world.onBlockChanged(p => { if (remaining.has(U.key(p))) changed = true })
      const hands = !threats && M.walkHands?.()
      const handSignal = U.signal()
      let work
      try {
        for (const p of path) {
          U.check(sig)
          if (changed || !canProceed(p)) { changed = true; break }
          const center = p.offset(0.5, 0, 0.5)
          const deadline = Date.now() + 1800
          while (bot.entity.position.distanceTo(center) > 0.24 && Date.now() < deadline && !changed) {
            U.check(sig)
            if (!canProceed(p)) { changed = true; break }
            await bot.lookAt(new Vec3(center.x, bot.entity.position.y + 1.62, center.z), true)
            U.check(sig)
            bot.setControlState('jump', p.y > previous.y && bot.entity.position.y < p.y)
            bot.setControlState('forward', true)
            if (threats) bot.setControlState('sprint', true)
            if (hands && !work && !M.handsBusy) {
              M.handsBusy = hands.kind
              work = Promise.resolve().then(() => (M.runWalkHands?.(hands, handSignal) || hands.run(handSignal))).catch(err => { if (!err.abort) U.log('ręce w marszu: ' + err.message) })
            }
            await U.wait(sig, 50)
          }
          if (changed || bot.entity.position.distanceTo(center) > 0.24) break
          for (const y of [-1, 0, 1, 2]) remaining.delete(U.key(previous.offset(0, y, 0)))
          previous = p
        }
      } finally {
        bot.setControlState('forward', false)
        bot.setControlState('jump', false)
        if (threats) bot.setControlState('sprint', false)
        unsubscribe()
        handSignal.abort('koniec marszu')
        if (work) { try { await work } finally { M.handsBusy = null } }
      }
      U.check(sig)
      if (bot.entity.position.floored().equals(destination)) return true
      if (!changed) return false
    }
    return false
  }

  /** Przejście przez drzwi budowli: podejdź, otwórz, przejdź, zamknij. */
  async function viaDoor (sig, b, wantInside) {
    for (const d of world.doorsOf(b).filter(x => x.entrance)) {
      const from = U.v(wantInside ? d.outside : d.inside), to = U.v(wantInside ? d.inside : d.outside)
      let r = await PF(sig, new goals.GoalNear(from.x, from.y, from.z, 1), M.moves.safe, { maxMs: 30000 })
      if (!r.ok) continue
      const door = bot.blockAt(U.v(d.pos))
      if (door && !door.getProperties().open) { await bot.activateBlock(door).catch(() => {}); await U.wait(sig, 250) }
      r = await PF(sig, new goals.GoalBlock(to.x, to.y, to.z), M.moves.safe, { maxMs: 8000 })
      if (r.ok) return true
    }
    return false
  }

  /**
   * Idź do celu. Kolejno: jestem? → wyjście okruszkami (z jaskini/domu) → szlak → zwykła droga (etapami, gdy daleko)
   * → przez drzwi budowli → (tylko z o.dig) droga z kopaniem. Zwraca {ok, why, tried[]}.
   */
  M.goto = async (sig, target, range, o) => {
    o = o || {}
    range = range == null ? 1 : range
    const T = U.v(target).floored()
    const tried = []
    const done = () => near(T, range)(bot.entity.position.floored())
    if (done()) return { ok: true, tried }
    if (o.walkOnly) {
      if (bot.isSleeping) return { ok: false, why: 'najpierw muszę wstać' }
      M.state = { moving: true, target: U.arr(T), why: o.why || null }
      try { return await pf(sig, goalFor(T, range), M.moves.walk, { maxMs: 90000 }) } finally {
        M.state = { moving: false, target: null, why: null }
      }
    }
    // kreatywny + komendy (zadanie właściciela): daleko = teleport zamiast marszu (i bez niszczenia po drodze)
    if (M.fastTravel && T.distanceTo(bot.entity.position) > 24 && await M.fastTravel(T).catch(() => false)) { tried.push('teleport'); if (done()) return { ok: true, tried } }
    M.state = { moving: true, target: U.arr(T), why: o.why || null }
    world.startTrail()
    try {
      const me = () => bot.entity.position
      // 1) wyjście tą samą drogą
      const hereB = world.buildingAt(me(), 0); const thereB = world.buildingAt(T, 0)
      if (!world.openSky(me()) && T.distanceTo(me()) > 12 && (!thereB || thereB !== hereB) && !(o.noCrumbs)) {
        if (await exitByCrumbs(sig)) tried.push('wyszedłem tą samą drogą'); else tried.push('okruszki zablokowane')
        if (done()) return { ok: true, tried }
      }
      // 2) zapamiętany szlak
      const tr = T.distanceTo(me()) > 20 && world.findTrail(me(), T)
      if (tr) {
        let ok = true
        for (let i = 1; i < tr.pts.length; i += 2) {
          U.check(sig)
          const p = U.v(tr.pts[i])
          const r = await PF(sig, new goals.GoalNear(p.x, p.y, p.z, 2), M.moves.safe, { maxMs: 25000 })
          if (!r.ok) { ok = false; break }
        }
        tried.push(ok ? 'szlakiem' : 'szlak zablokowany')
        if (done()) return { ok: true, tried }
      }
      // 3) zwykła droga (daleko = etapami po ~48 bloków, bo dalsze chunki nie są załadowane)
      for (let leg = 0; leg < 40; leg++) {
        U.check(sig)
        const d = Math.hypot(T.x - me().x, T.z - me().z)
        if (d <= 56) break
        const f = 48 / d
        const wx = Math.round(me().x + (T.x - me().x) * f), wz = Math.round(me().z + (T.z - me().z) * f)
        const r = await PF(sig, new goals.GoalNearXZ(wx, wz, 4), M.moves.safe, { maxMs: 60000 })
        if (!r.ok) { tried.push('etap: ' + r.why); break }
      }
      if (U.flag('kernel30') && !o.dig && !bot.isSleeping && !bot.entity.isInWater && !bot.pathfinder.isMoving() &&
        await walkLocal(sig, T)) return { ok: true, tried: tried.concat('trasa lokalna') }
      let r = await PF(sig, goalFor(T, range), M.moves.safe, { maxMs: o.maxMs || 90000 })
      if (r.ok) { tried.push('droga'); return { ok: true, tried } }
      tried.push('droga: ' + r.why)
      // 3.3 (nadzór): model podawał cele 14 bloków nad terenem (zła wysokość) i „idź” padało w sekundę. Brak drogi do punktu →
      // dojdź do tego miejsca na mapie (X/Z) i uznaj, jeśli jesteś najwyżej 3 bloki w pionie od celu.
      if (r.why === 'nie widzę drogi' && Math.hypot(T.x - me().x, T.z - me().z) > range + 1) {
        const rx = await PF(sig, new goals.GoalNearXZ(T.x, T.z, Math.max(range, 1)), M.moves.safe, { maxMs: 60000 })
        const dy = Math.abs(me().y - T.y)
        tried.push('do miejsca na mapie' + (rx.ok ? ` (różnica wysokości ${Math.round(dy)})` : ': ' + rx.why))
        if (rx.ok && dy <= 3) return { ok: true, tried }
        if (rx.ok) r = { ok: false, why: `doszedłem nad/pod cel – różnica wysokości ${Math.round(dy)} bloków` }
      }
      // 4) przez drzwi (do budowli albo z niej)
      const b = thereB || hereB
      if (b && (b.doors || []).length) {
        if (await viaDoor(sig, b, !!thereB && thereB !== hereB)) {
          r = await PF(sig, goalFor(T, range), M.moves.safe, { maxMs: 30000 })
          tried.push('przez drzwi' + (r.ok ? '' : ': ' + r.why))
          if (r.ok) return { ok: true, tried }
        }
      }
      // 5) z kopaniem/podbudową — tylko gdy zadanie ma na to zgodę
      if (o.dig) {
        r = await PF(sig, goalFor(T, range), M.moves.work, { maxMs: 120000 })
        tried.push('z kopaniem' + (r.ok ? '' : ': ' + r.why))
        if (r.ok) return { ok: true, tried }
      }
      return { ok: false, why: r.why, tried }
    } finally {
      world.endTrail(done())
      M.state = { moving: false, target: null, why: null }
    }
  }

  /** Idź za bytem (gracz/mob), dynamicznie. Kończy się dopiero przerwaniem sygnału. */
  M.follow = async (sig, entity, dist) => {
    bot.pathfinder.setMovements(M.moves.safe)
    bot.pathfinder.setGoal(new goals.GoalFollow(entity, dist || 3), true)
    try { while (true) { U.check(sig); if (!entity.isValid) break; await U.sleep(200) } } finally { bot.pathfinder.setGoal(null); bot.clearControlStates() }
  }

  M.stop = () => { try { bot.pathfinder.setGoal(null) } catch (e) {} bot.clearControlStates() }
  M.dispose = () => { clearTimeout(afterOpen); clearInterval(doorTimer); forgetDoors?.(); bot.off('chunkColumnLoad', invalidateDoors); bot.off('chunkColumnLoad', dropCol); bot.off('chunkColumnUnload', dropCol); bot.removeListener('physicsTick', onTick) }
  M.goals = goals
  return M
}

module.exports = { createMove, DANGER }
