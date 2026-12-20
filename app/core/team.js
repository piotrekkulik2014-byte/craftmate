// 3.5 DRUŻYNA: kilka botów w jednej aplikacji. Główny bot to ten z zakładki „Bot”; dodatkowe są w „Drużynie”.
//  • każdy dodatkowy bot działa w swoim kontekście (U.runAs) – własny dziennik (~/CraftmateBridge/boty/<nick>),
//    pamięć (swiaty/<świat>/boty/<nick>), połączenie i rdzeń; łączy się razem z głównym i wychodzi razem z nim
//  • ustawienia: „takie same dla wszystkich” (jak głównego, poza nickiem i kontem) albo osobne (AI i zachowanie)
//  • tryb „razem” (zależny): pomaga głównemu – bierze część zbierania drewna i oddaje Ci je, idzie za Tobą, gdy
//    główny idzie, staje, gdy staje; reaguje na swoje imię i „wszyscy …”
//  • tryb „osobno” (niezależny): robi swoje, słucha tylko poleceń ze swoim imieniem (albo „wszyscy …”)
'use strict'
const U = require('./v2/lib/util')
const K = require('./v2/lib/kumple')

const lc = (s) => String(s || '').toLowerCase()
const SECTIONS = ['ai', 'behavior']
// polecenia, które pomocnik „razem” powtarza za głównym (ruch i postój – nie budowa, żeby nie było dwóch domów)
const MIRROR = /^(chod[źz]|za mn[ąa]|przyjd[źz]|do mnie|czekaj|st[óo]j|stop|zosta[ńn]|id[źz] spa[ćc]|[śs]pij|r[óo]b swoje|wr[óo][ćc])(?![\p{L}\d])/iu

/** Ustawienia dodatkowego bota (wspólny serwer i właściciel; nick, konto i aliasy własne). */
function cfgFor (base, b) {
  const T = base.team || {}
  const out = Object.assign({}, base, { bot: Object.assign({}, base.bot, { username: b.username, auth: b.auth || 'offline', aliases: b.aliases || [] }) })
  if (T.sameSettings === false && b.settings) for (const k of SECTIONS) if (b.settings[k]) out[k] = Object.assign({}, base[k], b.settings[k])
  out.app = Object.assign({}, base.app, { autoJoin: false, webView: false })
  return out
}

function createTeam ({ S, main, makeRunner, send, stagger = 5000 }) {
  const T = { members: new Map(), status: {} }
  // tylko poprawne nicki, bez powtórek i najwyżej 4 dodatkowe (5 botów z jednej aplikacji)
  const list = () => { const seen = new Set([lc(S().bot.username)]); return ((S().team || {}).bots || []).filter(b => b && /^[A-Za-z0-9_]{3,16}$/.test(b.username || '') && b.enabled !== false && !seen.has(lc(b.username)) && seen.add(lc(b.username))).slice(0, 4) }
  const conf = (nick) => list().find(b => lc(b.username) === lc(nick))
  const mainNick = () => (main.bot && main.bot.username) || S().bot.username
  const syncLocal = () => K.setLocal([{ nick: mainNick(), leader: true, mode: 'razem' }, ...[...T.members.values()].map(m => ({ nick: m.nick, mode: (conf(m.nick) || {}).mode || 'razem' }))])
  const inCtx = (m, fn) => U.runAs(m.ctx, fn)

  function add (b) {
    const nick = b.username
    const ctx = U.newContext(nick)
    const m = { nick, ctx, jobs: new Map() }
    m.raw = U.runAs(ctx, () => makeRunner(() => cfgFor(S(), conf(nick) || b), nick))
    m.call = (name, ...a) => inCtx(m, () => m.raw[name](...a))
    m.raw.on('log', (l) => send('log', `[${nick}] ${l}`))
    m.raw.on('chat', (c) => { if (c.self) send('chat', c) }) // co słyszy, pokazuje już główny bot
    m.raw.on('msa', (x) => send('msa', Object.assign({ bot: nick }, x)))
    m.raw.on('status', (s) => { T.status[lc(nick)] = slim(nick, s); push() })
    // co robi pomocnik (zdarzenia z jego kontekstu): koniec udziału w zbieraniu → zanieś Ci drewno
    inCtx(m, () => U.bus.on('event', (ev) => onHelperEvent(m, ev)))
    T.members.set(lc(nick), m)
    syncLocal()
    if (main.state === 'online') setTimeout(() => startOne(m), stagger)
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
    if (!T.members.has(lc(m.nick)) || main.state !== 'online') return
    if (m.raw.bot || m.raw.wanted) return
    m.raw.lanWorld = main.lanWorld // LAN: ten sam świat, co główny
    m.call('start')
  }
  /** Dodaj/usuń boty po zmianie ustawień. */
  T.sync = () => {
    const want = new Map(list().map(b => [lc(b.username), b]))
    for (const k of [...T.members.keys()]) if (!want.has(k)) remove(k)
    for (const [k, b] of want) if (!T.members.has(k)) add(b)
    for (const m of T.members.values()) { try { m.call('_prepare') } catch (e) {} }
    syncLocal(); push()
  }

  // ---------- za głównym: wchodzą, gdy on jest w grze; wychodzą razem z nim (co 5 s jeden – serwery nie lubią tłumu) ----------
  let lastState = main.state
  main.on('status', (s) => {
    if (s.state === lastState) return
    lastState = s.state; syncLocal()
    if (s.state === 'online') [...T.members.values()].forEach((m, i) => setTimeout(() => startOne(m), stagger * (i + 1)))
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
        for (const m of hs) inCtx(m, () => {
          const j = m.raw.c.brain.add('collect', { count: share, species: ev.args.species }, { by: 'bot-local', for: ev.for, why: 'pomagam ' + mainNick() })
          m.jobs.set(j.id, { deliver: { item: 'LOG', what: 'drewno' } })
          U.log(`Pomagam ${mainNick()}: zbieram ${share} drewna.`)
        })
      }
      // ruch i postój na polecenie właściciela – pomocnicy robią to samo
      if (ev.type === 'chat' && ev.owner && ev.handled && ev.how !== 'wszyscy' && MIRROR.test(String(ev.text || '').trim())) {
        for (const m of hs) inCtx(m, () => { try { m.raw.c._asker = ev.player; m.raw.c.commands.handle(ev.text) } finally { m.raw.c._asker = null } })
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
  T.runners = () => [main, ...[...T.members.values()].map(m => new Proxy(m.raw, { get: (t, k) => typeof t[k] === 'function' ? (...a) => inCtx(m, () => t[k](...a)) : t[k] }))]
  T.member = (nick) => T.members.get(lc(nick)) || null
  T.say = (nick, text) => { const m = T.member(nick); if (m) m.call('say', text) }
  T.summary = () => ({ bots: [...T.members.values()].map(m => T.status[lc(m.nick)] || { nick: m.nick, state: m.raw.state }), friends: K.friendList() })
  T.onSuspend = () => { for (const m of T.members.values()) m.call('onSuspend') }
  T.onResume = () => { for (const m of T.members.values()) m.call('onResume') }
  T.dispose = () => { for (const k of [...T.members.keys()]) remove(k); K.setLocal([]) }
  T.sync()
  return T
}

module.exports = { createTeam, cfgFor, MIRROR }
