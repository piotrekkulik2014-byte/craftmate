'use strict'
// 3.5 Niezawodność: dół bez sufitu (sucho i z wodą przy nogach), status bez starego kroku, naprawa znanych powodów
// rozłączenia, paczka „Zgłoś problem” bez adresu serwera i kluczy.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb35-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const bot = makeBot(); flat(bot, 24); pathfinder(bot)
bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(-20.5, 64, -20.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: {}, flags: { idleWork: false }, settings: () => ({ bot: { owner: 'Piotrek' }, lab: {} }) })
c.brain.stop()
const pick = bot.registry.itemsByName.iron_pickaxe
bot._items = [{ name: 'iron_pickaxe', count: 1, type: pick.id, slot: 36, stackSize: 1 }]
bot.equip = async () => {}
bot.dig = async (b) => { bot.setBlock(b.position, 'air') }
// chodzenie: teleport na cel (sprawdzamy decyzje, nie fizykę)
const pf0 = c.move.pf
c.move.pf = async (sig, goal) => { bot.entity.position = new Vec3(goal.x + 0.5, goal.y, goal.z + 0.5); return { ok: true } }

const pit = (x, z, water) => {
  const p = new Vec3(x, 61, z)
  for (let y = 61; y <= 63; y++) bot.setBlock(new Vec3(x, y, z), 'air')
  if (water) bot.setBlock(p, 'water')
  bot.entity.position = p.offset(0.5, 0, 0.5); bot.entity.isInWater = !!water
  return p
}
const refill = (x, z) => { for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { for (let y = 60; y <= 62; y++) bot.setBlock(new Vec3(x + dx, y, z + dz), 'stone'); bot.setBlock(new Vec3(x + dx, 63, z + dz), 'grass_block'); for (let y = 64; y <= 66; y++) bot.setBlock(new Vec3(x + dx, y, z + dz), 'air') } }

;(async () => {
  await sleep(300)
  await T('dół 3 bloki bez sufitu: rozpoznany jako pułapka; odruch po 3 s; schody aż do wyjścia', async () => {
    const p = pit(5, 5)
    try {
      const plan = c.act.enclosureExit()
      assert(plan && plan.pit && plan.stairs, JSON.stringify(plan))
      c.instinct.last = {}
      assert.notStrictEqual(c.instinct.check(null)?.kind, 'zamknięcie', 'od razu – za wcześnie (pathfinder może jeszcze wyjść)')
      c.instinct.pitT = Date.now() - 5000; c.instinct.last = {}
      const reflex = c.instinct.check(null)
      assert(reflex && reflex.kind === 'zamknięcie', 'po 3 s ma być odruch')
      const r = await reflex.run(U.signal())
      assert(r.ok, JSON.stringify(r))
      assert(!c.act.inPit(bot.entity.position), 'nadal w dole: ' + bot.entity.position)
      assert(bot.entity.position.y > p.y)
    } finally { refill(5, 5); c.instinct.last = {}; c.instinct.pitAt = null }
  })
  await T('dół z wodą przy nogach (głowa w powietrzu): też wychodzi po schodach', async () => {
    pit(-6, 6, true)
    try {
      const plan = c.act.enclosureExit()
      assert(plan && plan.pit, JSON.stringify(plan))
      const r = await c.act.escapeEnclosure(U.signal(), plan)
      assert(r.ok, JSON.stringify(r))
      assert(!c.act.inPit(bot.entity.position))
    } finally { refill(-6, 6); bot.entity.isInWater = false }
  })
  await T('dół w kopcu na powierzchni (ściany 1 blok): stopień w ścianie i zeskok na zewnątrz', async () => {
    // test na prawdziwym serwerze 26.1.2: za pierwszym stopniem było już powietrze – „brak bezpiecznego podłoża”
    const x0 = 12; const z0 = -4
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let y = 64; y <= 66; y++) bot.setBlock(new Vec3(x0 + dx, y, z0 + dz), dx || dz ? 'stone' : 'air')
    bot.entity.position = new Vec3(x0 + 0.5, 64, z0 + 0.5)
    try {
      assert(c.act.inPit(bot.entity.position), 'to jest dół')
      const r = await c.act.escapeUp(U.signal(), { pit: true })
      assert(r.ok, JSON.stringify(r))
      const at = bot.entity.position.floored()
      assert(!c.act.inPit(bot.entity.position), 'nadal w dole: ' + at)
      assert.strictEqual(at.y, 64, 'wylądował na ziemi obok kopca: ' + at)
      assert(Math.abs(at.x - x0) === 2 || Math.abs(at.z - z0) === 2, 'na zewnątrz: ' + at)
    } finally { for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let y = 64; y <= 66; y++) bot.setBlock(new Vec3(x0 + dx, y, z0 + dz), 'air'); bot.entity.position = new Vec3(0.5, 64, 0.5) }
  })
  await T('dołek na 1 blok i korytarz to nie pułapka', async () => {
    bot.setBlock(new Vec3(8, 63, -8), 'air'); bot.entity.position = new Vec3(8.5, 63, -8.5)
    try { assert(!c.act.inPit(bot.entity.position), 'dołek 1') } finally { refill(8, -8) }
    for (let x = 0; x <= 4; x++) for (let y = 61; y <= 63; y++) bot.setBlock(new Vec3(x, y, -12), 'air')
    bot.entity.position = new Vec3(2.5, 61, -11.5)
    try { assert(!c.act.inPit(bot.entity.position), 'korytarz') } finally { refill(1, -12); refill(4, -12) }
    bot.entity.position = new Vec3(0.5, 64, 0.5)
  })
  await T('status: po końcu zadania nie ma już jego kroku; wstrzymane widać w brief', async () => {
    c.brain.step('kopię coś'); const b0 = c.brain.brief()
    assert.strictEqual(b0.step, null, 'bez zadania krok nie jest pokazywany')
    assert(Array.isArray(b0.paused))
  })
  await T('rozłączenia: znane przyczyny mają naprawę', async () => {
    const { kickRemedy, explainKick } = require('../../runner')
    assert(kickRemedy('{"translate":"multiplayer.disconnect.duplicate_login"}').stop)
    assert(kickRemedy('You are not white-listed on this server!').stop)
    assert(kickRemedy('multiplayer.disconnect.idling').antiIdle)
    assert(kickRemedy('disconnect.spam').slowChat)
    assert.strictEqual(kickRemedy('disconnect.timeout'), null)
    assert(explainKick('multiplayer.disconnect.idling'))
  })
  await T('„Zgłoś problem”: paczka z dziennikiem, zdarzeniami, stanem i zdjęciem – bez adresu serwera i kluczy', async () => {
    const R = require('../../report')
    const bd = path.join(tmp, 'zg-bot'); fs.mkdirSync(bd, { recursive: true })
    fs.writeFileSync(path.join(bd, 'bot-log.txt'), 'Łączę z moj.serwer.pl:25565 jako Claude…\nIP 83.21.4.5:25565\nklucz sk-ant-abcdefghijklmnop\n')
    fs.writeFileSync(path.join(bd, 'events.jsonl'), JSON.stringify({ type: 'chat', text: 'hej', photo: 'x'.repeat(500) }) + '\n')
    fs.mkdirSync(path.join(tmp, 'widok'), { recursive: true }); fs.writeFileSync(path.join(tmp, 'widok', 'a.png'), 'png')
    const r = R.pack({ botDirs: [{ name: 'Claude', dir: bd }], bridge: tmp, out: path.join(tmp, 'zgloszenia'), status: [{ state: 'offline', lastKick: { why: 'x' }, server: 'moj.serwer.pl' }], hosts: ['moj.serwer.pl'], version: '3.5.0' })
    const files = fs.readdirSync(r.path).sort()
    assert.deepStrictEqual(files, ['bot-log.txt', 'events.jsonl', 'stan.json', 'zdjecie.png'])
    const all = files.map(f => fs.readFileSync(path.join(r.path, f), 'utf8')).join('\n')
    assert(!/moj\.serwer\.pl|83\.21\.4\.5|sk-ant-abcdef|x{200}/.test(all), all)
    assert(/<serwer>/.test(all) && /<ip>/.test(all) && /<klucz>/.test(all))
  })
  console.log(`\n${ok} testów OK`)
  c.move.pf = pf0
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
