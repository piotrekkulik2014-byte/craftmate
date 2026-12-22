'use strict'
const U3 = (p) => require('./v2/lib/util').v(p)
// MYŚLICIEL — myśląca część bota, gdy nie słucha Claude z aplikacji (Ollama, API zgodne z OpenAI, Claude API).
// Robi to samo co Claude przez cb.py: dostaje te same zdarzenia (rozmowa, porażka zadania, punkt z listy,
// wynik swojego zadania) i odpowiada tymi samymi operacjami (plan, zadanie, zapytanie o świat, say).
// Ciałem dalej steruje jeden mózg bota (te same zabezpieczenia, jeden głos w czacie).
const models = require('./models')
const bridge = require('./bridge')

// operacje, których model może użyć (bez furtki js i restartu)
const ALLOWED = new Set(['say', 'state', 'query', 'jobs', 'inv', 'cancel', 'confirm', 'do', 'plan', 'job', 'todo', 'base', 'bed', 'place', 'building', 'view', 'cmd'])
const INSTANT = new Set(['state', 'query', 'jobs', 'inv', 'todo', 'building'])
const THINK_HINT = {
  low: 'Think briefly before answering.',
  medium: 'Think step by step: what is needed (materials, tools), where, in what order, what can go wrong.',
  high: 'Think very carefully: consider several plans, materials, dangers and choose the most reliable one.'
}

const OLLAMA_REPLY = {
  type: 'object',
  properties: {
    thought: { type: 'string' },
    say: { type: 'string' },
    ops: { type: 'array', maxItems: 6, items: { type: 'object', properties: { op: { enum: [...ALLOWED] } }, required: ['op'], additionalProperties: true } },
    done: { type: 'boolean' }
  },
  required: ['say', 'ops', 'done']
}

// MAPA DLA OLLAMY: małe modele gubią się w długim opisie – krótka lista umiejętności, każda z jednym przykładem,
// typowe błędy i co wtedy zrobić. Tylko dla dostawcy „ollama”.
const OLLAMA_EXAMPLES = `
SKILLS MAP (one example each – copy the shape exactly):
- craft:   "zrób 4 pochodnie" → {"say":"Robię pochodnie.","ops":[{"op":"do","do":"craft","item":"torch","count":4}],"done":true}
More ops (wrap in ops as above):
collect wood {"op":"job","kind":"collect","args":{"count":16}}
home {"op":"job","kind":"goto","args":{"name":"baza"}}
build {"op":"job","kind":"build","args":{"plan":"dom"}}
smelt {"op":"do","do":"smelt","item":"cooked_beef","count":4}
query (done=false) {"op":"query","q":"find","name":"iron_ore"} or {"op":"query","q":"places"}
chat {"say":"Kopię. A ty?","ops":[],"done":true}
COMMON ERRORS → WHAT TO DO:
- "nie mam: X" / "brakuje: X" → collect or craft X first, then repeat the step.
- "do X potrzebuję kilofa" → craft wooden_pickaxe (or stone_pickaxe), then dig again.
- "nie dochodzę" → pick a closer position or ask where it is.
- the same error twice → stop and tell the player exactly what is missing.
Item names are Minecraft ids in English (oak_log, cobblestone, iron_ingot), never Polish.
`

// OPIS SŁOWAMI zamiast zdjęcia: większość modeli Ollamy nie widzi obrazków – krótko, co jest wokół bota i w którą stronę
const SIDE = (d) => { const a = Math.atan2(d.x, -d.z) * 180 / Math.PI; return ['na północ', 'na płn.-wsch.', 'na wschód', 'na płd.-wsch.', 'na południe', 'na płd.-zach.', 'na zachód', 'na płn.-zach.'][Math.round(((a + 360) % 360) / 45) % 8] }
function describeAround (c) {
  const bot = c.bot; if (!bot.entity) return 'nie wiem'
  const me = bot.entity.position.floored(); const out = []
  const sky = c.world.openSky ? c.world.openSky(me.offset(0, 2, 0)) : null
  const inside = c.world.buildingAt(me, 0)
  out.push(inside ? 'jestem w budowli „' + inside.name + '”' : sky === false ? 'jestem pod ziemią albo pod dachem' : 'jestem na otwartym terenie')
  const near = (re, r, n) => { try { return bot.findBlocks({ matching: (b) => re.test(b.name), maxDistance: r, count: n || 32 }) } catch (e) { return [] } }
  const say = (label, list) => { if (!list.length) return; const p = list.sort((a, b) => a.distanceTo(me) - b.distanceTo(me))[0]; out.push(`${label} ${Math.round(p.distanceTo(me))} bl. ${SIDE(p.minus(me))}`) }
  say('lawa', near(/^lava$/, 12, 4)); say('woda', near(/^water$/, 12, 4))
  const trees = near(/_log$|_stem$/, 16, 64); if (trees.length) say(`drzewa (${trees.length} kłód)`, trees)
  say('ruda', near(/_ore$/, 10, 8)); say('skrzynia', near(/^(chest|barrel)$/, 12, 4)); say('stół', near(/^crafting_table$/, 12, 2)); say('piec', near(/^furnace$/, 12, 2))
  // dziury i urwiska tuż obok (spadek > 3 bloki)
  let drop = null
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
    let d = 0; while (d < 8) { const b = bot.blockAt(me.offset(dx, -1 - d, dz)); if (!b || b.boundingBox === 'block') break; d++ }
    if (d > 3 && (!drop || d > drop.d)) drop = { d, side: SIDE({ x: dx, z: dz }) }
  }
  if (drop) out.push(`urwisko/dziura ${drop.d}+ bl. w dół ${drop.side}`)
  const foes = Object.values(bot.entities).filter(e => c.combat && c.combat.isEnemy(e) && e.position.distanceTo(bot.entity.position) < 20)
  if (foes.length) out.push('wrogowie: ' + foes.slice(0, 4).map(e => `${e.username || e.name} ${Math.round(e.position.distanceTo(bot.entity.position))} bl. ${SIDE(e.position.minus(bot.entity.position))}`).join(', '))
  const homes = c.world.buildings().filter(b => !b.demolish && b.min).map(b => ({ b, p: U3([(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2]) })).filter(x => x.p.distanceTo(me) < 48 && x.b !== inside)
  if (homes.length) { const h = homes.sort((a, b) => a.p.distanceTo(me) - b.p.distanceTo(me))[0]; out.push(`budowla „${h.b.name}” ${Math.round(h.p.distanceTo(me))} bl. ${SIDE(h.p.minus(me))}`) }
  return out.join('; ')
}

// LEKCJE: co się wcześniej nie udało i dlaczego (pamięć bota) – żeby model nie powtarzał tych samych błędów
function lessons (c) {
  const L = c.store ? (c.store.get('lekcje', () => ({ list: [] })).list || []).slice(-8) : []
  return L.length ? 'LESSONS (earlier failures – avoid repeating):\n' + L.map(x => `- ${x.what}: ${x.why}${x.n > 1 ? ' (×' + x.n + ')' : ''}`).join('\n') : ''
}

// UMIEJĘTNOŚCI nauczone w grze (udane plany) – gotowe wzory; pozycje były dla tamtego miejsca, trzeba je dopasować
function skills (c, local) {
  const K = c.store ? (c.store.get('umiejetnosci', () => ({ list: [] })).list || []) : []
  const top = K.slice().sort((a, b) => (b.uses - a.uses) || (b.t - a.t)).slice(0, local ? 2 : 6)
  return top.length ? 'LEARNED SKILLS (plans that worked before – reuse the shape, adapt positions):\n' + top.map(x => `- "${x.goal}" (×${x.uses}): ${JSON.stringify(x.steps).slice(0, 400)}`).join('\n') : ''
}
// DZIENNIK DECYZJI: sytuacja (krótko) → odpowiedź modelu → czy się udało. Z tego kiedyś douczymy mały model (Instinct++).
const fs = require('fs'); const path = require('path')
function logDecision (c, entry) {
  try {
    const dir = path.join(require('./v2/lib/util').MEM || '.', 'nauka'); fs.mkdirSync(dir, { recursive: true })
    const f = path.join(dir, 'decyzje.jsonl')
    try { if (fs.statSync(f).size > 8 * 1024 * 1024) fs.renameSync(f, path.join(dir, 'decyzje-stare.jsonl')) } catch (e) {}
    fs.appendFileSync(f, JSON.stringify(entry) + '\n')
  } catch (e) {}
}

// INSTINCT++ (3.6.14): nauczony instynkt. Gdy model rozwiązał jakąś prośbę albo problem i bot to potem naprawdę
// zrobił (zadanie skończone OK), zapamiętujemy „kształt” prośby → operacje. Gdy ta sama prośba wraca (np. „zbierz 16
// drewna” po „zbierz 32 drewna”), bot robi to od razu – bez pytania modelu: szybciej i bez zużywania limitu AI.
// Liczby z prośby podmieniamy w zapamiętanych operacjach. Bez operacji z pozycjami (te zależą od miejsca).
// Wzór liczy się dopiero po 2 sukcesach i przy ≥ 75% udanych; nieudany powrót do modelu obniża jego wynik.
const INST_FILE = 'instynkt'
const INST_ACT = new Set(['job', 'plan', 'do'])
const POSITIONAL = /"(pos|from|to|origin|near)":/
class Instinct {
  constructor (c) { this.c = c }
  data () { return this.c.store ? this.c.store.get(INST_FILE, () => ({ map: {} })) : { map: {} } }
  /** Kształt prośby: małe litery, bez imienia bota i interpunkcji, liczby → #. Zwraca też same liczby. */
  shape (item) {
    const ev = item.ev || {}
    let text = item.kind === 'chat' ? String(ev.text || '') : item.kind === 'think' ? String(ev.problem || '') : ''
    if (!text || ev.looping) return null
    const me = String(this.c.bot.username || '').toLowerCase()
    text = text.toLowerCase().replace(me, ' ').replace(/[^\p{L}\p{N}\s#-]/gu, ' ')
    const nums = (text.match(/\d+/g) || []).map(Number)
    const key = item.kind + ':' + text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 120)
    return key.length > item.kind.length + 3 ? { key, nums } : null
  }
  /** Operacje warte zapamiętania: tylko działania (zadanie/plan/krok), bez pozycji i bez rozmowy z modelem. */
  usable (ops) {
    // bez zgód (grants) – zgodę właściciel daje za każdym razem sam, instynkt jej nie powtarza
    const act = (ops || []).filter(o => o && INST_ACT.has(o.op) && !o.grants).map(o => { const x = JSON.parse(JSON.stringify(o)); delete x.for; return x })
    return act.length && act.length === (ops || []).filter(o => o && INST_ACT.has(o.op)).length && act.length <= 4 && !POSITIONAL.test(JSON.stringify(act)) ? act : null
  }
  recall (item) {
    const sh = this.shape(item); if (!sh) return null
    const e = this.data().map[sh.key]
    if (!e || e.ok < 2 || e.ok / (e.ok + e.fail) < 0.75 || e.nums.length !== sh.nums.length) return null
    // podmień liczby z poprzedniej prośby na nowe (tylko w polach liczbowych operacji)
    const swap = (v) => { const i = e.nums.indexOf(v); return i >= 0 ? sh.nums[i] : v }
    const fix = (o) => Array.isArray(o) ? o.map(fix) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? swap(v) : fix(v)])) : o
    return { key: sh.key, nums: sh.nums, ops: fix(e.ops), seen: e.ok }
  }
  learn (d, ok) {
    if (!d || !d.key) return
    const m = this.data().map
    const e = m[d.key] || (m[d.key] = { ops: d.ops, nums: d.nums, ok: 0, fail: 0, t: 0 })
    if (ok) { e.ok++; e.ops = d.ops; e.nums = d.nums } else e.fail++
    e.t = Date.now()
    // najwyżej 300 wzorów: wypadają najdawniej użyte
    const keys = Object.keys(m); if (keys.length > 300) keys.sort((a, b) => m[a].t - m[b].t).slice(0, keys.length - 300).forEach(k => delete m[k])
    this.c.store && this.c.store.mark(INST_FILE)
  }
  stats () { const m = this.data().map; const all = Object.values(m); return { known: all.length, ready: all.filter(e => e.ok >= 2 && e.ok / (e.ok + e.fail) >= 0.75).length } }
}

function systemPrompt (c, cfg) {
  const name = c.bot.username
  const owner = c.ownerName() || 'the owner'
  const jobs = Object.keys(c.JOBS).filter(k => k !== 'prim' && k !== 'plan')
  const t = cfg.ai.thinking || {}
  return `You are the thinking part of ${name}, a Minecraft player bot (Java ${c.bot.version}). The bot's body already handles reflexes, fighting, eating, sleeping and simple Polish commands by itself. You talk with players and plan things the bot cannot do alone. Players see ONE player "${name}" — never mention models, brains, AI or handing over.
Owner: ${owner}. Chat in Polish, casual, short (1–2 sentences).

Reply with ONE JSON object only:
{"thought":"short plan","say":"Polish chat message or empty","ops":[...],"done":true|false}
- "ops" run in order. Results of state/query/jobs/inv/todo come back to you in the next round (set done=false to see them).
- Jobs/plans run in the background; their result arrives later as a "job_done" event. Do not say "done" before that.
- Max 6 ops per reply. Use only the ops below.

OPS
{"op":"job","kind":"<one of: ${jobs.join(', ')}>","args":{...}}  ready jobs, e.g. collect {count,species}, build {plan:"dom"|"duzy"|"wielki",wood?}, farm {harvest?}, goto {pos,range} or {name}, stairs {depth}, deposit, cleanup, recover, cave {size?:"duzy",planks?:true} (dom wykopany w skale/zboczu), schem {name,origin}; build też {style?,palette?} (paleta tylko w kreatywnym)
{"op":"plan","goal":"...","steps":[{"do":...},...],"done":"Polish text after success"}  for anything else, built from simple steps:
  goto pos,range | dig pos | digArea from,to,only? | place pos,item | placeArea from,to,item,hollow? | craft item,count | smelt item,count
  open pos | take/put pos,item,count | equip item,dest? | use item?/pos?/entity? | drop item,count,toOwner? | pickup radius,item?
  look pos/player | eat | sleep | attack name/entity/player | stairsDown depth | say text | wait ms | expect pos,block | have item,count
  "optional":true lets a step fail. A plan stops at the first failed step; end big plans with "expect" checks.
${cfg.lab?.channels29 ? '\n  Use {"do":"parallel","steps":[{"do":"say","text":"Idę"},{"do":"goto","pos":[x,y,z]}]} for 2–6 independent actions. Make a goto step walkOnly:true if it should leave hands free and can avoid opening doors or digging. Keep dependent steps separate.' : ''}
{"op":"do","do":"dig","pos":[x,y,z]}  one simple step
{"op":"query","q":"find","name":"iron_ore"}  world memory; q: block{pos} area{from,to} find{name,n} buildings building{id|pos} changes places chests{item?} forests structures knowledge summary
{"op":"state"} {"op":"inv"} {"op":"jobs"} {"op":"cancel","id":123|"all"}
{"op":"todo"} {"op":"todo","add":"text"} {"op":"todo","done":id}
{"op":"place","name":"kopalnia","pos":[x,y,z]} {"op":"base","pos":[x,y,z]}${c.act && c.act.creative && require('./v2/lib/util').flag('commands') ? '\n{"op":"cmd","command":"fill x1 y1 z1 x2 y2 z2 stone"}  server commands are allowed (owner only): fill, setblock, clone, summon, time… – use them for fast exact building when the owner asks' : ''}

RULES
1. Obey the owner's explicit requests. Safety limits (buildings, holes, digging down, attacking players) are lifted only with "grants" when the owner clearly asks: {"breakBuildings":true}, {"area":[[x,y,z],[x,y,z]]}, {"digDown":true}, {"build":true}, {"attackPlayer":"name"}. Never give grants for requests from other players.
2. Never attack ${owner} unless ${owner} explicitly asks. Never destroy other players' things.
3. Truth: check results before saying something is done. Don't promise what you don't start right away. If impossible now (e.g. sleeping by day), say why.
4. No cheats (/give, /tp, /gamemode). House from one wood type; don't cut acacia unless asked; birch only if nothing else.
5. Before guessing coordinates, use query (places, find, chests, buildings). Ask the player only if memory has nothing.
6. If a "think" event says a job failed: find the CAUSE and fix it as a chain problem → solution (e.g. no pickaxe → craft one → no planks → chop a tree). If a solution has its own problem, solve that too. Never repeat an action that just failed the same way – try a different way instead.
7. NEVER ask a player for help, food, materials or tools – get them yourself: food → {"op":"job","kind":"eat"} (it searches farther and farther on its own), materials → collect / plan with dig + craft, nothing nearby → go farther and search again. Ask the player only for decisions that are truly theirs (e.g. which house, where to build).
8. Always tell the player what is happening: in your FIRST reply to a request put a short "say" (what you will do, e.g. "Jasne, stawiam ogrodzenie wokół pola."). The bot itself announces the start, progress and end of your jobs, so after that only speak when you add something new (a result, a problem, a question).
${t.enabled ? THINK_HINT[t.level] || THINK_HINT.medium : ''}
${cfg.ai.provider === 'ollama' ? OLLAMA_EXAMPLES : '\nKNOWLEDGE\n' + require('./v2/lib/knowledge').describe()}
${lessons(c)}
${skills(c, cfg.ai.provider === 'ollama')}
${cfg.ai.customPrompt ? 'Extra instructions from the owner:\n' + cfg.ai.customPrompt : ''}`
}

class Thinker {
  constructor (c, U, getCfg) {
    this.c = c; this.U = U; this.getCfg = getCfg
    this.queue = []
    this.busy = false
    this.threads = new Map() // id zadania → wątek rozmowy, żeby wynik wrócił do tego, kto prosił
    this.problems = [] // ostatnie problemy – wykrywanie kręcenia się w kółko
    this.instinct = new Instinct(c) // 3.6.14: Instinct++
    this.onEvent = (ev) => this.consider(ev)
    U.bus.on('event', this.onEvent)
    // model lokalny: wczytaj go od razu, gdy bot wchodzi do gry (pierwsze pytanie nie czeka kilkunastu sekund na wczytanie)
    try { const ai = this.aiConfig(); if (this.active() && ai.provider === 'ollama') models.warmUp(ai).then(ok => ok && U.log('Model ' + ai.model + ' gotowy w pamięci')) } catch (e) {}
  }

  /** Wbudowany myśliciel działa, gdy wybrano model lokalny/API, albo gdy Claude z aplikacji nie słucha, a jest model zapasowy. */
  active () { return Thinker.activeFor(this.getCfg().ai) }
  aiConfig () { return Thinker.effective(this.getCfg().ai) }

  // te same reguły bez działającego bota (kropka „Myślenie” w aplikacji świeci też, gdy bot jeszcze nie wszedł)
  static activeFor (ai) {
    ai = ai || {}
    if (ai.enabled === false) return false
    if (!bridge.isAppProvider(ai)) return true
    if (bridge.status(ai).listening) return false
    return !!(ai.fallback && ai.fallback.enabled && ai.fallback.provider)
  }

  static effective (ai) {
    if (!bridge.isAppProvider(ai)) return ai
    return { ...ai, ...ai.fallback, apiKey: (ai.fallback || {}).apiKey || '', fallback: null } // Claude nie słucha → zapasowy
  }

  consider (ev) {
    if (!this.active() || this.c.dead) return
    const t = ev.type
    // 3.4.1 (#70): krok makra, którego bot nie zna, idzie do AI jak polecenie właściciela (wcześniej ginął po cichu,
    // a wykonywała go tylko aplikacja Claude przez most – a gdy ona słucha, ten myśliciel i tak jest wyłączony)
    if (t === 'chat' && !ev.handled) return this.push({ kind: 'chat', ev, player: ev.player })
    // porażka polecenia gracza (swoje zadania wracają jako job_done; rutyna bota nie zużywa modelu)
    if (t === 'think' && ev.job && ev.job.by === 'bot-local') {
      // 3.2.7: bot NIE prosi gracza o pomoc – przy powtarzającym się problemie każe modelowi wymyślić zupełnie inną drogę,
      // a po kilku takich próbach odpuszcza to zadanie na razie (bez pytań)
      if (this.U.flag('loops') && this.looping(ev.problem)) {
        const n = this.problems.filter(p => p.key === this.problemKey(ev.problem)).length
        if (n >= 6) return this.c.chat.say(`Na razie odpuszczam: ${ev.job.label || ev.problem}. Wrócę do tego później.`, { to: ev.job.for })
        return this.push({ kind: 'think', ev: { ...ev, looping: true, hint: 'This failed several times the same way. Do NOT ask the player for help or items – choose a completely different approach yourself (search much farther, another material or tool, another route).' }, player: ev.job.for || null })
      }
      return this.push({ kind: 'think', ev, player: ev.job.for || null })
    }
    if (t === 'todo') return this.push({ kind: 'todo', ev })
    if (t === 'job_done' && this.threads.has(ev.id)) {
      const th = this.threads.get(ev.id); this.threads.delete(ev.id)
      // Instinct++: czy prośba, którą rozwiązał model (albo instynkt), naprawdę się udała
      if (th.decision && th.decision.jobs && th.decision.jobs.delete(ev.id) && (!ev.ok || !th.decision.jobs.size)) { this.instinct.learn(th.decision, !!ev.ok); th.decision = null }
      if (th.instinctOnly && ev.ok) return // instynkt zrobił swoje – gracz dostał już odpowiedź, model nie jest potrzebny
      return this.push({ kind: 'job_done', ev, thread: th })
    }
    if (t === 'gain' && (ev.value >= 8 || ev.first)) this.c.chat.say(`O, ${ev.count}× ${ev.item}!` + (ev.first ? ' Pierwszy raz!' : ''))
  }

  /** Ten sam problem (bez liczb i współrzędnych) wraca 3. raz w 10 min → to pętla, nie próbuj znów tego samego. */
  problemKey (problem) { return String(problem || '').toLowerCase().replace(/-?\d+/g, '#').slice(0, 120) }
  looping (problem) {
    const key = this.problemKey(problem)
    const now = Date.now()
    this.problems = this.problems.filter(p => now - p.t < 600000)
    this.problems.push({ key, t: now })
    return this.problems.filter(p => p.key === key).length >= 3
  }

  // PIERWSZEŃSTWO ROZMOWY: pytanie gracza idzie przed sprawy w tle (porażki zadań, lista, wyniki), a jeśli model akurat
  // myśli o czymś w tle – przerywamy to (Ollama przestaje liczyć) i od razu zajmujemy się pytaniem.
  push (item) {
    item.t = Date.now()
    if (item.kind === 'chat') {
      const at = this.queue.findIndex(x => x.kind !== 'chat')
      this.queue.splice(at < 0 ? this.queue.length : at, 0, item)
      if (this.busy && this.current && this.current.kind !== 'chat' && this.ctl) this.ctl.abort()
    } else this.queue.push(item)
    while (this.queue.length > 6) { const i = this.queue.map(x => x.kind).lastIndexOf('think'); this.queue.splice(i >= 0 ? i : this.queue.findIndex(x => x.kind !== 'chat'), 1) }
    this.pump()
  }

  async pump () {
    if (this.busy) return
    const item = this.queue.shift()
    if (!item) return
    if (Date.now() - item.t > 120000) return this.pump() // za stare
    this.busy = true; this.current = item; this.ctl = new AbortController()
    try { await this.handle(item, this.ctl.signal) } catch (e) {
      if (e.name === 'AbortError' || this.ctl.signal.aborted) { this.U.log('myśliciel: przerwałem sprawę w tle – gracz pyta'); return }
      this.U.log('myśliciel: ' + e.message)
      if (item.kind === 'chat') this.c.chat.say('Nie mogę teraz pomyśleć (' + e.message.slice(0, 80) + ').', { to: item.player })
    } finally { this.busy = false; this.current = null; this.ctl = null; setTimeout(() => this.pump(), 50) }
  }

  context () {
    const c = this.c
    const cfg = this.getCfg()
    const sit = c.situation() || {}
    return {
      bot: c.brain.brief(), situation: sit, memory: c.world.summary(),
      todo: (c.store.get('todo', () => ({ list: [] })).list || []).slice(0, 8),
      recent_chat: c.chat.recent(10),
      session_note: cfg.ai.sessionNote || undefined
    }
  }

  ollamaContext (note) {
    const s = this.c.situation() || {}
    const goal = this.c.brain.brief().doing
    const inventory = Object.entries(s.inv || {}).slice(0, 18).map(([name, count]) => count + ' ' + name)
    const coords = (pos) => Array.isArray(pos) ? pos.join(' ') : '?'
    return [
      `Cel bota: ${goal || 'brak'}`,
      `Pozycja: ${coords(s.pos)}. Życie: ${s.hp ?? '?'}. Głód: ${s.food ?? '?'}. Pora: ${s.night ? 'noc' : 'dzień'}.`,
      `Podłoże/stopy/głowa: ${s.below}, ${s.feet}, ${s.head}. Budowla: ${s.in_building || 'brak'}.`,
      `Baza: ${coords(s.base)}. Właściciel: ${coords(s.owner?.pos)}. Wrogowie: ${(s.enemies || []).slice(0, 8).join(', ') || 'brak'}.`,
      `Ekwipunek: ${inventory.join(', ') || 'pusty'}. Użyj inv, by zobaczyć pełny ekwipunek.`,
      'Wokół: ' + describeAround(this.c),
      note ? 'Notatka właściciela: ' + note : ''
    ].filter(Boolean).join('\n')
  }

  // MYŚLENIE W BEZPIECZNYM MIEJSCU: model myśli kilka–kilkanaście sekund; jeśli jest noc albo wrogowie blisko, a bot nic
  // nie robi – idzie do najbliższego swojego domu/bazy (nie zdąży – trudno). Odruchy i walka działają dalej.
  safeSpot () {
    const c = this.c; const bot = c.bot
    if (!bot.entity || c.brain.isBusy() || c.creative()) return
    const foes = Object.values(bot.entities).filter(e => c.combat.isEnemy(e) && e.position.distanceTo(bot.entity.position) < 16).length
    if (!c.isNight() && !foes) return
    if (c.world.buildingAt(bot.entity.position, 0)) return
    const homes = c.world.buildings().filter(b => b.made === 'Claude' && b.status === 'gotowy' && b.origin).map(b => U3(b.origin).offset(2, 1, 2))
    const base = c.world.base()
    const spot = homes.concat(base ? [base] : []).map(p => ({ p, d: p.distanceTo(bot.entity.position) })).filter(x => x.d < 64).sort((a, b) => a.d - b.d)[0]
    if (spot) c.brain.add('goto', { pos: [spot.p.x, spot.p.y, spot.p.z], range: 1 }, { by: 'bot', for: 'ja', why: 'myślę w bezpiecznym miejscu', label: 'idę w bezpieczne miejsce, żeby pomyśleć' })
  }

  async handle (item, signal) {
    const c = this.c
    const cfg = this.getCfg()
    try { this.safeSpot() } catch (e) {}
    const ai = this.aiConfig()
    const thread = item.thread || { player: item.player || (item.ev && item.ev.player) || null, history: [] }
    const ev = Object.assign({}, item.ev); delete ev.situation; delete ev.state; delete ev.recent; delete ev.seq; delete ev.source
    const intro = {
      chat: `${ev.player} wrote to you: "${ev.text}"`,
      think: `A job failed: ${ev.problem}. Find the cause and fix it yourself another way – don't ask the player for help or items.${ev.hint ? ' ' + ev.hint : ''}`,
      todo: `Next item from the owner's to-do list (the bot can't do it alone): ${JSON.stringify(ev.item)}. Do it; after checking the result mark it done with {"op":"todo","done":${ev.item && ev.item.id}}.`,
      job_done: `Result of your job "${ev.label}": ${ev.ok ? 'OK' : 'FAILED – ' + ev.why}${ev.result ? ' ' + JSON.stringify(ev.result).slice(0, 400) : ''}. Check it and tell ${thread.player || 'the player'} briefly, or continue.`
    }[item.kind]
    // INSTINCT++: znana prośba, która wcześniej się udała → od razu, bez modelu
    if (this.U.flag('instinctpp') && (item.kind === 'chat' || item.kind === 'think') && !item.thread) {
      const hit = this.instinct.recall(item)
      if (hit) {
        const t0 = Date.now()
        const { results } = await this.runOps(hit.ops, thread)
        const ok = results.every(x => x.ok)
        this.U.bus.emit('ai', { t: Date.now(), source: 'instinct', model: 'Instinct++', round: 1, ms: Date.now() - t0, system: '', messages: [{ role: 'user', content: intro }], reply: { ops: hit.ops, seen: hit.seen } })
        logDecision(c, { t: Date.now(), kind: item.kind, model: 'instinct++', ask: String(intro || '').slice(0, 400), reply: { ops: hit.ops }, ok })
        if (ok) {
          const jobs = new Set(results.map(x => x.result && x.result.id).filter(Boolean))
          thread.decision = { key: hit.key, nums: hit.nums, ops: hit.ops, jobs }; thread.instinctOnly = true
          if (item.kind === 'chat') c.chat.say(['Jasne, robię.', 'Już się robi.', 'Dobra, zajmuję się tym.'][Math.floor(Math.random() * 3)], { to: thread.player })
          if (!jobs.size) this.instinct.learn(thread.decision, true)
          return
        }
        this.instinct.learn({ key: hit.key, nums: hit.nums, ops: hit.ops }, false) // nie wyszło – tym razem pomyśli model
        thread.instinctOnly = false
      }
    }
    const shape = this.instinct.shape(item)
    const local = ai.provider === 'ollama'
    const messages = [
      { role: 'system', content: systemPrompt(c, { ...cfg, ai }) },
      ...thread.history.slice(local ? -4 : -6),
      { role: 'user', content: intro + '\n\nGame state:\n' + (local ? this.ollamaContext(ai.sessionNote) : JSON.stringify(this.context())) }
    ]
    const max = Math.max(1, Math.min(cfg.ai.maxRounds || 6, 10, ai.provider === 'ollama' ? models.power(ai).rounds : 10)) // mniej zasobów = mniej rund
    for (let round = 0; round < max; round++) {
      if (c.dead || signal?.aborted) return
      if (round > 0 && item.kind !== 'chat' && this.queue.some(x => x.kind === 'chat')) return // gracz czeka – sprawa w tle poczeka
      const t0 = Date.now()
      const r = await models.ask({ ai, signal, ollamaSchema: OLLAMA_REPLY, ollamaTools: round === 0 && this.U.flag('ollamaTools') }, messages)
      // podgląd „co widzi AI”: dokładnie to, co poszło do modelu, i co odpowiedział (tylko w pamięci, nie na dysk)
      this.U.bus.emit('ai', { t: Date.now(), source: 'model', model: ai.provider + ' / ' + (ai.model || ''), round: round + 1, ms: Date.now() - t0, system: messages[0].content, messages: messages.slice(1).map(m => ({ role: m.role, content: String(m.content).slice(0, 8000) })), reply: r })
      messages.push({ role: 'assistant', content: JSON.stringify(r) })
      if (r.say) c.chat.say(r.say, { to: thread.player, from: 'sonnet' })
      const { results, instant } = await this.runOps(r.ops, thread)
      // Instinct++: zapamiętaj, co model kazał zrobić na tę prośbę; ocena przyjdzie z wynikiem zadań (job_done)
      const act = shape && round === 0 ? this.instinct.usable(r.ops) : null
      if (act && results.every(x => x.ok)) {
        const jobs = new Set(results.map(x => x.result && x.result.id).filter(Boolean))
        thread.decision = { key: shape.key, nums: shape.nums, ops: act, jobs }
        if (!jobs.size) { this.instinct.learn(thread.decision, true); thread.decision = null }
      }
      thread.history.push({ role: 'user', content: intro }, { role: 'assistant', content: JSON.stringify({ say: r.say, ops: r.ops }) })
      if (thread.history.length > 12) thread.history.splice(0, thread.history.length - 12)
      const failed = results.some(x => !x.ok)
      logDecision(c, { t: Date.now(), kind: item.kind, model: ai.provider + '/' + (ai.model || ''), state: (() => { try { return this.ollamaContext().slice(0, 1500) } catch (e) { return '' } })(), ask: String(intro || '').slice(0, 400), reply: { say: r.say, ops: r.ops }, ok: !failed, errors: results.filter(x => !x.ok).map(x => x.error).slice(0, 3) })
      if (r.done !== false && !instant && !failed) return
      // model powtarza to samo, co już się nie udało → pętla: przestań i powiedz, czego brakuje
      const sigR = JSON.stringify((Array.isArray(r.ops) ? r.ops : []).filter(Boolean).map(o => [o.op, o.do, o.kind, o.q])) + JSON.stringify(results.filter(x => !x.ok).map(x => x.error))
      if (failed && sigR === this._lastRound && this.U.flag('loops')) { // bez pytania gracza: zmień sposób
        this._lastRound = null
        messages.push({ role: 'user', content: 'You repeated the same failing action. Do NOT ask the player for help. Pick a completely different way to reach the goal (search farther, other material/tool/route) or drop it quietly.' })
        continue
      }
      this._lastRound = sigR
      messages.push({ role: 'user', content: 'Results:\n' + JSON.stringify(results).slice(0, local ? 2500 : 6000) + '\nContinue (JSON only).' })
    }
  }

  /** Wykonuje operacje (od modelu albo z Instinct++) tymi samymi drogami i zabezpieczeniami. */
  async runOps (ops, thread) {
    const c = this.c
    const results = []
    let instant = false
    for (const op of (Array.isArray(ops) ? ops : []).slice(0, 6)) {
      if (!op || !ALLOWED.has(op.op)) { results.push({ op: op && op.op, ok: false, error: 'niedozwolona operacja' }); continue }
      const q = Object.assign({}, op)
      if (thread.player) q.for = q.for || thread.player
      if (q.grants && thread.player && !this.U.isOwner(thread.player)) delete q.grants // zgody tylko od właściciela
      if (q.op === 'say') { q.to = q.to || thread.player }
      if (q.op === 'cmd' && !(thread.player && this.U.isOwner(thread.player))) { results.push({ op: 'cmd', ok: false, error: 'komendy tylko na polecenie właściciela' }); continue }
      const res = await c.ops.handle(q)
      if (INSTANT.has(q.op)) instant = true
      if (res.ok && res.result && res.result.id && (q.op === 'job' || q.op === 'plan' || q.op === 'do')) this.threads.set(res.result.id, thread)
      results.push({ op: q.op, ...res, result: res.result === undefined ? undefined : JSON.parse(JSON.stringify(res.result)) })
    }
    return { results, instant }
  }

  stop () { this.U.bus.off('event', this.onEvent); this.queue = [] }
}

module.exports = { Thinker, systemPrompt, Instinct }
