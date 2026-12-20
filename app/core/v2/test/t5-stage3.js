'use strict'
// Etap 3 na sucho: budowa domu z jednego gatunku, łóżko, uczenie (fakty, makra, wzory), widok PNG, odzyskiwanie po śmierci.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, house, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
const { PLANS } = require('../lib/build')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const bot = makeBot(); flat(bot, 40); pathfinder(bot)
bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(0.5, 64, 0.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
bot.placeBlock = async (ref, face) => { const p = ref.position.plus(face); const n = bot.heldItem.name; bot.setBlock(p, n === 'oak_door' ? 'oak_door' : n) }
bot.look = async (yaw) => { bot.entity.yaw = yaw }
bot._placeBlockWithOptions = async (ref, face) => {
  const name = bot.heldItem.name
  if (!name.endsWith('_bed')) return bot.placeBlock(ref, face)
  const [facing, dx, dz] = [[0, 'north', 0, -1], [Math.PI, 'south', 0, 1],
    [-Math.PI / 2, 'east', 1, 0], [Math.PI / 2, 'west', -1, 0]].find(([yaw]) => yaw === bot.entity.yaw).slice(1)
  const foot = ref.position.plus(face)
  bot.setBlock(foot, name, { facing, part: 'foot', occupied: false })
  bot.setBlock(foot.offset(dx, 0, dz), name, { facing, part: 'head', occupied: false })
}
const it = (name, count) => ({ name, count, type: bot.registry.itemsByName[name].id })
bot._items = [it('oak_log', 60), it('oak_planks', 200), it('cobblestone', 40), it('glass', 10), it('oak_door', 1), it('crafting_table', 1), it('chest', 1), it('torch', 4), it('white_bed', 1)]
const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: { leashFar: 100, leashNear: 60 }, flags: { idleWork: false } })
c.chat.gap = 2
const standable = (p) => { const a = bot.blockAt(p), h = bot.blockAt(p.offset(0, 1, 0)), u = bot.blockAt(p.offset(0, -1, 0)); return a && h && u && a.boundingBox === 'empty' && h.boundingBox === 'empty' && u.boundingBox === 'block' }
c.move.pf = async (sig, goal) => {
  U.check(sig)
  for (let r = 0; r <= 6; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -6; dy <= 3; dy++) for (let dz = -r; dz <= r; dz++) {
    const p = new Vec3(Math.floor(goal.x || 0) + dx, Math.floor(goal.y != null ? goal.y : 64) + dy, Math.floor(goal.z || 0) + dz)
    if (standable(p) && goal.isEnd(p)) { bot.entity.position = p.offset(0.5, 0, 0.5); return { ok: true } }
  }
  return { ok: false, why: 'brak miejsca (test)' }
}
const say = (t) => bot.emit('chat', 'Piotrek', t)
const said = () => bot._said || [];
(async () => {
  await sleep(300)
  await T('„zbuduj duży dom” → dom z dębu, gotowy, sprawdzony na żywo, zapisany jako budowla', async () => {
    say('zbuduj duży dom'); 
    const t0 = Date.now(); while (Date.now() - t0 < 150000 && (c.brain.has(j => j.kind === 'build') || c.brain.pendingQuestion())) { if (c.brain.pendingQuestion()) say('tak'); await sleep(200) }
    const b = c.world.buildings().find(x => x.made === 'Claude')
    assert(b, 'budowla w pamięci: ' + said().slice(-3))
    assert.strictEqual(b.status, 'gotowy', 'status ' + b.status + ' | ' + said().slice(-2) + JSON.stringify(c.brain.history(3)) + JSON.stringify(c.brain.jobs().map(j => [j.label, j.status, j.progress])) + c.brain.stepText)
    const O = new Vec3(...b.origin); const plan = PLANS.duzy()
    let good = 0; for (const q of plan.blocks) { const x = bot.blockAt(O.offset(...q.p)); if (x && x.name !== 'air') good++ }
    assert.strictEqual(good, plan.blocks.length)
    const woods = new Set(); for (const q of plan.blocks) { const n = bot.blockAt(O.offset(...q.p)).name; if (/_(log|planks)$/.test(n)) woods.add(n.split('_')[0]) }
    assert.deepStrictEqual([...woods], ['oak'], 'jeden gatunek')
    assert(/_door$/.test(bot.blockAt(O.offset(...plan.door)).name), 'drzwi')
    assert(b.doors.length >= 1, 'drzwi w pamięci')
    assert(said().some(s => /Dom gotowy/.test(s)))
  })
  await T('„zbuduj dom” przy gotowym domu nie wznawia starego, „popraw dom” uzupełnia tylko braki', async () => {
    const b = c.world.buildings().find(x => x.made === 'Claude'); const O = new Vec3(...b.origin)
    bot.setBlock(O.offset(0, 2, 2), 'air'); bot.setBlock(O.offset(1, 5, 1), 'air')
    say('popraw dom'); const t0 = Date.now(); await sleep(300); while (Date.now() - t0 < 60000 && c.brain.has(j => j.kind === 'build')) await sleep(200)
    assert(!c.world.changes({ who: 'Claude', n: 400 }).some(e => e.t > t0 && /chest|door|crafting/.test(e.from)), 'nie ruszył wyposażenia')
    assert.notStrictEqual(bot.blockAt(O.offset(0, 2, 2)).name, 'air', said().slice(-3) + JSON.stringify(c.brain.history(2))); assert.notStrictEqual(bot.blockAt(O.offset(1, 5, 1)).name, 'air')
    assert.strictEqual(c.world.buildings().filter(x => x.made === 'Claude').length, 1, 'ta sama budowla, nie nowa')
  })
  await T('3.4.0 (#31): okno z szyb, gdy bot nie ma zwykłego szkła – dom gotowy, butelka to nie szkło', async () => {
    const b = c.world.buildings().find(x => x.made === 'Claude'); const O = new Vec3(...b.origin); const plan = PLANS.duzy()
    const win = plan.blocks.find(q => q.m === 'GLASS'); assert(win, 'plan ma okna')
    bot.setBlock(O.offset(...win.p), 'air')
    bot._items = bot._items.filter(i => i.name !== 'glass').concat([it('glass_bottle', 3), it('glass_pane', 4)])
    say('popraw dom'); const t0 = Date.now(); await sleep(300); while (Date.now() - t0 < 60000 && c.brain.has(j => j.kind === 'build')) await sleep(200)
    assert.strictEqual(bot.blockAt(O.offset(...win.p)).name, 'glass_pane', said().slice(-3).join(' | '))
    assert.strictEqual(c.world.buildings().find(x => x.made === 'Claude').status, 'gotowy')
  })
  await T('kłody domu nigdy nie są brane za drzewo', async () => {
    const b = c.world.buildings().find(x => x.made === 'Claude'); const O = new Vec3(...b.origin)
    assert(c.world.isProtected(O, 'oak_log'))
  })
  await T('uczenie: fakt, miejsce, makro, wzór budowli', async () => {
    say('zapamiętaj, że diamenty są w kopalni pod bazą'); await sleep(50)
    assert(c.teach.data().facts.some(f => /diamenty/.test(f.text)))
    say('naucz się patrol: chodź; czekaj'); await sleep(50); assert(c.teach.data().macros.patrol)
    bot.players.Piotrek.entity.position = new Vec3(20, 64, 20); say('róg 1')
    for (let x = 20; x < 23; x++) for (let z = 20; z < 23; z++) bot.setBlock(new Vec3(x, 64, z), 'cobblestone')
    bot.players.Piotrek.entity.position = new Vec3(22, 65, 22); say('róg 2'); say('zapisz wzór kamyk'); await sleep(50)
    assert(c.teach.data().schem.kamyk && c.teach.data().schem.kamyk.count === 9, JSON.stringify(c.teach.data().schem))
    bot.players.Piotrek.entity.position = new Vec3(-20.5, 64, -20.5)
    say('zbuduj kamyk'); const t0 = Date.now(); await sleep(200); while (Date.now() - t0 < 15000 && c.brain.has(j => j.kind === 'schem')) await sleep(100)
    assert.strictEqual(bot.blockAt(new Vec3(-18, 64, -18)).name, 'cobblestone', said().slice(-2))
    say('patrol'); await sleep(300); assert(c.brain.has(j => j.kind === 'macro' || j.kind === 'wait' || j.kind === 'follow'))
    c.brain.cancel('all'); await sleep(200)
  })
  await T('widok PNG (z pamięci też) + mapa/struktury', async () => {
    const r = await c.ops.handle({ op: 'view', mode: 'top', at: 'bot', r: 16 })
    assert(r.ok && fs.existsSync(r.result.file), JSON.stringify(r).slice(0, 200))
    const buf = fs.readFileSync(r.result.file); assert(buf.slice(1, 4).toString() === 'PNG')
    say('mapa'); await sleep(50); assert(/Pamiętam/.test(said().slice(-1)[0]))
  })
  await T('łóżko: stawia i zapamiętuje jako swoje', async () => {
    say('zrób łóżko'); const t0 = Date.now(); await sleep(200); while (Date.now() - t0 < 10000 && c.brain.has(j => j.kind === 'bed')) await sleep(100)
    assert(c.world.bed('mine'), said().slice(-2))
  })
  await T('śmierć → po odrodzeniu idzie po rzeczy', async () => {
    const previous = bot._items
    bot._items = [it('iron_sword', 1)]
    bot.emit('death'); bot._items = []; bot.emit('spawn'); await sleep(1300)
    try { assert(c.brain.has(j => j.kind === 'recover') || c.brain.history(5).some(h => h.kind === 'recover'), 'zadanie odzyskiwania') }
    finally { c.brain.cancel('all'); bot._items = previous }
  })
  await T('kostka: 6 zdjęć z zewnątrz + 6 od środka, dziura widoczna, nowy projekt nadpisuje stary', async () => {
    house(bot, 25, 25); bot.setBlock(new Vec3(27, 65, 31), 'air', null, true) // dziura w tylnej (południowej) ścianie
    const box = { min: [25, 63, 25], max: [31, 67, 31], name: 'testowy dom', doors: [{ pos: [28, 64, 25] }] }
    const r = (await c.ops.handle({ op: 'view', mode: 'cube', box })).result
    const files = fs.readdirSync(r.folder).filter(f => f.endsWith('.png')).sort()
    assert.strictEqual(files.length, 13, files.join())
    assert.strictEqual(r.project.front, 'północ')
    const back = r.views.find(v => v.name.startsWith('tył (') && !v.inside); assert(back.exact.holes === 1 && back.exact.holesAt[0].join() === '27,65,31', JSON.stringify(back.exact))
    const backIn = r.views.find(v => v.name.startsWith('tył od środka')); assert(backIn.exact.holes === 1, JSON.stringify(backIn.exact))
    assert.strictEqual(r.views.find(v => v.name === 'dach z góry').exact.holes, 0)
    assert.deepStrictEqual(r.views.map(v => v.inside), [false, false, false, false, false, false, true, true, true, true, true, true], 'najpierw z zewnątrz, potem od środka')
    assert(/chest|red_bed/.test(r.views.find(v => v.name === 'podłoga od środka').exact.blocks.join()), 'w środku widać meble')
    fs.writeFileSync(path.join(r.folder, 'stare.txt'), 'x')
    const r2 = (await c.ops.handle({ op: 'view', mode: 'cube', fresh: true, box: { min: [0, 63, 0], max: [3, 65, 3], name: 'inny' } })).result
    assert(!fs.existsSync(path.join(r2.folder, 'stare.txt')) && r2.project.name === 'inny', 'stary projekt usunięty')
  })
  await T('autotest', async () => { const r = await c.selfTest(); assert(r.items.length > 5); console.log('   ' + r.summary) })
  c.stop(); store.stop(); console.log(`\n${ok} testów OK`); setTimeout(() => process.exit(), 100)
})()
