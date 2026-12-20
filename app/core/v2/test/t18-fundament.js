'use strict'
// 3.4.1 (#57): za mało bruku na cały fundament (10 sztuk) – fundament z jednego materiału, dom gotowy (wcześniej cel skakał bruk ↔ deski).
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
bot.placeBlock = async (ref, face) => { const p = ref.position.plus(face); const h = bot.heldItem; const n = h.name; bot.setBlock(p, n === 'oak_door' ? 'oak_door' : n); h.count--; if (h.count <= 0) { bot._items = bot._items.filter(i => i !== h); bot.heldItem = null } }
const origDig = bot.dig; bot.dig = async (b) => { const n = b.name; await origDig(b); if (n === 'cobblestone') { const x = bot._items.find(i => i.name === 'cobblestone'); if (x) x.count++; else bot._items.push(it('cobblestone', 1)) } }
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
bot._items = [it('oak_log', 60), it('oak_planks', 400), it('cobblestone', 10), it('glass', 10), it('oak_door', 1), it('crafting_table', 1), it('chest', 1), it('torch', 4), it('white_bed', 1)]
setTimeout(()=>{},0)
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
  await T('#57: fundament z jednego materiału', async () => {
    const b = c.world.buildings().find(x => x.made === 'Claude'); const O = new Vec3(...b.origin); const plan = PLANS.duzy()
    const mats = new Set(plan.blocks.filter(q => q.m === 'FOUND').map(q => bot.blockAt(O.offset(...q.p)).name))
    assert.strictEqual(mats.size, 1, 'fundament: ' + [...mats])
  })
  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
