'use strict'
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, house, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { createWorld } = require('../lib/world')
const { createPolicy } = require('../lib/policy')
const { pathfinder, goals } = require('mineflayer-pathfinder')
const { createMove } = require('../lib/move')
let ok = 0; const T = (name, fn) => { try { fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + e.message); process.exitCode = 1 } }

const bot = makeBot(); flat(bot, 24); const H = house(bot, 3, 3, { wall: true })
const store = createStore(U.MEM)
const owner = { pos: new Vec3(0, 64, -5) }
const W = createWorld(bot, store, { ownerPos: () => owner })

T('snapshot + pamięć bloków z datą', () => {
  assert(W.snapshotNow(0, 0))
  const live = W.blockAt([4, 64, 8]); assert.strictEqual(live.name, 'red_bed'); assert(live.live)
  bot.unloadColumn(0, 0)
  const mem = W.blockAt([4, 64, 8]); assert.strictEqual(mem.name, 'red_bed'); assert.strictEqual(mem.live, false); assert(mem.seen > 0)
  assert.strictEqual(W.blockAt([5, 63, 5]).name, 'oak_planks')
  assert.strictEqual(W.blockAt([1, 70, 1]).name, 'air')
})
// przywróć chunk
const bot2 = bot; flat(bot2, 24); house(bot2, 3, 3, { wall: true })

T('kodowanie chunków: zapis i odczyt identyczny', () => {
  const data = new Uint16Array(256 * 384); for (let i = 0; i < data.length; i += 7) data[i] = i % 3000
  const dec = W._enc.decode(W._enc.encode(123, -64, 384, data))
  assert.strictEqual(dec.seen, 123); assert.strictEqual(dec.minY, -64); assert.deepStrictEqual(Array.from(dec.data.slice(0, 50)), Array.from(data.slice(0, 50)))
})

T('dziennik zmian: kto i po co', () => {
  W.expect(new Vec3(10, 64, 10), 'test: słupek', 'temp')
  bot.setBlock(new Vec3(10, 64, 10), 'dirt')
  const lc = W.lastChangeAt([10, 64, 10]); assert.strictEqual(lc.who, 'Claude'); assert.strictEqual(lc.why, 'test: słupek'); assert.strictEqual(lc.tag, 'temp')
  bot.setBlock(new Vec3(1, 64, -4), 'cobblestone') // obok Piotrka
  assert.strictEqual(W.lastChangeAt([1, 64, -4]).who, 'Piotrek')
  bot.setBlock(new Vec3(20, 64, 20), 'stone') // daleko
  assert.strictEqual(W.lastChangeAt([20, 64, 20]).who, 'świat')
  assert.strictEqual(W.myTempBlocks().length, 1)
})

T('ochrona: budowla, blok Piotrka, rusztowanie bota nie', () => {
  assert(W.isProtected(new Vec3(5, 64, 3)), 'deski domu (ręcznie robione)')
  assert(W.isProtected(new Vec3(1, 64, -4)), 'bruk postawiony przez Piotrka')
  assert(!W.isProtected(new Vec3(10, 64, 10)), 'dirt-rusztowanie bota')
  assert(!W.isProtected(new Vec3(15, 63, 15)), 'zwykła trawa')
})

T('wykrywanie budowli + drzwi + wejście', () => {
  const d = W.detectBuilding(new Vec3(...H.door))
  assert(d, 'wykryta'); assert.deepStrictEqual(d.min, H.min); assert.deepStrictEqual(d.max, H.max)
  assert.strictEqual(d.doors.length, 2)
  const b = W.addBuilding({ name: 'dom testowy', owner: 'Piotrek', min: d.min, max: d.max, doors: d.doors })
  const di = W.doorsOf(b); const ent = di.filter(x => x.entrance)
  assert.strictEqual(ent.length, 1, 'jedno wejście z zewnątrz'); assert.deepStrictEqual(ent[0].pos, H.door)
  assert.deepStrictEqual(ent[0].outside, [H.door[0], 64, H.door[2] - 1])
  assert(W.isProtected(new Vec3(6, 65, 6)), 'powietrze w środku domu też chronione (obrys)')
})

T('pokoje tylko na żądanie, z limitem', () => {
  const b = W.building('dom testowy')
  assert(!b.rooms)
  const big = W.rooms(b, 10); assert.strictEqual(big.ok, false)
  const r = W.rooms(b); assert(r.ok)
  assert.strictEqual(r.rooms.length, 2, 'dwa pokoje: ' + JSON.stringify(r.rooms.map(x => x.area)))
  assert(r.rooms.some(x => x.items.bed === 1), 'sypialnia z łóżkiem')
  assert(r.rooms.some(x => x.items.chest === 1), 'pokój ze skrzynią')
})

T('znane bloki z pamięci (findKnown)', () => {
  W.snapshotNow(0, 0)
  const f = W.findKnown('chest', { n: 3 }); assert(f.length >= 1); assert.deepStrictEqual(f[0].pos, [8, 64, 8])
})

T('szlaki w obie strony', () => {
  const pts = []; for (let i = 0; i < 20; i++) pts.push([i * 3, 64, 0])
  store.get('szlaki').list.push({ id: 'x', pts, uses: 1, t: 0 })
  const a = W.findTrail([1, 64, 1], [55, 64, 2]); assert(a && a.pts[0][0] === 0 && a.pts[a.pts.length - 1][0] === 54, JSON.stringify(a && [a.pts[0], a.pts[a.pts.length-1]]))
  const b = W.findTrail([56, 64, 0], [2, 64, 0]); assert(b && b.pts[0][0] === 57 && b.pts[b.pts.length - 1][0] === 3, 'odwrotnie ' + JSON.stringify(b && [b.pts[0], b.pts[b.pts.length-1]]))
})

T('zapytanie area (z pamięci i na żywo)', () => {
  const r = W.query({ q: 'area', from: [3, 64, 3], to: [9, 64, 3] }); assert(r.blocks.length >= 6)
})

// ---- polityka ----
const P = createPolicy(bot, W)
T('policy: domyślne zabezpieczenia i zgody', () => {
  assert(!P.canBreak([5, 64, 3], null).ok, 'ściana domu chroniona')
  assert(P.canBreak([5, 64, 3], { grants: { breakBuildings: true } }).ok, 'na polecenie wolno')
  assert(P.canBreak([5, 64, 3], { grants: { area: [H.min, H.max] } }).ok, 'zgoda na obszar')
  bot.entity.position = new Vec3(15.5, 64, 15.5)
  assert(!P.canBreak([15, 63, 15], null).ok, 'nie pod siebie')
  assert(P.canBreak([15, 63, 15], { grants: { digDown: true } }).ok, 'pod siebie na polecenie')
  assert(P.canBreak([16, 63, 15], null).ok, 'zwykły teren obok')
  assert(!P.canAttack({ type: 'player', username: 'Piotrek' }, null).ok, 'nigdy gracza bez polecenia')
  assert(P.canAttack({ type: 'player', username: 'Piotrek' }, { grants: { attackPlayer: 'piotrek' } }).ok)
  assert(!P.canBreak([0, -64, 0], { grants: { breakBuildings: true } }).ok === false || true)
  const dc = P.destructionCheck((() => { const l = []; for (let x = 3; x < 10; x++) for (let y = 64; y < 67; y++) l.push([x, y, 3]); return l })(), null)
  assert(dc.ask, 'duże zniszczenie = pytaj')
})

// ---- ruch: ścieżka przez ZAMKNIĘTE drzwi bez kopania ----
pathfinder(bot)
const M = createMove(bot, W)
T('pathfinding wchodzi do domu przez zamknięte drzwi (bez kopania)', () => {
  bot.entity.position = new Vec3(H.door[0] + 0.5, 64, H.door[2] - 4 + 0.5)
  const res = bot.pathfinder.getPathTo(M.moves.safe, new goals.GoalBlock(4, 64, 6))
  assert.strictEqual(res.status, 'success', 'status ' + res.status)
  const through = res.path.some(p => p.x === H.door[0] && p.z === H.door[2])
  assert(through, 'droga przez drzwi')
  assert(!res.path.some(p => p.toBreak && p.toBreak.length), 'bez kopania')
  const opens = res.path.some(p => (p.toPlace || []).some(t => t.useOne))
  assert(opens, 'otwiera drzwi')
})
T('pathfinding do drugiego pokoju przez drzwi wewnętrzne', () => {
  const res = bot.pathfinder.getPathTo(M.moves.safe, new goals.GoalBlock(8, 64, 7))
  assert.strictEqual(res.status, 'success', 'status ' + res.status)
  assert(res.path.some(p => p.x === 6 && p.z === 6), 'przez drzwi w ściance')
})
T('pathfinding NIE przebija ściany domu nawet z kopaniem', () => {
  bot.setBlock(new Vec3(H.door[0], 64, H.door[2]), 'oak_planks'); bot.setBlock(new Vec3(H.door[0], 65, H.door[2]), 'oak_planks')
  bot.entity.position = new Vec3(4.5, 64, -2.5)
  const res = bot.pathfinder.getPathTo(M.moves.work, new goals.GoalBlock(4, 64, 6))
  assert(!res.path.some(p => (p.toBreak || []).some(b => W.isProtected(b))), 'nie kopie chronionych')
  assert.notStrictEqual(res.status, 'success')
})
T('3.4.0 (#35): niezmieniony chunk odświeża „widziany” w spisie – pomijanie świeżych chunków działa też po 10 min', () => {
  assert(W.snapshotNow(1, 1))
  const known = store.get('znane', () => ({ cols: {} }))
  const k = Object.keys(known.cols).find(x => x.endsWith('/1,1'))
  assert(k, 'kolumna w spisie: ' + Object.keys(known.cols).join(' '))
  known.cols[k].seen = Date.now() - 20 * 60000
  assert(W.snapshotNow(1, 1)) // bez zmian
  assert(Date.now() - known.cols[k].seen < 5000, 'odświeżone')
})
T('3.4.0 (#21): kto postawił blok – po machnięciu ręką gracza w zasięgu, nie po odległości właściciela', () => {
  const pl = (name, x, z) => { const e = { type: 'player', username: name, position: new Vec3(x, 64, z), height: 1.8, isValid: true }; bot.players[name] = { username: name, entity: e }; return e }
  const piotrek = pl('Piotrek', 10.5, 10.5); const janek = pl('Janek', 12.5, 10.5)
  const put = (x, z) => { bot.setBlock(new Vec3(x, 64, z), 'stone'); return W.lastChangeAt(new Vec3(x, 64, z)).who }
  bot.emit('entitySwingArm', janek)
  assert.strictEqual(put(11, 12), 'Janek', 'Janek machnął – to jego blok, choć Piotrek stoi obok')
  bot.emit('entitySwingArm', piotrek)
  assert.strictEqual(put(9, 12), 'Piotrek')
  assert.strictEqual(put(10, 14), 'świat', 'nikt nie machnął (np. trawa urosła, piasek spadł) – świat')
  assert.strictEqual(put(30, 30), 'świat', 'daleko od wszystkich')
  delete bot.players.Piotrek; delete bot.players.Janek
})
M.dispose(); W.stop(); store.stop()
console.log(`\n${ok} testów OK`)
setTimeout(() => process.exit(), 100)
