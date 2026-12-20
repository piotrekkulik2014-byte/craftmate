'use strict'
// 3.5 kilka botów w jednej aplikacji (drużyna) i kumple (boty Craftmate innych graczy).
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const EventEmitter = require('events')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb35t-')); U.init(tmp)
const K = require('../lib/kumple')
const { address } = require('../lib/address')
const { createTeam, cfgFor } = require('../../team')
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

// udawany runner: zapisuje, w czyim kontekście działa (prawdziwy BotRunner łączy się z serwerem)
class FakeRunner extends EventEmitter {
  constructor (getCfg, nick) {
    super(); this.getCfg = getCfg; this.nick = nick; this.state = 'offline'; this.calls = []
    U.init(path.join(tmp, 'most'), { botdir: path.join(tmp, 'most', 'boty', nick) }); U.setOwner(getCfg().bot.owner)
    const added = this.added = []
    this.c = { brain: { add: (kind, args, meta) => { const j = { id: added.length + 1, kind, args, meta, ctx: U.botId() }; added.push(j); return j } }, commands: { handle: (t) => { this.calls.push(['cmd', t, U.botId()]); return { handled: true } } } }
  }
  start () { this.calls.push(['start', U.botId(), U.LOGF, this.lanWorld]); this.wanted = true; this.state = 'online'; this.bot = { username: this.nick } }
  stop (why) { this.calls.push(['stop', why]); this.wanted = false; this.state = 'offline'; this.bot = null }
  _prepare () {} dispose () { this.calls.push(['dispose']) } onSuspend () {} onResume () {} say () {}
}

;(async () => {
  const settings = {
    bot: { username: 'Claude', owner: 'Piotrek', auth: 'offline', aliases: ['klaud'] }, server: { host: 'x', port: 1, lan: true },
    ai: { provider: 'ollama', model: 'qwen3:4b' }, behavior: { whisper: false }, app: { autoJoin: true },
    team: { sameSettings: true, bots: [{ username: 'Pomocnik', mode: 'razem', settings: { ai: { model: 'qwen3:8b' } } }, { username: 'Samotnik', mode: 'osobno' }] }
  }
  const S = () => settings
  await T('ustawienia: takie same (poza nickiem) albo osobne AI i zachowanie', async () => {
    const a = cfgFor(settings, settings.team.bots[0])
    assert.strictEqual(a.bot.username, 'Pomocnik'); assert.strictEqual(a.bot.owner, 'Piotrek'); assert.strictEqual(a.ai.model, 'qwen3:4b'); assert.strictEqual(a.app.autoJoin, false)
    const b = cfgFor(Object.assign({}, settings, { team: Object.assign({}, settings.team, { sameSettings: false }) }), settings.team.bots[0])
    assert.strictEqual(b.ai.model, 'qwen3:8b'); assert.strictEqual(b.ai.provider, 'ollama')
  })
  const main = new EventEmitter(); main.state = 'offline'; main.lanWorld = { host: '127.0.0.1', port: 5555 }; main.status = () => ({ state: main.state })
  const sent = []
  const team = createTeam({ S, main, send: (ev, d) => sent.push([ev, d]), makeRunner: (g, n) => new FakeRunner(g, n), stagger: 10 })
  const P = team.member('Pomocnik').raw; const O = team.member('Samotnik').raw
  await T('drużyna: każdy bot w swoim kontekście i z własnym dziennikiem; wchodzą po głównym, wychodzą z nim', async () => {
    assert.deepStrictEqual([...K.local.values()].map(b => b.nick), ['Claude', 'Pomocnik', 'Samotnik'])
    assert(K.me('Claude').leader && !K.me('Pomocnik').leader)
    main.state = 'online'; main.emit('status', { state: 'online' }); await sleep(60)
    const st = P.calls.find(c => c[0] === 'start')
    assert(st, JSON.stringify(P.calls)); assert.strictEqual(st[1], 'Pomocnik'); assert(/boty\/Pomocnik\/bot-log\.txt$/.test(st[2]), st[2]); assert.strictEqual(st[3].port, 5555)
    assert.strictEqual(U.botId(), null, 'główny został w swoim kontekście')
    assert(!/boty/.test(U.LOGF || ''), U.LOGF)
  })
  await T('„razem”: drewno na polecenie – pomocnik bierze część i potem przynosi; „osobno” nie', async () => {
    U.emit('job_added', { id: 7, kind: 'collect', by: 'bot-local', for: 'Piotrek', args: { count: 30 } })
    assert.strictEqual(P.added.length, 1); assert.strictEqual(P.added[0].args.count, 15, 'połowa: główny + jeden pomocnik'); assert.strictEqual(P.added[0].ctx, 'Pomocnik')
    assert.strictEqual(O.added.length, 0, 'niezależny bot nie pomaga sam z siebie')
    U.emit('job_added', { id: 8, kind: 'collect', by: 'bot', args: { count: 30 } })
    assert.strictEqual(P.added.length, 1, 'własny pomysł głównego – bez pomocy')
    U.runAs(team.member('Pomocnik').ctx, () => U.emit('job_done', { id: P.added[0].id, ok: true }))
    assert.strictEqual(P.added[1].kind, 'deliver'); assert.strictEqual(P.added[1].args.item, 'LOG')
  })
  await T('„razem”: „chodź” i „stop” od właściciela robi też pomocnik; budowy nie powtarza; „wszyscy …” nie dubluje', async () => {
    U.emit('chat', { player: 'Piotrek', owner: true, how: 'właściciel', handled: true, text: 'chodź' })
    U.emit('chat', { player: 'Piotrek', owner: true, how: 'właściciel', handled: true, text: 'zbuduj dom' })
    U.emit('chat', { player: 'Piotrek', owner: true, how: 'wszyscy', handled: true, text: 'stop' })
    const cmds = P.calls.filter(c => c[0] === 'cmd')
    assert.deepStrictEqual(cmds, [['cmd', 'chodź', 'Pomocnik']])
    assert(!O.calls.some(c => c[0] === 'cmd'))
  })
  await T('kto odpowiada: bez imienia główny; po imieniu ten bot; „wszyscy” każdy', async () => {
    const s = (me) => ({ botName: me, aliases: [], prefixes: ['!'], owner: 'Piotrek', noPrefixOwner: true, team: { others: K.others(me), leader: K.me(me).leader } })
    const who = (msg) => ['Claude', 'Pomocnik', 'Samotnik'].filter(n => address('Piotrek', msg, s(n)).forMe)
    assert.deepStrictEqual(who('chodź'), ['Claude'])
    assert.deepStrictEqual(who('Pomocnik, chodź'), ['Pomocnik'])
    assert.deepStrictEqual(who('Samotnik zbierz drewno'), ['Samotnik'])
    assert.deepStrictEqual(who('wszyscy chodźcie'), ['Claude', 'Pomocnik', 'Samotnik'])
    assert.strictEqual(address('Piotrek', 'wszyscy chodźcie', s('Pomocnik')).text, 'chodźcie')
  })
  await T('wyjście głównego: dodatkowe boty wychodzą; usunięcie z ustawień – bot znika', async () => {
    main.state = 'offline'; main.emit('status', { state: 'offline' })
    assert(P.calls.some(c => c[0] === 'stop'))
    settings.team.bots = settings.team.bots.slice(0, 1); team.sync()
    assert(!team.member('Samotnik')); assert(O.calls.some(c => c[0] === 'dispose'))
    assert.deepStrictEqual([...K.local.values()].map(b => b.nick), ['Claude', 'Pomocnik'])
  })

  // --- w grze: rdzeń z drużyną ---
  const bot = makeBot(); flat(bot, 20); pathfinder(bot); bot.username = 'Claude'
  for (const n of ['Piotrek', 'Pomocnik', 'Obcy', 'Gracz']) bot.players[n] = { username: n, entity: { position: new Vec3(3, 64, 3), height: 1.8, type: 'player', username: n, isValid: true } }
  const store = createStore(U.MEM)
  const c = createCore(bot, store, { CFG: {}, flags: { idleWork: false }, settings: () => ({ bot: { owner: 'Piotrek' }, lab: {}, behavior: {} }) })
  c.brain.stop()
  const said = []; c.chat.say = (t, o) => said.push([t, o || {}])
  await T('powitanie obcego bota Craftmate: kumpel, odpowiedź szeptem; jego wiadomości to nie polecenia', async () => {
    K.version = '3.5.0'
    const hello = K.hello('Kasia', ['Obcy', 'Obcy2'])
    assert.deepStrictEqual(K.parseHello(hello), { version: '3.5.0', owner: 'Kasia', bots: ['Obcy', 'Obcy2'] })
    c.onChat('Obcy', hello, false)
    assert(K.isFriend('Obcy') && K.isFriend('Obcy2'))
    assert.strictEqual(said.length, 1); assert.strictEqual(said[0][1].forceTo, 'Obcy'); assert(/Claude, Pomocnik/.test(said[0][0]), said[0][0])
    const before = c.brain.jobs().length
    c.onChat('Obcy', 'Claude chodź', false)
    assert.strictEqual(c.brain.jobs().length, before, 'polecenie od bota')
  })
  await T('kumpla nie atakuje, nie bierze go za właściciela, chroni jego bloki', async () => {
    assert.strictEqual(c.combat.markHostile('Obcy', 'test'), false)
    assert.strictEqual(c.combat.playerHit('Pomocnik'), 'accident'); assert.strictEqual(c.combat.playerHit('Pomocnik'), 'accident')
    assert(!c.policy.canAttack({ type: 'player', username: 'Pomocnik' }, { grants: { attackPlayer: 'Pomocnik' } }).ok)
    const p = new Vec3(6, 64, 6)
    for (const n of ['Piotrek', 'Obcy', 'Gracz']) bot.players[n].entity.position = new Vec3(-15, 64, -15)
    bot.players.Pomocnik.entity.position = new Vec3(6.5, 64, 7.5)
    bot.setBlock(p, 'dirt')
    assert.strictEqual((c.world.lastChangeAt(p) || {}).who, 'Pomocnik')
    assert(c.world.isProtected(p, 'dirt'), 'blok postawiony przez bota z drużyny')
    assert(/bot Pomocnik/.test(c.world.whyProtected(p)))
    assert.notStrictEqual(c.ownerName(), 'Pomocnik')
  })
  await T('rzeczy leżące przy innym bocie z drużyny nie są do zabrania', async () => {
    bot.entity.position = new Vec3(0.5, 64, 0.5)
    bot.players.Pomocnik.entity.position = new Vec3(8.5, 64, 8.5)
    const far = { id: 901, name: 'item', position: new Vec3(8, 64, 7) }; const mine = { id: 902, name: 'item', position: new Vec3(2, 64, 1) }
    assert(c.act.mateCloser(far) && !c.act.reachableDrop(far)); assert(!c.act.mateCloser(mine) && c.act.reachableDrop(mine))
  })
  await T('zajęte drzewo: drugi bot z drużyny go nie bierze', async () => {
    K.claim('1,64,1', 'Pomocnik', 1000)
    assert(K.claimedByOther('1,64,1', 'Claude')); assert(!K.claimedByOther('1,64,1', 'Pomocnik'))
    K.release('1,64,1', 'Pomocnik'); assert(!K.claimedByOther('1,64,1', 'Claude'))
  })
  console.log(`\n${ok} testów OK`)
  team.dispose(); c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
