'use strict'
// ŚWIATY LAN: gra z „Otwórz w sieci LAN” rozgłasza co ~1,5 s na 224.0.2.60:4445 wiadomość
// „[MOTD]Gracz - Świat[/MOTD][AD]port[/AD]”. Port jest losowy przy każdym otwarciu, więc szukamy go na bieżąco.
// 3.3.3: macOS potrafi po cichu blokować odbiór tych ogłoszeń (Prywatność → Sieć lokalna) – wtedy bot „nie widział”
// świata otwartego na tym samym Macu. Dlatego równolegle pytamy wprost porty, na których słucha Java na tym komputerze
// (jak lista serwerów w grze) – do tego nie trzeba zgody na sieć lokalną.
const dgram = require('dgram')
const { execFile } = require('child_process')

const GROUP = '224.0.2.60'
const PORT = 4445

/** Ogłoszenia z sieci (multicast). */
function listen (ms) {
  return new Promise((resolve) => {
    const found = new Map()
    let sock
    const done = () => { try { sock.close() } catch (e) {} resolve([...found.values()]) }
    try {
      sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
      sock.on('error', () => done())
      sock.on('message', (msg, rinfo) => {
        const s = msg.toString('utf8')
        const motd = (s.match(/\[MOTD\](.*?)\[\/MOTD\]/) || [])[1]
        const port = Number((s.match(/\[AD\](\d+)\[\/AD\]/) || [])[1])
        if (!port) return
        const host = rinfo.address
        found.set(host + ':' + port, { motd: motd || 'Świat LAN', host, port, seen: Date.now() })
      })
      sock.bind(PORT, () => {
        try { sock.addMembership(GROUP) } catch (e) {}
        setTimeout(done, ms)
      })
    } catch (e) { resolve([]) }
  })
}

/** Porty TCP z wyjścia `lsof -F n` („n*:53809”, „n127.0.0.1:25565”). */
const parsePorts = (out) => [...new Set(String(out || '').split('\n').filter(l => l.startsWith('n')).map(l => Number(l.split(':').pop())).filter(p => p > 0 && p < 65536))]

/** Tekst opisu z odpowiedzi serwera (napis albo komponent czatu z „extra”). */
function motdText (d) {
  if (typeof d === 'string') return d
  if (!d || typeof d !== 'object') return ''
  return (d.text || '') + (Array.isArray(d.extra) ? d.extra.map(motdText).join('') : '')
}

/** Porty, na których słuchają procesy Javy na tym komputerze (Minecraft). Bez lsof (Windows) – pusto. */
function javaPorts (ms) {
  return new Promise((resolve) => {
    if (process.platform === 'win32') return resolve([])
    const lsof = process.platform === 'darwin' ? '/usr/sbin/lsof' : 'lsof'
    try { execFile(lsof, ['-nP', '-iTCP', '-sTCP:LISTEN', '-a', '-c', 'java', '-Fn'], { timeout: ms }, (err, out) => resolve(err && !out ? [] : parsePorts(out))) } catch (e) { resolve([]) }
  })
}

/** Świat LAN na tym komputerze: zapytanie o status na każdym porcie Javy. Świat LAN ma opis „Gracz - Świat”. */
async function local (ms, ports) {
  const list = ports || await javaPorts(ms)
  const ping = require('minecraft-protocol').ping
  const res = await Promise.all(list.slice(0, 8).map(port => ping({ host: '127.0.0.1', port, closeTimeout: ms })
    .then(r => { const motd = motdText(r.description).trim(); return / - /.test(motd) ? { motd, host: '127.0.0.1', port, seen: Date.now(), local: true } : null })
    .catch(() => null)))
  return res.filter(Boolean)
}

/** Szukaj przez ms milisekund; zwraca listę światów [{motd, host, port, seen}] – z ogłoszeń i z tego komputera. */
async function scan (ms = 3500) {
  const [heard, mine] = await Promise.all([listen(ms), local(Math.min(ms, 3000)).catch(() => [])])
  const ports = new Set(heard.map(w => w.port))
  return heard.concat(mine.filter(w => !ports.has(w.port)))
}

/** Wybierz świat: najpierw ten, którego opis zawiera nick właściciela („Piotrek - Nowy świat”), potem pierwszy. */
function pick (worlds, owner) {
  if (!worlds.length) return null
  const o = String(owner || '').toLowerCase()
  return (o && worlds.find(w => w.motd.toLowerCase().includes(o))) || worlds[0]
}

module.exports = { scan, pick, local, parsePorts, motdText }
