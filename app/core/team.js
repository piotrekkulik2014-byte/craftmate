// 3.5 DRUŻYNA: kilka botów w jednej aplikacji. Główny bot to ten z zakładki „Bot”; dodatkowe są w „Drużynie”.
//  • każdy dodatkowy bot działa w swoim kontekście (U.runAs) – własny dziennik (~/CraftmateBridge/boty/<nick>),
//    pamięć (swiaty/<świat>/boty/<nick>), połączenie i rdzeń; łączy się razem z głównym i wychodzi razem z nim
//  • ustawienia: „takie same dla wszystkich” (jak głównego, poza nickiem i kontem) albo osobne (AI i zachowanie)
//  • tryb „razem” (zależny): pomaga głównemu – bierze część zbierania drewna i oddaje Ci je, idzie za Tobą, gdy
//    główny idzie, staje, gdy staje; reaguje na swoje imię i „wszyscy …”
//  • tryb „osobno” (niezależny): robi swoje, słucha tylko poleceń ze swoim imieniem (albo „wszyscy …”)
//  • 3.6.3 RÓJ (team.swarm): do 20 botów, każdy dodatkowy w osobnym wątku (team-worker.js), wchodzą na serwer
//    po kolei (kolejka: następny dopiero, gdy poprzedni wszedł albo minął czas), limit zależy od pamięci Maca
'use strict'
const path = require('path')
const os = require('os')
const EventEmitter = require('events')
const U = require('./v2/lib/util')
const K = require('./v2/lib/kumple')

const plain = (x) => JSON.parse(JSON.stringify(x == null ? null : x)) // do wątku idą tylko zwykłe dane
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const lc = (s) => String(s || '').toLowerCase()
const SECTIONS = ['ai', 'behavior']
// polecenia, które pomocnik „razem” powtarza za głównym (ruch i postój – nie budowa, żeby nie było dwóch domów)
const MIRROR = /^(chod[źz]|za mn[ąa]|przyjd[źz]|do mnie|czekaj|st[óo]j|stop|zosta[ńn]|id[źz] spa[ćc]|[śs]pij|r[óo]b swoje|wr[óo][ćc])(?![\p{L}\d])/iu

/** Ustawienia dodatkowego bota (wspólny serwer i właściciel; nick, konto i aliasy własne). */
function cfgFor (base, b) {
  const T = base.team || {}
  const out = Object.assign({}, base, { bot: Object.assign({}, base.bot, { username: b.username, auth: b.auth || 'offline', aliases: b.aliases || [] }) })
  if (T.sameSettings === false && b.settings) for (const k of SECTIONS) if (b.settings[k]) out[k] = Object.assign({}, base[k], b.settings[k])
  out.app = Object.assign({}, base.app, { autoJoin: false, webView: false, extraBot: T.swarm ? 'swarm' : 'team' })
  // 3.6.14: dodatkowe boty widzą mniej chunków (drużyna 8, rój 6 zamiast 12) – 2–4× mniej kolumn w pamięci, migawek
  // i ruchu sieciowego na bota. Walka i szukanie drzew sięgają ~100 bloków, więc to im wystarcza. Główny bot bez zmian.
  const cap = T.swarm ? 6 : 8; const v = Number((base.server || {}).viewDistance) || 32
  out.server = Object.assign({}, base.server, { viewDistance: Math.min(v, cap) })
  return out
}

/** Ilu dodatkowych botów można użyć: drużyna 4, rój do 19 – ale ok. 250 MB na bota i 2 GB zostawione dla Maca i gry. */
function maxExtra (t, mem = os.totalmem()) {
  if (!(t && t.swarm)) return 4
  return Math.max(4, Math.min(19, Math.floor((mem / 1048576 - 2048) / 250)))
}

/** Bot w osobnym wątku, z tym samym wyglądem co BotRunner (metody i zdarzenia), żeby reszta drużyny go nie rozróżniała. */
function workerRunner ({ nick, getCfg, dataDir, codeInfo }) {
  const { Worker } = require('worker_threads')
  const r = new EventEmitter()
  r.name = nick; r.state = 'offline'; r.wanted = false; r.bot = null; r.remote = true; r.botDir = null
  let st = { state: 'offline' }; let nextId = 1; const waits = new Map()
  const w = new Worker(path.join(__dirname, 'team-worker.js'), { workerData: plain({ nick, cfg: getCfg(), dataDir, codeInfo }) })
  w.on('message', (m) => {
    if (m.t === 'ev') {
      if (m.ev === 'status') { st = m.d; r.state = m.d.state; r.wanted = m.d.state === 'online' || m.d.state === 'connecting'; r.bot = m.d.state === 'online' ? {} : null }
      r.emit(m.ev, m.d)
    } else if (m.t === 'bus') r.emit('bus', m.ev)
    else if (m.t === 'k') { K.apply(m.m); r.emit('k', m.m) }
    else if (m.t === 'ready') r.botDir = m.botDir
    else if (m.t === 'res') { const f = waits.get(m.id); waits.delete(m.id); if (f) f(m) }
  })
  w.on('error', (e) => r.emit('log', 'wątek bota: ' + e.message))
  w.on('exit', (code) => { r.state = 'offline'; r.bot = null; r.wanted = false; if (code) r.emit('log', 'wątek bota zakończony (' + code + ')') })
  const post = (m) => { try { w.postMessage(m) } catch (e) {} }
  for (const name of ['start', 'stop', 'say', 'onSuspend', 'onResume', '_prepare', 'restart']) r[name] = (...args) => post({ t: 'call', name, args })
  r.dispose = () => { post({ t: 'call', name: 'dispose' }); setTimeout(() => w.terminate(), 3000) }
  r.status = () => st
  r.ask = (name, ...args) => new Promise((resolve) => { const id = nextId++; waits.set(id, (m) => resolve(m.v)); post({ t: 'call', name, args, id }); setTimeout(() => { if (waits.delete(id)) resolve(null) }, 5000) })
  r.setCfg = () => post({ t: 'cfg', cfg: plain(getCfg()) })
  r.addJob = (kind, args, meta, extra = {}) => post(Object.assign({ t: 'job', kind, args, meta }, extra))
  r.command = (text, asker) => post({ t: 'command', text, asker })
  r.k = (m) => post({ t: 'k', m })
  Object.defineProperty(r, 'lanWorld', { set: (v) => post({ t: 'set', key: 'lanWorld', val: v }) })
  Object.defineProperty(r, 'c', { get: () => (r.state === 'online' ? {} : null) }) // „czy ma rdzeń” dla helpers()
  return r
}

function createTeam ({ S, main, makeRunner, send, stagger = 5000, dataDir = '', codeInfo = null }) {
  const T = { members: new Map(), status: {} }
  const swarm = () => !!((S().team || {}).swarm)
  const gap = () => swarm() ? Math.max(2000, (Number((S().team || {}).joinDelay) || 5) * 1000) : stagger
  // tylko poprawne nicki, bez powtórek; drużyna: 4 dodatkowe (5 botów), rój: do 19 (20 botów), zależnie od pamięci
  const list = () => { const seen = new Set([lc(S().bot.username)]); return ((S().team || {}).bots || []).filter(b => b && /^[A-Za-z0-9_]{3,16}$/.test(b.username || '') && b.enabled !== false && !seen.has(lc(b.username)) && seen.add(lc(b.username))).slice(0, maxExtra(S().team)) }
  const conf = (nick) => list().find(b => lc(b.username) === lc(nick))
  const mainNick = () => (main.bot && main.bot.username) || S().bot.username
  const syncLocal = () => {
    K.setLocal([{ nick: mainNick(), leader: true, mode: 'razem' }, ...[...T.members.values()].map(m => ({ nick: m.nick, mode: (conf(m.nick) || {}).mode || 'razem' }))])
    for (const m of T.members.values()) if (m.raw.remote) m.raw.k(K.snapshot()) // wątki roju też muszą wiedzieć, kto jest swój
  }
  const inCtx = (m, fn) => m.raw.remote ? fn() : U.runAs(m.ctx, fn)
  // zmiany kumpli z głównego wątku (zajęte drzewo przez głównego bota) → do wszystkich wątków roju
  K.link((msg) => { for (const m of T.members.values()) if (m.raw.remote) m.raw.k(msg) })

  function add (b) {
    const nick = b.username
    const ctx = U.newContext(nick)
    const m = { nick, ctx, jobs: new Map() }
    const getCfg = () => cfgFor(S(), conf(nick) || b)
    if (swarm()) {
      m.raw = workerRunner({ nick, getCfg, dataDir, codeInfo })
      m.call = (name, ...a) => m.raw[name](...a)
      m.addJob = (kind, args, meta, deliver, say) => m.raw.addJob(kind, args, meta, { deliver, say })
      m.command = (text, asker) => m.raw.command(text, asker)
      // zajęcie od jednego wątku → do pozostałych (główny już je przyjął w workerRunner)
      m.raw.on('k', (msg) => { for (const o of T.members.values()) if (o !== m && o.raw.remote) o.raw.k(msg) })
    } else {
      m.raw = U.runAs(ctx, () => makeRunner(getCfg, nick))
      m.call = (name, ...a) => inCtx(m, () => m.raw[name](...a))
      m.addJob = (kind, args, meta, deliver, say) => inCtx(m, () => { const j = m.raw.c.brain.add(kind, args, meta); if (deliver) m.jobs.set(j.id, { deliver }); if (say) U.log(say) })
      m.command = (text, asker) => inCtx(m, () => { try { m.raw.c._asker = asker; m.raw.c.commands.handle(text) } finally { m.raw.c._asker = null } })
    }
    m.raw.on('log', (l) => send('log', `[${nick}] ${l}`))
    m.raw.on('chat', (c) => { if (c.self) send('chat', c) }) // co słyszy, pokazuje już główny bot
    m.raw.on('msa', (x) => send('msa', Object.assign({ bot: nick }, x)))
    m.raw.on('status', (s) => { T.status[lc(nick)] = slim(nick, s); push() })
    // co robi pomocnik (zdarzenia z jego kontekstu): koniec udziału w zbieraniu → zanieś Ci drewno
    if (!m.raw.remote) inCtx(m, () => U.bus.on('event', (ev) => onHelperEvent(m, ev))) // w wątku oddaje sam (team-worker)
    T.members.set(lc(nick), m)
    syncLocal()
    if (main.state === 'online') queue([m])
    return m
  }
  function remove (key) {
    const m = T.members.get(key); if (!m) return
    try { m.call('stop', 'usunięty z drużyny', { hold: false }) } catch (e) {}
    try { m.call('dispose') } catch (e) {}
    T.members.delete(key); delete T.status[key]
    syncLocal(); push()
  }
  function startOne (m) {
    if (!T.members.has(lc(m.nick)) || main.state !== 'online') return false
    if (m.raw.bot || m.raw.wanted) return false
    m.raw.lanWorld = main.lanWorld // LAN: ten sam świat, co główny
    m.call('start')
    return true
  }
  // KOLEJKA WEJŚĆ: po jednym, następny dopiero gdy poprzedni wszedł (albo po 30 s) i minęła przerwa – serwery
  // wyrzucają za zbyt szybkie łączenie („connection throttled”), a przy 20 botach to by się zdarzało ciągle
  const waiting = []; let busy = false
  function queue (ms) {
    for (const m of ms) if (!waiting.includes(m)) waiting.push(m)
    if (!busy) next()
  }
  async function next () {
    busy = true
    while (waiting.length && main.state === 'online') {
      const m = waiting.shift()
      await sleep(gap())
      if (!startOne(m)) continue
      const t0 = Date.now()
      while (swarm() && Date.now() - t0 < 30000 && T.members.has(lc(m.nick)) && m.raw.state !== 'online' && main.state === 'online') await sleep(500)
    }
    waiting.length = 0; busy = false
  }
  /** Dodaj/usuń boty po zmianie ustawień. */
  T.sync = () => {
    const want = new Map(list().map(b => [lc(b.username), b]))
    for (const k of [...T.members.keys()]) if (!want.has(k)) remove(k)
    for (const [k, b] of want) if (!T.members.has(k)) add(b)
    for (const m of T.members.values()) { try { if (m.raw.remote) m.raw.setCfg(); m.call('_prepare') } catch (e) {} }
    syncLocal(); push()
  }

  // ---------- za głównym: wchodzą, gdy on jest w grze; wychodzą razem z nim (co 5 s jeden – serwery nie lubią tłumu) ----------
  let lastState = main.state
  main.on('status', (s) => {
    if (s.state === lastState) return
    lastState = s.state; syncLocal()
    if (s.state === 'online') queue([...T.members.values()])
    else if (s.state === 'offline' || s.state === 'watching') for (const m of T.members.values()) if (m.raw.wanted || m.raw.bot) m.call('stop', 'główny bot wyszedł', { hold: false })
  })

  // ---------- współpraca „razem” ----------
  const helpers = () => [...T.members.values()].filter(m => ((conf(m.nick) || {}).mode || 'razem') === 'razem' && m.raw.c && m.raw.state === 'online')
  // zdarzenia głównego (ten moduł powstaje w jego kontekście, więc U.bus to jego szyna)
  U.bus.on('event', (ev) => {
    try {
      const hs = helpers(); if (!hs.length) return
      // zbieranie drewna na polecenie (nie własny pomysł bota): pomocnicy biorą część i przynoszą Ci ją
      if (ev.type === 'job_added' && ev.kind === 'collect' && ev.by !== 'bot' && ev.args) {
        const share = Math.max(4, Math.ceil((ev.args.count || 16) / (hs.length + 1)))
        for (const m of hs) m.addJob('collect', { count: share, species: ev.args.species }, { by: 'bot-local', for: ev.for, why: 'pomagam ' + mainNick() }, { item: 'LOG', what: 'drewno' }, `Pomagam ${mainNick()}: zbieram ${share} drewna.`)
      }
      // ruch i postój na polecenie właściciela – pomocnicy robią to samo
      if (ev.type === 'chat' && ev.owner && ev.handled && ev.how !== 'wszyscy' && MIRROR.test(String(ev.text || '').trim())) {
        for (const m of hs) m.command(ev.text, ev.player)
      }
    } catch (e) { U.log('drużyna: ' + e.message) }
  })
  function onHelperEvent (m, ev) {
    if (ev.type !== 'job_done') return
    const t = m.jobs.get(ev.id); if (!t) return
    m.jobs.delete(ev.id)
    if (ev.ok && t.deliver && m.raw.c) m.raw.c.brain.add('deliver', t.deliver, { by: 'bot-local', why: 'oddaję, co zebrałem' })
  }

  // ---------- stan dla okna ----------
  function slim (nick, s) {
    const c = conf(nick) || {}
    return { nick, mode: c.mode || 'razem', state: s.state, doing: s.doing || null, step: s.step || null, health: s.health, food: s.food, pos: s.pos || null, lastKick: s.lastKick || null }
  }
  let pushT = null
  function push () {
    clearTimeout(pushT)
    pushT = setTimeout(() => send('bots', { bots: [...T.members.values()].map(m => T.status[lc(m.nick)] || { nick: m.nick, mode: (conf(m.nick) || {}).mode || 'razem', state: m.raw.state }), friends: K.friendList() }), 150)
  }
  T.runners = () => [main, ...[...T.members.values()].map(m => m.raw.remote ? m.raw : new Proxy(m.raw, { get: (t, k) => typeof t[k] === 'function' ? (...a) => inCtx(m, () => t[k](...a)) : t[k] }))]
  T.limits = () => ({ swarm: swarm(), max: maxExtra(S().team) + 1, memGB: Math.round(os.totalmem() / 1073741824) })
  T.member = (nick) => T.members.get(lc(nick)) || null
  T.say = (nick, text) => { const m = T.member(nick); if (m) m.call('say', text) }
  T.summary = () => ({ bots: [...T.members.values()].map(m => T.status[lc(m.nick)] || { nick: m.nick, state: m.raw.state }), friends: K.friendList(), limits: T.limits() })
  T.onSuspend = () => { for (const m of T.members.values()) m.call('onSuspend') }
  T.onResume = () => { for (const m of T.members.values()) m.call('onResume') }
  T.dispose = () => { for (const k of [...T.members.keys()]) remove(k); K.setLocal([]); K.link(null) }
  // przełączenie drużyna ↔ rój: boty muszą powstać od nowa (w tym samym wątku albo w osobnych)
  let wasSwarm = swarm()
  const resync = T.sync
  T.sync = () => { if (swarm() !== wasSwarm) { wasSwarm = swarm(); for (const k of [...T.members.keys()]) remove(k) } resync() }
  T.sync()
  return T
}

module.exports = { createTeam, cfgFor, MIRROR, maxExtra }
