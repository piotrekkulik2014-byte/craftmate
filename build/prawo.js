'use strict'
// Regulamin i polityka prywatności w aplikacji: bierze treść ze strony (site/regulamin.html, site/prywatnosc.html)
// i zapisuje app/ui/prawo.js. Jedno źródło – aplikacja i strona pokazują ten sam tekst.
// Uruchamia się w GitHub Actions przed testami (release.yml); ręcznie: node build/prawo.js
const fs = require('fs')
const path = require('path')
const ROOT = path.join(__dirname, '..')

function doc (file) {
  const h = fs.readFileSync(path.join(ROOT, 'site', file), 'utf8')
  const ver = (/<meta name="wersja-prawa" content="([^"]+)"/.exec(h) || [])[1]
  if (!ver) throw new Error(file + ': brak <meta name="wersja-prawa">')
  const part = (l) => {
    const m = new RegExp(`<div data-l="${l}">([\\s\\S]*?)\\n</div>`).exec(h)
    if (!m) throw new Error(file + ': brak części ' + l)
    return m[1].trim()
  }
  return { ver, pl: part('pl'), en: part('en') }
}

function build () {
  const reg = doc('regulamin.html'); const priv = doc('prywatnosc.html')
  const out = { wersja: [reg.ver, priv.ver].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop(), regulamin: { pl: reg.pl, en: reg.en }, prywatnosc: { pl: priv.pl, en: priv.en } }
  return '// WYGENEROWANE z site/regulamin.html i site/prywatnosc.html przez build/prawo.js – nie zmieniaj ręcznie.\n' +
    'window.PRAWO = ' + JSON.stringify(out, null, 1) + '\n'
}

if (require.main === module) { fs.writeFileSync(path.join(ROOT, 'app', 'ui', 'prawo.js'), build()); console.log('app/ui/prawo.js gotowe') }
module.exports = { build }
