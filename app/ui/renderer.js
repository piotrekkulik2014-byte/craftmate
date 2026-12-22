'use strict'
/* global claude */
const $ = (id) => document.getElementById(id)
let S = null // ustawienia

// ---------- zakładki (2.0: przesuwający się znacznik, płynne wejście strony) ----------
function moveIndicator (b) {
  const ind = document.querySelector('.nav-ind'); if (!ind || !b) return
  ind.style.height = b.offsetHeight + 'px'; ind.style.transform = `translateY(${b.offsetTop}px)`
}
function showTab (name) {
  const b = document.querySelector(`nav button[data-tab="${name}"]`); if (!b) return
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('active', x === b))
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + name))
  moveIndicator(b); document.querySelector('main').scrollTop = 0
}
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)))
// pasek zaznaczenia w menu idzie za przyciskiem przy każdej zmianie układu (rozmiar tekstu, wąski pasek, inny język, okno)
window.addEventListener('resize', () => moveIndicator(document.querySelector('nav button.active')))
try { new ResizeObserver(() => moveIndicator(document.querySelector('nav button.active'))).observe(document.querySelector('nav')) } catch (e) {}
requestAnimationFrame(() => moveIndicator(document.querySelector('nav button.active')))
// skróty: ⌘1…⌘8 = kolejne zakładki
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || !/^[1-8]$/.test(e.key)) return
  const b = document.querySelectorAll('nav button')[+e.key - 1]; if (b) { e.preventDefault(); showTab(b.dataset.tab) }
})

// ---------- WYGLĄD: motyw, akcent, animacje (zapis w ustawieniach aplikacji, widać od razu) ----------
const ACCENTS = { copper: ['#d97757', '#c4643f'], grass: ['#46822d', '#3a6d25'], diamond: ['#2bb3c0', '#1f949f'], lapis: ['#3f6fd8', '#2f59b8'], amethyst: ['#9b59d0', '#7f43b3'], redstone: ['#e0443e', '#bf302b'], gold: ['#d9a520', '#b8890f'] }
const LOOK_DEF = { lang: 'auto', theme: 'auto', accent: 'grass', accentColor: '#46822d', motion: true, scale: 'm', density: 'normal', corners: 'normal', surface: 'soft', slimSide: false, tintSide: false }
const SCALE = { s: 0.92, m: 1, l: 1.1, xl: 1.22 }
const darker = (hex) => { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.round(v * 0.85)); return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(v => f(v).toString(16).padStart(2, '0')).join('') }
function applyLook (app) {
  app = { ...LOOK_DEF, ...(app || {}) }
  if (app.accent === 'claude') app.accent = 'copper' // stara nazwa akcentu (przed Craftmate)
  const root = document.documentElement
  root.dataset.theme = app.theme
  const own = /^#[0-9a-f]{6}$/i.test(app.accentColor || '') ? app.accentColor : '#d97757'
  const a = app.accent === 'custom' ? [own, darker(own)] : (ACCENTS[app.accent] || ACCENTS.copper)
  root.style.setProperty('--accent', a[0]); root.style.setProperty('--accent-2', a[1])
  const sw = $('acc-custom-sw'); if (sw && app.accent === 'custom') sw.style.setProperty('--sw', own)
  root.classList.toggle('no-motion', app.motion === false)
  root.style.zoom = ''; root.style.setProperty('--fs', SCALE[app.scale] || 1) // większy tekst i ikony, układ zostaje (bez przybliżania okna)
  root.dataset.density = app.density; root.dataset.corners = app.corners; root.dataset.surface = app.surface
  root.classList.toggle('slim-side', !!app.slimSide); root.classList.toggle('tint-side', !!app.tintSide)
  const sys = (navigator.language || 'pl').slice(0, 2)
  const lang = app.lang === 'auto' ? (['pl', 'en', 'de', 'es'].includes(sys) ? sys : 'pl') : app.lang
  if (window.i18n) window.i18n.set(lang)
}
const RADIOS = ['lang', 'theme', 'accent', 'scale', 'density', 'corners', 'surface']
const radio = (n) => (document.querySelector(`input[name=${n}]:checked`) || {}).value
function fillLook (app) {
  app = { ...LOOK_DEF, ...(app || {}) }
  if (app.accent === 'claude') app.accent = 'copper'
  for (const n of RADIOS) { const el = document.querySelector(`input[name=${n}][value="${app[n]}"]`); if (el) el.checked = true }
  $('motion').checked = app.motion !== false; $('slimSide').checked = !!app.slimSide; $('tintSide').checked = !!app.tintSide
  $('accentColor').value = app.accentColor || '#d97757'
}
function readLook () {
  const look = { motion: $('motion').checked, slimSide: $('slimSide').checked, tintSide: $('tintSide').checked, accentColor: $('accentColor').value }
  for (const n of RADIOS) look[n] = radio(n) || LOOK_DEF[n]
  return look
}
async function saveLook () {
  const look = readLook()
  applyLook(look)
  S = { ...S, app: { ...S.app, ...look } }
  await claude.saveSettings(S); S = await claude.getSettings()
}
document.querySelectorAll(RADIOS.map(n => `input[name=${n}]`).join(',')).forEach(i => i.addEventListener('change', saveLook))
for (const id of ['motion', 'slimSide', 'tintSide']) $(id).addEventListener('change', saveLook)
$('accentColor').addEventListener('input', () => { const c = document.querySelector('input[name=accent][value=custom]'); c.checked = true; applyLook(readLook()) })
$('accentColor').addEventListener('change', saveLook)
// tęczowe kółko = własny kolor: otwiera systemowy wybór koloru
document.querySelector('.acc-custom').addEventListener('click', () => { const i = $('accentColor'); try { i.showPicker() } catch (e) { i.click() } })
$('look-reset').addEventListener('click', async () => { fillLook({ ...LOOK_DEF, lang: radio('lang') }); await saveLook() })

// ---------- DROGA DO 4.0 (odliczanie: menu + Alfa) ----------
async function showRoad () {
  try {
    const r = await claude.invoke('lab:info'); const road = r.catalog && r.catalog.roadmap; if (!road) return
    const steps = road.steps.map(x => ({ ...x, status: x.status || (x.done ? 'done' : 'planned') }))
    const done = steps.filter(x => x.status === 'done').length
    const left = steps.filter(x => x.status !== 'done' && x.v !== road.target).length
    const pct = Math.round(done * 100 / steps.length)
    const wersje = (n) => n === 1 ? 'wersja' : n < 5 ? 'wersje' : 'wersji'
    $('road-left').textContent = left ? `Do ${road.target.replace(/\.0\.0$/, '.0')}: ${left} ${wersje(left)}` : `${road.target} tuż-tuż!`
    $('road-bar').style.width = pct + '%'; $('road-big').style.width = pct + '%'
    $('road-count').textContent = `${done}/${steps.length} · zostało ${left} ${wersje(left)} · plan może się zmienić, punkty „sugestia” to tylko propozycje`
    const ol = $('road-steps'); ol.innerHTML = ''
    const ST = { done: 'wydane', next: 'następna', planned: 'planowane' }
    for (const st of steps) {
      const li = document.createElement('li'); li.className = st.status
      const b = document.createElement('b'); b.textContent = st.v
      const sp = document.createElement('span'); sp.textContent = st.what
      const tag = document.createElement('span'); tag.className = 'st'; tag.textContent = ST[st.status] || st.status
      li.append(b, sp, tag); ol.appendChild(li)
      if (st.ideas && st.ideas.length) { // sugestie – nic nie jest zatwierdzone
        const ul = document.createElement('ul'); ul.className = 'ideas'
        for (const idea of st.ideas) { const it = document.createElement('li'); const t = document.createElement('i'); t.textContent = 'sugestia'; const x = document.createElement('span'); x.textContent = idea; it.append(t, x); ul.appendChild(it) }
        ol.appendChild(ul)
      }
    }
  } catch (e) {}
}
$('road-mini').onclick = () => showTab('lab')

// ---------- dziennik ----------
function addLog (text, cls = '') {
  const log = $('log')
  const line = document.createElement('div')
  line.className = cls
  line.textContent = text
  log.appendChild(line)
  while (log.children.length > 500) log.removeChild(log.firstChild)
  log.scrollTop = log.scrollHeight
}
claude.onLog(l => addLog(typeof l === 'string' ? l : l.line, /Błąd|błąd|Wyrzucony|uncaught/.test(typeof l === 'string' ? l : l.line) ? 'ERROR' : ''))
claude.onChat(c => addLog(`<${c.username}> ${c.message}`, c.self ? 'chat self' : 'chat'))
$('clear-log').onclick = () => { $('log').innerHTML = '' }

// ---------- ustawienia <-> formularz ----------
const val = (id) => $(id).value.trim()
const num = (id) => Number($(id).value)
const chk = (id) => $(id).checked
const list = (id) => $(id).value.split(',').map(s => s.trim()).filter(Boolean).slice(0, 20)

function provider () { return (document.querySelector('input[name=provider]:checked') || {}).value || 'ollama' }

function showProvider () {
  const p = provider()
  document.querySelectorAll('.form[data-for]').forEach(f => f.classList.toggle('show', f.dataset.for === p))
}
document.querySelectorAll('input[name=provider]').forEach(r => r.addEventListener('change', showProvider))

// ---------- 3.5 DRUŻYNA BOTÓW ----------
// EDIT = nick bota, którego AI i zachowanie teraz edytujesz ('' = główny). Przy „takich samych ustawieniach” zawsze główny.
let EDIT = ''
const teamOf = (x) => Object.assign({ sameSettings: true, greet: false, swarm: false, joinDelay: 5, bots: [] }, x.team || {})
// ile botów naraz (z rdzenia, zależy od pamięci Maca); bez danych: drużyna 5, rój 20
let TEAM_MAX = { team: 5, swarm: 20 }
const teamMax = (t) => t.swarm ? TEAM_MAX.swarm : TEAM_MAX.team
const NICK_RE = /^[A-Za-z0-9_]{3,16}$/
function view () {
  const t = teamOf(S); const b = EDIT && !t.sameSettings ? t.bots.find(x => x.username === EDIT) : null
  if (!b) return S
  const st = b.settings || {}
  return { ...S, ai: { ...S.ai, ...(st.ai || {}) }, behavior: { ...S.behavior, ...(st.behavior || {}) }, bot: { ...S.bot, aliases: b.aliases || [] } }
}
function renderTeam () {
  const t = teamOf(S); const box = $('team-list'); box.innerHTML = ''
  t.bots.forEach((b, i) => {
    const row = document.createElement('div'); row.className = 'team-row'; row.dataset.i = i
    const nick = document.createElement('input'); nick.type = 'text'; nick.className = 'tb-nick'; nick.maxLength = 16; nick.placeholder = 'nick bota'; nick.value = b.username || ''
    const mode = document.createElement('select'); mode.className = 'tb-mode'
    for (const [v, l] of [['razem', 'Razem – pomaga głównemu'], ['osobno', 'Osobno – działa sam']]) { const o = document.createElement('option'); o.value = v; o.textContent = l; mode.append(o) }
    mode.value = b.mode || 'razem'
    const auth = document.createElement('select'); auth.className = 'tb-auth'
    for (const [v, l] of [['offline', 'Bez konta (offline)'], ['microsoft', 'Konto Microsoft']]) { const o = document.createElement('option'); o.value = v; o.textContent = l; auth.append(o) }
    auth.value = b.auth || 'offline'
    const on = document.createElement('label'); on.className = 'switch'; const cb = document.createElement('input'); cb.type = 'checkbox'; cb.className = 'tb-on'; cb.checked = b.enabled !== false; on.append(cb, document.createElement('span'))
    const del = document.createElement('button'); del.type = 'button'; del.className = 'tb-del'; del.textContent = 'Usuń'
    del.onclick = () => { S = collect(); const tt = teamOf(S); tt.bots.splice(i, 1); S.team = tt; if (!tt.bots.some(x => x.username === EDIT)) EDIT = ''; renderTeam() }
    row.append(nick, mode, auth, on, del); box.append(row)
  })
  if (!t.bots.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Na razie tylko jeden bot.'; box.append(p) }
  $('team-same').checked = t.sameSettings !== false; $('team-greet').checked = t.greet === true
  $('team-swarm').checked = t.swarm === true; $('team-delay').value = t.joinDelay || 5; $('team-swarm-row').classList.toggle('hidden', t.swarm !== true)
  const sel = $('team-edit'); sel.innerHTML = ''
  for (const n of ['', ...t.bots.map(b => b.username).filter(Boolean)]) { const o = document.createElement('option'); o.value = n; o.textContent = n || (S.bot.username + ' (główny)'); sel.append(o) }
  sel.value = EDIT; $('team-edit-row').classList.toggle('hidden', t.sameSettings !== false || !t.bots.length)
  const editing = !!(EDIT && t.sameSettings === false)
  document.querySelectorAll('.team-editing').forEach(el => { el.textContent = editing ? `Edytujesz ustawienia bota ${EDIT} (zmienisz to w zakładce Bot → Drużyna botów).` : ''; el.classList.toggle('hidden', !editing) })
}
function readTeam () {
  const t = teamOf(S); const out = []; const bad = []
  for (const row of document.querySelectorAll('#team-list .team-row')) {
    const old = t.bots[Number(row.dataset.i)] || {}
    const nick = row.querySelector('.tb-nick').value.trim()
    if (nick && !NICK_RE.test(nick)) bad.push(nick)
    out.push({ ...old, username: nick, mode: row.querySelector('.tb-mode').value, auth: row.querySelector('.tb-auth').value, enabled: row.querySelector('.tb-on').checked })
  }
  $('team-note').textContent = bad.length ? 'Nick bota: 3–16 znaków, litery, cyfry i _ (' + bad.join(', ') + ')' : ''
  return { ...t, sameSettings: chk('team-same'), greet: chk('team-greet'), swarm: chk('team-swarm'), joinDelay: Math.max(2, Math.min(60, Number($('team-delay').value) || 5)), bots: out }
}
const tooMany = (t) => { $('team-note').textContent = t.swarm ? `Najwyżej ${teamMax(t)} botów naraz na tym Macu (główny + ${teamMax(t) - 1}).` : 'Najwyżej 5 botów naraz (główny + 4). Więcej da się w roju.'; flash($('team-note')) }
$('team-add').onclick = () => { S = collect(); const t = teamOf(S); if (t.bots.length >= teamMax(t) - 1) return tooMany(t); t.bots.push({ username: '', mode: 'razem', auth: 'offline', enabled: true }); S.team = t; renderTeam() }
// rój: kilka botów naraz z nickami „<główny>_1”, „<główny>_2”… (nick najwyżej 16 znaków)
$('team-add-many').onclick = () => {
  S = collect(); const t = teamOf(S); const want = Math.max(1, Math.floor(Number($('team-many').value) || 1))
  const base = String((S.bot && S.bot.username) || 'Craftmate').replace(/[^A-Za-z0-9_]/g, '').slice(0, 12) || 'Bot'
  const taken = new Set([String(S.bot && S.bot.username).toLowerCase(), ...t.bots.map(b => String(b.username).toLowerCase())])
  let n = 1; let added = 0
  while (added < want && t.bots.length < teamMax(t) - 1) { const nick = base + '_' + n++; if (taken.has(nick.toLowerCase())) continue; t.bots.push({ username: nick, mode: 'razem', auth: 'offline', enabled: true }); taken.add(nick.toLowerCase()); added++ }
  S.team = t; renderTeam(); if (added < want) tooMany(t)
}
$('team-swarm').onchange = () => { S = collect(); renderTeam() }
const flash = (el) => { if (!el) return; el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash') }
$('team-same').onchange = () => { S = collect(); if (chk('team-same')) EDIT = ''; fill() }
$('team-edit').onchange = () => { S = collect(); EDIT = $('team-edit').value; fill() }
function renderTeamCard (t) {
  if (t && t.limits) TEAM_MAX = { team: 5, swarm: t.limits.swarm ? t.limits.max : TEAM_MAX.swarm }
  const card = $('team-card'); const bots = (t && t.bots) || []; const fr = (t && t.friends) || []
  card.classList.toggle('hidden', !bots.length && !fr.length)
  const k = JSON.stringify(t || null); if (k === card.dataset.k) return; card.dataset.k = k
  const ul = $('team-bots'); ul.innerHTML = ''
  const ST = { online: 'w grze', connecting: 'łączy się', offline: 'poza grą', watching: 'czeka' }
  // każdy kawałek osobnym węzłem – tłumaczy się sam (słowa stanu i trybu są w słowniku)
  const part = (x, t) => { const sp = document.createElement('span'); sp.textContent = t; x.append(sp) }
  for (const b of bots) {
    const x = document.createElement('li'); x.append(document.createTextNode(b.nick + ' · '))
    part(x, b.mode === 'osobno' ? 'osobno' : 'razem'); x.append(document.createTextNode(' · ')); part(x, ST[b.state] || b.state || '—')
    if (b.state === 'online') { x.append(document.createTextNode(` · zdrowie ${b.health ?? '?'} · jedzenie ${b.food ?? '?'} · `)); part(x, b.doing || '—') } else if (b.lastKick && b.lastKick.why) { x.append(document.createTextNode(' · ')); part(x, b.lastKick.why) }
    ul.append(x)
  }
  $('team-friends').textContent = fr.length ? 'Kumple (boty innych graczy): ' + fr.map(f => f.nick + (f.owner ? ' (' + f.owner + ')' : '')).join(', ') : ''
}

function fill () {
  const { server, app } = S
  const { bot, ai, behavior } = view()
  $('lan').checked = !!server.lan
  $('host').value = server.host; $('port').value = server.port; $('version').value = server.version || 'auto'; $('viewDistance').value = String(server.viewDistance ?? 12); $('auth').value = bot.auth || 'offline'
  $('username').value = bot.username; $('owner').value = bot.owner; $('obeyOthers').checked = bot.obeyOthers
  const models = ai.models || {}
  const keys = ai.keys || {}
  document.querySelector(`input[name=provider][value="${ai.provider || 'ollama'}"]`).checked = true
  $('ollamaUrl').value = ai.ollamaUrl
  { const r = document.querySelector(`input[name=localPower][value="${ai.localPower || 'balanced'}"]`); if (r) r.checked = true; powerDesc() }
  $('baseUrl').value = ai.baseUrl
  $('apiKey-anthropic').value = keys.anthropic || ''
  $('apiKey-openai').value = keys.openai || ''
  $('model-anthropic').value = models.anthropic || 'claude-haiku-5-5'
  $('model-openai').value = models.openai || 'gpt-4o-mini'
  $('bridge-path').textContent = ai.bridgeDir || '~/CraftmateBridge'
  $('dev-path').textContent = (ai.bridgeDir || '~/CraftmateBridge') + '/kod'
  $('aiEnabled').checked = ai.enabled !== false; $('maxRounds').value = ai.maxRounds || 6
  const th = ai.thinking || {}
  $('think-on').checked = !!th.enabled; $('think-level').value = th.level || 'medium'
  $('customPrompt').value = ai.customPrompt || ''
  $('sessionNote').value = ai.sessionNote || ''
  const fb = ai.fallback || {}
  $('fb-on').checked = !!fb.enabled; $('fb-provider').value = fb.provider === 'claude-app' ? 'ollama' : (fb.provider || 'ollama'); $('fb-model').value = fb.model || ''
  $('aliases').value = (bot.aliases || []).join(', ')
  $('noPrefixOwner').checked = behavior.noPrefixOwner !== false
  $('ignorePlayers').value = (behavior.ignorePlayers || []).join(', ')
  $('whisper').checked = !!behavior.whisper
  $('alertsPublic').checked = behavior.alertsPublic !== false
  $('statusMessages').checked = behavior.statusMessages !== false
  for (const k of ['replant', 'selfDefense', 'itemMessages']) $(k).checked = behavior[k] !== false
  $('idleWork').checked = behavior.idleWork !== false
  $('antiIdle').checked = behavior.antiIdle === true
  $('leashFar').value = behavior.leashFar || 100
  $('checkpointEvery').value = behavior.checkpointEvery || 1
  $('auto-join').checked = !!app.autoJoin
  $('updateRepo').value = app.updateRepo || ''
  $('updateChannel').value = app.updateChannel === 'jasdeverp' ? 'jasdeverp' : 'main' // „domyślny” usunięty – domyślnie main
  showChannels()
  applyLook(app); fillLook(app); showRoad(); fillLab()
  $('autoUpdate').checked = app.autoUpdate !== false
  $('devMode').checked = !!app.devMode
  $('viewRefreshMs').value = String(app.viewRefreshMs || 3000)
  $('webView').checked = app.webView !== false; $('viewPort').value = app.viewPort || 3007; $('viewPort-show').textContent = app.viewPort || 3007
  showProvider(); showLan(); renderTeam()
  refreshModels(models.ollama || ai.model)
  updateAiCard()
}

function showLan () { $('server-fields').classList.toggle('dim', chk('lan')); $('lan-row').classList.toggle('hidden', !chk('lan')) }
$('lan').onchange = showLan

// 3.5: zbiera formularz; przy edycji ustawień dodatkowego bota (osobne ustawienia) AI, zachowanie i jego imiona
// trafiają do team.bots[n].settings, a ustawienia głównego zostają bez zmian
function collect () {
  const raw = collectRaw()
  if (!$('team-list')) return raw
  const t = readTeam(); raw.team = t
  // po pozycji na liście, nie po nicku – zmiana nicku edytowanego bota nie może przepisać jego ustawień na głównego
  const idx = EDIT && t.sameSettings === false ? teamOf(S).bots.findIndex(x => x.username === EDIT) : -1
  const b = idx >= 0 ? t.bots[idx] : null
  if (b) {
    EDIT = b.username
    b.settings = { ai: raw.ai, behavior: raw.behavior }; b.aliases = raw.bot.aliases
    raw.ai = S.ai; raw.behavior = S.behavior; raw.bot = { ...raw.bot, aliases: S.bot.aliases }
  }
  return raw
}
function collectRaw () {
  const p = provider()
  const models = { ...(S.ai.models || {}), ollama: $('ollamaModel').value || (S.ai.models || {}).ollama, anthropic: val('model-anthropic'), openai: val('model-openai') }
  const keys = { anthropic: val('apiKey-anthropic'), openai: val('apiKey-openai') }
  const fbp = $('fb-provider').value
  return {
    ...S,
    server: { host: val('host'), port: num('port') || 25565, version: $('version').value || 'auto', lan: chk('lan'), viewDistance: Number.isFinite(Number($('viewDistance').value)) ? Number($('viewDistance').value) : 12 },
    bot: { ...S.bot, username: val('username') || 'Craftmate', owner: val('owner'), obeyOthers: chk('obeyOthers'), auth: $('auth').value, aliases: list('aliases') },
    skin: { ...(S.skin || {}), mode: $('skin-mode').value, data: SKIN_DATA !== undefined ? SKIN_DATA : (S.skin || {}).data },
    ai: {
      ...S.ai, provider: p, models, keys,
      model: p === 'claude-app' ? 'claude (aplikacja)' : models[p],
      ollamaUrl: val('ollamaUrl'), baseUrl: val('baseUrl'), localPower: (document.querySelector('input[name=localPower]:checked') || {}).value || 'balanced',
      thinking: { enabled: chk('think-on'), level: $('think-level').value },
      customPrompt: $('customPrompt').value.slice(0, 2000),
      sessionNote: val('sessionNote'),
      fallback: { enabled: chk('fb-on'), provider: fbp, model: val('fb-model') || models[fbp] || '', ollamaUrl: val('ollamaUrl'), baseUrl: val('baseUrl') },
      enabled: chk('aiEnabled'), maxRounds: num('maxRounds') || 6
    },
    behavior: {
      ...S.behavior, noPrefixOwner: chk('noPrefixOwner'), ignorePlayers: list('ignorePlayers'),
      whisper: chk('whisper'), alertsPublic: chk('alertsPublic'), statusMessages: chk('statusMessages'), idleWork: chk('idleWork'), antiIdle: chk('antiIdle'), replant: chk('replant'), selfDefense: chk('selfDefense'), itemMessages: chk('itemMessages'), leashFar: num('leashFar') || 100, checkpointEvery: Math.max(1, Math.min(20, num('checkpointEvery') || 1))
    },
    app: { ...S.app, ...readLook(), updateChannel: val('updateChannel') || 'auto', autoJoin: chk('auto-join'), updateRepo: val('updateRepo'), autoUpdate: chk('autoUpdate'), devMode: chk('devMode'), webView: chk('webView'), viewPort: num('viewPort') || 3007, viewRefreshMs: num('viewRefreshMs') || 3000 }
  }
}

async function save (resultEl) {
  S = collect()
  const r = await claude.saveSettings(S)
  S = await claude.getSettings()
  updateAiCard()
  const msg = r.restart ? 'Zapisano. Zmieniłeś serwer, nazwę albo konto – kliknij „Wyjdź” i „Dołącz”.' : 'Zapisano – działa od razu.'
  if (resultEl) { $(resultEl).textContent = msg; setTimeout(() => { $(resultEl).textContent = '' }, 6000) } else addLog(msg)
}
$('btn-save-model').onclick = () => save('test-result')
$('btn-save-server').onclick = () => saveLab('ping-result')
$('btn-save-preview').onclick = () => save('preview-result')
$('btn-save-behavior').onclick = () => save('behavior-result')
$('btn-save-app').onclick = () => saveLab('app-result')
$('auto-join').onchange = () => save()
$('devMode').onchange = () => save('app-result')

// ---------- Ollama: lista + dowolna nazwa, pobieranie z paskiem postępu na dole okna ----------
// popularne modele do podpowiedzi (można wpisać każdy inny z ollama.com/search)
const POPULAR = [['qwen3:1.7b', '1,4 GB'], ['qwen3:4b', '2,5 GB'], ['qwen3:8b', '5,2 GB'], ['qwen3:14b', '9,3 GB'], ['gemma3:4b', '3,3 GB'], ['gemma3:12b', '8,1 GB'],
  ['llama3.2:3b', '2,0 GB'], ['llama3.1:8b', '4,9 GB'], ['mistral:7b', '4,1 GB'], ['phi4-mini', '2,5 GB'], ['deepseek-r1:8b', '5,2 GB'], ['gpt-oss:20b', '14 GB']]
let OLL = { models: [] }
const gb = (b) => (b / 1e9).toFixed(b >= 1e10 ? 0 : 1).replace('.', ',') + ' GB'
const installed = (m) => !!m && OLL.models.some(n => n === m || n === m + ':latest' || n.replace(/:latest$/, '') === m)
function fillPick () {
  const dl = $('ollama-pick'); dl.innerHTML = ''
  const add = (v, label) => { const o = document.createElement('option'); o.value = v; o.label = label; dl.appendChild(o) }
  for (const m of OLL.models) add(m, '✓ zainstalowany' + (OLL.sizes && OLL.sizes[m] ? ' · ' + gb(OLL.sizes[m]) : ''))
  for (const [m, size] of POPULAR) if (!installed(m)) add(m, 'do pobrania · ok. ' + size)
  $('ollama-list').innerHTML = dl.innerHTML // model zapasowy: te same podpowiedzi
}
function showPullButton () {
  const m = $('ollamaModel').value.trim(); const b = $('btn-pull-model')
  b.classList.toggle('hidden', !m || installed(m) || !OLL.ok)
  b.textContent = 'Pobierz ' + (m.length > 18 ? 'model' : m)
}
function showOllamaRecommendation (id, r, url, reload) {
  const rec = r.recommendation
  $(id).classList.toggle('hidden', !rec || installed(rec.model))
  if (!rec) return
  const label = [rec.chip, rec.ramGiB + ' GB RAM'].filter(Boolean).join(', ')
  $(id + '-text').textContent = 'Polecany dla Twojego Maca (' + label + ') – ' + rec.model
  const button = $(id + '-pull')
  button.disabled = !r.ok
  button.onclick = () => pull(rec.model, url)
}
async function refreshModels (selected) {
  const url = val('ollamaUrl')
  $('ollama-state').textContent = 'Sprawdzam Ollamę…'
  const r = await claude.ollamaModels(url)
  if (url !== val('ollamaUrl')) return
  OLL = r.ok ? r : { models: [] }
  fillPick()
  showOllamaRecommendation('ollama-rec', r, url, refreshModels)
  if (selected != null && !$('ollamaModel').value) $('ollamaModel').value = selected
  $('ollama-state').textContent = !r.ok ? r.error : (r.started ? 'Ollama uruchomiona w tle · ' : 'Ollama działa · ') + (r.models.length ? 'zainstalowane modele: ' + r.models.length : 'brak pobranych modeli – wybierz albo wpisz nazwę i kliknij „Pobierz”')
  $('ollama-state').className = r.ok ? 'muted' : 'warn-text'
  showPullButton()
}
document.querySelector('nav button[data-tab="model"]').addEventListener('click', () => refreshModels())
$('ollamaUrl').onchange = () => refreshModels()
$('btn-refresh-models').onclick = () => refreshModels()
$('ollamaModel').addEventListener('input', showPullButton)
$('btn-pull-model').onclick = () => pull($('ollamaModel').value.trim(), val('ollamaUrl'))

// moc komputera: opis + nowy polecany model od razu
const POWER_DESC = {
  low: 'Mniejszy model i krótsze odpowiedzi. Ollama ładuje model przy pierwszym pytaniu i zwalnia go po 2 minutach bezczynności. Pierwsza odpowiedź może potrwać dłużej.',
  balanced: 'Ustawienia domyślne – dobry kompromis szybkości i mądrości.',
  high: 'Większy polecany model (jeśli zmieści się w RAM), dłuższa pamięć rozmowy i odpowiedzi, więcej rund myślenia. Mądrzej, ale wolniej i więcej RAM.'
}
function powerDesc () { const v = (document.querySelector('input[name=localPower]:checked') || {}).value || 'balanced'; $('power-desc').textContent = POWER_DESC[v] }
document.querySelectorAll('input[name=localPower]').forEach(i => i.addEventListener('change', async () => {
  powerDesc(); S = { ...S, ai: { ...S.ai, localPower: i.value } }; await claude.saveSettings(S); S = await claude.getSettings(); refreshModels()
}))

// pobieranie: start w tle + pasek na dole okna (okno pyta o postęp co chwilę – działa też po przeładowaniu kodu)
let dlTimer = null; let dlCurrent = null
async function pull (model, url) {
  if (!model) return
  const r = await claude.invoke('ollama:pull', url, model)
  if (!r.ok) { addLog('Pobieranie: ' + r.error, 'WARN'); return }
  watchDownloads()
}
function watchDownloads () { if (!dlTimer) { dlTick(); dlTimer = setInterval(dlTick, 700) } }
async function dlTick () {
  let list = []
  try { list = await claude.invoke('ollama:progress') } catch (e) {}
  if (!Array.isArray(list)) list = []
  const active = list.filter(j => !j.done)
  const show = active[0] || list.filter(j => j.done && Date.now() - j.ended < 6000).sort((a, b) => b.ended - a.ended)[0]
  const bar = $('dl-bar')
  document.body.classList.toggle('dl-on', !!show)
  bar.classList.toggle('hidden', !show)
  if (show) {
    dlCurrent = show.model
    const more = active.length > 1 ? ` (+${active.length - 1} w kolejce)` : ''
    $('dl-name').textContent = (show.done ? (show.ok ? '✓ Pobrano ' : '✕ Nie pobrano ') : 'Pobieram ') + show.model + more
    $('dl-detail').textContent = show.done ? (show.ok ? 'gotowe – możesz go wybrać' : show.error)
      : show.total ? `${show.pct}% · ${gb(show.completed)} z ${gb(show.total)}` + (show.speed ? ` · ${(show.speed / 1e6).toFixed(1).replace('.', ',')} MB/s` : '') : show.status
    $('dl-fill').style.width = (show.done && show.ok ? 100 : show.pct || 0) + '%'
    bar.classList.toggle('ok', show.done && show.ok); bar.classList.toggle('bad', show.done && !show.ok)
    $('dl-cancel').classList.toggle('hidden', show.done)
  }
  // właśnie skończone → odśwież listę modeli (i wybierz pobrany, jeśli pole było puste)
  for (const j of list) if (j.done && j.ok && !installed(j.model)) { await refreshModels(); if (!$('ollamaModel').value) $('ollamaModel').value = j.model; if (typeof wizModels === 'function' && $('wizard').classList.contains('show')) wizModels(j.model); break }
  if (!active.length && !show) { clearInterval(dlTimer); dlTimer = null }
}
$('dl-cancel').onclick = () => { if (dlCurrent) claude.invoke('ollama:cancel', dlCurrent) }
watchDownloads() // pobieranie mogło trwać przed przeładowaniem okna

// ---------- test modelu ----------
async function testModel (out) {
  const s = collect()
  const ai = { ...s.ai, apiKey: (s.ai.keys || {})[s.ai.provider] || '' }
  $(out).textContent = 'Testuję…'
  const r = await claude.testModel(ai)
  $(out).textContent = r.ok ? `✓ działa (${(r.ms / 1000).toFixed(1)} s): ${r.msg}` : `✗ ${r.error}`
}
$('btn-test').onclick = () => testModel('test-result')
$('btn-test-panel').onclick = () => testModel('ai-detail')
$('btn-open-bridge').onclick = () => claude.openBridge()
$('btn-save-skill').onclick = async () => { const p = await claude.saveSkill(); addLog(`Zapisano umiejętność: ${p}`) }
$('btn-test-bridge').onclick = () => testModel('bridge-test')
document.querySelectorAll('[data-url]').forEach(b => { b.onclick = () => claude.openUrl(b.dataset.url) })
document.querySelectorAll('[data-copy-from]').forEach(b => {
  b.onclick = async () => { await claude.copy($(b.dataset.copyFrom).textContent); const t = b.textContent; b.textContent = 'Skopiowano ✓'; setTimeout(() => { b.textContent = t }, 1500) }
})
if ($('note-form')) $('note-form').onsubmit = async (e) => { e.preventDefault(); await save(); $('note-saved').textContent = 'zapisano – działa od następnej rozmowy'; setTimeout(() => { $('note-saved').textContent = '' }, 4000) }

function updateAiCard () {
  const names = { ollama: 'Lokalny (Ollama)', 'claude-app': 'Aplikacja Claude', anthropic: 'Claude API', openai: 'API OpenAI' }
  $('ai-state').textContent = S.ai.enabled !== false ? names[S.ai.provider] || S.ai.provider : 'AI wyłączone'
  $('ai-detail').textContent = S.ai.provider === 'claude-app' ? 'przez folder-most' : (S.ai.model || '—')
}

// ---------- serwer ----------
async function ping (out) {
  const s = collect()
  if (s.server.lan) { const w = await scanLan(); if (out) $(out).textContent = w.length ? `✓ świat LAN: ${w[0].motd}` : '✗ nie widzę otwartego świata LAN'; return }
  const r = await claude.ping(s.server.host, s.server.port)
  showServer(r)
  if (out) $(out).textContent = r.online ? `✓ ${r.version}, graczy: ${r.count}/${r.max}` : `✗ ${r.error}`
}
function showServer (r) {
  $('srv-state').innerHTML = r.online ? '<span class="dot ok"></span>' + (r.lan ? 'Świat LAN' : 'Online') : '<span class="dot bad"></span>' + (r.lan ? 'Brak świata LAN' : 'Offline')
  $('srv-detail').textContent = r.online ? (r.lan ? r.motd : `${r.version} · ${r.count}/${r.max} graczy${r.players.length ? ': ' + r.players.join(', ') : ''}`) : r.error || '—'
}
async function scanLan () {
  $('lan-result').textContent = 'Szukam (3 s)…'
  const w = await claude.invoke('lan:scan')
  $('lan-result').textContent = w.length ? `znalezione: ${w.length}` : 'nic – w grze: Esc → Otwórz w sieci LAN'
  const ul = $('lan-list'); ul.innerHTML = ''
  for (const x of w) { const li = document.createElement('li'); li.textContent = `${x.motd} — ${x.host}:${x.port}`; ul.appendChild(li) }
  showServer(w.length ? { online: true, lan: true, motd: w[0].motd } : { online: false, lan: true, error: 'w grze: Esc → Otwórz w sieci LAN' })
  return w
}
$('btn-lan').onclick = scanLan
claude.onServer(showServer)
claude.on('code', (c) => addLog(`Przeładowano kod (${c.why}) – ${KIND[c.kind] || c.kind} ${c.version}`))
$('btn-ping').onclick = () => ping()
$('btn-ping2').onclick = () => ping('ping-result')

// ---------- bot ----------
$('btn-start').onclick = () => claude.start()
$('btn-stop').onclick = () => claude.stop()
$('say-form').onsubmit = (e) => { e.preventDefault(); const t = val('say-input'); if (t) { claude.say(t); $('say-input').value = '' } }

const STATE = { offline: ['Offline', 'bad'], watching: ['Czeka na Ciebie', 'warn'], connecting: ['Łączy…', 'warn'], online: ['W grze', 'ok'] }
const esc = (t) => String(t == null ? '' : t)
function li (ul, text, cls) { const x = document.createElement('li'); x.textContent = text; if (cls) x.className = cls; ul.appendChild(x) }
let lastPanel = ''
let perf, lastStatus
function showPerformance () {
  if (!$('perf').open) return
  $('perf-table').hidden = !perf
  $('perf-info').textContent = perf
    ? 'CPU ' + perf.cpuPercent + '% · RAM ' + perf.rss + ' MiB · ' + perf.seconds + ' s'
    : 'Połącz bota z serwerem i poczekaj 5 sekund na pomiar.'
  $('perf-rows').replaceChildren()
  for (const row of perf?.rows || []) {
    const tr = $('perf-rows').insertRow()
    for (const value of [row.name, row.calls, row.mean, row.rate, row.peak]) tr.insertCell().textContent = value
    tr.cells[0].style.textAlign = 'left'
  }
}
$('perf').ontoggle = showPerformance
const chunks = (n) => n + (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? ' chunki' : ' chunków')
function renderStatus (s) {
  perf = s.performance
  renderTeamCard(s.team)
  showPerformance()
  const statusKey = JSON.stringify({ ...s, performance: undefined })
  if (statusKey === lastStatus) return
  lastStatus = statusKey
  const [label, cls] = STATE[s.state] || [s.state, '']
  $('bot-state').innerHTML = `<span class="dot ${cls}"></span>${label}`
  $('side-state').textContent = label + (s.dev ? ' · DEV' : '')
  $('bot-detail').textContent = s.state === 'online'
    ? `zdrowie ${s.health}/20 · jedzenie ${s.food}/20 · ${s.pos}`
    : s.state === 'watching' ? (S && S.server.lan ? 'Dołączy, gdy otworzysz świat w sieci LAN' : `Dołączy, gdy ${S ? S.bot.owner : 'właściciel'} wejdzie na serwer`) : '—'
  // 3.5: powód ostatniego rozłączenia (i co bot z tym robi) – widać od razu, bez szukania w dzienniku
  const lk0 = s.lastKick
  const fresh = lk0 && Date.now() - lk0.t < 3600000 && lk0.why
  $('bot-kick').textContent = fresh ? `Ostatnie rozłączenie (${new Date(lk0.t).toTimeString().slice(0, 5)}): ${lk0.why}` : ''
  $('bot-kick-fix').textContent = fresh && lk0.fix ? 'Co robię: ' + lk0.fix : ''
  renderTasks(s.todo || [])
  $('view-now').textContent = s.view && s.view.server ? (s.view.chosen && s.view.chosen > s.view.server ? `Teraz: ${chunks(s.view.used)} – serwer pozwala na ${s.view.server}` : `Teraz: ${chunks(s.view.used)} (serwer pozwala na ${s.view.server})`) : ''
  // paski życia i głodu, etap gry, lekcje
  const online = s.state === 'online'
  $('bot-bars').classList.toggle('hidden', !online)
  if (online) {
    $('bar-hp').style.width = Math.max(0, Math.min(100, (s.health || 0) * 5)) + '%'; $('bar-hp').parentElement.classList.toggle('low', s.health <= 8)
    $('bar-food').style.width = Math.max(0, Math.min(100, (s.food || 0) * 5)) + '%'; $('bar-food').parentElement.classList.toggle('low', s.food <= 6)
  }
  $('stage').textContent = s.stage ? s.stage.text : online ? '—' : 'Etap gry pojawi się, gdy bot będzie w grze.'
  $('stage').classList.toggle('behind', !!(s.stage && s.stage.behind))
  // 3.6.14: Instinct++ – na panelu i w zakładce Model AI
  if (s.instinct && s.instinct.known) { const t = `Zna ${s.instinct.known} próśb, ${s.instinct.ready} robi już sam, bez modelu.`; for (const id of ['instinct-stat', 'instinct-stat2']) if ($(id) && $(id).dataset.k !== t) { $(id).dataset.k = t; $(id).textContent = t } }
  const kk = JSON.stringify(s.learned || [])
  if (kk !== $('learned').dataset.k) {
    $('learned').dataset.k = kk; $('learned').innerHTML = ''
    if (!(s.learned || []).length) li($('learned'), 'Jeszcze nic – uczy się z każdego udanego planu.', 'muted')
    for (const l of s.learned || []) li($('learned'), `${l.goal}${l.uses > 1 ? ' (×' + l.uses + ')' : ''}`)
  }
  const lk = JSON.stringify(s.lessons || [])
  if (lk !== $('lessons').dataset.k) {
    $('lessons').dataset.k = lk; $('lessons').innerHTML = ''
    if (!(s.lessons || []).length) li($('lessons'), 'Na razie nic mu się nie popsuło.', 'muted')
    for (const l of s.lessons || []) li($('lessons'), `${l.what}: ${l.why}${l.n > 1 ? ' (×' + l.n + ')' : ''}`)
  }
  const m = s.mind || {}
  $('bridge-state').innerHTML = m.claudeListening ? '<span class="dot ok"></span>Claude w aplikacji słucha' : '<span class="dot bad"></span>Claude w aplikacji nie słucha'
  if (S) {
    const names = { ollama: 'Lokalny (Ollama)', 'claude-app': 'Aplikacja Claude', anthropic: 'Claude API', openai: 'API OpenAI' }
    // kropka: zielona = model odpowie (Claude słucha albo model gotowy), czerwona = wybrany model nie działa (np. Ollama wyłączona), żółta = tylko proste polecenia
    const dot = m.claudeListening || (m.thinker && m.ready !== false) ? 'ok' : m.thinker ? 'bad' : 'warn'
    $('ai-state').innerHTML = S.ai.enabled === false ? 'AI wyłączone' : `<span class="dot ${dot}"></span>` + (m.claudeListening ? 'Claude słucha' : m.thinker ? names[S.ai.provider === 'claude-app' ? (S.ai.fallback || {}).provider : S.ai.provider] || 'model' : 'Tylko proste polecenia')
    $('ai-detail').textContent = m.thinking ? 'myśli…' : (m.claudeListening ? 'przez folder-most' : m.thinker && m.ready === false ? m.readyWhy : m.thinker ? (S.ai.provider === 'claude-app' ? 'zapasowy: ' + ((S.ai.fallback || {}).model || '') : S.ai.model || '') : S.ai.provider === 'claude-app' ? 'otwórz czat w aplikacji Claude' : '—')
  }
  if (s.code) showCode(s.code)
  const key = JSON.stringify([s.doing, s.step, s.paused, s.job, s.queue, s.lastFail, s.places, s.buildings, s.world])
  if (key === lastPanel) return
  lastPanel = key
  $('world-key').textContent = s.world || ''
  if (s.state !== 'online') { $('doing').textContent = '—'; $('doing-detail').textContent = '—'; $('queue').innerHTML = ''; return }
  $('doing').textContent = esc(s.doing)
  $('doing-detail').textContent = [s.step, (s.paused || []).length ? 'wstrzymane: ' + s.paused.join(', ') : '', s.job ? `dla: ${s.job.for}` + (s.job.progress ? ` · ${s.job.progress}` : '') : '', s.lastFail ? `ostatnio nie wyszło: ${s.lastFail.label} – ${s.lastFail.why}` : ''].filter(Boolean).join(' · ') || '—'
  const q = $('queue'); q.innerHTML = ''
  for (const j of s.queue || []) li(q, `${j.label} [${j.status}]`)
  const P = s.places || {}
  const f = (p) => p ? p.join(' ') : '—'
  $('places').textContent = `baza: ${f(P.base)} · moje łóżko: ${f(P.beds && P.beds.mine)} · twoje łóżko: ${f(P.beds && P.beds.owner)} · skrzynie: ${P.chests || 0}` + (P.farm ? ` · pole: ${f(P.farm)}` : '') + (P.named && P.named.length ? ` · miejsca: ${P.named.join(', ')}` : '')
  const b = $('buildings'); b.innerHTML = ''
  for (const x of s.buildings || []) li(b, `${x.name} (${x.owner}${x.status ? ', ' + x.status : ''})`)
}
claude.onStatus(renderStatus)
claude.invoke('bot:status').then(renderStatus)

$('btn-selftest').onclick = async () => {
  $('selftest').textContent = 'Sprawdzam…'
  const r = await claude.invoke('bot:test')
  $('selftest').textContent = r.summary || '—'
  if (r.items) for (const it of r.items) addLog(`${it.ok ? '✓' : '✗'} ${it.name}${it.info ? ' – ' + it.info : ''}`, it.ok ? '' : 'WARN')
}
async function showView (mode, at) {
  $('view-box').textContent = 'Rysuję…'
  const r = await claude.invoke('bot:view', mode, at)
  if (!r.ok) { $('view-box').textContent = r.error; return }
  $('view-box').innerHTML = ''
  const img = document.createElement('img'); img.src = r.png; img.className = 'map'; $('view-box').appendChild(img)
}
$('view-top').onclick = () => showView('top', 'owner')
$('view-side').onclick = () => showView('side', 'bot')

// ---------- aplikacja: wersja, aktualizacje, tryb dewelopera ----------
// rodzaj wydania z samych numerów: inna 1. liczba = duża aktualizacja, 2. = aktualizacja, tylko 3. = poprawka
function releaseKind (cur, next) {
  const a = String(cur || '').replace(/-dev$/, '').split('.').map(Number), b = String(next || '').split('.').map(Number)
  if (b[0] !== a[0]) return { what: 'duża aktualizacja', button: 'Zaktualizuj (duża aktualizacja)' }
  if (b[1] !== a[1]) return { what: 'aktualizacja', button: 'Zaktualizuj' }
  return { what: 'poprawka błędów', button: 'Dodaj poprawkę' }
}
let codeVersion = ''
let bannerUrl = ''
let canFull = false // powłoka 2.8.3+ umie sama pobrać pełną wersję i uruchomić się ponownie
// pełna aktualizacja: pobranie całej aplikacji + ponowne uruchomienie (starsza aplikacja → strona wydania z aktualizatorem)
async function fullUpdate (el) {
  if (!canFull) { claude.openUrl(bannerUrl); return }
  if (el) el.textContent = 'Pobieram – aplikacja uruchomi się ponownie…'
  const r = await claude.invoke('update:full')
  if (!r.ok) { if (el) el.textContent = '✗ ' + r.error; if (r.old) claude.openUrl(bannerUrl) }
}
function needsReinstall (r) {
  bannerUrl = r.url || 'https://github.com/' + (S && S.app.updateRepo || 'piotrekkulik2014-byte/craftmate') + '/releases/latest'
  $('update-banner-ver').textContent = r.version ? `(jest ${r.version}${canFull ? ' – wymaga ponownego uruchomienia aplikacji' : ''})` : ''
  $('update-banner-btn').textContent = canFull ? releaseKind(codeVersion, r.version).button.replace('Dodaj poprawkę', 'Zaktualizuj') : 'Pobierz nową wersję'
  $('update-banner').classList.remove('hidden')
}
$('update-banner-btn').onclick = () => fullUpdate($('update-banner-ver'))
const KIND = { bundle: 'zainstalowany', patch: 'zaktualizowany', dev: 'TRYB DEWELOPERA' }
function showCode (c) {
  $('side-ver').textContent = c.version
  $('code-version').textContent = 'Craftmate ' + c.version
  $('code-detail').textContent = `wersja z GitHuba · aplikacja (biblioteki): ${c.appVersion || '—'} · kod: ${KIND[c.kind] || c.kind}`
  codeVersion = c.version; canFull = !!c.fullUpdate
}
claude.invoke('app:info').then(showCode)
$('btn-update-check').onclick = async () => {
  if (val('updateRepo') !== (S.app.updateRepo || '')) await save()
  $('update-result').textContent = 'Sprawdzam…'
  const r = await claude.invoke('update:check')
  $('btn-update-apply').classList.add('hidden')
  if (!r.ok) { $('update-result').textContent = '✗ ' + r.error; return }
  if (r.upToDate) { $('update-result').textContent = `✓ masz najnowszą (${r.version})`; return }
  const k = releaseKind(codeVersion, r.version)
  if (r.patch) { $('update-result').textContent = `Jest ${r.version} – ${k.what}, zalecana (${Math.max(1, Math.round(r.size / 1024))} KB)`; $('btn-update-apply').textContent = k.button; $('btn-update-apply').classList.remove('hidden'); return }
  needsReinstall(r)
  if (canFull) { $('update-result').textContent = `Jest ${r.version} – ${k.what}, zalecana; wymaga ponownego uruchomienia aplikacji.`; $('btn-update-apply').textContent = k.button.replace('Dodaj poprawkę', 'Zaktualizuj'); $('btn-update-apply').dataset.full = '1'; $('btn-update-apply').classList.remove('hidden'); return }
  $('update-result').innerHTML = ''
  $('update-result').append(`Jest ${r.version} – ${k.what}, zalecana; potrzebna nowa wersja aplikacji. `)
  const a = document.createElement('button'); a.className = 'link'; a.textContent = 'Otwórz stronę wydania'; a.onclick = () => claude.openUrl(r.url); $('update-result').appendChild(a)
}
$('btn-update-apply').onclick = async () => {
  if ($('btn-update-apply').dataset.full) return fullUpdate($('update-result'))
  $('update-result').textContent = 'Pobieram…'; const r = await claude.invoke('update:apply'); $('update-result').textContent = r.ok ? `✓ gotowe: ${r.applied} – przeładowuję` : '✗ ' + r.error
}
$('btn-dev-open').onclick = () => claude.invoke('dev:open')
// formularze zgłoszeń na GitHubie: wersja i system wpisują się same (pola formularza po id)
const ghRepo = () => (S && S.app.updateRepo) || 'piotrekkulik2014-byte/craftmate'
const OS = /Mac/i.test(navigator.platform) ? 'macOS' : /Win/i.test(navigator.platform) ? 'Windows' : 'Linux'
// 3.5: „Zgłoś błąd” najpierw pakuje dziennik, zdarzenia, stan i zdjęcie (bez adresu serwera i kluczy) i pokazuje
// paczkę w Finderze – wystarczy ją przeciągnąć do formularza
document.querySelectorAll('.gh-form').forEach(b => {
  b.onclick = async () => {
    const q = new URLSearchParams({ template: b.dataset.form })
    if (b.dataset.form === '1-blad.yml') {
      q.set('wersja', codeVersion || ''); q.set('system', OS)
      const pk = await claude.invoke('report:pack').catch(() => null)
      const lines = []
      if (pk && pk.ok) { lines.push('Przeciągnij tu paczkę ' + pk.name + ' (otworzyła się w Finderze).'); addLog('Paczka do zgłoszenia: ' + pk.path) }
      if (perf) lines.push('RAM procesu ' + perf.rss + ' MiB', ...perf.rows.map(r => r.name + ' ' + r.rate + ' ms/s, max ' + r.peak))
      if (lines.length) q.set('pliki', lines.join('\n'))
    }
    claude.openUrl(`https://github.com/${ghRepo()}/issues/new?${q}`)
  }
})
$('btn-gh-issues').onclick = () => claude.openUrl(`https://github.com/${ghRepo()}/issues`)
$('btn-bridge-files').onclick = () => claude.invoke('bridge:open')

// ---------- ALFA: wersje algorytmów i eksperymenty ----------
let LAB = null
async function fillLab () {
  const r = await claude.invoke('lab:info'); LAB = r.catalog; const lab = r.lab || {}
  for (const id of ['lab-exps', 'core-exps', 'server-exps']) if ($(id)) $(id).innerHTML = ''
  for (const e of LAB.experiments) {
    // każdy przełącznik w swojej zakładce: jądro → Aplikacja, komendy na serwerze → Serwer, reszta → Alfa
    const ex = $(e.group === 'core' ? 'core-exps' : e.group === 'server' ? 'server-exps' : 'lab-exps') || $('lab-exps')
    const wrap = document.createElement('div'); wrap.className = 'exp'
    const l = document.createElement('label'); l.className = 'switch field tg-row'
    const i = document.createElement('input'); i.type = 'checkbox'; i.id = 'lab-' + e.id; i.checked = lab[e.id] === true
    const name = document.createElement('em'); name.className = 'f-name'; name.textContent = e.name
    l.append(i, document.createElement('span'), name)
    const more = document.createElement('details'); const sum = document.createElement('summary'); sum.textContent = 'Co to robi i jak przetestować'
    const p1 = document.createElement('p'); p1.textContent = e.desc
    const p2 = document.createElement('p'); p2.append(document.createTextNode('Jak przetestować: '), document.createTextNode(e.howto)) // osobno – każde ma tłumaczenie
    more.append(sum, p1, p2); wrap.append(l, more); ex.appendChild(wrap)
  }
}
function collectLab () {
  if (!LAB) return S.lab || {}
  const lab = { ...(S.lab || {}) }
  for (const e of LAB.experiments) if ($('lab-' + e.id)) lab[e.id] = $('lab-' + e.id).checked
  return lab
}
// zapis ustawień + przełączników (Serwer, Aplikacja, Alfa); zmiana kanału → od razu wersja z nowego kanału
async function saveLab (out) {
  out = out || 'lab-result'
  const chBefore = (S.app || {}).updateChannel === 'jasdeverp' ? 'jasdeverp' : 'main'
  S = { ...collect(), lab: collectLab() }; await claude.saveSettings(S); S = await claude.getSettings(); updateAiCard()
  $(out).textContent = 'Zapisano – działa od razu.'; setTimeout(() => { $(out).textContent = '' }, 5000)
  if ((S.app.updateChannel === 'jasdeverp' ? 'jasdeverp' : 'main') !== chBefore) {
    showChannels(); $(out).textContent = 'Kanał zmieniony – sprawdzam aktualizacje…'
    const r = await claude.invoke('update:check')
    if (r && r.patch) { $(out).textContent = `Pobieram ${r.version} z kanału ${chName(r.channel)}…`; await claude.invoke('update:apply') } else if (r && r.full) needsReinstall(r); else $(out).textContent = r && r.ok ? `Na kanale ${chName(r.channel)} masz już najnowszą wersję.` : 'Aktualizacja: ' + ((r && r.error) || 'błąd')
  }
}
$('btn-save-lab').onclick = () => saveLab('lab-result')
// kanał aktualizacji: nazwa dla człowieka + co jest domyślne i co teraz działa
const chName = (c) => !c ? 'main' : c
async function showChannels () {
  const c = await claude.invoke('update:channels').catch(() => null)
  if (!c) { $('channel-info').textContent = 'Wybór kanału zadziała po pobraniu pełnej wersji aplikacji (2.8.2+).'; return }
  $('channel-info').textContent = `Teraz działa kod z kanału: ${chName(c.running)}`
}
$('btn-lab-report').onclick = async () => {
  const lab = collectLab(); const on = LAB.experiments.filter(e => lab[e.id]).map(e => e.name)
  const txt = `Raport z testu Alfa – Craftmate ${$('side-ver').textContent}\nWłączone eksperymenty: ${on.join(', ') || 'żadne'}\n\nCo działało:\n- \n\nCo nie działało (co bot robił, gdzie stał):\n- \n\nCzy gotowe do pełnego wydania? tak / nie`
  await claude.copy(txt); $('lab-result').textContent = 'Skopiowano – uzupełnij i wklej mi w czacie.'
}
document.querySelector('nav button[data-tab="lab"]').addEventListener('click', fillLab)
$('btn-aiview').onclick = () => claude.invoke('view:open')
$('open-aiview').onclick = () => claude.invoke('view:open')
claude.on('update', (m) => {
  if (m.applied) addLog(`Zainstalowano: ${m.from ? releaseKind(m.from, m.applied).what : 'aktualizacja'} ${m.applied}.`)
  else if (m.progress) { addLog(m.progress); $('update-result').textContent = m.progress; $('update-banner-ver').textContent = m.progress }
  else if (m.error) addLog(m.error, 'ERROR')
  else if (m.later) { addLog(`Jest nowa wersja ${m.version}. Zainstaluje się przy następnym uruchomieniu aplikacji (albo teraz: Aplikacja → Aktualizacje).`); $('update-result').textContent = `Jest ${m.version} – zainstaluje się przy następnym uruchomieniu` }
  else if (m.full) { needsReinstall(m); addLog(m.auto ? `Jest ${m.version} – pobieram i uruchamiam aplikację ponownie…` : `Jest ${m.version} – aktualizacja wymaga ponownego uruchomienia aplikacji (przycisk u góry).`, 'WARN') }
})

// ---------- lista zadań ----------
let lastTasks = ''
function renderTasks (tasks) {
  const key = JSON.stringify(tasks)
  if (key === lastTasks) return
  lastTasks = key
  const ul = $('task-list')
  ul.innerHTML = ''
  if (!tasks.length) { ul.innerHTML = '<li class="muted">Lista jest pusta.</li>'; return }
  for (const t of tasks) {
    const li = document.createElement('li')
    const span = document.createElement('span')
    span.className = 't'
    span.textContent = `#${t.id} ${t.text}`
    const run = document.createElement('button'); run.textContent = 'Teraz'
    run.onclick = async () => { const r = await claude.runTask(t.id); if (!r.ok) addLog(r.error, 'WARN'); else if (r.thinking) addLog('Przekazane do przemyślenia: ' + t.text) }
    const del = document.createElement('button'); del.textContent = 'Usuń'
    del.onclick = () => claude.removeTask(t.id)
    li.append(span, run, del)
    ul.appendChild(li)
  }
}
$('task-form').onsubmit = async (e) => { e.preventDefault(); const t = val('task-input'); if (t) { await claude.addTask(t); $('task-input').value = '' } }

$('open-data').onclick = () => claude.openData()
$('open-wizard').onclick = () => openWizard()

// ---------- logowanie Microsoft (konto bota) ----------
let msaUrl = ''
claude.onMsa(m => { msaUrl = m.url; $('msa-code').textContent = m.code; $('msa').classList.add('show') })
$('msa-open').onclick = () => claude.openUrl(msaUrl)
$('msa-close').onclick = () => $('msa').classList.remove('show')

// ---------- kreator pierwszego uruchomienia ----------
let step = 1
function showStep () {
  document.querySelectorAll('.wiz-step').forEach(s => s.classList.toggle('show', Number(s.dataset.step) === step))
  $('wiz-step-label').textContent = `Krok ${step} z 4`; $('wiz-bar').style.width = (step * 25) + '%'
  $('w-back').style.visibility = step === 1 ? 'hidden' : 'visible'
  $('w-next').textContent = step === 4 ? 'Zakończ' : 'Dalej'
  $('w-err').textContent = ''
  if (step === 3) wizModels()
  if (step === 4) $('w-hint').textContent = 'pomoc'
}
async function wizModels (selected) {
  const url = S.ai.ollamaUrl
  const r = await claude.ollamaModels(url)
  OLL = r.ok ? r : { models: [] }; fillPick()
  const inp = $('w-ollama-model')
  if (selected) inp.value = selected
  else if (!inp.value) inp.value = (r.ok && r.models[0]) || r.recommendation?.model || ''
  inp.placeholder = r.ok ? 'model, np. qwen3:4b' : r.error
  showOllamaRecommendation('w-ollama-rec', r, url, wizModels)
}
$('w-refresh').onclick = () => wizModels()
$('w-ping').onclick = async () => {
  $('w-ping-res').textContent = 'Sprawdzam…'
  const r = await claude.ping(val('w-host'), num('w-port') || 25565)
  $('w-ping-res').textContent = r.online ? `✓ ${r.version}, graczy: ${r.count}/${r.max}` : `✗ ${r.error}`
}
$('w-back').onclick = () => { if (step > 1) { step--; showStep() } }
$('w-next').onclick = async () => {
  if (step === 1 && !/^[A-Za-z0-9_]{3,16}$/.test(val('w-owner'))) return ($('w-err').textContent = 'Wpisz swój nick (3–16 znaków: litery, cyfry, _).')
  if (step === 1 && !/^[A-Za-z0-9_]{3,16}$/.test(val('w-username'))) return ($('w-err').textContent = 'Nazwa bota: 3–16 znaków (litery, cyfry, _).')
  if (step === 2 && !val('w-host') && !chk('w-lan')) return ($('w-err').textContent = 'Wpisz adres serwera albo zaznacz świat LAN.')
  if (step < 4) { step++; showStep(); return }
  const prov = document.querySelector('input[name=w-provider]:checked').value
  S = {
    ...S,
    server: { ...S.server, host: val('w-host'), port: num('w-port') || 25565, version: 'auto', lan: chk('w-lan') },
    bot: { ...S.bot, owner: val('w-owner'), username: val('w-username'), auth: $('w-auth').value },
    ai: prov === 'later' ? S.ai : { ...S.ai, provider: prov, model: prov === 'ollama' ? ($('w-ollama-model').value || S.ai.model) : 'claude (aplikacja)', models: { ...(S.ai.models || {}), ollama: $('w-ollama-model').value || (S.ai.models || {}).ollama } },
    app: { ...S.app, autoJoin: $('w-auto').checked, configured: true }
  }
  await claude.saveSettings(S)
  S = await claude.getSettings()
  fill()
  $('wizard').classList.remove('show')
  ping()
  const wm = $('w-ollama-model').value.trim()
  if (prov === 'ollama' && wm && OLL.ok && !installed(wm)) pull(wm, S.ai.ollamaUrl) // wybrany model jeszcze niepobrany → pobierz (pasek na dole)
}
function openWizard () {
  $('w-owner').value = S.bot.owner || ''
  $('w-username').value = S.bot.username || 'Craftmate'
  $('w-host').value = S.server.host || ''
  $('w-port').value = S.server.port || 25565
  $('w-auth').value = S.bot.auth || 'offline'
  $('w-lan').checked = !!S.server.lan
  step = 1; showStep()
  $('wizard').classList.add('show')
}

// ---------- SKIN BOTA (3.6.7) ----------
let SKIN_DATA // undefined = bez zmian; base64 nowo wybranego pliku
// postać z przodu z pliku skina (głowa, tułów, ręce, nogi), jak w grze; stary skin 64×32 ma lewą rękę/nogę jak prawą
function drawSkin (src) {
  const img = new Image()
  img.onload = () => {
    const c = $('skin-preview').getContext('2d'); c.imageSmoothingEnabled = false; c.clearRect(0, 0, 16, 32)
    const old = img.height === 32
    const part = (sx, sy, w, h, dx, dy) => c.drawImage(img, sx, sy, w, h, dx, dy, w, h)
    part(8, 8, 8, 8, 4, 0); part(20, 20, 8, 12, 4, 8); part(44, 20, 4, 12, 0, 8)
    old ? part(44, 20, 4, 12, 12, 8) : part(36, 52, 4, 12, 12, 8)
    part(4, 20, 4, 12, 4, 20); old ? part(4, 20, 4, 12, 8, 20) : part(20, 52, 4, 12, 8, 20)
    if (!old) part(40, 8, 8, 8, 4, 0) // druga warstwa głowy (np. kask)
  }
  img.src = src
}
const skinShow = () => {
  const sk = S.skin || {}; const mode = $('skin-mode').value
  $('skin-file-row').classList.toggle('hidden', mode !== 'plik')
  const data = SKIN_DATA !== undefined ? SKIN_DATA : sk.data
  drawSkin(mode === 'plik' && data ? 'data:image/png;base64,' + data : '../core/assets/skin-ai.png')
  $('skin-preview').classList.toggle('off', mode === 'brak')
}
function fillSkin () { $('skin-mode').value = (S.skin || {}).mode || 'ai'; SKIN_DATA = undefined; $('skin-file-note').textContent = (S.skin || {}).data ? 'Plik wgrany' : ''; skinShow() }
$('skin-mode').onchange = skinShow
$('skin-file').onchange = () => {
  const f = $('skin-file').files[0]; if (!f) return
  const rd = new FileReader()
  rd.onload = () => {
    const b = new Uint8Array(rd.result); const dv = new DataView(rd.result)
    const w = b.length > 24 ? dv.getUint32(16) : 0; const h = b.length > 24 ? dv.getUint32(20) : 0
    if (dv.getUint32(0) !== 0x89504e47 || w !== 64 || (h !== 64 && h !== 32) || b.length > 24 * 1024) { $('skin-file-note').textContent = 'To nie jest skin: potrzebny PNG 64×64 (do 24 KB)'; return }
    let bin = ''; b.forEach(x => { bin += String.fromCharCode(x) }); SKIN_DATA = btoa(bin)
    $('skin-file-note').textContent = 'Plik gotowy – kliknij Zapisz'; skinShow()
  }
  rd.readAsArrayBuffer(f)
}

// ---------- REGULAMIN I PRYWATNOŚĆ (3.6.4) ----------
// Przy pierwszym uruchomieniu (i gdy zmieni się wersja dokumentów) trzeba je zaakceptować, zanim cokolwiek ruszy.
// Udostępnianie danych jest osobno i jest opcjonalne – domyślnie wyłączone; na razie zapisujemy tylko wybór.
const PR = window.PRAWO || null
const legalOk = () => !PR || ((S.legal || {}).accepted === PR.wersja)
const docLang = () => { const a = (S.app || {}).lang; const sys = (navigator.language || 'pl').slice(0, 2); return ((!a || a === 'auto') ? sys : a) === 'pl' ? 'pl' : 'en' }
let legalDone = null
function showDoc (which) {
  if (!PR) return
  document.querySelectorAll('#legal .legal-tabs button').forEach(b => b.classList.toggle('on', b.dataset.doc === which))
  const box = $('legal-doc'); box.innerHTML = PR[which][docLang()] || PR[which].en; box.scrollTop = 0
}
function openLegal (read, which = 'regulamin') {
  $('legal').classList.toggle('read', !!read)
  $('legal-title').textContent = read ? 'Regulamin i prywatność' : ((S.legal || {}).accepted ? 'Regulamin się zmienił' : 'Zanim zaczniesz')
  $('legal-intro').classList.toggle('hidden', !!read)
  $('legal-ok').checked = false; $('legal-yes').disabled = true
  $('legal-share').checked = (S.privacy || {}).share === true
  showDoc(which)
  $('legal').classList.add('show')
  return new Promise((resolve) => { legalDone = resolve })
}
function fillPrivacy () {
  if (!$('share-data')) return
  $('share-data').checked = (S.privacy || {}).share === true
  const L = S.legal || {}
  $('legal-when').textContent = L.at ? `Zaakceptowane: ${new Date(L.at).toLocaleDateString()} (wersja dokumentów ${L.accepted})` : ''
}
document.querySelectorAll('#legal .legal-tabs button').forEach(b => { b.onclick = () => showDoc(b.dataset.doc) })
document.querySelectorAll('[data-legal]').forEach(b => { b.onclick = () => openLegal(true, b.dataset.legal) })
$('legal-doc').addEventListener('click', (e) => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); if (/^https:\/\//.test(a.href)) claude.openUrl(a.href) })
$('legal-ok').onchange = () => { $('legal-yes').disabled = !$('legal-ok').checked }
$('legal-yes').onclick = async () => {
  S = { ...S, legal: { accepted: PR.wersja, at: new Date().toISOString() }, privacy: { ...(S.privacy || {}), share: $('legal-share').checked } }
  await claude.saveSettings(S); S = await claude.getSettings(); fillPrivacy()
  $('legal').classList.remove('show'); if (legalDone) legalDone(true)
}
$('legal-no').onclick = () => { claude.invoke('app:quit').catch(() => window.close()) }
$('legal-close').onclick = () => { $('legal').classList.remove('show'); if (legalDone) legalDone(false) }
$('share-data').onchange = async () => { S = { ...S, privacy: { ...(S.privacy || {}), share: $('share-data').checked } }; await claude.saveSettings(S); S = await claude.getSettings(); fillPrivacy() }

// ---------- start ----------
;(async () => {
  S = await claude.getSettings()
  fill(); fillPrivacy(); fillSkin()
  if (!legalOk()) await openLegal(false) // najpierw regulamin; bez akceptacji dalej nie idziemy
  if (!S.app.configured || !S.bot.owner || (!S.server.host && !S.server.lan)) openWizard() // przy pierwszym uruchomieniu trzeba skonfigurować
  else ping()
})()

$('btn-lessons-clear').dataset.wipe = 'lessons'
// ---------- PORZĄDKI: każdy przycisk z data-wipe pyta „na pewno?”, potem czyści pamięć TEGO świata ----------
const WIPE_ASK = {
  jobs: 'Porzucić wszystkie zadania? Bot przerwie to, co teraz robi.',
  todo: 'Usunąć wszystkie punkty z listy zadań?',
  lessons: 'Na pewno zapomnieć lekcje z porażek?',
  skills: 'Na pewno zapomnieć umiejętności (udane plany)?',
  chat: 'Na pewno zapomnieć ostatnią rozmowę?',
  knowledge: 'Na pewno zapomnieć wszystko, czego go nauczyłeś (fakty, makra, wzory)?',
  world: 'Na pewno zapomnieć cały świat (budowle, miejsca, skrzynie, ścieżki)? Tego nie da się cofnąć.',
  all: 'Na pewno wyczyścić WSZYSTKO, co bot wie o tym świecie? Tego nie da się cofnąć.'
}
const WIPE_DONE = { jobs: 'Porzucone wszystkie zadania.', todo: 'Lista zadań wyczyszczona.', lessons: 'Lekcje wyczyszczone – bot zaczyna od nowa.', skills: 'Umiejętności zapomniane.', chat: 'Rozmowa zapomniana.', knowledge: 'Nauczone rzeczy zapomniane.', world: 'Pamięć świata wyczyszczona.', all: 'Wszystko wyczyszczone – bot zaczyna w tym świecie od zera.' }
const T_ = (t) => (window.i18n && window.i18n.t ? window.i18n.t(t) : t)
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-wipe]'); if (!b) return
  const what = b.dataset.wipe
  if (!window.confirm(T_(WIPE_ASK[what]))) return
  b.disabled = true
  try {
    const r = await claude.invoke('data:wipe', what)
    addLog(r && r.ok ? WIPE_DONE[what] : 'Nie udało się: ' + ((r && r.error) || '?'))
    if (what === 'lessons' || what === 'all') $('lessons').dataset.k = ''
    if (typeof refreshTasks === 'function') refreshTasks()
  } finally { b.disabled = false }
})

// ---------- PASEK „ZAPISZ”: widać, czy w zakładce są niezapisane zmiany; ⌘S zapisuje bieżącą zakładkę ----------
document.querySelectorAll('.tab > .savebar').forEach(bar => {
  const tab = bar.closest('.tab'); const btn = bar.querySelector('button.primary')
  const st = document.createElement('span'); st.className = 'save-state'; bar.append(st)
  const show = (dirty) => { bar.classList.toggle('dirty', dirty); st.textContent = dirty ? 'Niezapisane zmiany – ⌘S' : 'Wszystko zapisane' }
  show(false)
  const mark = (e) => { if (!bar.contains(e.target) && e.target.matches('input, select, textarea')) show(true) }
  tab.addEventListener('input', mark); tab.addEventListener('change', mark)
  btn.addEventListener('click', () => show(false))
})
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return
  const btn = document.querySelector('.tab.active > .savebar button.primary'); if (btn) { e.preventDefault(); btn.click() }
})
