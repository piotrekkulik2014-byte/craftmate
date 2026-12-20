'use strict'
// Test na sucho modeli AI: myślenie (Claude API: budżet bez temperatury; OpenAI: reasoning_effort; Ollama: think),
// model zapasowy, „aplikacja Claude” w teście połączenia, prompt myśliciela (imię, właściciel, własne instrukcje).
const assert = require('assert')
const models = require('../../models')
const { systemPrompt } = require('../../thinker')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); process.exitCode = 1 } }
const okJson = JSON.stringify({ say: 'ok', ops: [], done: true })
function fake (reply) { const calls = []; global.fetch = async (url, o) => { if (url.endsWith('/api/version')) return { ok: true }; calls.push({ url, body: JSON.parse(o.body) }); return typeof reply === 'function' ? reply(url) : { ok: true, json: async () => reply } }; return calls }

;(async () => {
  await T('Claude API: myślenie z budżetem, bez temperatury', async () => {
    const calls = fake({ content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: okJson }] })
    await models.ask({ ai: { provider: 'anthropic', model: 'x', apiKey: 'k', thinking: { enabled: true, level: 'low' } } }, [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }])
    assert.deepStrictEqual(calls[0].body.thinking, { type: 'enabled', budget_tokens: 1024 })
    assert.strictEqual(calls[0].body.temperature, undefined)
  })
  await T('OpenAI: reasoning_effort; Ollama: think', async () => {
    let calls = fake({ choices: [{ message: { content: okJson } }] })
    await models.ask({ ai: { provider: 'openai', model: 'o4-mini', thinking: { enabled: true, level: 'high' } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(calls[0].body.reasoning_effort, 'high')
    // 3.4.0 (#30): zwykły model OpenAI – bez reasoning_effort (inaczej 400), z temperaturą
    calls = fake({ choices: [{ message: { content: okJson } }] })
    await models.ask({ ai: { provider: 'openai', model: 'gpt-4o-mini', thinking: { enabled: true, level: 'high' } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(calls[0].body.reasoning_effort, undefined); assert.strictEqual(calls[0].body.temperature, 0.3)
    // inny dostawca zgodny z OpenAI odrzuca reasoning_effort → druga próba bez niego
    calls = fake((url) => calls.length === 1 ? { ok: false, status: 400, text: async () => '{"error":{"message":"Unrecognized request argument supplied: reasoning_effort"}}' } : { ok: true, json: async () => ({ choices: [{ message: { content: okJson } }] }) })
    await models.ask({ ai: { provider: 'openai', baseUrl: 'https://inny.example/v1', model: 'cokolwiek', thinking: { enabled: true } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(calls.length, 2); assert.strictEqual(calls[1].body.reasoning_effort, undefined)
    calls = fake({ message: { content: okJson } })
    await models.ask({ ai: { provider: 'ollama', model: 'x', thinking: { enabled: true, level: 'high' } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(calls[0].body.think, 'high')
  })
  await T('polecany model zależy od RAM-u i dotyczy lokalnej Ollamy na Macu', async () => {
    const mac = gib => ({ platform: () => 'darwin', totalmem: () => gib * 1024 ** 3, cpus: () => [{ model: 'Apple M2' }] })
    assert.deepStrictEqual(models.localModelRecommendation('', mac(8)), { model: 'qwen3:1.7b', ramGiB: 8, chip: 'Apple M2', level: 'balanced' })
    assert.strictEqual(models.localModelRecommendation('http://127.0.0.1:11434', mac(16)).model, 'qwen3:4b')
    assert.strictEqual(models.localModelRecommendation('http://[::1]:11434', mac(24)).model, 'qwen3:8b')
    assert.strictEqual(models.localModelRecommendation('http://localhost:11434@ollama.example', mac(24)), null)
    assert.strictEqual(models.localModelRecommendation('', { ...mac(16), platform: () => 'linux' }), null)
  })
  await T('pobieranie modelu: strumień z postępem, dowolna nazwa, błąd z Ollamy, zła nazwa', async () => {
    const real = global.fetch
    const lines = (arr) => ({ ok: true, body: (async function * () { for (const l of arr) yield Buffer.from(JSON.stringify(l) + '\n') })() })
    let sent = null
    global.fetch = async (url, o) => {
      if (url.endsWith('/api/version')) return { ok: true }
      sent = { url, body: JSON.parse(o.body) }
      return lines([{ status: 'pulling manifest' }, { status: 'pulling abc', total: 1000, completed: 250 }, { status: 'pulling abc', total: 1000, completed: 1000 }, { status: 'success' }])
    }
    assert(models.pullModel('http://localhost:11434', 'llama3.2:3b').ok)
    for (let i = 0; i < 50 && !models.pullProgress().find(j => j.model === 'llama3.2:3b').done; i++) await new Promise(r => setTimeout(r, 10))
    const j = models.pullProgress().find(j => j.model === 'llama3.2:3b')
    assert(j.ok && j.pct === 100 && j.total === 1000, JSON.stringify(j))
    assert.deepStrictEqual(sent, { url: 'http://localhost:11434/api/pull', body: { model: 'llama3.2:3b', stream: true } })
    global.fetch = async (url) => url.endsWith('/api/version') ? { ok: true } : lines([{ error: 'pull model manifest: file does not exist' }])
    models.pullModel('', 'nieistnieje:1b')
    for (let i = 0; i < 50 && !models.pullProgress().find(j => j.model === 'nieistnieje:1b').done; i++) await new Promise(r => setTimeout(r, 10))
    assert(/does not exist/.test(models.pullProgress().find(j => j.model === 'nieistnieje:1b').error))
    assert(!models.pullModel('', 'rm -rf /').ok, 'zła nazwa odrzucona')
    global.fetch = real
  })
  await T('Ollama dostaje schemat i jedną poprawkę po nieprawidłowej odpowiedzi', async () => {
    const schema = { properties: { ops: { items: { properties: { op: { enum: ['do'] } } } } } }
    let attempts = 0
    const calls = fake(() => {
      const ops = ++attempts === 1 ? [{ op: 'unknown' }] : [{ op: 'do', do: 'craft', item: 'torch', count: 4 }]
      return { ok: true, json: async () => ({ message: { content: JSON.stringify({ say: '', ops, done: true }) } }) }
    })
    const messages = [{ role: 'user', content: 'zrób pochodnie' }]
    const result = await models.ask({ ai: { provider: 'ollama', model: 'x' }, ollamaSchema: schema }, messages)
    assert.deepStrictEqual(result.ops, [{ op: 'do', do: 'craft', item: 'torch', count: 4 }])
    assert.deepStrictEqual(calls[0].body.format, schema)
    assert.match(calls[1].body.messages.at(-1).content, /Popraw odpowiedź JSON/)
    assert.strictEqual(messages.length, 1)
  })
  await T('narzędzia Ollamy korzystają z kolejki operacji i mają powrót do JSON', async () => {
    const ai = { provider: 'ollama', model: 'qwen3:4b' }
    const messages = [{ role: 'user', content: 'zrób pochodnie' }]
    const stub = name => fake(url => ({
      ok: true,
      json: async () => url.endsWith('/show') ? { capabilities: ['tools'] } : {
        message: { content: okJson, tool_calls: [{ function: { name, arguments: { item: 'torch', count: 4, grants: { digDown: true } } } }] }
      }
    }))
    let calls = stub('craft')
    const result = await models.ask({ ai, ollamaTools: true }, messages)
    assert.deepStrictEqual(result.ops, [{ op: 'do', do: 'craft', item: 'torch', count: 4 }])
    assert.deepStrictEqual(calls[1].body.tools.map(t => t.function.name), ['craft', 'goto', 'dig'])
    calls = stub('cmd')
    assert.deepStrictEqual((await models.ask({ ai, ollamaTools: true }, messages)).ops, [])
    assert.strictEqual(calls.length, 2, 'zakazana funkcja → zwykła odpowiedź z tej samej rozmowy, bez drugiego pytania')
    calls = stub('craft')
    await models.ask({ ai }, messages)
    assert.strictEqual(calls.length, 1)
    assert.strictEqual(calls[0].body.tools, undefined)
  })
  await T('model zapasowy przejmuje, gdy główny padnie', async () => {
    const calls = fake((url) => url.includes('anthropic') ? { ok: false, status: 529, text: async () => 'overloaded' } : { ok: true, json: async () => ({ message: { content: okJson } }) })
    const r = await models.ask({ ai: { provider: 'anthropic', model: 'x', apiKey: 'k', fallback: { enabled: true, provider: 'ollama', model: 'gemma4:e4b' } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(r.done, true); assert.strictEqual(calls[1].body.model, 'gemma4:e4b')
  })
  await T('test połączenia „aplikacja Claude” mówi, czy Claude słucha', async () => {
    await assert.rejects(models.testModel({ provider: 'claude-app', bridgeDir: '/tmp/nie-ma-takiego' }), /nie słucha/)
  })
  await T('prompt myśliciela: imię bota, właściciel, własne instrukcje, poziom myślenia', () => {
    const c = { bot: { username: 'Steve', version: '26.1' }, ownerName: () => 'Piotrek', JOBS: { collect: {}, build: {}, prim: {}, plan: {} } }
    const p = systemPrompt(c, { ai: { customPrompt: 'Mów jak pirat.', thinking: { enabled: true, level: 'high' } } })
    const local = systemPrompt(c, { ai: { provider: 'ollama' } })
    assert(local.includes('"item":"torch"') && !p.includes('Examples for local models'))
    assert(p.includes('part of Steve') && p.includes('Owner: Piotrek') && p.includes('Mów jak pirat.') && p.includes('very carefully') && p.includes('collect, build'))
  })
  await T('myśliciel wykrywa pętlę: ten sam problem 3. raz (inne liczby) = stop i prośba o pomoc', () => {
    const { Thinker } = require('../../thinker')
    const th = Object.create(Thinker.prototype); th.problems = []
    assert(!th.looping('zbieram drewno: nie dochodzę do 10 64 3'))
    assert(!th.looping('zbieram drewno: nie dochodzę do 12 64 -3'))
    assert(th.looping('zbieram drewno: nie dochodzę do 11 65 4'))
    assert(!th.looping('inny problem'))
  })
  await T('kropka „Myślenie”: Ollama aktywna bez bota; gotowa tylko, gdy działa i ma model', async () => {
    const { Thinker } = require('../../thinker'); const models = require('../../models')
    assert(Thinker.activeFor({ provider: 'ollama', model: 'gemma4:12b' }), 'Ollama wybrana = myśliciel aktywny (także bez bota)')
    assert(!Thinker.activeFor({ provider: 'ollama', enabled: false }))
    const real = global.fetch
    global.fetch = async () => ({ ok: true, json: async () => ({ models: [{ name: 'gemma4:12b' }, { name: 'qwen3:latest' }] }) })
    assert((await models.ready({ provider: 'ollama', model: 'gemma4:12b' })).ok)
    assert((await models.ready({ provider: 'ollama', model: 'qwen3' })).ok)
    const miss = await models.ready({ provider: 'ollama', model: 'llama9' }); assert(!miss.ok && /llama9.*pobierz/.test(miss.why))
    global.fetch = async url => { if (url.endsWith('/api/version')) return { ok: true }; throw new Error('ECONNREFUSED') }
    const off = await models.ready({ provider: 'ollama', model: 'gemma4:12b', ollamaUrl: 'http://192.168.1.50:11434' }); assert(!off.ok && /nie odpowiada/.test(off.why))
    global.fetch = real
  })
  await T('3.2.4: pytanie gracza przed sprawami w tle i przerywa myślenie w tle; model bez wywołań funkcji = jedno pytanie', async () => {
    const { Thinker } = require('../../thinker')
    const me = { queue: [{ kind: 'think' }, { kind: 'todo' }], busy: true, current: { kind: 'job_done' }, ctl: new AbortController(), pump () {} }
    Thinker.prototype.push.call(me, { kind: 'chat', ev: { text: 'co masz?' } })
    assert.deepStrictEqual(me.queue.map(x => x.kind), ['chat', 'think', 'todo'])
    assert(me.ctl.signal.aborted, 'myślenie w tle przerwane')
    const me2 = { queue: [], busy: true, current: { kind: 'chat' }, ctl: new AbortController(), pump () {} }
    Thinker.prototype.push.call(me2, { kind: 'chat' })
    assert(!me2.ctl.signal.aborted, 'rozmowy nie przerywamy')
    // narzędzia Ollamy: brak wywołań funkcji → bierzemy zwykłą odpowiedź, bez drugiego pytania
    const real = global.fetch; let chats = 0
    global.fetch = async (url, o) => {
      if (url.endsWith('/api/version')) return { ok: true }
      if (url.endsWith('/api/show')) return { ok: true, json: async () => ({ capabilities: ['tools'] }) }
      chats++; return { ok: true, json: async () => ({ message: { content: '{"say":"Mam 5 chleba","ops":[],"done":true}' } }) }
    }
    const r = await models.ask({ ai: { provider: 'ollama', model: 'qwen3:4b' }, ollamaTools: true, ollamaSchema: null }, [{ role: 'user', content: 'co masz?' }])
    assert.strictEqual(r.say, 'Mam 5 chleba'); assert.strictEqual(chats, 1, 'jedno pytanie do modelu, nie dwa')
    // keep_alive: model zostaje w pamięci
    let body = null; global.fetch = async (url, o) => url.endsWith('/api/version') ? { ok: true } : (body = JSON.parse(o.body), { ok: true, json: async () => ({ message: { content: '{"say":"","ops":[],"done":true}' } }) })
    await models.ask({ ai: { provider: 'ollama', model: 'x' } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(body.keep_alive, '30m')
    global.fetch = real
  })
  await T('3.2.5: moc komputera – mniej/więcej zasobów zmienia model, kontekst i długość odpowiedzi', async () => {
    const mac = (gb) => ({ platform: () => 'darwin', totalmem: () => gb * 1024 ** 3, cpus: () => [{ model: 'Apple M5' }] })
    assert.strictEqual(models.localModelRecommendation('', mac(16), 'balanced').model, 'qwen3:4b')
    assert.strictEqual(models.localModelRecommendation('', mac(16), 'low').model, 'qwen3:1.7b')
    assert.strictEqual(models.localModelRecommendation('', mac(16), 'high').model, 'qwen3:8b')
    assert.strictEqual(models.localModelRecommendation('', mac(8), 'high').model, 'qwen3:4b', 'nie poleca za dużego')
    const real = global.fetch; let body = null
    global.fetch = async (url, o) => url.endsWith('/api/version') ? { ok: true } : (body = JSON.parse(o.body), { ok: true, json: async () => ({ message: { content: '{"say":"","ops":[],"done":true}' } }) })
    await models.ask({ ai: { provider: 'ollama', model: 'x', localPower: 'low', thinking: { enabled: true } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(body.keep_alive, '2m')
    assert.strictEqual(await models.warmUp({ provider: 'ollama', model: 'x', localPower: 'low' }), false)
    assert.strictEqual(body.options.num_ctx, 4096); assert.strictEqual(body.options.num_predict, 400); assert.strictEqual(body.think, undefined, 'mniej zasobów = bez myślenia dłużej')
    await models.ask({ ai: { provider: 'ollama', model: 'x', localPower: 'high' } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(body.options.num_ctx, 16384); assert.strictEqual(body.keep_alive, '60m')
    global.fetch = real
  })
  console.log(`\n${ok} testów OK`)
})()
