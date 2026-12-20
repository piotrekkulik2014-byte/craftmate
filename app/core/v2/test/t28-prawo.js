'use strict'
// 3.6.4: regulamin i polityka prywatności w aplikacji – ten sam tekst co na stronie, akceptacja przed startem bota,
// udostępnianie danych opcjonalne i domyślnie wyłączone.
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const ROOT = path.join(__dirname, '..', '..', '..', '..')
let ok = 0
const T = (name, fn) => { try { fn(); ok++; console.log('✓ ' + name) } catch (e) { process.exitCode = 1; console.log('✗ ' + name + ': ' + e.message) } }

T('app/ui/prawo.js = tekst ze strony (build/prawo.js)', () => {
  const want = require(path.join(ROOT, 'build', 'prawo.js')).build()
  const have = fs.readFileSync(path.join(ROOT, 'app', 'ui', 'prawo.js'), 'utf8')
  assert.strictEqual(have, want, 'uruchom: node build/prawo.js')
  const w = {}; new Function('window', have)(w)
  for (const d of ['regulamin', 'prywatnosc']) for (const l of ['pl', 'en']) assert(w.PRAWO[d][l].length > 500, d + '.' + l)
  assert(/opcjonaln/.test(w.PRAWO.prywatnosc.pl) && /optional/.test(w.PRAWO.prywatnosc.en), 'polityka mówi, że udostępnianie jest opcjonalne')
})

T('okno: prawo.js przed renderer.js, zgoda wymagana i osobna zgoda opcjonalna', () => {
  const h = fs.readFileSync(path.join(ROOT, 'app', 'ui', 'index.html'), 'utf8')
  assert(h.indexOf('src="prawo.js"') > 0 && h.indexOf('src="prawo.js"') < h.indexOf('src="renderer.js"'))
  assert(/id="legal-ok"/.test(h) && /id="legal-share"/.test(h) && /\(opcjonalne\)/.test(h) && /\(wymagane\)/.test(h))
  assert(!/id="legal-share"[^>]*checked/.test(h), 'udostępnianie nie może być zaznaczone z góry')
})

T('ustawienia domyślne: brak akceptacji, brak udostępniania', () => {
  const d = require('../../defaults')()
  assert(!(d.legal && d.legal.accepted)); assert(!(d.privacy && d.privacy.share))
})

T('rdzeń: bez akceptacji bot sam nie wchodzi do gry', () => {
  const a = fs.readFileSync(path.join(ROOT, 'app', 'core', 'app.js'), 'utf8')
  assert(/if \(S\(\)\.app\.autoJoin && legalOk\(\)\)/.test(a)); assert(/handle\('bot:start', \(\) => \{ if \(!legalOk\(\)\) return false/.test(a))
})

console.log(`${ok} testów OK`)
