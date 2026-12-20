'use strict'
// 3.4.5: jedzenie z bloków (#80) i „blok zawsze łatwiejszy niż zwierzę” (#81).
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek'); U.FLAGS = Object.assign(U.FLAGS || {}, { food: true })
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb345-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
const { JOBS } = require('../lib/jobs')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const bot = makeBot(); flat(bot, 80); pathfinder(bot)
const reg = bot.registry
bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(-70.5, 64, -70.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: {}, flags: { idleWork: false }, settings: () => ({ bot: { owner: 'Piotrek' }, lab: {} }) })
c.brain.stop()
const inv = {}
const sync = () => { bot._items = Object.entries(inv).filter(([, n]) => n > 0).map(([name, count], i) => ({ name, count, type: reg.itemsByName[name].id, slot: 36 + i, stackSize: 64 })) }
const give = (n, k) => { inv[n] = (inv[n] || 0) + k; sync() }
const log = []
c.act.goNear = async (sig, p) => { log.push('idę ' + U.fmt(U.v(p))); bot.entity.position = U.v(p).offset(1.5, 0, 0.5); return { ok: true } }
c.act.goto = async (sig, a) => { log.push('idę ' + a.pos); bot.entity.position = U.v(a.pos).offset(0.5, 0, 0.5); return { ok: true } }
c.act.pickup = async () => ({ ok: true })
c.act.attack = async (sig, a) => { log.push('atak ' + a.entity); return { ok: true } }
c.act.craft = async (sig, a) => {
  log.push('craft ' + a.item)
  if (a.item === 'wheat' && inv.hay_block) { inv.hay_block--; give('wheat', 9) }
  if (a.item === 'bread' && inv.wheat >= 3) { const n = Math.floor(inv.wheat / 3); inv.wheat -= 3 * n; give('bread', n) }
  sync(); return { ok: true }
}
c.act.dig = async (sig, a) => { const p = U.v(a.pos); const b = bot.blockAt(p); log.push('kopię ' + b.name); if (b.name === 'hay_block') give('hay_block', 1); if (b.name === 'melon') give('melon_slice', 5); bot.setBlock(p, 'air'); return { ok: true } }
bot.activateBlock = async (b) => { log.push('klik ' + b.name); if (/sweet_berry_bush/.test(b.name)) give('sweet_berries', 4); if (/cave_vines/.test(b.name)) give('glow_berries', 4) }
// udawany świat szuka bloków najwyżej do 32 – tu do 128, ale tylko w pasie ±4 w pionie (płaski świat, szybko)
const fb0 = bot.findBlocks
bot.findBlocks = (o) => {
  if ((o.maxDistance || 16) <= 32) return fb0(o)
  const c = (o.point || bot.entity.position).floored(); const r = Math.min(o.maxDistance, 128); const out = []
  const match = typeof o.matching === 'function' ? o.matching : Array.isArray(o.matching) ? (b) => o.matching.includes(b.type) : (b) => b.type === o.matching
  for (let x = -r; x <= r; x++) for (let y = -4; y <= 4; y++) for (let z = -r; z <= r; z++) {
    if (x * x + z * z > r * r) continue
    const b = bot.blockAt(c.offset(x, y, z)); if (b && b.type !== 0 && match(b) && (typeof o.useExtraInfo !== 'function' || o.useExtraInfo(b))) out.push(b.position)
  }
  out.sort((a, b) => a.distanceTo(c) - b.distanceTo(c)); return out.slice(0, o.count || 1)
}
const cow = (id, x, z) => { bot.entities[id] = { id, name: 'cow', type: 'animal', position: new Vec3(x, 64, z), isValid: true, height: 1.4 } }
const job = () => ({ id: 1, kind: 'eat', args: {}, cp: {}, grants: {}, by: 'bot', for: 'ja', label: 'zdobywam jedzenie (głód)' })
const reset = () => { for (const k of Object.keys(inv)) delete inv[k]; sync(); log.length = 0; for (const id of [501, 502, 503]) delete bot.entities[id]; bot.entity.position = new Vec3(0.5, 64, 0.5) }

;(async () => {
  await sleep(300)
  await T('#80: snopek siana w plecaku = jedzenie – głodny bot je, zamiast iść polować', async () => {
    reset(); give('hay_block', 1); bot.food = 8
    const need = c.needs ? c.needs() : null
    assert(c.act.foodSoon(), 'siano nie liczy się jako jedzenie')
    const r = await c.act.prepareFood(U.signal())
    assert(r && inv.bread === 3, 'chleb: ' + JSON.stringify(inv) + ' ' + log.join(' | '))
    bot.food = 20
  })
  await T('#81: krowa 6 bloków, dojrzały krzak jagód 30 bloków → jagody, bez polowania', async () => {
    reset(); bot.setBlock(new Vec3(30, 64, 0), 'sweet_berry_bush', { age: 3 }); cow(501, 6, 2); cow(502, 7, 3); cow(503, 8, 1)
    try {
      await JOBS.eat.run(c, job(), U.signal()).catch(() => {})
      assert(log.includes('klik sweet_berry_bush'), log.join(' | '))
      assert(!log.some(l => /^atak/.test(l)), 'polował: ' + log.join(' | '))
    } finally { bot.setBlock(new Vec3(30, 64, 0), 'air') }
  })
  await T('#81: krowy 6 bloków, krzak jagód 50 bloków (dalej niż szukał wcześniej) → jagody, bez polowania', async () => {
    reset(); bot.setBlock(new Vec3(50, 64, 0), 'sweet_berry_bush', { age: 3 }); cow(501, 6, 2); cow(502, 7, 3); cow(503, 8, 1)
    try {
      await JOBS.eat.run(c, job(), U.signal()).catch(() => {})
      const iB = log.indexOf('klik sweet_berry_bush'); const iA = log.findIndex(l => /^atak/.test(l))
      assert(iB >= 0 && (iA < 0 || iA > iB), log.join(' | '))
    } finally { bot.setBlock(new Vec3(50, 64, 0), 'air') }
  })
  await T('#80 #81: snopek siana 20 bloków dalej, krowy obok → siano i chleb, bez polowania', async () => {
    reset(); bot.setBlock(new Vec3(20, 64, 5), 'hay_block'); cow(501, 4, 2); cow(502, 5, 3); cow(503, 3, 1)
    await JOBS.eat.run(c, job(), U.signal()).catch(() => {})
    assert(log.includes('kopię hay_block') && log.includes('craft bread'), log.join(' | '))
    assert(!log.some(l => /^atak/.test(l)), 'polował: ' + log.join(' | '))
  })
  await T('#80: arbuz i świecące jagody to jedzenie', async () => {
    reset(); bot.setBlock(new Vec3(10, 64, 0), 'melon'); bot.setBlock(new Vec3(-10, 66, 0), 'cave_vines', { berries: true, age: 0 })
    try {
      await JOBS.eat.run(c, job(), U.signal()).catch(() => {})
      assert(log.includes('kopię melon') || log.includes('klik cave_vines'), log.join(' | '))
      assert((inv.melon_slice || 0) + (inv.glow_berries || 0) >= 4, JSON.stringify(inv))
    } finally { bot.setBlock(new Vec3(10, 64, 0), 'air'); bot.setBlock(new Vec3(-10, 66, 0), 'air') }
  })
  await T('#80: snopek postawiony przez gracza albo w budowli – nie bierze (to nie jedzenie, to czyjaś rzecz)', async () => {
    reset(); const p = new Vec3(12, 64, 0); bot.setBlock(p, 'hay_block')
    const lc0 = c.world.lastChangeAt; c.world.lastChangeAt = (q) => U.v(q).equals(p) ? { who: 'Piotrek', to: 'hay_block' } : lc0(q)
    try {
      await JOBS.eat.run(c, job(), U.signal()).catch(() => {})
      assert(!log.includes('kopię hay_block'), log.join(' | '))
    } finally { c.world.lastChangeAt = lc0; bot.setBlock(p, 'air') }
  })
  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
