'use strict'
// 3.6.3 RÓJ: limit botów zależny od pamięci, wspólne „zajęte drzewa” między wątkami (K.link/K.apply)
// i prawdziwy wątek bota (team-worker.js) – czy wstaje, odpowiada i daje się zamknąć.
const assert = require('assert')
const os = require('os')
const path = require('path')
const fs = require('fs')
const { maxExtra } = require('../../team')
const K = require('../lib/kumple')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { process.exitCode = 1; console.log('✗ ' + name + ': ' + e.message) } }
const GB = 1073741824

;(async () => {
  await T('limit: drużyna 5 botów, rój do 20 zależnie od pamięci', () => {
    assert.strictEqual(maxExtra({}, 64 * GB), 4)
    assert.strictEqual(maxExtra({ swarm: true }, 16 * GB), 19)
    assert.strictEqual(maxExtra({ swarm: true }, 4 * GB), 4 + 4) // (4096 − 2048) / 250 = 8
    assert.strictEqual(maxExtra({ swarm: true }, 2 * GB), 4) // mały Mac: nie mniej niż zwykła drużyna
  })

  await T('kumple: zajęcia płyną do innego wątku i wracają zwolnione', () => {
    K.reset(); const out = []
    K.link((m) => out.push(m))
    K.claim('10,64,10', 'Bot_1')
    assert.strictEqual(out[0].op, 'claim')
    const other = { claims: new Map() } // drugi wątek: K.apply na świeżej kopii
    K.claims.clear(); K.apply(out[0])
    assert(K.claimedByOther('10,64,10', 'Bot_2'), 'drzewo zajęte przez Bot_1 widzi też Bot_2')
    assert(!K.claimedByOther('10,64,10', 'Bot_1'))
    K.release('10,64,10', 'Bot_1'); assert.strictEqual(out[1].op, 'release')
    K.apply(out[0]); K.apply(out[1]); assert(!K.claimedByOther('10,64,10', 'Bot_2'))
    K.setLocal([{ nick: 'Claude', leader: true }, { nick: 'Bot_1' }])
    const snap = K.snapshot(); K.setLocal([]); K.apply(snap); assert(K.isLocal('bot_1') && K.isLocal('Claude'))
    K.link(null); assert.strictEqual(other.claims.size, 0)
  })

  await T('wątek bota wstaje, odpowiada na pytanie i się zamyka', async () => {
    const { Worker } = require('worker_threads')
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'roj-'))
    const cfg = Object.assign(require('../../defaults')(), { bot: { username: 'Bot_1', owner: 'Piotrek', auth: 'offline' }, server: { host: '127.0.0.1', port: 1 } })
    const w = new Worker(path.join(__dirname, '..', '..', 'team-worker.js'), { workerData: { nick: 'Bot_1', cfg, dataDir, codeInfo: { version: 'test' } } })
    const got = []; w.on('message', (m) => got.push(m)); w.on('error', (e) => got.push({ t: 'error', e: e.message }))
    const until = async (f, ms = 20000) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await new Promise(r => setTimeout(r, 100)); return f() }
    assert(await until(() => got.some(m => m.t === 'ready')), 'brak „ready”: ' + JSON.stringify(got.slice(-3)))
    w.postMessage({ t: 'call', name: 'status', id: 7 })
    const res = await until(() => got.find(m => m.t === 'res' && m.id === 7), 5000)
    assert(res && res.v && res.v.state, 'status z wątku: ' + JSON.stringify(res))
    w.postMessage({ t: 'call', name: 'dispose' })
    const code = await new Promise((resolve) => { w.on('exit', resolve); setTimeout(() => { w.terminate(); resolve('timeout') }, 5000) })
    assert.notStrictEqual(code, 'timeout', 'wątek nie zamknął się sam')
    assert(!got.some(m => m.t === 'error'), JSON.stringify(got.filter(m => m.t === 'error')))
  })

  console.log(`${ok} testów OK`)
  setTimeout(() => process.exit(), 200)
})()
