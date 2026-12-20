'use strict'
// 3.4.4: kopanie przez ziemię. Z dziennika Jasia: „kamień” – kamień 2 bloki pod trawą, a bot „nie dochodzę –
// wokół celu nie ma gdzie stanąć” (#77); „przekop się przez ziemię” – „wykopałem 6, nie wyszło 9”, bo bloków pod
// własnymi stopami nie kopał („nie kopię się pod siebie”) (#78).
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb344-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const bot = makeBot(); flat(bot, 24); pathfinder(bot)
const ground = () => { for (let x = -24; x <= 24; x++) for (let z = -24; z <= 24; z++) { bot.setBlock(new Vec3(x, 63, z), 'grass_block', null, true); for (const y of [61, 62]) bot.setBlock(new Vec3(x, y, z), 'dirt', null, true); for (const y of [57, 58, 59, 60]) bot.setBlock(new Vec3(x, y, z), 'stone', null, true) } }
bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(-20.5, 64, -20.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: {}, flags: { idleWork: false }, settings: () => ({ bot: { owner: 'Piotrek' }, lab: {} }) })
c.brain.stop()
// ruch: udawany – bot staje tam, dokąd prowadzi cel (schody), a jak nie da się podejść – nie podchodzi
c.move.pf = async (sig, goal) => { U.check(sig); if (goal && goal.x != null && goal.y != null) bot.entity.position = new Vec3(goal.x + 0.5, goal.y, goal.z + 0.5); return { ok: true } }
c.act.goNear = async (sig, p) => c.act.reachOk(U.v(p)) ? { ok: true } : { ok: false, why: 'nie dochodzę do ' + U.fmt(U.v(p)) + ' (nie doszedłem) — wokół celu nie ma gdzie stanąć', blocked: { kind: 'reach' } }
const job = (by) => ({ id: Math.floor(Math.random() * 1e6), kind: 'plan', args: {}, cp: {}, grants: {}, by: by || 'sonnet', for: 'Piotrek', label: 'kamień' })
const sayLog = []; U.bus.on('log', l => sayLog.push(l))
const pick = bot.registry.itemsByName.iron_pickaxe
bot._items = [{ name: 'iron_pickaxe', count: 1, type: pick.id, slot: 36, stackSize: 1 }]
bot.equip = async () => {}

;(async () => {
  await sleep(300)
  await T('#77: kamień 3 bloki pod trawą – bot przekopuje się schodami i go wykopuje', async () => {
    ground(); bot.entity.position = new Vec3(0.5, 64, 0.5)
    const target = new Vec3(4, 60, 0)
    const r = await c.act.dig(U.signal(), { pos: U.arr(target) }, job())
    assert(r.ok, JSON.stringify(r))
    assert(/air/.test(bot.blockAt(target).name), 'kamień dalej stoi')
    assert(bot.entity.position.y <= 61.01, 'bot nie zszedł: ' + bot.entity.position)
  })
  await T('#77: „zdobądź kamień” (obtain) – kamień tylko pod ziemią, bot go wykopuje', async () => {
    ground(); bot.entity.position = new Vec3(0.5, 64, 0.5)
    const inv0 = c.act.count; let got = 0
    c.act.count = (q) => q === 'cobblestone' ? got : inv0(q)
    const dig0 = bot.dig; bot.dig = async (b) => { const n = b.name; await dig0(b); if (n === 'stone') got++ }
    try {
      const r = await c.act.obtain(U.signal(), { item: 'cobblestone', count: 2 }, job())
      assert(r.ok, JSON.stringify(r))
    } finally { c.act.count = inv0; bot.dig = dig0 }
  })
  await T('#77: bez polecenia gracza (sam z siebie) – nie kopie schodów w dół', async () => {
    ground(); bot.entity.position = new Vec3(0.5, 64, 0.5)
    const r = await c.act.dig(U.signal(), { pos: [4, 60, 0] }, job('bot'))
    assert(!r.ok); assert.strictEqual(bot.entity.position.y, 64)
  })
  await T('#77: lawa przy schodach – przerywa, nie kopie dalej', async () => {
    ground(); bot.entity.position = new Vec3(0.5, 64, 0.5)
    bot.setBlock(new Vec3(2, 61, 1), 'lava')
    const r = await c.act.dig(U.signal(), { pos: [4, 60, 0] }, job())
    assert(!r.ok && /lawa/.test(r.why), JSON.stringify(r))
    bot.setBlock(new Vec3(2, 61, 1), 'dirt')
  })
  await T('#78: „przekop się” (digArea) – także blok pod stopami, gdy pod nim jest twardy grunt', async () => {
    ground(); bot.entity.position = new Vec3(0.5, 64, 0.5)
    const r = await c.act.digArea(U.signal(), { from: [0, 63, -1], to: [1, 63, 1], collect: true }, job())
    assert(r.ok, JSON.stringify(r))
    assert(/air/.test(bot.blockAt(new Vec3(0, 63, 0)).name), 'blok pod stopami został')
  })
  await T('#78: pod blokiem pod stopami pustka albo obok lawa – nie kopie (bezpieczeństwo zostaje)', async () => {
    ground(); bot.entity.position = new Vec3(0.5, 64, 0.5)
    bot.setBlock(new Vec3(0, 62, 0), 'air')
    let r = await c.act.digArea(U.signal(), { from: [0, 63, 0], to: [0, 63, 0] }, job())
    assert(!r.ok && /pod siebie/.test(JSON.stringify(r)), JSON.stringify(r))
    ground(); bot.setBlock(new Vec3(1, 63, 0), 'lava')
    r = await c.act.digArea(U.signal(), { from: [0, 63, 0], to: [0, 63, 0] }, job())
    assert(!r.ok, JSON.stringify(r))
    ground()
  })
  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
