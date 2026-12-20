// KTO MÓWI DO BOTA? Na serwerze z wieloma graczami bot reaguje tylko na wiadomości do siebie:
//  • imię albo przezwisko w dowolnym miejscu („Claude, chodź”, „chodź za mną Claude”, „@Claude co masz”),
//  • prefiks znakowy na początku („!co masz”),
//  • szept /msg do bota,
//  • właściciel bez imienia, gdy włączona „rozmowa tak o” (domyślnie tak, jak w LAN-ie z jednym graczem).
'use strict'
const U = require('./util')

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const GREETING = /^(hej|hey|ej|siema|elo|yo|czesc|halo|sluchaj|prosze)\b[\s,!.:-]*/i
const plLow = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l')

/** Zwraca tekst bez imienia albo null, gdy wiadomość nie jest do bota. */
function stripName (text, names) {
  const t = String(text).trim()
  const low = plLow(t) // ta sama długość co t (polskie litery 1:1)
  const sorted = [...new Set(names.map(n => plLow(String(n).trim())).filter(Boolean))].sort((a, b) => b.length - a.length)
  for (const p of sorted) {
    if (!/[a-z0-9]/.test(p)) { // „!”, „#” itp. – tylko na początku
      if (low.startsWith(p)) return t.slice(p.length).replace(/^[\s,:!.-]+/, '').trim()
      continue
    }
    const m = low.match(new RegExp(`(^|[^a-z0-9_])@?${esc(p)}(?![a-z0-9_])`))
    if (!m) continue
    const a = m.index + m[1].length
    const b = m.index + m[0].length
    let rest = (t.slice(0, a) + ' ' + t.slice(b)).replace(/\s+/g, ' ').trim()
    rest = rest.replace(/^[\s,:!.-]+/, '').replace(GREETING, '').replace(/[\s,:-]+$/, '').replace(/\s+([,.!?])/g, '$1').trim()
    return rest
  }
  return null
}

/**
 * Rozstrzyga wiadomość: { forMe, text, why } albo { forMe:false, why }.
 * s: { botName, aliases[], prefixes[], owner, obeyOthers, ignore[], noPrefixOwner, direct }
 */
function address (username, message, s) {
  const lower = (x) => String(x || '').toLowerCase()
  if ((s.ignore || []).map(lower).includes(lower(username))) return { forMe: false, why: 'ignorowany' }
  const isOwner = !!s.owner && lower(username) === lower(s.owner)
  if (!isOwner && s.obeyOthers === false) return { forMe: false, why: 'tylko właściciel' }
  if (s.direct) return { forMe: true, text: String(message).trim(), isOwner, how: 'szept' }
  // 3.5 kilka botów: team = { others: [nicki innych botów z drużyny], leader, asking }
  const team = s.team && (s.team.others || []).length ? s.team : null
  if (team) {
    const all = /^(wszyscy|boty|wszystkie boty|all|everyone|bots)\b[\s,:!.-]*/i.exec(String(message).trim())
    if (all) return { forMe: true, text: String(message).trim().slice(all[0].length).trim(), isOwner, how: 'wszyscy' }
  }
  const rest = stripName(message, [s.botName, ...(s.aliases || []), ...(s.prefixes || ['!'])])
  if (rest !== null) return { forMe: true, text: rest, isOwner, how: 'imię' }
  // do innego bota z drużyny (po imieniu) – nie do mnie
  if (team && stripName(message, team.others) !== null) return { forMe: false, why: 'do innego bota' }
  // bez imienia: w drużynie tylko główny bot (pomocnicy czekają na swoje imię albo „wszyscy”)
  if (isOwner && s.noPrefixOwner !== false && (!team || team.leader)) return { forMe: true, text: String(message).trim(), isOwner, how: 'właściciel' }
  // „tak/nie” na pytanie bota – każdy, kto może wydawać polecenia (w drużynie: główny albo ten, kto właśnie pyta)
  if (U.yesNo(message) && (!team || team.leader || team.asking)) return { forMe: true, text: String(message).trim(), isOwner, how: 'odpowiedź' }
  return { forMe: false, why: 'nie do mnie' }
}

module.exports = { address, stripName }
