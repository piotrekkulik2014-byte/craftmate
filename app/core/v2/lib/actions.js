// PROSTE CZYNNOŚCI — klocki, z których składa się każde zadanie (też plany Sonneta).
// Każda: async (sig, args, job) -> {ok, why?, ...}. Każda SPRAWDZA efekt w świecie (nie ma „zrobione” na słowo).
// Każde kopanie/stawianie/atak przechodzi przez policy (zabezpieczenia + zgody z polecenia).
'use strict'
const U = require('./util')
const KU = require('./kumple')
const { Vec3 } = U
const { goals } = require('mineflayer-pathfinder')

const AIR_RE = /^(air|cave_air|void_air)$/
const REPLACEABLE_RE = /^(air|cave_air|void_air|water|lava|short_grass|tall_grass|fern|large_fern|snow|dead_bush|vine|seagrass|tall_seagrass|fire|structure_void|light|bush|short_dry_grass|tall_dry_grass)$/
const FOOD_RE = /^(cooked_\w+|bread|baked_potato|golden_carrot|apple|carrot|pumpkin_pie|mushroom_stew|beetroot_soup|rabbit_stew|sweet_berries|melon_slice|cookie|dried_kelp|potato|beetroot|golden_apple|enchanted_golden_apple|beef|porkchop|mutton|chicken|rabbit|cod|salmon|glow_berries)$/
const BAD_FOOD_RE = /^(rotten_flesh|spider_eye|poisonous_potato|pufferfish|suspicious_stew|chorus_fruit|chicken)$/
const FACES = [new Vec3(0, -1, 0), new Vec3(1, 0, 0), new Vec3(-1, 0, 0), new Vec3(0, 0, 1), new Vec3(0, 0, -1), new Vec3(0, 1, 0)]

// polskie nazwy i kategorie -> wzorzec nazwy przedmiotu
const PL = {
  deski: /_planks$/, kłody: /_log$|_stem$/, klody: /_log$|_stem$/, drewno: /_log$|_stem$/, patyki: /^stick$/, patyk: /^stick$/,
  bruk: /^cobblestone$/, kamień: /^(cobblestone|stone)$/, kamien: /^(cobblestone|stone)$/, ziemia: /^dirt$/, piasek: /^sand$/, żwir: /^gravel$/, zwir: /^gravel$/,
  szkło: /^glass$/, szklo: /^glass$/, pochodnie: /^torch$/, pochodnia: /^torch$/, węgiel: /^(coal|charcoal)$/, wegiel: /^(coal|charcoal)$/,
  żelazo: /^iron_ingot$/, zelazo: /^iron_ingot$/, diamenty: /^diamond$/, diament: /^diamond$/, łóżko: /_bed$/, lozko: /_bed$/, wełna: /_wool$/, welna: /_wool$/,
  drzwi: /_door$/, skrzynia: /^chest$/, stół: /^crafting_table$/, stol: /^crafting_table$/, piec: /^furnace$/, jedzenie: FOOD_RE,
  miecz: /_sword$/, kilof: /_pickaxe$/, siekiera: /_axe$/, łopata: /_shovel$/, lopata: /_shovel$/, tarcza: /^shield$/,
  PLANKS: /_planks$/, LOG: /_log$|_stem$/, FOOD: FOOD_RE, SCAFFOLD: /^(dirt|cobblestone|cobbled_deepslate|netherrack|andesite|diorite|granite|tuff|.*_planks)$/
}

function createActions (ctx) {
  const { bot, world, move, policy } = ctx
  const reg = bot.registry
  const A = {}
  const step = (t) => { if (ctx.brain) ctx.brain.step(t) }
  const why = (job) => job ? (job.label || job.kind) : 'sam z siebie'
  const fail = (w, extra) => Object.assign({ ok: false, why: w }, extra || {})

  // ---------- ekwipunek ----------
  const items = () => bot.inventory.items()
  A.matcher = (q) => {
    if (q instanceof RegExp) return (n) => q.test(n)
    const s = String(q || '').trim()
    if (PL[s] || PL[s.toLowerCase()]) { const r = PL[s] || PL[s.toLowerCase()]; return (n) => r.test(n) }
    if (s.includes('*')) { const r = new RegExp('^' + s.replace(/\*/g, '.*') + '$'); return (n) => r.test(n) }
    return (n) => n === s
  }
  // 3.4.1 (#55): czy zmieści się jeszcze coś takiego – wolny slot albo niepełny stos tego przedmiotu
  A.roomFor = (q) => { if (bot.inventory.emptySlotCount() > 0) return true; const m = A.matcher(q); return items().some(i => m(i.name) && i.count < (i.stackSize || 64)) }
  A.count = (q) => { const m = A.matcher(q); return items().filter(i => m(i.name)).reduce((a, i) => a + i.count, 0) }
  A.findItem = (q) => { const m = A.matcher(q); return items().filter(i => m(i.name)).sort((a, b) => b.count - a.count)[0] || null }
  const tally = list => list.reduce((m, i) => { if (i) m[i.name] = (m[i.name] || 0) + i.count; return m }, {})
  A.inventory = () => tally(items())
  A.carriedInventory = () => {
    const inv = bot.inventory
    // Mineflayer items() nie obejmuje pancerza, a zależnie od wersji może obejmować drugą rękę.
    if (!Number.isInteger(inv.inventoryStart)) return tally([...items(), ...[5, 6, 7, 8, 45].map(slot => inv.slots[slot])])
    return tally(inv.slots.slice(5, 46))
  }
  A.reachOk = (p, r) => bot.entity.position.offset(0, 1.62, 0).distanceTo(U.v(p).offset(0.5, 0.5, 0.5)) <= (r || 4.4)
  A.closeWindows = () => {
    try { if (bot.currentWindow) bot.closeWindow(bot.currentWindow) } catch (e) {}
    try { bot._client.write('close_window', { windowId: 0 }) } catch (e) {} // 26.1: siatka 2x2 gubi przedmioty, gdy okno zostaje
  }

  /** Podejdź na zasięg ręki. */
  A.goNear = async (sig, p, o, job) => {
    p = U.v(p).floored()
    // zadanie z zgodą „kopanie po drodze” (np. budowa domu): przeszkody naturalne (liście, ziemia, drzewa) usuwa;
    // budowli i rzeczy właściciela nigdy (pathfinder ma je jako nie do rozkopania)
    if (job && job.grants && job.grants.dig && U.flag('reach')) o = Object.assign({ dig: true }, o)
    if (bot.blockAt(p) && A.reachOk(p)) return { ok: true }
    // KREATYWNY: lot jak gracz – w górę, nad celem i zawis tuż obok (bez chodzenia, rusztowań i niszczenia po drodze)
    if (A.creative() && bot.creative && bot.creative.flyTo) {
      const air = (q) => { const b = bot.blockAt(q); return b && b.boundingBox === 'empty' }
      const spot = [p.offset(0, 2, 0), p.offset(1, 1, 0), p.offset(-1, 1, 0), p.offset(0, 1, 1), p.offset(0, 1, -1), p.offset(0, 3, 0)].find(q => air(q) && air(q.offset(0, 1, 0)))
      if (spot) {
        const me = bot.entity.position; const H = Math.max(me.y, spot.y) + 3
        try {
          for (const w of [new Vec3(me.x, H, me.z), new Vec3(spot.x + 0.5, H, spot.z + 0.5), spot.offset(0.5, 0, 0.5)]) { U.check(sig); await U.timeout(bot.creative.flyTo(w), 8000, 'lot') }
        } catch (e) { U.check(sig) }
        if (bot.blockAt(p) && A.reachOk(p)) return { ok: true }
      }
    }
    // MIEJSCE DO STANIA jak budowniczy: najbliższe pole, na którym się zmieszczę (także świeżo postawiona ściana albo
    // stopień dachu) i z którego sięgam ręką – idę tam BEZ stawiania rusztowania. Rusztowanie dopiero, gdy nic takiego nie ma.
    if (U.flag('reach') && move.fits) {
      const me = bot.entity.position; const spots = []
      for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) for (let dy = -5; dy <= 2; dy++) {
        const q = p.offset(dx, dy, dz); if (q.equals(p)) continue
        if (q.offset(0.5, 1.62, 0.5).distanceTo(p.offset(0.5, 0.5, 0.5)) > 4.2) continue
        if (!move.fits(q)) continue
        spots.push({ q, d: q.distanceTo(me) })
      }
      spots.sort((a, b) => a.d - b.d)
      for (const s of spots.slice(0, 4)) {
        U.check(sig)
        const r0 = await move.goto(sig, s.q, 0, { noCrumbs: true, maxMs: 20000 })
        if (r0.ok && bot.blockAt(p) && A.reachOk(p)) return { ok: true }
      }
    }
    // najpierw blisko; gdy tam nie stanę (np. dach, ściana), to z dalszej odległości, ale w zasięgu ręki
    let r = null
    for (const range of [2, 3, 4, 1]) {
      r = await move.goto(sig, p, range, Object.assign({ noCrumbs: true }, o))
      if (bot.blockAt(p) && A.reachOk(p)) return { ok: true }
    }
    return fail('nie dochodzę do ' + U.fmt(p) + (r && r.why ? ' (' + r.why + ')' : ''), { tried: r && r.tried, blocked: { kind: 'reach', pos: U.arr(p) } })
  }

  A.reachFromSide = async (sig, pos, wantedRange) => {
    const target = U.v(pos)
    const route = wantedRange != null
    const radius = route ? Math.max(2, Math.min(5, Math.floor(wantedRange) || 2)) : 3
    const candidates = [[radius, 0], [-radius, 0], [0, radius], [0, -radius]]
      .flatMap(([x, z]) => [0, -1, 1].map(y => target.offset(x, y, z)))
      .filter(p => move.fits(p) && bot.entity.position.distanceTo(p) > 1)
      .sort((a, b) => a.distanceTo(bot.entity.position) - b.distanceTo(bot.entity.position))
    if (!candidates.length) return fail(bot.blockAt(target) ? 'wokół celu nie ma gdzie stanąć' : 'cel jest poza widocznym terenem – nie zgaduję dojścia z boku')
    for (const pos of candidates.slice(0, 3)) {
      U.check(sig)
      const r = await move.goto(sig, pos, 0, { noCrumbs: true, maxMs: 12000 })
      if (r.ok && (route || A.reachOk(target, 4.3))) return { ok: true }
    }
    return fail('nie znalazłem dojścia z boku')
  }

  // ---------- IDŹ ----------
  A.goto = async (sig, a, job) => {
    step('idę na ' + U.fmt(U.v(a.pos)))
    const options = { dig: !!job?.grants?.dig, why: why(job), walkOnly: a.walkOnly === true }
    const range = a.range ?? 1
    let r = await move.goto(sig, a.pos, range, options)
    let escape
    if (!r.ok && !options.walkOnly && U.flag('kernel30') && !world.openSky(bot.entity.position) &&
      !world.buildingAt(bot.entity.position, 0) && Date.now() >= (ctx.nextEscape || 0)) {
      ctx.nextEscape = Date.now() + 60000
      escape = await A.escapeUp(sig, {})
      if (escape.ok && escape.climbed) r = await move.goto(sig, a.pos, range, options)
    }
    const note = escape && !escape.ok ? ' · wyjście: ' + escape.why : ''
    return r.ok ? { ok: true, pos: U.arr(bot.entity.position) } : fail((r.why || (r.tried && r.tried.length ? r.tried[r.tried.length - 1] : 'nie doszedłem')) + note,
      { tried: r.tried, blocked: !options.walkOnly ? { kind: 'route', pos: U.arr(U.v(a.pos).floored()), range } : undefined })
  }

  const naturalRock = /^(stone|deepslate|dirt|grass_block|coarse_dirt|rooted_dirt|podzol|mycelium|moss_block|clay|tuff|andesite|diorite|granite|calcite|(?:deepslate_)?(?:coal|iron|copper|gold|redstone|lapis|diamond|emerald)_ore)$/

  const rescueWork = { kind: 'escapeEnclosure', label: 'wykopuję wyjście z zamknięcia', by: 'bot', grants: {} }
  const sideways = FACES.filter(f => f.y === 0)
  const isWater = b => !!b && /^(water|bubble_column)$/.test(b.name)
  const safeWall = (p) => {
    const block = bot.blockAt(p)
    if (!block || world.isProtected(p, block.name) || !naturalRock.test(block.name) || !policy.canBreak(p, rescueWork, block.name).ok) return false
    if (block.harvestTools && !block.harvestTools[bot.pathfinder.bestHarvestTool(block)?.type]) return false
    return FACES.every(face => {
      const neighbor = bot.blockAt(p.plus(face))
      return neighbor && !/lava/.test(neighbor.name) &&
        (face.y !== 1 || !/^(?:sand|red_sand|gravel|suspicious_sand|suspicious_gravel|.*_concrete_powder|.*anvil|dragon_egg)$/.test(neighbor.name))
    })
  }
  const bodyCells = p => [p.offset(0, 1, 0), p]
  const wetOrAir = b => b && (isWater(b) || AIR_RE.test(b.name))
  const rescueExitFits = (p) => {
    const [head, feet] = bodyCells(p).map(pos => bot.blockAt(pos))
    const floor = bot.blockAt(p.offset(0, -1, 0))
    return floor?.boundingBox === 'block' && wetOrAir(feet) && wetOrAir(head) &&
      AIR_RE.test(bot.blockAt(p.offset(0, 2, 0))?.name || '') && !move.danger(p) &&
      bodyCells(p).every(pos => !world.isProtected(pos))
  }
  /**
   * 3.5: dół bez sufitu, z którego nie da się wyjść ani wyskoczyć (ściany ≥ 2 bloki, np. wpadł do wykopu albo szybu,
   * czasem z wodą przy nogach). Wyjście = bok, na który da się wejść (podłoga + wolne ciało) albo wskoczyć (stopień).
   */
  const solid = (p) => bot.blockAt(p)?.boundingBox === 'block'
  const free = (p) => { const b = bot.blockAt(p); return !!b && b.boundingBox === 'empty' && !/lava/.test(b.name) }
  const hasWayOut = (p) => sideways.some(d => {
    const q = p.plus(d)
    if (bot.blockAt(q) && world.isOpenableDoor(bot.blockAt(q).name)) return true
    if (solid(q.offset(0, -1, 0)) && free(q) && free(q.offset(0, 1, 0))) return true // przejście
    return solid(q) && free(q.offset(0, 1, 0)) && free(q.offset(0, 2, 0)) && free(p.offset(0, 2, 0)) // stopień
  })
  A.inPit = (p, planned) => { // planned: stopień jeszcze nie wykopany – ciało liczymy jako wolne
    p = U.v(p).floored()
    return !solid(p.offset(0, 2, 0)) && solid(p.offset(0, -1, 0)) && (planned || bodyCells(p).every(q => wetOrAir(bot.blockAt(q)))) &&
      !world.buildingAt(p, 0) && !hasWayOut(p)
  }
  A.enclosureExit = () => {
    const start = bot.entity.position.floored()
    const cap = bot.blockAt(start.offset(0, 2, 0))
    if (cap?.boundingBox !== 'block' && A.inPit(start)) return move.fits(start) || isWater(bot.blockAt(start)) ? { start, stairs: true, pit: true } : null
    if (cap?.boundingBox !== 'block' || world.buildingAt(start, 0) || !bodyCells(start).every(p => wetOrAir(bot.blockAt(p)))) return null
    // W zwykłym zamkniętym pokoju szukamy wyjścia przez drzwi, bez rozkopywania ścian.
    const sides = sideways.map(dir => bodyCells(start.plus(dir)).map(p => bot.blockAt(p)))
    if (!sides.every(blocks => blocks.every(b => b && !world.isOpenableDoor(b.name)) && blocks.some(b => b.boundingBox === 'block'))) return null

    let best = null
    for (const dir of sideways) {
      const cuts = []
      for (let distance = 1; distance <= 3; distance++) {
        const next = start.offset(dir.x * distance, 0, dir.z * distance)
        const floor = bot.blockAt(next.offset(0, -1, 0))
        const cells = bodyCells(next)
        if (floor?.boundingBox !== 'block' || move.danger(next) || cells.some(p => world.isProtected(p))) break
        if (cuts.length && rescueExitFits(next) && !isWater(bot.blockAt(cells[0]))) {
          if (!best || cuts.length < best.cuts.length) best = { start, exit: next, cuts }
          break
        }
        // Mokry korytarz za otworem może prowadzić do suchego miejsca.
        if (cells.some(p => !wetOrAir(bot.blockAt(p)) && !safeWall(p))) break
        cuts.push(...cells.filter(p => !wetOrAir(bot.blockAt(p))))
        if (cuts.length > 4) break
      }
    }
    return best || (move.fits(start) ? { start, stairs: true } : null)
  }

  A.escapeEnclosure = async (sig, plan) => {
    if (!plan || !bot.entity.position.floored().equals(plan.start)) return fail('zmieniło się miejsce uwięzienia')
    if (plan.stairs) return A.escapeUp(sig, { pit: plan.pit })
    for (const pos of plan.cuts) {
      U.check(sig)
      if (wetOrAir(bot.blockAt(pos))) continue
      if (!safeWall(pos) || !A.reachOk(pos)) return fail('wyjście stało się niebezpieczne')
      const r = await A.dig(sig, { pos: U.arr(pos), collect: false }, rescueWork)
      if (!r.ok) return r
    }
    if (!rescueExitFits(plan.exit)) return fail('wyjście zostało zablokowane')
    const { x, y, z } = plan.exit
    const r = await move.pf(sig, new goals.GoalBlock(x, y, z), move.moves.walk, { maxMs: 3500, stuckMs: 1800 })
    if (!r.ok || !bot.entity.position.floored().equals(plan.exit)) return fail(r.why || 'nie wydostałem się z zamknięcia')
    const submerged = () => isWater(bot.blockAt(bot.entity.position.offset(0, 1.62, 0)))
    if (submerged()) {
      try {
        bot.setControlState('jump', true)
        const deadline = Date.now() + 1800
        while (submerged() && Date.now() < deadline) await U.wait(sig, 50)
      } finally { bot.setControlState('jump', false) }
    }
    return submerged() ? fail('nie złapałem powietrza po wyjściu') : { ok: true, pos: U.arr(plan.exit) }
  }

  // Każdy stopień przesuwa bota o blok w bok i o blok wyżej. Podłoże zostaje na miejscu.
  A.escapeUp = async (sig, o = {}) => {
    const game = bot.game || {}
    if (!/^(minecraft:)?overworld$/.test(game.dimension || 'overworld')) return fail('wyjście na powierzchnię działa w Overworld')
    const start = bot.entity.position.floored()
    // 3.5: z dołu z wodą tylko przy nogach (głowa w powietrzu) też – wcześniej woda przy nogach blokowała wyjście
    const wetFeetOnly = o.pit && isWater(bot.blockAt(start)) && AIR_RE.test(bot.blockAt(start.offset(0, 1, 0))?.name || '')
    if ((!move.fits(start) && !wetFeetOnly) || (bot.entity.isInWater && !wetFeetOnly) || world.buildingAt(start, 0)) return fail('nie mam bezpiecznego miejsca na schody')

    const ceiling = (game.minY ?? -64) + (game.height || 384)
    const work = { kind: 'escapeUp', label: 'kopię schody na powierzchnię', by: 'bot', grants: {} }
    const liquid = block => /^(water|lava|bubble_column)$/.test(block.name) || block.getProperties?.().waterlogged === true
    const underSky = (pos) => {
      for (let y = pos.y + 2; y < ceiling; y++) {
        const block = bot.blockAt(pos.offset(0, y - pos.y, 0))
        if (!block || !AIR_RE.test(block.name)) return false
      }
      return true
    }
    const checkCell = (pos) => {
      const block = bot.blockAt(pos)
      if (!block) return 'brak danych o bloku'
      if (world.buildingAt(pos, 0) || world.isProtected(pos, block.name)) return 'na drodze jest chronione miejsce'
      const above = bot.blockAt(pos.offset(0, 1, 0))
      for (const nearby of [block, above, ...sideways.map(dir => bot.blockAt(pos.plus(dir)))]) {
        if (!nearby) return 'brak danych o otoczeniu schodów'
        if (liquid(nearby)) return 'woda lub lawa obok schodów'
      }
      if (/^(sand|red_sand|gravel|suspicious_sand|suspicious_gravel|.*_concrete_powder|.*anvil|dragon_egg)$/.test(above.name)) return 'sypki blok nad schodami'
      if (!AIR_RE.test(block.name) && (!naturalRock.test(block.name) || !policy.canBreak(pos, work, block.name).ok)) return 'nie mogę bezpiecznie wykopać ' + block.name
      return null
    }
    const checkFloor = (next) => {
      const pos = next.offset(0, -1, 0)
      const block = bot.blockAt(pos)
      return block?.boundingBox === 'block' && (naturalRock.test(block.name) || block.name === 'bedrock') &&
        !liquid(block) && !world.buildingAt(pos, 0) && !world.isProtected(pos, block.name)
    }
    // dół: schody aż do miejsca, z którego da się normalnie wyjść (nie do „pod niebem” – w dole niebo widać od razu)
    const out = o.pit ? (p) => !A.inPit(p, true) : underSky
    // 3.5: dół w kopcu / ściana grubości 1–2 bloków – za stopniem nie ma podłoża, ale obok jest wolne miejsce i bezpieczne
    // lądowanie najwyżej 3 bloki niżej: zeskok na zewnątrz (jak gracz). Tylko przez powietrze, bez kopania tunelu.
    const HOT = /^(magma_block|campfire|soul_campfire|cactus|sweet_berry_bush|powder_snow|pointed_dripstone|.*fire)$/
    const dropOut = (from, dir) => {
      const side = from.plus(dir)
      if (![side, side.offset(0, 1, 0)].every(p => { const b = bot.blockAt(p); return b && AIR_RE.test(b.name) && !world.isProtected(p) })) return null
      for (let d = 1; d <= 4; d++) {
        const fl = bot.blockAt(side.offset(0, -d, 0)); if (!fl) return null
        if (AIR_RE.test(fl.name)) continue
        if (fl.boundingBox !== 'block' || liquid(fl) || HOT.test(fl.name)) return null
        const land = side.offset(0, 1 - d, 0)
        return move.fits(land) && !move.danger(land) && !A.inPit(land, true) ? land : null
      }
      return null
    }
    if (!o.pit && underSky(start)) return { ok: true, climbed: 0 }
    let route = null
    const reasons = new Set()
    for (const dir of sideways) {
      const steps = []
      let from = start
      for (let i = 0; i < 128 && from.y + 3 < ceiling; i++) {
        U.check(sig)
        const next = from.plus(dir).offset(0, 1, 0)
        const cells = [next.offset(0, 1, 0), next, from.offset(0, 2, 0)]
        const reason = checkCell(cells[0]) || checkCell(cells[1]) || checkCell(cells[2])
        if (reason || !checkFloor(next)) {
          const land = o.pit && i > 0 ? dropOut(from, dir) : null
          if (land) {
            steps.push({ from, next: land, cells: [], drop: dir })
            if (!route || steps.length < route.length) route = steps
            break
          }
          reasons.add(reason || 'brak bezpiecznego podłoża pod stopniem')
          break
        }
        steps.push({ from, next, cells })
        if (out(next)) {
          if (!route || steps.length < route.length) route = steps
          break
        }
        from = next
      }
    }
    if (!route) return fail('nie znalazłem bezpiecznych schodów na powierzchnię' + (reasons.size ? ': ' + [...reasons].join(', ') : ''))
    for (const [i, { from, next, cells, drop }] of route.entries()) {
      U.check(sig)
      if (drop) {
        const land = bot.entity.position.floored().equals(from) && dropOut(from, drop)
        if (!land || !land.equals(next)) return fail('straciłem bezpieczne zejście')
        step(work.label + ': zeskakuję na zewnątrz')
        const r = await move.pf(sig, new goals.GoalBlock(next.x, next.y, next.z), move.moves.walk, { maxMs: 6000, stuckMs: 3000 })
        if (!r.ok || !bot.entity.position.floored().equals(next)) return fail('nie zeskoczyłem' + (r.why ? ': ' + r.why : ''))
        continue
      }
      if (!bot.entity.position.floored().equals(from) || !checkFloor(next)) return fail('straciłem bezpieczne dojście do stopnia')
      step(work.label + ': ' + (i + 1) + '/' + route.length)
      for (const pos of cells) {
        const reason = checkCell(pos)
        if (reason) return fail(reason)
        if (AIR_RE.test(bot.blockAt(pos).name)) continue
        if (!A.reachOk(pos)) return fail('nie sięgam do kolejnego stopnia')
        const cut = await A.dig(sig, { pos: U.arr(pos), collect: false }, work)
        if (!cut.ok) return cut
      }
      if (!checkFloor(next) || !move.fits(next)) return fail('stopień przestał być bezpieczny')
      const result = await move.pf(sig, new goals.GoalBlock(next.x, next.y, next.z), move.moves.walk, { maxMs: 6000, stuckMs: 3000 })
      if (!result.ok || !bot.entity.position.floored().equals(next)) return fail('nie wszedłem na stopień' + (result.why ? ': ' + result.why : ''))
    }
    if (!out(bot.entity.position.floored())) return fail('wyjście na powierzchnię zostało zablokowane')
    return { ok: true, climbed: route.length, say: o.pit ? 'Wyszedłem z dołu po schodach.' : 'Wyszedłem na powierzchnię po schodach.' }
  }

  // ---------- KOP ----------
  A.dig = async (sig, a, job) => {
    const p = U.v(a.pos).floored()
    let bl = bot.blockAt(p)
    if (!bl) { const r = await A.goNear(sig, p, null, job); if (!r.ok) return r; bl = bot.blockAt(p) }
    if (!bl || AIR_RE.test(bl.name)) return { ok: true, already: true }
    if (/^(water|lava|bubble_column)$/.test(bl.name)) return fail('to ciecz (' + bl.name + ')')
    const pol = policy.canBreak(p, job, bl.name); if (!pol.ok) return fail(pol.why, { protected: !!pol.protected })
    if (A.useCmds(job)) { // kreatywny + komendy: /setblock air bez dosięgania
      const nm = bl.name; world.expect(p, why(job), a.tag)
      if (await cmdSet(sig, p, 'air', () => { const b = bot.blockAt(p); return !b || AIR_RE.test(b.name) })) return { ok: true, block: nm, cmd: true }
    }
    if (!A.reachOk(p)) {
      let r = await A.goNear(sig, p, null, job)
      // 3.4.4 (#77): blok pod ziemią („wokół celu nie ma gdzie stanąć”) – przekop się do niego schodami jak gracz (tylko
      // zadanie od gracza, nie przy budowlach). Wcześniej bot widział kamień 2 bloki pod trawą i się poddawał.
      const buried = !r.ok && !a._noTunnel && A.buried(p, job)
      if (buried) {
        step(`przekopuję się do ${bl.name} ${U.fmt(p)}`)
        const s = await A.digToward(sig, p, job)
        if (s.ok || s.steps) r = A.reachOk(p) ? { ok: true } : await A.goNear(sig, p, null, job)
        if (!r.ok && !s.ok) r = fail(r.why + '; schody: ' + s.why, { blocked: r.blocked })
      }
      // 3.4.6 (#84): ruda wysoko w ścianie (np. 5 bloków nad botem) – dojdź z kopaniem i podbudową, jak gracz (pathfinder
      // nie rusza budowli ani rzeczy właściciela i nie kopie pionowo w dół). Tylko zadanie od gracza, z dala od budowli.
      // Cel pod ziemią pod botem ma swoje schody (#77) – ich odmowa (lawa, przepaść) zostaje.
      if (!r.ok && !buried && !a._noTunnel && A.digPathOk(p, job)) {
        step(`dochodzę z kopaniem do ${bl.name} ${U.fmt(p)}`)
        r = await A.goNear(sig, p, { dig: true }, job)
      }
      if (!r.ok) return r
    }
    bl = bot.blockAt(p)
    if (!bl || AIR_RE.test(bl.name)) return { ok: true, already: true }
    // instynkt: blok pod nogami – policz, z jakiej wysokości spadnę i ile to zabierze życia
    if (U.flag('fall')) { const f = A.fallRisk(p); if (f.bad) return fail(f.why, { fall: f }) }
    // narzędzie: problem „nie mam właściwego” → rozwiązanie „zrób je” (z materiałów, które też zdobędzie)
    const tr = U.flag('tools') ? await A.ensureTool(sig, bl, job, a._chain) : oldToolCheck(bl)
    if (!tr.ok) return tr
    bl = bot.blockAt(p) || bl
    const tool = bot.pathfinder.bestHarvestTool(bl)
    if (tool) await bot.equip(tool, 'hand').catch(() => {})
    else if (bot.heldItem && /_(sword|pickaxe|axe|shovel|hoe)$/.test(bot.heldItem.name) === false) await bot.unequip('hand').catch(() => {})
    step('kopię ' + bl.name + ' ' + U.fmt(p))
    world.expect(p, why(job), a.tag)
    const name = bl.name
    const itemsBefore = new Set(Object.values(bot.entities).filter(e => e.name === 'item').map(e => e.id))
    const watch = setInterval(() => { if (sig && sig.aborted) bot.stopDigging() }, 100)
    const expectMs = bot.digTime ? bot.digTime(bl) : 0; const tDig = Date.now()
    try {
      await bot.lookAt(p.offset(0.5, 0.5, 0.5), true)
      await U.timeout(bot.dig(bl, true), Math.min(60000, Math.max(6000, expectMs * 8 + 2000)), 'kopanie trwa za długo')
      const took = Date.now() - tDig
      if (expectMs >= 300 && took > expectMs * 2.5) U.log(`kopanie wolne: ${name} ${(took / 1000).toFixed(1)} s zamiast ${(expectMs / 1000).toFixed(1)} s (w ręce: ${bot.heldItem ? bot.heldItem.name : 'nic'}, na ziemi: ${!!bot.entity.onGround})`)
    } catch (e) {
      U.check(sig)
      bot.stopDigging()
      const now = bot.blockAt(p)
      if (!now || now.name === name) return fail('nie wykopałem ' + name + ': ' + e.message)
    } finally { clearInterval(watch) }
    const after = bot.blockAt(p)
    if (!after || after.name === name) return fail('serwer nie potwierdził wykopania ' + name)
    const drops = (reg.blocks[bl.type] || {}).drops || []
    if (a.collect !== false) await A.pickup(sig, { near: U.arr(p), radius: 6, maxMs: 6000, settle: drops.length && U.flag('pickup') ? A.settleMs : 0, before: itemsBefore, dig: U.trusted(job) && !(world.buildingAt && world.buildingAt(p, 2)) }, job).catch(() => {})
    return { ok: true, block: name }
  }

  /**
   * Upadek po wykopaniu bloku p (gdy to blok, na którym stoję): czy coś jeszcze mnie trzyma? Jak nie – z ilu bloków
   * spadnę, ile pół-serduszek stracę (wysokość − 3; woda / siano / szlam = 0) i czy przeżyję z zapasem.
   */
  A.fallRisk = (p) => {
    const e = bot.entity; if (!e) return { bad: false }
    const P = U.v(p).floored(); const pos = e.position; const feetY = Math.floor(pos.y + 0.01)
    if (P.y !== feetY - 1) return { bad: false, dmg: 0 }
    // pod którymi blokami stoi ciało (0,6 × 0,6)? – jeśli trzyma mnie jeszcze inny blok, nie spadnę
    const under = new Set(); for (const ox of [-0.29, 0.29]) for (const oz of [-0.29, 0.29]) under.add(Math.floor(pos.x + ox) + ',' + Math.floor(pos.z + oz))
    if (!under.has(P.x + ',' + P.z)) return { bad: false, dmg: 0 }
    for (const k of under) { if (k === P.x + ',' + P.z) continue; const [x, z] = k.split(',').map(Number); const b = bot.blockAt(new Vec3(x, P.y, z)); if (b && b.boundingBox === 'block') return { bad: false, dmg: 0 } }
    let y = P.y - 1; let land = null
    for (; y > P.y - 64; y--) { const b = bot.blockAt(new Vec3(P.x, y, P.z)); if (!b) break; if (b.boundingBox === 'block' || /water|lava/.test(b.name)) { land = b; break } }
    const h = land ? feetY - (land.position.y + 1) : 64
    if (land && /lava/.test(land.name)) return { bad: true, h, dmg: 99, why: `pod spodem jest lawa (${h} bloków niżej) – nie kopię pod sobą` }
    const soft = land && /water|hay_block|slime_block|honey_block|powder_snow|_bed$/.test(land.name)
    const dmg = soft ? 0 : Math.max(0, h - 3)
    const hp = bot.health || 20
    const bad = dmg >= hp - 2 || (dmg >= 4 && dmg > hp / 2)
    return { bad, h, dmg, why: bad ? `spadłbym z ${h} bloków (−${(dmg / 2).toFixed(1)} serca przy ${(hp / 2).toFixed(1)}) – schodzę inaczej` : '' }
  }

  // algorytmy 2.0 (zakładka „Alfa”): bez robienia narzędzi – tylko mówi, czego brakuje
  function oldToolCheck (bl) {
    const tool = bot.pathfinder.bestHarvestTool(bl)
    if (!bl.harvestTools || (tool && bl.harvestTools[tool.type])) return { ok: true }
    const need = Object.keys(bl.harvestTools).map(id => reg.items[id] && reg.items[id].name).filter(Boolean)
    return fail(`do ${bl.name} potrzebuję ${/pickaxe/.test(need[0]) ? 'kilofa' : /shovel/.test(need[0]) ? 'łopaty' : 'siekiery'}`, { needTool: need, blocked: { kind: 'tool', items: need } })
  }

  /** Kop obszar (od góry, warstwami). Zwraca ile wykopał i co nie wyszło. */
  // 3.4.4 (#78): blok pod własnymi stopami w obszarze do wykopania – wolno, gdy spadnę najwyżej 1 blok na twardy grunt
  // i obok nie ma lawy ani wody (jak gracz kopiący dół). Wcześniej „nie kopię się pod siebie” przy każdym takim bloku,
  // a „przekop się przez ziemię” kończyło się po kilku blokach („wykopałem 6, nie wyszło 9”).
  const LIQ_RE = /^(lava|flowing_lava|water|flowing_water)$/
  A.safeUnder = (p) => {
    p = U.v(p).floored()
    const below = bot.blockAt(p.offset(0, -1, 0))
    if (!below || below.boundingBox !== 'block' || LIQ_RE.test(below.name)) return false
    for (const f of FACES) { const n = bot.blockAt(p.plus(f)); if (n && LIQ_RE.test(n.name)) return false }
    return true
  }
  A.digArea = async (sig, a, job) => {
    const [x1, y1, z1] = a.from, [x2, y2, z2] = a.to
    const pos = []
    for (let y = Math.max(y1, y2); y >= Math.min(y1, y2); y--) for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) for (let z = Math.min(z1, z2); z <= Math.max(z1, z2); z++) pos.push([x, y, z])
    if (pos.length > 4096) return fail('za duży obszar (max 4096 bloków na raz)')
    A.planWork(pos, job, a.only)
    let done = 0; const bad = []
    for (let i = 0; i < pos.length; i++) {
      U.check(sig)
      const bl = world.blockAt(pos[i])
      if (bl && (AIR_RE.test(bl.name) || /^(water|lava)$/.test(bl.name))) continue
      if (a.only && bl && !A.matcher(a.only)(bl.name)) continue
      const me = bot.entity.position.floored(); const pv = U.v(pos[i])
      const under = pv.x === me.x && pv.z === me.z && pv.y < me.y && pv.y >= me.y - 1
      const jb = under && U.trusted(job) && A.safeUnder(pv) ? Object.assign({}, job, { grants: Object.assign({}, job && job.grants, { digDown: true }) }) : job
      const r = await A.dig(sig, { pos: pos[i], collect: a.collect, tag: a.tag }, jb)
      if (r.ok) { if (!r.already) done++ } else { bad.push(U.fmt(U.v(pos[i])) + ': ' + r.why); if (r.protected || bad.length > 8) break }
      if (job) job.cp = Object.assign(job.cp || {}, { digArea: i })
    }
    return bad.length ? fail(`wykopałem ${done}, nie wyszło ${bad.length}`, { done, failed: bad.slice(0, 6) }) : { ok: true, done }
  }

  // ---------- POSTAW ----------
  // KREATYWNY + eksperyment „komendy” + zadanie właściciela: stawianie /setblock i /fill (bez chodzenia i bez dosięgania)
  A.useCmds = (job) => A.creative() && U.flag('commands') && U.ownerOrder(job) && ctx._cmdPerm !== false && ctx.chat && ctx.chat.cmd
  const cmdSet = async (sig, p, name, isOk) => {
    await ctx.chat.cmd(`setblock ${p.x} ${p.y} ${p.z} ${name}`)
    const t = Date.now(); while (Date.now() - t < 2500) { U.check(sig); if (isOk()) { ctx._cmdPerm = true; return true } await U.sleep(80) }
    if (ctx._cmdPerm !== true) { ctx._cmdPerm = false; ctx._cmdPermT = Date.now() }
    return false
  }
  A.place = async (sig, a, job) => {
    const p = U.v(a.pos).floored()
    const pol = policy.canPlace(p, job); if (!pol.ok) return fail(pol.why)
    if (A.useCmds(job) && !/_bed$/.test(a.item)) {
      const name = A.findItem(a.item) ? A.findItem(a.item).name : (reg.itemsByName[a.item] ? a.item : null)
      if (name && reg.blocksByName[name]) {
        world.expect(p, why(job), a.tag)
        if (await cmdSet(sig, p, A.withState(name, a.state), () => { const b = bot.blockAt(p); return b && b.name === name && A.stateOk(b, a.state) })) return { ok: true, block: name, cmd: true }
      }
    }
    if (!A.findItem(a.item) && A.creative() && reg.itemsByName[a.item]) await A.creativeGive(a.item, 64)
    const it = A.findItem(a.item); if (!it) return fail('nie mam: ' + a.item, { blocked: { kind: 'item', item: a.item } })
    let cur = bot.blockAt(p)
    if (!cur) { const r = await A.goNear(sig, p, null, job); if (!r.ok) return r; cur = bot.blockAt(p) }
    if (!cur) return fail('nie widzę tego miejsca')
    // 3.4.1 (#63): ten sam blok – dokładnie (stone ≠ stone_bricks, glass ≠ glass_pane), albo jego wersja naścienna / redstone_wire
    const base = it.name.replace(/_(item)$/, '')
    const same = (n) => n === base || n === base + '_wire' || n === base.replace(/(^|_)(torch|sign|hanging_sign|banner|head|skull|coral_fan)$/, '$1wall_$2')
    if (!REPLACEABLE_RE.test(cur.name)) return cur.name === it.name || same(cur.name) ? { ok: true, already: true } : fail('miejsce zajęte przez ' + cur.name)
    // podparcie: przy bloku ze stanem najpierw ta strona, która daje właściwą połówkę (dół → klik w blok pod spodem,
    // góra → w blok nad), potem boki (połówkę wybiera wtedy wysokość kliknięcia)
    const half = a.state && (a.state.half || (a.state.type !== 'double' && a.state.type))
    const order = half === 'top' ? [FACES.find(f => f.y === 1)].concat(FACES.filter(f => !f.y)) : half === 'bottom' ? [FACES.find(f => f.y === -1)].concat(FACES.filter(f => !f.y)) : FACES
    // 3.4.1 (#63): podparciem nie jest blok z oknem/akcją (kowadło, lejek, pulpit…) – klik otwiera go zamiast stawiać
    const findRef = () => { for (const f of order) { const rb = bot.blockAt(p.plus(f)); if (rb && rb.boundingBox === 'block' && !/_door$|_bed$|chest|furnace|smoker|crafting_table|barrel|anvil|hopper|shulker_box|_trapdoor$|_fence_gate$|lectern|loom|stonecutter|grindstone|cartography_table|smithing_table|enchanting_table|brewing_stand|dispenser|dropper|beacon|crafter|_sign$|_button$|lever|repeater|comparator|note_block|jukebox|bell|_shelf$|decorated_pot/.test(rb.name)) return { rb, face: f.scaled(-1) } } return null }
    if (!findRef()) return fail('nie ma się czego zaczepić (brak podparcia przy ' + U.fmt(p) + ')',
      { blocked: { kind: 'support', pos: U.arr(p) } })
    if (!A.reachOk(p, 4.3)) { const r = await A.goNear(sig, p, null, job); if (!r.ok) return r }
    // nie stój w miejscu, gdzie ma stanąć blok
    const me = bot.entity.position.floored()
    if ((me.x === p.x && me.z === p.z && (me.y === p.y || me.y + 1 === p.y))) {
      await move.pf(sig, new goals.GoalInvert(new goals.GoalNear(p.x, p.y, p.z, 1)), move.moves.safe, { maxMs: 5000 })
    }
    const ref = findRef(); if (!ref) return fail('brak podparcia')
    const it2 = A.findItem(a.item); if (!it2) return fail('nie mam: ' + a.item, { blocked: { kind: 'item', item: a.item } })
    await bot.equip(it2, 'hand')
    step('stawiam ' + it2.name + ' na ' + U.fmt(p))
    world.expect(p, why(job), a.tag)
    // NIE POMIJAJ BLOKÓW: blok liczy się dopiero, gdy serwer go potwierdzi i blok nadal stoi chwilę później
    // (przy szybkim stawianiu serwer potrafi blok cofnąć) – inaczej jedna poprawka od razu
    const stands = () => { const b = bot.blockAt(p); return b && !REPLACEABLE_RE.test(b.name) }
    const put = async (r) => { try { if (a.state) await A.placeStated(r.rb, r.face, it2.name, a.state); else await bot.placeBlock(r.rb, r.face) } catch (e) { U.check(sig) } }
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) { const r2 = findRef(); const i3 = A.findItem(a.item); if (!r2 || !i3) break; await bot.equip(i3, 'hand').catch(() => {}); world.expect(p, why(job), a.tag); await put(r2) } else await put(ref)
      const t = Date.now(); while (!stands() && Date.now() - t < 700) await U.sleep(50)
      if (!stands()) continue
      await U.sleep(120); if (!stands()) continue
      // BLOK ZE STANEM: zły kierunek/połówka → zdejmij i postaw raz jeszcze (schody tyłem do kalenicy to cały sens dachu)
      const b = bot.blockAt(p)
      if (a.state && !/_bed$/.test(b.name) && !A.stateOk(b, a.state) && attempt < 2) { step('zły kierunek ' + b.name + ' – poprawiam'); await A.dig(sig, { pos: U.arr(p) }, job).catch(() => {}); continue }
      break
    }
    const after = bot.blockAt(p)
    if (!after || REPLACEABLE_RE.test(after.name)) return fail('blok nie stanął (' + U.fmt(p) + ')')
    return { ok: true, block: after.name, stateOk: A.stateOk(after, a.state) }
  }

  // ---------- BLOKI ZE STANEM (2.8) ----------
  // Gra ustala stan z kierunku patrzenia gracza i miejsca kliknięcia (jak u człowieka):
  //  schody/drzwi/furtki – facing = kierunek patrzenia; skrzynie/piece/trapdoory (klik w górę/dół) – przeciwny;
  //  połówka (half/type): klik w spód bloku nad → góra, w wierzch bloku pod → dół, w bok → wysokość kliknięcia.
  const YAW = { north: 0, west: Math.PI / 2, south: Math.PI, east: -Math.PI / 2 }
  const OPP = { north: 'south', south: 'north', east: 'west', west: 'east' }
  A.withState = (name, st) => st && Object.keys(st).length ? `${name}[${Object.entries(st).map(([k, v]) => k + '=' + v).join(',')}]` : name
  A.stateOk = (b, st) => { if (!st || !b) return true; let pr = {}; try { pr = b.getProperties() } catch (e) {} return Object.entries(st).every(([k, v]) => pr[k] == null || String(pr[k]) === String(v)) }
  A.lookFacing = (name, facing) => /_stairs$|_door$|fence_gate$|_bed$/.test(name) ? facing : OPP[facing] || facing
  A.placeStated = async (rb, face, name, st) => {
    const half = st.half || (st.type !== 'double' && st.type)
    let dy = face.y === 1 ? 1 : face.y === -1 ? 0 : half === 'top' ? 0.75 : 0.25
    const delta = new Vec3(0.5 + face.x * 0.5, dy, 0.5 + face.z * 0.5)
    if (st.facing && YAW[st.facing] != null) {
      const f = /trapdoor/.test(name) && !face.y ? null : A.lookFacing(name, st.facing)
      if (f) {
        if (/_bed$/.test(name)) await U.timeout(bot.look(YAW[f], 0.6), 1200, 'serwer nie dostał obrotu przed stawianiem łóżka')
        else await bot.look(YAW[f], 0.6, true)
      }
      await bot._placeBlockWithOptions(rb, face, { delta, forceLook: f ? 'ignore' : true, swingArm: 'right' })
    } else await bot._placeBlockWithOptions(rb, face, { delta, forceLook: true, swingArm: 'right' })
  }

  /** Postaw obszar (od dołu, warstwami). a.item — co stawiać, a.hollow — tylko ściany. */
  A.placeArea = async (sig, a, job) => {
    const [x1, y1, z1] = a.from, [x2, y2, z2] = a.to
    const pos = []
    for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) for (let z = Math.min(z1, z2); z <= Math.max(z1, z2); z++) {
      if (a.hollow && x !== x1 && x !== x2 && z !== z1 && z !== z2) continue
      pos.push([x, y, z])
    }
    if (pos.length > 4096) return fail('za duży obszar (max 4096)')
    if (A.useCmds(job) && reg.blocksByName[a.item]) { // kreatywny + komendy: jedno /fill zamiast setek kroków
      const [ax, ay, az] = [Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2)], [bx, by, bz] = [Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2)]
      for (const q of pos) world.expect(U.v(q), why(job), a.tag)
      await ctx.chat.cmd(`fill ${ax} ${ay} ${az} ${bx} ${by} ${bz} ${a.item}${a.hollow ? ' hollow' : ''}`)
      const t = Date.now(); const ok = () => pos.every(q => { const b = world.blockAt(q); return b && b.name === a.item })
      while (Date.now() - t < 3000 && !ok()) { U.check(sig); await U.sleep(100) }
      if (ok()) { ctx._cmdPerm = true; return { ok: true, done: pos.length, cmd: true } }
    }
    const need = pos.filter(q => { const b = world.blockAt(q); return !b || REPLACEABLE_RE.test(b.name) }).length
    if (A.count(a.item) < need) return fail(`potrzebuję ${need}× ${a.item}, mam ${A.count(a.item)}`, { need, have: A.count(a.item), blocked: { kind: 'item', item: a.item, count: need } })
    let done = 0; const bad = []
    for (const q of pos) {
      U.check(sig)
      const r = await A.place(sig, { pos: q, item: a.item, tag: a.tag }, job)
      if (r.ok) { if (!r.already) done++ } else { bad.push(q.join(' ') + ': ' + r.why); if (bad.length > 8) break }
    }
    return bad.length ? fail(`postawiłem ${done}, nie wyszło ${bad.length}`, { done, failed: bad.slice(0, 6) }) : { ok: true, done }
  }

  A.placementOccupied = p => Object.values(bot.entities).some(e => {
    if (!e.position || e.isValid === false || !/^(mob|player|animal|living|ambient|hostile|water_creature|passive)$/.test(e.type)) return false
    const radius = (e.width || 0.6) / 2
    const { x, y, z } = e.position
    return x + radius > p.x && x - radius < p.x + 1 && z + radius > p.z && z - radius < p.z + 1 &&
      y < p.y + 1 && y + (e.height || 1) > p.y
  })

  /** Wolne miejsce obok bota na postawienie bloku (na ziemi, nie w drzwiach, nie w budowli Piotrka). */
  A.freeSpotNear = (center) => {
    const c = U.v(center || bot.entity.position).floored()
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1], [2, 0], [0, 2], [-2, 0], [0, -2]]) {
      for (const dy of [0, 1, -1]) {
        const p = c.offset(dx, dy, dz)
        const b = bot.blockAt(p), u = bot.blockAt(p.offset(0, -1, 0)), h = bot.blockAt(p.offset(0, 1, 0))
        if (!b || !u || !REPLACEABLE_RE.test(b.name) || /water|lava/.test(b.name) || u.boundingBox !== 'block' || !h) continue
        if (A.placementOccupied(p) || !policy.canPlace(p, null).ok) continue
        return p
      }
    }
    return null
  }

  // ---------- STÓŁ / CRAFTING ----------
  A.getTable = async (sig, job) => {
    let t = bot.findBlock({ matching: reg.blocksByName.crafting_table.id, maxDistance: 32 })
    if (!t) {
      const k = world.findKnown('crafting_table', { n: 1 })[0]
      if (k && k.dist < 80) { await move.goto(sig, k.pos, 2); t = bot.findBlock({ matching: reg.blocksByName.crafting_table.id, maxDistance: 6 }) }
    }
    // 3.4.1 (#62): stół za ścianą / pod ziemią, do którego nie dojdę – stawiam własny zamiast przerywać crafting
    if (t && !A.reachOk(t.position)) { const r = await A.goNear(sig, t.position, null, job); if (!r.ok) { U.log('stół ' + U.fmt(t.position) + ': ' + r.why + ' – stawiam własny'); t = null } }
    if (!t) {
      if (!A.count('crafting_table')) {
        if (A.count(/_planks$/) < 4) { const lg = A.findItem(/_log$|_stem$/); if (lg) await A.craft(sig, { item: lg.name.replace(/^stripped_/, '').replace(/_(log|stem)$/, '_planks'), count: 4 }, job) }
        if (A.count(/_planks$/) < 4) return fail('nie mam stołu ani 4 desek na stół')
        const r = await A.craft(sig, { item: 'crafting_table', count: 1 }, job); if (!r.ok) return r
      }
      const spot = A.freeSpotNear(); if (!spot) return fail('nie ma gdzie postawić stołu')
      const r = await A.place(sig, { pos: U.arr(spot), item: 'crafting_table', tag: 'stół' }, job); if (!r.ok) return r
      t = bot.blockAt(spot)
    }
    if (!A.reachOk(t.position)) { const r = await A.goNear(sig, t.position, null, job); if (!r.ok) return r }
    return { ok: true, block: t }
  }

  const stonePreference = { cobbled_deepslate: 1, blackstone: 2 }

  function recipeIngredients (recipe, want) {
    const crafts = Math.ceil(want / (recipe.result?.count || 1))
    return (recipe.delta || []).filter(d => d.count < 0).map(d => ({
      id: d.id, name: reg.items[d.id]?.name, count: -d.count * crafts
    }))
  }

  function missingIngredients (ingredients) {
    return ingredients.map(item => ({
      ...item, need: item.count - bot.inventory.count(item.id, null)
    })).filter(item => item.need > 0)
  }

  function rankedRecipes (recipes, want, availability = () => 0) {
    return recipes.map(recipe => {
      const ingredients = recipeIngredients(recipe, want)
      const missing = missingIngredients(ingredients)
      return {
        recipe, ingredients, missing,
        units: missing.reduce((sum, item) => sum + item.need, 0),
        material: ingredients.reduce((sum, item) => sum + (stonePreference[item.name] || 0), 0)
      }
    }).sort((a, b) => a.units - b.units || a.material - b.material || availability(a.missing) - availability(b.missing))
  }

  function missingMessage (recipes, want) {
    return 'brakuje: ' + rankedRecipes(recipes, want)[0].missing
      .map(item => item.need + '× ' + (item.name || item.id)).join(' + ')
  }

  A.craft = async (sig, a, job) => {
    const it = reg.itemsByName[a.item]; if (!it) return fail('nie znam przedmiotu ' + a.item)
    const want = a.count || 1; const before = A.count(a.item)
    const chain = a._chain || []
    let table = null
    let rs = bot.recipesFor(it.id, null, 1, null)
    if (!rs.length) {
      const all = bot.recipesAll(it.id, null, true)
      if (!all.length) return fail('tego nie da się zrobić w craftingu: ' + a.item)
      // stół NAJPIERW (sam zużywa deski) – dopiero potem składniki, żeby stół ich nie „zjadł”
      const needsTable = !bot.recipesAll(it.id, null, false).length
      if (needsTable) { const tr = await A.getTable(sig, job); if (!tr.ok) return tr; table = tr.block }
      if (!bot.recipesFor(it.id, null, 1, true).length) {
        if (a.noObtain || !U.flag('chains')) return fail(missingMessage(all, want))
        const r = await makeIngredients(sig, all, want, chain.concat([a.item]), job)
        if (!r.ok) return r
      }
      if (needsTable) { const tr = await A.getTable(sig, job); if (!tr.ok) return tr; table = tr.block } // mogłem odejść po składniki
      rs = bot.recipesFor(it.id, null, 1, table)
      if (!rs.length && !table) { const tr = await A.getTable(sig, job); if (!tr.ok) return tr; table = tr.block; rs = bot.recipesFor(it.id, null, 1, table) }
      if (!rs.length) return fail(missingMessage(all, want))
    }
    step('robię ' + want + '× ' + a.item)
    // 3.4.1 (#56): limit zależny od liczby sztuk (64 przepisy × 4 = najwyżej 256 desek – za mało na duży dom)
    let guard = 0; const per = Math.max(1, (rs[0] && rs[0].result && rs[0].result.count) || 1)
    while (A.count(a.item) - before < want && guard++ < Math.ceil(want / per) + 16) {
      U.check(sig)
      const ready = bot.recipesFor(it.id, null, 1, table)
      if (!ready.length) break
      const { recipe: r } = rankedRecipes(ready, want - (A.count(a.item) - before))[0]
      try { await bot.craft(r, 1, table) } catch (e) { U.log('craft: ' + e.message) }
      A.closeWindows()
      await U.sleep(250)
    }
    const got = A.count(a.item) - before
    if (got <= 0) return fail('crafting nie wyszedł (' + a.item + ')')
    return got >= want ? { ok: true, got } : fail(`zrobiłem tylko ${got}/${want}`, { got })
  }

  // ---------- PROBLEM → ROZWIĄZANIE: materiały i narzędzia ----------
  // Każdy brak to problem z rozwiązaniem: przedmiot → zrób go (crafting) albo wykop blok, z którego wypada.
  // Rozwiązanie może mieć własny problem (np. kamień → potrzebny kilof → deski → kłody) – rozwiązuje go tak samo.
  // Koniec, gdy łańcuch wraca do tego samego przedmiotu (pętla) albo robi się za długi – wtedy mówi, czego brak.
  const DROPS = (() => { // przedmiot → bloki, z których wypada (z danych gry, bez ręcznych list)
    const m = {}
    for (const b of Object.values(reg.blocks)) for (const d of b.drops || []) { const id = typeof d === 'object' ? d.drop || d.id : d; (m[id] = m[id] || []).push(b) }
    return m
  })()
  const MAX_CHAIN = 6
  const BUILT_RE = /_planks$|_slab$|_stairs$|_wall$|_fence|glass|_wool$|_carpet$|bricks|_door$|_bed$|chest|barrel|furnace|crafting_table|bookshelf|_wood$|stripped_|polished_|smooth_|chiseled_|cut_|_concrete|terracotta|ladder|torch|lantern|sign|rail|scaffolding/
  const loopFail = (chain, item) => fail('kręcę się w kółko: ' + chain.concat([item]).join(' → '), { loop: true, chain: chain.concat([item]) })

  async function makeIngredients (sig, recipes, want, chain, job) {
    // Przy remisie sprawdź, które składniki można zrobić lub znaleźć w pobliżu.
    const nearMemo = {}
    const nearby = (id) => { // czy w pobliżu jest blok, z którego wypada ten przedmiot (albo surowiec na niego)
      if (nearMemo[id] != null) return nearMemo[id]
      const src = (DROPS[id] || []).filter(b => !BUILT_RE.test(b.name)).map(b => b.id)
      let ok = src.length ? !!bot.findBlock({ matching: src, maxDistance: 32 }) : false
      if (!ok) ok = bot.recipesAll(id, null, true).slice(0, 12).some(r => (r.delta || []).some(d => d.count < 0 && (DROPS[d.id] || []).some(b => !BUILT_RE.test(b.name)) && !!bot.findBlock({ matching: DROPS[d.id].map(b => b.id), maxDistance: 32 })))
      return (nearMemo[id] = ok)
    }
    const score = (missing) => missing.reduce((sum, item) =>
      sum + (bot.recipesFor(item.id, null, 1, true).length ? 1 : nearby(item.id) ? 2 : 4), 0)
    const candidates = rankedRecipes(recipes, want, score).slice(0, 4)
    let last = null
    for (const { ingredients } of candidates) {
      // zdobywanie jednego składnika może zużyć inny (patyki z desek) → dorabiaj w kolejnych przejściach, aż wszystko jest
      let ok = false; let prev = null
      for (let pass = 0; pass < 4; pass++) {
        const l = missingIngredients(ingredients)
        if (!l.length) { ok = true; break }
        const sig2 = JSON.stringify(l.map(x => [x.name, x.need]))
        if (sig2 === prev) { last = fail('nie przybywa składników: ' + l.map(x => x.need + '× ' + x.name).join(', ')); break }
        prev = sig2
        let bad = false
        for (const x of l) {
          if (!x.name) { bad = true; break }
          if (bot.inventory.count(x.id, null) >= x.count) continue
          const g = await A.obtain(sig, { item: x.name, count: x.count, _chain: chain }, job)
          if (!g.ok) { last = g; bad = true; break }
        }
        if (bad) break
      }
      if (ok) return { ok: true }
      if (last && last.loop) break
    }
    return last ? fail('brakuje składników (' + chain[chain.length - 1] + '): ' + last.why, last) : fail('nie umiem zdobyć składników na ' + chain[chain.length - 1])
  }

  // ---------- TRYB KREATYWNY (eksperyment „komendy”): bloki prosto z ekwipunku kreatywnego ----------
  // ekwipunek twórczy to zwykła gra w trybie kreatywnym (jak gracz biorący bloki z menu) – nie komenda, więc bez eksperymentu
  A.creative = () => !!(bot.game && bot.game.gameMode === 'creative' && bot.creative)
  A.creativeGive = async (name, count) => {
    const it = reg.itemsByName[name]; if (!it || !A.creative()) return false
    const Item = require('prismarine-item')(bot.registry)
    const slots = bot.inventory.slots
    let slot = 36; for (let i = 36; i <= 44; i++) if (!slots[i]) { slot = i; break }
    try { await bot.creative.setInventorySlot(slot, new Item(it.id, Math.min(count || 1, it.stackSize || 64))); await U.sleep(80); return true } catch (e) { U.log('kreatywny: ' + e.message); return false }
  }

  /** Zdobądź count× item: mam → (kreatywny: weź) → zrób → wykop z bloku, który go daje (najbliższy, niechroniony). */
  A.obtain = async (sig, a, job) => {
    const chain = a._chain || []
    const it = reg.itemsByName[a.item]; if (!it) return fail('nie znam przedmiotu ' + a.item)
    const want = a.count || 1
    if (A.count(a.item) >= want) return { ok: true }
    if (A.creative() && await A.creativeGive(a.item, want - A.count(a.item)) && A.count(a.item) >= Math.min(want, it.stackSize || 64)) return { ok: true }
    if (chain.includes(a.item)) return loopFail(chain, a.item)
    if (chain.length >= MAX_CHAIN) return fail('za długi łańcuch: ' + chain.concat([a.item]).join(' → '), { chain })
    if (bot.recipesAll(it.id, null, true).length) {
      const r = await A.craft(sig, { item: a.item, count: want - A.count(a.item), _chain: chain }, job)
      if (r.ok || A.count(a.item) >= want) return { ok: true }
      if (r.loop) return r
      if (!(DROPS[it.id] || []).length) return r
    }
    // tylko bloki naturalne (nie rozbiera desek, szkła, wełny, skrzyń itd. – to czyjeś budowle)
    const sources = (DROPS[it.id] || []).filter(b => !BUILT_RE.test(b.name)).map(b => b.id)
    if (!sources.length) return fail('nie wiem, skąd wziąć ' + a.item)
    const sub = chain.concat([a.item])
    let tries = 0
    const failed = new Set() // 3.4.1 (#59): bloki, do których nie doszedł – nie wraca do nich w kółko
    while (A.count(a.item) < want && tries++ < want * 3 + 6) {
      U.check(sig)
      if (!A.roomFor(a.item)) return fail(`pełny plecak – nie zmieszczę więcej ${a.item}`)
      // ładna okolica: w strefie miasta i przy domach nie kopie ziemi/piasku/żwiru ani pojedynczych kłód (chyba że „szybko”)
      const fast = !!(job && job.args && job.args.fast)
      let b
      for (const distance of [48, 96, 160]) {
        U.check(sig)
        if (distance > 48) step(`szukam ${a.item} do ${distance} bloków`)
        b = bot.findBlocks({ matching: sources, maxDistance: distance, count: 64 }).map(p => bot.blockAt(p))
          .find(x => x && !failed.has(U.key(x.position)) && policy.canBreak(x.position, job, x.name).ok && !world.isProtected(x.position, x.name) && (fast || !world.keepPretty || !world.keepPretty(x.position, x.name)))
        if (b) break
      }
      if (!b) return fail(`brakuje ${want - A.count(a.item)}× ${a.item} i nie widzę w pobliżu, skąd go wziąć`)
      step(`zdobywam ${a.item} (${A.count(a.item)}/${want})`)
      const r = await A.dig(sig, { pos: U.arr(b.position), _chain: sub }, job)
      if (!r.ok && (r.loop || r.needTool)) return r
      if (!r.ok) { failed.add(U.key(b.position)); if (failed.size >= 3) return fail(`nie dochodzę do ${a.item} (3 miejsca) – ` + r.why) }
    }
    return A.count(a.item) >= want ? { ok: true } : fail(`zdobyłem tylko ${A.count(a.item)}/${want}× ${a.item}`)
  }

  const TIERS = ['netherite', 'diamond', 'iron', 'copper', 'stone', 'golden', 'wooden']
  const TOOL_RE = { axe: /(?<!pick)axe$/, pickaxe: /_pickaxe$/, shovel: /_shovel$/ }
  /** Jakim narzędziem kopać blok: z wymaganych narzędzi, a gdy ich nie ma – z „mineable/…”. */
  /** Oceń skalę pracy przed kopaniem wielu bloków: ile drewna / kamienia / ziemi → od tego zależy, jakie narzędzie zrobić. */
  A.planWork = (list, job, only) => {
    if (!job) return
    const w = {}
    for (const p of list) { const bl = world.blockAt(p); if (!bl || AIR_RE.test(bl.name) || (only && !A.matcher(only)(bl.name))) continue; const t = toolType(bl); if (t) w[t] = (w[t] || 0) + 1 }
    job.cp = job.cp || {}; job.cp.workload = Object.assign({}, job.cp.workload, w)
    return w
  }
  const toolType = (bl) => {
    const req = bl.harvestTools ? Object.keys(bl.harvestTools).map(id => reg.items[id] && reg.items[id].name).filter(Boolean) : []
    if (req.length) return /pickaxe/.test(req[0]) ? 'pickaxe' : /shovel/.test(req[0]) ? 'shovel' : /_axe$/.test(req[0]) ? 'axe' : null
    const m = String(bl.material || '')
    return /mineable\/pickaxe/.test(m) ? 'pickaxe' : /mineable\/shovel/.test(m) ? 'shovel' : /mineable\/axe/.test(m) ? 'axe' : null
  }
  /**
   * Narzędzie do bloku. Wymagane (kamień, rudy) → bez niego się nie da, więc robi je od razu.
   * Niewymagane (drewno, ziemia) → przy dłuższej pracy (3. blok tego rodzaju w zadaniu) też je robi, żeby szło szybciej.
   */
  A.ensureTool = async (sig, bl, job, chain) => {
    const type = toolType(bl); if (!type) return { ok: true }
    const req = bl.harvestTools ? new Set(Object.keys(bl.harvestTools).map(Number)) : null
    const has = items().some(i => TOOL_RE[type].test(i.name) && (!req || req.has(i.type)))
    if (has) return { ok: true }
    const cp = job ? (job.cp = job.cp || {}) : {}
    cp.toolUse = cp.toolUse || {}; cp.toolUse[type] = (cp.toolUse[type] || 0) + 1
    cp.toolFail = cp.toolFail || {}
    // dużo pracy tego rodzaju (rozbiórka, sprzątanie, wycinka: ≥ 6 bloków) → narzędzie od razu, a nie dopiero po 3 blokach ręką
    const big = U.flag('tools') && cp.workload && cp.workload[type] >= 6
    if (!req && ((!big && cp.toolUse[type] < 3) || Date.now() - (cp.toolFail[type] || 0) < 120000)) return { ok: true } // ręką na razie
    const names = TIERS.map(t => t + '_' + type).filter(n => reg.itemsByName[n] && (!req || req.has(reg.itemsByName[n].id))).reverse() // od najtańszego
    // najpierw to, na co są materiały (żelazo/kamień), potem najtańsze z zdobywaniem materiałów
    const ready = names.filter(n => bot.recipesFor(reg.itemsByName[n].id, null, 1, true).length).reverse()
    let order = ready.concat(names.filter(n => !ready.includes(n) && /^(wooden|stone)_/.test(n))) // bez zbierania złota/diamentów na narzędzie
    if (big && cp.workload[type] >= 40) { const st = order.find(n => /^stone_/.test(n)); if (st) order = [st].concat(order.filter(n => n !== st)) } // dużo pracy → lepsze niż drewniane
    let last = null
    for (const n of order.slice(0, 3)) {
      U.check(sig)
      step('robię ' + n + ' (do ' + bl.name + ')')
      const r = await A.craft(sig, { item: n, count: 1, _chain: (chain || []).concat(['narzędzie do ' + bl.name]) }, job)
      if (r.ok) return { ok: true, made: n }
      if (!last || (last.loop && !r.loop)) last = r // powód najtańszej próby jest najbardziej pomocny
    }
    cp.toolFail[type] = Date.now()
    if (!req) return { ok: true } // da się ręką – tylko wolniej
    const pl = { pickaxe: 'kilofa', shovel: 'łopaty', axe: 'siekiery' }[type]
    return fail(`do ${bl.name} potrzebuję ${pl}, a nie dałem rady go zrobić: ${last ? last.why : 'brak materiałów'}`, { needTool: names, loop: last && last.loop, blocked: { kind: 'tool', items: names } })
  }

  // ---------- PRZETAPIANIE ----------
  const SMELT_SRC = { iron_ingot: 'raw_iron', gold_ingot: 'raw_gold', copper_ingot: 'raw_copper', glass: /^(sand|red_sand)$/, stone: 'cobblestone', smooth_stone: 'stone', charcoal: /_log$/, cooked_beef: 'beef', cooked_porkchop: 'porkchop', cooked_mutton: 'mutton', cooked_chicken: 'chicken', cooked_cod: 'cod', cooked_salmon: 'salmon', cooked_rabbit: 'rabbit', baked_potato: 'potato', brick: 'clay_ball', terracotta: 'clay' }
  A.smelt = async (sig, a, job) => {
    const n = a.count || 1
    const src = a.from || SMELT_SRC[a.item]; if (!src) return fail('nie wiem, z czego przetopić ' + a.item)
    if (!A.findItem(src)) { // najpierw zapasy ze znanych skrzyń
      const c = world.findInChests(src instanceof RegExp ? src : new RegExp('^' + src + '$')).map(x => Object.assign(x, { d: U.v(x.chest).distanceTo(bot.entity.position) })).filter(x => x.d < 64).sort((x, y) => x.d - y.d)[0]
      if (c) await A.take(sig, { pos: c.chest, item: c.item, count: n }, job)
    }
    const inp = A.findItem(src); if (!inp || inp.count < 1) return fail('nie mam surowca: ' + String(src) + ' (ani w znanych skrzyniach)')
    // 3.4.1 (#60): do pieca idzie jeden rodzaj przedmiotu – liczy się tylko on (piasek ≠ czerwony piasek)
    let cnt = Math.min(n, A.count(inp.name))
    let fuel = A.findItem(/^(coal|charcoal)$/)
    if (!fuel || fuel.count * 8 < cnt) fuel = A.findItem(/_planks$/) || fuel || A.findItem(/_log$/)
    if (!fuel) return fail('nie mam paliwa (węgiel albo deski)', { blocked: { kind: 'fuel', count: Math.ceil(cnt / 8) } })
    // te same kłody na paliwo i na wsad (węgiel drzewny): część idzie do paleniska, reszta do przetopienia
    if (fuel.name === inp.name) { cnt = Math.min(cnt, Math.floor(A.count(inp.name) / (1 + 1 / 1.5))); if (cnt < 1) return fail('za mało kłód na paliwo i wsad') }
    let f = bot.findBlock({ matching: reg.blocksByName.furnace.id, maxDistance: 32 })
    if (!f) { const k = world.findKnown('furnace', { n: 1 })[0]; if (k && k.dist < 100) { await move.goto(sig, k.pos, 2); f = bot.findBlock({ matching: reg.blocksByName.furnace.id, maxDistance: 6 }) } }
    if (f && !A.reachOk(f.position)) { const r = await A.goNear(sig, f.position, null, job); if (!r.ok) { U.log('piec ' + U.fmt(f.position) + ': ' + r.why + ' – stawiam własny'); f = null } } // 3.4.1 (#62)
    if (!f) {
      if (!A.count('furnace')) { const r = await A.craft(sig, { item: 'furnace', count: 1 }, job); if (!r.ok) return fail('nie mam pieca: ' + r.why, { blocked: r.blocked, loop: r.loop }) }
      const spot = A.freeSpotNear(); if (!spot) return fail('nie ma gdzie postawić pieca')
      const r = await A.place(sig, { pos: U.arr(spot), item: 'furnace', tag: 'piec' }, job); if (!r.ok) return r
      f = bot.blockAt(spot)
    }
    if (!A.reachOk(f.position)) { const r = await A.goNear(sig, f.position, null, job); if (!r.ok) return r }
    const out = reg.itemsByName[a.item]
    const before = A.count(a.item)
    step(`przetapiam ${cnt}× ${inp.name}`)
    const fw = await bot.openFurnace(f)
    try {
      if (fw.outputItem()) await fw.takeOutput()
      if (!fw.fuelItem()) { const per = /coal/.test(fuel.name) ? 8 : /_log$/.test(fuel.name) ? 1.5 : 1.5; await fw.putFuel(fuel.type, null, Math.min(fuel.count, Math.ceil(cnt / per))) }
      if (!fw.fuelItem() && !(fw.fuel > 0)) return fail('paliwo nie weszło do pieca')
      await fw.putInput(inp.type, null, cnt)
      world.setFurnace(f.position, { input: inp.name, count: cnt, out: a.item, t: Date.now(), ready: Date.now() + cnt * 10000 + 2000 })
      // nie stój przy piecu długo: max ~25 s (albo a.waitMs); resztę odbiorę później (rutyna)
      const t0 = Date.now(); const maxW = Math.min(cnt * 10500 + 4000, a.waitMs != null ? a.waitMs : 25000)
      while (Date.now() - t0 < maxW) {
        U.check(sig)
        await U.sleep(1000)
        const o = fw.outputItem(); if (o && o.count >= cnt) break
      }
      if (fw.outputItem()) await fw.takeOutput()
      if (!fw.inputItem()) world.setFurnace(f.position, null)
    } finally { try { fw.close() } catch (e) {} }
    const got = A.count(a.item) - before
    if (got >= cnt) return { ok: true, got }
    // piec pracuje dalej — to nie porażka; odbiorę, gdy będzie gotowe
    return { ok: true, got, pending: cnt - got, furnace: U.arr(f.position), say: `Piec ${U.fmt(f.position)} piecze dalej (${cnt - got} szt.) — odbiorę, jak skończy.` }
  }
  /** Odbierz gotowe rzeczy z pieca (zapamiętanego). */
  A.furnaceCollect = async (sig, a) => {
    const p = U.v(a.pos)
    if (!A.reachOk(p)) { const r = await A.goNear(sig, p); if (!r.ok) return r }
    const b = bot.blockAt(p); if (!b || !/furnace|smoker/.test(b.name)) { world.setFurnace(p, null); return fail('pieca już tam nie ma') }
    const fw = await bot.openFurnace(b)
    let got = 0
    try { const o = fw.outputItem(); if (o) { got = o.count; await fw.takeOutput() } if (!fw.inputItem()) world.setFurnace(p, null) } finally { try { fw.close() } catch (e) {} }
    return { ok: true, got }
  }

  // ---------- OTWÓRZ (skrzynia, drzwi, furtka, właz) ----------
  A.open = async (sig, a, job) => {
    const p = U.v(a.pos).floored()
    let bl = bot.blockAt(p)
    if (!bl || !A.reachOk(p)) { const r = await A.goNear(sig, p, null, job); if (!r.ok) return r; bl = bot.blockAt(p) }
    if (!bl) return fail('nie widzę bloku')
    if (/_door$|_fence_gate$|_trapdoor$/.test(bl.name)) {
      if (bl.name === 'iron_door' || bl.name === 'iron_trapdoor') return fail('żelazne drzwi otwiera tylko redstone')
      const want = a.close ? false : (a.open == null ? !bl.getProperties().open : !!a.open)
      if (!!bl.getProperties().open === want) return { ok: true, open: want, already: true }
      await bot.activateBlock(bl); await U.sleep(250)
      const now = bot.blockAt(p)
      return now && !!now.getProperties().open === want ? { ok: true, open: want } : fail('drzwi się nie ruszyły')
    }
    if (/chest|barrel|shulker_box/.test(bl.name)) {
      step('zaglądam do ' + bl.name)
      const w = await bot.openContainer(bl)
      try {
        const its = w.containerItems().reduce((m, i) => { m[i.name] = (m[i.name] || 0) + i.count; return m }, {})
        world.setChest(p, its)
        if (a.keep) return { ok: true, items: its, window: w }
        return { ok: true, items: its }
      } finally { if (!a.keep) try { w.close() } catch (e) {} }
    }
    await bot.activateBlock(bl)
    return { ok: true, used: bl.name }
  }
  /** Wyjmij ze skrzyni. */
  A.take = async (sig, a, job) => {
    const r = await A.open(sig, { pos: a.pos, keep: true }, job); if (!r.ok) return r
    const w = r.window; const m = A.matcher(a.item); let got = 0
    try {
      for (const it of w.containerItems().filter(i => m(i.name))) {
        const n = Math.min(it.count, (a.count || 9999) - got); if (n <= 0) break
        await w.withdraw(it.type, null, n); got += n
      }
      world.setChest(U.v(a.pos), w.containerItems().reduce((mm, i) => { mm[i.name] = (mm[i.name] || 0) + i.count; return mm }, {}))
    } catch (e) { return fail('nie wyjąłem: ' + e.message) } finally { try { w.close() } catch (e) {} }
    return got ? { ok: true, got } : fail('nie ma tam: ' + a.item)
  }
  /** Włóż do skrzyni (a.item: nazwa/wzorzec/„all”). */
  A.put = async (sig, a, job) => {
    const r = await A.open(sig, { pos: a.pos, keep: true }, job); if (!r.ok) return r
    const w = r.window; let put = 0
    const m = a.item === 'all' ? (n) => !/_(sword|pickaxe|axe|shovel|helmet|chestplate|leggings|boots)$|^shield$/.test(n) : A.matcher(a.item)
    try {
      for (const it of items().filter(i => m(i.name))) {
        const n = Math.min(it.count, (a.count || 9999) - put); if (n <= 0) break
        await w.deposit(it.type, null, n); put += n
      }
      world.setChest(U.v(a.pos), w.containerItems().reduce((mm, i) => { mm[i.name] = (mm[i.name] || 0) + i.count; return mm }, {}))
    } catch (e) { return fail('nie włożyłem: ' + e.message) } finally { try { w.close() } catch (e) {} }
    return put ? { ok: true, put } : fail('nie mam nic takiego do włożenia')
  }

  // ---------- ZAŁÓŻ / UŻYJ / WYRZUĆ / PODNIEŚ / POPATRZ ----------
  A.equip = async (sig, a) => {
    const it = A.findItem(a.item); if (!it) return fail('nie mam: ' + a.item)
    const dest = a.dest || (/_helmet$/.test(it.name) ? 'head' : /_chestplate$|^elytra$/.test(it.name) ? 'torso' : /_leggings$/.test(it.name) ? 'legs' : /_boots$/.test(it.name) ? 'feet' : /^shield$|^totem_of_undying$/.test(it.name) ? 'off-hand' : 'hand')
    await bot.equip(it, dest)
    return { ok: true, item: it.name, dest }
  }
  A.use = async (sig, a, job) => {
    if (a.item) { const r = await A.equip(sig, { item: a.item, dest: 'hand' }); if (!r.ok) return r }
    if (a.pos) {
      const p = U.v(a.pos).floored()
      if (!A.reachOk(p)) { const r = await A.goNear(sig, p, null, job); if (!r.ok) return r }
      const bl = bot.blockAt(p); if (!bl) return fail('nie widzę bloku')
      await bot.lookAt(p.offset(0.5, 0.5, 0.5), true)
      await bot.activateBlock(bl)
      return { ok: true, used_on: bl.name }
    }
    if (a.entity) {
      const e = bot.entities[a.entity] || Object.values(bot.entities).find(x => x.username === a.entity || x.name === a.entity)
      if (!e) return fail('nie widzę ' + a.entity)
      await bot.activateEntity(e); return { ok: true }
    }
    bot.activateItem()
    try { await U.wait(sig, a.ms || 1600) } finally { bot.deactivateItem() }
    return { ok: true }
  }
  A.drop = async (sig, a) => {
    const m = A.matcher(a.item); let left = a.count || 9999; let n = 0
    // 3.5: celuje w nogi gracza (rzut „w oczy” leci łukiem i ląduje za graczem – nie podnosi go sam)
    // obrót dociera do serwera z najbliższym ruchem (co 50 ms) – rzut od razu poleciałby w starą stronę
    if (a.toOwner && ctx.ownerEntity()) { await bot.lookAt(ctx.ownerEntity().position.offset(0, 0.2, 0), true); await U.sleep(200) }
    const before = a.toOwner ? new Set(Object.values(bot.entities).filter(e => e.name === 'item').map(e => e.id)) : null
    for (const it of items().filter(i => m(i.name))) { if (left <= 0) break; const k = Math.min(left, it.count); await bot.toss(it.type, null, k); left -= k; n += k }
    // 3.5: rzeczy oddane graczowi – nie podnosić ich z powrotem przy zbieraniu z ziemi (5 min)
    const ids = []
    if (before && n) {
      await U.sleep(400)
      for (const e of Object.values(bot.entities)) if (e.name === 'item' && !before.has(e.id) && e.position.distanceTo(bot.entity.position) < 5) { A.unreach.set(e.id, Date.now() + 300000); ids.push(e.id) }
    }
    return n ? { ok: true, dropped: n, ids } : fail('nie mam: ' + a.item)
  }
  A.unreach = new Map() // id przedmiotu → do kiedy go pomijać
  // 3.5 drużyna: przedmiot leży bliżej innego bota z drużyny (albo kumpla) – to jego, nie zabieram
  A.mateCloser = (e) => {
    const me = bot.entity && bot.entity.position; if (!me) return false
    const d = e.position.distanceTo(me)
    return [...KU.others(bot.username), ...KU.friendList().map(f => f.nick)].some(n => { const p = bot.players[n] && bot.players[n].entity; return p && p.position.distanceTo(e.position) + 0.5 < d })
  }
  A.reachableDrop = (e) => e && e.name === 'item' && !(A.unreach.get(e.id) > Date.now()) && !A.mateCloser(e)
  A.pickup = async (sig, a) => {
    const c = a.near ? U.v(a.near) : bot.entity.position
    const r = a.radius || 8; const t0 = Date.now(); let n = 0
    const m = a.item ? A.matcher(a.item) : null
    const accepts = e => {
      if (e.name !== 'item' || e.isValid === false || e.position.distanceTo(c) > r) return false
      if (!a.near && A.mateCloser(e)) return false
      if (!m && !a.accept) return true
      const item = e.getDroppedItem?.()
      return item && (!m || m(item.name)) && (!a.accept || a.accept(item))
    }
    // nie da się dojść – nie blokuje reszty; pamiętane 3 min, żeby nie wracać do tego samego co 20 s
    const now0 = Date.now(); for (const [id, t] of A.unreach) if (t < now0) A.unreach.delete(id)
    const skip = new Set(a.retry ? [] : A.unreach.keys())
    // przedmiot pojawia się dopiero chwilę po wykopaniu (osobny pakiet z serwera) – poczekaj, aż się pojawi, max a.settle
    // (czekamy na NOWY przedmiot – inne leżące obok nie znaczą, że ten już wypadł)
    const before = a.before || new Set(Object.values(bot.entities).filter(e => e.name === 'item').map(e => e.id))
    const fresh = () => Object.values(bot.entities).some(e => e.name === 'item' && !before.has(e.id) && e.position.distanceTo(c) <= r)
    if (a.settle) { const t = Date.now(); while (!fresh() && Date.now() - t < a.settle) { U.check(sig); await U.sleep(50) } }
    // 3.4.1 (#55): bez wolnego slotu podnosi tylko to, co zmieści się do niepełnego stosu (wcześniej nie podnosił nic)
    const full = () => bot.inventory.emptySlotCount() === 0
    if (full() && !Object.values(bot.entities).some(e => accepts(e) && (() => { const it = e.getDroppedItem?.(); return it && A.roomFor(it.name) })())) return { ok: true, picked: 0, full: true }
    const count0 = Object.values(bot.entities).filter(accepts).length
    const budget = a.strictTime ? a.maxMs : Math.min(60000, Math.max(a.maxMs || 20000, count0 * 4000)) // dużo przedmiotów = więcej czasu
    while (Date.now() - t0 < budget) {
      U.check(sig)
      if (a.safe && !a.safe()) break
      const drops = Object.values(bot.entities).filter(e => !skip.has(e.id) && accepts(e) && (!full() || (() => { const it = e.getDroppedItem?.(); return it && A.roomFor(it.name) })()))
        .sort((x, y) => x.position.distanceTo(bot.entity.position) - y.position.distanceTo(bot.entity.position))
      if (!drops.length) break
      const d = drops[0]
      // wejdź NA przedmiot (zasięg podnoszenia ~1 blok w poziomie), nie tylko w pobliże
      const res = d.position.distanceTo(bot.entity.position) < 1.2 ? { ok: true } : await move.pf(sig, new goals.GoalNear(d.position.x, d.position.y, d.position.z, 0.6), move.moves.safe, { maxMs: Math.min(8000, budget - (Date.now() - t0)), stuckMs: 3000 })
      if (res.ok) {
        // ostatni krok prosto na przedmiot (pathfinder kończy na środku bloku, a przedmiot może leżeć przy krawędzi)
        if (U.flag('pickup') && d.isValid && bot.entities[d.id] && d.position.distanceTo(bot.entity.position) > 0.6 && !(move.danger && move.danger(d.position) > 0)) {
          await bot.lookAt(d.position.offset(0, 0.2, 0), true).catch(() => {})
          try {
            bot.setControlState('forward', true)
            const t2 = Date.now()
            while (d.isValid && bot.entities[d.id] && Date.now() - t2 < 700) await U.wait(sig, 50)
          } finally { bot.setControlState('forward', false) }
        }
        const t1 = Date.now(); while (d.isValid && bot.entities[d.id] && Date.now() - t1 < 1200) await U.wait(sig, 100)
        if (bot.entities[d.id] && d.isValid) { skip.add(d.id); A.unreach.set(d.id, Date.now() + 180000) } else n++
      } else if (a.dig && !d._digTried && d.position.distanceTo(bot.entity.position) <= 8) {
        // 3.4.6 (#83): przedmiot z wykopanej rudy leży w dziurze w ścianie (bot kopał z odległości) – dokop się do niego,
        // zamiast zostawiać („wykopałem węgiel”, a w plecaku nic). Pathfinder nie rusza budowli i nie kopie w dół.
        d._digTried = true
        step('dokopuję się do przedmiotu ' + U.fmt(d.position))
        const g = await move.goto(sig, d.position.floored(), 0, { dig: true, noCrumbs: true, maxMs: 15000 }).catch(e => { U.check(sig); return { ok: false } })
        const t1 = Date.now(); while (g.ok && d.isValid && bot.entities[d.id] && Date.now() - t1 < 1500) await U.wait(sig, 100)
        if (bot.entities[d.id] && d.isValid) { skip.add(d.id); A.unreach.set(d.id, Date.now() + 180000) } else n++
      } else { skip.add(d.id); A.unreach.set(d.id, Date.now() + 180000) }
    }
    const left = Object.values(bot.entities).filter(accepts)
    if (left.length) U.log(`podnoszenie: zostało ${left.length} (${skip.size} nie do dojścia${Date.now() - t0 >= budget ? ', skończył się czas' : ''}) – np. ${left.slice(0, 3).map(e => U.fmt(e.position)).join(', ')}`)
    return { ok: true, picked: n, unreachable: skip.size, left: left.length }
  }
  A.look = async (sig, a) => {
    if (a.pos) await bot.lookAt(U.v(a.pos).offset(0.5, 0.5, 0.5))
    else if (a.player) { const p = bot.players[a.player]; if (p && p.entity) await bot.lookAt(p.entity.position.offset(0, 1.6, 0)) }
    return { ok: true }
  }

  // ---------- JEDZENIE, SEN ----------
  const walkingFood = /^(cooked_\w+|bread|baked_potato|golden_carrot|apple|pumpkin_pie)$/
  A.walkingFood = () => A.findItem(walkingFood)
  const eatHeld = async (sig, food, walking) => {
    await bot.equip(food, 'hand')
    U.check(sig)
    if (!walking) await bot.look(bot.entity.yaw, Math.PI / 2, true).catch(() => {}) // w niebo: jedzenie, które da się posadzić, nie trafi w ziemię
    U.check(sig)
    const before = bot.food
    const watch = sig && setInterval(() => { if (sig.aborted && bot.usingHeldItem) bot.deactivateItem() }, 50)
    try { await bot.consume() } catch (e) {
      U.check(sig)
      // 3.3 (nadzór): „Promise timed out” przy jedzeniu – druga próba z ponownym wzięciem do ręki
      await U.sleep(300); await bot.equip(food, 'hand').catch(() => {})
      try { await bot.consume() } catch (e2) { U.check(sig); throw new Error('nie zjadłem: ' + e2.message) }
    } finally {
      if (watch) clearInterval(watch)
    }
    U.check(sig)
    return !walking || bot.food > before ? { ok: true, ate: food.name } : fail('serwer nie potwierdził jedzenia')
  }
  A.eatWhileWalking = (sig, food) => eatHeld(sig, food, true)

  const RAW_COOK = { beef: 'cooked_beef', porkchop: 'cooked_porkchop', mutton: 'cooked_mutton', chicken: 'cooked_chicken', cod: 'cooked_cod', salmon: 'cooked_salmon', potato: 'baked_potato', rabbit: 'cooked_rabbit' }
  // 3.4.5 (#80): jedzenie „o jeden krok”: snopek siana → 9 pszenicy → chleb; 3 pszenice → chleb. Bot z sianem w plecaku
  // nie jest „bez jedzenia” (wcześniej szedł polować, mając siano przy sobie).
  A.foodSoon = () => A.count('hay_block') > 0 || A.count('wheat') >= 3
  A.prepareFood = async (sig, job) => {
    if (A.count('hay_block') && A.count('wheat') < 3) { step('rozkładam snopek siana na pszenicę'); await A.craft(sig, { item: 'wheat', count: 9 }, job).catch(() => {}) }
    if (A.count('wheat') >= 3) { step('piekę chleb'); await A.craft(sig, { item: 'bread', count: Math.floor(A.count('wheat') / 3) }, job).catch(() => {}) }
    return A.count('bread') > 0
  }
  A.eat = async (sig, a) => {
    if (!items().some(i => FOOD_RE.test(i.name) && !BAD_FOOD_RE.test(i.name)) && A.foodSoon()) await A.prepareFood(sig)
    const foods = items().filter(i => FOOD_RE.test(i.name) && !BAD_FOOD_RE.test(i.name))
    const pref = (n) => /golden/.test(n) ? (a && a.urgent ? -1 : 9) : /^cooked_|bread|baked_potato|pie|stew|golden_carrot/.test(n) ? 0 : 5
    foods.sort((x, y) => pref(x.name) - pref(y.name))
    if (!foods.length && !(a && a.noChest)) {
      const c = world.findInChests(FOOD_RE).filter(x => !BAD_FOOD_RE.test(x.item)).map(x => Object.assign(x, { d: U.v(x.chest).distanceTo(bot.entity.position) })).filter(x => x.d < 64).sort((x, y) => x.d - y.d)[0]
      if (c) { const r = await A.take(sig, { pos: c.chest, item: c.item, count: 8 }); if (r.ok) return A.eat(sig, Object.assign({}, a, { noChest: true })) }
    }
    const f = foods[0]; if (!f) return fail('nie mam nic do jedzenia (ani w znanych skrzyniach)', { blocked: { kind: 'food' } })
    // 3.4.0 (#32): przy pełnym głodzie gra nie da zjeść zwykłego jedzenia („Food is full”) – tylko złote jabłko i chorus;
    // „jedz” przy pełnym pasku = „jestem najedzony”, nie błąd. Złote jabłko na pełnym głodzie tylko pilnie i bez pełnego życia.
    if (bot.food >= 20 && !(a && a.urgent && bot.health < 20 && /^(enchanted_)?golden_apple$|^chorus_fruit$/.test(f.name))) return { ok: true, already: true }
    // lepsza opcja domyślnie: surowe mięso/ryba/ziemniak → najpierw upiecz (2–3× więcej najedzenia), chyba że głód pilny
    const cooked = RAW_COOK[f.name]
    if (cooked && !(a && a.urgent) && bot.food > 6 && !(a && a.noCook) && (A.count(/^(coal|charcoal)$/) || A.count(/_planks$/) >= 2 || A.count(/_log$|_stem$/))) {
      step('najpierw piekę ' + f.name)
      const r = await A.smelt(sig, { item: cooked, count: Math.min(A.count(f.name), 8), wait: true }).catch(e => { U.check(sig); return { ok: false, why: e.message } })
      if (r && r.ok && A.count(cooked)) return A.eat(sig, Object.assign({}, a, { noCook: true }))
    }
    step('jem ' + f.name)
    return eatHeld(sig, f, false)
  }
  A.sleep = async (sig, a, job) => {
    if (bot.isSleeping) { while (bot.isSleeping) { if (sig && sig.aborted) { await bot.wake().catch(() => {}); U.check(sig) } await U.sleep(500) } return { ok: true } }
    let bed = null
    if (a && a.pos) bed = bot.blockAt(U.v(a.pos))
    const mine = world.bed('mine')
    if (!bed && mine) { if (!bot.blockAt(mine)) await move.goto(sig, mine, 2); bed = bot.blockAt(mine) }
    if (!bed || !bot.isABed(bed)) bed = bot.findBlock({ matching: (b) => bot.isABed(b) && !world.isOwnerBed(b.position), maxDistance: 48 })
    if (!bed) return fail('nie znam wolnego łóżka (nie śpię w łóżku gracza ' + U.owner() + ')')
    if (world.isOwnerBed(bed.position)) return fail('to łóżko gracza ' + U.owner() + ' — w nim nie śpię')
    if (!A.reachOk(bed.position, 3)) { const r = await A.goNear(sig, bed.position, null, job); if (!r.ok) return r }
    step('kładę się do łóżka')
    try { await bot.sleep(bed) } catch (e) { return fail(/monsters|potwor/i.test(e.message) ? 'potwory w pobliżu — nie da się spać' : /night|day|time/i.test(e.message) ? 'teraz nie da się spać (dzień)' : e.message) }
    if (!world.bed('mine')) world.setBed('mine', bed.position)
    while (bot.isSleeping) { if (sig && sig.aborted) { await bot.wake().catch(() => {}); U.check(sig) } await U.sleep(500) }
    return { ok: true }
  }

  // ---------- ATAK (na polecenie) ----------
  A.attack = async (sig, a, job) => {
    // 3.4.1 (#68): gracz, którego nie widać – odmowa (wcześniej nearestEntity(undefined) brało najbliższą krowę)
    const pl = a.player && Object.keys(bot.players).find(n => n.toLowerCase() === String(a.player).toLowerCase())
    if (a.player && !(pl && bot.players[pl].entity)) return fail('nie widzę gracza ' + a.player)
    const e = typeof a.entity === 'object' ? a.entity : (a.player ? bot.players[pl].entity : (bot.entities[a.entity] || ctx.nearestEntity(a.name || a.entity, 24)))
    // 3.4.1 (#66): konkretnego moba (po id) już nie ma – zwykle zabił go odruch walki, zanim zadanie ruszyło
    if (!e && a.entity != null && /^\d+$/.test(String(a.entity))) return { ok: true, gone: true }
    if (!e) return fail('nie widzę celu: ' + (a.name || a.player || a.entity))
    const pol = policy.canAttack(e, job); if (!pol.ok) return fail(pol.why)
    if (ctx.combat && e.type !== 'player' && ctx.combat.isEnemy(e)) {
      // walka odpuszcza cel dalej niz 24 bloki -> najpierw trzeba do niego podejsc
      if (e.position.distanceTo(bot.entity.position) > 16) await move.pf(sig, new goals.GoalFollow(e, 14), move.moves.safe, { maxMs: 45000, stuckMs: 6000 })
      if (e.isValid && e.position.distanceTo(bot.entity.position) > 24) return fail('nie mogę dojść do celu: ' + e.name)
      ctx.combat.engage(e, 'manual')
      const t0 = Date.now()
      while (e.isValid && ctx.combat.target && Date.now() - t0 < (a.maxMs || 60000)) { if (sig && sig.aborted) { ctx.combat.stop(); U.check(sig) } await U.sleep(200) }
      ctx.combat.stop()
      return e.isValid ? fail('cel nadal żyje') : { ok: true, killed: e.name }
    }
    // gracz albo zwierzę: prosty atak z cooldownem
    const K = require('./knowledge')
    step('atakuję ' + (e.username || e.name))
    const t0 = Date.now()
    while (e.isValid && Date.now() - t0 < (a.maxMs || 30000)) {
      U.check(sig)
      if (e.position.distanceTo(bot.entity.position) > 3) await move.pf(sig, new goals.GoalFollow(e, 2), move.moves.safe, { maxMs: 4000, stuckMs: 3000 }).catch(() => {})
      else { await bot.lookAt(e.position.offset(0, (e.height || 1.8) * 0.8, 0), true); bot.attack(e); await U.sleep(K.cooldownTicks(bot.heldItem && bot.heldItem.name) * 50) }
      if (a.hits && --a.hits <= 0) break
    }
    return { ok: true, alive: e.isValid }
  }

  // 3.4.4 (#77): cel pod ziemią, niżej niż bot (do 16 bloków), zadanie od gracza, z dala od budowli → można się przekopać
  A.digPathOk = (pos, job) => {
    const p = U.v(pos).floored(); const me = bot.entity.position
    return U.ownerOrder(job) && p.distanceTo(me) <= 16 && !(world.buildingAt && (world.buildingAt(me.floored(), 4) || world.buildingAt(p, 2)))
  }
  A.buried = (pos, job) => {
    const p = U.v(pos).floored(); const me = bot.entity.position
    if (!U.ownerOrder(job) || p.y >= Math.floor(me.y) || me.y - p.y > 16) return false
    if (world.buildingAt && world.buildingAt(me.floored(), 4)) return false
    return true
  }
  /** Schody w dół w stronę celu, aż stopy będą 1 blok nad nim (wtedy cel jest w zasięgu ręki). */
  A.digToward = async (sig, pos, job) => {
    const p = U.v(pos).floored(); const me = bot.entity.position
    const dx = p.x + 0.5 - me.x; const dz = p.z + 0.5 - me.z
    const dir = Math.abs(dx) < 1 && Math.abs(dz) < 1 ? null : Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'east' : 'west') : (dz > 0 ? 'south' : 'north')
    const jb = Object.assign({}, job, { grants: Object.assign({}, job && job.grants, { digDown: true }) })
    return A.stairsDown(sig, { dir, toY: p.y + 1 }, jb)
  }

  // ---------- BEZPIECZNE SCHODY W DÓŁ (tylko z poleceniem: kopalnia, zejście do jaskini) ----------
  // Schodek = 1 blok do przodu i 1 w dół, przejście wysokie na 3 (głowa nie uderza). Przed każdym krokiem sprawdza:
  // lawa/woda obok i pod spodem, pustka pod stopniem (stawia blok), spadające bloki nad głową.
  A.stairsDown = async (sig, a, job) => {
    if (!(job && job.grants && job.grants.digDown)) return fail('schody w dół kopię tylko na Twoje polecenie')
    const dirs = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }
    let dir = dirs[a.dir]
    if (!dir) { const yaw = bot.entity.yaw; const dx = -Math.sin(yaw), dz = -Math.cos(yaw); dir = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz)] }
    const toY = a.toY != null ? a.toY : bot.entity.position.y - (a.depth || 10)
    let steps = 0
    while (bot.entity.position.y > toY + 0.5) {
      U.check(sig)
      const me = bot.entity.position.floored()
      const next = me.offset(dir[0], -1, dir[1]) // gdzie staną stopy
      const cells = [next.offset(0, 2, 0), next.offset(0, 1, 0), next] // głowa (nad progiem), głowa, stopy
      for (const c of cells.concat([next.offset(0, -1, 0)])) {
        for (const f of FACES) { const b = bot.blockAt(c.plus(f)); if (b && /^(lava|flowing_lava)$/.test(b.name)) return fail(`lawa obok ${U.fmt(c)} — przerywam schody`, { steps }) }
      }
      for (const c of cells) {
        const b = bot.blockAt(c); if (!b) return fail('nie widzę dalej', { steps })
        if (/water/.test(b.name)) return fail('woda na drodze — przerywam schody', { steps })
        if (!REPLACEABLE_RE.test(b.name)) { const r = await A.dig(sig, { pos: U.arr(c), tag: 'schody', _noTunnel: true }, job); if (!r.ok) return fail('schody: ' + r.why, { steps }) }
      }
      const floor = bot.blockAt(next.offset(0, -1, 0))
      if (!floor || floor.boundingBox !== 'block') {
        const blk = A.findItem('SCAFFOLD'); if (!blk) return fail('pod stopniem jest dziura, a nie mam bloku', { steps })
        const r = await A.place(sig, { pos: U.arr(next.offset(0, -1, 0)), item: blk.name, tag: 'schody' }, job); if (!r.ok) return fail('nie załatałem dziury: ' + r.why, { steps })
      }
      const r = await move.pf(sig, new goals.GoalBlock(next.x, next.y, next.z), move.moves.safe, { maxMs: 6000, stuckMs: 3000 })
      if (!r.ok) return fail('nie zszedłem na stopień: ' + r.why, { steps })
      steps++
      if (steps % 8 === 0 && A.count('torch')) { const sp = bot.entity.position.floored().offset(-dir[0], 1, -dir[1]); await A.place(sig, { pos: U.arr(sp), item: 'torch', tag: 'pochodnia' }, job).catch(() => {}) }
    }
    return { ok: true, steps, y: Math.floor(bot.entity.position.y) }
  }

  A.settleMs = 350 // ile najwyżej czekać, aż wykopany blok „wypadnie” jako przedmiot (udawany świat w testach: mniej)
  A.REPLACEABLE_RE = REPLACEABLE_RE
  A.FOOD_RE = FOOD_RE
  return A
}

module.exports = { createActions, AIR_RE, REPLACEABLE_RE }
