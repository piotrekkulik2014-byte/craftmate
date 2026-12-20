'use strict'
// AKTUALIZACJE-POPRAWKI z GitHub Releases: wydanie ma plik „poprawka.json” (sam kod aplikacji, ~300 KB).
// Pasuje → pobieramy tylko go i przeładowujemy kod (bez zamykania aplikacji). Inne biblioteki/Electron →
// trzeba pobrać pełną wersję (link do wydania).
// PEŁNA AKTUALIZACJA (2.8.3, „updater”): gdy poprawka nie wystarczy (nowe biblioteki / nowa powłoka), aplikacja sama
// pobiera pełną wersję, zamyka się, mały skrypt podmienia aplikację, uruchamia ją ponownie i sprząta pliki tymczasowe.
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync, spawn } = require('child_process')
const code = require('./code')

function createUpdates (o) {
  // o: { patchDir, getSettings, current: () => ({version, kind}), reload: (why) => {}, notify: (msg) => {} }
  let last = null
  const baked = () => code.readJson(path.join(code.APP, 'update-repo.json')) || {}
  const repo = () => (o.getSettings().app.updateRepo || baked().repo || 'piotrekkulik2014-byte/craftmate').trim()
  const applied = new Map() // bezpiecznik: ta sama poprawka drugi raz w 10 min = pętla (kod jej nie używa) → stop
  // KANAŁY: '' = główny (Piotrek, wydanie „latest”), np. „jasdeverp” = wersje Jasia (stałe wydanie kanal-jasdeverp).
  // Domyślny = wbudowany przy budowaniu; w Alfie można wybrać inny (app.updateChannel: 'main' | 'jasdeverp' | brak = domyślny)
  const defaultChannel = () => code.bakedChannel()
  const channel = () => code.chosenChannel(o.getSettings())
  // kanał kodu, który teraz działa (wybór kodu zna kanały – code.choose)
  const runningChannel = () => { const c = o.current(); return c && c.channel != null ? String(c.channel) : defaultChannel() }

  // Bez API GitHuba (ma limit 60 zapytań na godzinę i odpowiada 403): plik z najnowszego wydania pobieramy
  // bezpośrednim linkiem …/releases/latest/download/poprawka.json – wersja jest w samym pliku.
  async function check () {
    if (!repo()) return { ok: false, error: 'brak repozytorium aktualizacji (Aplikacja → Repozytorium)' }
    const ch = channel()
    const page = ch ? `https://github.com/${repo()}/releases/tag/kanal-${ch}` : `https://github.com/${repo()}/releases/latest`
    const file = ch ? `https://github.com/${repo()}/releases/download/kanal-${ch}/poprawka.json` : page + '/download/poprawka.json'
    const r = await fetch(file, { headers: { 'User-Agent': 'Craftmate' } })
    if (r.status === 404) return { ok: false, error: 'nie ma jeszcze wydania z poprawką (GitHub buduje ok. 10 min) albo repozytorium jest prywatne' }
    if (!r.ok) throw new Error('GitHub: ' + r.status)
    const patch = await r.json()
    const version = String(patch.version || '')
    const cur = o.current().version.replace(/-dev$/, '')
    // inny kanał niż działający kod → bierzemy jego wersję, nawet jeśli ma niższy numer (np. Jaś 1.0.3 zamiast 2.8.1)
    // 3.4.0 (#28): przy zmianie kanału liczy się kanał, nie numer – ten sam numer na obu kanałach też przełącza
    // (tryb dewelopera ma własny kod, więc tam przełączanie nic nie zmienia)
    const switching = o.current().kind !== 'dev' && String(patch.channel || '') !== runningChannel()
    // ta sama poprawka już leży na dysku, a kod jej nie używa (np. wywaliła się przy starcie) – nie instalujemy jej w kółko
    const onDisk = code.patchInfo(o.patchDir)
    const sameOnDisk = onDisk && onDisk.version === version && String(onDisk.channel || '') === String(patch.channel || '') && onDisk.fp === patch.fp
    if (!version || (!switching && code.cmpVer(version, cur) <= 0) || (switching && sameOnDisk)) { last = null; return { ok: true, upToDate: true, version: cur, channel: ch } }
    if (patch.fp !== code.FP) { last = null; return { ok: true, version, full: true, url: page, why: 'nowe biblioteki – potrzebna pełna wersja', channel: ch } }
    last = patch
    return { ok: true, version, patch: true, size: JSON.stringify(patch).length, channel: ch, switching }
  }

  /** Zapisz poprawkę obok i podmień (atomowo); potem przeładuj kod. */
  function install (patch) {
    const files = patch.files || {}
    const tmp = o.patchDir + '.nowa'
    fs.rmSync(tmp, { recursive: true, force: true })
    for (const [rel, b64] of Object.entries(files)) {
      if (!/^(core|ui)\/[\w./-]+$/.test(rel) || rel.includes('..')) throw new Error('podejrzana ścieżka w poprawce: ' + rel)
      const f = path.join(tmp, rel)
      fs.mkdirSync(path.dirname(f), { recursive: true })
      fs.writeFileSync(f, Buffer.from(b64, 'base64'))
    }
    if (!fs.existsSync(path.join(tmp, 'core', 'app.js'))) throw new Error('niepełna poprawka')
    fs.writeFileSync(path.join(tmp, 'poprawka.json'), JSON.stringify({ version: patch.version, fp: patch.fp, channel: String(patch.channel || ''), t: Date.now() }))
    fs.rmSync(o.patchDir + '.stara', { recursive: true, force: true })
    if (fs.existsSync(o.patchDir)) fs.renameSync(o.patchDir, o.patchDir + '.stara')
    fs.renameSync(tmp, o.patchDir)
    fs.rmSync(o.patchDir + '.stara', { recursive: true, force: true })
  }

  async function apply () {
    if (!last) { const c = await check(); if (!c.patch) return c }
    const key = last.version + '|' + String(last.channel || '')
    if (Date.now() - (applied.get(key) || 0) < 600000) { last = null; return { ok: false, error: `poprawka ${key.replace('|', ' ')} była już instalowana – nie powtarzam (sprawdź kanał w Alfie)` } }
    const from = o.current().version
    install(last)
    applied.set(key, Date.now())
    const v = last.version; last = null
    o.reload('aktualizacja ' + v)
    return { ok: true, applied: v, from }
  }

  function revert () {
    fs.rmSync(o.patchDir, { recursive: true, force: true })
    o.reload('powrót do wersji z aplikacji')
    return { ok: true }
  }

  /** Pełna aktualizacja: pobierz całą aplikację z wydania, zamknij się, podmień i uruchom ponownie. */
  async function full () {
    const bundle = o.appBundle && o.appBundle()
    if (!bundle) return { ok: false, error: 'pełna aktualizacja działa tylko w zainstalowanej aplikacji (nie w trybie „npm start”)' }
    try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK) } catch (e) { return { ok: false, error: 'brak uprawnień do zapisu w ' + path.dirname(bundle) } }
    const ch = channel()
    const url = ch ? `https://github.com/${repo()}/releases/download/kanal-${ch}/Craftmate-mac-arm64.zip` : `https://github.com/${repo()}/releases/latest/download/Craftmate-mac-arm64.zip`
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'craftmate-aktualizacja-'))
    try {
      o.notify && o.notify({ progress: 'Pobieram pełną wersję…' })
      const r = await fetch(url, { headers: { 'User-Agent': 'Craftmate' } })
      if (!r.ok) throw new Error('GitHub: ' + r.status)
      fs.writeFileSync(path.join(tmp, 'a.zip'), Buffer.from(await r.arrayBuffer()))
      o.notify && o.notify({ progress: 'Rozpakowuję…' })
      execFileSync('/usr/bin/ditto', ['-x', '-k', path.join(tmp, 'a.zip'), path.join(tmp, 'x')])
      fs.rmSync(path.join(tmp, 'a.zip'), { force: true })
      const found = (dir, depth) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory() && e.name.endsWith('.app')) return f; if (e.isDirectory() && depth > 0) { const g = found(f, depth - 1); if (g) return g } } return null }
      const app = found(path.join(tmp, 'x'), 2); if (!app) throw new Error('w pobranej paczce nie ma aplikacji')
      // skrypt czeka, aż aplikacja się zamknie, podmienia ją (z powrotem do starej przy błędzie), czyści, uruchamia
      const sh = path.join(tmp, 'zamien.sh')
      fs.writeFileSync(sh, `#!/bin/bash
PID=${process.pid}; OLDAPP=${JSON.stringify(bundle)}; APP=${JSON.stringify(path.join(path.dirname(bundle), "Craftmate.app"))}; NEW=${JSON.stringify(app)}; TMP=${JSON.stringify(tmp)}; PATCH=${JSON.stringify(o.patchDir)}
for i in $(seq 1 150); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done
rm -rf "$APP.stara"
[ "$OLDAPP" != "$APP" ] && [ -d "$OLDAPP" ] && [ ! -d "$APP" ] && mv "$OLDAPP" "$APP"
if mv "$APP" "$APP.stara" && /usr/bin/ditto "$NEW" "$APP"; then rm -rf "$APP.stara" "$PATCH"; else rm -rf "$APP"; mv "$APP.stara" "$APP"; fi
/usr/bin/xattr -cr "$APP" 2>/dev/null; /usr/bin/codesign --force --deep --sign - "$APP" 2>/dev/null
/usr/bin/open "$APP"
rm -rf "$TMP"
`)
      spawn('/bin/bash', [sh], { detached: true, stdio: 'ignore' }).unref()
      setTimeout(() => o.quit(), 300)
      return { ok: true, restarting: true }
    } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); return { ok: false, error: e.message } }
  }

  /** Przy starcie: sprawdź po cichu; poprawkę instaluj od razu (zanim bot wystartuje), pełną wersję – przez restart. */
  async function startup () {
    if (!o.getSettings().app.autoUpdate || !repo()) return null
    try {
      const c = await Promise.race([check(), new Promise((resolve) => setTimeout(() => resolve(null), 5000))])
      if (c && c.patch && last) { const from = o.current().version; install(last); const v = last.version; last = null; return { applied: v, from } }
      return c
    } catch (e) { return null }
  }

  const channels = () => ({ default: defaultChannel(), chosen: channel(), running: runningChannel() })
  return { check: (manual) => check().catch(e => ({ ok: false, error: e.message })), apply: () => apply().catch(e => ({ ok: false, error: e.message })), revert, startup, repo, channels, full: () => full().catch(e => ({ ok: false, error: e.message })) }
}

module.exports = { createUpdates }
