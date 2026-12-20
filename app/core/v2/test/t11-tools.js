'use strict'
// Test na sucho: narzędzia i łańcuch „problem → rozwiązanie” (prawdziwe przepisy z gry), ruch dla ciała 2-blokowego,
// podnoszenie przedmiotów (czeka, aż wypadną; pomija niedostępne, nie przerywa reszty).
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb11-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const bot = makeBot(); flat(bot, 24); pathfinder(bot)
const reg = bot.registry
const Recipe = require('prismarine-recipe')(reg).Recipe
// ekwipunek i crafting jak w grze (przepisy z danych 26.1)
const inv = new Map()
const give = (name, n) => inv.set(name, (inv.get(name) || 0) + n)
bot.inventory.items = () => [...inv].filter(([, n]) => n > 0).map(([name, count]) => ({ name, count, type: reg.itemsByName[name].id }))
bot.inventory.count = (id) => inv.get(reg.items[id].name) || 0
bot.inventory.emptySlotCount = () => 30
const can = (r) => (r.delta || []).every(d => d.count >= 0 || bot.inventory.count(d.id) >= -d.count)
bot.recipesAll = (id, meta, table) => Recipe.find(id, null).filter(r => table || !r.requiresTable)
bot.recipesFor = (id, meta, n, table) => bot.recipesAll(id, meta, table).filter(can)
bot.craft = async (r) => { for (const d of r.delta) give(reg.items[d.id].name, d.count) }
const dug = []
bot.dig = async (b) => { dug.push(b.name); const drop = (reg.blocks[b.type].drops || [])[0]; bot.setBlock(b.position, 'air'); if (drop != null) give(reg.items[typeof drop === 'object' ? drop.drop : drop].name, 1) }
bot.placeBlock = async (ref, face) => { bot.setBlock(ref.position.plus(face), bot.heldItem.name); give(bot.heldItem.name, -1) }
bot.equip = async (it) => { bot.heldItem = it }

const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: { leashFar: 100, leashNear: 60 }, flags: { idleWork: false } })
c.chat.gap = 5; c.act.settleMs = 0
const standable = (p) => c.move.fits(p)
c.move.pf = async (sig, goal) => {
  for (let r = 0; r <= 8; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -3; dy <= 3; dy++) for (let dz = -r; dz <= r; dz++) {
    const p = new Vec3(Math.floor(goal.x || 0) + dx, Math.floor(goal.y != null ? goal.y : 64) + dy, Math.floor(goal.z || 0) + dz)
    if (standable(p) && goal.isEnd(p)) { bot.entity.position = p.offset(0.5, 0, 0.5); await sleep(2); return { ok: true } }
  }
  return { ok: false, why: 'brak miejsca (test)' }
}
const tree = (x, z, h) => { for (let y = 64; y < 64 + h; y++) bot.setBlock(new Vec3(x, y, z), 'oak_log', null, true) }
const job = (kind) => ({ id: 99, kind, for: 'Piotrek', by: 'bot-local', grants: {}, cp: {}, args: {} })

;(async () => {
  await sleep(150)
  await T('kamień bez kilofa: robi drewniany kilof z drewna (deski → patyki → stół → kilof) i kopie', async () => {
    inv.clear(); give('oak_log', 3)
    bot.setBlock(new Vec3(3, 64, 0), 'stone')
    const r = await c.act.dig(null, { pos: [3, 64, 0] }, job('prim'))
    assert(r.ok, JSON.stringify(r))
    assert(inv.get('wooden_pickaxe') === 1, 'kilof: ' + JSON.stringify([...inv]))
    assert(inv.get('cobblestone') >= 1)
  })
  await T('brak materiałów na kilof: łańcuch idzie dalej – sam zbiera drewno z drzewa obok', async () => {
    inv.clear(); tree(-4, -4, 5)
    bot.setBlock(new Vec3(3, 64, 2), 'stone')
    const r = await c.act.dig(null, { pos: [3, 64, 2] }, job('prim'))
    assert(r.ok, JSON.stringify(r))
    assert(dug.includes('oak_log') && inv.get('wooden_pickaxe') === 1)
  })
  await T('kamienny kilof z bruku, który sam wykopie drewnianym (rozwiązanie ma swój problem → też rozwiązane)', async () => {
    inv.clear(); give('oak_log', 4)
    for (let x = 6; x < 10; x++) bot.setBlock(new Vec3(x, 64, 6), 'stone')
    const r = await c.act.obtain(null, { item: 'stone_pickaxe', count: 1 }, job('prim'))
    assert(r.ok && inv.get('stone_pickaxe') === 1, JSON.stringify(r) + ' ' + JSON.stringify([...inv]))
  })
  await T('przy dostępnych zamiennikach kamienna siekiera zużywa bruk', async () => {
    inv.clear(); give('cobblestone', 3); give('blackstone', 3); give('stick', 2)
    const recipesFor = bot.recipesFor
    bot.recipesFor = (...args) => recipesFor(...args).sort((a, b) => {
      const usesCobble = recipe => recipe.delta.some(d => d.id === reg.itemsByName.cobblestone.id)
      return Number(usesCobble(a)) - Number(usesCobble(b))
    })
    try {
      const r = await c.act.craft(null, { item: 'stone_axe' }, job('prim'))
      assert(r.ok, JSON.stringify(r))
      assert.strictEqual(inv.get('cobblestone'), 0)
      assert.strictEqual(inv.get('blackstone'), 3)
    } finally { bot.recipesFor = recipesFor }
  })
  await T('przy braku składników liczy brakujące sztuki na całą partię i zdobywa najlepszy zamiennik', async () => {
    inv.clear(); give('blackstone', 2); give('stick', 4)
    const request = { item: 'stone_axe', count: 2 }
    const blocked = await c.act.craft(null, { ...request, noObtain: true }, job('prim'))
    assert.strictEqual(blocked.why, 'brakuje: 4× blackstone')
    const obtain = c.act.obtain
    const gathered = []
    c.act.obtain = async (sig, { item, count }) => {
      gathered.push([item, count])
      inv.set(item, count)
      return { ok: true }
    }
    try {
      const r = await c.act.craft(null, request, job('prim'))
      assert(r.ok, JSON.stringify(r))
      assert.deepStrictEqual(gathered, [['blackstone', 6]])
      assert.strictEqual(inv.get('stone_axe'), 2)
    } finally { c.act.obtain = obtain }
  })
  await T('radar szuka poza 48 blokami także bez Alfy', async () => {
    inv.clear(); give('wooden_pickaxe', 1)
    const source = new Vec3(4, 64, 4)
    bot.setBlock(source, 'stone')
    const findBlocks = bot.findBlocks
    const distances = []
    const stone = reg.blocksByName.stone.id
    bot.findBlocks = options => {
      if (!Array.isArray(options.matching) || !options.matching.includes(stone)) return findBlocks(options)
      distances.push(options.maxDistance)
      return options.maxDistance === 96 ? [source] : []
    }
    try {
      assert(!U.flag('kernel30'))
      const r = await c.act.obtain(null, { item: 'cobblestone' }, job('prim'))
      assert(r.ok, JSON.stringify(r))
      assert.deepStrictEqual(distances, [48, 96])
    } finally { bot.findBlocks = findBlocks }
  })
  await T('dłuższa praca (drewno): od 3. kłody robi sobie siekierę', async () => {
    inv.clear(); give('oak_planks', 8); tree(8, -6, 6)
    const j = job('collect')
    for (let y = 64; y < 69; y++) await c.act.dig(null, { pos: [8, y, -6] }, j)
    assert(Object.keys(Object.fromEntries(inv)).some(n => /_axe$/.test(n) && !/pickaxe/.test(n)), JSON.stringify([...inv]))
  })
  await T('pętla w łańcuchu jest wykrywana i opisana (nie kręci się w kółko)', async () => {
    inv.clear()
    const r = await c.act.obtain(null, { item: 'stick', count: 1, _chain: ['stick'] }, job('prim'))
    assert(!r.ok && r.loop && /kręcę się w kółko: stick → stick/.test(r.why), JSON.stringify(r))
  })
  await T('nie da się zdobyć: mówi dokładnie, czego brakuje (cały łańcuch)', async () => {
    inv.clear()
    for (let x = -24; x <= 24; x++) for (let z = -24; z <= 24; z++) for (let y = 64; y < 72; y++) { const b = bot.blockAt(new Vec3(x, y, z)); if (b && /_log$/.test(b.name)) bot.setBlock(b.position, 'air', null, true) }
    bot.setBlock(new Vec3(3, 64, 4), 'iron_ore')
    const r = await c.act.dig(null, { pos: [3, 64, 4] }, job('prim'))
    assert(!r.ok && /kilofa/.test(r.why) && /drewn|log|planks|stick|brakuje/.test(r.why), r.why)
  })
  await T('ciało 2 bloki: miejsce z blokiem na wysokości głowy się nie liczy', () => {
    const p = new Vec3(12, 64, 12)
    assert(c.move.fits(p))
    bot.setBlock(p.offset(0, 1, 0), 'stone')
    assert(!c.move.fits(p), 'głowa zablokowana')
    bot.setBlock(p.offset(0, 1, 0), 'air'); bot.setBlock(p.offset(0, -1, 0), 'air')
    assert(!c.move.fits(p), 'bez podłoża')
    bot.setBlock(p.offset(0, -1, 0), 'grass_block')
  })
  await T('odklinowanie wybiera kierunek, gdzie zmieści się całe ciało (nie skacze w ścianę na wysokości głowy)', async () => {
    const me = new Vec3(15, 64, 15); bot.entity.position = me.offset(0.5, 0, 0.5)
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) bot.setBlock(me.offset(dx, 1, dz), 'stone') // głowa zablokowana wszędzie poza północą
    let looked = null
    bot.lookAt = async (p) => { looked = p }
    bot.setControlState = (k, v) => { if (k === 'forward' && v && looked) bot.entity.position = new Vec3(Math.floor(looked.x) + 0.5, 64, Math.floor(looked.z) + 0.5) }
    const moved = await c.move.unstuck(null)
    assert(moved, 'ruszył')
    assert.strictEqual(Math.floor(bot.entity.position.z), 14, 'poszedł na północ: ' + bot.entity.position)
    bot.setControlState = () => {}
  })
  await T('podnoszenie: czeka, aż przedmiot wypadnie; niedostępny pomija i zbiera resztę', async () => {
    bot.entity.position = new Vec3(0.5, 64, 0.5)
    let id = 500
    const drop = (x, z) => { const e = { id: id++, name: 'item', position: new Vec3(x, 64, z), isValid: true }; bot.entities[e.id] = e; return e }
    setTimeout(() => drop(2.5, 0.5), 120) // pojawia się po chwili (jak w grze)
    const far = drop(9.5, 9.5); const near = drop(-2.5, 0.5)
    const pf = c.move.pf
    c.move.pf = async (sig, goal) => { if (goal.x === 9 && goal.z === 9) return { ok: false, why: 'nie dojdę' }; bot.entity.position = new Vec3(goal.x, 64, goal.z); for (const e of Object.values(bot.entities)) if (e.name === 'item' && e.position.distanceTo(bot.entity.position) < 1) { e.isValid = false; delete bot.entities[e.id] } return { ok: true } }
    const r = await c.act.pickup(null, { radius: 16, maxMs: 6000, settle: 400 })
    c.move.pf = pf
    const left = Object.values(bot.entities).filter(e => e.name === 'item').map(e => e.id)
    assert.deepStrictEqual(left, [far.id], 'zostaje tylko niedostępny: ' + JSON.stringify(r)) // spóźniony i bliski podniesione
    assert.strictEqual(r.unreachable, 1)
  })
  await T('3.4.0 (#17): drzewo na skarpie 12 bloków wyżej przegrywa z drzewem obok; drzewo nie do dojścia – po 30 s następne', async () => {
    const { pickTree, chopTree } = require('../lib/jobs')
    bot.entity.position = new Vec3(0.5, 64, 10.5)
    for (let y = 64; y < 76; y++) bot.setBlock(new Vec3(2, y, 12), 'dirt', null, true) // skarpa tuż obok
    for (let y = 76; y < 80; y++) bot.setBlock(new Vec3(2, y, 12), 'oak_log', null, true)
    tree(16, 10, 4) // równo z botem, 16 bloków dalej (w linii prostej dalej niż pień na skarpie)
    const jw = job('wood'); jw.cp.bad = []; const t = pickTree(c, jw); assert(t && t.base.x === 16, 'wybrał ' + (t && U.fmt(t.base)))
    // drzewo, do którego bot nie dochodzi (ruch nigdy się nie kończy) – zadanie nie wisi na nim
    const goNear = c.act.goNear; const goto = c.move.goto
    c.act.goNear = async (sig) => { await U.wait(sig, 600000) }; c.move.goto = async (sig) => { await U.wait(sig, 600000); return { ok: false } }
    c.STALL_MS = 400
    try {
      const t0 = Date.now()
      const r = await chopTree(c, Object.assign(job('wood'), { cp: { bad: [], workload: {} } }), U.signal(), { base: new Vec3(2, 76, 12), species: 'oak' })
      assert(!r.ok && Date.now() - t0 < 5000, JSON.stringify(r) + ' ' + (Date.now() - t0) + ' ms')
    } finally { c.act.goNear = goNear; c.move.goto = goto; delete c.STALL_MS }
    for (let y = 64; y < 80; y++) bot.setBlock(new Vec3(2, y, 12), 'air', null, true)
    for (let y = 64; y < 68; y++) bot.setBlock(new Vec3(16, y, 10), 'air', null, true)
  })
  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
