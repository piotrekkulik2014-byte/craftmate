// CZAT — jeden głos <Claude>. Wszystko, co bot mówi (on sam i Sonnet), idzie jedną kolejką:
// max 1 wiadomość na ~1,8 s (za szybko = kick „chat_validation_failed”), bez dubli, bez słów o „mózgach”.
// Zapamiętuje ostatnią rozmowę (pamiec/rozmowa.json), żeby Sonnet miał kontekst.
'use strict'
const fs = require('fs')
const path = require('path')
const U = require('./util')

// 3.4.0 (#27): nazwy modeli tylko z ich końcówkami (Opusa, Sonnetem…) – „opuszczam” i zwykłe „przekazuję ci deski” zostają
const META = /(?<![\p{L}\d])(sonnet(a|em|cie|owi|y|ów)?|haiku|opus(a|em|ie|owi|y|ów)?|drugi\p{L}* m[óo]zg\p{L}*|m[óo]zg\p{L}*|model\p{L}* (ai|językow\p{L}*)|(przekazuj[eę]|przekaza[łl]em)(?!\s+(ci|tobie|ciebie|mu|jej|wam|im|\d)(?![\p{L}\d])))(?![\p{L}\d])/giu

function createChat (bot, store, opts) {
  opts = opts || {}
  const live = () => (opts.settings ? opts.settings() : {}) || {}
  const C = {}
  const q = []
  let busy = false
  let closed = false
  let last = { text: null, t: 0 }
  const talk = store.get('rozmowa', () => ({ lines: [] }))
  C.replyTo = null // komu odpowiadać szeptem (ostatni, kto pisał do bota)
  // 3.4.0 (#23): szept komendą, którą serwer naprawdę ma (lista komend z pakietu declare_commands) –
  // na serwerach z wtyczkami /tell bywa wyłączone albo zastąpione przez /msg, /w. Bez żadnej z nich → publicznie.
  C.tellCmd = 'tell'
  const onCommands = (p) => {
    try {
      const root = p.nodes[p.rootIndex]
      const names = new Set(root.children.map(i => p.nodes[i] && p.nodes[i].extraNodeData && p.nodes[i].extraNodeData.name).filter(Boolean))
      if (names.size) C.tellCmd = ['tell', 'msg', 'w', 'whisper', 'm'].find(n => names.has(n)) || null
    } catch (e) {}
  }
  if (bot._client && bot._client.on) bot._client.on('declare_commands', onCommands)
  C.gap = 1800 // ms między wiadomościami (szybciej = kick chat_validation)

  C.remember = (who, text) => {
    talk.lines.push([Date.now(), who, String(text).slice(0, 200)])
    if (talk.lines.length > 40) talk.lines.splice(0, talk.lines.length - 40)
    store.mark('rozmowa')
  }
  C.recent = (n) => talk.lines.slice(-(n || 12)).map(([t, w, s]) => `${U.hhmm(t)} ${w}: ${s}`)

  /** Oczyść tekst od AI: gracz widzi jednego Claude'a. */
  C.clean = (t) => {
    let s = String(t || '').replace(/[\u2600-\u27bf\u{1F300}-\u{1FAFF}]/gu, '').replace(/\s+/g, ' ').trim()
    // zdania o „mózgach”/przekazywaniu wypadają w całości (gracz widzi jednego Claude'a)
    const sent = s.split(/(?<=[.!?])\s+/)
    const keep = sent.filter(x => { META.lastIndex = 0; return !META.test(x) })
    s = keep.length ? keep.join(' ') : s.replace(META, '').replace(/\s{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').replace(/,+([.!?])/g, '$1').replace(/^[\s,.]+|[\s,]+$/g, '').trim()
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
  }

  /**
   * o.to: komu (szept, gdy włączony „szept”), o.public: zawsze na czat publiczny (np. ostrzeżenie przed creeperem),
   * o.raw: bez czyszczenia tekstu.
   */
  C.say = (text, o) => {
    if (closed) return
    o = o || {}
    let s = o.raw ? String(text || '').trim() : C.clean(text)
    if (!s) return
    const b = live().behavior || {}
    let to = null
    if (b.whisper && !(o.public && b.alertsPublic !== false)) {
      to = o.to || (C.replyTo && Date.now() - C.replyTo.t < 600000 ? C.replyTo.name : null) || opts.owner?.() || null
      if (to && !bot.players[to]) to = null // nie ma go na serwerze → publicznie
    }
    if (o.forceTo) to = bot.players[o.forceTo] ? o.forceTo : null // 3.5: szept do konkretnego gracza (powitanie bota)
    if (o.forcePublic) to = null
    const key = (to ? to + '>' : '') + s
    if (q.some(x => x.key === key) || (key === last.key && Date.now() - last.t < 15000)) return
    // długie: dziel po zdaniach na kawałki ≤ 240 znaków (szept ma krótszy limit przez „/msg nick ”)
    const max = to ? 220 - to.length : 240
    const parts = []
    while (s.length > max) { let cut = s.lastIndexOf('. ', max); if (cut < 80) cut = s.lastIndexOf(' ', max); if (cut < 80) cut = max; parts.push(s.slice(0, cut + 1).trim()); s = s.slice(cut + 1).trim() }
    if (s) parts.push(s)
    // Mineflayer interpretuje wiadomość zaczynającą się od „/” jako komendę serwera.
    if (!to) for (let i = 0; i < parts.length; i++) {
      if (parts[i].startsWith('/')) parts[i] = '„' + parts[i].slice(0, 238) + '”'
    }
    for (const p of parts) { if (q.length >= 6) q.shift(); q.push({ text: p, to, key: (to ? to + '>' : '') + p }) }
    C.remember(to ? 'Claude → ' + to : 'Claude', parts.join(' '))
    C.lastSayT = Date.now()
    if (o.from === 'sonnet') C.lastAiT = Date.now() // odpowiedź myślenia (model albo Claude z aplikacji)
    // 3.5: ostatnie pytanie bota – „tak/nie” gracza bez pytania zadania trafia do AI razem z tym pytaniem
    if (/\?\s*[\p{Extended_Pictographic}\uFE0F\s]*$/u.test(parts.join(' '))) C.lastQuestion = { text: parts.join(' '), t: Date.now(), to, from: o.from || 'bot' }
    U.emit('bot_say', { text: parts.join(' '), from: o.from || 'bot', to })
    pump()
  }
  function pump () {
    if (closed || busy || !q.length) return
    busy = true
    const m = q.shift()
    last = { key: m.key, t: Date.now() }
    try {
      if (m.to && C.tellCmd === 'tell') bot.whisper(m.to, m.text)
      else if (m.to && C.tellCmd) bot.chat(`/${C.tellCmd} ${m.to} ${m.text}`)
      else bot.chat(m.text)
    } catch (e) { U.log('say: ' + e.message) }
    setTimeout(() => { busy = false; pump() }, C.gap)
  }
  // kick za zbyt szybki czat: przez 2 min mówimy wolniej (dawniej szło to przez mod)
  C.onKick = (reason) => {
    if (String(reason).includes('chat_validation')) { C.gap = 3500; U.log('Wolniejszy czat na 2 min (kick za walidację czatu)'); setTimeout(() => { C.gap = 1800 }, 120000) }
  }
  /** Czy Sonnet słucha (cb.py wait dotyka pliku `listening` co 10 s)? */
  /** Komenda serwera (bez „/”). Zwraca obietnicę po wysłaniu. Kolejka osobna od rozmowy, szybka (OP nie ma limitu spamu). */
  const cq = []; let cbusy = false
  C.cmdGap = 120
  C.cmd = (command, beforeSend) => closed ? Promise.resolve(false) : new Promise((resolve) => { cq.push({ command: String(command).replace(/^\//, ''), resolve, beforeSend }); cpump() })
  function cpump () {
    if (closed || cbusy || !cq.length) return
    cbusy = true
    const m = cq.shift()
    let sent = false
    try {
      if (!m.beforeSend || m.beforeSend()) {
        bot.chat('/' + m.command)
        sent = true
        U.emit('bot_cmd', { command: m.command })
      }
    } catch (e) { U.log('komenda: ' + e.message) }
    setTimeout(() => { cbusy = false; m.resolve(sent && !closed); cpump() }, C.cmdGap)
  }
  C.activity = () => cbusy ? 'komenda serwera' : busy ? 'wiadomość' : null
  C.dispose = () => {
    closed = true
    if (bot._client && bot._client.removeListener) bot._client.removeListener('declare_commands', onCommands)
    q.length = 0
    for (const pending of cq.splice(0)) pending.resolve(false)
  }
  C.thinker = null // wbudowany „myśliciel” (Ollama/API) – ustawia aplikacja
  C.aiListening = () => { if (C.thinker && C.thinker.active()) return true; try { return Date.now() - fs.statSync(path.join(U.BRIDGE, 'listening')).mtimeMs < 180000 } catch (e) { return false } }
  return C
}

/**
 * KTO NAPISAŁ? Rozpoznanie po TYPIE wiadomości od serwera, nie po tekście.
 * Mineflayer zgaduje nadawcę wyrażeniem regularnym na każdym tekście, więc wynik komendy „[Piotrek: Set the time to 1000]”
 * albo „Gave 64 [Stone] to Craftmate” wyglądał jak wiadomość gracza. Tu przyjmujemy tylko prawdziwą rozmowę:
 * czat (chat.type.text, drużyna), szept do bota; wynik komend, /say, /me, śmierci, osiągnięcia itd. – pomijamy.
 * Zwraca { username, text, direct } albo null.
 */
const CHAT_KEYS = { 'chat.type.text': [0, 1], 'chat.type.team.text': [1, 2], 'commands.message.display.incoming': [0, 1, true] }
const PLAIN_CHAT = /^(?:\[[^\]]{1,24}\]\s?){0,2}<?([A-Za-z0-9_]{3,16})>?\s?(?:»|>|:|->\s?\w+\]?)\s(.+)$/
function parseChat (bot, msg, position, senderUuid) {
  if (!msg || position === 'game_info') return null
  const str = (x) => (x == null ? '' : typeof x === 'string' ? x : (x.toString ? x.toString() : String(x)))
  const byUuid = (uuid) => uuid && Object.values(bot.players || {}).find(p => p.uuid === uuid)
  if (msg.translate) {
    const k = CHAT_KEYS[msg.translate]
    if (!k || !Array.isArray(msg.with)) return null // wynik komendy, ogłoszenie, śmierć, osiągnięcie…
    const p = byUuid(senderUuid)
    const username = p ? p.username : str(msg.with[k[0]]).replace(/^.*\s/, '').trim()
    const text = str(msg.with[k[1]]).trim()
    return username && text ? { username, text, direct: !!k[2] } : null
  }
  // zwykły tekst (serwery z wtyczkami czatu wysyłają rozmowę jako tekst): ostrożnie, bez komunikatów w nawiasach
  const s = str(msg).trim()
  if (/^\[[^\]]*:\s.*\]$/.test(s)) return null // „[Gracz: wynik komendy]”
  const m = PLAIN_CHAT.exec(s)
  if (!m || !(bot.players || {})[m[1]]) return null
  return { username: m[1], text: m[2].trim(), direct: /->\s?\w+/.test(s) }
}

/**
 * 3.4.0 (#19): wynik komendy, /say, /me, śmierć, osiągnięcie… to nie wiadomość gracza.
 * Mineflayer rozpoznaje nadawcę wyrażeniem regularnym na tekście, więc „[Piotrek: Set the time to 1000]” wyglądało jak
 * wiadomość od Piotrka. Odrzucamy tylko to, co serwer sam opisał kluczem tłumaczenia komunikatu (lista czarna);
 * zwykła rozmowa i czat z wtyczek (tekst bez klucza) przechodzi dalej jak w 3.2.7 – to działa na serwerze Piotrka.
 */
const NOTE_KEYS = /^(commands\.(?!message\.display\.incoming)|chat\.type\.(admin|announcement|emote|advancement)|death\.|multiplayer\.|advancements?\.|sleep\.|gameMode\.|argument\.|permissions\.)/
function serverNote (translate, msg) {
  if (translate && NOTE_KEYS.test(String(translate))) return true
  const s = msg ? String(msg.toString ? msg.toString() : msg).trim() : ''
  return /^\[[^\]]{1,40}:\s.*\]$/.test(s) // „[Gracz: wynik komendy]” jako zwykły tekst
}

module.exports = { createChat, parseChat, serverNote }
