// AKTUALIZACJE BEZ RESTARTU:
//  • bot/plugins/*.js — wtyczki (nowe komendy czatu, op-y, zadania w tle). Zapis pliku = wczytany w sekundę.
//    Wtyczka: module.exports = (ctx) => ({ name, commands: [[/regex/i, (m, text) => 'odpowiedź' | null | false]],
//                                         ops: { nazwa: async (q) => wynik }, jobs: { kind: {label, run} }, tick: () => {}, stop: () => {} })
//  • bot/lib/*.js i bot.js — rdzeń: po zmianie bot sam się restartuje, gdy nic nie robi (kod 99; run.bat uruchamia
//    go ponownie w 2–3 s; zadania i pamięć są na dysku, więc wraca do tego, co robił).
'use strict'
const fs = require('fs')
const path = require('path')
const U = require('./util')

function createHot (ctx) {
  // wtyczki wbudowane (obok rdzenia) + wtyczki dopisane w grze (~/CraftmateBridge/wtyczki – przeżywają aktualizacje)
  const BUILTIN = path.join(__dirname, '..', 'plugins')
  const PLUG = path.join(U.BRIDGE, 'wtyczki')
  fs.mkdirSync(PLUG, { recursive: true })
  const where = (file) => fs.existsSync(path.join(PLUG, file)) ? path.join(PLUG, file) : path.join(BUILTIN, file)
  const plugins = {}
  const timers = {}
  let coreChanged = null

  function unload (file) {
    const p = plugins[file]; if (!p) return
    try { p.stop && p.stop() } catch (e) {}
    ctx.extraCommands = (ctx.extraCommands || []).filter(c => c.plugin !== file)
    for (const k of Object.keys(p.jobs || {})) delete ctx.JOBS[k]
    delete plugins[file]
  }
  function load (file) {
    const full = where(file)
    unload(file)
    try { delete require.cache[require.resolve(full)] } catch (e) {}
    if (!fs.existsSync(full)) { U.log('wtyczka usunięta: ' + file); return }
    try {
      const p = require(full)(Object.assign(ctx, { U }))
      p.name = p.name || file
      plugins[file] = p
      for (const c of p.commands || []) { const cc = c.slice(); cc.plugin = file; ctx.extraCommands.push(cc) }
      Object.assign(ctx.JOBS, p.jobs || {})
      U.log('wtyczka wczytana: ' + file); U.emit('plugin_loaded', { file, ops: Object.keys(p.ops || {}), commands: (p.commands || []).length })
    } catch (e) { U.log('wtyczka ' + file + ' — błąd: ' + e.message); U.emit('plugin_error', { file, error: e.message }) }
  }
  const loadAll = () => { for (const f of new Set([...fs.readdirSync(BUILTIN), ...fs.readdirSync(PLUG)])) if (f.endsWith('.js')) load(f) }
  ctx.extraCommands = ctx.extraCommands || []
  loadAll()
  const watchers = []
  const watch = (dir, fn) => { try { watchers.push(fs.watch(dir, (ev, f) => { if (!f || !f.endsWith('.js')) return; clearTimeout(timers[dir + f]); timers[dir + f] = setTimeout(() => fn(f), 400) }).on('error', e => U.log('watch: ' + e.message))) } catch (e) { U.log('watch ' + dir + ': ' + e.message) } }
  // 3.6.14: dodatkowe boty nie pilnują folderu wtyczek (przy roju 19 obserwatorów tego samego folderu); nowe wtyczki dostaną po ponownym wejściu
  if (!((ctx.settings && ctx.settings()) || {}).app?.extraBot) watch(PLUG, load)
  // tryb dewelopera: rdzeń w ~/CraftmateBridge/kod – zmiana pliku = bot przeładowuje się, gdy nic nie robi
  if (ctx.devMode) { watch(__dirname, (f) => { coreChanged = 'lib/' + f }); watch(BUILTIN, load) }
  const t = setInterval(() => {
    for (const p of Object.values(plugins)) if (p.tick) { try { p.tick() } catch (e) {} }
    if (coreChanged && ctx.brain && !ctx.brain.isBusy() && !ctx.bot.isSleeping) {
      U.log('Nowa wersja (' + coreChanged + ') — restart'); coreChanged = null
      ctx.chat.say('Wgrywam nową wersję siebie — zaraz wracam.')
      setTimeout(() => ctx.exit(99), 2500)
    }
  }, 1000)
  return {
    list: () => Object.entries(plugins).map(([f, p]) => ({ file: f, name: p.name, ops: Object.keys(p.ops || {}), commands: (p.commands || []).map(c => String(c[0])), jobs: Object.keys(p.jobs || {}) })),
    plugin: (name) => Object.values(plugins).find(p => p.name === name) || null,
    op: (name) => { for (const p of Object.values(plugins)) if (p.ops && p.ops[name]) return p.ops[name]; return null },
    reloadPlugins: loadAll,
    stop: () => { clearInterval(t); for (const w of watchers) try { w.close() } catch (e) {} for (const f of Object.keys(plugins)) unload(f) }
  }
}

module.exports = { createHot }
