// UCZENIE przez czat (zapis na stałe w pamiec/wiedza.json + wzory w pamiec/wzory/):
//  • „zapamiętaj, że <fakt>” / „pamiętaj: <fakt>” → fakt (Sonnet dostaje je w zapytaniu knowledge)
//  • „naucz się <nazwa>: krok1; krok2” albo „jak powiem <x>, to a, potem b” → własna komenda (kroki po kolei)
//  • „róg 1”, „róg 2”, „zapisz wzór <nazwa> [wysokość N]” → wzór budowli; „zbuduj <nazwa>” → stawia go obok Ciebie
//  • „co umiesz / co wiesz”, „zapomnij <nazwa>”
'use strict'
const fs = require('fs')
const path = require('path')
const U = require('./util')
const { Vec3 } = U

const norm = (s) => String(s || '').trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ')
const slug = (s) => norm(s).replace(/[^a-z0-9ąćęłńóśźż_-]+/g, '_').slice(0, 40)
const ITEM_OF = { wall_torch: 'torch', soul_wall_torch: 'soul_torch', redstone_wall_torch: 'redstone_torch', redstone_wire: 'redstone', tripwire: 'string' }
// FORMAT SCHEMATU (2.8): { format: 'claude-schem', v: 2, name, size: [x,y,z], palette: ['oak_stairs[facing=north,half=bottom]', …],
// blocks: [[x, y, z, indeksPalety], …] } – stan bloku jak w komendzie /setblock. Czyta też stare wzory (v1: [x,y,z,blok,przedmiot])
// i pliki dopisane ręcznie (np. przez Claude'a) w ~/CraftmateBridge/schematy – te są wspólne dla wszystkich światów.
// zapisywane właściwości: tylko te, które wybiera budujący (kierunek, połówka, oś, zawiasy); połączenia gra liczy sama
const KEEP = ['facing', 'half', 'type', 'axis', 'hinge', 'rotation', 'face']
const { parseBlock, withState } = U
const SKIP = /^(air|cave_air|void_air|water|lava|fire|soul_fire|light|moving_piston|piston_head|nether_portal|end_portal|bubble_column|short_grass|tall_grass|fern|large_fern)$/

function createTeach (ctx) {
  const { store, world, chat, brain, bot } = ctx
  const K = store.get('wiedza', () => ({ facts: [], macros: {}, schem: {} }))
  K.facts = K.facts || []; K.macros = K.macros || {}; K.schem = K.schem || {}
  const WZ = path.join(store.dir, 'wzory'); fs.mkdirSync(WZ, { recursive: true })
  const marks = {}
  const save = () => store.mark('wiedza')
  // 3.4.1 (#42): uczyć i zapominać może tylko właściciel; nazwa nie może zasłonić wbudowanego polecenia
  const notOwner = () => ctx._asker && !U.isOwner(ctx._asker)
  const learn = (name, text, say) => {
    if (notOwner()) return 'Nowych komend uczy mnie tylko właściciel.'
    const k = norm(name)
    if (ctx.commands && ctx.commands.isCommand && ctx.commands.isCommand(k)) return `„${k}” to już moje polecenie – wybierz inną nazwę.`
    K.macros[k] = text.split(/;|,? potem |,? następnie /i).map(s => s.trim()).filter(Boolean); save()
    return say(k, K.macros[k])
  }
  const ownerSpot = () => { const o = ctx.ownerPos(); return (o ? o.pos : bot.entity.position).floored() }

  function scan (name, a, b) {
    const min = new Vec3(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z))
    const max = new Vec3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z))
    const size = max.minus(min).offset(1, 1, 1)
    if (size.x * size.y * size.z > 48 * 48 * 48) return 'Za duże (max ok. 48x48x48).'
    const blocks = []; let old = 0, unknown = 0
    for (let y = min.y; y <= max.y; y++) for (let x = min.x; x <= max.x; x++) for (let z = min.z; z <= max.z; z++) {
      const bl = world.blockAt([x, y, z]); if (!bl) { unknown++; continue }
      if (!bl.live) old++
      if (SKIP.test(bl.name)) continue
      let st = null
      if (bl.block) { const pr = bl.block.getProperties(); if (pr.half === 'upper' || pr.part === 'head') continue; for (const k of KEEP) if (pr[k] != null) (st = st || {})[k] = String(pr[k]) }
      let item = ITEM_OF[bl.name] || bl.name
      if (/_wall_(sign|hanging_sign|banner|head|skull)$/.test(item)) item = item.replace('_wall_', '_')
      if (!bot.registry.itemsByName[item]) continue
      blocks.push([x - min.x, y - min.y, z - min.z, withState(bl.name, st)])
    }
    if (!blocks.length) return 'Nic tam nie widzę do zapisania.'
    const file = path.join(WZ, slug(name) + '.json')
    const palette = [...new Set(blocks.map(b => b[3]))]
    U.writeJson(file, { format: 'claude-schem', v: 2, name, size: [size.x, size.y, size.z], palette, blocks: blocks.map(b => [b[0], b[1], b[2], palette.indexOf(b[3])]) })
    register(norm(name), file)
    return `Zapisałem wzór „${name}” (${size.x}x${size.y}x${size.z}, ${blocks.length} bloków).` + (unknown ? ` ${unknown} bloków nie znałem.` : '') + (old ? ` ${old} z pamięci (stare).` : '')
  }

  /** Wzór z pliku (v1, v2 albo ręcznie napisany) → lista { p, name, item, state } + rozmiar; zły plik → null. */
  function loadSchem (file) {
    const s = U.readJson(file); if (!s || !Array.isArray(s.blocks)) return null
    const list = []
    for (const b of s.blocks) {
      if (!Array.isArray(b) || b.length < 4) continue
      const raw = typeof b[3] === 'number' ? (s.palette || [])[b[3]] : b[3]
      const pb = parseBlock(raw); if (!pb || SKIP.test(pb.name) || !bot.registry.blocksByName[pb.name]) continue
      let item = typeof b[4] === 'string' ? b[4] : (ITEM_OF[pb.name] || pb.name)
      if (/_wall_(sign|hanging_sign|banner|head|skull)$/.test(item)) item = item.replace('_wall_', '_')
      if (!bot.registry.itemsByName[item]) continue
      list.push({ p: [b[0] | 0, b[1] | 0, b[2] | 0], name: pb.name, item, state: pb.state })
    }
    const size = Array.isArray(s.size) ? s.size : [0, 1, 2].map(i => 1 + Math.max(0, ...list.map(q => q.p[i])))
    return { name: s.name, size, list }
  }
  function register (key, file) {
    const sc = loadSchem(file); if (!sc || !sc.list.length) return null
    const need = {}; for (const q of sc.list) need[q.item] = (need[q.item] || 0) + 1
    K.schem[key] = { file, size: sc.size, count: sc.list.length, need }; save()
    return K.schem[key]
  }
  // wspólny folder schematów: każdy nowy plik .json staje się wzorem (nazwa = nazwa pliku); sprawdzane przy „zbuduj …”
  const SHARED = path.join(U.BRIDGE || store.dir, 'schematy'); try { fs.mkdirSync(SHARED, { recursive: true }) } catch (e) {}
  const refresh = () => {
    for (const dir of [SHARED, WZ]) {
      let files = []; try { files = fs.readdirSync(dir).filter(f => f.endsWith('.json')) } catch (e) {}
      for (const f of files) { const key = norm(f.replace(/\.json$/, '').replace(/_/g, ' ')); const full = path.join(dir, f); if (!K.schem[key] || (K.schem[key].file !== full && K.schem[key].file !== f)) { if (!Object.values(K.schem).some(m => m.file === full || m.file === f)) register(key, full) } }
    }
  }
  const fileOf = (meta) => path.isAbsolute(meta.file) ? meta.file : path.join(WZ, meta.file)
  try { refresh() } catch (e) {}

  const RULES = [
    [/^(zapami[ęe]taj|pami[ęe]taj),? ?(,|:)? ?(że|ze)? (.+)$/iu, (m) => { if (/^miejsce /i.test(m[4])) return false; if (notOwner()) return 'Zapamiętuję tylko to, co mówi właściciel.'; K.facts.push({ text: m[4].trim(), t: Date.now() }); if (K.facts.length > 200) K.facts.shift(); save(); return 'Zapamiętane.' }],
    [/^naucz si[ęe] (.+?): (.+)$/iu, (m) => learn(m[1], m[2], (k, st) => `Nauczyłem się „${k}” (${st.length} kroków).`)],
    [/^jak powiem (.+?),? to (.+)$/iu, (m) => learn(m[1], m[2], (k, st) => `OK — na „${k}” zrobię: ${st.join(' → ')}.`)],
    [/^r[óo]g ([12])$/iu, (m) => { marks[m[1]] = ownerSpot(); return `Róg ${m[1]}: ${U.fmt(marks[m[1]])}.` }],
    [/^zapisz wz[óo]r (.+?)( wysoko[śs][ćc] (\d+))?$/iu, (m) => {
      if (!marks[1] || !marks[2]) return 'Najpierw zaznacz rogi: stań w jednym i napisz „róg 1”, potem w drugim „róg 2”.'
      const b = marks[2].clone(); if (m[3]) b.y = marks[1].y + parseInt(m[3], 10) - 1
      return scan(m[1], marks[1], b)
    }],
    [/^(co umiesz|co wiesz|czego si[ęe] nauczy[łl]e[śs])\??$/iu, () => {
      const p = []
      if (Object.keys(K.macros).length) p.push('komendy: ' + Object.keys(K.macros).join(', '))
      if (Object.keys(world.places().named).length) p.push('miejsca: ' + Object.keys(world.places().named).join(', '))
      if (Object.keys(K.schem).length) p.push('wzory: ' + Object.keys(K.schem).join(', '))
      if (K.facts.length) p.push('fakty: ' + K.facts.length + ' (ostatni: ' + K.facts[K.facts.length - 1].text + ')')
      return p.length ? p.join(' | ') : false
    }],
    [/^zapomnij (o )?(.+)$/iu, (m) => {
      if (notOwner()) return 'Zapominam tylko na prośbę właściciela.'
      const k = norm(m[2]); const out = []
      if (K.macros[k]) { delete K.macros[k]; out.push('komendę') }
      if (K.schem[k]) { delete K.schem[k]; out.push('wzór') }
      if (world.forgetPlace(k)) out.push('miejsce')
      const n = K.facts.length; K.facts = K.facts.filter(f => !norm(f.text).includes(k)); if (K.facts.length < n) out.push('fakty: ' + (n - K.facts.length))
      if (!out.length) return `Nie znam niczego o nazwie „${k}”.`
      save(); return `Zapomniałem: ${out.join(', ')}.`
    }],
    [/^(zbuduj|postaw) (wz[óo]r )?(.+)$/iu, (m) => {
      const k = norm(m[3]); if (!K.schem[k]) { try { refresh() } catch (e) {} } if (!K.schem[k]) return false
      const o = ownerSpot().offset(2, 0, 2)
      brain.add('schem', { name: k, origin: U.arr(o) }, { by: 'bot-local', why: 'kazałeś', grants: { build: true } })
      return `Stawiam wzór „${k}” obok ciebie.`
    }]
  ]

  return {
    handle (text) {
      const t = norm(text)
      // kroki makra wykonują się z uprawnieniami tego, kto je wywołał (nie zawsze właściciela)
      if (K.macros[t]) { brain.add('macro', { name: t, steps: K.macros[t], asker: ctx._asker || null }, { by: 'bot-local', for: ctx._asker || undefined }); return { handled: true, reply: null } }
      for (const [re, fn] of RULES) { const m = re.exec(String(text).trim()); if (!m) continue; const r = fn(m); if (r === false) continue; if (r) chat.say(r); return { handled: true, reply: r } }
      return { handled: false }
    },
    data: () => K,
    loadSchem,
    parseBlock,
    jobs: {
      macro: {
        label: (a) => 'robię „' + a.name + '”',
        run: async (c, job, sig) => {
          const steps = job.args.steps; let i = job.cp.i || 0
          // poczekaj, aż zadania dodane przez krok się skończą
          const waitFor = async (ids) => { const t0 = Date.now(); while (ids.some(id => !c.brain.history(80).find(h => h.id === id)) && Date.now() - t0 < 20 * 60000) await U.wait(sig, 1000) }
          // 3.4.1 (#47): dodane zadanie wyprzedza makro – po wznowieniu czekamy na nie, zamiast wykonywać ten sam krok jeszcze raz
          if (job.cp.wait && job.cp.wait.length) { await waitFor(job.cp.wait); job.cp.wait = [] }
          for (; i < steps.length; i++) {
            U.check(sig); job.progress = `${i + 1}/${steps.length}`
            const before = new Set(c.brain.jobs().map(j => j.id))
            const prev = c._asker; c._asker = job.args.asker || null
            let r
            try { r = c.commands.handle(steps[i]) } finally { c._asker = prev }
            const added = c.brain.jobs().filter(j => !before.has(j.id)).map(j => j.id)
            job.cp.i = i + 1; job.cp.wait = added
            if (!r.handled) { U.emit('chat', { player: c.ownerName(), text: steps[i], from_macro: job.args.name, handled: false, state: c.brain.brief() }); continue }
            await waitFor(added); job.cp.wait = []
          }
          return { ok: true }
        }
      },
      schem: {
        label: (a) => 'stawiam wzór „' + a.name + '”',
        run: async (c, job, sig) => {
          const meta = K.schem[job.args.name]; if (!meta) return { ok: false, why: 'nie znam wzoru' }
          const s = loadSchem(fileOf(meta)); if (!s) return { ok: false, why: 'plik wzoru zniknął albo jest zły' }
          const O = U.v(job.args.origin)
          job.grants = Object.assign({}, job.grants, { build: true, area: [U.arr(O), [O.x + s.size[0], O.y + s.size[1], O.z + s.size[2]]] })
          const miss = Object.entries(meta.need).filter(([it, n]) => c.act.count(it) < n).map(([it, n]) => `${n - c.act.count(it)}× ${it}`)
          const freeMats = (c.act.creative && c.act.creative()) || (c.act.useCmds && c.act.useCmds(job))
          if (miss.length && !freeMats && !job.confirmed && miss.length > Object.keys(meta.need).length / 2) return { ok: false, why: 'brakuje materiałów: ' + miss.slice(0, 6).join(', ') }
          if (c.act.creative && c.act.creative()) for (const it of Object.keys(meta.need)) if (c.act.count(it) < meta.need[it]) await c.act.creativeGive(it, 64)
          const bl = s.list.slice().sort((a, b) => a.p[1] - b.p[1])
          let done = 0; const bad = {}
          for (const b of bl) {
            U.check(sig)
            const p = O.offset(b.p[0], b.p[1], b.p[2])
            const cur = c.bot.blockAt(p); if (cur && cur.name === b.name && c.act.stateOk(cur, b.state)) { done++; continue }
            if (!c.act.count(b.item) && !(c.act.useCmds && c.act.useCmds(job))) { bad['brak ' + b.item] = (bad['brak ' + b.item] || 0) + 1; continue }
            const r = await c.act.place(sig, { pos: U.arr(p), item: b.item, state: b.state, tag: 'wzór' }, job)
            if (r.ok) done++; else bad[r.why.split(' (')[0]] = (bad[r.why.split(' (')[0]] || 0) + 1
            job.progress = `${done}/${bl.length}`
          }
          return Object.keys(bad).length ? { ok: false, why: `postawiłem ${done}/${bl.length}; ` + Object.entries(bad).map(([k, v]) => k + ' ' + v).join(', ') } : { ok: true, say: `Wzór „${job.args.name}” postawiony.` }
        }
      }
    }
  }
}

module.exports = { createTeach }
