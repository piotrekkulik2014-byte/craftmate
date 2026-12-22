'use strict'
// 3.6.14: Instinct++ – nauczony instynkt. Znana prośba, która dwa razy się udała, idzie od razu, bez modelu;
// liczby z nowej prośby są podmieniane; bez pozycji i bez zgód; porażki obniżają wynik.
const assert = require('assert')
const { Instinct } = require('../../thinker')
let ok = 0
const T = (name, fn) => { try { fn(); ok++; console.log('✓ ' + name) } catch (e) { process.exitCode = 1; console.log('✗ ' + name + ': ' + e.message) } }

const fake = () => {
  const mem = {}
  return { bot: { username: 'Craftmate' }, store: { get: (n, d) => mem[n] || (mem[n] = d()), mark: () => {} } }
}
const chat = (text) => ({ kind: 'chat', ev: { text, player: 'Piotrek' } })
const collect = (n) => [{ op: 'job', kind: 'collect', args: { count: n } }]

T('kształt prośby: bez imienia bota, liczby jako #', () => {
  const I = new Instinct(fake())
  const a = I.shape(chat('Craftmate, zbierz 32 drewna!')); const b = I.shape(chat('zbierz 8 drewna'))
  assert.strictEqual(a.key, b.key); assert.deepStrictEqual(a.nums, [32]); assert.deepStrictEqual(b.nums, [8])
})

T('po dwóch sukcesach robi to sam i podmienia liczby', () => {
  const I = new Instinct(fake())
  const sh = I.shape(chat('zbierz 32 drewna'))
  assert.strictEqual(I.recall(chat('zbierz 32 drewna')), null, 'nic nie umie na start')
  I.learn({ ...sh, ops: collect(32) }, true)
  assert.strictEqual(I.recall(chat('zbierz 32 drewna')), null, 'jeden sukces to za mało')
  I.learn({ ...sh, ops: collect(32) }, true)
  const hit = I.recall(chat('zbierz 8 drewna'))
  assert(hit, 'po dwóch sukcesach pamięta'); assert.strictEqual(hit.ops[0].args.count, 8)
  assert.deepStrictEqual(I.stats(), { known: 1, ready: 1 })
})

T('porażki wyłączają wzór (poniżej 75% udanych)', () => {
  const I = new Instinct(fake()); const sh = I.shape(chat('zrób stół'))
  I.learn({ ...sh, ops: [{ op: 'do', do: 'craft', item: 'crafting_table', count: 1 }] }, true)
  I.learn({ ...sh, ops: [{ op: 'do', do: 'craft', item: 'crafting_table', count: 1 }] }, true)
  I.learn(sh, false)
  assert.strictEqual(I.recall(chat('zrób stół')), null)
})

T('nie uczy się operacji z pozycjami, zgodami ani samych pytań', () => {
  const I = new Instinct(fake())
  assert.strictEqual(I.usable([{ op: 'do', do: 'dig', pos: [1, 2, 3] }]), null, 'pozycja zależy od miejsca')
  assert.strictEqual(I.usable([{ op: 'job', kind: 'demolish', args: {}, grants: { breakBuildings: true } }]), null, 'zgoda nie jest powtarzana')
  assert.strictEqual(I.usable([{ op: 'query', q: 'places' }]), null, 'pytanie o świat to nie działanie')
  assert(I.usable(collect(16)))
})

T('pętla (looping) i puste prośby nie korzystają z instynktu', () => {
  const I = new Instinct(fake())
  assert.strictEqual(I.shape({ kind: 'think', ev: { problem: 'nie mam drewna', looping: true } }), null)
  assert.strictEqual(I.shape(chat('!!!')), null)
})

T('3.6.14: dodatkowe boty widzą mniej chunków (drużyna 8, rój 6), główny bez zmian', () => {
  const { cfgFor } = require('../../team')
  const base = { bot: { username: 'Craftmate' }, app: {}, server: { viewDistance: 12 }, team: {} }
  assert.strictEqual(cfgFor(base, { username: 'A' }).server.viewDistance, 8)
  assert.strictEqual(cfgFor({ ...base, team: { swarm: true } }, { username: 'A' }).server.viewDistance, 6)
  assert.strictEqual(cfgFor({ ...base, server: { viewDistance: 4 } }, { username: 'A' }).server.viewDistance, 4, 'mniej niż limit zostaje')
  assert.strictEqual(cfgFor({ ...base, team: { swarm: true } }, { username: 'A' }).app.extraBot, 'swarm')
  assert.strictEqual(base.server.viewDistance, 12, 'ustawienia głównego bota nietknięte')
})

console.log(`t29-instinct: ${ok} OK`)
