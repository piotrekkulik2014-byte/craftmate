'use strict'
// Test na sucho części z aplikacji: kto mówi do bota (imię, przezwisko, szept, właściciel, ignorowani),
// szeptane odpowiedzi, zgody tylko od właściciela, myśliciel (Ollama udawana), most dla Claude'a (cb.py), poprawki bibliotek.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path'); const cp = require('child_process')
require('../lib/patches')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb7-')); U.init(tmp, { memory: path.join(tmp, 'swiat') })
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
const { address } = require('../lib/address')
const bridge = require('../../bridge')
const { Thinker } = require('../../thinker')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const settings = { bot: { username: 'Claude', owner: 'Piotrek', obeyOthers: true, aliases: ['Klaudek'] }, behavior: { chatPrefix: ['!'], ignorePlayers: ['InnyBot'], noPrefixOwner: true, whisper: false }, ai: { provider: 'ollama', model: 'test', bridgeDir: tmp, maxRounds: 3 } }
const bot = makeBot(); flat(bot, 20); pathfinder(bot)
const P = (n, x) => { bot.players[n] = { username: n, entity: { position: new Vec3(x, 64, 1.5), height: 1.8, type: 'player', username: n, isValid: true } } }
P('Piotrek', 3); P('Kolega', 5); P('InnyBot', 7)
const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: { leashFar: 100, leashNear: 60 }, flags: { idleWork: false }, settings: () => settings })
c.chat.gap = 5; c.act.settleMs = 0 // w udawanym świecie nic nie wypada
const said = () => bot._said || []
const wh = () => bot._whispers || []

;(async () => {
  await sleep(200)
  await T('właściciel znany z ustawień, nawet gdy pierwszy na liście jest ktoś inny', () => { assert.strictEqual(c.ownerName(), 'Piotrek'); assert.strictEqual(U.owner(), 'Piotrek') })

  await T('kto mówi do bota: imię w zdaniu, przezwisko, „!”, szept, właściciel bez imienia; inni gracze bez imienia — nie', () => {
    const s = { botName: 'Claude', aliases: ['Klaudek'], prefixes: ['!'], owner: 'Piotrek', ignore: ['InnyBot'] }
    assert.strictEqual(address('Kolega', 'hej Claude, co masz?', s).text, 'co masz?')
    assert.strictEqual(address('Kolega', 'co masz Klaudek', s).text, 'co masz')
    assert.strictEqual(address('Kolega', '!co masz', s).text, 'co masz')
    assert.strictEqual(address('Kolega', 'co masz', { ...s, direct: true }).forMe, true)
    assert.strictEqual(address('Piotrek', 'co masz', s).forMe, true)
    assert.strictEqual(address('Kolega', 'idziemy na kopalnię?', s).forMe, false)
    assert.strictEqual(address('Kolega', 'Claudette chodź', s).forMe, false)
    assert.strictEqual(address('InnyBot', 'Claude co masz', s).forMe, false)
    assert.strictEqual(address('Kolega', 'Claude co masz', { ...s, obeyOthers: false }).forMe, false)
  })

  await T('rozmowa innych graczy nie uruchamia poleceń bota', async () => {
    const n = said().length
    bot.emit('chat', 'Kolega', 'stop'); await sleep(50)
    assert.strictEqual(said().length, n)
    bot.emit('chat', 'Kolega', 'Claude co masz'); await sleep(50)
    assert(/Mam|Nic nie mam/.test(said().slice(-1)[0]), said().slice(-1)[0])
  })

  await T('szept: odpowiedź idzie /msg do pytającego, nie na czat', async () => {
    settings.behavior.whisper = true
    const n = said().length
    bot.emit('whisper', 'Kolega', 'co masz'); await sleep(60)
    assert.strictEqual(said().length, n, 'nic publicznie')
    assert.strictEqual(wh().slice(-1)[0][0], 'Kolega')
    bot.emit('chat', 'Piotrek', 'co masz'); await sleep(60)
    assert.strictEqual(wh().slice(-1)[0][0], 'Piotrek')
    c.chat.say('Uwaga, creeper!', { public: true }); await sleep(60)
    assert.strictEqual(said().slice(-1)[0], 'Uwaga, creeper!')
    settings.behavior.whisper = false
  })

  await T('zgody (np. kopanie w dół) daje tylko właściciel; inny gracz dostaje zadanie bez zgód', async () => {
    bot.emit('chat', 'Kolega', 'Claude kop schody w dół 5')
    // też PO starcie zadania (dawniej zadanie samo dawało sobie zgodę w środku – przyczyna obejścia zasady)
    await sleep(400)
    const j1 = c.brain.jobs().concat(c.brain.history(10)).find(j => j.kind === 'stairs')
    assert(j1 && (j1.status === 'nieudane' ? /tylko na polecenie/.test(j1.why) : (j1.for === 'Kolega' && !(j1.grants || {}).digDown)), JSON.stringify(j1))
    c.brain.cancel('all', 'test')
    await sleep(50)
    bot.emit('chat', 'Piotrek', 'kop schody w dół 5'); await sleep(50)
    const j2 = c.brain.jobs().find(j => j.kind === 'stairs')
    assert(j2 && j2.grants.digDown)
    c.brain.cancel('all', 'test')
  })

  await T('myśliciel: rozmowa → model → plan w mózgu bota → wynik wraca do tego, kto prosił', async () => {
    const calls = []
    global.fetch = async (url, o) => {
      if (url.endsWith('/api/version')) return { ok: true }
      if (url.endsWith('/api/generate')) return { ok: true, json: async () => ({}) }
      const body = JSON.parse(o.body); calls.push(body)
      const last = body.messages[body.messages.length - 1].content
      const reply = /Result of your job/.test(last) ? { say: 'Gotowe, stoję przy tobie.', ops: [], done: true }
        : calls.length === 1 ? { thought: 'najpierw stan', ops: [{ op: 'state' }], done: false }
          : { thought: 'plan', say: 'Już się robi.', ops: [{ op: 'plan', goal: 'powiedz hej', steps: [{ do: 'say', text: 'hej!' }] }], done: true }
      return { ok: true, json: async () => ({ message: { content: JSON.stringify(reply) } }) }
    }
    const th = new Thinker(c, U, () => settings); c.chat.thinker = th
    assert(th.active())
    bot.emit('chat', 'Kolega', 'Claude powiedz coś miłego'); await sleep(1500)
    assert(calls.length >= 3, 'rundy modelu: ' + calls.length)
    assert(calls[0].messages[0].content.includes('Owner: Piotrek'))
    assert(said().includes('Już się robi.') && said().includes('Hej!') && said().includes('Gotowe, stoję przy tobie.'), said().slice(-5).join(' | '))
    th.stop(); c.chat.thinker = null
  })

  await T('most dla Claude z aplikacji: cb.py bot state / say / query działa z tym rdzeniem', async () => {
    fs.copyFileSync(path.join(__dirname, '../../bridge/cb.py'), path.join(tmp, 'cb.py'))
    const stop = bridge.serve(c, U)
    const run = (args) => new Promise((resolve) => cp.execFile('python3', [path.join(tmp, 'cb.py'), ...args], { env: { ...process.env, CLAUDE_BRIDGE: tmp } }, (e, out, err) => resolve(out + err)))
    const st = JSON.parse(await run(['bot', 'state']))
    assert(st.ok && st.result.state && st.result.pos, JSON.stringify(st).slice(0, 200))
    const r = JSON.parse(await run(['bot', 'say', 'Cześć z mostu']))
    assert(r.ok); await sleep(50)
    assert.strictEqual(said().slice(-1)[0], 'Cześć z mostu')
    assert(bridge.status({ bridgeDir: tmp }).listening, 'cb.py ustawia „Claude słucha”')
    const q = JSON.parse(await run(['bot', 'query', '{"q":"summary"}']))
    assert(q.ok)
    stop()
  })

  await T('poprawki bibliotek nałożone w pamięci (7 plików, w tym bez światła bloków i z danymi gry raz na wersję)', () => {
    require('mineflayer'); const { applied } = require('../lib/patches')
    assert.strictEqual(applied.size, 7); assert.ok(applied.has('mineflayer/lib/plugins/blocks.js'))
  })

  await T('3.2.5: „słyszę, myślę” przychodzi zawsze, gdy pytanie idzie do AI – inna wiadomość bota go nie kasuje', async () => {
    const real = c.chat.aiListening; c.chat.aiListening = () => true
    const n = said().length
    bot.emit('chat', 'Piotrek', 'jak myślisz, gdzie postawić wieżę?'); await sleep(100)
    c.chat.say('+3 drewno'); await sleep(1900)
    const got = said().slice(n).concat(wh().slice(-3).map(x => x[1]))
    assert(got.some(t => /Słyszę – myślę, zaraz ci odpowiem/.test(t)), JSON.stringify(got))
    // gdy AI odpowie w porę – nie ma „słyszę”
    const m = said().length
    bot.emit('chat', 'Piotrek', 'a jaki kolor dachu?'); await sleep(100)
    c.chat.say('Czerwony!', { from: 'sonnet' }); await sleep(1900)
    assert(!said().slice(m).some(t => /Słyszę/.test(t)), JSON.stringify(said().slice(m)))
    c.chat.aiListening = real
  })

  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop()
  setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
