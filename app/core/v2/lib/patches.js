// POPRAWKI BIBLIOTEK – nakładane W PAMIĘCI przy wczytywaniu modułu (pliki na dysku zostają nietknięte,
// więc podpis aplikacji na Macu się nie psuje). Wczytaj ten plik PRZED pierwszym require('mineflayer').
// Dawniej: bot/napraw-biblioteki.js (zapisywał zmienione pliki do node_modules).
'use strict'
const fs = require('fs')
const Module = require('module')

const OLD = "bot.supportFeature('entityActionUsesStringMapper')"
const NEW = "(bot.supportFeature('entityActionUsesStringMapper') || bot.version >= '26')"
const rep = (from, to) => (src) => src.includes(from) ? src.replace(from, to) : src

const RULES = [
  // pathfinder: po otwarciu furtki zostawał placing=true bez bloku → błąd co tick i bot stał w miejscu
  { end: 'mineflayer-pathfinder/index.js', fn: rep('      // Open gates or doors', '      if (placing && !placingBlock) { placing = false; return }\n\n      // Open gates or doors') },
  // mineflayer nie wie, że 26.x używa nazw akcji → wysyłał stare numery (sprint, wstawanie z łóżka)
  { end: 'mineflayer/lib/plugins/physics.js', fn: (s) => s.split(OLD).join(NEW) },
  { end: 'mineflayer/lib/plugins/bed.js', fn: (s) => s.replace('actionId: 2,', 'actionId: ' + OLD + " ? 'stop_sleeping' : 2,").split(OLD).join(NEW) },
  // kopanie: po wysłaniu „koniec kopania” mineflayer od razu zmieniał blok na powietrze U SIEBIE – nawet gdy serwer jeszcze
  // go nie zniszczył (serwer liczy swój czas). Bot myślał, że skończył, a blok wracał i kopanie ciągnęło się kilka razy
  // dłużej. Teraz koniec kopania = dopiero potwierdzenie z serwera (blok naprawdę zniknął).
  { end: 'mineflayer/lib/plugins/digging.js', fn: (s) => s
    .replace('      bot.lastDigTime = performance.now()\n      bot._updateBlockState(block.position, 0)\n    }', '      bot.lastDigTime = performance.now()\n    }')
    .replace('setTimeout(finishDigging, waitTime)', 'setTimeout(finishDigging, Math.ceil(waitTime / 50) * 50 + 50)') },
  // 3.4 (pamięć): światło bloków (jasność 0–15 dla każdego bloku, ~100 KB na chunk) – bot go nigdzie nie używa,
  // a przy zasięgu 10 chunków to ~45 MB RAM i parsowanie przy każdym wczytanym chunku. Nie zapisujemy go.
  { end: 'mineflayer/lib/plugins/blocks.js', fn: (s) => s.split('column.loadParsedLight(').join('void 0 && column.loadParsedLight(') },
  // 3.4 (CPU): fizyka przy każdym ticku (20×/s, też na postoju) od nowa szukała i wczytywała dane gry – raz na wersję wystarczy
  { end: 'prismarine-physics/index.js', fn: rep("const mcData = require('minecraft-data')(bot.version)", "const mcData = (PlayerState.mcData ||= {})[bot.version] ||= require('minecraft-data')(bot.version)") },
  // tlen bota był nadpisywany powietrzem INNYCH istot (ryby itd.) → fałszywe „tonę”
  { end: 'mineflayer/lib/plugins/entities.js', fn: rep('if (metas.air_supply != null) {', 'if (metas.air_supply != null && packet.entityId === bot.entity?.id) {') }
]

const applied = new Set()
if (!Module._extensions['.js'].__claudePatched) {
  const orig = Module._extensions['.js']
  const hook = function (module, filename) {
    const f = filename.replace(/\\/g, '/')
    const rule = RULES.find(r => f.endsWith('/node_modules/' + r.end))
    if (!rule) return orig(module, filename)
    let src = fs.readFileSync(filename, 'utf8')
    const before = src
    src = rule.fn(src)
    if (src !== before) applied.add(rule.end)
    module._compile(src, filename)
  }
  hook.__claudePatched = true
  Module._extensions['.js'] = hook
}

module.exports = { applied, RULES }
