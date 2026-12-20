'use strict'
// Test na sucho sterownika aplikacji: po wejściu do gry składa rdzeń, myśliciela i most; status dla panelu;
// lista zadań działa też offline; pamięć osobno dla każdego serwera i świata LAN.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb10-'))
const { BotRunner, worldKey } = require('../../runner')
const { makeBot, flat, Vec3 } = require('./fake')
const { pathfinder } = require('mineflayer-pathfinder')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const cfg = require('../../defaults')()
cfg.server.host = 'mojserwer.pl'; cfg.bot.owner = 'Piotrek'; cfg.ai.bridgeDir = path.join(tmp, 'most'); cfg.app.autoJoin = false
;(async () => {
  const r = new BotRunner(() => cfg, { dataDir: tmp })
  await T('lista zadań działa, zanim bot wejdzie do gry', () => {
    const it = r.addTask('zbuduj duży dom')
    assert.strictEqual(r.status().todo[0].text, 'zbuduj duży dom'); r.removeTask(it.id)
    assert(fs.existsSync(path.join(tmp, 'swiaty', 'mojserwer.pl_25565')))
    assert(fs.existsSync(path.join(tmp, 'most', 'cb.py')), 'cb.py wgrane do mostu')
  })
  await T('pamięć osobno: serwer po adresie, LAN po nazwie świata (port LAN jest losowy)', () => {
    assert.strictEqual(worldKey({ host: 'MojSerwer.pl', port: 25565 }), 'mojserwer.pl_25565')
    assert.strictEqual(worldKey({ lan: true }, { motd: 'Piotrek - Nowy świat', port: 51234 }), 'lan_piotrek-nowy-swiat')
  })
  await T('po wejściu do gry: rdzeń v2 + myśliciel + most; panel i podgląd „co widzi AI” widzą stan', async () => {
    const bot = makeBot(); flat(bot, 10); pathfinder(bot)
    bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(3, 64, 1), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
    r.bot = bot
    r._onSpawn(bot)
    await new Promise(res => setTimeout(res, 300))
    const s = r.status()
    assert.strictEqual(s.state, 'online')
    assert(s.doing && s.owner === 'Piotrek' && s.mind.thinker === true, JSON.stringify(s).slice(0, 300))
    assert(s.plugins.includes('widok'))
    const t = r.addTask('co masz'); const run = r.runTaskNow(t.id)
    assert(run.ok && !r.status().todo.length, 'proste polecenie z listy wykonane i skreślone')
    r.view('top', 'bot')
    assert(fs.existsSync(path.join(tmp, 'most', 'widok', 'panel-top.png')), 'mapa narysowana')
    // podgląd „co widzi AI” w przeglądarce
    const bridge = require('../../bridge'); const U = require('../lib/util')
    const stop = bridge.web(r, U, { port: 38117 })
    await new Promise(res => setTimeout(res, 150))
    const st = await (await fetch('http://127.0.0.1:38117/api/stan')).json()
    assert(st.state === 'online' && st.situation && st.situation.pos && st.memory, 'stan: ' + JSON.stringify(st).slice(0, 200))
    const png = await fetch('http://127.0.0.1:38117/api/mapa?tryb=top')
    assert(png.ok && png.headers.get('content-type') === 'image/png')
    const tag = png.headers.get('etag')
    assert(tag)
    await png.arrayBuffer()
    const same = await fetch('http://127.0.0.1:38117/api/mapa?tryb=top', { headers: { 'If-None-Match': tag } })
    assert.equal(same.status, 304)
    assert.equal((await same.arrayBuffer()).byteLength, 0)
    const html = await (await fetch('http://127.0.0.1:38117/')).text()
    assert(/Co widzi AI/.test(html))
    // na żywo: rozmowa z modelem trafia na stronę
    const got = await new Promise((resolve) => {
      require('http').get('http://127.0.0.1:38117/api/na-zywo', (res) => {
        res.on('data', (d) => { if (String(d).includes('"kind":"ai"')) { res.destroy(); resolve(true) } })
        setTimeout(() => U.bus.emit('ai', { t: Date.now(), source: 'model', model: 'test', round: 1, ms: 5, system: 's', messages: [], reply: { say: 'hej' } }), 100)
        setTimeout(() => { res.destroy(); resolve(false) }, 2000)
      })
    })
    assert(got, 'zdarzenie „ai” doszło na stronę')
    stop()
    r._teardown()
  })
  await T('zasięg widzenia: 4–32 chunki albo „jak serwer”, nigdy więcej niż serwer, zmiana w locie bez ponownego łączenia', () => {
    const r2 = new BotRunner(() => cfg, { dataDir: tmp })
    const sent = []
    r2.bot = { entity: {}, settings: { viewDistance: 12 }, setSettings (o) { sent.push(o.viewDistance); Object.assign(this.settings, o) } }
    // przed wejściem (zasięg serwera nieznany): wybrany; „jak serwer” prosi o 32; zła wartość = 12
    for (const [v, want] of [[undefined, 12], [8, 8], ['6', 6], [20, 20], [0, 32], [5, 12], [64, 12]]) { cfg.server.viewDistance = v; assert.strictEqual(r2._view(), want, String(v)) }
    r2._serverView = 16 // serwer: view-distance=16
    for (const [v, want] of [[20, 16], [32, 16], [16, 16], [12, 12], [4, 4], [0, 16]]) { cfg.server.viewDistance = v; assert.strictEqual(r2._view(), want, 'serwer 16, wybrane ' + v) }
    cfg.server.viewDistance = 20
    assert.deepStrictEqual(r2.viewInfo(), { chosen: 20, server: 16, used: 16 })
    r2.applyView(); r2.applyView()
    cfg.server.viewDistance = 6; r2.applyView()
    assert.deepStrictEqual(sent, [16, 6], 'wysłane tylko przy zmianie, 20 przycięte do 16')
    r2._serverView = 10; cfg.server.viewDistance = 0; r2.applyView() // serwer zmienił zasięg, bot „jak serwer”
    assert.strictEqual(sent[sent.length - 1], 10)
    r2.bot = null; r2.applyView() // bez bota – nic się nie dzieje
    cfg.server.viewDistance = 12
    r2.dispose()
  })
  await T('3.4.0 (#29): „Zatrzymaj” przy auto-dołączaniu – bot nie wraca, dopóki właściciel nie wyjdzie albo nie kliknie „Dołącz”', async () => {
    const r2 = new BotRunner(() => cfg, { dataDir: tmp })
    let joins = 0; let online = ['Piotrek']
    r2._ping = async () => ({ online: true, players: online.slice(), count: online.length, max: 20 })
    r2._connect = function () { if (this.bot) return; joins++; this.bot = { fake: true }; this._setState('online') }
    r2._disconnect = function () { this.bot = null }
    r2.auto = true
    await r2._watch(); assert.strictEqual(joins, 1, 'właściciel jest → dołącza')
    r2.stop()
    assert.strictEqual(r2.bot, null)
    await r2._watch(); await r2._watch(); assert.strictEqual(joins, 1, 'po „Zatrzymaj” nie wraca sam')
    online = []; await r2._watch(); online = ['Piotrek']; await r2._watch()
    assert.strictEqual(joins, 2, 'właściciel wyszedł i wrócił → dołącza znowu')
    r2.stop(); r2.start(); assert.strictEqual(joins, 3, '„Dołącz” działa od razu')
    // dwa sprawdzenia naraz (wolny ping) nie łączą dwóch botów
    r2.stop(); online = []; await r2._watch(); online = ['Piotrek']
    let release; r2._ping = () => new Promise(res => { release = () => res({ online: true, players: ['Piotrek'], count: 1, max: 20 }) })
    const a = r2._watch(); const b = r2._watch(); release(); await a; await b
    assert.strictEqual(joins, 4, 'jedno połączenie')
    r2.auto = false; r2.dispose()
  })
  await T('3.4.0 (#22): Mac spał → po wybudzeniu od razu nowe połączenie i „Dlaczego: Mac spał”', async () => {
    const r3 = new BotRunner(() => cfg, { dataDir: tmp })
    const ended = []; r3.bot = { _client: { end: (why) => ended.push(why) } }
    r3.onSuspend(); r3.onResume(); assert.strictEqual(ended.length, 0, 'krótka drzemka (<15 s) – połączenie zostaje')
    r3.onSuspend(); r3._sleptAt -= 10 * 60000; r3.onResume()
    assert.deepStrictEqual(ended, ['mac spał']); assert.strictEqual(r3.reconnectDelay, 1000)
    r3.bot = null; r3.dispose()
  })
  await T('LAN: świat na tym komputerze znaleziony bez ogłoszeń (macOS blokuje sieć lokalną), zwykły serwer pominięty', async () => {
    const lan = require('../../lan')
    assert.deepStrictEqual(lan.parsePorts('p15463\ncjava\nf91\nn*:53809\nn127.0.0.1:25612\nn[::1]:53809\n'), [53809, 25612])
    assert.strictEqual(lan.motdText({ text: '', extra: [{ text: 'Piotrek' }, ' - Świat'] }), 'Piotrek - Świat')
    const mc = require('minecraft-protocol')
    const mk = (motd) => new Promise(res => { const s = mc.createServer({ 'online-mode': false, host: '127.0.0.1', port: 0, motd, version: '1.21.11' }); s.on('listening', () => res(s)) })
    const world = await mk('Piotrek - Nowy świat'); const plain = await mk('A Minecraft Server')
    try {
      const found = await lan.local(3000, [world.socketServer.address().port, plain.socketServer.address().port, 1])
      assert.deepStrictEqual(found.map(w => [w.motd, w.host, w.port]), [['Piotrek - Nowy świat', '127.0.0.1', world.socketServer.address().port]])
      assert.strictEqual(lan.pick(found, 'piotrek').port, world.socketServer.address().port)
    } finally { world.close(); plain.close() }
  })
  r.dispose()
  console.log(`\n${ok} testów OK`)
  setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
