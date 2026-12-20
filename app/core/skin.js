// 3.6.7 SKIN AI: bot z kontem Microsoft może dostać skin robota Craftmate (assets/skin-ai.png, nasz własny)
// albo plik skina wgrany w ustawieniach. Skin zmienia się oficjalnym API Minecrafta (to samo, co strona minecraft.net),
// na koncie bota – nigdy na koncie gracza. Konto offline (LAN, serwery offline) nie ma skina do zmiany.
// Ustawienia: skin = { mode: 'ai' | 'plik' | 'brak', data: base64 PNG (dla 'plik'), variant: 'classic' | 'slim' }
'use strict'
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const API = 'https://api.minecraftservices.com/minecraft/profile/skins'
const AI_SKIN = path.join(__dirname, 'assets', 'skin-ai.png')

/** Czy to PNG skina Minecrafta: 64×64 albo stary 64×32. Zwraca powód, gdy nie. */
function checkPng (buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33) return 'to nie jest plik PNG'
  if (buf.readUInt32BE(0) !== 0x89504e47) return 'to nie jest plik PNG'
  const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20)
  if (w !== 64 || (h !== 64 && h !== 32)) return `skin musi mieć 64×64 (albo 64×32), a ma ${w}×${h}`
  if (buf.length > 24 * 1024) return 'plik skina jest za duży (najwyżej 24 KB)'
  return null
}

/** Jaki skin ma dostać bot według ustawień; null = nie zmieniamy. */
function wanted (cfg) {
  const s = cfg.skin || {}
  const mode = s.mode || 'ai'
  if (mode === 'brak') return null
  const variant = s.variant === 'slim' ? 'slim' : 'classic'
  if (mode === 'plik') {
    if (!s.data) return null
    const buf = Buffer.from(String(s.data), 'base64')
    return checkPng(buf) ? null : { buf, variant, name: 'twój plik' }
  }
  return { buf: fs.readFileSync(AI_SKIN), variant: 'classic', name: 'skin AI' }
}

/**
 * Po wejściu na serwer: jeśli bot gra na koncie Microsoft i ma mieć inny skin niż ostatnio ustawiony – wyślij go.
 * Inni gracze zobaczą nowy skin po następnym wejściu bota (tak działa Minecraft). Zwraca opis do dziennika albo null.
 */
async function apply ({ cfg, client, dataDir, fetchImpl = globalThis.fetch }) {
  if (cfg.bot.auth !== 'microsoft') return null
  const w = wanted(cfg); if (!w) return null
  const token = client && client.session && client.session.accessToken
  if (!token || !fetchImpl) return null
  const id = (client.session.selectedProfile && client.session.selectedProfile.id) || cfg.bot.username
  const hash = crypto.createHash('sha1').update(w.buf).update(w.variant).digest('hex')
  const memo = path.join(dataDir, 'skin-' + String(id).replace(/[^\w-]/g, '') + '.txt')
  try { if (fs.readFileSync(memo, 'utf8').trim() === hash) return null } catch (e) {}
  const form = new FormData()
  form.append('variant', w.variant)
  form.append('file', new Blob([w.buf], { type: 'image/png' }), 'skin.png')
  const r = await fetchImpl(API, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form })
  if (!r.ok) {
    if (r.status === 429) return 'Skin: Minecraft prosi o chwilę przerwy, spróbuję przy następnym wejściu'
    return `Skin: nie udało się ustawić (${r.status})`
  }
  try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(memo, hash) } catch (e) {}
  return `Ustawiłem ${w.name} na koncie bota – inni zobaczą go po następnym wejściu bota na serwer`
}

module.exports = { apply, wanted, checkPng, AI_SKIN }
