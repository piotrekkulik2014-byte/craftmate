'use strict'
// SKĄD WCZYTAĆ KOD APLIKACJI (core/ + ui/):
//   1. tryb dewelopera: ~/CraftmateBridge/kod – Claude może go poprawiać w locie,
//   2. poprawka z GitHuba: <dane aplikacji>/poprawka – mały plik z nowym kodem zamiast całego programu,
//   3. paczka .app – zawsze jest, na nią wracamy, gdy coś pójdzie nie tak.
// Biblioteki (mineflayer itd.) i Electron są zawsze z paczki; poprawka pasuje tylko do tych samych bibliotek.
const fs = require('fs')
const path = require('path')
const Module = require('module')

const APP = path.join(__dirname, '..')                 // .../app (core, ui, shell, main.js)
const ROOT = path.join(APP, '..')                      // folder z package.json i node_modules
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

/** Odcisk bibliotek: poprawka działa tylko z tymi samymi zależnościami i tą samą powłoką. */
function fingerprint (pkg) {
  const deps = Object.keys(pkg.dependencies || {}).sort().map(k => k + '@' + pkg.dependencies[k]).join(',')
  return 'shell' + (pkg.craftmateShell || pkg.claudeShell || 1) + '|' + deps
}
const FP = fingerprint(PKG)

// kod spoza paczki ma widzieć biblioteki z paczki
process.env.NODE_PATH = [path.join(ROOT, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter)
Module._initPaths()

const cmpVer = (a, b) => { const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0) } return 0 }
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { return null } }

// KANAŁY: z którego kanału jest ta instalacja (wbudowane przy budowaniu) i który wybrał użytkownik (Alfa)
const BAKED = readJson(path.join(APP, 'update-repo.json')) || {}
const bakedChannel = () => String(BAKED.channel || '').trim()
/** Wybrany kanał: app.updateChannel 'auto'/puste = kanał instalacji, 'main' = główny (''), inny = ten kanał. */
const chosenChannel = (settings) => { const c = ((settings || {}).app || {}).updateChannel; return c == null || c === '' || c === 'auto' ? bakedChannel() : c === 'main' ? '' : String(c).trim() }

function patchInfo (patchDir) {
  const meta = readJson(path.join(patchDir, 'poprawka.json'))
  if (!meta || !fs.existsSync(path.join(patchDir, 'core', 'app.js'))) return null
  return meta
}

/** Wybierz kod: {root, kind, version, channel}. bad = zbiór źródeł, które przy tym uruchomieniu się wysypały.
 * Numery wersji porównujemy tylko w obrębie jednego kanału (Jaś 1.0.2 to nie „starsze” od 2.8.3 – to inny kanał):
 * poprawka z wybranego kanału wygrywa z paczką z innego kanału; poprawka z niewybranego kanału jest pomijana. */
function choose (o) {
  const bad = o.bad || new Set()
  if (o.devMode && !bad.has('dev') && fs.existsSync(path.join(o.devDir, 'core', 'app.js'))) {
    const meta = readJson(path.join(o.devDir, 'poprawka.json')) || {}
    return { root: o.devDir, kind: 'dev', version: (meta.version || PKG.version) + '-dev' }
  }
  const want = o.channel != null ? o.channel : bakedChannel()
  const meta = patchInfo(o.patchDir)
  if (meta && !bad.has('patch') && meta.fp === FP) {
    const pch = String(meta.channel != null ? meta.channel : bakedChannel())
    const usePatch = pch === want && (bakedChannel() !== want || cmpVer(meta.version, PKG.version) > 0)
    if (usePatch) return { root: o.patchDir, kind: 'patch', version: meta.version, channel: pch }
  }
  return { root: APP, kind: 'bundle', version: PKG.version, channel: bakedChannel() }
}

/** Skopiuj kod (core + ui, bez testów) – do trybu dewelopera. */
function copyCode (fromRoot, toRoot, meta) {
  for (const sub of ['core', 'ui']) {
    fs.cpSync(path.join(fromRoot, sub), path.join(toRoot, sub), { recursive: true, filter: (src) => !/[\\/](test|data)([\\/]|$)/.test(src.slice(fromRoot.length)) })
  }
  fs.writeFileSync(path.join(toRoot, 'poprawka.json'), JSON.stringify(Object.assign({ fp: FP }, meta), null, 1))
  fs.writeFileSync(path.join(toRoot, 'CZYTAJ.md'), '# Kod aplikacji Craftmate (tryb dewelopera)\n\n' +
    'Zmiany tutaj działają od razu: core/v2/lib – rdzeń bota (przeładuje się, gdy bot nic nie robi), core/*.js – łączenie, myśliciel, most (aplikacja przeładuje kod), ui/ – okno (odświeży się samo).\n' +
    'Żeby wrócić do kodu z aplikacji: wyłącz tryb dewelopera. Żeby zacząć od nowa: usuń ten folder i włącz tryb ponownie.\n')
}

/** Wyrzuć z pamięci moduły z danego kodu, żeby require wczytał nowe pliki. */
function forget (root) {
  const pre = [path.join(root, 'core') + path.sep, path.join(root, 'ui') + path.sep]
  for (const k of Object.keys(require.cache)) if (pre.some(p => k.startsWith(p))) delete require.cache[k]
}

module.exports = { APP, ROOT, PKG, FP, fingerprint, choose, bakedChannel, chosenChannel, copyCode, forget, cmpVer, patchInfo, readJson }
