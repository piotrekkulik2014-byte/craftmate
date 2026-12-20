// Walka zgodna z mechaniką Java Edition:
//  - cios tylko przy naładowanym pasku (cooldown = 20 / szybkość ataku broni)
//  - krytyki: wyskok i cios w trakcie spadania (bez sprintu) => x1.5
//  - wybór broni po DPS, sprint tylko przy dobieganiu
//  - creeper: "uderz i odskocz", łucznicy: podbieg zygzakiem, tarcza jeśli jest
//  - tryb "boss": tarcza w przerwach, krążenie i trzymanie dystansu, w-tap przy tłumie,
//    totem/złote jabłka, przełączanie na najbliższy cel, ocena siły przed walką z grupą
//  - przy niskim HP wycofanie; NIGDY nie atakuje graczy
'use strict'
const K = require('./knowledge')
const U = require('./util')
const KU = require('./kumple')
const { Vec3 } = U

function createCombat (bot, ctx) {
  const { goals } = ctx
  const C = {
    target: null, t: 0, lastAttack: -100, critAt: -1, retreat: 0, strafeDir: 1,
    shieldUp: false, reason: null
  }

  const heldName = () => (bot.heldItem ? bot.heldItem.name : null)
  const eyeDist = (e) => bot.entity.position.offset(0, 1.62, 0).distanceTo(e.position.offset(0, (e.height || 1.8) * 0.6, 0))

  C.isEnemy = (e) => {
    if (!e || !e.position || e === bot.entity) return false
    if (e.type === 'player' || e.name === 'player') return !!(e.username && C.hostile(e.username)) // gracz tylko, gdy nas atakuje (obrona)
    const n = e.name
    if (K.ALWAYS_HOSTILE.has(n)) return true
    if ((n === 'spider' || n === 'cave_spider') && bot.time && !bot.time.isDay) return true // pająki w nocy są wrogie
    return false
  }

  /** Wybór celu: creeper blisko > moby blisko gracza > najbliższy wróg. */
  C.MAX_CHASE = 24
  C.pickTarget = (owner, radius) => {
    let best = null, bestScore = 1e9
    const me = bot.entity.position
    for (const id in bot.entities) {
      const e = bot.entities[id]
      if (!C.isEnemy(e)) continue
      if (K.AVOID.has(e.name)) continue
      const canShoot = U.flag('pvp2') && bot.inventory.items().some(i => i.name === 'bow') && bot.inventory.items().some(i => /arrow$/.test(i.name))
      if (e.name === 'creeper' && ctx.hasWeapon && !ctx.hasWeapon() && !canShoot) continue // bez broni nie walczymy z creeperem — ucieczka
      const d = e.position.distanceTo(me)
      const dOwner = owner ? e.position.distanceTo(owner.position) : 99
      if (d > radius && dOwner > radius) continue
      if (d > C.MAX_CHASE) continue // 3.4.1 (#48): walka i tak kończy się dalej niż 24 bloki – taki cel tylko co sekundę przerywał pracę
      if (Math.abs(e.position.y - me.y) > 6) continue // nie gonić w górę/dół po jaskiniach
      let score = Math.min(d, dOwner + 2)
      if (e.name === 'creeper' && d < 6) score -= 8
      if (dOwner < 5) score -= 4
      if (C.senses && C.senses.attacker && C.senses.attacker.id === e.id && C.t - C.senses.attacker.t < 200) score -= 5 // ten, kto mnie właśnie zranił
      if (U.flag('pvp2')) { // nowe PvP: liczy się zagrożenie, nie tylko odległość
        if (dOwner < 3) score -= 4 // bije właściciela teraz
        if (K.RANGED.has(e.name) && d < 20) score -= 3 // łucznicy ranią z daleka – pierwsi do zdjęcia
        if (e.name === 'creeper' && d < 3.5) score -= 6
        if (e.health != null && e.health <= 6) score -= 2 // dobij słabego
      }
      if (score < bestScore) { bestScore = score; best = e }
    }
    return best
  }

  // BROŃ (zasada Piotrka): na jednego wroga siekiera (mocny cios + krytyk), chyba że wróg trzyma miecz → miecz
  // (szybsze ciosy, nie da się go „przeczekać”); na grupę miecz (szybciej, cios obszarowy). Brak pasującej → najlepszy DPS.
  C.pickWeapon = (target) => {
    const items = bot.inventory.items().filter(it => K.WEAPONS[it.name] && /_(sword|axe)$|^(trident|mace)$/.test(it.name))
    const best = (re) => items.filter(it => re.test(it.name)).sort((a, b) => K.weaponStats(b.name).dmg - K.weaponStats(a.name).dmg)[0]
    const crowd = near(5).length
    const foeSword = target && target.heldItem && /_sword$/.test(target.heldItem.name)
    const want = crowd >= 2 || foeSword ? best(/_sword$/) || best(/_axe$/) : best(/_axe$/) || best(/_sword$/)
    if (want) return want
    let pick = null, bestDps = K.dps(null)
    for (const it of bot.inventory.items()) { const v = K.dps(it.name); if (K.WEAPONS[it.name] && v > bestDps) { bestDps = v; pick = it } }
    return pick
  }
  C.equipBest = () => {
    const best = C.pickWeapon(C.target)
    if (best && heldName() !== best.name) bot.equip(best, 'hand').catch(() => {})
  }

  // ---------- OBRONA PRZED GRACZAMI (właściciel nietykalny) ----------
  // 1. cios od gracza → „mógł to być przypadek” (traktuję jako przypadek); 2. kolejny w ciągu minuty → bronię się
  // (2 min); zabity jednym ciosem → proszę o zwrot rzeczy, odmowa/śmiech → atak. Gdy obrona wyłączona – odchodzę i ostrzegam.
  const P = C.players = {}
  C.hostile = (name) => { const p = P[name]; return !!(p && p.until > Date.now()) }
  C.markHostile = (name, why) => {
    if (!name || U.isOwner(name) || name === bot.username || KU.isFriend(name)) return false // 3.5: kumpel (inny bot) – nigdy
    const p = P[name] = P[name] || { hits: 0 }
    p.until = Date.now() + 120000; p.why = why
    return true
  }
  C.forgive = (name) => { if (P[name]) P[name].until = 0 }
  C.playerHit = (name) => {
    if (!name || U.isOwner(name) || name === bot.username) return null
    if (KU.isFriend(name)) return 'accident' // inny bot z drużyny/kumpel trafił przypadkiem (walczymy obok siebie)
    const p = P[name] = P[name] || { hits: 0 }
    const now = Date.now()
    if (now - (p.lastHit || 0) > 60000) p.hits = 0
    p.hits++; p.lastHit = now
    if (p.hits === 1) return 'accident'
    if (ctx.selfDefense && !ctx.selfDefense()) return 'leave'
    C.markHostile(name, 'bije mnie'); return 'defend'
  }

  C.engage = (e, reason) => {
    if (C.target === e) return
    C.target = e; C.reason = reason || null; C.critAt = -1
    C.equipBest()
  }

  C.stop = () => {
    if (!C.target) return
    C.target = null
    for (const s of ['forward', 'back', 'left', 'right', 'jump', 'sprint']) bot.setControlState(s, false)
    if (C.shieldUp) { try { bot.deactivateItem() } catch (e) {} C.shieldUp = false }
    if (C.bowDrawn) { try { bot.deactivateItem() } catch (e) {} C.bowDrawn = 0 }
    if (bot.pathfinder.goal && ctx.getGoalKind() === 'combat') { bot.pathfinder.setGoal(null); ctx.setGoalKind(null) }
  }

  const ready = () => (C.t - C.lastAttack) >= K.cooldownTicks(heldName())
  // kierunek klawisza → pole obok; w krzak malin / kaktus / lawę się nie cofa ani nie krąży
  const dirCell = (key) => {
    const y = bot.entity.yaw; const f = { x: -Math.sin(y), z: -Math.cos(y) }
    const v = key === 'forward' ? f : key === 'back' ? { x: -f.x, z: -f.z } : key === 'right' ? { x: Math.cos(y), z: -Math.sin(y) } : { x: -Math.cos(y), z: Math.sin(y) }
    return bot.entity.position.offset(Math.round(v.x), 0, Math.round(v.z))
  }
  const unsafe = (key) => !!ctx.dangerAt && U.flag('danger') && ctx.dangerAt(dirCell(key)) > 0
  const press = (key, on) => bot.setControlState(key, !!on && !unsafe(key))
  const offhand = () => bot.inventory.slots[45]
  const hasShield = () => { const off = offhand(); return off && off.name === 'shield' }
  const inv = (n) => bot.inventory.items().find(i => i.name === n)
  const near = (r) => Object.values(bot.entities).filter(e => C.isEnemy(e) && e.position.distanceTo(bot.entity.position) < r)

  // ---- ekwipunek "bossa": totem gdy mało HP, inaczej tarcza w drugiej ręce ----
  const equipGear = ctx.equipGear || (item => { bot.equip(item, 'off-hand').catch(() => {}) })
  C.gear = () => {
    if (C.t % 20 !== 0) return
    const off = offhand(); const offN = off ? off.name : null
    const totem = inv('totem_of_undying'), shield = inv('shield')
    if (totem && bot.health <= 10 && offN !== 'totem_of_undying') equipGear(totem)
    else if (shield && !offN) equipGear(shield)
  }

  // jedzenie w walce: złote jabłko od razu, zwykłe jedzenie gdy nikt nie stoi tuż obok
  C.eating = false
  async function eat (gapOnly) {
    if (C.eating) return
    const food = inv('enchanted_golden_apple') || inv('golden_apple') ||
      (gapOnly ? null : bot.inventory.items().find(i => /^(cooked_|bread|baked_potato|golden_carrot|apple|carrot|pumpkin_pie|mushroom_stew)/.test(i.name)))
    if (!food || (bot.food >= 20 && !food.name.includes('golden_apple'))) return
    C.eating = true
    try {
      if (C.shieldUp) { try { bot.deactivateItem() } catch (e) {} C.shieldUp = false }
      await bot.equip(food, 'hand'); await bot.look(bot.entity.yaw, Math.PI / 2, true).catch(() => {}); await bot.consume()
    } catch (e) {} finally { C.eating = false; C.equipBest() }
  }

  const hit = (e) => {
    if (C.shieldUp) { try { bot.deactivateItem() } catch (err) {} C.shieldUp = false }
    bot.attack(e)
    C.lastAttack = C.t
    C.critAt = -1
  }
  const shield = (on) => {
    if (!hasShield() || C.eating) return
    if (on && !C.shieldUp) { try { bot.activateItem(true) } catch (err) {} C.shieldUp = true }
    if (!on && C.shieldUp) { try { bot.deactivateItem() } catch (err) {} C.shieldUp = false }
  }

  C.tick = () => {
    C.t++
    C.gear()
    let e = C.target
    if (!e) return
    if (!e.isValid || !bot.entities[e.id]) { C.stop(); return }
    if (C.reason === 'hold') {
      const target = C.pickTarget(null, 5)
      if (!target) { C.stop(); return }
      C.target = target
      stopMove()
      bot.lookAt(target.position.offset(0, (target.height || 1.8) * 0.85, 0), true).catch(() => {})
      if (eyeDist(target) <= 3 && ready() && !C.eating) hit(target)
      else shield(true)
      return
    }
    // przełącz na najbliższego (np. zombie z boku), chyba że to cel ręczny
    if (C.t % 10 === 0 && C.reason !== 'manual') {
      const n = C.pickTarget(null, 6)
      if (n && n !== e && n.position.distanceTo(bot.entity.position) + 1.5 < e.position.distanceTo(bot.entity.position)) { C.target = e = n; C.critAt = -1 }
    }
    const d = eyeDist(e)
    if (d > C.MAX_CHASE) { C.stop(); return }
    if (C.eating) return
    const crowd = near(5).length
    // Odruch grupowy wybiera drogę z dala od wszystkich przeciwników.
    if (C.reason === 'defend' && crowd >= 2 && (bot.health <= 12 || !C.canTake(crowd))) {
      C.stop()
      return
    }

    // HP: złote jabłko w walce, odwrót przy realnym zagrożeniu
    if (bot.health <= 10) eat(true)
    const lowHp = bot.health <= 8 || (bot.health <= 12 && crowd >= 2)
    if (lowHp && !ctx.ownerInDanger()) { C.stop(); ctx.retreatFrom(e); if (crowd === 0) eat(false); return }

    // nie wchodzimy za utopcem do wody — czekamy na brzegu
    if (e.name === 'drowned' && !bot.entity.isInWater && bot.blockAt(e.position) && bot.blockAt(e.position).name === 'water' && d > 3.2) {
      stopMove(); shield(true); return
    }

    // nowe PvP: łuk na dystans (creeper i łucznicy z daleka; bez podchodzenia pod wybuch)
    if (U.flag('pvp2') && bowShot(e, d)) return
    if (C.bowDrawn) { try { bot.deactivateItem() } catch (err) {} C.bowDrawn = 0; C.equipBest() }

    bot.lookAt(e.position.offset(0, (e.height || 1.8) * 0.85, 0), true).catch(() => {})

    // creeper: uderz i odskocz (tarcza blokuje wybuch z przodu)
    if (e.name === 'creeper') {
      // CREEPER: czas i odległość RAZEM. Zapalony wybucha po 30 tickach (1,5 s); bezpiecznie jest od ~6 bloków.
      // Ucieczka sprintem to ~0,28 bloku/tick → potrzebuję (6 − odległość) / 0,28 ticków. Gdy zostało mniej (z zapasem)
      // → uciekaj teraz (odwrócony, sprint do przodu, nie w krzaki). Gdy czasu dużo i pasek gotowy → uderz (odrzut) i odskocz.
      if (U.flag('creeper')) {
        const lit = C.creeperPrimed(e)
        if (lit && !C.fuse.has(e.id)) C.fuse.set(e.id, C.hiss.get(e.id) ?? C.t)
        if (!lit) C.fuse.delete(e.id)
        const left = lit ? 30 - (C.t - C.fuse.get(e.id)) : Infinity
        const need = Math.max(0, 6 - d) / 0.28
        if (lit && left <= need + 4) { escape(e); return }
        if (C.retreat > 0) { C.retreat--; escape(e); return }
        stopMove()
        if (d > 3.0) { if (!lit || d > 6) { shield(false); approach(e, d) } else escape(e); return }
        if (ready() && left > need + 8) { hit(e); C.retreat = 12 } else { escape(e) }
        return
      }
      if (C.retreat > 0) {
        C.retreat--
        bot.setControlState('forward', false); press('back', true); bot.setControlState('sprint', false)
        shield(true)
        return
      }
      bot.setControlState('back', false)
      if (d > 3.0) { shield(false); approach(e, d); return }
      if (ready()) { stopMove(); hit(e); C.retreat = 14 } else { press('back', true); shield(true) }
      return
    }

    if (d > 3.1) { approach(e, d); return }
    if (ctx.getGoalKind() === 'combat' && bot.pathfinder.goal) { bot.pathfinder.setGoal(null); ctx.setGoalKind(null) }

    // czekając na pasek ataku: tarcza + krążenie (strafe) i trzymanie dystansu ~2.8 (zasięg moba jest mniejszy niż gracza)
    if (!ready()) {
      bot.setControlState('sprint', false)
      bot.setControlState('forward', false)
      press('back', d < 2.4)
      if (C.t % 25 === 0 || unsafe(C.strafeDir > 0 ? 'left' : 'right')) C.strafeDir = -C.strafeDir
      press(C.strafeDir > 0 ? 'left' : 'right', true)
      bot.setControlState(C.strafeDir > 0 ? 'right' : 'left', false)
      if (d < 3.5 || K.RANGED.has(e.name)) shield(true)
      return
    }
    bot.setControlState('back', false); bot.setControlState('left', false); bot.setControlState('right', false)

    // przy tłumie: cios ze sprintem (odrzut, "w-tap"), pojedynczo: krytyk (wyskok -> cios przy spadaniu)
    const inWater = bot.entity.isInWater
    if (crowd >= 2 || inWater || !ctx.critsEnabled()) {
      if (C.wtap !== C.lastAttack) { C.wtap = C.lastAttack; bot.setControlState('forward', true); bot.setControlState('sprint', true); return }
      hit(e); bot.setControlState('forward', false); bot.setControlState('sprint', false); return
    }
    if (C.critAt < 0 && bot.entity.onGround) {
      bot.setControlState('sprint', false)
      bot.setControlState('jump', true)
      C.critAt = C.t
      return
    }
    if (C.critAt >= 0) {
      bot.setControlState('jump', false)
      const falling = !bot.entity.onGround && bot.entity.velocity.y < -0.05
      if (falling || C.t - C.critAt > 12) hit(e)
      return
    }
    hit(e)
  }

  // ŁUK: naciąg ~1 s, celowanie z wyprzedzeniem (prędkość celu × czas lotu) i poprawką na opadanie strzały
  const bow = () => bot.inventory.items().find(i => i.name === 'bow')
  const arrows = () => bot.inventory.items().some(i => /arrow$/.test(i.name))
  function bowShot (e, d) {
    const wantBow = bow() && arrows() && d > 5 && d < 26 && (e.name === 'creeper' || K.RANGED.has(e.name) || d > 9) && !(bot.entity.isInWater)
    if (!wantBow) return false
    stopMove()
    if (!heldName() || heldName() !== 'bow') { bot.equip(bow(), 'hand').catch(() => {}); return true }
    const flight = d / 2.8 // ticki lotu strzały przy pełnym naciągu
    const v = e.velocity || { x: 0, y: 0, z: 0 }
    const aim = e.position.offset(v.x * flight, (e.height || 1.8) * 0.6 + 0.025 * flight * flight, v.z * flight)
    bot.lookAt(aim, true).catch(() => {})
    if (!C.bowDrawn) { try { bot.activateItem() } catch (err) {} C.bowDrawn = C.t; return true }
    if (C.t - C.bowDrawn >= 22) { try { bot.deactivateItem() } catch (err) {} C.bowDrawn = 0; C.lastAttack = C.t }
    return true
  }

  /** Ucieczka od celu: odwróć się i sprintuj do przodu (do tyłu nie da się sprintować); tarcza gdy jest; nie w krzaki. */
  function escape (e) {
    if (ctx.getGoalKind() === 'combat' && bot.pathfinder.goal) { bot.pathfinder.setGoal(null); ctx.setGoalKind(null) }
    const me = bot.entity.position; const away = me.minus(e.position); const L = Math.max(0.1, Math.hypot(away.x, away.z))
    bot.lookAt(me.offset(away.x / L * 4, 1.6, away.z / L * 4), true).catch(() => {})
    bot.setControlState('back', false); bot.setControlState('left', false); bot.setControlState('right', false)
    press('forward', true); bot.setControlState('sprint', !unsafe('forward'))
    if (unsafe('forward')) press(unsafe('left') ? 'right' : 'left', true)
  }

  function approach (e, d) {
    bot.setControlState('back', false)
    if (ctx.getGoalKind() !== 'combat' || !bot.pathfinder.goal) {
      // 3.4.0 (#33): pościg zawsze z bezpiecznymi zasadami ruchu (bez kopania i wież, z ochroną budowli) –
      // wcześniej brał te, które zostały po poprzednim zadaniu, a zaraz po wejściu domyślne z biblioteki (kopią ściany)
      if (ctx.safeMoves) bot.pathfinder.setMovements(ctx.safeMoves())
      bot.pathfinder.setGoal(new goals.GoalFollow(e, 2), true)
      ctx.setGoalKind('combat')
    }
    bot.setControlState('sprint', d > 5)
    // zygzak przeciw łucznikom + tarcza
    if (K.RANGED.has(e.name) && d > 5) {
      shield(true)
      if (C.t % 12 === 0) C.strafeDir = -C.strafeDir
      bot.setControlState(C.strafeDir > 0 ? 'left' : 'right', true)
      bot.setControlState(C.strafeDir > 0 ? 'right' : 'left', false)
    } else { shield(false); bot.setControlState('left', false); bot.setControlState('right', false) }
  }

  function stopMove () {
    if (ctx.getGoalKind() === 'combat' && bot.pathfinder.goal) { bot.pathfinder.setGoal(null); ctx.setGoalKind(null) }
    for (const s of ['forward', 'back', 'left', 'right', 'sprint']) bot.setControlState(s, false)
  }

  /** Ocena siły: czy opłaca się walczyć z grupą (pancerz, broń, HP). */
  // ---------- ZMYSŁY (2.7): dźwięki z serwera i źródło każdego obrażenia ----------
  // Słyszy jak gracz: syk creepera (pewny zapłon, zamiast zgadywania z metadanych), wybuchy, strzały z łuku,
  // kroki i odgłosy potworów za ścianą. Przy każdym trafieniu wie, KTO/CO go zraniło i skąd.
  C.hiss = new Map()
  C.fuse = new Map()
  const creeperKeys = bot.registry.entitiesByName.creeper?.metadataKeys || []
  const swell = creeperKeys.indexOf('swell_dir')
  const ignited = creeperKeys.indexOf('is_ignited')
  const explicitlyPrimed = e => e.metadata?.[swell] === 1 || e.metadata?.[ignited] === true
  C.creeperPrimed = e => e?.name === 'creeper' && (explicitlyPrimed(e) || C.t - (C.hiss.get(e.id) ?? -Infinity) < 34)
  const onEntityUpdate = e => {
    if (e.name !== 'creeper') return
    if (explicitlyPrimed(e)) {
      if (!C.fuse.has(e.id)) C.fuse.set(e.id, C.hiss.get(e.id) ?? C.t)
    } else if (e.metadata?.[swell] === -1) onEntityGone(e)
  }
  const onEntityGone = e => { C.hiss.delete(e.id); C.fuse.delete(e.id) }
  bot.on('entityUpdate', onEntityUpdate)
  bot.on('entityGone', onEntityGone)
  const S = C.senses = { heard: [], hurt: [], attacker: null }
  const SOUND_KIND = [[/creeper\.primed/, 'syk creepera'], [/generic\.explode|\.explode$/, 'wybuch'], [/(skeleton|stray|bogged|pillager)\.shoot|crossbow\.shoot|arrow\.shoot/, 'strzał'],
    [/zombie\.(ambient|step|hurt)|husk\.|drowned\./, 'zombie'], [/skeleton\.(ambient|step)|stray\.|bogged\./, 'szkielet'], [/spider\.(ambient|step)/, 'pająk'], [/creeper\.(hurt|death)/, 'creeper'],
    [/enderman\./, 'enderman'], [/witch\./, 'wiedźma'], [/phantom\./, 'fantom'], [/lava\.(ambient|pop)/, 'lawa']]
  const pushCap = (arr, x, n) => { arr.push(x); if (arr.length > n) arr.shift() }
  const hear = (name, pos, source) => {
    if (typeof name !== 'string' || !bot.entity || !pos) return
    name = name.replace(/^minecraft:/, '')
    const k = SOUND_KIND.find(([re]) => re.test(name)); if (!k) return
    const d = pos.distanceTo(bot.entity.position); if (d > 24) return
    const ev = { what: k[1], sound: name, pos: U.arr(pos), d: Math.round(d), t: Date.now() }
    pushCap(S.heard, ev, 40)
    if (k[1] === 'syk creepera') { // zapłon pewny: przypisz do creepera najbliżej dźwięku
      const cr = source?.name === 'creeper' ? source : Object.values(bot.entities).filter(e => e.name === 'creeper' && e.position.distanceTo(pos) < 3).sort((a, b) => a.position.distanceTo(pos) - b.position.distanceTo(pos))[0]
      if (cr) {
        C.hiss.set(cr.id, C.t)
        if (!C.fuse.has(cr.id)) C.fuse.set(cr.id, C.t)
      }
    }
    if ((k[1] === 'syk creepera' && d < 10) || (k[1] === 'wybuch' && d < 16)) U.emit('heard', ev)
  }
  const sounds = bot.registry.sounds || {}
  // Pakiet z opcjonalnym sound holderem zwraca indeks od zera; tabele części wersji zaczynają się od 1.
  const holderOffset = !sounds[0] && sounds[1] ? 1 : 0
  const soundName = pk => pk.sound?.data?.soundName ?? pk.soundName ??
    (pk.sound?.soundId != null ? sounds[pk.sound.soundId + holderOffset]?.name : sounds[pk.soundId]?.name)
  const onSound = pk => hear(soundName(pk), new Vec3(pk.x / 8, pk.y / 8, pk.z / 8))
  const onEntSound = (pk) => {
    const source = bot.entities[pk.entityId]
    if (source) hear(soundName(pk), source.position, source)
  }
  const onExplosion = (pk) => { try { const c = pk.center || pk; if (c && c.x != null) hear('entity.generic.explode', new Vec3(c.x, c.y, c.z)) } catch (e) {} }
  // obrażenia: pakiet damage_event (kto zadał i czym) + różnica życia; bez sprawcy – przyczyna z otoczenia
  let lastHp = bot.health
  const envCause = () => {
    const e = bot.entity; const at = (dy) => { const b = bot.blockAt(e.position.offset(0, dy, 0)); return b ? b.name : '' }
    if (/lava/.test(at(0)) || /lava/.test(at(1))) return 'lawa'
    if (e.onFire) return 'ogień'
    if (/sweet_berry_bush/.test(at(0)) || /sweet_berry_bush/.test(at(1))) return 'krzak malin'
    if (/cactus/.test([at(0), at(-1)].join())) return 'kaktus'
    if (/magma_block/.test(at(-1))) return 'magma'
    if (bot.oxygenLevel === 0) return 'tonięcie'
    if (bot.food === 0) return 'głód'
    if (C._fallFrom != null && C._fallFrom - e.position.y > 3) return 'upadek z ' + Math.round(C._fallFrom - e.position.y) + ' bloków'
    return null
  }
  const onDamage = (pk) => {
    if (!bot.entity || pk.entityId !== bot.entity.id) return
    const cause = pk.sourceCauseId ? bot.entities[pk.sourceCauseId - 1] : null
    const direct = pk.sourceDirectId ? bot.entities[pk.sourceDirectId - 1] : null
    const src = pk.sourcePosition || (cause && cause.position) || (direct && direct.position) || null
    const by = cause ? (cause.username || cause.name) : direct ? direct.name : envCause() || 'nieznane'
    const h = { by, via: direct && direct !== cause ? direct.name : null, from: src ? U.arr(new Vec3(src.x, src.y, src.z)) : null, hp: Math.round(bot.health), t: Date.now() }
    pushCap(S.hurt, h, 20)
    if (cause && C.isEnemy(cause)) S.attacker = { id: cause.id, t: C.t }
    if (cause && cause.type === 'player' && cause.username && ctx.onPlayerHit) ctx.onPlayerHit(cause.username, C.playerHit(cause.username), cause)
    if (Date.now() - (S._emitT || 0) > 4000) { S._emitT = Date.now(); U.emit('hurt', h) }
  }
  const onHealth = () => { lastHp = bot.health }
  const onMove = () => { const e = bot.entity; if (!e) return; if (e.onGround || e.isInWater) C._fallFrom = null; else if (C._fallFrom == null || e.position.y > C._fallFrom) C._fallFrom = e.position.y }
  const cl = bot._client && bot._client.on ? bot._client : null
  const packets = { sound_effect: onSound, named_sound_effect: onSound, entity_sound_effect: onEntSound, explosion: onExplosion, damage_event: onDamage }
  if (cl) for (const [name, handler] of Object.entries(packets)) cl.on(name, handler)
  bot.on('health', onHealth)
  C.physics = onMove
  /** Krótko dla AI i dziennika: co słyszę i co mnie ostatnio zraniło. */
  C.perception = () => {
    const now = Date.now()
    const heard = S.heard.filter(h => now - h.t < 20000).slice(-6).map(h => `${h.what} ${h.d} m`)
    const hurt = S.hurt.filter(h => now - h.t < 30000).slice(-3).map(h => h.by + (h.via ? ' (' + h.via + ')' : ''))
    return { heard, hurt }
  }
  C.lastHurt = () => S.hurt[S.hurt.length - 1] || null
  C.dispose = () => {
    bot.removeListener('entityUpdate', onEntityUpdate); bot.removeListener('entityGone', onEntityGone)
    bot.removeListener('health', onHealth); bot.removeListener('physicsTick', onMove)
    if (cl) for (const [name, handler] of Object.entries(packets)) cl.removeListener(name, handler)
  }

  C.power = () => {
    let armor = 0
    for (const sl of [5, 6, 7, 8]) { const it = bot.inventory.slots[sl]; if (it) armor += /netherite/.test(it.name) ? 3 : /diamond/.test(it.name) ? 3 : /iron|chainmail/.test(it.name) ? 2 : 1 }
    const w = K.dps(heldName()) || 1
    return { armor, dps: w, hp: bot.health, shield: hasShield() }
  }
  C.canTake = (n) => { const p = C.power(); const cap = 1 + Math.floor(p.armor / 3) + (p.shield ? 1 : 0) + (p.dps > 6 ? 1 : 0); return n <= 1 ? p.hp >= 7 : (n <= cap && p.hp >= 12) }

  return C
}

module.exports = { createCombat }
