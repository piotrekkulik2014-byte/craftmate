'use strict'
// STEROWNIK BOTA dla aplikacji (zastępuje bot.js + Craftmate.bat ze starego projektu).
// Łączy z serwerem (IP albo domena, offline albo konto Microsoft), składa rdzeń v2 (core.js), obsługuje folder-most
// dla Claude'a z aplikacji i wbudowanego myśliciela (Ollama/API). W trybie „auto” sam dołącza, gdy właściciel
// wejdzie na serwer, i wychodzi minutę po nim.
require('./v2/lib/patches') // poprawki bibliotek – PRZED mineflayerem
const EventEmitter = require('events')
const path = require('path')
const fs = require('fs')
const U = require('./v2/lib/util')
const { parseChat } = require('./v2/lib/chat')
const { createStore, migrateV1 } = require('./v2/lib/store')
const bridge = require('./bridge')
const { Thinker } = require('./thinker')
const models = require('./models')
const lan = require('./lan')
const VIEW = [0, 32, 24, 20, 16, 12, 10, 8, 6, 4] // zasięg widzenia bota w chunkach; 0 = jak serwer (ustawienie „Zasięg widzenia bota”)

const OWNER_GONE_MS = 60000
/** powód wyrzucenia po ludzku (żeby było wiadomo, co naprawiać) */
/**
 * 3.5: co zrobić po wyrzuceniu, żeby nie wracało (znane przyczyny):
 *  • to samo konto gdzie indziej / ban / whitelist – NIE łącz w kółko (wyrzucałby gracza na tym koncie albo bił w ścianę)
 *  • bezczynność – bot co jakiś czas lekko się rusza, gdy stoi
 *  • spam – wolniejszy czat
 */
function kickRemedy (text) {
  const t = String(text)
  if (/duplicate_login|logged in from another location/i.test(t)) return { stop: true, say: 'nie łączę się sam ponownie – ktoś gra na koncie bota; kliknij „Dołącz”, gdy konto będzie wolne' }
  if (/banned|whitelist|not white-listed/i.test(t)) return { stop: true, say: 'nie łączę się sam ponownie – dodaj bota do whitelisty (albo zdejmij bana) i kliknij „Dołącz”' }
  if (/idling|idle/i.test(t)) return { antiIdle: true, say: 'wracam i co kilka minut lekko się ruszam, gdy stoję' }
  if (/disconnect\.spam|spamming/i.test(t)) return { slowChat: true, say: 'wracam i przez 2 min piszę wolniej' }
  return null
}
function explainKick (text) {
  const t = String(text)
  const R = [
    [/disconnect\.timeout|timed out/i, 'serwer nie dostał odpowiedzi od bota na czas – aplikacja była zajęta albo internet się zaciął'],
    [/chat_validation|chat validation/i, 'serwer odrzucił podpis wiadomości czatu (za szybko albo po komendzie) – czat zwalnia na 2 min'],
    [/disconnect\.spam|spamming/i, 'za dużo wiadomości lub komend naraz (ochrona przed spamem)'],
    [/idling|idle/i, 'bot za długo stał bez ruchu (serwer wyrzuca nieaktywnych)'],
    [/duplicate_login|logged in from another location/i, 'ktoś wszedł na serwer na tym samym koncie co bot'],
    [/server_shutdown|server closed|restart/i, 'serwer się wyłączył albo restartuje'],
    [/flying/i, 'serwer uznał ruch bota za latanie (allow-flight=false)'],
    [/banned|whitelist|not white-listed/i, 'bot nie ma wstępu na serwer (whitelist albo ban)']
  ]
  const hit = R.find(([re]) => re.test(t))
  return hit ? hit[1] : ''
}

async function pingServer (host, port) {
  try {
    const r = await require('minecraft-protocol').ping({ host, port, closeTimeout: 4000 })
    const names = (r.players && r.players.sample ? r.players.sample : []).map(p => p.name)
    const motd = typeof r.description === 'string' ? r.description : (r.description && (r.description.text || '')) || ''
    return { online: true, version: r.version && r.version.name, protocol: r.version && r.version.protocol, players: names, count: r.players ? r.players.online : names.length, max: r.players ? r.players.max : 0, motd }
  } catch (e) {
    return { online: false, error: e.code === 'ECONNREFUSED' ? 'serwer nie odpowiada' : e.message }
  }
}

/** Pamięć świata osobno dla każdego serwera (adres + port); świat LAN po nazwie (port LAN jest losowy). */
// 3.4.1 (#73): wersja Minecrafta, w której bot nie umie grać (np. świat z 26.4.1, bot zna do 26.1.2). Biblioteka sama
// tylko rzucała „Unsupported protocol version '779'”, wisiała 30 s i aplikacja łączyła w kółko. Sprawdzamy przed wejściem.
function versionProblem (s) {
  const p = Number(s && s.protocol); if (!p) return null
  try {
    const mcd = require('minecraft-data'); const V = require('mineflayer/lib/version')
    const name = (v) => { const l = (mcd.postNettyVersionsByProtocolVersion.pc[v.version] || []).map(x => x.minecraftVersion).filter(x => !/-|w/.test(x)); return l[0] || v.minecraftVersion }
    const hi = mcd.versionsByMinecraftVersion.pc[V.latestSupportedVersion]; const lo = mcd.versionsByMinecraftVersion.pc[V.oldestSupportedVersion]
    if (!hi || !lo) return null
    const known = (mcd.postNettyVersionsByProtocolVersion.pc[p] || [])[0]
    const ver = String(s.version || (known && known.minecraftVersion) || '?').replace(/^\D+/, '') || '?'
    if (p > hi.version) return `Ten świat jest w Minecraft ${ver}, a bot umie grać najwyżej w ${name(hi)}. Otwórz świat w ${name(hi)} (launcher → Instalacje → Nowa instalacja) i kliknij „Dołącz”.`
    if (p < lo.version) return `Ten świat jest w Minecraft ${ver}, a bot umie grać od wersji ${name(lo)}.`
  } catch (e) {}
  return null
}

const worldKey = (s, lanWorld) => (lanWorld ? 'lan_' + lanWorld.motd : String(s.host || 'serwer') + '_' + (Number(s.port) || 25565)).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9._]+/g, '-').replace(/^-+|-+$/g, '')

class BotRunner extends EventEmitter {
  constructor (getCfg, opts = {}) {
    super()
    this.getCfg = getCfg
    this.dataDir = opts.dataDir || process.env.CRAFTMATE_DATA || process.env.CLAUDE_BOT_DATA /* powłoka sprzed 3.5 przy aktualizacji poprawką */ || path.join(__dirname, 'data')
    this.devMode = !!opts.devMode
    this._ping = pingServer // test podmienia
    this.codeInfo = opts.codeInfo || null // wersja i skąd kod (paczka / poprawka / tryb dewelopera)
    // 3.5: dodatkowy bot z drużyny – własna pamięć (swiaty/<świat>/boty/<nick>) i dziennik (~/CraftmateBridge/boty/<nick>)
    this.extra = opts.extra || null
    this.bot = null
    this.c = null
    this.store = null
    this.wanted = false
    this.auto = false
    this.state = 'offline'
    this.reconnectDelay = 5000
    this.flags = { sleepTonight: false }
    this._onLog = (l) => this.emit('log', l)
    U.bus.on('log', this._onLog)
    this._onEvent = (ev) => this._event(ev)
    U.bus.on('event', this._onEvent)
    this._statusTimer = setInterval(() => this._emitStatus(), 2000)
    this._prepare()
  }

  _memDir (key) { const d = path.join(this.dataDir, 'swiaty', key); return this.extra ? path.join(d, 'boty', this.extra.replace(/[^\w-]/g, '_')) : d }
  // folder-most i pamięć tego serwera (przed połączeniem, żeby lista zadań działała też offline)
  _prepare () {
    const cfg = this.getCfg()
    const bdir = bridge.ensure(cfg.ai)
    const key = worldKey(cfg.server, cfg.server.lan ? this.lanWorld : null)
    // 3.4.1 (#46): świat rozpoznany pod starym adresem – adres się nie zmienił, więc zostajemy przy jego pamięci
    if (this.store && (this._worldKey === key || this._adoptedFrom === key)) return
    if (this.store) this.store.stop()
    this._adoptedFrom = null
    const mem = this._memDir(key)
    U.init(bdir, { memory: mem, botdir: this.extra ? path.join(bdir, 'boty', this.extra) : null })
    this.botDir = U.BOTDIR
    U.setOwner(cfg.bot.owner)
    this.store = createStore(U.MEM)
    this._worldKey = key
  }

  /**
   * PAMIĘĆ ŚWIATA PO ODCISKU, NIE PO ADRESIE. Wcześniej klucz pamięci = adres serwera, więc po przeniesieniu
   * serwera (LAN → Linux, inny adres/port, duckdns zamiast IP) bot „zapominał” domy, skrzynie i bloki robocze –
   * i stawiał nowy dom zamiast poprawiać stary. Teraz: ten sam świat (ten sam skrót ziarna) = ta sama pamięć.
   */
  _adoptWorld () {
    if (!this._seed) return
    const root = path.join(this.dataDir, 'swiaty'); const idxFile = path.join(root, '_odciski.json')
    let idx = {}; try { idx = JSON.parse(fs.readFileSync(idxFile, 'utf8')) } catch (e) {}
    const known = idx[this._seed]
    const has = (k) => { try { return fs.readdirSync(path.join(root, k)).some(f => /^budowle|^miejsca|^zmiany/.test(f)) } catch (e) { return false } }
    if (known && known !== this._worldKey && has(known)) {
      U.log(`Rozpoznaję ten sam świat pod innym adresem – wczytuję jego pamięć (${known}).`)
      if (this.store) this.store.stop()
      this._adoptedFrom = this._worldKey // klucz z adresu, pod którym bot gra – _prepare nie przełącza już na pustą pamięć
      U.init(U.BRIDGE, { memory: this._memDir(known), botdir: this.extra ? U.BOTDIR : null })
      U.setOwner(this.getCfg().bot.owner)
      this.store = createStore(U.MEM)
      this._worldKey = known
      return
    }
    if (this.extra) return // dodatkowy bot: odciski prowadzi główny
    // pierwszy raz z odciskiem, a tu pusto: może to świat, który bot zna spod starego adresu? Sprawdź na żywo –
    // drzwi zapamiętanych domów w pobliżu muszą naprawdę stać tam, gdzie były.
    if (!known && !has(this._worldKey) && this.bot && this.bot.entity) {
      const bot = this.bot; const me = bot.entity.position
      let best = null
      for (const k of (() => { try { return fs.readdirSync(root) } catch (e) { return [] } })()) {
        if (k === this._worldKey || k.startsWith('_') || Object.values(idx).includes(k)) continue
        let B = null; try { B = JSON.parse(fs.readFileSync(path.join(root, k, 'budowle.json'), 'utf8')) } catch (e) { continue }
        let hit = 0, miss = 0
        for (const b of (B.list || [])) for (const d of (b.doors || [])) {
          const p = d.pos || d; if (!Array.isArray(p) || Math.hypot(p[0] - me.x, p[2] - me.z) > 96) continue
          const bl = bot.blockAt(new (require('vec3').Vec3)(p[0], p[1], p[2])); if (!bl) continue
          if (/_door$/.test(bl.name)) hit++; else miss++
        }
        if (hit >= 1 && hit > miss && (!best || hit > best.hit)) best = { k, hit }
      }
      if (best) { idx[this._seed] = best.k; try { fs.writeFileSync(idxFile, JSON.stringify(idx, null, 1)) } catch (e) {} return this._adoptWorld() }
    }
    if (!known || !has(known)) { idx[this._seed] = this._worldKey; try { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(idxFile, JSON.stringify(idx, null, 1)) } catch (e) {} }
  }

  _setState (s) { this.state = s; this._emitStatus() }

  _event (ev) {
    if (ev.type === 'bot_say') this.emit('chat', { username: this.bot ? this.bot.username : 'bot', message: (ev.to ? '→ ' + ev.to + ': ' : '') + ev.text, self: true })
  }

  status () {
    const c = this.c; const b = this.bot
    const cfg = this.getCfg()
    const st = bridge.status(cfg.ai)
    const todo = this.store ? this.store.get('todo', () => ({ list: [], next: 1 })).list : []
    const info = {
      state: this.state, auto: this.auto, world: this._worldKey, todo, lastKick: this.lastKick || null,
      mind: Object.assign({ provider: cfg.ai.provider, claudeListening: st.listening, thinker: Thinker.activeFor(cfg.ai), thinking: !!(this.thinker && this.thinker.busy) }, this._modelState(cfg.ai)),
      dev: this.devMode, code: this.codeInfo, lab: cfg.lab || {}, view: this.viewInfo(),
      learned: this.store ? (this.store.get('umiejetnosci', () => ({ list: [] })).list || []).slice().sort((a, b) => (b.uses - a.uses) || (b.t - a.t)).slice(0, 6).map(x => ({ goal: x.goal, uses: x.uses || 1 })) : [],
      // 3.6.14: Instinct++ – ile próśb zna i ile robi już sam, bez modelu
      instinct: (() => { const m = this.store ? (this.store.get('instynkt', () => ({ map: {} })).map || {}) : {}; const a = Object.values(m); return { known: a.length, ready: a.filter(e => e.ok >= 2 && e.ok / (e.ok + e.fail) >= 0.75).length } })(),
      lessons: this.store ? (this.store.get('lekcje', () => ({ list: [] })).list || []).slice(-6).reverse().map(x => ({ what: x.what, why: x.why, n: x.n || 1 })) : []
    }
    if (c && b && b.entity && this.state === 'online') {
      const brief = c.brain.brief()
      const P = c.world.places()
      Object.assign(info, {
        performance: c.prof?.read(),
        pos: U.fmt(b.entity.position), health: Math.round(b.health || 0), food: Math.round(b.food || 0),
        doing: brief.doing, step: brief.step, paused: brief.paused, job: brief.job, queue: brief.queue, lastFail: brief.last_fail, channels: brief.channels,
        players: Object.keys(b.players), owner: c.ownerName(),
        places: { base: P.base, beds: P.beds, named: Object.keys(P.named || {}), chests: Object.keys(P.chests || {}).length, farm: P.farm || null },
        buildings: c.world.buildings().map(x => ({ id: x.id, name: x.name, owner: x.owner, status: x.status })).slice(0, 12),
        plugins: c.hot ? c.hot.list().map(p => p.name) : [],
        stage: c.gameStage ? (() => { try { const g = c.gameStage(); return { day: g.day, behind: g.behind, missing: g.missing, text: g.text } } catch (e) { return null } })() : null
      })
    }
    return info
  }

  /** Czy wybrany model naprawdę odpowie (Ollama włączona, model pobrany) – sprawdzane co 20 s i po zmianie ustawień. */
  _modelState (ai) {
    if (ai.enabled === false) return { ready: false, readyWhy: '' }
    const eff = Thinker.effective(ai) || {}
    const key = [eff.provider, eff.model, eff.ollamaUrl].join('|')
    const m = this._model || (this._model = {})
    if (m.key !== key || Date.now() - (m.t || 0) > 20000) {
      if (!m.busy) { m.busy = true; m.t = Date.now(); const k = key; models.ready(eff).then(r => { m.key = k; m.ok = r.ok; m.why = r.why || '' }).catch(() => {}).finally(() => { m.busy = false }) }
    }
    return m.key === key ? { ready: m.ok !== false, readyWhy: m.why || '' } : { ready: null, readyWhy: '' }
  }

  _emitStatus () { try { const info = this.status(); const key = JSON.stringify(info); if (key !== this._lastStatus) { this._lastStatus = key; this.emit('status', info) } } catch (e) { this.emit('log', 'status: ' + e.message) } }

  // ---------- ręcznie ----------
  start () { this.wanted = true; this._hold = false; if (!this.bot) this._connectSmart() }

  /** Tryb LAN: znajdź otwarty świat (port zmienia się przy każdym otwarciu), potem połącz. */
  async _connectSmart () {
    const cfg = this.getCfg()
    if (!cfg.server.lan) return this._connect()
    this._setState('connecting')
    const w = lan.pick(await lan.scan(3500), cfg.bot.owner)
    if (this.bot || !this.wanted) return // w czasie szukania połączył się już ktoś inny (auto) albo kliknięto „Zatrzymaj”
    if (!w) { U.log('Nie widzę otwartego świata LAN. W grze: Esc → Otwórz w sieci LAN. Gra na innym komputerze? Zezwól Craftmate na „Sieć lokalna” (Ustawienia systemowe → Prywatność i ochrona).'); this.wanted = false; this._setState(this.auto ? 'watching' : 'offline'); return }
    this.lanWorld = w
    U.log(`Świat LAN: ${w.motd} (${w.host}:${w.port})`)
    this._connect()
  }

  scanLan () { return lan.scan(3500) }

  // 3.4.0 (#22): rozłączenia „client timed out” / keepAliveError z dzienników Jasia to dokładnie chwile, gdy Mac
  // budził się ze snu (zamknięta klapa, uśpienie po bezczynności). Gdy Mac śpi, bot nie odpowiada serwerowi.
  // Aplikacja nie daje Macowi usnąć z bezczynności, gdy bot gra (app.js), a po wybudzeniu od razu łączy od nowa.
  onSuspend () {
    this._sleptAt = Date.now()
    if (this.bot) U.log('Mac zasypia – bot nie gra, gdy Mac śpi (zamknięta klapa też usypia Maca).')
  }
  onResume () {
    const slept = this._sleptAt ? Date.now() - this._sleptAt : 0
    this._resumeAt = Date.now(); this._sleptAt = null
    this.reconnectDelay = 5000
    if (!this.bot || slept < 15000) return
    U.log(`Mac się obudził po ${Math.round(slept / 60000) || '<1'} min – łączę od nowa.`)
    this.reconnectDelay = 1000
    try { this.bot._client.end('mac spał') } catch (e) { try { this.bot.end('mac spał') } catch (e2) {} }
  }
  // 3.4.0 (#29): ręczne „Zatrzymaj” (i koniec od rdzenia) wstrzymuje auto-dołączanie, dopóki właściciel nie wyjdzie
  // z serwera (świat LAN się nie zamknie) albo nie kliknie „Dołącz” – wcześniej bot wracał po 10 s
  stop (reason = 'zatrzymano', o = {}) {
    if (o.hold !== false && this.auto && (this.bot || this.state === 'connecting')) { this._hold = true; U.log('Zatrzymany – sam nie dołączę, dopóki nie wyjdziesz z gry albo nie klikniesz „Dołącz”.') }
    this.wanted = false
    clearTimeout(this._ownerGoneTimer)
    this._disconnect(reason)
    this._setState(this.auto ? 'watching' : 'offline')
  }
  restart () { this.stop('restart', { hold: false }); setTimeout(() => this.start(), 1500) }
  say (text) { if (this.c && text) this.c.chat.say(text, { raw: true, public: true }) }

  // ---------- lista zadań (ta sama, co „dodaj do listy: …” w grze) ----------
  _todo () { this._prepare(); return this.store.get('todo', () => ({ list: [], next: 1 })) }
  addTask (text) { const t = this._todo(); const it = { id: t.next++, text: String(text).trim(), t: Date.now() }; t.list.push(it); this.store.mark('todo'); this._emitStatus(); return it }
  /**
   * PORZĄDKI RĘCZNE w pamięci TEGO świata (przycisk w aplikacji, po „na pewno?”). Działa też, gdy bot jest offline.
   * Czyścimy obiekty w miejscu (nie podmieniamy), bo moduły bota trzymają do nich odwołania.
   */
  wipe (what) {
    this._prepare()
    const GROUPS = {
      jobs: ['zadania'], todo: ['todo'], lessons: ['lekcje'], skills: ['umiejetnosci'], chat: ['rozmowa'], knowledge: ['wiedza'],
      world: ['budowle', 'miejsca', 'szlaki', 'zmiany', 'znane', 'zdobycze', 'style']
    }
    const names = what === 'all' ? [].concat(...Object.values(GROUPS)) : GROUPS[what]
    if (!names) return { ok: false, error: 'nieznane: ' + what }
    let cancelled = []
    if ((what === 'jobs' || what === 'all') && this.c && this.c.brain) {
      try { cancelled = this.c.brain.cancel('all', 'porzucone ręcznie w aplikacji') } catch (e) {}
      try { this.c.bot.pathfinder && this.c.bot.pathfinder.stop() } catch (e) {}
    }
    const isPos = (v) => Array.isArray(v) && v.length === 3 && v.every(x => typeof x === 'number')
    const clear = (o) => { // listy → puste, pozycje i mapy → bez wpisów, liczniki (next) zostają
      for (const k of Object.keys(o || {})) {
        const v = o[k]
        if (isPos(v)) delete o[k]
        else if (Array.isArray(v)) v.length = 0
        else if (v && typeof v === 'object') for (const kk of Object.keys(v)) delete v[kk]
      }
    }
    for (const n of names) { clear(this.store.get(n, () => ({}))); this.store.mark(n) }
    if (what === 'lessons' || what === 'all') { try { fs.rmSync(path.join(U.MEM, 'nauka', 'decyzje.jsonl'), { force: true }) } catch (e) {} }
    try { this.store.flush() } catch (e) {}
    U.log('Porządki: wyczyszczono ' + names.join(', ') + (cancelled.length ? ' (porzucone: ' + cancelled.join(', ') + ')' : ''))
    this._emitStatus()
    return { ok: true, cancelled: cancelled.length }
  }
  removeTask (id) { const t = this._todo(); t.list = t.list.filter(x => x.id !== id); this.store.mark('todo'); this._emitStatus() }
  runTaskNow (id) {
    const t = this._todo(); const it = t.list.find(x => x.id === id)
    if (!it) return { ok: false, error: 'nie ma takiego zadania' }
    if (!this.c || this.state !== 'online') return { ok: false, error: 'bot nie jest w grze' }
    this.c._asker = this.c.ownerName()
    const r = this.c.commands.handle(it.text)
    this.c._asker = null
    if (r.handled) { this.removeTask(id); return { ok: true } }
    U.emit('todo', { item: it, all: t.list })
    return { ok: true, thinking: true }
  }

  // ---------- panel: autotest i widok ----------
  async selfTest () { if (!this.c) return { ok: false, summary: 'bot nie jest w grze' }; return this.c.selfTest() }
  view (mode = 'top', at = 'bot', r) {
    const v = this.c && this.c.hot && this.c.hot.plugin('widok')
    if (!v || !v.render) return { ok: false, error: 'bot nie jest w grze' }
    const dir = path.join(U.BRIDGE, 'widok')
    const file = 'panel-' + mode + '.png'
    const out = v.render({ at, mode, r: r || (mode === 'top' ? 32 : 16), dir, file })
    return { ok: true, file: path.join(dir, file), info: out }
  }

  // ---------- automat ----------
  setAuto (on) {
    this.auto = on
    clearInterval(this._watchTimer)
    if (on) {
      this._watchTimer = setInterval(() => this._watch(), 10000)
      this._watch()
      // 3.4.1 (#53): w trakcie odliczania do ponownego łączenia stan zostaje „connecting”
      if (!this.bot && /^(offline|watching)$/.test(this.state || 'offline')) this._setState('watching')
    } else if (!this.bot && this.state === 'watching') this._setState('offline')
  }

  async _watch () {
    if (this.bot || !this.auto || this._watching) return
    this._watching = true
    try { await this._watchOnce() } finally { this._watching = false }
  }

  async _watchOnce () {
    const cfg = this.getCfg()
    if (cfg.server.lan) { // LAN: świat widać tylko, gdy właściciel go otworzy
      const w = lan.pick(await lan.scan(2500), cfg.bot.owner)
      this.emit('server', w ? { online: true, lan: true, motd: w.motd, version: 'LAN', players: [], count: 1, max: 8 } : { online: false, lan: true, error: 'nie widzę otwartego świata LAN' })
      if (!w) this._hold = false // świat zamknięty – następne otwarcie to nowa gra, bot może dołączyć
      if (w && !this.bot && this.auto && !this._hold && this.state !== 'connecting') { this.lanWorld = w; this.wanted = true; U.log(`Świat LAN otwarty (${w.motd}) – dołączam.`); this._connect() }
      return
    }
    if (!cfg.server.host) return
    const s = await this._ping(cfg.server.host, cfg.server.port)
    this.emit('server', s)
    const lc = (x) => String(x || '').toLowerCase() // 3.4.1 (#69): nick właściciela bez względu na wielkość liter
    const ownerOn = s.online && cfg.bot.owner && s.players.some(p => lc(p) === lc(cfg.bot.owner))
    if (!ownerOn) this._hold = false // właściciel wyszedł – przy następnym wejściu bot znowu dołączy
    if (ownerOn && !this.bot && this.auto && !this._hold && this.state !== 'connecting') {
      U.log(`${cfg.bot.owner} jest na serwerze – dołączam.`)
      this.wanted = true
      this._connect()
    }
  }

  // ---------- połączenie ----------
  // Zasięg widzenia (chunki wokół bota): mniej = mniej RAM i CPU przy chodzeniu, ale radar widzi bliżej. Serwer i tak
  // nie wyśle więcej, niż sam ma ustawione. Zmiana w ustawieniach działa od razu, bez ponownego łączenia.
  // 3.3.2: gdy serwer pozwala na mniej (np. ustawione 20, serwer 16), bot bierze zasięg serwera – nie prosi o więcej,
  // niż dostanie, a okno pokazuje prawdziwą liczbę. „Jak serwer” (0) = zawsze tyle, ile serwer.
  _chosenView () { const v = Number(this.getCfg().server.viewDistance); return VIEW.includes(v) ? v : 12 }
  _view () {
    const want = this._chosenView(); const srv = this._serverView
    if (!srv) return want || 32 // przed wejściem: serwer i tak nie wyśle więcej, niż sam ma
    return want ? Math.min(want, srv) : srv
  }
  viewInfo () { return { chosen: this._chosenView(), server: this._serverView || null, used: this._serverView ? this._view() : null } }
  applyView () {
    const bot = this.bot
    if (bot && bot.entity && typeof bot.setSettings === 'function' && bot.settings && bot.settings.viewDistance !== this._view()) {
      const v = this._view(); const capped = this._serverView && this._chosenView() > this._serverView
      try { bot.setSettings({ viewDistance: v }); U.log(`Zasięg widzenia: ${v} ${v % 10 >= 2 && v % 10 <= 4 && (v < 12 || v > 14) ? 'chunki' : 'chunków'}` + (capped ? ` (serwer pozwala na ${this._serverView}).` : '.')) } catch (e) {}
    }
  }

  _connect () {
    if (this.bot || this._checking) return // już połączony (auto i „Dołącz” naraz) – drugi bot wyrzuciłby pierwszego (duplicate_login)
    const cfg = this.getCfg()
    this._prepare()
    this._setState('connecting')
    const target = cfg.server.lan && this.lanWorld ? { host: this.lanWorld.host, port: this.lanWorld.port } : { host: cfg.server.host, port: Number(cfg.server.port) || 25565 }
    if (!target.host) { U.log('Nie ustawiono adresu serwera.'); this.wanted = false; this._setState('offline'); return }
    U.log(`Łączę z ${target.host}:${target.port} jako ${cfg.bot.username}…`)
    // 3.4.1 (#73): najpierw pytamy serwer o wersję – bez sensu wchodzić do świata, w którym bot nie umie grać
    if (!cfg.server.version || cfg.server.version === 'auto') {
      this._checking = true
      Promise.resolve(this._ping(target.host, target.port)).catch(() => null).then((s) => {
        this._checking = false
        if (this.bot || !this.wanted) return // w międzyczasie „Zatrzymaj” albo inne połączenie
        const bad = s && s.online && versionProblem(s)
        if (bad) return this._wrongVersion(bad)
        this._createBot(cfg, target)
      })
      return
    }
    this._createBot(cfg, target)
  }

  /** Świat w wersji, w której bot nie gra: jedna jasna wiadomość, bez łączenia w kółko. */
  _wrongVersion (why) {
    U.log(why); this.lastKick = { t: Date.now(), reason: 'wersja', why }
    this.wanted = false
    if (this.auto) this._hold = true // auto nie próbuje co chwilę – dopiero po zamknięciu świata albo „Dołącz”
    this._setState(this.auto ? 'watching' : 'offline')
  }

  _createBot (cfg, target) {
    const microsoft = cfg.bot.auth === 'microsoft'
    const bot = require('mineflayer').createBot({
      host: target.host,
      port: target.port,
      username: cfg.bot.username,
      version: !cfg.server.version || cfg.server.version === 'auto' ? false : cfg.server.version,
      auth: microsoft ? 'microsoft' : 'offline',
      profilesFolder: path.join(this.dataDir, 'konta'),
      onMsaCode: (data) => {
        U.log(`Zaloguj konto bota: wejdź na ${data.verification_uri} i wpisz kod ${data.user_code}`)
        this.emit('msa', { code: data.user_code, url: data.verification_uri })
      },
      checkTimeoutInterval: 60000,
      viewDistance: this._view(),
      logErrors: false
    })
    this.bot = bot
    // „odcisk” świata z pakietu logowania (skrót ziarna) – ten sam świat pod innym adresem = ta sama pamięć
    this._seed = null
    this._serverView = null
    bot._client.on('login', (pk) => { if (pk.viewDistance > 0) this._serverView = pk.viewDistance })
    bot._client.on('update_view_distance', (pk) => { if (pk.viewDistance > 0) { this._serverView = pk.viewDistance; this.applyView() } })
    bot._client.on('login', (pk) => { const s = pk.hashedSeed != null ? pk.hashedSeed : pk.worldState && pk.worldState.hashedSeed; if (s != null) this._seed = Array.isArray(s) ? s.join('_') : String(s) })
    bot.loadPlugin(require('mineflayer-pathfinder').pathfinder)
    bot.loadPlugin(require('mineflayer-armor-manager'))

    bot.once('spawn', () => {
      try { this._onSpawn(bot) } catch (e) { U.log('start: ' + (e.stack || e.message)) }
      // 3.6.7: skin AI (albo wgrany plik) na koncie bota Microsoft – Ustawienia → Bot → Skin
      require('./skin').apply({ cfg: this.getCfg(), client: bot._client, dataDir: this.dataDir }).then((m) => { if (m) U.log(m) }, (e) => U.log('Skin: ' + e.message))
      this.applyView() // zasięg serwera już znany
    })
    bot.on('playerLeft', (p) => {
      const owner = this.getCfg().bot.owner
      if (!this.auto || !owner || String(p.username).toLowerCase() !== owner.toLowerCase()) return
      clearTimeout(this._ownerGoneTimer)
      this._ownerGoneTimer = setTimeout(() => {
        if (!Object.keys(bot.players).some(n => n.toLowerCase() === owner.toLowerCase())) { U.log('Właściciel wyszedł – wychodzę.'); this.wanted = false; this._disconnect('właściciel wyszedł') }
      }, OWNER_GONE_MS)
    })
    bot.on('playerJoined', (p) => { if (String(p.username).toLowerCase() === String(this.getCfg().bot.owner || '').toLowerCase()) clearTimeout(this._ownerGoneTimer) })
    bot.on('chat', (username, message) => { if (username !== bot.username) this.emit('chat', { username, message }) })
    bot.on('whisper', (username, message) => this.emit('chat', { username, message: '(szept) ' + message }))
    bot.on('kicked', (reason) => {
      const text = typeof reason === 'string' ? reason : JSON.stringify(reason)
      U.log('Wyrzucony: ' + text); U.emit('bot_kicked', { reason: text })
      const why = explainKick(text); if (why) U.log('Dlaczego: ' + why)
      this.lastKick = { t: Date.now(), reason: text, why }
      if (this.c) this.c.chat.onKick(text)
      // 3.5: naprawa znanych przyczyn – ponowne łączenie w kółko nic by nie dało albo szkodziło
      const fix = kickRemedy(text)
      if (fix) {
        this.lastKick.fix = fix.say
        if (fix.stop) { this.wanted = false; if (this.auto) this._hold = true }
        // 3.5: ruszanie się przeciw wyrzucaniu za bezczynność tylko na życzenie (Bot → Zachowanie) – to obchodzi zasady serwera
        if (fix.antiIdle) { if ((cfg.behavior || {}).antiIdle === true) this._antiIdle = true; else this.lastKick.fix = 'wracam; ruszanie się przeciw wyrzucaniu za bezczynność włączysz w ustawieniach (jeśli serwer pozwala)' }
        U.log('Co robię: ' + this.lastKick.fix)
        if (fix.slowChat && this.c) this.c.chat.onKick('chat_validation')
      }
      if (/verify|authenticat|premium|Failed to log in/i.test(text) && !microsoft) U.log(cfg.server.lan ? 'Świat LAN wpuszcza tylko konta Minecraft (online-mode). Bot potrzebuje „Konta bota: Microsoft” albo w grze moda, który otwiera LAN bez weryfikacji kont.' : 'Ten serwer wymaga konta Minecraft. Ustaw „Konto bota: Microsoft” (bot potrzebuje własnego, kupionego konta).')
      if (/outdated|version|incompatible/i.test(text)) U.log('Niezgodna wersja – ustaw wersję „automatycznie” albo taką jak na serwerze.')
    })
    bot.on('error', (err) => {
      // 3.4.1 (#73): zapas, gdyby serwer zmienił wersję między pytaniem a wejściem – bez czekania 30 s i bez pętli
      if (/Unsupported protocol version|is not supported|reading 'minecraftVersion'/.test(err.message)) {
        if (bot._cmVersion) return
        bot._cmVersion = true
        this._wrongVersion('Ten świat jest w wersji Minecrafta, w której bot nie umie grać – otwórz go w 26.1.2 i kliknij „Dołącz”.')
        try { bot._client.end('wersja') } catch (e) {}
        return setTimeout(() => onEnd('niezgodna wersja'), 0)
      }
      U.log('Błąd: ' + err.message)
      if (err.code === 'ECONNREFUSED') U.log(cfg.server.lan ? 'Świat LAN się zamknął albo zmienił port – szukam go ponownie.' : `Serwer ${target.host}:${target.port} nie odpowiada – sprawdź adres i czy serwer działa.`)
      if (err.code === 'ENOTFOUND') U.log(`Nie ma takiego adresu: ${target.host} – sprawdź pisownię.`)
      // 3.4.1 (#45): przy koncie Microsoft gniazdo powstaje dopiero po zalogowaniu – nieudane logowanie nie wysyła „end”,
      // więc sprzątamy sami (inaczej this.bot zostaje na zawsze i „Dołącz” nic nie robi)
      if (!bot._client || !bot._client.socket) setTimeout(() => { if (!bot._cmEnded) U.log('Logowanie konta bota nie wyszło – kliknij „Dołącz”, żeby spróbować jeszcze raz.'); onEnd(err.message) }, 1500)
    })
    const onEnd = (reason) => {
      if (bot._cmEnded) return
      bot._cmEnded = true
      U.log('Rozłączono: ' + reason); U.emit('bot_disconnected', { reason: String(reason) })
      if (this.bot && this.bot !== bot) return // stare połączenie – nie ruszamy rdzenia bota, który właśnie gra
      const why = this._resumeAt && Date.now() - this._resumeAt < 120000 ? 'Mac spał (zamknięta klapa albo uśpienie) – serwer nie dostawał odpowiedzi od bota'
        : /keepAlive|timed out|timeout/i.test(String(reason)) ? 'serwer nie odpowiadał przez 60 s – internet się zaciął albo serwer się zawiesił'
          : /socketClosed|ECONNRESET/i.test(String(reason)) && this.state === 'online' ? 'serwer zamknął połączenie (restart, awaria albo internet)' : ''
      if (why) U.log('Dlaczego: ' + why)
      if (!this.lastKick || Date.now() - this.lastKick.t > 5000) this.lastKick = { t: Date.now(), reason: String(reason), why }
      this._teardown()
      if (this.bot === bot) this.bot = null
      clearTimeout(this._ownerGoneTimer)
      if (this.wanted) {
        U.log(`Ponowne łączenie za ${this.reconnectDelay / 1000} s…`)
        this._setState('connecting')
        setTimeout(() => { if (this.wanted && !this.bot) this._connectSmart() }, this.reconnectDelay)
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, 60000)
      } else this._setState(this.auto ? 'watching' : 'offline')
    }
    bot.on('end', onEnd)
    bot._cmFinish = onEnd
  }

  _onSpawn (bot) {
    const cfg = this.getCfg()
    U.log('Zespawnowany w świecie (' + bot.version + ')')
    // 3.5: po wyrzuceniu za bezczynność – stojąc dłużej niż 4 min, bot lekko się rusza (ręka, rozejrzenie, podskok)
    clearInterval(this._idleTimer); let still = { pos: null, t: Date.now() }
    this._idleTimer = setInterval(() => {
      if (!this._antiIdle || !bot.entity || this.bot !== bot) return
      const p = bot.entity.position
      if (!still.pos || p.distanceTo(still.pos) > 0.5) { still = { pos: p.clone(), t: Date.now() }; return }
      if (Date.now() - still.t < 240000 || bot.isSleeping) return
      still.t = Date.now()
      try { bot.swingArm(); bot.look(bot.entity.yaw + 1.2, 0, false).catch(() => {}); bot.setControlState('jump', true); setTimeout(() => bot.setControlState('jump', false), 300) } catch (e) {}
    }, 30000)
    this._adoptWorld()
    const migrated = migrateV1(this.store, U.BRIDGE)
    if (migrated.length) U.log('Przeniesiona stara pamięć: ' + migrated.join(', '))
    const CFG = { username: cfg.bot.username, leashFar: cfg.behavior.leashFar || 100, leashNear: cfg.behavior.leashNear || 60 }
    this.flags.idleWork = cfg.behavior.idleWork !== false // 3.4.1 (#71): także z powrotem na „tak” (wcześniej tylko wyłączało)
    const c = require('./v2/lib/core').createCore(bot, this.store, { CFG, flags: this.flags, settings: this.getCfg, exit: (code) => this._exit(code), devMode: this.devMode })
    c.appVersion = this.codeInfo ? this.codeInfo.version + (this.codeInfo.kind === 'patch' ? ' (poprawka)' : this.codeInfo.kind === 'dev' ? ' (tryb dewelopera)' : '') : null
    this.c = c
    this.thinker = new Thinker(c, U, this.getCfg)
    c.chat.thinker = this.thinker
    this._stopBridge = bridge.serve(c, U)
    this.reconnectDelay = 5000
    this._setState('online')
  }

  /** Rdzeń prosi o restart (op „restart” albo nowa wersja w trybie dewelopera) → ponowne połączenie z nowym kodem. */
  _exit (code) {
    if (code === 99) { U.log('Restart rdzenia…'); this.emit('reload'); return }
    this.stop('koniec')
  }

  _teardown () {
    clearInterval(this._idleTimer)
    try { if (this._stopBridge) this._stopBridge() } catch (e) {}
    try { if (this.thinker) this.thinker.stop() } catch (e) {}
    try { if (this.c) { this.c.act.closeWindows(); this.c.stop() } } catch (e) {}
    try { if (this.store) this.store.flush() } catch (e) {}
    this.c = null; this.thinker = null; this._stopBridge = null
  }

  _disconnect (reason) {
    const bot = this.bot
    if (!bot) return
    try { if (this.c) this.c.act.closeWindows() } catch (e) {}
    const noSocket = !bot._client || !bot._client.socket
    try { bot.quit(reason) } catch (e) { try { bot.end(reason) } catch (e2) {} }
    if (noSocket && bot._cmFinish) bot._cmFinish(reason) // logowanie Microsoft w toku – „end” nie przyjdzie (#45)
  }

  dispose () {
    clearInterval(this._statusTimer)
    clearInterval(this._watchTimer)
    this.stop('zamknięto aplikację')
    this._teardown()
    try { if (this.store) this.store.stop() } catch (e) {}
    U.bus.off('log', this._onLog)
    U.bus.off('event', this._onEvent)
  }
}

module.exports = { explainKick, kickRemedy, BotRunner, pingServer, worldKey, versionProblem }
