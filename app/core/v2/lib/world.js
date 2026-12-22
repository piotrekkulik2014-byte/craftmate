// MODEL ŚWIATA — jedna baza wiedzy bota (zapis w claude-bridge/pamiec/):
//  • bloki bez patrzenia: każdy widziany chunk zapisany na dysku (chunki/<wymiar>/<cx>_<cz>.bin) z datą widzenia;
//    blockAt() = na żywo, gdy chunk załadowany; inaczej z pamięci (z polem seen — przed oparciem się sprawdź na żywo)
//  • dziennik zmian: co bot postawił/zniszczył (kto, kiedy, po co) — na stałe; zmiany innych — ostatnie 3000
//  • budowle: obrys, właściciel, drzwi, wejścia; pokoje tylko na żądanie (z limitem obszaru)
//  • miejsca: baza, łóżka (moje / Piotrka), nazwane miejsca, skrzynie z zawartością, piece
//  • znane bloki: rudy, skrzynie, stoły, piece, łóżka, drzwi… z całego widzianego świata (+ drzewa wg gatunku)
//  • szlaki (trasy w obie strony) i „okruszki” — droga od ostatniego miejsca pod gołym niebem (wyjście tą samą drogą)
'use strict'
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const U = require('./util')
const KU = require('./kumple')
const { Vec3 } = U

const NOTABLE_RE = /(_ore$|^ancient_debris$|^chest$|^trapped_chest$|^barrel$|_bed$|^crafting_table$|^furnace$|^blast_furnace$|^smoker$|^anvil$|^enchanting_table$|^spawner$|^trial_spawner$|^vault$|^nether_portal$|^bell$|_door$|^brewing_stand$|^end_portal_frame$)/
const LOG_RE = /^(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|pale_oak)_log$|^(crimson|warped)_stem$/
const DOOR_RE = /_door$/
const OPENABLE_DOOR_RE = /^(?!iron_door$).*_door$/
const MANMADE_RE = /(_planks$|glass|_door$|_trapdoor$|_fence$|_fence_gate$|_stairs$|_slab$|_wall$|^bricks$|_bricks$|_wool$|_carpet$|_concrete$|terracotta$|_bed$|^crafting_table$|^furnace$|^chest$|^trapped_chest$|^barrel$|torch$|lantern$|^ladder$|^bookshelf$|^cobblestone$|^mossy_cobblestone$|^smooth_|^polished_|^stripped_|^quartz_|_pillar$|^chiseled_|^cut_|^hay_block$|_sign$|^lectern$|^smoker$|^blast_furnace$|^anvil$|^iron_bars$|^scaffolding$|_banner$|^flower_pot$|^bell$|^campfire$|^composter$|^cartography_table$|^fletching_table$|^loom$|^stonecutter$|^grindstone$|^smithing_table$|^enchanting_table$|^brewing_stand$|^cauldron$|^rail$|_rail$)/
// zmiany, których nie warto zapisywać (świat sam je robi)
const NOISE_RE = /^(air|cave_air|void_air|water|lava|fire|soul_fire|short_grass|tall_grass|fern|large_fern|snow|.*_leaves|wheat|carrots|potatoes|beetroots|melon_stem|pumpkin_stem|sugar_cane|kelp|kelp_plant|seagrass|tall_seagrass|bubble_column|vine|cave_vines|cave_vines_plant|.*_sapling|moving_piston|piston_head|farmland|frosted_ice|redstone_wire|tripwire)$/
const AIR_RE = /^(air|cave_air|void_air)$/

function createWorld (bot, store, opts) {
  opts = opts || {}
  // 3.6.14: bot z roju robi migawki rzadziej (1 kolumna co 0,6 s zamiast 2 co 0,25 s) – przy 20 botach procesor nie
  // liczy naraz setek kolumn, a pamięć świata i tak się uzupełni; zmiany na oczach bota idą dalej przez blockUpdate
  const SNAP_MS = opts.light ? 600 : 250; const SNAP_N = opts.light ? 1 : 2
  const W = {}
  const reg = bot.registry
  const ownerPos = opts.ownerPos || (() => null)

  // ---------- tabele po stateId (szybko) ----------
  const maxState = Math.max(...Object.keys(reg.blocksByStateId).map(Number)) + 1
  const stateName = new Array(maxState)
  const notableState = new Uint8Array(maxState)
  const logState = new Uint8Array(maxState)
  for (const [sid, b] of Object.entries(reg.blocksByStateId)) {
    stateName[sid] = b.name
    if (NOTABLE_RE.test(b.name)) notableState[sid] = 1
    if (LOG_RE.test(b.name)) logState[sid] = 1
  }
  W.stateName = (sid) => stateName[sid] || 'unknown'

  // ---------- wymiar ----------
  const dimName = () => String((bot.game && bot.game.dimension) || 'overworld').replace(/^minecraft:/, '').replace(/[^\w]/g, '_')
  W.dim = dimName

  // ============================================================
  //  1. PAMIĘĆ CHUNKÓW (bloki bez patrzenia)
  // ============================================================
  const CDIR = path.join(store.dir, 'chunki')
  const colIndex = new Set() // dim/cx,cz
  const colCache = new Map() // klucz -> {seen, minY, height, data}
  const dirtyCols = new Set()
  const snapQueue = new Map()
  let snapTimer, closed = false
  function enqueue (cx, cz, delay) {
    const dim = dimName()
    snapQueue.set(ck(dim, cx, cz), { cx, cz, dim, ready: Date.now() + delay })
    if (!snapTimer && !closed) snapTimer = setTimeout(drain, SNAP_MS)
  }
  const ck = (dim, cx, cz) => `${dim}/${cx},${cz}`
  try {
    for (const dim of fs.readdirSync(CDIR)) for (const f of fs.readdirSync(path.join(CDIR, dim))) {
      const m = /^(-?\d+)_(-?\d+)\.bin$/.exec(f); if (!m) continue
      colIndex.add(ck(dim, +m[1], +m[2]))
    }
  } catch (e) {}
  const known = store.get('znane', () => ({ cols: {} })) // klucz kolumny -> {seen, n:{nazwa:[[x,y,z]]}, trees:{gatunek:n}}

  // 3.4: kompresja migawki w tle (wątek zlib, nie wątek bota) i szybszy poziom 1 – plik trochę większy, CPU kilka razy mniej
  function encode (seen, minY, height, data, done) {
    const h = Buffer.alloc(16)
    h.write('CK1', 0); h.writeDoubleLE(seen, 4); h.writeInt16LE(minY, 12); h.writeUInt16LE(height, 14)
    const raw = Buffer.concat([h, Buffer.from(data.buffer, data.byteOffset, data.byteLength)])
    if (!done) return zlib.deflateSync(raw, { level: 1 })
    zlib.deflate(raw, { level: 1 }, done)
  }
  function decode (buf) {
    const raw = zlib.inflateSync(buf)
    if (raw.toString('latin1', 0, 3) !== 'CK1') return null
    const seen = raw.readDoubleLE(4); const minY = raw.readInt16LE(12); const height = raw.readUInt16LE(14)
    const data = new Uint16Array(raw.buffer.slice(raw.byteOffset + 16, raw.byteOffset + 16 + 512 * height))
    return { seen, minY, height, data }
  }

  // Sekcje powietrza powyżej ostatniego bloku nie wymagają miejsca w pamięci.
  // Plik CK1 zachowuje pełną wysokość, także przy ujemnym minY.
  const air = Buffer.alloc(8192)
  function compact (data) {
    let end = data.length
    while (end >= 4096 && Buffer.from(data.buffer, data.byteOffset + 2 * (end - 4096), 8192).equals(air)) end -= 4096
    return end === data.length ? data : data.slice(0, end)
  }
  W.cachedBytes = () => Array.from(colCache.values()).reduce((sum, c) => sum + c.data.byteLength, 0)

  /** Zrób zdjęcie kolumny chunka (wszystkie bloki) i zapisz na dysku. */
  function snapshot (cx, cz) {
    const col = bot.world.getColumn(cx, cz)
    if (!col) return false
    const dim = dimName()
    const minY = col.minY != null ? col.minY : ((bot.game && bot.game.minY) || 0)
    const height = col.worldHeight || ((bot.game && bot.game.height) || 256)
    const data = new Uint16Array(256 * height)
    const n = {}; const trees = {}
    const note = (s, i) => {
      if (notableState[s]) { const nm = stateName[s]; const l = n[nm] || (n[nm] = []); if (l.length < 24) l.push([cx * 16 + (i & 15), minY + (i >> 8), cz * 16 + ((i >> 4) & 15)]) }
      if (logState[s]) { const sp = stateName[s].replace(/_(log|stem)$/, ''); trees[sp] = (trees[sp] || 0) + 1 }
    }
    const secs = col.sections
    if (Array.isArray(secs) && secs.length * 16 === height) {
      // szybko: sekcje 16x16x16; jednolite (samo powietrze / sam kamień) wypełniamy od razu
      for (let si = 0; si < secs.length; si++) {
        const d = secs[si] && secs[si].data; const base = si * 4096
        if (!d) continue
        if (d.constructor && d.constructor.name === 'SingleValueContainer') {
          if (d.value) data.fill(d.value, base, base + 4096)
          if (notableState[d.value] || logState[d.value]) for (let i = 0; i < 4096; i++) note(d.value, base + i)
          continue
        }
        for (let i = 0; i < 4096; i++) { const v = d.get(i); data[base + i] = v; if (notableState[v] || logState[v]) note(v, base + i) }
      }
    } else {
      const p = new Vec3(0, 0, 0); let i = 0
      for (let y = 0; y < height; y++) { p.y = y + minY; for (let z = 0; z < 16; z++) { p.z = z; for (let x = 0; x < 16; x++) { p.x = x; const v = col.getBlockStateId(p); data[i] = v; if (notableState[v] || logState[v]) note(v, i); i++ } } }
    }
    const seen = Date.now()
    const k = ck(dim, cx, cz)
    const packed = compact(data)
    const previous = colCache.get(k)
    if (previous && previous.minY === minY && previous.height === height &&
        Buffer.from(previous.data.buffer).equals(Buffer.from(packed.buffer))) {
      previous.seen = seen
      // 3.4.0 (#35): pomijanie świeżych chunków (onColLoad) patrzy na known.cols – bez tego po 10 min znowu pełne zdjęcia
      if (known.cols[k]) { known.cols[k].seen = seen; markKnown() }
      return true
    }
    colCache.set(k, { seen, minY, height, data: packed }); trimCache()
    colIndex.add(k)
    for (const t in trees) trees[t] = Math.max(1, Math.round(trees[t] / 5)) // ~5 kłód na drzewo
    known.cols[k] = { seen, n, trees }
    markKnown()
    encode(seen, minY, height, data, (err, buf) => {
      if (err) return U.log('chunk zapis: ' + err.message)
      fs.mkdir(path.join(CDIR, dim), { recursive: true }, () => {
        fs.writeFile(path.join(CDIR, dim, `${cx}_${cz}.bin`), buf, (e) => { if (e) U.log('chunk zapis: ' + e.message) })
      })
    })
    return true
  }
  // spis znanych kolumn rośnie z każdym odkrytym chunkiem – zapis całości na dysk najwyżej co 30 s, nie co 3 s
  let knownTimer = null
  const markKnown = () => { if (!knownTimer) knownTimer = setTimeout(() => { knownTimer = null; store.mark('znane') }, 30000); knownTimer.unref?.() }
  function trimCache () { while (colCache.size > 32) colCache.delete(colCache.keys().next().value) }
  function memColumn (dim, cx, cz) {
    const k = ck(dim, cx, cz)
    let c = colCache.get(k)
    if (c) return c
    if (!colIndex.has(k)) return null
    try { c = decode(fs.readFileSync(path.join(CDIR, dim, `${cx}_${cz}.bin`))) } catch (e) { return null }
    if (c) { c.data = compact(c.data); colCache.set(k, c); trimCache() }
    return c
  }

  // 3.4: chunk widziany niedawno (np. bot chodzi tam i z powrotem na granicy widzenia) – bez nowego zdjęcia całej kolumny;
  // zmiany zrobione na oczach bota i tak trafiają do kolejki przez blockUpdate (dirtyCols)
  const FRESH_MS = 10 * 60000
  const onColLoad = (p) => {
    const cx = Math.floor(p.x / 16), cz = Math.floor(p.z / 16)
    const k = known.cols[ck(dimName(), cx, cz)]
    if (k && Date.now() - k.seen < FRESH_MS && colIndex.has(ck(dimName(), cx, cz))) return
    enqueue(cx, cz, 1500)
  }
  const blockListeners = new Set()
  W.onBlockChanged = (fn) => {
    blockListeners.add(fn)
    return () => blockListeners.delete(fn)
  }

  const onBlockUpdate = (oldB, newB) => {
    if (!newB) return
    dirtyCols.add(`${Math.floor(newB.position.x / 16)},${Math.floor(newB.position.z / 16)}`)
    if (oldB) logChange(oldB, newB)
    if (!oldB || oldB.stateId !== newB.stateId) {
      for (const fn of blockListeners) fn(newB.position)
    }
  }
  bot.on('chunkColumnLoad', onColLoad)
  bot.on('blockUpdate', onBlockUpdate)
  // kolejka zdjęć: po 2 kolumny co 250 ms (nie blokuje gry), zmienione — co 20 s
  const dirtyTimer = setInterval(() => {
    for (const k of dirtyCols) {
      const [x, z] = k.split(',').map(Number)
      enqueue(x, z, 0)
    }
    dirtyCols.clear()
  }, 20000)
  function drain () {
    snapTimer = null
    if (closed) return
    try {
      let left = SNAP_N
      const now = Date.now()
      if (bot.entity) for (const [k, item] of snapQueue) {
        if (item.ready > now) continue
        snapQueue.delete(k)
        if (item.dim !== dimName()) continue
        const work = () => snapshot(item.cx, item.cz)
        if (store.prof) store.prof.measure('Migawki', work)
        else work()
        if (!--left) break
      }
    } catch (e) { U.log('snapshot: ' + e.message) }
    if (snapQueue.size) snapTimer = setTimeout(drain, SNAP_MS)
  }

  /** Blok w danym miejscu: na żywo (live:true) albo z pamięci (live:false, seen = kiedy widziany). */
  W.blockAt = (pos) => {
    const v = U.v(pos).floored()
    const b = bot.blockAt(v)
    if (b) return { name: b.name, stateId: b.stateId, pos: v, live: true, seen: Date.now(), block: b }
    const c = memColumn(dimName(), Math.floor(v.x / 16), Math.floor(v.z / 16))
    if (!c || v.y < c.minY || v.y >= c.minY + c.height) return null
    const s = c.data[((v.y - c.minY) * 16 + (v.z & 15)) * 16 + (v.x & 15)] ?? 0
    let name = stateName[s] || 'unknown'
    // zmiany zapisane po dacie zdjęcia (np. przez bota) są nowsze niż pamięć chunka
    const ch = lastChange.get(U.key(v)); if (ch && ch.t > c.seen) name = ch.to
    return { name, stateId: s, pos: v, live: false, seen: c.seen }
  }
  /** Ile minut temu widziany (0 = na żywo). */
  W.age = (b) => b ? Math.round((Date.now() - b.seen) / 60000) : null
  W.knownColumns = () => colIndex.size

  // ============================================================
  //  2. DZIENNIK ZMIAN (kto, kiedy, po co)
  // ============================================================
  const CH = store.get('zmiany', () => ({ mine: [], other: [], ownerPlaced: [] }))
  const lastChange = new Map() // pozycja -> ostatnia zmiana (moja lub cudza)
  const ownerPlaced = new Set(CH.ownerPlaced)
  // postawienie = w pustym miejscu pojawil sie blok; przemiana (ziemia->trawa, orka, wzrost) to nie jest postawienie
  const EMPTY_RE = /^(air|cave_air|void_air|water|lava|short_grass|tall_grass|fern|large_fern|snow|leaf_litter|dead_bush)$/
  const isPlacement = (from, to) => EMPTY_RE.test(from) && !EMPTY_RE.test(to)
  for (const e of CH.other) if (e.who === U.owner() && !/^(air|cave_air)$/.test(e.to) && !isPlacement(e.from, e.to)) ownerPlaced.delete(U.key(U.v(e.p))) // stare bledne wpisy
  for (const e of CH.other.concat(CH.mine)) lastChange.set(e.p.join(','), e)
  const expected = new Map() // pozycja -> {who, why, tag, t}  (akcje bota zapowiadają zmianę)
  W.expect = (pos, why, tag) => { expected.set(U.key(pos), { why: why || '', tag: tag || '', t: Date.now() }) }
  W.isExpected = (pos) => { const e = expected.get(U.key(pos)); return !!(e && Date.now() - e.t <= 8000) }

  // 3.4.0 (#21): KTO postawił/zniszczył blok – po zdarzeniach z gry, nie po odległości właściciela. Serwer wysyła
  // machnięcie ręką każdego gracza (pakiet animacji); blok zmienia się chwilę po machnięciu gracza, który go sięga ręką.
  // Odległość (jedyny gracz w zasięgu ręki) zostaje tylko jako ostateczność, gdy serwer nie przysłał żadnego machnięcia.
  const swings = new Map() // nick -> czas ostatniego machnięcia
  let swingsSeen = false
  const onSwing = (ent) => { if (ent && ent.type === 'player' && ent.username && ent.username !== bot.username) { swings.set(ent.username, Date.now()); swingsSeen = true } }
  bot.on('entitySwingArm', onSwing)
  const REACH = 6.5 // zasięg ręki (4,5 przetrwanie, 5 kreatywny) od oczu + zapas na opóźnienie pozycji
  function whoChanged (pos) {
    const c = pos.offset(0.5, 0.5, 0.5)
    const near = Object.values(bot.players || {}).filter(p => p.entity && p.username !== bot.username)
      .map(p => ({ name: p.username, d: p.entity.position.offset(0, 1.62, 0).distanceTo(c) })).filter(p => p.d <= REACH)
    const o = ownerPos() // właściciel poza listą graczy (np. pozycja z mapy/komendy) – też kandydat
    if (o && o.pos && !near.some(p => p.name === U.owner()) && !(bot.players && bot.players[U.owner()] && bot.players[U.owner()].entity)) {
      const d = o.pos.offset(0, 1.62, 0).distanceTo(c); if (d <= REACH) near.push({ name: U.owner(), d })
    }
    const now = Date.now()
    const swung = near.filter(p => now - (swings.get(p.name) || 0) <= 600).sort((a, b) => a.d - b.d)
    if (swung.length) { swings.delete(swung[0].name); return swung[0].name } // jedno machnięcie = jeden blok
    if (!swingsSeen && near.length === 1) return near[0].name // serwer bez animacji: jedyny gracz w zasięgu ręki
    return 'świat'
  }
  W.whoChanged = whoChanged

  function logChange (oldB, newB) {
    if (oldB.name === newB.name) return // tylko zmiana stanu (drzwi, piec…)
    const k = U.key(newB.position)
    const ex = expected.get(k)
    if (ex && Date.now() - ex.t > 8000) expected.delete(k)
    const mine = ex && Date.now() - ex.t <= 8000
    if (!mine && NOISE_RE.test(oldB.name) && NOISE_RE.test(newB.name)) return
    if (!mine && (/_leaves$/.test(oldB.name) || /^(fire|soul_fire)$/.test(newB.name))) return
    let who = 'świat'
    if (mine) { who = 'Claude'; expected.delete(k) } else who = whoChanged(newB.position)
    const e = { t: Date.now(), p: U.arr(newB.position), from: oldB.name, to: newB.name, who }
    if (mine) { e.why = ex.why; if (ex.tag) e.tag = ex.tag }
    lastChange.set(k, e)
    if (who === 'Claude') { CH.mine.push(e); if (CH.mine.length > 30000) CH.mine.splice(0, CH.mine.length - 30000) } else { CH.other.push(e); if (CH.other.length > 3000) CH.other.splice(0, CH.other.length - 3000) }
    if (who === U.owner()) {
      if (AIR_RE.test(newB.name)) ownerPlaced.delete(k); else if (isPlacement(oldB.name, newB.name)) ownerPlaced.add(k)
      CH.ownerPlaced = [...ownerPlaced].slice(-20000)
    } else if (who === 'Claude' && AIR_RE.test(newB.name)) ownerPlaced.delete(k)
    store.mark('zmiany')
    U.emit('block_change', { pos: e.p, from: e.from, to: e.to, who, why: e.why })
  }
  W.lastChangeAt = (pos) => lastChange.get(U.key(pos)) || null
  W.changes = (q) => {
    q = q || {}
    let l = q.who === 'Claude' ? CH.mine : q.who ? CH.other.filter(e => e.who === q.who) : CH.mine.concat(CH.other)
    if (q.since) l = l.filter(e => e.t >= q.since)
    if (q.near) { const c = U.v(q.near); const r = q.r || 16; l = l.filter(e => Math.abs(e.p[0] - c.x) <= r && Math.abs(e.p[1] - c.y) <= r && Math.abs(e.p[2] - c.z) <= r) }
    if (q.tag) l = l.filter(e => e.tag === q.tag)
    l = l.slice().sort((a, b) => a.t - b.t)
    return l.slice(-(q.n || 30))
  }
  /** Bloki, które bot postawił jako robocze (rusztowanie, słupek…) i które nadal stoją. */
  W.myTempBlocks = (since) => {
    const out = []; const seen = new Set()
    for (let i = CH.mine.length - 1; i >= 0; i--) {
      const e = CH.mine[i]; const k = e.p.join(',')
      if (since && e.t < since) break
      if (seen.has(k)) continue
      seen.add(k)
      const last = lastChange.get(k); if (last && last !== e && last.t > e.t) continue // ktoś zmienił ten blok po mnie – już nie mój
      if (isHelper(e) && !AIR_RE.test(e.to)) out.push(e)
    }
    return out
  }
  // pomocnicze bloki bota: rusztowanie/słupki (temp) zawsze; stół i piec — tylko gdy stoją POZA budowlą (w domu to wyposażenie)
  function isHelper (e) {
    if (!e || e.who !== 'Claude') return false
    if (e.tag === 'temp') return true
    if (e.tag === 'stół' || e.tag === 'piec') return !B.list.some(b => !b.demolish && inBox(b, U.v(e.p), 0))
    return false
  }
  const isMyTemp = (k) => isHelper(lastChange.get(k))
  /** Czy ten blok ktoś postawił (gracz albo bot) – czyli to nie naturalny teren. */
  W.placedAt = (pos) => { const e = lastChange.get(U.key(U.v(pos).floored())); return !!(e && e.to && !AIR_RE.test(e.to)) }

  // ============================================================
  //  3. BUDOWLE, DRZWI, POKOJE
  // ============================================================
  const B = store.get('budowle', () => ({ list: [] }))
  const inBox = (b, p, m) => p.x >= b.min[0] - m && p.x <= b.max[0] + m && p.y >= b.min[1] - m && p.y <= b.max[1] + m && p.z >= b.min[2] - m && p.z <= b.max[2] + m
  W.buildings = () => B.list
  // tylko budowle z zakazem wchodzenia (pathfinder pyta o to przy każdym kroku trasy – bez kopiowania pozycji)
  W.noEnterAt = (p) => { for (const b of B.list) if (b.noEnter && !b.demolish && inBox(b, p, 0)) return true; return false }
  W.buildingAt = (pos, margin) => { const p = U.v(pos); return B.list.find(b => !b.demolish && inBox(b, p, margin == null ? 0 : margin)) || null }
  W.building = (idOrName) => {
    if (!idOrName) return null
    const s = String(idOrName).toLowerCase()
    return B.list.find(b => b.id === idOrName) || B.list.find(b => (b.name || '').toLowerCase() === s) || B.list.find(b => (b.name || '').toLowerCase().includes(s)) || null
  }
  W.addBuilding = (spec) => {
    const b = Object.assign({ id: 'b' + Date.now().toString(36), name: 'budowla', owner: '?', made: '?', doors: [], t: Date.now() }, spec)
    const same = B.list.find(q => q.min.join() === b.min.join() && q.max.join() === b.max.join())
    if (same) { Object.assign(same, spec); store.mark('budowle'); return same }
    B.list.push(b); store.mark('budowle')
    U.emit('building', { id: b.id, name: b.name, owner: b.owner, min: b.min, max: b.max, doors: b.doors })
    return b
  }
  W.updateBuilding = (id, patch) => { const b = W.building(id); if (b) { Object.assign(b, patch); store.mark('budowle') } return b }
  W.removeBuilding = (id) => { const i = B.list.findIndex(b => b.id === id); if (i >= 0) { B.list.splice(i, 1); store.mark('budowle'); return true } return false }

  W.isDoor = (name) => DOOR_RE.test(name || '')
  W.isOpenableDoor = (name) => OPENABLE_DOOR_RE.test(name || '')
  W.isManMade = (name) => MANMADE_RE.test(name || '')
  W.isLog = (name) => LOG_RE.test(name || '')

  /** Czy blok jest chroniony (budowla / postawiony przez Piotrka / „ręcznie robiony”), chyba że to rusztowanie bota. */
  const byFriend = (k) => { const e = lastChange.get(k); return !!(e && e.who && e.to && !AIR_RE.test(e.to) && KU.isFriend(e.who)) }
  W.isProtected = (pos, name) => {
    const k = U.key(pos)
    if (isMyTemp(k)) return false
    if (ownerPlaced.has(k)) return true
    if (byFriend(k)) return true // 3.5: postawił inny bot z drużyny albo kumpel
    const p = pos.x != null ? pos : U.v(pos)
    for (const b of B.list) if (!b.demolish && inBox(b, p, 1)) return true
    if (name == null) { const bl = bot.blockAt(p); name = bl ? bl.name : '' }
    return MANMADE_RE.test(name)
  }
  W.whyProtected = (pos) => {
    const p = U.v(pos); const k = U.key(p)
    if (isMyTemp(k)) return null
    if (ownerPlaced.has(k)) return 'ten blok postawił ' + U.owner()
    if (byFriend(k)) return 'ten blok postawił bot ' + lastChange.get(k).who
    const b = B.list.find(q => !q.demolish && inBox(q, p, 1)); if (b) return 'to część budowli: ' + b.name
    const bl = bot.blockAt(p)
    if (bl && MANMADE_RE.test(bl.name)) return 'to wygląda na budowlę (' + bl.name + ')'
    return null
  }

  /** Wykrywa budowlę z „ręcznie robionych” bloków, zaczynając od pozycji (np. drzwi). Bez pokoi. */
  W.detectBuilding = (start, o) => {
    o = o || {}
    const s = U.v(start).floored()
    const R = o.radius || 24
    const seen = new Set([U.key(s)])
    const q = [s]; let n = 0
    const min = s.clone(), max = s.clone()
    const doors = []
    while (q.length && n < 6000) {
      const p = q.shift()
      const bl = bot.blockAt(p)
      if (!bl) continue
      const mm = MANMADE_RE.test(bl.name) || (LOG_RE.test(bl.name) && n > 0)
      if (!mm && n > 0) continue
      n++
      min.x = Math.min(min.x, p.x); min.y = Math.min(min.y, p.y); min.z = Math.min(min.z, p.z)
      max.x = Math.max(max.x, p.x); max.y = Math.max(max.y, p.y); max.z = Math.max(max.z, p.z)
      if (DOOR_RE.test(bl.name) && (bl.getProperties().half || 'lower') === 'lower') doors.push(U.arr(p))
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        if (!dx && !dy && !dz) continue
        const np = p.offset(dx, dy, dz)
        if (Math.abs(np.x - s.x) > R || Math.abs(np.z - s.z) > R || Math.abs(np.y - s.y) > 16) continue
        const k = U.key(np); if (seen.has(k)) continue
        seen.add(k); q.push(np)
      }
    }
    const sx = max.x - min.x + 1, sy = max.y - min.y + 1, sz = max.z - min.z + 1
    if (n < (o.minBlocks || 20) || sx < 3 || sz < 3 || sy < 3) return null
    return { min: U.arr(min), max: U.arr(max), doors, blocks: n }
  }
  /** Rozgląda się za drzwiami w pobliżu i dopisuje nieznane budowle (lekko, bez pokoi). */
  W.scanBuildings = (center, r) => {
    const c = center || (bot.entity && bot.entity.position)
    if (!c) return []
    const ids = Object.values(reg.blocksByName).filter(b => DOOR_RE.test(b.name)).map(b => b.id)
    const found = bot.findBlocks({ matching: ids, maxDistance: r || 24, count: 12, point: c })
    const added = []
    for (const p of found) {
      if (W.buildingAt(p, 1)) continue
      const d = W.detectBuilding(p)
      if (!d || W.buildingAt(U.v(d.min).plus(U.v(d.max)).scaled(0.5), 0)) continue
      const near = bot.findBlocks({ matching: bot.registry.blocksByName.bell?.id ?? -1, maxDistance: 32, count: 1, point: p }).length
      added.push(W.addBuilding({ name: near ? 'dom w wiosce' : 'budowla przy ' + U.fmt(p), owner: near ? 'wioska' : '?', made: 'wykryta', min: d.min, max: d.max, doors: d.doors }))
    }
    return added
  }
  /** Drzwi budowli: które są wejściem (jedna strona w środku, druga na zewnątrz) i skąd do nich podejść. */
  W.doorsOf = (b) => {
    const out = []
    for (const d of b.doors || []) {
      const bl = bot.blockAt(U.v(d))
      const facing = bl && bl.getProperties ? bl.getProperties().facing : null
      const off = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }[facing] || [0, -1]
      const a = [d[0] + off[0], d[1], d[2] + off[1]], c = [d[0] - off[0], d[1], d[2] - off[1]]
      const aIn = inBox(b, U.v(a), -1), cIn = inBox(b, U.v(c), -1)
      out.push({ pos: d, facing, open: bl ? !!bl.getProperties().open : null, outside: aIn ? c : a, inside: aIn ? a : c, entrance: aIn !== cIn, live: !!bl })
    }
    return out
  }

  /** Pokoje budowli — TYLKO na żądanie, z limitem obszaru (domyślnie 24000 bloków). */
  W.rooms = (b, limit) => {
    limit = limit || 24000
    const sx = b.max[0] - b.min[0] + 1, sy = b.max[1] - b.min[1] + 1, sz = b.max[2] - b.min[2] + 1
    if (sx * sy * sz > limit) return { ok: false, why: `budowla za duża na wykrywanie pokoi (${sx}x${sy}x${sz} > ${limit})` }
    const passable = (name) => name && (AIR_RE.test(name) || /carpet|torch|lantern|_sign$|_banner$|^short_grass$|_pressure_plate$|^ladder$|^rail$|_button$|^snow$|^flower_pot$/.test(name))
    const inside = (x, y, z) => x > b.min[0] && x < b.max[0] && y >= b.min[1] && y <= b.max[1] && z > b.min[2] && z < b.max[2]
    const seen = new Set(); const rooms = []; let stale = 0
    for (let x = b.min[0] + 1; x < b.max[0]; x++) for (let y = b.min[1]; y <= b.max[1]; y++) for (let z = b.min[2] + 1; z < b.max[2]; z++) {
      const k0 = `${x},${y},${z}`; if (seen.has(k0)) continue
      const bl0 = W.blockAt([x, y, z]); if (!bl0 || !passable(bl0.name)) continue
      // flood fill przestrzeni powietrza w środku
      const q = [[x, y, z]]; seen.add(k0)
      const cells = []; let leaks = false
      const items = {}; const doors = new Set(); const itemSeen = new Set()
      while (q.length) {
        const [px, py, pz] = q.pop(); cells.push([px, py, pz])
        for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const nx = px + dx, ny = py + dy, nz = pz + dz; const k = `${nx},${ny},${nz}`
          if (seen.has(k)) continue
          const bl = W.blockAt([nx, ny, nz]); if (!bl) continue
          if (!bl.live) stale++
          if (DOOR_RE.test(bl.name)) { const up = bl.block && bl.block.getProperties().half === 'upper'; doors.add(`${nx},${up ? ny - 1 : ny},${nz}`); continue }
          if (!passable(bl.name)) {
            if (!itemSeen.has(k) && /_bed$|chest|barrel|crafting_table|furnace|smoker|anvil|enchanting|brewing/.test(bl.name)) { itemSeen.add(k); const nm = /_bed$/.test(bl.name) ? 'bed' : bl.name; items[nm] = (items[nm] || 0) + 1 }
            continue
          }
          if (!inside(nx, ny, nz)) { leaks = true; continue }
          seen.add(k); q.push([nx, ny, nz])
        }
      }
      if (items.bed) items.bed = Math.ceil(items.bed / 2)
      if (cells.length < 4 || leaks && cells.length > 0.6 * (sx - 2) * (sz - 2) * sy) continue
      const ys = cells.map(c => c[1]); const floorY = Math.min(...ys)
      const area = cells.filter(c => c[1] === floorY).length
      if (area < 2) continue
      rooms.push({ floorY, area, cells: cells.length, min: [Math.min(...cells.map(c => c[0])), floorY, Math.min(...cells.map(c => c[2]))], max: [Math.max(...cells.map(c => c[0])), Math.max(...ys), Math.max(...cells.map(c => c[2]))], doors: [...doors].map(s => s.split(',').map(Number)), items, open: leaks })
    }
    rooms.sort((a, c) => a.floorY - c.floorY || c.area - a.area)
    rooms.forEach((r, i) => { r.name = 'pokój ' + (i + 1) + (r.items.bed ? ' (sypialnia)' : '') })
    b.rooms = rooms.map(r => ({ name: r.name, min: r.min, max: r.max, area: r.area, doors: r.doors, items: r.items }))
    b.roomsT = Date.now(); store.mark('budowle')
    return { ok: true, rooms, stale }
  }

  // ============================================================
  //  4. MIEJSCA: baza, łóżka, nazwane miejsca, skrzynie, piece
  // ============================================================
  const P = store.get('miejsca', () => ({ base: null, beds: { mine: null, owner: null }, named: {}, chests: {}, furnaces: {} }))
  P.beds = P.beds || { mine: null, owner: null }; P.named = P.named || {}; P.chests = P.chests || {}; P.furnaces = P.furnaces || {}
  // 3.4.1 (#49): baza, łóżka i miejsca pamiętają wymiar – w Netherze/Endzie nie ma bazy ani łóżka z Overworldu
  // (wcześniej bot kasował łóżko, bo pod tymi współrzędnymi w Netherze go nie było, i szedł do „bazy” w Netherze).
  // Stare wpisy bez wymiaru: baza i łóżka = Overworld, nazwane miejsca = każdy wymiar (jak dotąd).
  P.dims = P.dims || {}
  const here = (k, def) => { const d = P.dims[k] || def; return !d || d === W.dim() }
  const tag = (k, pos) => { if (pos) P.dims[k] = W.dim(); else delete P.dims[k] }
  W.places = () => P
  W.base = () => P.base && here('base', 'overworld') ? U.v(P.base) : null
  W.setBase = (pos, why) => { P.base = U.arr(pos); tag('base', pos); P.baseWhy = why || ''; store.mark('miejsca'); U.emit('base_set', { pos: P.base, why }) }
  W.bed = (who) => { const k = who === 'owner' ? 'owner' : 'mine'; return P.beds[k] && here('bed:' + k, 'overworld') ? U.v(P.beds[k]) : null }
  W.isOwnerBed = (pos) => !!(P.beds.owner && here('bed:owner', 'overworld') && U.d3(P.beds.owner, U.arr(pos)) < 2.5)
  W.setBed = (who, pos) => {
    const k = who === 'owner' ? 'owner' : 'mine'
    P.beds[k] = pos ? U.arr(pos) : null; tag('bed:' + k, pos)
    if (k === 'owner' && pos && P.beds.mine && U.d3(P.beds.mine, P.beds.owner) < 2.5) P.beds.mine = null
    store.mark('miejsca')
  }
  W.setPlace = (name, pos) => { const k = String(name).toLowerCase(); P.named[k] = U.arr(pos); tag('p:' + k, pos); store.mark('miejsca') }

  // ---------- STREFY: miasta / wsie (rogi A–D od właściciela) ----------
  // Strefa = wielokąt z rogów (A→B→C→D); 2 rogi = prostokąt. W strefie i przy domach okolica ma zostać ładna:
  // bot nie kopie ziemi/piasku/żwiru, nie ścina pojedynczych kłód, chyba że właściciel każe „szybko”.
  P.towns = P.towns || {}
  W.towns = () => Object.entries(P.towns).map(([name, t]) => ({ name, corners: t.corners, kind: t.kind || 'miasto' }))
  W.setTownCorner = (name, corner, pos, kind) => {
    const k = String(name).trim().toLowerCase(); const t = P.towns[k] = P.towns[k] || { corners: {}, kind: kind || 'miasto', t: Date.now() }
    t.corners[String(corner).toUpperCase()] = U.arr(U.v(pos).floored()); if (kind) t.kind = kind; store.mark('miejsca')
    return Object.keys(t.corners).sort()
  }
  W.removeTown = (name) => { const k = String(name).trim().toLowerCase(); const had = !!P.towns[k]; delete P.towns[k]; store.mark('miejsca'); return had }
  const polyOf = (t) => {
    const c = ['A', 'B', 'C', 'D'].map(k => t.corners[k]).filter(Boolean)
    if (c.length === 2) { const [a, b] = c; return [[a[0], a[2]], [b[0], a[2]], [b[0], b[2]], [a[0], b[2]]] }
    return c.map(p => [p[0], p[2]])
  }
  const inPoly = (x, z, poly) => { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-9) + xi)) ins = !ins } return ins }
  W.townAt = (pos) => { const p = U.v(pos); for (const [name, t] of Object.entries(P.towns)) { const poly = polyOf(t); if (poly.length >= 3 && inPoly(p.x + 0.5, p.z + 0.5, poly)) return name } return null }
  const SCENERY_RE = /^(dirt|grass_block|coarse_dirt|podzol|rooted_dirt|mycelium|sand|red_sand|gravel|clay|moss_block|.*_log)$/
  /** Czy ten blok to „okolica do zostawienia w spokoju” (strefa miasta albo do 24 bloków od domu)? */
  W.keepPretty = (pos, name) => {
    if (name && !SCENERY_RE.test(name)) return false
    if (W.townAt(pos)) return true
    const p = U.v(pos)
    return B.list.some(b => !b.demolish && inBox(b, p, 24))
  }
  // ---------- MIEJSCA GŁOSEM: „tu jest dom kowala / kuźnia / dom Janka [w wiosce X]” ----------
  // Każde miejsce ma rodzaj (tekst Piotrka) i wioskę, w której stoi. Szukanie: jedno takie na świecie → od razu (bez
  // skanowania); kilka → najpierw wioska, w której jesteśmy, potem ~500 bloków wokół; dalej kilka → pytanie „które?”.
  P.spots = P.spots || []
  const stem = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').trim().split(/\s+/).map(w => w.slice(0, Math.max(3, w.length - 2))).join(' ')
  W.addSpot = (label, pos, town) => {
    const p = U.v(pos).floored(); const t = (town && String(town).trim()) || W.townAt(p) || null
    const s = stem(label)
    const old = P.spots.find(x => stem(x.label) === s && U.v(x.pos).distanceTo(p) < 12)
    if (old) { old.pos = U.arr(p); old.town = t; old.t = Date.now() } else P.spots.push({ label: String(label).trim(), pos: U.arr(p), town: t, t: Date.now() })
    const b = W.buildingAt(p, 2); if (b && (b.made === 'wykryta' || /^budowla przy|^dom w wiosce/.test(b.name))) W.updateBuilding(b.id, { name: String(label).trim(), owner: /^dom (\S+)$/i.test(label) ? label.split(/\s+/)[1] : b.owner })
    store.mark('miejsca')
    return { label: String(label).trim(), town: t }
  }
  W.spots = () => P.spots
  W.findSpot = (query, from) => {
    const q = stem(query); if (!q) return null
    const all = P.spots.filter(x => { const s = stem(x.label); return s === q || s.startsWith(q) || q.startsWith(s) })
      .concat(Object.entries(P.named).filter(([k]) => stem(k) === q).map(([k, v]) => ({ label: k, pos: v, town: W.townAt(v) })))
    if (!all.length) return null
    if (all.length === 1) return all[0]
    const here = from ? U.v(from) : null
    const town = here && W.townAt(here)
    const inTown = town ? all.filter(x => String(x.town || '').toLowerCase() === town) : []
    if (inTown.length === 1) return inTown[0]
    const close = here ? all.filter(x => U.v(x.pos).distanceTo(here) <= 500) : []
    if (close.length === 1) return close[0]
    const pool = inTown.length ? inTown : close.length ? close : all
    return { ask: 'Które? ' + pool.slice(0, 5).map(x => x.label + (x.town ? ' w ' + x.town : '') + ' (' + x.pos.join(' ') + ')').join('; ') + '.' }
  }
  W.place = (name, from) => {
    const s = String(name || '').toLowerCase().trim()
    if (P.named[s] && here('p:' + s)) return { name: s, pos: P.named[s] }
    const sp = W.findSpot(s, from || ownerPos()?.pos || bot.entity?.position)
    if (sp) return sp.ask ? sp : { name: sp.label + (sp.town ? ' (' + sp.town + ')' : ''), pos: sp.pos }
    // odmiana: „kopalni” -> „kopalnia”
    for (const [k, v] of Object.entries(P.named)) if (here('p:' + k) && k.slice(0, Math.max(4, k.length - 2)) === s.slice(0, Math.max(4, k.length - 2))) return { name: k, pos: v }
    return null
  }
  W.forgetPlace = (name) => { const p = W.place(name); if (p) { delete P.named[p.name]; delete P.dims['p:' + p.name]; store.mark('miejsca') } return !!p }
  W.setChest = (pos, items) => { P.chests[U.key(pos)] = { items, seen: Date.now() }; store.mark('miejsca') }
  W.chests = () => P.chests
  /** Gdzie leży przedmiot (wg zapamiętanych zawartości skrzyń). */
  W.findInChests = (re) => {
    const r = typeof re === 'string' ? new RegExp(re) : re
    const out = []
    for (const [k, c] of Object.entries(P.chests)) for (const [it, n] of Object.entries(c.items || {})) if (r.test(it)) out.push({ chest: k.split(',').map(Number), item: it, count: n, seen: c.seen })
    return out
  }
  W.setFurnace = (pos, info) => { if (info) P.furnaces[U.key(pos)] = Object.assign({ seen: Date.now() }, info); else delete P.furnaces[U.key(pos)]; store.mark('miejsca') }

  // ============================================================
  //  5. ZNANE BLOKI w całym widzianym świecie
  // ============================================================
  /** Najbliższe bloki pasujące do nazwy/regexu: najpierw na żywo (64), potem z pamięci. */
  W.findKnown = (match, o) => {
    o = o || {}
    const re = match instanceof RegExp ? match : new RegExp('^' + String(match) + '$')
    const c = o.near ? U.v(o.near) : bot.entity.position
    const n = o.n || 5
    const out = []; const have = new Set()
    const ids = Object.values(reg.blocksByName).filter(b => re.test(b.name)).map(b => b.id)
    if (ids.length) {
      for (const p of bot.findBlocks({ matching: ids, maxDistance: o.live || 64, count: n * 4, point: c })) {
        const bl = bot.blockAt(p); if (!bl) continue
        if (o.filter && !o.filter(bl)) continue
        have.add(U.key(p)); out.push({ name: bl.name, pos: U.arr(p), live: true, seen: Date.now(), dist: Math.round(p.distanceTo(c)) })
      }
    }
    const dim = dimName() + '/'
    for (const [k, col] of Object.entries(known.cols)) {
      if (!k.startsWith(dim)) continue
      for (const [nm, list] of Object.entries(col.n || {})) {
        if (!re.test(nm)) continue
        for (const p of list) {
          if (have.has(p.join(','))) continue
          const lc = lastChange.get(p.join(',')); if (lc && lc.t > col.seen && lc.to !== nm) continue
          if (bot.blockAt(U.v(p))) continue // załadowane = już sprawdzone na żywo (nie ma)
          out.push({ name: nm, pos: p, live: false, seen: col.seen, dist: Math.round(U.v(p).distanceTo(c)) })
        }
      }
    }
    out.sort((a, b) => a.dist - b.dist)
    return out.slice(0, n)
  }
  /** Kolumny z drzewami danego gatunku (z pamięci), najbliższe pierwsze. */
  W.forests = (species, near) => {
    const c = near ? U.v(near) : bot.entity.position
    const dim = dimName() + '/'
    const out = []
    for (const [k, col] of Object.entries(known.cols)) {
      if (!k.startsWith(dim) || !col.trees) continue
      let n = 0
      for (const [sp, cnt] of Object.entries(col.trees)) if (!species || species.includes(sp)) n += cnt
      if (!n) continue
      const [cx, cz] = k.slice(dim.length).split(',').map(Number)
      const p = [cx * 16 + 8, c.y, cz * 16 + 8]
      out.push({ pos: p, trees: n, dist: Math.round(Math.hypot(p[0] - c.x, p[2] - c.z)) })
    }
    return out.sort((a, b) => a.dist - b.dist)
  }
  /** Udział gatunków drzew w okolicy (do zasady „nie wycinaj rzadkich”). */
  W.treeShare = (near, r) => {
    const c = near ? U.v(near) : bot.entity.position
    const dim = dimName() + '/'; const tot = {}
    let all = 0
    for (const [k, col] of Object.entries(known.cols)) {
      if (!k.startsWith(dim) || !col.trees) continue
      const [cx, cz] = k.slice(dim.length).split(',').map(Number)
      if (Math.hypot(cx * 16 + 8 - c.x, cz * 16 + 8 - c.z) > (r || 96)) continue
      for (const [sp, n] of Object.entries(col.trees)) { tot[sp] = (tot[sp] || 0) + n; all += n }
    }
    const share = {}; for (const [sp, n] of Object.entries(tot)) share[sp] = all ? n / all : 0
    return share
  }

  /** Struktury rozpoznane po charakterystycznych blokach z pamięci (wioska, loch, komnata prób, twierdza, portal). */
  const STRUCT = [['bell', 'wioska'], ['spawner', 'loch ze spawnerem'], ['trial_spawner', 'komnata prób'], ['vault', 'komnata prób'], ['end_portal_frame', 'twierdza (portal do Endu)'], ['nether_portal', 'portal do Netheru'], ['enchanting_table', 'stół do zaklęć']]
  W.structures = (near) => {
    const c = near ? U.v(near) : bot.entity.position
    const dim = dimName() + '/'; const out = []
    for (const [k, col] of Object.entries(known.cols)) {
      if (!k.startsWith(dim)) continue
      for (const [bn, label] of STRUCT) {
        const l = col.n && col.n[bn]; if (!l || !l.length) continue
        const p = l[0]; if (out.some(o => o.name === label && U.d3(o.pos, p) < 64)) continue
        out.push({ name: label, pos: p, dist: Math.round(U.v(p).distanceTo(c)), seen: col.seen })
      }
    }
    return out.sort((a, b) => a.dist - b.dist)
  }

  // ============================================================
  //  6. SZLAKI + OKRUSZKI
  // ============================================================
  const T = store.get('szlaki', () => ({ list: [] }))
  let rec = null // nagrywana trasa
  let crumbs = [] // pozycje od ostatniego miejsca pod gołym niebem
  W.openSky = (pos) => {
    const p = U.v(pos).floored()
    for (let y = p.y + 2; y < p.y + 40; y++) {
      const b = bot.blockAt(new Vec3(p.x, y, p.z))
      if (!b) return true
      if (b.boundingBox === 'block' && !/_leaves$/.test(b.name)) return false
    }
    return true
  }
  W.startTrail = () => { if (bot.entity) rec = { pts: [U.arr(bot.entity.position)], t: Date.now() } }
  W.endTrail = (ok) => {
    const r = rec; rec = null
    if (!ok || !r || r.pts.length < 6) return null
    const a = r.pts[0], b = r.pts[r.pts.length - 1]
    if (U.d3(a, b) < 20) return null
    const sim = T.list.find(t => (U.d3(t.pts[0], a) < 6 && U.d3(t.pts[t.pts.length - 1], b) < 6) || (U.d3(t.pts[0], b) < 6 && U.d3(t.pts[t.pts.length - 1], a) < 6))
    if (sim) { sim.uses++; sim.t = Date.now(); if (r.pts.length < sim.pts.length * 0.85) sim.pts = r.pts; store.mark('szlaki'); return sim }
    const tr = { id: 's' + Date.now().toString(36), pts: r.pts, uses: 1, t: Date.now() }
    T.list.push(tr); if (T.list.length > 200) T.list.sort((x, y) => y.uses - x.uses).splice(200)
    store.mark('szlaki'); return tr
  }
  /** Szlak z okolicy `from` do okolicy `to` (w dowolnym kierunku), jako lista punktów od from do to. */
  W.findTrail = (from, to) => {
    const f = U.arr(from), t = U.arr(to)
    let best = null; let bs = 1e9
    for (const q of T.list) {
      let iF = -1, iT = -1, dF = 1e9, dT = 1e9
      q.pts.forEach((p, i) => { const a = U.d3(p, f), b = U.d3(p, t); if (a < dF) { dF = a; iF = i } if (b < dT) { dT = b; iT = i } })
      if (dF > 10 || dT > 10 || iF === iT) continue
      const seg = iF < iT ? q.pts.slice(iF, iT + 1) : q.pts.slice(iT, iF + 1).reverse()
      const score = dF + dT + seg.length * 0.2
      if (score < bs) { bs = score; best = { id: q.id, pts: seg } }
    }
    return best
  }
  W.trails = () => T.list.map(q => ({ id: q.id, from: q.pts[0], to: q.pts[q.pts.length - 1], len: q.pts.length * 3, uses: q.uses }))
  W.crumbs = () => crumbs.slice()
  W.clearCrumbs = () => { crumbs = [] }
  let lastTrail, checked = 0
  const trailTimer = setInterval(() => store.prof ? store.prof.measure('Ślady', trail) : trail(), 500)
  function trail () {
    if (!bot.entity) return
    const p = U.arr(bot.entity.position)
    if (rec) { const l = rec.pts[rec.pts.length - 1]; if (U.d3(p, l) >= 3) rec.pts.push(p); if (rec.pts.length > 800) rec.pts.shift() }
    if (lastTrail && U.d3(p, lastTrail) < 0.1 && Date.now() - checked < 3000 && crumbs.length) return
    lastTrail = p
    checked = Date.now()
    try {
      if (W.openSky(bot.entity.position) && !W.buildingAt(bot.entity.position, 0)) crumbs = [p]
      else if (!crumbs.length || U.d3(p, crumbs[crumbs.length - 1]) >= 2) { crumbs.push(p); if (crumbs.length > 400) crumbs.shift() }
    } catch (e) {}
  }

  // ============================================================
  //  7. PODSUMOWANIE i ZAPYTANIA (dla Sonneta i komend czatu)
  // ============================================================
  W.summary = () => ({
    columns: colIndex.size,
    base: P.base, beds: P.beds, places: P.named,
    buildings: B.list.map(b => ({ id: b.id, name: b.name, owner: b.owner, min: b.min, max: b.max, doors: (b.doors || []).length, rooms: b.rooms ? b.rooms.length : 'nie sprawdzane' })),
    chests: Object.keys(P.chests).length, trails: T.list.length, structures: W.structures().slice(0, 6).map(x => x.name + ' ' + x.pos.join(' ')),
    my_changes: CH.mine.length, temp_blocks: W.myTempBlocks().length
  })

  W.query = (q) => {
    switch (q.q) {
      case 'block': { const b = W.blockAt(q.pos); return b ? { name: b.name, pos: U.arr(b.pos), live: b.live, age_min: W.age(b), protected: W.whyProtected(q.pos), last_change: W.lastChangeAt(q.pos) } : null }
      case 'area': {
        const a = q.from, b = q.to; const out = []; let stale = 0, unknown = 0
        const vol = (Math.abs(a[0] - b[0]) + 1) * (Math.abs(a[1] - b[1]) + 1) * (Math.abs(a[2] - b[2]) + 1)
        if (vol > 40000) return { error: 'za duży obszar (max 40000 bloków)' }
        for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++) for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++) for (let z = Math.min(a[2], b[2]); z <= Math.max(a[2], b[2]); z++) {
          const bl = W.blockAt([x, y, z]); if (!bl) { unknown++; continue }
          if (!bl.live) stale++
          if (q.all || !AIR_RE.test(bl.name)) out.push([x, y, z, bl.name])
        }
        return { blocks: out.slice(0, 3000), truncated: out.length > 3000, from_memory: stale, unknown }
      }
      case 'find': return W.findKnown(new RegExp(q.name.includes('*') ? '^' + q.name.replace(/\*/g, '.*') + '$' : '^' + q.name + '$'), { n: q.n || 5, near: q.near })
      case 'buildings': return B.list
      case 'building': { const b = q.id ? W.building(q.id) : W.buildingAt(q.pos || bot.entity.position, 2); return b ? Object.assign({}, b, { door_info: W.doorsOf(b) }) : null }
      case 'detect': { const d = W.detectBuilding(q.pos); return d }
      case 'rooms': { const b = q.id ? W.building(q.id) : W.buildingAt(q.pos || bot.entity.position, 2); return b ? W.rooms(b, q.limit) : { ok: false, why: 'nie znam takiej budowli' } }
      case 'changes': return W.changes(q)
      case 'temp': return W.myTempBlocks()
      case 'places': return P
      case 'chests': return q.item ? W.findInChests(q.item) : P.chests
      case 'trails': return W.trails()
      case 'forests': return W.forests(q.species, q.near).slice(0, 8)
      case 'structures': return W.structures(q.near).slice(0, 15)
      case 'knowledge': return store.get('wiedza', () => ({}))
      case 'summary': default: return W.summary()
    }
  }

  W.stop = () => {
    closed = true; if (knownTimer) { clearTimeout(knownTimer); knownTimer = null; store.mark('znane') } clearTimeout(snapTimer); clearInterval(dirtyTimer); snapQueue.clear(); clearInterval(trailTimer)
    blockListeners.clear()
    bot.removeListener('chunkColumnLoad', onColLoad); bot.removeListener('blockUpdate', onBlockUpdate); bot.removeListener('entitySwingArm', onSwing)
    CH.ownerPlaced = [...ownerPlaced].slice(-20000); store.mark('zmiany')
  }
  W.snapshotNow = (cx, cz) => snapshot(cx, cz)
  W._enc = { encode, decode }
  return W
}

module.exports = { createWorld, MANMADE_RE, DOOR_RE, OPENABLE_DOOR_RE, LOG_RE, AIR_RE }
