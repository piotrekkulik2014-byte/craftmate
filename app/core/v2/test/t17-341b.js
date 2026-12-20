'use strict'
// 3.4.1: poprawki zgłoszeń #55–#71 (zbieranie, crafting, piec, stawianie, schron, walka, polecenia AI, nick właściciela, makra, ustawienia).
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb341b-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
const { createActions } = require('../lib/actions')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const APP = path.join(__dirname, '..', '..', '..')

const bot = makeBot(); flat(bot, 40); pathfinder(bot)
const reg = bot.registry
bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(3.5, 64, 0.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
const S = { bot: { owner: 'Piotrek' }, lab: {} }
const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: { leashFar: 100, leashNear: 60 }, flags: { idleWork: false }, settings: () => S })
c.chat.gap = 5
c.move.pf = async (sig) => { U.check(sig); await sleep(5); return { ok: true } }
c.move.goto = async (sig) => { U.check(sig); await sleep(5); return { ok: true } }
const job = (kind, args) => ({ id: 900 + Math.floor(Math.random() * 1e6), kind, args: args || {}, cp: {}, grants: {}, by: 'bot-local', for: 'Piotrek' })
const it = (name, count) => ({ name, count, type: reg.itemsByName[name].id, stackSize: reg.itemsByName[name].stackSize })

;(async () => {
  await sleep(300)

  await T('#56: crafting robi więcej niż 256 desek naraz', async () => {
    const inv = { oak_log: 200, oak_planks: 0 }
    const items = () => Object.entries(inv).filter(([, n]) => n > 0).map(([name, count]) => ({ name, count, type: reg.itemsByName[name].id }))
    const recipe = { result: { id: reg.itemsByName.oak_planks.id, count: 4 }, delta: [{ id: reg.itemsByName.oak_log.id, count: -1 }, { id: reg.itemsByName.oak_planks.id, count: 4 }] }
    const fb = { registry: reg, inventory: { items, count: (id) => items().filter(i => i.type === id).reduce((a, i) => a + i.count, 0) },
      recipesFor: () => inv.oak_log > 0 ? [recipe] : [], recipesAll: () => [recipe],
      craft: async (r, n) => { inv.oak_log -= n; inv.oak_planks += 4 * n }, closeWindow () {}, _client: { write () {} }, entity: { position: new Vec3(0, 64, 0) } }
    const s0 = U.sleep; U.sleep = async () => {}
    try {
      const A = createActions({ bot: fb, world: {}, move: {}, policy: {} })
      const r = await A.craft(null, { item: 'oak_planks', count: 300 })
      assert(r.ok && inv.oak_planks >= 300, JSON.stringify(r))
    } finally { U.sleep = s0 }
  })

  await T('#55: pełny plecak – podnosi do niepełnego stosu, a zbieranie drewna kończy się „pełny plecak”', async () => {
    const e0 = bot.inventory.emptySlotCount; const i0 = bot.inventory.items
    bot.inventory.emptySlotCount = () => 0
    try {
      bot.inventory.items = () => [it('oak_log', 10), ...Array.from({ length: 35 }, () => it('dirt', 64))]
      assert(c.act.roomFor('oak_log'), 'niepełny stos kłód = jest miejsce')
      assert(!c.act.roomFor('cobblestone'))
      bot.inventory.items = () => Array.from({ length: 36 }, () => it('dirt', 64))
      bot.setBlock(new Vec3(6, 64, 6), 'oak_log'); bot.setBlock(new Vec3(6, 65, 6), 'oak_log')
      let chopped = 0; const d0 = bot.dig; bot.dig = async (b) => { chopped++; return d0(b) }
      const r = await c.JOBS.collect.run(c, job('collect', { count: 8 }), U.signal())
      bot.dig = d0
      assert(!r.ok && /pełny plecak/.test(r.why), JSON.stringify(r))
      assert.strictEqual(chopped, 0, 'ścinał mimo pełnego plecaka')
    } finally { bot.inventory.emptySlotCount = e0; bot.inventory.items = i0; bot.setBlock(new Vec3(6, 64, 6), 'air'); bot.setBlock(new Vec3(6, 65, 6), 'air') }
  })

  await T('#61: pień na nylium (Nether) i na korzeniach namorzynu to drzewo', async () => {
    bot.setBlock(new Vec3(-6, 63, 6), 'crimson_nylium'); bot.setBlock(new Vec3(-6, 64, 6), 'crimson_stem'); bot.setBlock(new Vec3(-6, 65, 6), 'crimson_stem')
    try {
      const t = c.JOBS && require('../lib/jobs').pickTree(c, Object.assign(job('collect'), { cp: { bad: [] } }))
      assert(t && t.base && t.base.x === -6, 'nie widzi drzewa w Netherze: ' + JSON.stringify(t && t.base))
    } finally { for (const y of [64, 65]) bot.setBlock(new Vec3(-6, y, 6), 'air'); bot.setBlock(new Vec3(-6, 63, 6), 'grass_block') }
  })

  await T('#59: zdobywanie surowca nie wraca w kółko do bloku, do którego nie dochodzi', async () => {
    const logs = [new Vec3(10, 64, -10), new Vec3(12, 64, -10), new Vec3(14, 64, -10), new Vec3(16, 64, -10)]
    for (const p of logs) bot.setBlock(p, 'oak_log')
    const tried = []; const d0 = c.act.dig
    c.act.dig = async (sig, a) => { tried.push(String(a.pos)); return { ok: false, why: 'nie dochodzę' } }
    try {
      const r = await c.act.obtain(U.signal(), { item: 'oak_log', count: 4 }, job('prim'))
      assert(!r.ok, JSON.stringify(r))
      assert.strictEqual(new Set(tried).size, tried.length, 'ten sam blok kilka razy: ' + tried.join(' | '))
      assert(tried.length <= 3, 'prób: ' + tried.length)
    } finally { c.act.dig = d0; for (const p of logs) bot.setBlock(p, 'air') }
  })

  await T('#60 #64: piec – wsad tylko z jednego przedmiotu, kłody na paliwo i wsad się nie dublują; pieczony królik', async () => {
    const inv = {}
    const items = () => Object.entries(inv).filter(([, n]) => n > 0).map(([name, count]) => ({ name, count, type: reg.itemsByName[name].id }))
    const put = []
    const furnace = { position: new Vec3(1, 64, 0), name: 'furnace' }
    const fw = { _fuel: null, outputItem: () => null, inputItem: () => null, fuelItem: () => fw._fuel, fuel: 0, takeOutput: async () => {}, close () {},
      putFuel: async (type, m, n) => { const name = reg.items[type].name; inv[name] -= n; if (inv[name] < 0) throw new Error('za mało ' + name); fw._fuel = { name, count: n }; put.push(['fuel', name, n]) },
      putInput: async (type, m, n) => { const name = reg.items[type].name; inv[name] -= n; if (inv[name] < 0) throw new Error("Can't find " + name + ' in slots'); put.push(['in', name, n]) } }
    const fb = { registry: reg, inventory: { items, count: (id) => items().filter(i => i.type === id).reduce((a, i) => a + i.count, 0), emptySlotCount: () => 20 },
      findBlock: () => furnace, blockAt: () => furnace, openFurnace: async () => fw, entity: { position: new Vec3(1.5, 64, 1.5) }, closeWindow () {}, _client: { write () {} } }
    const A = createActions({ bot: fb, world: { findKnown: () => [], setFurnace () {} }, move: {}, policy: {} })
    const run = (item, n) => A.smelt(null, { item, count: n, waitMs: 0 }, job('prim'))
    Object.assign(inv, { sand: 5, red_sand: 5, coal: 4 }); put.length = 0
    await run('glass', 8)
    assert.deepStrictEqual(put.filter(p => p[0] === 'in'), [['in', 'sand', 5]], JSON.stringify(put))
    for (const k in inv) delete inv[k]; Object.assign(inv, { oak_log: 8 }); put.length = 0; fw._fuel = null
    await run('charcoal', 8)
    const used = put.reduce((a, p) => a + (p[1] === 'oak_log' ? p[2] : 0), 0)
    assert(used <= 8 && put.some(p => p[0] === 'in'), JSON.stringify(put))
    for (const k in inv) delete inv[k]; Object.assign(inv, { rabbit: 2, coal: 1 }); put.length = 0; fw._fuel = null
    await run('cooked_rabbit', 2)
    assert(put.some(p => p[0] === 'in' && p[1] === 'rabbit'), 'królik: ' + JSON.stringify(put))
  })

  await T('#62: stół za ścianą (nie dojdę) → stawiam własny zamiast przerywać', async () => {
    const tp = new Vec3(20, 64, 20); bot.setBlock(tp, 'crafting_table')
    const g0 = c.act.goNear; const i0 = bot.inventory.items; const placed = []
    const p0 = c.act.place
    c.act.goNear = async (sig, p) => (U.v(p).equals(tp) ? { ok: false, why: 'nie dochodzę' } : { ok: true })
    c.act.place = async (sig, a) => { placed.push(a.item); bot.setBlock(U.v(a.pos), a.item); return { ok: true } }
    bot.inventory.items = () => [it('crafting_table', 1)]
    try {
      bot.entity.position = new Vec3(0.5, 64, 0.5)
      const r = await c.act.getTable(U.signal(), job('prim'))
      assert(r.ok && placed.includes('crafting_table'), JSON.stringify(r) + ' ' + placed)
    } finally { c.act.goNear = g0; c.act.place = p0; bot.inventory.items = i0; bot.setBlock(tp, 'air') }
  })

  await T('#63: stawianie – glass ≠ glass_pane, pochodnia na ścianie = pochodnia', async () => {
    const p = new Vec3(3, 64, 3); const i0 = bot.inventory.items
    bot.inventory.items = () => [it('glass', 4), it('torch', 4)]
    try {
      bot.setBlock(p, 'glass_pane')
      const r1 = await c.act.place(U.signal(), { pos: U.arr(p), item: 'glass' }, job('prim'))
      assert(!r1.already, 'szyba wzięta za szkło')
      bot.setBlock(p, 'wall_torch')
      const r2 = await c.act.place(U.signal(), { pos: U.arr(p), item: 'torch' }, job('prim'))
      assert(r2.ok && r2.already, JSON.stringify(r2))
    } finally { bot.inventory.items = i0; bot.setBlock(p, 'air') }
  })

  await T('#65: przy 8 HP obok zombie odruch to odwrót, nie walka', async () => {
    const h0 = bot.health; bot.health = 8
    bot.entity.position = new Vec3(0.5, 64, 0.5)
    bot.entities[77] = { id: 77, name: 'zombie', type: 'mob', position: new Vec3(2.5, 64, 0.5), height: 1.95, isValid: true, velocity: new Vec3(0, 0, 0) }
    try {
      const r = c.instinct.check(null)
      assert(r && r.kind === 'uciekam', 'odruch: ' + (r && r.kind))
    } finally { bot.health = h0; delete bot.entities[77] }
  })

  await T('#66 #68: atak – cel już zabity = wykonane; niewidoczny gracz = odmowa (nie najbliższa krowa)', async () => {
    const r1 = await c.act.attack(U.signal(), { entity: 4242 }, job('prim'))
    assert(r1.ok, JSON.stringify(r1))
    bot.entities[55] = { id: 55, name: 'cow', type: 'mob', position: new Vec3(1.5, 64, 1.5), height: 1.4, isValid: true }
    let hits = 0; const a0 = bot.attack; bot.attack = () => hits++
    try {
      const r2 = await c.act.attack(U.signal(), { player: 'Janek', hits: 3 }, job('prim', {}))
      assert(!r2.ok && /nie widzę gracza/.test(r2.why), JSON.stringify(r2)); assert.strictEqual(hits, 0)
      assert.strictEqual(c.nearestEntity(undefined, 24), null)
    } finally { bot.attack = a0; delete bot.entities[55] }
  })

  await T('#67: AI „goto” z samą nazwą miejsca – idzie do bazy / miejsca, bez wyjątku', async () => {
    c.world.setBase(new Vec3(15, 64, 15)); c.world.setPlace('kopalnia', new Vec3(-15, 64, 5))
    const g0 = c.act.goto; const went = []
    c.act.goto = async (sig, a) => { went.push(a.pos); return { ok: true } }
    try {
      assert((await c.JOBS.goto.run(c, job('goto', { name: 'baza' }), U.signal())).ok)
      assert((await c.JOBS.goto.run(c, job('goto', { name: 'kopalnia' }), U.signal())).ok)
      const r = await c.JOBS.goto.run(c, job('goto', { name: 'nibylandia' }), U.signal())
      assert(!r.ok && /nie znam miejsca/.test(r.why), JSON.stringify(r))
      assert.deepStrictEqual(went.map(p => U.arr(p).join(',')), ['15,64,15', '-15,64,5'])
    } finally { c.act.goto = g0 }
  })

  await T('#69: właściciel wpisany małymi literami – bot znajduje go w grze', async () => {
    S.bot.owner = 'piotrek'
    try {
      assert.strictEqual(c.ownerName(), 'Piotrek')
      assert(c.ownerEntity(), 'nie widzi właściciela')
    } finally { S.bot.owner = 'Piotrek' }
  })

  await T('#70: krok makra dla AI trafia do wbudowanego myśliciela', async () => {
    const Thinker = require('../../thinker')
    const Th = Thinker.Thinker || Thinker
    const th = new Th(c, U, () => ({ ai: { enabled: true, provider: 'openai', model: 'x' } }))
    const got = []; th.push = (x) => got.push(x)
    try {
      th.consider({ type: 'chat', player: 'Piotrek', text: 'zrób ogrodzenie wokół pola', from_macro: 'x', handled: false })
      assert.strictEqual(got.length, 1, 'krok makra pominięty')
    } finally { U.bus.off('event', th.onEvent) }
  })

  await T('#71: zmiana „pracy w wolnym czasie” działa od razu (zapis ustawień i wejście do świata)', async () => {
    const app = fs.readFileSync(path.join(APP, 'core', 'app.js'), 'utf8')
    assert(/runner\.flags\.idleWork = idle\(\)/.test(app), 'zapis ustawień nie zmienia flagi')
    const run = fs.readFileSync(path.join(APP, 'core', 'runner.js'), 'utf8')
    assert(/this\.flags\.idleWork = cfg\.behavior\.idleWork !== false/.test(run), 'wejście do świata tylko wyłącza')
  })

  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
