'use strict'
// 3.4.1: poprawki zgłoszeń #41–#54 (pytania, makra, zwrot rzeczy, Claude API, logowanie Microsoft, pamięć świata,
// odruch walki, wymiary, creaking, polecenia, tłumaczenia dziennika, stan przy zapisie ustawień, zapis ustawień).
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, house, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb341-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const APP = path.join(__dirname, '..', '..', '..')

const bot = makeBot(); flat(bot, 50); house(bot, 3, 3, { wall: true }); pathfinder(bot)
const pl = (n, x) => { bot.players[n] = { username: n, entity: { position: new Vec3(x, 64, 1.5), height: 1.8, type: 'player', username: n, isValid: true } } }
pl('Piotrek', 6.5); pl('Obcy', 8.5)
const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: { leashFar: 100, leashNear: 60 }, flags: { idleWork: false } })
c.chat.gap = 5
c.move.pf = async (sig) => { U.check(sig); await sleep(20); return { ok: true } }
c.move.goto = async (sig) => { U.check(sig); await sleep(20); return { ok: true } }
const said = () => (bot._said || []).join(' | ')

;(async () => {
  await sleep(300)

  await T('#41: „tak” od obcego nie potwierdza rozbiórki zleconej przez właściciela', async () => {
    const j = c.brain.add('demolish', { id: 'x', name: 'dom' }, { by: 'bot-local', for: 'Piotrek', grants: { breakBuildings: true } })
    j.status = 'pyta'; j.question = 'Na pewno?'; j.askT = Date.now()
    bot.emit('chat', 'Obcy', 'tak'); await sleep(50)
    assert.strictEqual(j.confirmed, undefined, 'obcy potwierdził')
    bot.emit('chat', 'Obcy', 'nie'); await sleep(50)
    assert(c.brain.jobs().includes(j), 'obcy anulował')
    bot.emit('chat', 'Piotrek', 'nie'); await sleep(50)
    assert(!c.brain.jobs().includes(j), 'właściciel nie mógł anulować')
  })

  await T('#42: obcy nie uczy makr i nie zapomina; makro nie zasłania „stop”', async () => {
    bot.emit('chat', 'Obcy', 'Claude naucz się stop: chodź'); await sleep(50)
    assert(!c.teach.data().macros.stop, 'obcy nauczył makra')
    bot.emit('chat', 'Piotrek', 'naucz się stop: chodź'); await sleep(50)
    assert(!c.teach.data().macros.stop, '„stop” zasłonięte makrem'); assert(/już moje polecenie/.test(said()))
    c.world.setPlace('kuźnia', new Vec3(5, 64, 5))
    bot.emit('chat', 'Obcy', 'Claude zapomnij kuźnia'); await sleep(50)
    assert(c.world.place('kuźnia'), 'obcy skasował miejsce właściciela')
    // makro właściciela wywołane przez obcego: krok tylko dla właściciela („tu jest baza”) nie przechodzi
    // makro właściciela wywołane przez obcego: krok tylko dla właściciela (strefa miasta) nie przechodzi
    bot.emit('chat', 'Piotrek', 'naucz się x: róg a miasta Testowo'); await sleep(50)
    assert.deepStrictEqual(c.teach.data().macros.x, ['róg a miasta Testowo'])
    bot.emit('chat', 'Obcy', 'Claude x'); await sleep(400)
    assert(/Strefy wyznacza tylko/.test(said()), 'obcy wyznaczył strefę przez makro: ' + said().slice(-200))
  })

  await T('#47: makro z krokiem, który dodaje zadanie, nie powtarza go w kółko', async () => {
    c.world.setBase(new Vec3(20, 64, 20))
    bot.emit('chat', 'Piotrek', 'naucz się trasa: wracaj do bazy; co robisz'); await sleep(50)
    bot.emit('chat', 'Piotrek', 'trasa'); await sleep(3000)
    const gotos = c.brain.history(80).filter(h => h.kind === 'goto').length
    assert(gotos <= 1, 'goto powtórzone ' + gotos + '×')
    assert(c.brain.history(80).some(h => h.kind === 'macro' && h.status === 'gotowe'), 'makro nie skończyło się')
  })

  await T('#43: „no jasne, oddam” / „nie ma sprawy” to zgoda, nie atak; bez prośby bota nic', async () => {
    const hostile = []; const fh = c.combat.markHostile; c.combat.markHostile = (n) => hostile.push(n)
    try {
      c._askBack = { name: 'Obcy', t: Date.now(), oneHit: true } // zabił, ale bot jeszcze o nic nie prosił
      bot.emit('chat', 'Obcy', 'nie'); await sleep(30)
      assert.deepStrictEqual(hostile, [], 'atak bez prośby o zwrot')
      for (const t of ['no jasne, oddam', 'nie ma sprawy', 'nie no, oddam']) {
        c._askBack = { name: 'Obcy', t: Date.now(), oneHit: true, asked: true }
        bot.emit('chat', 'Obcy', t); await sleep(30)
        assert.deepStrictEqual(hostile, [], '„' + t + '” = atak')
        assert.strictEqual(c._askBack, null)
      }
      c._askBack = { name: 'Obcy', t: Date.now(), oneHit: true, asked: true }
      bot.emit('chat', 'Obcy', 'nie oddam haha'); await sleep(30)
      assert.deepStrictEqual(hostile, ['Obcy'], 'odmowa nie zadziałała')
    } finally { c.combat.markHostile = fh; c._askBack = null }
  })

  await T('#51: „chodź do kuźni” = miejsce; „czy to twoje łóżko?” nie ustawia łóżka; przeczenie nie włącza chodzenia', async () => {
    c.brain.cancel('all', 'test'); await sleep(50)
    const h0 = c.brain.history(80).length
    bot.emit('chat', 'Piotrek', 'chodź do kuźni'); await sleep(200)
    const k = c.brain.jobs().concat(c.brain.history(80).slice(0, Math.max(0, c.brain.history(80).length - h0))).map(j => j.kind)
    assert(!k.includes('follow') && /Idę: kuźnia/.test(said()), 'zadania: ' + k + ' / ' + said().slice(-160))
    c.brain.cancel('all', 'test'); await sleep(50)
    bot.emit('chat', 'Piotrek', 'do mnie nie podchodź'); await sleep(50)
    assert(!c.brain.jobs().some(j => j.kind === 'follow'), 'przeczenie włączyło chodzenie')
    const bed = c.world.bed('mine')
    bot.emit('chat', 'Piotrek', 'czy to twoje łóżko?'); await sleep(50)
    assert.strictEqual(String(c.world.bed('mine')), String(bed), 'pytanie zmieniło łóżko')
    c.brain.cancel('all', 'test'); await sleep(50)
  })

  await T('#49: w Netherze bot nie kasuje łóżka i nie idzie do bazy z Overworldu', async () => {
    c.world.setBed('mine', new Vec3(10, 64, 10)); c.world.setBase(new Vec3(25, 64, 25))
    bot.game.dimension = 'minecraft:the_nether'
    try {
      assert.strictEqual(c.world.bed('mine'), null); assert.strictEqual(c.world.base(), null)
      c.needs(null)
      let goal = null; const g = c.move.goto; c.move.goto = async (sig, p) => { goal = p; return { ok: true } }
      bot.entity.position = new Vec3(1.5, 64, 1.5)
      try { await c.routineStep(null, () => {}) } finally { c.move.goto = g }
      assert(!goal || goal.distanceTo(new Vec3(25, 64, 25)) > 3, 'szedł do bazy z Overworldu')
    } finally { bot.game.dimension = 'overworld' }
    assert(c.world.bed('mine'), 'łóżko skasowane w Netherze'); assert(c.world.base(), 'baza zniknęła')
  })

  await T('#48 #50: odruch nie wybiera celu poza zasięgiem walki ani creakinga', async () => {
    bot.entity.position = new Vec3(1.5, 64, 1.5)
    const owner = { position: new Vec3(40.5, 64, 1.5) }
    bot.entities[77] = { id: 77, name: 'zombie', type: 'mob', position: new Vec3(42.5, 64, 1.5), height: 1.95, isValid: true }
    assert.strictEqual(c.combat.pickTarget(owner, 16), null, 'zombie przy dalekim właścicielu')
    delete bot.entities[77]
    bot.entities[78] = { id: 78, name: 'creaking', type: 'mob', position: new Vec3(4.5, 64, 1.5), height: 2.7, isValid: true }
    assert.strictEqual(c.combat.pickTarget(null, 16), null, 'creaking jako cel')
    delete bot.entities[78]
  })

  await T('#44: Claude API – bez temperatury i budget_tokens na obecnych modelach; OpenAI rozumujące bez temperatury', async () => {
    const M = require('../../models')
    const b = (model, on) => M.anthropicBody({ model, temperature: 0.3, thinking: { enabled: on, level: 'high' } }, 's', [])
    for (const m of ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-sonnet-4-6']) {
      for (const on of [false, true]) {
        const x = b(m, on)
        assert(!('temperature' in x) && !(x.thinking && x.thinking.budget_tokens), m + ': ' + JSON.stringify(x))
        assert(x.max_tokens >= 4000 && x.output_config && x.output_config.effort)
      }
    }
    assert.strictEqual(b('claude-opus-5-5', true).output_config.effort, 'high')
    assert.deepStrictEqual(b('claude-sonnet-4-6', true).thinking, { type: 'adaptive' })
    assert.strictEqual(b('claude-haiku-4-5-20251001', true).thinking.budget_tokens, 12000, 'stary model jak dotąd')
    assert.strictEqual(b('claude-3-5-haiku-latest', false).temperature, 0.3)
    let sent = null
    const http = require('https'); const req = http.request
    http.request = (o, cb) => { const r = new (require('events'))(); r.write = (d) => { sent = JSON.parse(d) }; r.end = () => { const res = new (require('events'))(); res.statusCode = 200; res.setEncoding = () => {}; res.resume = () => {}; cb(res); res.emit('data', '{"choices":[{"message":{"content":"{}"}}]}'); res.emit('end') }; r.destroy = () => {}; r.setTimeout = () => {}; return r }
    try { await M.PROVIDERS.openai({ model: 'o4-mini', apiKey: 'x', thinking: { enabled: false } }, [{ role: 'user', content: 'a' }]) } catch (e) {} finally { http.request = req }
    if (sent) assert(!('temperature' in sent), 'o4-mini dostał temperaturę')
  })

  await T('#52: komunikaty dziennika z runner.js mają tłumaczenie EN/DE/ES', async () => {
    const vm = require('vm')
    const box = { window: {}, document: { documentElement: {} }, NodeFilter: {} }; vm.createContext(box)
    vm.runInContext(fs.readFileSync(path.join(APP, 'ui', 'i18n.js'), 'utf8'), box)
    const has = (t) => box.window.i18n.has(t)
    const src = fs.readFileSync(path.join(APP, 'core', 'runner.js'), 'utf8')
    const lits = [...src.matchAll(/U\.log\('((?:[^'\\]|\\.)*)'\)/g)].map(m => m[1]).filter(t => /[ąćęłńóśźż]/i.test(t))
    const samples = ['Zespawnowany w świecie (26.1.2)', 'Zasięg widzenia: 12 chunków.', 'Zasięg widzenia: 4 chunki (serwer pozwala na 8).',
      'Mac się obudził po 3 min – łączę od nowa.', 'Rozłączono: mac spał', 'Dlaczego: Mac spał (zamknięta klapa albo uśpienie) – serwer nie dostawał odpowiedzi od bota',
      'Dlaczego: serwer zamknął połączenie (restart, awaria albo internet)']
    const missing = [...lits, ...samples].filter(t => !has(t))
    assert.deepStrictEqual(missing, [], 'bez tłumaczenia: ' + JSON.stringify(missing))
  })

  await T('#45 #46 #53: logowanie Microsoft nie zawiesza bota; ten sam świat zostaje przy swojej pamięci; zapis ustawień nie psuje stanu', async () => {
    const { BotRunner } = require('../../runner')
    const cfg = require('../../defaults')()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb341r-'))
    cfg.server.host = 'nowy.example.org'; cfg.bot.owner = 'Piotrek'; cfg.ai.bridgeDir = path.join(dir, 'most'); cfg.app.autoJoin = false; cfg.ai.enabled = false
    const old = path.join(dir, 'swiaty', '192.168.1.5_25565'); fs.mkdirSync(old, { recursive: true })
    fs.writeFileSync(path.join(old, 'budowle.json'), JSON.stringify({ list: [{ id: 'b1', name: 'dom' }] }))
    fs.writeFileSync(path.join(dir, 'swiaty', '_odciski.json'), JSON.stringify({ SEED: '192.168.1.5_25565' }))
    const r = new BotRunner(() => cfg, { dataDir: dir })
    try {
      r._prepare(); r._seed = 'SEED'; r._adoptWorld()
      const st = r.store
      r.addTask('zbuduj most')
      assert.strictEqual(r.store, st, 'po dodaniu zadania inna pamięć (#46)')
      assert(/192\.168\.1\.5_25565/.test(r.store.dir))
      // #53: odliczanie do ponownego łączenia → zapis ustawień (setAuto) nie zmienia stanu
      r.state = 'connecting'; r.setAuto(true); assert.strictEqual(r.state, 'connecting'); r.setAuto(false); assert.strictEqual(r.state, 'connecting')
      r.state = 'offline'
      // #45: nieudane logowanie Microsoft (bez gniazda) → bot sprzątnięty, „Dołącz” znów działa
      const mf = require('mineflayer'); const cb = mf.createBot
      mf.createBot = (o) => cb(Object.assign({}, o, { auth: (client) => setTimeout(() => client.emit('error', new Error('kod wygasł')), 50) }))
      cfg.bot.auth = 'microsoft'
      r._ping = async () => ({ online: false }) // #73: przed wejściem pytanie o wersję (tu: serwer nie odpowiada → łączymy jak dotąd)
      const join = async () => { r.start(); for (let i = 0; i < 20 && !r.bot; i++) await sleep(10) }
      try {
        await join(); assert(r.bot, 'brak bota po start()')
        for (let i = 0; i < 40 && r.bot; i++) await sleep(100)
        assert.strictEqual(r.bot, null, 'bot został po nieudanym logowaniu')
        r.stop('test')
        await join(); assert(r.bot); r.stop('zatrzymano'); await sleep(50)
        assert.strictEqual(r.bot, null, '„Zatrzymaj” w trakcie logowania zostawił bota')
      } finally { mf.createBot = cb; r.wanted = false }
    } finally { r.dispose() }
  })

  await T('#54: settings.json zapisywany przez plik tymczasowy', async () => {
    const src = fs.readFileSync(path.join(APP, 'main.js'), 'utf8')
    assert(!/writeFileSync\(SETTINGS/.test(src), 'bezpośredni zapis settings.json')
    assert(/renameSync\(tmp, SETTINGS\)/.test(src))
  })

  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
