'use strict'
const fs = require('fs')
const assert = require('assert')
const tmp = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'cm-bench-'))
console.time('runner')
const { BotRunner } = require('../../runner')
console.timeEnd('runner')
console.log('RSS MiB', (process.memoryUsage().rss / 1048576).toFixed(1))
const { makeBot, Vec3 } = require('./fake')
const cfg = require('../../defaults')()
cfg.ai.bridgeDir = tmp
cfg.app.autoJoin = false
cfg.server.host = 'example.invalid'
const r = new BotRunner(() => cfg, { dataDir: tmp })
const bot = makeBot()
for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) bot.setBlock(new Vec3(x, 63, z), 'grass_block', null, true)
require('mineflayer-pathfinder').pathfinder(bot)
r.bot = bot
const before = bot.listenerCount('physicsTick')
r._onSpawn(bot)
const count = bot.listenerCount('physicsTick') - before
console.log('physicsTick listeners', count)
function measure (label, fn) {
  const start = process.cpuUsage()
  fn()
  const t = process.cpuUsage(start)
  console.log(label, (t.user + t.system) / 1000, 'ms CPU')
}
measure('1000 ticks', () => { for (let i = 0; i < 1000; i++) bot.emit('physicsTick') })
measure('3 stationary scans', () => { for (let i = 0; i < 3; i++) (r.c.scanIfNeeded || r.c.world.scanBuildings)() })
if (r.c.scanIfNeeded) {
  let calls = 0
  const scan = r.c.world.scanBuildings
  r.c.world.scanBuildings = () => calls++
  r.c.scanIfNeeded()
  assert.equal(calls, 0)
  bot.setBlock(new Vec3(1, 64, 1), 'stone')
  r.c.scanIfNeeded()
  assert.equal(calls, 1)
  bot.entity.position.x += 17
  r.c.scanIfNeeded()
  assert.equal(calls, 2)
  bot.entity.position.x -= 17
  r.c.world.scanBuildings = scan
  bot.setBlock(new Vec3(1, 64, 1), 'air')
}
// 3.4: szybkie sprawdzanie bloków dla trasy (szablony stanów) = dokładnie to samo, co biblioteka (bez drzwi i krzaków,
// które move.js celowo traktuje po swojemu); liczba istot na polu też ta sama
{
  const { Movements } = require('mineflayer-pathfinder')
  const put = (x, n, p) => bot.setBlock(new Vec3(x, 64, -5), n, p, true)
  put(-3, 'water'); put(-4, 'lava'); put(-5, 'ladder', { facing: 'north', waterlogged: false }); put(-6, 'oak_fence'); put(-7, 'white_carpet')
  put(-8, 'sand'); put(-9, 'oak_slab', { type: 'bottom', waterlogged: false }); put(-10, 'oak_stairs', { facing: 'east', half: 'bottom', shape: 'straight', waterlogged: false })
  put(-11, 'short_grass'); put(-12, 'cactus', { age: 0 }); put(-13, 'oak_fence_gate', { facing: 'north', in_wall: false, open: false, powered: false })
  bot.entities[90] = { id: 90, name: 'zombie', width: 0.6, height: 1.95, position: new Vec3(-4.3, 64, -4.7) }
  const KEYS = ['name', 'stateId', 'climbable', 'safe', 'physical', 'replaceable', 'liquid', 'canFall', 'height', 'boundingBox']
  let n = 0
  const m = r.c.move.moves.safe
  m.updateCollisionIndex()
  for (let x = -16; x <= 4; x++) for (let z = -8; z <= 2; z++) for (let y = 62; y <= 66; y++) {
    const p = new Vec3(x, y, z); const a = m.getBlock(p, 0, 0, 0); const b = Movements.prototype.getBlock.call(m, p, 0, 0, 0)
    for (const k of KEYS) assert.strictEqual(a[k], b[k], `${k} w ${p} (${b.name})`)
    assert(a.position.equals(p))
    assert.strictEqual(m.getNumEntitiesAt(p, 0, 0, 0), Movements.prototype.getNumEntitiesAt.call(m, p, 0, 0, 0), 'istoty w ' + p)
    n++
  }
  assert.deepStrictEqual(m.getBlock(new Vec3(900, 64, 900), 0, 0, 0), Movements.prototype.getBlock.call(m, new Vec3(900, 64, 900), 0, 0, 0))
  m.clearCollisionIndex(); delete bot.entities[90]
  for (let x = -13; x <= -3; x++) bot.setBlock(new Vec3(x, 64, -5), 'air', null, true)
  console.log('getBlock trasy = biblioteka:', n, 'pól')
}
const original = fs.readFileSync(r.view('top', 'bot').file)
async function run () {
  const plugin = r.c.hot.plugin('widok')
  const U = require('../lib/util')
  const sig = U.signal()
  const pending = U.wait(sig, 60000)
  sig.abort('test')
  await assert.rejects(pending, err => err.abort && err.message === 'test')
  const columnBytes = 384 * 256 * 2
  for (let x = -2; x < 2; x++) for (let z = -2; z < 2; z++) assert(r.c.world.snapshotNow(x, z))
  const used = r.c.world.cachedBytes()
  console.log('chunk cache bytes', used, 'before', columnBytes * 16)
  assert(used > 0 && used <= 16 * columnBytes / 2)
  const pos = new Vec3(4, 319, 4)
  bot.setBlock(pos, 'stone')
  assert(r.c.world.snapshotNow(0, 0))
  assert.equal(r.c.world.cachedBytes(), used + columnBytes - used / 16)
  bot.setBlock(pos, 'air')
  assert(r.c.world.snapshotNow(0, 0))
  assert.equal(r.c.world.cachedBytes(), used)
  let first
  if (plugin.preview) {
    assert.equal(count, 1)
    for (let i = 0; i < 2; i++) {
      console.time('preview')
      const data = await plugin.preview('bot')
      console.timeEnd('preview')
      assert(original.equals(data))
      if (i === 0) first = data
      else assert.strictEqual(data, first, 'statyczna mapa używa tego samego bufora PNG')
    }
  }
  bot.setBlock(new Vec3(3, 65, 3), 'oak_planks')
  const changed = await plugin.preview('bot')
  assert(!original.equals(changed))
  assert(changed.equals(fs.readFileSync(r.view('top', 'bot').file)))
  await new Promise(resolve => setTimeout(resolve, 5100))
  const report = r.c.prof.read()
  assert(report.rows.some(row => row.name === 'Ruch' && row.calls >= 1000))
  assert(Number.isFinite(report.cpuPercent))
  r.c.stop()
  r.store.flush()
  assert(fs.existsSync(require('path').join(r.store.dir, 'wydajnosc.json')))
  console.log('OK: tick, skany, mapa i profil')
  assert.equal(bot.listenerCount('physicsTick'), before)
  process.exit(0)
}
run().catch(e => { console.error(e); process.exit(1) })
