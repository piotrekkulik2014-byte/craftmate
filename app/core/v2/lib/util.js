// Wspólne narzędzia: ścieżki mostu, log, zdarzenia dla Claude'a, zapis plików, przerwania zadań.
'use strict'
const fs = require('fs')
const path = require('path')
const { Vec3 } = require('vec3')

const U = { Vec3 }

const { EventEmitter } = require('events')
const { AsyncLocalStorage, AsyncResource } = require('async_hooks')

/**
 * 3.5 KILKA BOTÓW W JEDNEJ APLIKACJI: każdy bot ma swój „kontekst” – ścieżki (dziennik, zdarzenia, pamięć), właściciela,
 * ustawienia i szynę zdarzeń. Główny bot używa kontekstu domyślnego (jak dotąd); dodatkowe działają w U.runAs(kontekst):
 * wszystko, co powstanie w środku (połączenie z serwerem, timery, obietnice), zostaje w tym kontekście, więc reszta
 * rdzenia (U.log, U.MEM, U.owner…) działa bez zmian i każdy bot pisze do swojego dziennika i pamięci.
 */
const ALS = new AsyncLocalStorage()
const mkState = (id) => { const bus = new EventEmitter(); bus.setMaxListeners(50); return { id, OWNER: { name: '', guess: null }, SETTINGS: () => ({}), bus, P: {} } }
const MAIN = mkState(null)
const cur = () => ALS.getStore() || MAIN
U.newContext = (id) => mkState(id)
U.runAs = (ctx, fn) => ALS.run(ctx, fn)
/** Funkcja, która zawsze wykona się w kontekście bota, który ją utworzył (np. wywołanie od innego bota z drużyny). */
U.bindToBot = (fn) => AsyncResource.bind(fn)
U.botId = () => cur().id
Object.defineProperty(U, 'bus', { get: () => cur().bus, enumerable: true }) // zdarzenia w procesie (aplikacja, „myśliciel”)
for (const k of ['BRIDGE', 'BOTDIR', 'INBOX', 'OUTBOX', 'EVENTS', 'STATUS', 'LOGF', 'MEM']) {
  Object.defineProperty(U, k, { get: () => cur().P[k], set: (v) => { cur().P[k] = v }, enumerable: true })
}

/**
 * dirs.bridge: folder mostu dla Claude'a z aplikacji (inbox/outbox/events, widok, zdjęcia) – ~/CraftmateBridge
 * dirs.memory: pamięć świata tego serwera (osobna dla każdego serwera)
 */
U.init = (bridge, dirs) => {
  dirs = dirs || {}
  U.BRIDGE = bridge
  U.BOTDIR = dirs.botdir || path.join(bridge, 'bot') // dodatkowe boty: ~/CraftmateBridge/boty/<nick>
  U.INBOX = path.join(U.BOTDIR, 'inbox')
  U.OUTBOX = path.join(U.BOTDIR, 'outbox')
  U.EVENTS = path.join(U.BOTDIR, 'events.jsonl')
  U.STATUS = path.join(U.BOTDIR, 'status.json')
  U.LOGF = path.join(U.BOTDIR, 'bot-log.txt')
  U.MEM = dirs.memory || path.join(bridge, 'pamiec')
  for (const d of [U.BOTDIR, U.INBOX, U.OUTBOX, U.MEM]) fs.mkdirSync(d, { recursive: true })
}

/** Właściciel bota (z ustawień aplikacji; gdy pusty – pierwszy gracz, którego bot zobaczył). */
U.setOwner = (name) => { cur().OWNER.name = String(name || '').trim() }
U.guessOwner = (name) => { if (!cur().OWNER.guess) cur().OWNER.guess = name }
U.owner = () => cur().OWNER.name || cur().OWNER.guess || 'właściciel'
// Starszy wybór wersji algorytmów zapisany na dysku nie wyłącza funkcji stabilnych.
const { experiments } = require('../../defaults').LAB
const experimentalFlags = new Set(experiments.map(({ id }) => id))
U.useSettings = (fn) => { if (typeof fn === 'function') cur().SETTINGS = fn }
U.flag = (name) => !experimentalFlags.has(name) || cur().SETTINGS()?.lab?.[name] === true
// blok jak w komendzie /setblock: 'oak_stairs[facing=north,half=bottom]' ↔ { name, state } (schematy, budowa komendami)
U.parseBlock = (str) => { const m = /^([a-z0-9_:]+)(?:\[(.*)\])?$/.exec(String(str).trim()); if (!m) return null; const state = {}; for (const kv of (m[2] || '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); if (k && v != null) state[k.trim()] = v.trim() } return { name: m[1].replace(/^minecraft:/, ''), state: Object.keys(state).length ? state : null } }
U.withState = (n, st) => st && Object.keys(st).length ? `${n}[${Object.entries(st).map(([k, v]) => k + '=' + v).join(',')}]` : n
U.isOwner = (name) => !!name && String(name).toLowerCase() === U.owner().toLowerCase()
/**
 * Czy zadanie może samo dać sobie zgodę (rozbiórka, schody w dół)? Tylko gdy zlecił je właściciel albo bot sam
 * (np. sprzątanie swoich bloków). Prośba innego gracza nigdy nie zdejmuje zabezpieczeń – także w środku zadania.
 */
/** Zadanie zlecone przez właściciela (on sam albo AI w jego imieniu) – nie własny pomysł bota. Komendy tylko wtedy. */
U.ownerOrder = (job) => !!job && job.by !== 'bot' && U.isOwner(job.for)
U.trusted = (job) => !job || job.by === 'bot' || U.isOwner(job.for)

U.readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { return null } }
U.writeJson = (f, obj, pretty) => {
  const tmp = f + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(obj, null, pretty ? 1 : 0))
  fs.renameSync(tmp, f)
}

U.log = (...a) => {
  const line = `[${new Date().toLocaleTimeString('pl-PL')}] ` + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')
  try { if (process.stdout.writable) console.log(line) } catch (e) {}
  U.bus.emit('log', line)
  if (!U.LOGF) return
  try {
    fs.appendFileSync(U.LOGF, line + '\n')
    if (Math.random() < 0.01 && fs.statSync(U.LOGF).size > 3e6) fs.renameSync(U.LOGF, U.LOGF + '.old')
  } catch (e) {}
}

let seq = Date.now() * 1000
/** Zdarzenie dla Claude'a (cb.py wait). */
U.emit = (type, data) => {
  if (!U.EVENTS) { U.bus.emit('event', Object.assign({ seq: ++seq, t: Date.now(), type, source: 'bot' }, data || {})); return }
  const ev = Object.assign({ seq: ++seq, t: Date.now(), type, source: 'bot' }, data || {})
  try { U.bus.emit('event', ev) } catch (e) { U.log('bus: ' + e.message) }
  try {
    fs.appendFileSync(U.EVENTS, JSON.stringify(ev) + '\n')
    if (Math.random() < 0.02 && fs.statSync(U.EVENTS).size > 2e6) fs.writeFileSync(U.EVENTS, '')
  } catch (e) { U.log('emit:', e.message) }
}

U.sleep = (ms) => new Promise(r => setTimeout(r, ms))
U.v = (a) => Array.isArray(a) ? new Vec3(a[0], a[1], a[2]) : (a && a.x != null ? new Vec3(a.x, a.y, a.z) : null)
U.arr = (p) => !p ? null : Array.isArray(p) ? [Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])] : [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)]
U.key = (p) => Array.isArray(p) ? p.join(',') : `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`
U.fmt = (p) => p ? U.arr(p).join(' ') : '?'
U.d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
U.hhmm = (t) => new Date(t || Date.now()).toTimeString().slice(0, 5)

/** Przerwanie zadania (wyprzedzenie przez ważniejszą rzecz albo „stop”). */
class Abort extends Error { constructor (why) { super(why || 'przerwane'); this.abort = true } }
U.Abort = Abort
/** Sygnał zadania: aborted + powód. */
U.signal = () => {
  const waiters = new Set()
  return {
    aborted: false, why: null,
    onAbort (fn) { waiters.add(fn); return () => waiters.delete(fn) },
    abort (why) {
      this.aborted = true
      this.why = why || 'przerwane'
      for (const fn of waiters) fn()
      waiters.clear()
    }
  }
}
U.check = (sig) => { if (sig && sig.aborted) throw new Abort(sig.why) }
/** Czekaj ms, ale przerwij od razu, gdy sygnał zostanie przerwany. */
U.wait = async (sig, ms) => {
  U.check(sig)
  if (ms <= 0) return
  if (!sig) return U.sleep(ms)
  if (sig.onAbort) {
    await new Promise(resolve => {
      const timer = setTimeout(finish, ms)
      const off = sig.onAbort(finish)
      function finish () { clearTimeout(timer); off(); resolve() }
    })
  } else {
    const end = Date.now() + ms
    while (!sig.aborted && Date.now() < end) await U.sleep(Math.min(100, end - Date.now()))
  }
  U.check(sig)
}
U.timeout = (p, ms, why) => {
  let timer
  const limit = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(why || 'za długo')), ms)
  })
  return Promise.race([p, limit]).finally(() => clearTimeout(timer))
}

// 3.5 TAK / NIE: jedno miejsce dla wszystkich pytań bota (zadania „na pewno?”, pytania AI, zwrot rzeczy).
// Wcześniej każde miejsce miało własne wyrażenie i „ok”, „jasne”, „spoko”, „tak!!”, „tak 👍”, „tak, dawaj” nie działały.
// Zwraca 'yes' | 'no' | null. „nie ma sprawy / problemu” = tak; samo „no” (po polsku „no, tak”) = tak, „no nie” = nie.
const YES_WORDS = '(tak|ta|jasne|pewnie|pewka|ok|okej|okey|oki|okk|dobra|dobrze|spoko|git|zgoda|potwierdzam|na pewno|mo[żz]e by[ćc]|jak najbardziej|oczywi[śs]cie|yes|yep|yeah|sure|ja|s[íi]|no|no tak|tak tak)'
const NO_WORDS = '(nie|no nie|nope|nah|anuluj|jednak nie|lepiej nie|nie r[óo]b|nie trzeba|nie dzi[ęe]ki|nie chc[ęe]|odpu[śs][ćc]|zostaw|no way|nein|non)'
const YES_RE = new RegExp('^' + YES_WORDS + '(?![\\p{L}\\d])', 'iu')
const NO_RE = new RegExp('^' + NO_WORDS + '(?![\\p{L}\\d])', 'iu')
U.yesNo = (text) => {
  const t = String(text || '').toLowerCase().replace(/[\p{Extended_Pictographic}\uFE0F]/gu, ' ').replace(/[.!?,;:…"'„”]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t || t.split(' ').length > 6) return null // dłuższe zdanie to nie odpowiedź „tak/nie”, tylko polecenie albo rozmowa
  if (/^nie ma (sprawy|problemu)|^czemu nie/.test(t)) return 'yes'
  if (NO_RE.test(t)) return 'no'
  if (YES_RE.test(t)) return 'yes'
  // 3.6.1: „rób”, „zrób”, „dawaj”, „chcę” to „tak” tylko same (albo z „to/go/śmiało”) – „zrób kopalnię” to polecenie, nie odpowiedź
  if (/^(r[óo]b|zr[óo]b|dawaj|chc[ęe])( (to|go|[śs]mia[łl]o|tak))?$/.test(t)) return 'yes'
  return null
}

// odmiana i nazwy
U.plural = (n, one, few, many) => n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? few : many

module.exports = U
