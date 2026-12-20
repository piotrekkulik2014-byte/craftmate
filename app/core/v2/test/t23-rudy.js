'use strict'
// 3.4.6: kopanie rud. Z dziennika Jasia: bot wykopał 4 bloki rudy węgla z odległości, a węgiel został w dziurach
// w ścianie („podnoszenie: zostało 2 (6 nie do dojścia)”) (#83); ruda żelaza 5 bloków wyżej – „wokół celu nie ma gdzie
// stanąć” (#84).
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb346-')); U.init(tmp)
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
const job = (by, forWho) => ({ id: Math.floor(Math.random() * 1e6), kind: 'plan', args: {}, cp: {}, grants: {}, by: by || 'sonnet', for: forWho || 'Piotrek', label: 'ruda' })
const drop = (id, p) => { const e = { id, name: 'item', type: 'object', position: p, isValid: true, getDroppedItem: () => ({ name: 'coal', count: 1 }) }; bot.entities[id] = e; return e }

;(async () => {
  await sleep(300)
  await T('#83: węgiel w dziurze w ścianie – bot się do niego dokopuje i go podnosi', async () => {
    bot.entity.position = new Vec3(0.5, 64, 0.5)
    const e = drop(700, new Vec3(3.5, 64.2, 3.5))
    const pf0 = c.move.pf; const g0 = c.move.goto; const calls = []
    c.move.pf = async () => ({ ok: false, why: 'nie widzę drogi' })
    c.move.goto = async (sig, p, range, o) => { calls.push(!!(o && o.dig)); if (o && o.dig) { bot.entity.position = new Vec3(3.5, 64, 3.5); e.isValid = false; delete bot.entities[700] } return { ok: !!(o && o.dig) } }
    try {
      const r = await c.act.pickup(U.signal(), { near: [3, 64, 3], radius: 6, maxMs: 4000, dig: true })
      assert.strictEqual(r.picked, 1, JSON.stringify(r)); assert.deepStrictEqual(calls, [true])
    } finally { c.move.pf = pf0; c.move.goto = g0; delete bot.entities[700] }
  })
  await T('#83: bez zgody (dig: false) – nie kopie po przedmiot, jak dotąd', async () => {
    c.act.unreach.clear(); bot.entity.position = new Vec3(0.5, 64, 0.5)
    drop(701, new Vec3(3.5, 64.2, 3.5))
    const pf0 = c.move.pf; const g0 = c.move.goto; let dug = false
    c.move.pf = async () => ({ ok: false, why: 'nie widzę drogi' })
    c.move.goto = async (sig, p, range, o) => { if (o && o.dig) dug = true; return { ok: false } }
    try {
      const r = await c.act.pickup(U.signal(), { near: [3, 64, 3], radius: 6, maxMs: 3000 })
      assert.strictEqual(r.picked, 0); assert(!dug)
    } finally { c.move.pf = pf0; c.move.goto = g0; delete bot.entities[701] }
  })
  await T('#83: kopanie rudy przekazuje zgodę na dokopanie się do jej przedmiotu (zadanie od gracza)', async () => {
    bot.entity.position = new Vec3(0.5, 64, 0.5); bot.setBlock(new Vec3(2, 65, 1), 'coal_ore')
    const p0 = c.act.pickup; let seen = null
    c.act.pickup = async (sig, a) => { seen = a; return { ok: true } }
    try {
      const r = await c.act.dig(U.signal(), { pos: [2, 65, 1] }, job())
      assert(r.ok, JSON.stringify(r)); assert(seen && seen.dig === true, JSON.stringify(seen))
    } finally { c.act.pickup = p0; bot.setBlock(new Vec3(2, 65, 1), 'air') }
  })
  await T('#84: ruda 5 bloków nad botem, nie ma gdzie stanąć – dochodzi z kopaniem i podbudową', async () => {
    bot.entity.position = new Vec3(0.5, 64, 0.5); const ore = new Vec3(5, 69, 3); bot.setBlock(ore, 'iron_ore')
    const g0 = c.act.goNear; const calls = []
    c.act.goNear = async (sig, p, o) => { calls.push(!!(o && o.dig)); if (o && o.dig) { bot.entity.position = new Vec3(4.5, 68, 3.5); return { ok: true } } return { ok: false, why: 'nie dochodzę do 5 69 3 (nie doszedłem) — wokół celu nie ma gdzie stanąć', blocked: { kind: 'reach' } } }
    const p0 = c.act.pickup; c.act.pickup = async () => ({ ok: true })
    try {
      const r = await c.act.dig(U.signal(), { pos: U.arr(ore) }, job())
      assert(r.ok, JSON.stringify(r)); assert.deepStrictEqual(calls, [false, true]); assert(/air/.test(bot.blockAt(ore).name))
    } finally { c.act.goNear = g0; c.act.pickup = p0; bot.setBlock(ore, 'air') }
  })
  await T('#84: zadanie od obcego gracza / przy budowli – bez kopania po drodze (jak dotąd)', async () => {
    bot.entity.position = new Vec3(0.5, 64, 0.5); const ore = new Vec3(5, 69, 3); bot.setBlock(ore, 'iron_ore')
    const g0 = c.act.goNear; const calls = []
    c.act.goNear = async (sig, p, o) => { calls.push(!!(o && o.dig)); return { ok: false, why: 'nie dochodzę', blocked: { kind: 'reach' } } }
    try {
      const r = await c.act.dig(U.signal(), { pos: U.arr(ore) }, job('Kolega', 'Kolega'))
      assert(!r.ok); assert(!calls.includes(true), 'kopał dla obcego')
    } finally { c.act.goNear = g0; bot.setBlock(ore, 'air') }
  })
  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
