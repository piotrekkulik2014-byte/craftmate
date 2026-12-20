'use strict'
// Test na sucho powłoki: wybór kodu (paczka / poprawka / tryb dewelopera), instalacja poprawki z „GitHuba”,
// odrzucanie poprawki do innych bibliotek i podejrzanych ścieżek, kopia kodu do trybu dewelopera.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const code = require('../../../shell/code')
const { createUpdates } = require('../../../shell/updates')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); process.exitCode = 1 } }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb9-'))
const patchDir = path.join(tmp, 'poprawka'); const devDir = path.join(tmp, 'kod')
const bump = (v) => v.split('.').map(Number).map((n, i) => i === 2 ? n + 1 : n).join('.')
const NEXT = bump(code.PKG.version)
const mkPatch = (over) => Object.assign({ version: NEXT, fp: code.FP, files: { 'core/app.js': Buffer.from('module.exports={setup(){return{dispose(){},wasOnline:()=>false}}}').toString('base64'), 'ui/index.html': Buffer.from('<p>nowe</p>').toString('base64') } }, over || {})
function github (patch) {
  global.fetch = async (url) => {
    if (url === 'https://github.com/piotrek/craftmate/releases/latest/download/poprawka.json') return { ok: true, status: 200, json: async () => patch }
    return { ok: false, status: 404 }
  }
}
let current = { version: code.PKG.version, kind: 'bundle' }; let reloads = 0
const S = { app: { updateRepo: 'piotrek/craftmate', autoUpdate: true, devMode: false } }
const up = createUpdates({ patchDir, getSettings: () => S, current: () => current, reload: () => { reloads++ } })

;(async () => {
  await T('bez poprawki i bez trybu dewelopera: kod z paczki', () => {
    const c = code.choose({ devMode: false, devDir, patchDir })
    assert.strictEqual(c.kind, 'bundle'); assert.strictEqual(c.root, code.APP)
  })
  await T('nowsza poprawka do tych samych bibliotek: pobiera tylko ją i przeładowuje kod', async () => {
    github(mkPatch())
    const c = await up.check(true)
    assert(c.patch && c.version === NEXT, JSON.stringify(c))
    const r = await up.apply()
    assert(r.applied === NEXT && reloads === 1)
    const ch = code.choose({ devMode: false, devDir, patchDir })
    assert.strictEqual(ch.kind, 'patch'); assert.strictEqual(ch.version, NEXT)
  })
  await T('poprawka do innych bibliotek → „potrzebna pełna wersja” z linkiem, nic nie instaluje', async () => {
    github(mkPatch({ fp: 'shell9|inne' }))
    const c = await up.check(true)
    assert(c.full && /releases/.test(c.url) && !c.patch)
  })
  await T('podejrzana ścieżka w poprawce jest odrzucana', async () => {
    github(mkPatch({ version: bump(NEXT), files: { 'core/app.js': 'eA==', '../../evil.js': 'eA==' } }))
    await up.check(true)
    const r = await up.apply()
    assert(!r.ok && /podejrzana/.test(r.error))
    assert.strictEqual(code.choose({ devMode: false, devDir, patchDir }).kind, 'patch', 'stara poprawka zostaje')
  })
  await T('starsza lub ta sama wersja: aktualne', async () => {
    current = { version: NEXT, kind: 'patch' }
    github(mkPatch())
    const c = await up.check(true)
    assert(c.upToDate)
  })
  await T('cofnięcie poprawki wraca do paczki', () => {
    up.revert()
    assert.strictEqual(code.choose({ devMode: false, devDir, patchDir }).kind, 'bundle')
  })
  await T('tryb dewelopera: kopia kodu bez testów, wybierana przed poprawką; zepsuta → paczka', () => {
    code.copyCode(code.APP, devDir, { version: code.PKG.version })
    assert(fs.existsSync(path.join(devDir, 'core', 'v2', 'lib', 'brain.js')))
    assert(!fs.existsSync(path.join(devDir, 'core', 'v2', 'test')))
    assert(fs.existsSync(path.join(devDir, 'ui', 'index.html')))
    assert.strictEqual(code.choose({ devMode: true, devDir, patchDir }).kind, 'dev')
    assert.strictEqual(code.choose({ devMode: true, devDir, patchDir, bad: new Set(['dev']) }).kind, 'bundle')
  })
  await T('kod spoza paczki widzi biblioteki z paczki (NODE_PATH)', () => {
    fs.writeFileSync(path.join(devDir, 'probe.js'), "module.exports = require.resolve('mineflayer')")
    assert(require(path.join(devDir, 'probe.js')).includes(path.join(code.ROOT, 'node_modules')))
  })
  await T('numer wersji nadaje GitHub: rodzaj z WYDANIE.txt + najwyższy tag', () => {
    const W = require(path.join(code.ROOT, 'build', 'wersja.js'))
    const tags = ['v2.3.1', 'v2.5.2', 'v2.5.1', 'v1.2.0']
    const main = (kind) => W.compute({ tags, ref: 'refs/heads/main', event: 'push', kind })
    assert.deepStrictEqual(main('poprawka'), { version: '2.5.3', release: true, latest: true })
    assert.strictEqual(main('aktualizacja').version, '2.6.0')
    assert.strictEqual(main('duza').version, '3.0.0')
    assert.deepStrictEqual(W.compute({ tags: tags.concat('v2.4.0'), ref: 'refs/tags/v2.4.0', event: 'push', kind: 'poprawka' }), { version: '2.4.0', release: true, latest: false }, 'stara wersja nie jest „najnowsza”')
    assert.strictEqual(W.compute({ tags, ref: 'refs/pull/1/merge', event: 'pull_request', kind: 'poprawka' }).release, false)
    // kanał kolegi: własna numeracja od 1.0.0, wydanie testowe, nie miesza się z v2.x
    assert.deepStrictEqual(W.computeChannel({ tags: tags.concat('jasdeverp-v1.0.2'), ch: 'jasdeverp', event: 'push', kind: 'poprawka' }), { version: '1.0.3', release: true, latest: false, tag: 'jasdeverp-v1.0.3', channel: 'jasdeverp' })
    assert.strictEqual(W.computeChannel({ tags, ch: 'jasdeverp', event: 'push', kind: 'aktualizacja' }).tag, 'jasdeverp-v1.0.0')
    assert.strictEqual(W.channelOf('refs/heads/jasdeverp'), 'jasdeverp'); assert.strictEqual(W.channelOf('refs/heads/main'), '')
    assert.strictEqual(main('poprawka').version, '2.5.3', 'tagi kanału nie zmieniają numeru głównego')
    assert(['poprawka', 'aktualizacja', 'duza'].includes(W.readRelease(path.join(code.ROOT, 'WYDANIE.txt')).kind))
    assert(W.readRelease(path.join(code.ROOT, 'WYDANIE.txt')).notes.length > 5)
  })
  await T('przycisk aktualizacji zależy od rodzaju wydania', () => {
    const src = fs.readFileSync(path.join(code.APP, 'ui', 'renderer.js'), 'utf8')
    const releaseKind = new Function(src.slice(src.indexOf('function releaseKind'), src.indexOf('let codeVersion')) + '; return releaseKind')()
    assert.strictEqual(releaseKind('2.5.2', '2.5.3').button, 'Dodaj poprawkę')
    assert.strictEqual(releaseKind('2.5.2', '2.6.0').button, 'Zaktualizuj')
    assert.strictEqual(releaseKind('2.5.2-dev', '3.0.0').button, 'Zaktualizuj (duża aktualizacja)')
    assert(!fs.readFileSync(path.join(code.APP, 'ui', 'index.html'), 'utf8').includes('btn-update-revert'))
  })
  await T('kanał Jasia (niższy numer 1.0.2) się instaluje, działa i NIE wraca w pętli; powrót na główny też', async () => {
    const choose = () => { current = code.choose({ devMode: false, devDir, patchDir, channel: code.chosenChannel(S) }) }
    choose(); const before = reloads
    global.fetch = async (url) => /kanal-jasdeverp\/poprawka\.json$/.test(url) ? { ok: true, status: 200, json: async () => mkPatch({ version: '1.0.2', channel: 'jasdeverp' }) } : /latest\/download\/poprawka\.json$/.test(url) ? { ok: true, status: 200, json: async () => mkPatch({ version: code.PKG.version, channel: '' }) } : { ok: false, status: 404 }
    S.app.updateChannel = 'jasdeverp'
    const c = await up.check(true); assert(c.patch && c.switching, JSON.stringify(c))
    await up.apply(); choose() // przeładowanie kodu = ponowny wybór kodu
    assert.strictEqual(current.kind, 'patch'); assert.strictEqual(current.channel, 'jasdeverp'); assert.strictEqual(current.version, '1.0.2')
    const again = await up.check(true); assert(again.upToDate, 'po zmianie kanału nic więcej do instalowania: ' + JSON.stringify(again))
    assert.strictEqual(reloads, before + 1, 'jedno przeładowanie, bez pętli')
    S.app.updateChannel = 'main'
    const back = await up.check(true); assert(back.patch, JSON.stringify(back)); await up.apply(); choose()
    assert.strictEqual(current.kind, 'bundle'); assert.strictEqual(current.channel, '')
    assert((await up.check(true)).upToDate)
    S.app.updateChannel = 'auto'
  })
  await T('3.4.0 (#28): zmiana kanału przy TYM SAMYM numerze wersji przełącza; zepsuta poprawka nie wraca w kółko', async () => {
    fs.rmSync(patchDir, { recursive: true, force: true })
    const choose = () => { current = code.choose({ devMode: false, devDir, patchDir, channel: code.chosenChannel(S), bad }) }
    let bad = new Set(); choose(); const v = current.version; const before = reloads
    global.fetch = async (url) => /kanal-jasdeverp\/poprawka\.json$/.test(url) ? { ok: true, status: 200, json: async () => mkPatch({ version: v, channel: 'jasdeverp' }) } : { ok: false, status: 404 }
    S.app.updateChannel = 'jasdeverp'
    const c = await up.check(true); assert(c.patch && c.switching, 'ten sam numer, inny kanał: ' + JSON.stringify(c))
    await up.apply(); choose()
    assert.strictEqual(current.channel, 'jasdeverp'); assert.strictEqual(current.kind, 'patch')
    assert((await up.check(true)).upToDate, 'po przełączeniu nic więcej')
    // poprawka wywaliła się przy starcie (main.js dopisuje „patch” do złych) → kod z paczki, ale bez instalowania jej od nowa
    bad = new Set(['patch']); choose()
    assert.strictEqual(current.kind, 'bundle')
    const again = await up.check(true); assert(again.upToDate, 'zepsuta poprawka nie wraca: ' + JSON.stringify(again))
    assert.strictEqual(reloads, before + 1)
    // tryb dewelopera: własny kod, przełączanie kanału nic nie instaluje
    current = { version: v + '-dev', kind: 'dev' }; fs.rmSync(patchDir, { recursive: true, force: true })
    assert((await up.check(true)).upToDate)
    S.app.updateChannel = 'auto'; fs.rmSync(patchDir, { recursive: true, force: true }); bad = new Set(); choose()
  })
  console.log(`\n${ok} testów OK`)
})()
