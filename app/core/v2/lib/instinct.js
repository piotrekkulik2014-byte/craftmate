// INSTYNKT — sprawdzany co tick mózgu (200 ms) i co tick fizyki dla lawy/ognia. Najwyższy priorytet:
// lawa/ogień, tonięcie, pustka, creeper obok, mało HP przy wrogach (ucieczka + złote jabłko), walka w obronie
// siebie i Piotrka (walka Java z cooldownem z combat.js). Każdy odruch ma limit czasu i kończy się sam,
// a przerwane zadanie wraca automatycznie.
'use strict'
const U = require('./util')
const { Vec3 } = U
const { goals } = require('mineflayer-pathfinder')

function createInstinct (ctx) {
  const { bot, combat, move, world } = ctx
  const I = { last: {}, hp: [] }
  const cool = (k, ms) => Date.now() - (I.last[k] || 0) < ms
  const enemies = (r) => Object.values(bot.entities).filter(e => e.isValid !== false && combat.isEnemy(e) && e.position.distanceTo(bot.entity.position) < r)
  const hpDrop = () => { const now = Date.now(); I.hp = I.hp.filter(h => now - h[0] < 2500); return I.hp.length ? Math.max(...I.hp.map(h => h[1])) - bot.health : 0 }
  bot.on('health', () => I.hp.push([Date.now(), bot.health]))

  const blk = (dy) => bot.blockAt(bot.entity.position.offset(0, dy, 0))
  // 3.4.0: ciało bota ma 0,6 bloku szerokości – stojąc przy brzegu, zahacza o lawę w sąsiednim bloku, choć blok pod
  // środkiem to powietrze. Wcześniej odruch patrzył tylko na środek i bot ginął w lawie, stojąc w miejscu.
  const LAVA_RE = /lava/
  I.touchesLava = () => {
    const p = bot.entity.position
    for (const dx of [-0.3, 0.3]) for (const dz of [-0.3, 0.3]) for (const dy of [0.05, 0.9, 1.7]) { const b = bot.blockAt(p.offset(dx, dy, dz)); if (b && LAVA_RE.test(b.name)) return true }
    return false
  }
  const lavaBeside = (p) => [[1, 0], [-1, 0], [0, 1], [0, -1]].reduce((n, [dx, dz]) => n + [0, 1].filter(dy => { const b = bot.blockAt(p.offset(dx, dy, dz)); return b && LAVA_RE.test(b.name) }).length, 0)
  function safeSpot (r) {
    const me = bot.entity.position.floored(); let best = null, bd = 1e9
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) for (let dy = -1; dy <= 2; dy++) {
      const p = me.offset(dx, dy, dz)
      if (!ctx.move.fits(p)) continue // ta sama miara ciała (stopy + głowa + podłoże) co w ruchu (bez niebezpiecznych bloków)
      const d = Math.abs(dx) + Math.abs(dz) + Math.abs(dy) * 1.5 + lavaBeside(p) * 3 // 3.4.0: nie tuż przy lawie
      if (d < bd) { bd = d; best = p }
    }
    return best
  }
  // 3.4.0: gdy w pobliżu nie ma suchego miejsca (dół z wodą przy jeziorze lawy) – najbliższy blok z wodą/powietrzem
  // bez lawy obok; a gdy i takiego brak – kierunek od lawy, której ciało dotyka
  const OPEN_RE = /^(air|cave_air|water)$/
  function escapeSpot (r) {
    const me = bot.entity.position.floored(); let best = null, bd = 1e9
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) for (let dy = -1; dy <= 1; dy++) {
      const p = me.offset(dx, dy, dz); const a = bot.blockAt(p), b = bot.blockAt(p.offset(0, 1, 0))
      if (!a || !b || !OPEN_RE.test(a.name) || !OPEN_RE.test(b.name) || lavaBeside(p)) continue
      const d = Math.abs(dx) + Math.abs(dz) + Math.abs(dy) * 1.5
      if (d < bd) { bd = d; best = p }
    }
    return best
  }
  async function awayFromLava (sig, ms) {
    const p = bot.entity.position; let vx = 0, vz = 0
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const dy of [0, 1]) {
      const b = bot.blockAt(p.floored().offset(dx, dy, dz)); if (!b || !LAVA_RE.test(b.name)) continue
      vx += p.x - (b.position.x + 0.5); vz += p.z - (b.position.z + 0.5)
    }
    if (!vx && !vz) { bot.setControlState('jump', true); await U.sleep(ms); bot.clearControlStates(); return }
    await bot.look(Math.atan2(-vx, -vz), 0, true).catch(() => {})
    bot.setControlState('forward', true); bot.setControlState('sprint', true); bot.setControlState('jump', true)
    const t0 = Date.now(); while (Date.now() - t0 < ms && !sig.aborted && I.touchesLava()) await U.sleep(50)
    await U.sleep(150); bot.clearControlStates()
  }
  async function dash (sig, p, ms) {
    const t0 = Date.now()
    while (Date.now() - t0 < ms) {
      if (sig.aborted) break
      await bot.lookAt(p.offset(0.5, 1, 0.5), true).catch(() => {})
      bot.setControlState('forward', true); bot.setControlState('sprint', true); bot.setControlState('jump', true)
      if ((bot.entity.position.floored().equals(p) || bot.entity.position.distanceTo(p.offset(0.5, 0, 0.5)) < 0.7) && !I.touchesLava()) break
      await U.sleep(100)
    }
    bot.clearControlStates()
  }
  async function eatGapple () {
    const g = bot.inventory.items().find(i => /golden_apple/.test(i.name)); if (!g) return false
    try { await bot.equip(g, 'hand'); await bot.consume(); return true } catch (e) { return false }
  }
  // 3.4.0 (#34): do bazy tylko wtedy, gdy droga nie prowadzi obok wroga – kierunek do bazy „od wroga” (kąt > 90°)
  // albo wróg na tyle z boku, że prosta do bazy mija go o co najmniej 6 bloków. Inaczej uciekamy od wroga.
  I.awayFrom = (me, to, foe) => {
    const ax = to.x - me.x, az = to.z - me.z, bx = foe.x - me.x, bz = foe.z - me.z
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz)
    if (lb < 0.5) return false // wróg nad/pod nami – nie wiadomo, gdzie „od niego”
    if (la < 0.5) return true
    const cos = (ax * bx + az * bz) / (la * lb)
    return cos <= 0 || lb * Math.sqrt(Math.max(0, 1 - cos * cos)) >= 6
  }
  const nearest = (list) => list.slice().sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))[0]
  async function flee (sig, from, ms) {
    if (U.flag('danger')) await move.clearDanger(sig, 1) // krzaki malin przy nogach – zanim zaczną ranić w ucieczce
    const base = world.base()
    const me = bot.entity.position
    bot.pathfinder.setMovements(move.moves.safe) // przed celem: zmiana ruchów po ustawieniu celu kasuje wyliczoną trasę
    if (base && base.distanceTo(me) > 8 && (!from || (base.distanceTo(from.position) > 10 && I.awayFrom(me, base, from.position)))) bot.pathfinder.setGoal(new goals.GoalNear(base.x, base.y, base.z, 2))
    else if (from) bot.pathfinder.setGoal(new goals.GoalInvert(new goals.GoalFollow(from, 14)), true)
    const t0 = Date.now()
    try { while (Date.now() - t0 < ms && !sig.aborted) { if (from && (!from.isValid || from.position.distanceTo(bot.entity.position) > 16)) break; await U.sleep(200) } } finally { bot.pathfinder.setGoal(null); bot.clearControlStates() }
  }

  // --- pomocnicze dla nowych instynktów ---
  let fallTop = null
  I.physics = () => { const e = bot.entity; if (!e) return; if (e.onGround || e.isInWater) fallTop = e.position.y; else if (fallTop == null || e.position.y > fallTop) fallTop = e.position.y }
  const fallStart = () => (fallTop == null ? bot.entity.position.y : fallTop)
  const closeFoes = () => enemies(8).filter(e => Math.abs(e.position.y - bot.entity.position.y) <= 3)
  const surrounded = (foes) => {
    const me = bot.entity.position
    return new Set(foes.map(f => {
      const d = f.position.minus(me)
      return Math.round(Math.atan2(d.z, d.x) / (Math.PI / 2))
    }).map(sector => (sector + 4) % 4)).size >= 3
  }
  async function retreatGroup (sig) {
    combat.stop()
    try {
      if (bot.health <= 10) await eatGapple()
      for (let attempt = 0; attempt < 2 && closeFoes().length; attempt++) {
        U.check(sig)
        if (!await move.retreatFromGroup(sig, closeFoes)) break
      }
      const foes = closeFoes()
      if (foes.length < 2) return
      const exit = ctx.act.enclosureExit()
      if (exit && (await ctx.act.escapeEnclosure(sig, exit)).ok) return
      const me = bot.entity.position.floored()
      const headroom = [2, 3, 4].every(y => /^(air|cave_air|void_air)$/.test(bot.blockAt(me.offset(0, y, 0))?.name || ''))
      if (U.flag('instinct2') && surrounded(foes) && headroom && !world.buildingAt(me, 1) &&
        ctx.act.count('SCAFFOLD') >= 3 && !cool('słup', 20000)) {
        I.last['słup'] = Date.now()
        await pillar(sig, 3)
      }
      const target = combat.pickTarget(null, 5)
      if (target) {
        combat.engage(target, 'hold')
        await U.wait(sig, 1300)
      }
    } finally { combat.stop(); move.stop() }
  }
  /** Słup: skok i blok pod siebie, n razy (tylko bloki „rusztowania”: ziemia, bruk…). */
  async function pillar (sig, n) {
    for (let i = 0; i < n && !sig.aborted; i++) {
      const it = bot.inventory.items().find(x => /^(dirt|cobblestone|cobbled_deepslate|netherrack|andesite|diorite|granite|tuff)$/.test(x.name)); if (!it) break
      await bot.equip(it, 'hand').catch(() => {})
      await bot.look(bot.entity.yaw, -Math.PI / 2, true).catch(() => {})
      const y0 = Math.floor(bot.entity.position.y)
      bot.setControlState('jump', true)
      const t0 = Date.now(); while (bot.entity.position.y < y0 + 1 && Date.now() - t0 < 800) await U.sleep(30)
      const below = bot.blockAt(bot.entity.position.offset(0, -1, 0).floored().offset(0, -0, 0))
      const ref = bot.blockAt(new Vec3(Math.floor(bot.entity.position.x), y0 - 1, Math.floor(bot.entity.position.z)))
      try { if (ref && below && below.boundingBox !== 'block') await bot.placeBlock(ref, new Vec3(0, 1, 0)) } catch (e) {}
      bot.setControlState('jump', false); await U.sleep(250)
      if (ctx.world && ctx.world.expect) ctx.world.expect(new Vec3(Math.floor(bot.entity.position.x), y0, Math.floor(bot.entity.position.z)), 'słup (osaczony)', 'temp')
    }
  }

  /** Zwraca odruch do wykonania (albo null). cur = to, co mózg teraz robi. */
  I.check = (cur) => {
    const e = bot.entity; if (!e) return null
    if (ctx.creative && ctx.creative()) return null // kreatywny: nieśmiertelny – odruchy niepotrzebne
    const feet = blk(0), head = blk(1)
    // 1) lawa / ogień
    if ((feet && /lava/.test(feet.name)) || (head && /lava/.test(head.name)) || I.touchesLava() || (e.onFire && !cool('ogień', 3000))) {
      if (!cool('lawa', 400)) {
        I.last.lawa = Date.now()
        return { kind: 'lawa', urgent: true, label: 'wychodzę z lawy/ognia', run: async (sig) => {
          const s = safeSpot(4) || escapeSpot(3); if (s) await dash(sig, s, 2500); else await awayFromLava(sig, 1200)
          if (bot.health < 10) await eatGapple()
          const w = bot.inventory.items().find(i => i.name === 'water_bucket')
          if (w && bot.entity.onFire) { try { await bot.equip(w, 'hand'); await bot.look(bot.entity.yaw, -Math.PI / 2, true); bot.activateItem() } catch (err) {} }
          I.last['ogień'] = Date.now()
        } }
      }
    }
    // 1b) NOWE INSTYNKTY: spadanie z wysokości z wiadrem wody → woda pod nogi tuż przed ziemią (MLG), potem zabierz ją
    if (U.flag('instinct2') && e.velocity && e.velocity.y < -0.7 && !e.isInWater && !cool('mlg', 3000)) {
      const bucket = bot.inventory.items().find(i => i.name === 'water_bucket')
      const ground = (() => { for (let dy = 1; dy <= 24; dy++) { const b = bot.blockAt(e.position.offset(0, -dy, 0)); if (b && b.boundingBox === 'block') return dy } return 99 })()
      if (bucket && ground >= 2 && ground <= 6 && fallStart() - e.position.y + ground > 5) {
        I.last.mlg = Date.now()
        return { kind: 'mlg', urgent: true, label: 'ląduję w wodzie (wiadro)', run: async (sig) => {
          try {
            await bot.equip(bucket, 'hand'); await bot.look(bot.entity.yaw, -Math.PI / 2, true)
            const t0 = Date.now()
            while (Date.now() - t0 < 2500 && !sig.aborted && !bot.entity.onGround) {
              const b = bot.blockAt(bot.entity.position.offset(0, -2, 0)); if (b && b.boundingBox === 'block') { bot.activateItem(); break }
              await U.sleep(20)
            }
            await U.sleep(600)
            const w = bot.findBlock({ matching: bot.registry.blocksByName.water?.id ?? -1, maxDistance: 3 })
            const empty = bot.inventory.items().find(i => i.name === 'bucket')
            if (w && empty) { await bot.equip(empty, 'hand'); await bot.lookAt(w.position.offset(0.5, 0.5, 0.5), true); bot.activateItem() }
          } catch (err) {}
        } }
      }
    }
    // 1c) NOWE INSTYNKTY: płonę, a obok jest woda → biegnę do wody
    if (U.flag('instinct2') && e.onFire && !e.isInWater && !cool('woda', 4000)) {
      const w = bot.findBlock({ matching: bot.registry.blocksByName.water?.id ?? -1, maxDistance: 8 })
      if (w) { I.last.woda = Date.now(); return { kind: 'woda', urgent: true, label: 'płonę – biegnę do wody', run: (sig) => dash(sig, w.position, 3000) } }
    }
    // 1d) stoję w czymś, co rani (krzak malin, kaktus obok, magma…) → najpierw usuń (krzak/pajęczyna), inaczej wyjdź
    //     na najbliższe pole bez niebezpieczeństwa (zamiast stać i tracić HP, także w trakcie ucieczki)
    if (U.flag('danger') && move.danger(e.position) > 0 && move.danger(e.position) !== Infinity && !cool('kolce', 1500)) {
      I.last.kolce = Date.now()
      return { kind: 'kolce', urgent: true, label: 'wychodzę z ' + ((blk(0) || {}).name || 'niebezpiecznego miejsca'), run: async (sig) => {
        await move.clearDanger(sig, 1)
        if (move.danger(bot.entity.position) > 0) { const s = safeSpot(3); if (s) await dash(sig, s, 2000) }
      } }
    }
    // Uwięzienie wykrywamy również bez aktywnego zadania. Przy wodzie reagujemy przed utratą tlenu.
    // Bot, który właśnie kopie (schody w dół, jaskinia, praca ze zgodą na kopanie), nie jest uwięziony – sam stoi
    // w wykopanym przejściu; odruch przerywałby mu pracę co pół sekundy. Wyjątek: woda przy głowie.
    const digging = cur?.type === 'job' && (/^(stairs|cave|escapeUp|escapeEnclosure)$/.test(cur.job?.kind) || cur.job?.grants?.dig || cur.job?.grants?.digDown)
    const wet = /water/.test(head?.name || '')
    if (!bot.isSleeping && cur?.kind !== 'zamknięcie' && (!digging || wet) && !cool('zamknięcie', 1200) && !cool('sprawdź wyjście', 500)) {
      I.last['sprawdź wyjście'] = Date.now()
      let exit = ctx.act.enclosureExit()
      // 3.5: dół bez sufitu – dopiero gdy bot stoi w nim ≥ 3 s i nie idzie (pathfinder sam może jeszcze znaleźć drogę)
      if (exit && exit.pit) {
        if (!I.pitAt || !I.pitAt.equals(exit.start)) { I.pitAt = exit.start; I.pitT = Date.now(); exit = null } else if (Date.now() - I.pitT < 3000 || bot.pathfinder.isMoving()) exit = null
      } else I.pitAt = null
      if (exit) {
        I.last['zamknięcie'] = Date.now()
        return { kind: 'zamknięcie', urgent: true, label: 'wydostaję się z zamknięcia', run: async (sig) => {
          const result = await ctx.act.escapeEnclosure(sig, exit)
          if (!result.ok) I.last['zamknięcie'] = Date.now()
          return result
        } }
      }
    }
    // 2) tonięcie
    if (cur?.kind !== 'zamknięcie' && bot.oxygenLevel != null && bot.oxygenLevel < 8 && head && /water/.test(head.name) && !cool('tonę', 1500)) {
      I.last['tonę'] = Date.now()
      return { kind: 'tonę', urgent: true, label: 'wypływam po powietrze', run: async (sig) => {
        const t0 = Date.now(); move.diving = false
        while (Date.now() - t0 < 5000 && !sig.aborted) {
          const h = blk(1); if (!h || !/water/.test(h.name)) break
          bot.setControlState('jump', true); await bot.look(bot.entity.yaw, Math.PI / 2.5, true).catch(() => {}); await U.sleep(150)
        }
        bot.clearControlStates()
        const s = safeSpot(5); if (s) await dash(sig, s, 2500)
      } }
    }
    // 3) pustka
    const minY = (bot.game && bot.game.minY != null ? bot.game.minY : -64)
    if (e.position.y < minY + 2) return null // tu już nic się nie da zrobić
    const foes = enemies(10)
    // 4) creeper tuż obok
    const creeper = foes.find(f => f.name === 'creeper' && f.position.distanceTo(e.position) < (combat.creeperPrimed(f) ? 6 : 4))
    if (creeper && !cool('creeper', 1500) && (combat.creeperPrimed(creeper) || !ctx.hasWeapon() || bot.health < 12)) {
      I.last.creeper = Date.now()
      return { kind: 'creeper', urgent: true, label: 'odskakuję od creepera', run: (sig) => flee(sig, creeper, 3000) }
    }
    if (cur?.kind === 'zamknięcie') return null
    const crowd = closeFoes()
    if (crowd.length >= 2 && (bot.health <= 12 || !combat.canTake(crowd.length) || surrounded(crowd))) {
      if (cur?.kind === 'odwrót grupowy' || cool('odwrót grupowy', 1200)) return null
      I.last['odwrót grupowy'] = Date.now()
      return { kind: 'odwrót grupowy', urgent: true, label: `szukam wyjścia przed grupą (${crowd.length})`, run: retreatGroup }
    }
    // 5) mało HP przy wrogach / gwałtowna utrata HP
    // 3.4.1 (#65): próg jak w walce (≤ 8 HP i Piotrek nie jest w opałach) – wcześniej walka przy 7–8 HP od razu się
    // poddawała, a odruch kończył się i kasował cofanie: bot stał przy zombie bez ciosów i bez odwrotu
    const weakNow = bot.health <= 8 && !(ctx.ownerInDanger && ctx.ownerInDanger())
    if (foes.length && (bot.health <= 6 || weakNow || (hpDrop() >= 6 && bot.health <= 12)) && !cool('uciekam', 4000) && !(cur && cur.kind === 'uciekam')) {
      I.last.uciekam = Date.now()
      return { kind: 'uciekam', urgent: true, label: `uciekam (mam ${Math.ceil(bot.health)} HP)`, run: async (sig) => { eatGapple(); await flee(sig, nearest(foes), 6000) } }
    }
    // 6) walka: wróg przy mnie albo przy Piotrku
    if (cur && cur.kind === 'walka') return null
    if (ctx.peaceful && ctx.peaceful()) return null
    const own = ctx.ownerEntity()
    const target = combat.pickTarget(own, 7)
    if (target && !cool('walka', 1000)) {
      if (!combat.canTake(crowd.length) || weakNow) return null
      return { kind: 'walka', label: 'walczę z ' + target.name, run: async (sig) => {
        combat.engage(target, 'defend')
        const t0 = Date.now()
        try { while (combat.target && Date.now() - t0 < 45000 && !sig.aborted) await U.sleep(150) } finally { combat.stop(); I.last.walka = Date.now() }
      } }
    }
    return null
  }
  return I
}

module.exports = { createInstinct }
