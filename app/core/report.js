// 3.5: „Zgłoś problem” – paczka do zgłoszenia: dziennik, zdarzenia, stan bota (z powodem ostatniego rozłączenia)
// i najnowsze zdjęcie z gry. Adres serwera i klucze są wycinane, żeby paczkę dało się wrzucić do publicznego zgłoszenia.
'use strict'
const fs = require('fs')
const path = require('path')

const tail = (file, lines) => {
  try {
    const st = fs.statSync(file); const max = 4e6
    const fd = fs.openSync(file, 'r'); const len = Math.min(st.size, max); const buf = Buffer.alloc(len)
    fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd)
    return buf.toString('utf8').split('\n').slice(-lines).join('\n')
  } catch (e) { return '' }
}

/** Wytnij z tekstu: adres serwera (host, IP, port), klucze i tokeny. */
function scrub (text, hosts) {
  let t = String(text)
  for (const h of hosts || []) if (h && h.length > 2) t = t.split(h).join('<serwer>')
  t = t.replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, (m) => /^127\.0\.0\.1/.test(m) ? m : '<ip>')
  t = t.replace(/\b[\w-]+\.(?:duckdns\.org|ddns\.net|ngrok\.io|aternos\.me|minehut\.gg)(?::\d+)?\b/gi, '<serwer>')
  t = t.replace(/\b(sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|xox[bp]-[A-Za-z0-9-]{8,})/g, '<klucz>')
  t = t.replace(/("?(?:apiKey|api_key|token|password|haslo|secret)"?\s*[:=]\s*)"[^"]*"/gi, '$1"<ukryte>"')
  return t
}

/**
 * dirs: { botDirs: [{ name, dir }], bridge, out }, status: obiekty stanu botów, hosts: adresy do wycięcia.
 * Zwraca { ok, path } – folder (i .zip obok, gdy się da).
 */
function pack ({ botDirs, bridge, out, status, hosts, version }) {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')
  const dir = path.join(out, 'zgloszenie-' + stamp)
  fs.mkdirSync(dir, { recursive: true })
  for (const b of botDirs) {
    const pre = botDirs.length > 1 ? b.name + '-' : ''
    fs.writeFileSync(path.join(dir, pre + 'bot-log.txt'), scrub(tail(path.join(b.dir, 'bot-log.txt'), 4000), hosts))
    // zdarzenia bez zdjęć w środku (duże) – same opisy
    const ev = tail(path.join(b.dir, 'events.jsonl'), 1500).split('\n').map(l => l.replace(/"photo":"[^"]{200,}"/g, '"photo":"…"')).join('\n')
    fs.writeFileSync(path.join(dir, pre + 'events.jsonl'), scrub(ev, hosts))
  }
  fs.writeFileSync(path.join(dir, 'stan.json'), scrub(JSON.stringify({ version, t: new Date().toISOString(), bots: status }, null, 1), hosts))
  // najnowsze zdjęcie z gry (widok/ albo zdjęcia/) – kontekst do błędu
  let best = null
  for (const sub of ['widok', 'zdjecia']) {
    const d = path.join(bridge, sub)
    try { for (const f of fs.readdirSync(d)) if (/\.(png|jpe?g)$/i.test(f)) { const p = path.join(d, f); const m = fs.statSync(p).mtimeMs; if (!best || m > best.m) best = { p, m } } } catch (e) {}
  }
  if (best) fs.copyFileSync(best.p, path.join(dir, 'zdjecie' + path.extname(best.p)))
  return { ok: true, path: dir }
}

/** Spakuj folder do .zip (macOS: ditto; gdzie indziej zostaje folder). */
function zip (dir) {
  return new Promise((resolve) => {
    if (process.platform !== 'darwin') return resolve(dir)
    require('child_process').execFile('/usr/bin/ditto', ['-c', '-k', '--keepParent', dir, dir + '.zip'], (err) => resolve(err ? dir : dir + '.zip'))
  })
}

module.exports = { pack, zip, scrub, tail }
