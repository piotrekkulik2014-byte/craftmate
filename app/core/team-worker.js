// 3.6.3 RÓJ: jeden dodatkowy bot w osobnym wątku (worker_threads). Przy kilkunastu botach jeden wątek nie nadąża
// z fizyką, ścieżkami i pakietami wszystkich naraz (stąd lagi przy kilku botach, #89) – tu każdy bot ma własny.
// Wątek trzyma zwykły BotRunner (ten sam co w drużynie), a z oknem i z resztą roju rozmawia tylko wiadomościami:
//   z aplikacji: call (metoda sterownika), cfg (nowe ustawienia), job (zadanie od drużyny), command (polecenie), k (kumple)
//   do aplikacji: ev (log/chat/msa/status), bus (koniec zadania), k (zajęte drzewa i rudy), ready
'use strict'
const { parentPort, workerData } = require('worker_threads')
const U = require('./v2/lib/util')
const K = require('./v2/lib/kumple')
const { BotRunner } = require('./runner')

const { nick, dataDir, codeInfo } = workerData
let cfg = workerData.cfg
const post = (m) => { try { parentPort.postMessage(m) } catch (e) {} }
const ctx = U.newContext(nick)
const deliver = new Map() // id zadania → co oddać właścicielowi po skończeniu (pomoc „razem”)

K.version = (codeInfo && codeInfo.version) || ''
K.link((m) => post({ t: 'k', m })) // zajęcia drzew i rud idą do reszty roju

const runner = U.runAs(ctx, () => new BotRunner(() => cfg, { dataDir, devMode: false, codeInfo, extra: nick }))
for (const ev of ['log', 'chat', 'msa', 'status']) runner.on(ev, (d) => post({ t: 'ev', ev, d }))
U.runAs(ctx, () => U.bus.on('event', (ev) => {
  if (ev.type !== 'job_done') return
  const d = deliver.get(ev.id); deliver.delete(ev.id)
  if (d && ev.ok && runner.c) runner.c.brain.add('deliver', d, { by: 'bot-local', why: 'oddaję, co zebrałem' })
  post({ t: 'bus', ev: { type: ev.type, id: ev.id, ok: ev.ok } })
}))

parentPort.on('message', (m) => U.runAs(ctx, () => {
  try {
    if (m.t === 'cfg') { cfg = m.cfg; return }
    if (m.t === 'k') { K.apply(m.m); return }
    if (m.t === 'set') { runner[m.key] = m.val; return }
    if (m.t === 'call') {
      const r = new Promise((resolve) => resolve(typeof runner[m.name] === 'function' ? runner[m.name](...(m.args || [])) : undefined))
      if (m.name === 'dispose') r.catch(() => {}).then(() => setTimeout(() => process.exit(0), 300))
      r.then((v) => { if (m.id) post({ t: 'res', id: m.id, v: safe(v) }) }, (e) => { if (m.id) post({ t: 'res', id: m.id, err: e.message }); else post({ t: 'ev', ev: 'log', d: m.name + ': ' + e.message }) })
      return
    }
    if (!runner.c || runner.state !== 'online') return
    if (m.t === 'job') {
      const j = runner.c.brain.add(m.kind, m.args, m.meta)
      if (m.deliver) deliver.set(j.id, m.deliver)
      U.log(m.say || `Pomagam: ${j.label}.`)
    }
    if (m.t === 'command') { try { runner.c._asker = m.asker; runner.c.commands.handle(m.text) } finally { runner.c._asker = null } }
  } catch (e) { post({ t: 'ev', ev: 'log', d: 'rój: ' + e.message }) }
}))
const safe = (v) => { try { return JSON.parse(JSON.stringify(v === undefined ? null : v)) } catch (e) { return null } }
post({ t: 'ready', botDir: U.runAs(ctx, () => U.BOTDIR) })
