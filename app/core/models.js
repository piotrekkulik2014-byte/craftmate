'use strict'
// MODELE AI: Ollama (lokalnie), API zgodne z OpenAI, Claude API. Odpowiedź zawsze jako JSON.
// „Aplikacja Claude” to osobny tryb: Claude w czacie steruje botem przez folder-most (bridge.js + cb.py).
const os = require('os')
const bridge = require('./bridge')

const OLLAMA_DEFAULT = 'http://localhost:11434'

/**
 * MOC KOMPUTERA dla modelu lokalnego (Model AI → „Mniej / Zrównoważony / Więcej zasobów”):
 * mniejszy albo większy polecany model, pamięć rozmowy (kontekst), długość odpowiedzi, jak długo model zostaje w pamięci,
 * ile rund myślenia na sprawę i czy wolno „myśleć dłużej”.
 */
const POWER = {
  low: { shift: -1, ctx: 4096, predict: 400, keep: '2m', rounds: 3, think: false },
  balanced: { shift: 0, ctx: 8192, predict: 700, keep: '30m', rounds: 6, think: true },
  high: { shift: 1, ctx: 16384, predict: 1200, keep: '60m', rounds: 8, think: true }
}
const power = (ai) => POWER[ai && ai.localPower] || POWER.balanced
const LADDER = ['qwen3:1.7b', 'qwen3:4b', 'qwen3:8b', 'qwen3:14b']
function localModelRecommendation (url, machine = os, level) {
  let base
  try { base = new URL(url || OLLAMA_DEFAULT) } catch { return null }
  if (machine.platform() !== 'darwin' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) ||
    !['http:', 'https:'].includes(base.protocol) || base.username || base.password) return null

  const ramGiB = Math.round(machine.totalmem() / (1024 ** 3))
  const base0 = ramGiB >= 48 ? 3 : ramGiB >= 24 ? 2 : ramGiB >= 12 ? 1 : 0
  const ceiling = ramGiB >= 24 ? 3 : ramGiB >= 16 ? 2 : ramGiB >= 8 ? 1 : 0 // „więcej zasobów” nie poleci modelu, który się nie zmieści
  const i = Math.max(0, Math.min(ceiling, base0 + (POWER[level] || POWER.balanced).shift))
  return { model: LADDER[i], ramGiB, chip: machine.cpus()[0]?.model || '', level: POWER[level] ? level : 'balanced' }
}

// ---------- OLLAMA BEZ WŁĄCZANIA APLIKACJI: aplikacja sama startuje „ollama serve” w tle, gdy jest potrzebna ----------
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const G = global.__craftmateOllama || (global.__craftmateOllama = { proc: null, starting: null, pulls: {} }) // przeżywa przeładowanie kodu
const baseOf = (url) => String(url || OLLAMA_DEFAULT).replace(/\/$/, '')
function isLocal (base) { try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname) } catch (e) { return false } }
async function alive (base) {
  try { return (await fetch(base + '/api/version', { signal: AbortSignal.timeout(1500) })).ok } catch (e) { return false }
}
/** gdzie leży program ollama (aplikacja Ollama.app albo Homebrew) */
function findOllama () {
  const home = os.homedir()
  const list = ['/Applications/Ollama.app/Contents/Resources/ollama', path.join(home, 'Applications/Ollama.app/Contents/Resources/ollama'),
    '/opt/homebrew/bin/ollama', '/usr/local/bin/ollama', '/usr/bin/ollama']
  return list.find(f => { try { fs.accessSync(f, fs.constants.X_OK); return true } catch (e) { return false } }) || null
}
/** Ollama działa? Jeśli nie, a jest zainstalowana na tym komputerze – uruchom ją w tle (bez okna aplikacji). */
async function ensureOllama (url) {
  const base = baseOf(url)
  if (await alive(base)) return { ok: true }
  if (!isLocal(base)) return { ok: false, why: `Ollama pod adresem ${base} nie odpowiada` }
  const bin = findOllama()
  if (!bin) return { ok: false, missing: true, why: 'Ollama nie jest zainstalowana – pobierz ją z ollama.com (wystarczy zainstalować, włączać nie trzeba)' }
  if (!G.starting) {
    G.starting = (async () => {
      if (!G.proc) {
        const host = new URL(base).host
        G.proc = spawn(bin, ['serve'], { env: { ...process.env, OLLAMA_HOST: host }, stdio: 'ignore' })
        G.proc.on('exit', () => { G.proc = null })
        G.proc.on('error', () => { G.proc = null })
      }
      for (let i = 0; i < 60; i++) { if (await alive(base)) return true; await new Promise(r => setTimeout(r, 250)) }
      return false
    })().finally(() => { G.starting = null })
  }
  return (await G.starting) ? { ok: true, started: true } : { ok: false, why: 'Ollama nie wystartowała – spróbuj otworzyć aplikację Ollama raz ręcznie' }
}
/** zamknij Ollamę, jeśli to my ją uruchomiliśmy (przy wyjściu z aplikacji) */
function stopOllama () { if (G.proc) { try { G.proc.kill() } catch (e) {} G.proc = null } }

// ---------- POBIERANIE MODELI z postępem (dowolna nazwa, np. qwen3:8b, gemma3:4b, llama3.2:3b) ----------
const MODEL_NAME = /^[a-z0-9][a-z0-9._\-/]*(:[a-z0-9._\-]+)?$/i
function pullModel (url, model) {
  model = String(model || '').trim()
  if (!MODEL_NAME.test(model) || model.length > 120) return { ok: false, error: 'Nieprawidłowa nazwa modelu' }
  const cur = G.pulls[model]
  if (cur && !cur.done) return { ok: true, already: true }
  const job = G.pulls[model] = { model, status: 'łączę z Ollamą…', total: 0, completed: 0, pct: 0, speed: 0, done: false, ok: false, error: '', started: Date.now() }
  const ctl = job.ctl = new AbortController()
  ;(async () => {
    const e = await ensureOllama(url)
    if (!e.ok) throw new Error(e.why)
    const res = await fetch(baseOf(url) + '/api/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, stream: true }), signal: ctl.signal, redirect: 'error' })
    if (!res.ok || !res.body) throw new Error('Ollama: ' + res.status + ' ' + (await res.text().catch(() => '')).slice(0, 200))
    const dec = new TextDecoder(); let buf = ''; let last = { t: Date.now(), c: 0 }
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true })
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
        if (!line) continue
        let m; try { m = JSON.parse(line) } catch (err) { continue }
        if (m.error) throw new Error(m.error)
        job.status = m.status || job.status
        if (m.total) {
          if (m.total !== job.total) { job.total = m.total; last = { t: Date.now(), c: m.completed || 0 } }
          job.completed = m.completed || 0
          job.pct = Math.min(100, Math.round(job.completed / job.total * 1000) / 10)
          const dt = (Date.now() - last.t) / 1000
          if (dt >= 1) { job.speed = Math.max(0, (job.completed - last.c) / dt); last = { t: Date.now(), c: job.completed } }
        }
        if (m.status === 'success') { job.ok = true; job.pct = 100 }
      }
    }
    if (!job.ok) throw new Error('Ollama przerwała pobieranie')
  })().catch(err => { job.error = ctl.signal.aborted ? 'anulowano' : (err.message === 'fetch failed' ? 'brak połączenia z Ollamą' : err.message) })
    .finally(() => { job.done = true; job.status = job.ok ? 'gotowe' : job.error; delete job.ctl; job.ended = Date.now() })
  return { ok: true }
}
/** stan pobierania (okno pyta co chwilę); skończone znikają po minucie */
function pullProgress () {
  const now = Date.now()
  for (const [k, j] of Object.entries(G.pulls)) if (j.done && now - j.ended > 60000) delete G.pulls[k]
  return Object.values(G.pulls).map(({ ctl, ...j }) => j)
}
function cancelPull (model) { const j = G.pulls[model]; if (j && j.ctl) j.ctl.abort(); return true }

/** zainstalowane modele (Ollama uruchamia się sama, jeśli trzeba) */
async function listModels (url) {
  const e = await ensureOllama(url)
  if (!e.ok) return { ok: false, error: e.why, missing: !!e.missing }
  const r = await fetch(baseOf(url) + '/api/tags', { signal: AbortSignal.timeout(5000) })
  if (!r.ok) return { ok: false, error: 'Ollama: ' + r.status }
  const j = await r.json()
  return { ok: true, started: !!e.started, models: (j.models || []).map(m => m.name), sizes: Object.fromEntries((j.models || []).map(m => [m.name, m.size])) }
}

async function pullRecommendedModel (url) {
  const recommendation = localModelRecommendation(url)
  if (!recommendation) throw new Error('Zalecane modele można pobierać z lokalnej Ollamy na Macu.')
  const r = pullModel(url, recommendation.model)
  if (!r.ok) throw new Error(r.error)
  return recommendation.model
}

function extractJson (text) {
  try { return JSON.parse(text) } catch (e) { /* model mógł dodać tekst wokół JSON-a */ }
  const m = String(text || '').match(/\{[\s\S]*\}/)
  if (!m) throw new Error('brak JSON')
  return JSON.parse(m[0])
}

const POSITION = { type: 'array', items: { type: 'integer' }, minItems: 3, maxItems: 3 }
const TOOL_DEFINITIONS = {
  craft: {
    description: 'Queue crafting a Minecraft item by registry name.',
    properties: { item: { type: 'string' }, count: { type: 'integer', minimum: 1, maximum: 64 } }
  },
  goto: { description: 'Queue walking to [x, y, z].', properties: { pos: POSITION } },
  dig: { description: 'Queue digging one unprotected block at [x, y, z].', properties: { pos: POSITION } }
}
const OLLAMA_TOOLS = Object.entries(TOOL_DEFINITIONS).map(([name, { description, properties }]) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required: Object.keys(properties) } }
}))

function toolOperation (call) {
  const name = call?.function?.name
  const args = call?.function?.arguments
  if (!args || !Object.hasOwn(TOOL_DEFINITIONS, name)) return null
  if (name === 'craft') {
    const { item, count } = args
    if (typeof item !== 'string' || !/^[a-z0-9_]{1,80}$/.test(item) || !Number.isInteger(count) || count < 1 || count > 64) return null
    return { op: 'do', do: 'craft', item, count }
  }
  const pos = args.pos
  if (!Array.isArray(pos) || pos.length !== 3 || !pos.every(n => Number.isSafeInteger(n) && Math.abs(n) <= 30000000)) return null
  return { op: 'do', do: name, pos }
}

async function post (url, headers, body, signal) {
  let res
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal })
  } catch (e) {
    if (signal?.aborted) { const err = new Error('przerwano'); err.name = 'AbortError'; throw err }
    throw new Error(`nie mogę połączyć się z ${new URL(url).host} – sprawdź adres i czy usługa działa`)
  }
  if (!res.ok) throw new Error(`${new URL(url).host}: ${res.status} ${(await res.text()).slice(0, 200)}`)
  return res.json()
}


const THINK_BUDGET = { low: 1024, medium: 4000, high: 12000 }
// 3.4.1 (#44): obecne modele Claude (4.6 i nowsze: Haiku/Sonnet/Opus 5.x) nie przyjmują temperatury ani budget_tokens
// (błąd 400) i myślą same (adaptive) – głębię ustawia output_config.effort. Stare modele (3.x, 4.0–4.5) jak dotąd.
function claudeModern (model) {
  const m = /claude-(?:opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d+))?/i.exec(String(model || ''))
  if (!m) return false
  const major = +m[1]; const minor = m[2] && m[2].length <= 2 ? +m[2] : 0
  return major > 4 || (major === 4 && minor >= 6)
}
function anthropicBody (ai, system, messages) {
  const body = { model: ai.model, max_tokens: 1024, system, messages }
  if (claudeModern(ai.model)) {
    const on = ai.thinking && ai.thinking.enabled
    body.output_config = { effort: on ? (ai.thinking.level || 'medium') : 'low' }
    if (on) body.thinking = { type: 'adaptive' } // na 4.6 bez tego nie myśli; na 5.x i tak domyślne
    body.max_tokens = on ? 16000 : 4000 // myślenie wlicza się w max_tokens – za mało = ucięta odpowiedź
    return body
  }
  if (ai.thinking && ai.thinking.enabled) {
    const budget = THINK_BUDGET[ai.thinking.level] || THINK_BUDGET.medium
    body.thinking = { type: 'enabled', budget_tokens: budget } // przy myśleniu API nie przyjmuje własnej temperatury
    body.max_tokens = budget + 2048
  } else body.temperature = ai.temperature ?? 0.3
  return body
}

// model zostaje w pamięci 30 min (domyślnie Ollama wyrzuca go po 5 min i każde pytanie po przerwie czeka na wczytanie)
const KEEP = '30m'
function ollamaChat (ai, messages, extra, signal) {
  const P = power(ai)
  const body = { model: ai.model, messages, stream: false, keep_alive: P.keep, options: { temperature: ai.temperature ?? 0.3, num_ctx: P.ctx, num_predict: P.predict }, ...extra }
  if (ai.thinking?.enabled && P.think) body.think = ai.thinking.level === 'medium' ? true : ai.thinking.level
  const base = (ai.ollamaUrl || OLLAMA_DEFAULT).replace(/\/$/, '')
  return ensureOllama(base).then(() => post(base + '/api/chat', {}, body, signal))
}

/** wczytaj model do pamięci zawczasu (bot wszedł do gry) – pierwsze pytanie nie czeka na wczytanie */
const warmed = {}
async function warmUp (ai) {
  if (!ai || ai.enabled === false || ai.localPower === 'low' || ai.provider !== 'ollama' || !ai.model) return false
  const base = baseOf(ai.ollamaUrl); const key = base + '|' + ai.model
  if (Date.now() - (warmed[key] || 0) < 20 * 60000) return true
  warmed[key] = Date.now()
  const P = power(ai)
  try { if (!(await ensureOllama(base)).ok) return false; await post(base + '/api/generate', {}, { model: ai.model, keep_alive: P.keep, options: { num_ctx: P.ctx } }, AbortSignal.timeout(180000)); return true } catch (e) { warmed[key] = 0; return false }
}

async function tryToolCall (ai, messages, signal) {
  const base = (ai.ollamaUrl || OLLAMA_DEFAULT).replace(/\/$/, '')
  try {
    const { capabilities } = await post(base + '/api/show', {}, { model: ai.model }, AbortSignal.timeout(3000))
    if (!capabilities?.includes('tools')) return null
    const conversation = messages.concat({ role: 'user', content: 'Use the available functions for crafting, movement or digging when suitable. Keep all other replies in the requested JSON format.' })
    const { message } = await ollamaChat(ai, conversation, { tools: OLLAMA_TOOLS }, signal ? AbortSignal.any([signal, AbortSignal.timeout(120000)]) : AbortSignal.timeout(120000))
    if (Array.isArray(message?.tool_calls) && message.tool_calls.length && message.tool_calls.length <= 6) {
      const ops = message.tool_calls.map(toolOperation)
      if (ops.every(Boolean)) return { say: '', ops, done: true }
    }
    // bez wywołań funkcji: odpowiedź modelu i tak jest gotowa – użyj jej zamiast pytać drugi raz (to podwajało czas)
    try { const r = extractJson(message?.content || ''); if (typeof r?.say === 'string' && Array.isArray(r.ops)) return r } catch (e) {}
    return null
  } catch (e) {
    if (signal?.aborted) throw e
    return null
  }
}

const OPENAI_REASONING = /^(o\d|gpt-5|gpt-oss)/i

const PROVIDERS = {
  async ollama (ai, messages, schema, signal) {
    const data = await ollamaChat(ai, messages, { format: schema || 'json' }, signal)
    return data.message.content
  },
  async openai (ai, messages, schema, signal) {
    const base = (ai.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')
    const body = { model: ai.model, messages, response_format: { type: 'json_object' } }
    // 3.4.0 (#30): „myślenie” tylko dla modeli, które je mają (o1/o3/o4…, gpt-5…); zwykły model (gpt-4o-mini) odrzuca
    // reasoning_effort błędem 400 – wtedy też druga próba bez niego (inni dostawcy zgodni z OpenAI, nieznane modele)
    const think = ai.thinking && ai.thinking.enabled && (!/api\.openai\.com/.test(base) || OPENAI_REASONING.test(String(ai.model || '')))
    if (think) body.reasoning_effort = ai.thinking.level || 'medium'
    // 3.4.1 (#44): modele rozumujące OpenAI (o1/o3/o4, gpt-5) nie przyjmują temperatury – nawet bez „myślenia”
    else if (!OPENAI_REASONING.test(String(ai.model || ''))) body.temperature = ai.temperature ?? 0.3
    const auth = ai.apiKey ? { Authorization: `Bearer ${ai.apiKey}` } : {}
    let data
    try { data = await post(`${base}/chat/completions`, auth, body, signal) } catch (e) {
      if (!think || !/: 400 .*reasoning/i.test(e.message)) throw e
      delete body.reasoning_effort; if (!OPENAI_REASONING.test(String(ai.model || ''))) body.temperature = ai.temperature ?? 0.3
      data = await post(`${base}/chat/completions`, auth, body, signal)
    }
    return data.choices[0].message.content
  },
  async anthropic (ai, messages, schema, signal) {
    const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n')
    const rest = messages.filter(m => m.role !== 'system')
    const data = await post('https://api.anthropic.com/v1/messages',
      { 'x-api-key': ai.apiKey || '', 'anthropic-version': '2023-06-01' },
      anthropicBody(ai, system, rest), signal)
    return (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('')
  }
}

// Główny model, a gdy zawiedzie (brak połączenia, limit, przekroczony czas) – model zapasowy.
async function ask (cfg, messages) {
  if (cfg.ai.provider === 'ollama' && cfg.ollamaTools) {
    const reply = await tryToolCall(cfg.ai, messages, cfg.signal)
    if (reply) return reply
  }
  try {
    return await askOne(cfg.ai, messages, cfg.ollamaSchema, cfg.signal)
  } catch (e) {
    const fb = cfg.ai.fallback
    if (cfg.signal?.aborted || !fb || !fb.enabled || !fb.provider) throw e
    const ai = { ...cfg.ai, ...fb, apiKey: fb.apiKey || '', fallback: null }
    try { return await askOne(ai, messages, cfg.ollamaSchema) } catch (e2) {
      throw new Error(`${e.message} (zapasowy: ${e2.message})`)
    }
  }
}

async function askOne (ai, messages, ollamaSchema, signal) {
  const name = ai.provider || 'ollama'
  const provider = PROVIDERS[name]
  if (!provider) throw new Error(`nieznany dostawca modelu: ${name}`)
  const schema = name === 'ollama' ? ollamaSchema : null
  let conversation = messages.slice()
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await provider(ai, conversation, schema, signal)
    try {
      const reply = extractJson(text)
      if (schema && (typeof reply?.say !== 'string' || typeof reply.done !== 'boolean' || !Array.isArray(reply.ops) ||
        reply.ops.length > 6 || reply.ops.some(op => !schema.properties.ops.items.properties.op.enum.includes(op?.op)))) {
        throw new Error('użyj pól say (tekst), ops (do 6 dozwolonych operacji) i done (true lub false)')
      }
      return reply
    } catch (e) {
      conversation = conversation.concat(
        { role: 'assistant', content: String(text).slice(0, 500) },
        { role: 'user', content: schema ? 'Popraw odpowiedź JSON: ' + e.message : 'That was not valid JSON. Reply again with JSON only.' }
      )
    }
  }
  throw new Error('model nie odpowiedział poprawnym JSON-em')
}

// Szybki test połączenia z modelem (przycisk „Testuj” w aplikacji).
async function testModel (ai) {
  const t0 = Date.now()
  if (ai.provider === 'claude-app') {
    const st = bridge.status(ai)
    if (st.listening) return { ok: true, ms: 0, msg: 'Claude w aplikacji słucha' }
    throw new Error('Claude w aplikacji nie słucha – otwórz czat w aplikacji Claude i wpisz /most-bota-minecraft')
  }
  const reply = await ask({ ai }, [
    { role: 'system', content: 'Reply ONLY with JSON: {"ok":true,"msg":"short Polish greeting"}' },
    { role: 'user', content: 'Test' }
  ])
  return { ok: true, ms: Date.now() - t0, msg: reply.msg || 'OK' }
}

/** Czy model odpowie (do kropki „Myślenie”): Ollama – działa i ma ten model; API – zakładamy, że tak (klucz w pęku kluczy). */
async function ready (ai) {
  if (!ai || ai.provider !== 'ollama') return { ok: true }
  const r = await listModels(ai.ollamaUrl).catch(e => ({ ok: false, error: 'Ollama nie odpowiada' }))
  if (!r.ok) return { ok: false, why: r.error }
  const names = r.models
  const m = String(ai.model || '')
  if (!m) return { ok: false, why: 'nie wybrano modelu' }
  if (!names.some(n => n === m || n === m + ':latest' || n.replace(/:latest$/, '') === m)) return { ok: false, why: `w Ollamie nie ma modelu ${m} – pobierz go w zakładce Model AI` }
  return { ok: true }
}

module.exports = { anthropicBody, claudeModern, ask, askOne, testModel, extractJson, PROVIDERS, ready, localModelRecommendation, pullRecommendedModel, ensureOllama, stopOllama, warmUp, POWER, power, findOllama, pullModel, pullProgress, cancelPull, listModels }
