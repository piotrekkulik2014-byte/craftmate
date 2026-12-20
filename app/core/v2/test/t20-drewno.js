'use strict'
// 3.4.3: zbieranie drewna z najbliższego drzewa (#74) i podnoszenie kłód po przerwie (#75).
// Z dziennika Jasia: sawanna, akacje 2–3 bloki od bota, a bot „idę do lasu, który pamiętam” i „szukam drzew dalej”;
// ściął dąb, przerwał mu głód, a po jedzeniu zostawił 4 kłody na ziemi (0/8) i znowu poszedł szukać lasu.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb343-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
const { pickTree, JOBS } = require('../lib/jobs')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const bot = makeBot(); flat(bot, 40); pathfinder(bot)
bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(-30.5, 64, -30.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: { leashFar: 100, leashNear: 60 }, flags: { idleWork: false }, settings: () => ({ bot: { owner: 'Piotrek' }, lab: {} }) })
c.brain.stop()
c.move.goto = async (sig) => { U.check(sig); await sleep(5); return { ok: true } }
const job = (args, cp) => ({ id: 900 + Math.floor(Math.random() * 1e6), kind: 'collect', args: args || {}, cp: Object.assign({ bad: [] }, cp), grants: {}, by: 'bot-local', for: 'Piotrek', label: 'zbieram drewno' })
const tree = (x, z, sp) => { for (let y = 64; y <= 67; y++) bot.setBlock(new Vec3(x, y, z), sp + '_log') }
const cut = (x, z) => { for (let y = 64; y <= 67; y++) bot.setBlock(new Vec3(x, y, z), 'air') }

;(async () => {
  await sleep(300)
  bot.entity.position = new Vec3(0.5, 64, 0.5)

  await T('#74: akacja 2 bloki obok, dęby 25 bloków dalej → bot tnie akację (nie idzie do lasu)', () => {
    tree(2, 1, 'acacia'); tree(25, 3, 'oak'); tree(27, 5, 'oak'); tree(26, -2, 'oak')
    try {
      const t = pickTree(c, job())
      assert(t, 'nie widzi żadnego drzewa'); assert.strictEqual(t.species, 'acacia', 'wybrał ' + t.species + ' ' + t.base)
    } finally { cut(2, 1); cut(25, 3); cut(27, 5); cut(26, -2) }
  })
  await T('#74: sama akacja w okolicy (sawanna) – bot ją tnie', () => {
    tree(-4, 3, 'acacia'); tree(-8, -6, 'acacia')
    try { const t = pickTree(c, job()); assert(t && t.species === 'acacia' && t.base.x === -4, JSON.stringify(t && t.base)) } finally { cut(-4, 3); cut(-8, -6) }
  })
  await T('#74: brzoza 3 bloki i dąb 20 bloków – najbliższa brzoza (wcześniej +40 kary → dąb)', () => {
    tree(3, 0, 'birch'); tree(20, 0, 'oak')
    try { const t = pickTree(c, job()); assert.strictEqual(t && t.species, 'birch') } finally { cut(3, 0); cut(20, 0) }
  })
  await T('#74: dwa podobnie bliskie drzewa – akacja tylko lekko odsunięta (dąb 5, akacja 3 → dąb)', () => {
    tree(3, 0, 'acacia'); tree(5, 0, 'oak')
    try { const t = pickTree(c, job()); assert.strictEqual(t && t.species, 'oak') } finally { cut(3, 0); cut(5, 0) }
  })
  await T('#74: „zbierz dąb” – tylko dęby, akacja obok się nie liczy', () => {
    tree(2, 1, 'acacia'); tree(25, 3, 'oak')
    try { const t = pickTree(c, job({ species: 'oak' })); assert.strictEqual(t && t.species, 'oak') } finally { cut(2, 1); cut(25, 3) }
  })
  await T('#75: przerwa (głód) po ścięciu drzewa – po powrocie najpierw podnosi kłody, nie idzie szukać lasu', async () => {
    let have = 0; const calls = []
    const cnt0 = c.act.count; const pick0 = c.act.pickup; const g0 = c.move.goto
    c.act.count = (q) => (q instanceof RegExp && q.test('oak_log')) ? have : cnt0(q)
    c.act.pickup = async (sig, a) => { calls.push('pickup ' + a.near); have += 4; return { ok: true } }
    c.move.goto = async (sig, p) => { calls.push('goto ' + p); await sleep(5); return { ok: true } }
    try {
      // stan po przerwie: zadanie wznowione z punktu kontrolnego – drzewo ścięte, kłody leżą przy pniu
      const j = job({ count: 4 }, { start: 0, pickAt: [347, 88, -488] })
      const r = await JOBS.collect.run(c, j, U.signal())
      assert(r.ok, JSON.stringify(r))
      assert.deepStrictEqual(calls, ['pickup 347,88,-488'], calls.join(' | '))
      assert(!j.cp.pickAt)
    } finally { c.act.count = cnt0; c.act.pickup = pick0; c.move.goto = g0 }
  })
  await T('#75: ścinanie zapisuje miejsce kłód, zanim zacznie (żeby przerwa ich nie zgubiła)', async () => {
    tree(2, 2, 'oak')
    const seen = []; const jobs = require('../lib/jobs')
    const chop0 = c.act.dig
    let j
    c.act.dig = async (sig, a) => { seen.push(j.cp.pickAt && String(j.cp.pickAt)); throw Object.assign(new Error('przerwane: jem'), { abort: true }) }
    try {
      j = job({ count: 4 }, { start: 0 })
      const sig = U.signal(); setTimeout(() => sig.abort('jem'), 50)
      await JOBS.collect.run(c, j, sig).catch(() => {})
      assert.strictEqual(seen[0], '2,64,2', 'brak punktu kontrolnego z miejscem kłód')
      assert.deepStrictEqual(j.cp.pickAt, [2, 64, 2], 'punkt kontrolny zniknął przy przerwaniu')
    } finally { c.act.dig = chop0; cut(2, 2) }
  })
  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
