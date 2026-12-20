// 3.5 KUMPLE: boty z tej samej aplikacji (drużyna) i rozpoznane boty Craftmate innych graczy.
// Wspólne dla wszystkich botów w procesie (nie per bot) – tu boty z drużyny widzą się nawzajem.
//  • kumpli bot nigdy nie atakuje, ich wiadomości nie są dla niego poleceniami (bez pętli bot↔bot),
//    nie zgaduje z nich właściciela i nie rusza bloków, które postawili;
//  • zajęte miejsca (drzewo, ruda): dwa boty z drużyny nie biorą tego samego drzewa;
//  • powitanie: „[Craftmate 3.5.0] boty gracza jas985: Claude, Pomocnik – cześć!” – inny Craftmate je rozpoznaje.
'use strict'
const lc = (s) => String(s || '').toLowerCase()

const K = { local: new Map(), friends: new Map(), claims: new Map(), version: '' }

/** list: [{ nick, mode: 'razem'|'osobno', leader }] – boty tej aplikacji (także główny). */
K.setLocal = (list) => { K.local = new Map((list || []).filter(b => b && b.nick).map(b => [lc(b.nick), { nick: b.nick, mode: b.mode || 'razem', leader: !!b.leader }])) }
K.me = (nick) => K.local.get(lc(nick)) || null
K.team = () => K.local.size > 1
K.isLocal = (n) => K.local.has(lc(n))
K.isFriend = (n) => !!n && (K.local.has(lc(n)) || K.friends.has(lc(n)))
K.addFriend = (n, info) => { if (n && !K.local.has(lc(n))) { const f = Object.assign({ nick: n, t: Date.now() }, info || {}); K.friends.set(lc(n), f); share({ op: 'friend', nick: n, info: f }) } }
K.friendList = () => [...K.friends.values()]
K.others = (me) => [...K.local.values()].filter(b => lc(b.nick) !== lc(me)).map(b => b.nick)

/** Zajmij miejsce (klucz „x,y,z”) na ms; czy zajął je ktoś inny z drużyny? */
K.claim = (key, by, ms = 120000) => { const c = { by: lc(by), until: Date.now() + ms }; K.claims.set(key, c); share({ op: 'claim', key, c }) }
K.release = (key, by) => { const c = K.claims.get(key); if (c && c.by === lc(by)) { K.claims.delete(key); share({ op: 'release', key, by: lc(by) }) } }
K.claimedByOther = (key, me) => { const c = K.claims.get(key); if (!c) return false; if (c.until < Date.now()) { K.claims.delete(key); return false } return c.by !== lc(me) }

const HELLO_RE = /^\[Craftmate (\d+(?:\.\d+){1,2})\] boty? gracza (\S+): ([^–]+?) – cześć!$/
K.hello = (owner, bots) => `[Craftmate ${K.version || '3.5'}] ${bots.length > 1 ? 'boty' : 'bot'} gracza ${owner}: ${bots.join(', ')} – cześć!`
K.parseHello = (text) => {
  const m = HELLO_RE.exec(String(text || '').trim()); if (!m) return null
  return { version: m[1], owner: m[2], bots: m[3].split(',').map(s => s.trim()).filter(Boolean) }
}
// 3.6.3 RÓJ: boty w osobnych wątkach mają własną kopię K. Zmiany (zajęcia, lista botów, kumple) płyną wiadomościami:
// K.link(wyślij) – dokąd wysyłać własne zmiany; K.apply(m) – przyjmij zmianę z innego wątku (bez odsyłania dalej).
let sink = null
const share = (m) => { if (sink) try { sink(m) } catch (e) {} }
K.link = (fn) => { sink = fn }
K.apply = (m) => {
  if (!m) return
  if (m.op === 'claim') K.claims.set(m.key, m.c)
  else if (m.op === 'release') { const c = K.claims.get(m.key); if (c && c.by === m.by) K.claims.delete(m.key) }
  else if (m.op === 'local') K.local = new Map(m.list.map(b => [lc(b.nick), b]))
  else if (m.op === 'friend') { if (!K.local.has(lc(m.nick))) K.friends.set(lc(m.nick), m.info) }
}
K.snapshot = () => ({ op: 'local', list: [...K.local.values()] })
K.reset = () => { K.local.clear(); K.friends.clear(); K.claims.clear() }

module.exports = K
