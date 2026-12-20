'use strict'
// 3.4.1 (#73): świat w wersji Minecrafta, w której bot nie umie grać (np. 26.4.1, protokół 779). Wcześniej biblioteka
// rzucała „Unsupported protocol version '779'”, czekała 30 s na rozłączenie, a aplikacja łączyła w kółko.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path'); const vm = require('vm')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb19-'))
const { BotRunner, versionProblem, pingServer } = require('../../runner')
const U = require('../lib/util')
const APP = path.join(__dirname, '..', '..', '..')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const cfg = require('../../defaults')()
cfg.server.host = 'mojserwer.pl'; cfg.bot.owner = 'Piotrek'; cfg.ai.bridgeDir = path.join(tmp, 'most'); cfg.app.autoJoin = false
const logs = []; U.bus.on('log', l => logs.push(l))
;(async () => {
  await T('#73: wersja świata – za nowa, za stara, w sam raz', () => {
    assert.match(versionProblem({ protocol: 779, version: '26.4.1' }), /Minecraft 26\.4\.1, a bot umie grać najwyżej w 26\.1\.2/)
    assert.match(versionProblem({ protocol: 777, version: '26.3' }), /najwyżej w 26\.1\.2/)
    assert.match(versionProblem({ protocol: 1073742168, version: '26.4-snapshot-6' }), /najwyżej/)
    assert.match(versionProblem({ protocol: 5, version: '1.7.10' }), /od wersji/)
    assert.strictEqual(versionProblem({ protocol: 775, version: '26.1.2' }), null)
    assert.strictEqual(versionProblem({ protocol: 774, version: '1.21.11' }), null)
    assert.strictEqual(versionProblem({ version: 'Paper' }), null, 'bez numeru protokołu – łączymy jak dotąd')
  })
  await T('#73: auto-dołączanie do świata 26.4.1 – jedna jasna wiadomość, bez łączenia w kółko', async () => {
    const r = new BotRunner(() => cfg, { dataDir: tmp })
    let created = 0; r._createBot = function () { created++; this.bot = { fake: true }; this._setState('online') }
    let srv = { online: true, players: ['Piotrek'], count: 1, max: 20, version: '26.4.1', protocol: 779 }
    r._ping = async () => Object.assign({}, srv)
    r.auto = true; logs.length = 0
    await r._watch(); await new Promise(res => setTimeout(res, 20))
    assert.strictEqual(created, 0, 'nie wchodzi do świata, w którym nie umie grać')
    assert.strictEqual(r.bot, null); assert.strictEqual(r.state, 'watching')
    assert(logs.some(l => /Ten świat jest w Minecraft 26\.4\.1/.test(l)), logs.join(' / '))
    for (let i = 0; i < 3; i++) { await r._watch(); await new Promise(res => setTimeout(res, 10)) }
    assert.strictEqual(logs.filter(l => /Ten świat jest w Minecraft/.test(l)).length, 1, 'nie powtarza w kółko')
    // właściciel wyszedł i wrócił na serwer w 26.1.2 → bot wchodzi
    srv = Object.assign({}, srv, { players: [] }); await r._watch()
    srv = Object.assign({}, srv, { players: ['Piotrek'], version: '26.1.2', protocol: 775 }); await r._watch(); await new Promise(res => setTimeout(res, 20))
    assert.strictEqual(created, 1, 'wersja w porządku → wchodzi')
    r.bot = null; r.auto = false; r.dispose()
  })
  await T('#73: „Zatrzymaj” w trakcie pytania o wersję – bot nie wchodzi', async () => {
    const r = new BotRunner(() => cfg, { dataDir: tmp })
    let created = 0; r._createBot = function () { created++ }
    let release; r._ping = () => new Promise(res => { release = () => res({ online: true, players: [], protocol: 775, version: '26.1.2' }) })
    r.start(); r.start() // podwójne kliknięcie – jedno pytanie
    r.stop(); release(); await new Promise(res => setTimeout(res, 20))
    assert.strictEqual(created, 0)
    r.dispose()
  })
  await T('#73: prawdziwy serwer ogłaszający 26.4.1 – ping zwraca protokół, bot nie łączy', async () => {
    const mc = require('minecraft-protocol')
    const s = await new Promise(res => { const x = mc.createServer({ 'online-mode': false, host: '127.0.0.1', port: 0, version: '1.21.11', beforePing: (resp) => { resp.version = { name: '26.4.1', protocol: 779 }; return resp } }); x.on('listening', () => res(x)) })
    try {
      const port = s.socketServer.address().port
      const p = await pingServer('127.0.0.1', port)
      assert.strictEqual(p.protocol, 779)
      const c2 = Object.assign({}, cfg, { server: Object.assign({}, cfg.server, { host: '127.0.0.1', port }) })
      const r = new BotRunner(() => c2, { dataDir: tmp })
      let created = 0; r._createBot = function () { created++ }
      logs.length = 0; r.start()
      for (let i = 0; i < 50 && !logs.some(l => /Ten świat jest/.test(l)); i++) await new Promise(res => setTimeout(res, 50))
      assert.strictEqual(created, 0); assert(logs.some(l => /Ten świat jest w Minecraft 26\.4\.1/.test(l)), logs.join(' / '))
      assert.strictEqual(r.state, 'offline'); r.dispose()
    } finally { s.close() }
  })
  await T('#73: wiadomości o wersji przetłumaczone (EN/DE/ES)', () => {
    const box = { window: {}, document: { documentElement: {} }, NodeFilter: {} }; vm.createContext(box)
    vm.runInContext(fs.readFileSync(path.join(APP, 'ui', 'i18n.js'), 'utf8'), box)
    for (const t of [versionProblem({ protocol: 779, version: '26.4.1' }), versionProblem({ protocol: 5, version: '1.7.10' }),
      'Ten świat jest w wersji Minecrafta, w której bot nie umie grać – otwórz go w 26.1.2 i kliknij „Dołącz”.']) assert(box.window.i18n.has(t), t)
  })
  console.log(`\n${ok} testów OK`)
  setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
