'use strict'
// LOGIKA APLIKACJI (ładowana z „kodu”: paczka, poprawka albo ~/CraftmateBridge/kod w trybie dewelopera).
// Rejestruje kanały okna i trzyma sterownik bota. Powłoka (main.js) może ją wyładować i wczytać nową wersję
// bez zamykania aplikacji – tak działają poprawki i tryb dewelopera.
const path = require('path')
const fs = require('fs')
const { BotRunner, pingServer } = require('./runner')
const models = require('./models')
const bridge = require('./bridge')

function setup (env) {
  const { ipcMain, shell, clipboard, app, send } = env
  const S = () => env.getSettings()
  const channels = []
  const handle = (ch, fn) => { channels.push(ch); ipcMain.handle(ch, fn) }

  // repozytorium aktualizacji wpisane na stałe (starsze ustawienia mogły mieć puste pole)
  if (!S().app.updateRepo) env.saveSettings({ ...S(), app: { ...S().app, updateRepo: 'piotrekkulik2014-byte/craftmate' } })
  if (S().ai && S().ai.provider === 'chatgpt-app') env.saveSettings({ ...S(), ai: { ...S().ai, provider: 'ollama', model: (S().ai.models || {}).ollama || S().ai.model } }) // tryb ChatGPT był tylko na kanale Jasia
  // 3.0.0: nowe jądro włączone raz przy aktualizacji (planer celów, kanały akcji, trasy jądra 3.0); w Alfie da się wyłączyć
  if (!(S().lab || {}).v3) env.saveSettings({ ...S(), lab: { ...(S().lab || {}), v3: true, goals29: true, channels29: true, kernel30: true } })
  // 3.6.14: Instinct++ włączony raz przy aktualizacji (potem da się go wyłączyć w eksperymentach)
  if ((S().lab || {}).instinctpp === undefined) env.saveSettings({ ...S(), lab: { ...(S().lab || {}), instinctpp: true } })
  const runner = new BotRunner(S, { dataDir: env.dataDir, devMode: env.devMode, codeInfo: env.codeInfo })
  // 3.5: drużyna – dodatkowe boty (każdy we własnym kontekście; łączą się razem z głównym)
  require('./v2/lib/kumple').version = (env.codeInfo && env.codeInfo.version) || ''
  // stan drużyny jedzie razem ze stanem głównego bota (nowe zdarzenie wymagałoby nowej powłoki aplikacji)
  const sendStatus = (s) => send('status', Object.assign(s || runner.status(), { code: info(), team: team ? team.summary() : null }))
  let team = null
  team = require('./team').createTeam({ S, main: runner, send: (ev, d) => ev === 'bots' ? sendStatus() : send(ev, d), dataDir: env.dataDir, codeInfo: env.codeInfo, makeRunner: (getCfg, nick) => new BotRunner(getCfg, { dataDir: env.dataDir, devMode: false, codeInfo: env.codeInfo, extra: nick }) })
  const allRunners = () => team.runners()
  // numer instalacji aplikacji (craftmateShell; starsze paczki: stara nazwa klucza) – rośnie tylko, gdy aktualizacja wymaga zainstalowania aplikacji od nowa
  const shellPkg = (() => { try { return require.main.require('./shell/code').PKG } catch (e) { return {} } })()
  // wersja aplikacji = wersja pełnej instalacji (biblioteki + powłoka), kod może być nowszy z poprawki
  const info = () => Object.assign({}, env.codeInfo, { appNo: shellPkg.craftmateShell || shellPkg.claudeShell || 1, appVersion: shellPkg.version || '', fullUpdate: !!(env.updates && env.updates.full) })
  // 3.4.0 (#22): Mac nie usypia się z bezczynności, gdy bot gra (ekran może zgasnąć); sen i wybudzenie → sterownik
  const E = (() => { try { return require('electron') } catch (e) { return {} } })()
  let awake = null
  const keepAwake = (on) => {
    if (!E.powerSaveBlocker) return
    if (on && awake == null) awake = E.powerSaveBlocker.start('prevent-app-suspension')
    else if (!on && awake != null) { try { E.powerSaveBlocker.stop(awake) } catch (e) {} awake = null }
  }
  const onSuspend = () => { runner.onSuspend(); team.onSuspend() }; const onResume = () => { runner.onResume(); team.onResume() }
  if (E.powerMonitor) { E.powerMonitor.on('suspend', onSuspend); E.powerMonitor.on('resume', onResume) }
  runner.on('status', (s) => { keepAwake(s.state === 'online' || s.state === 'connecting') })
  runner.on('status', (s) => sendStatus(s))
  runner.on('server', (s) => send('server', s))
  runner.on('chat', (c) => send('chat', c))
  runner.on('msa', (m) => send('msa', m))
  runner.on('log', (l) => send('log', l))
  runner.on('reload', () => env.reloadCode('nowa wersja rdzenia'))
  // 3.6.4: bot nie wchodzi do gry, dopóki regulamin i polityka prywatności nie są zaakceptowane w oknie
  const legalOk = () => !!(S().legal && S().legal.accepted)
  if (S().app.autoJoin && legalOk()) runner.setAuto(true)
  // podgląd „co widzi AI” (zmiana portu albo wyłączenie działa od razu po zapisie)
  let viewPort = 0; let stopWeb = () => {}
  const startWeb = () => {
    const want = S().app.webView !== false ? (Number(S().app.viewPort) || 3007) : 0
    if (want === viewPort) return
    try { stopWeb() } catch (e) {}
    viewPort = want; stopWeb = want ? bridge.web(runner, require('./v2/lib/util'), { port: want }) : () => {}
  }
  startWeb()
  if (env.resume && legalOk()) runner.start()

  handle('settings:get', () => S())
  handle('settings:save', (e, s) => {
    const conn = (x) => JSON.stringify([{ ...x.server, viewDistance: 0 }, x.bot.username, x.bot.auth]) // zasięg widzenia zmienia się bez ponownego łączenia
    const before = conn(S())
    const devBefore = !!S().app.devMode
    const idle = () => (S().behavior || {}).idleWork !== false
    const idleBefore = idle()
    env.saveSettings(s)
    runner._prepare()
    runner.applyView()
    if (idle() !== idleBefore) runner.flags.idleWork = idle() // 3.4.1 (#71): od razu, bez ponownego łączenia
    runner.setAuto(!!S().app.autoJoin && legalOk())
    team.sync()
    if (devBefore !== !!S().app.devMode) setTimeout(() => env.setDevMode(!!S().app.devMode), 200)
    startWeb()
    return { ok: true, restart: runner.state === 'online' && before !== conn(S()) }
  })
  handle('bot:status', () => ({ ...runner.status(), code: info(), team: team.summary() }))
  handle('bot:start', () => { if (!legalOk()) return false; runner.start(); return true })
  handle('bot:stop', () => { runner.stop(); return true })
  handle('bot:restart', () => { runner.restart(); return true })
  handle('bot:say', (e, text) => { runner.say(String(text).slice(0, 240)); return true })
  handle('bot:test', () => runner.selfTest())
  handle('bot:view', (e, mode, at) => {
    const r = runner.view(mode, at)
    if (r.ok) try { r.png = 'data:image/png;base64,' + fs.readFileSync(r.file).toString('base64') } catch (err) { return { ok: false, error: err.message } }
    return r
  })
  handle('server:ping', (e, host, port) => pingServer(host, Number(port)))
  handle('lan:scan', () => runner.scanLan())
  handle('model:test', async (e, ai) => { try { return await models.testModel(ai) } catch (err) { return { ok: false, error: err.message } } })
  handle('ollama:models', async (e, url) => {
    const recommendation = models.localModelRecommendation(url, undefined, S().ai.localPower)
    try { return Object.assign(await models.listModels(url), { recommendation }) } catch (err) { return { ok: false, error: 'Ollama nie odpowiada: ' + err.message, recommendation } }
  })
  handle('ollama:pull', (e, url, model) => models.pullModel(url, model))
  handle('ollama:progress', () => models.pullProgress())
  handle('ollama:cancel', (e, model) => models.cancelPull(model))
  handle('ollama:pullRecommended', async (e, url) => {
    try { return { ok: true, model: await models.pullRecommendedModel(url) } } catch (err) { return { ok: false, error: err.message } }
  })
  handle('tasks:add', (e, text) => runner.addTask(text))
  handle('lessons:clear', () => runner.wipe('lessons').ok)
  handle('data:wipe', (e, what) => runner.wipe(String(what)))
  handle('tasks:remove', (e, id) => { runner.removeTask(id); return true })
  handle('tasks:run', (e, id) => runner.runTaskNow(id))
  handle('bridge:open', () => shell.openPath(bridge.ensure(S().ai)))
  handle('bridge:status', () => bridge.status(S().ai))
  handle('app:copy', (e, text) => { clipboard.writeText(String(text)); return true })
  handle('skill:save', () => {
    const target = path.join(app.getPath('downloads'), 'most-bota-minecraft.skill')
    fs.copyFileSync(path.join(__dirname, 'bridge', 'most-bota-minecraft.skill'), target)
    shell.showItemInFolder(target)
    return target
  })
  // 3.5: „Zgłoś problem” – paczka z dziennikiem, zdarzeniami, stanem i zdjęciem (bez adresu serwera i kluczy)
  handle('report:pack', async () => {
    try {
      const report = require('./report')
      const U = require('./v2/lib/util')
      const cfg = S()
      const all = allRunners()
      const botDirs = all.map(r => ({ name: r.name || (cfg.bot && cfg.bot.username) || 'bot', dir: r.botDir || U.BOTDIR || path.join(U.BRIDGE || '', 'bot') }))
      const hosts = [cfg.server && cfg.server.host, cfg.server && cfg.server.host && cfg.server.port ? cfg.server.host + ':' + cfg.server.port : null]
      const r = report.pack({ botDirs, bridge: U.BRIDGE || bridge.ensure(cfg.ai), out: path.join(U.BRIDGE || bridge.ensure(cfg.ai), 'zgloszenia'), status: all.map(x => { try { const st = x.status(); delete st.todo; delete st.learned; return st } catch (e) { return null } }), hosts, version: (env.codeInfo && env.codeInfo.version) || shellPkg.version })
      const file = await report.zip(r.path)
      shell.showItemInFolder(file)
      return { ok: true, path: file, name: path.basename(file) }
    } catch (e) { return { ok: false, error: e.message } }
  })
  handle('app:quit', () => { setTimeout(() => app.quit(), 50); return true }) // 3.6.4: „Nie akceptuję” przy regulaminie
  handle('team:status', () => team.summary())
  handle('team:say', (e, nick, text) => { team.say(String(nick), String(text)); return true })
  handle('app:openUrl', (e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true })
  handle('app:openData', () => shell.openPath(env.dataDir))
  handle('app:info', () => info())
  handle('lab:info', () => ({ catalog: require('./defaults').LAB, lab: S().lab }))
  handle('update:check', () => env.updates.check(true))
  // pełna aktualizacja przez restart (powłoka 2.8.3+); starsza aplikacja → UI odsyła do aktualizatora z GitHuba
  handle('update:full', () => env.updates.full ? env.updates.full() : { ok: false, old: true, error: 'ta instalacja nie umie się sama podmienić – pobierz Zaktualizuj-Craftmate.command z GitHuba' })
  // kanał aktualizacji (stara powłoka aplikacji nie zna kanałów → UI prosi o pełną wersję)
  handle('update:channels', () => env.updates.channels ? env.updates.channels() : null)
  handle('update:apply', () => env.updates.apply())
  handle('dev:open', () => shell.openPath(env.devDir()))
  handle('view:open', () => { if (viewPort) shell.openExternal(`http://localhost:${viewPort}`); return !!viewPort })

  // AKTUALIZACJE (3.6.7): w trakcie działania NIC się samo nie instaluje – tylko sprawdzamy i mówimy, że jest nowa
  // wersja. Instaluje się przy następnym uruchomieniu aplikacji (powłoka: updates.startup) albo po kliknięciu.
  // Wcześniej poprawka wchodziła w locie co 30 minut, bez kliknięcia i bez restartu – Piotrek 644381 tego nie chce.
  let told = ''
  async function autoUpdate () {
    if (!S().app.autoUpdate || env.codeInfo.kind === 'dev' || !env.updates) return
    const r = await env.updates.check()
    const v = r && (r.patch || r.full) ? String(r.version || '') : ''
    if (v && v !== told) { told = v; send('update', { later: true, version: r.version, full: !!r.full }) }
  }
  // Ollama uruchomiona przez nas zamyka się razem z aplikacją
  const quitOllama = () => models.stopOllama(); app.on('will-quit', quitOllama)
  const upFirst = setTimeout(autoUpdate, 4000); const upTimer = setInterval(autoUpdate, 30 * 60000)

  return {
    runner,
    wasOnline: () => runner.wanted,
    dispose () {
      clearTimeout(upFirst); clearInterval(upTimer); app.removeListener('will-quit', quitOllama)
      for (const ch of channels) ipcMain.removeHandler(ch)
      keepAwake(false)
      if (E.powerMonitor) { E.powerMonitor.removeListener('suspend', onSuspend); E.powerMonitor.removeListener('resume', onResume) }
      try { stopWeb() } catch (e) {}
      try { team.dispose() } catch (e) {}
      runner.dispose()
    }
  }
}

module.exports = { setup }
