// ZADANIA — co bot umie robić jako całość. Każde: { label(args), open?, run(ctx, job, sig) -> {ok, why?, say?} }.
// Zadania są wznawialne: postęp trzymają w job.cp (zapisywany), więc po przerwaniu/restarcie zaczynają od miejsca,
// w którym skończyły. open = tryb bez końca (chodź, czekaj) — kończy go dopiero inne polecenie.
'use strict'
const U = require('./util')
const KU = require('./kumple')
const { Vec3 } = U
const { goals } = require('mineflayer-pathfinder')

const LOG_RE = /^(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|pale_oak)_log$|^(crimson|warped)_stem$/
const PL_WOOD = { oak: 'dębu', spruce: 'świerku', birch: 'brzozy', jungle: 'dżungli', acacia: 'akacji', dark_oak: 'ciemnego dębu', mangrove: 'namorzynu', cherry: 'wiśni', pale_oak: 'bladego dębu', crimson: 'szkarłatu', warped: 'spaczonego' }

const J = {}

// ---------- tryby ----------
J.follow = {
  open: true,
  label: (a) => 'idę za ' + (a.player || U.owner()),
  run: async (ctx, job, sig) => {
    const { bot, move } = ctx
    while (true) {
      U.check(sig)
      const e = ctx.ownerEntity()
      if (e) { ctx.brain.step('idę za tobą'); await move.follow(sig, e, job.args.dist || 3) } else {
        const o = ctx.ownerPos()
        if (o) { ctx.brain.step('nie widzę cię — idę na twoje kordy'); await move.goto(sig, o.pos, 4) } else await U.wait(sig, 1000)
      }
      await U.wait(sig, 300)
    }
  }
}
J.wait = {
  open: true,
  label: () => 'czekam tutaj',
  run: async (ctx, job, sig) => {
    const { bot } = ctx
    if (!job.cp.pos) { job.cp.pos = U.arr(bot.entity.position) }
    while (true) {
      U.check(sig)
      const p = U.v(job.cp.pos)
      if (bot.entity.position.distanceTo(p) > 3) await ctx.move.goto(sig, p, 1) // np. po walce wraca na swoje miejsce
      const o = ctx.ownerEntity(); if (o && o.position.distanceTo(bot.entity.position) < 20) bot.lookAt(o.position.offset(0, 1.6, 0)).catch(() => {})
      await U.wait(sig, 1000)
    }
  }
}

// ---------- chodzenie ----------
J.goto = {
  label: (a) => 'idę ' + (a.name ? 'do: ' + a.name : a.pos ? 'na ' + U.fmt(U.v(a.pos)) : 'nie wiem dokąd'),
  run: async (ctx, job, sig) => {
    // 3.4.1 (#67): AI podaje samą nazwę miejsca ({name: 'baza'}) – szukamy jej w pamięci, zamiast iść do „null”
    let pos = job.args.pos
    if (!pos && job.args.name) {
      const n = String(job.args.name).toLowerCase().trim()
      const b = /^(baz[aęy]|dom|home|base)$/.test(n) ? ctx.world.base() : null
      const p = b ? { pos: U.arr(b) } : ctx.world.place(n)
      if (p && p.ask) return { ok: false, why: p.ask }
      if (!p || !p.pos) return { ok: false, why: 'nie znam miejsca: ' + job.args.name }
      pos = p.pos
    }
    if (!pos) return { ok: false, why: 'nie wiem, dokąd iść (brak pozycji)' }
    const r = await ctx.act.goto(sig, { pos, range: job.args.range }, job)
    return r.ok ? { ok: true, say: job.args.quiet ? null : 'Jestem' + (job.args.name ? ' przy: ' + job.args.name : '') + '.' } : r
  }
}
J.come = {
  label: () => 'idę do ciebie',
  run: async (ctx, job, sig) => {
    const o = ctx.ownerPos(); if (!o) return { ok: false, why: 'nie wiem, gdzie jesteś' }
    const r = await ctx.act.goto(sig, { pos: U.arr(o.pos), range: 2 }, job)
    return r.ok ? { ok: true, say: 'Jestem.' } : r
  }
}
// 3.5 drużyna: pomocnik oddaje właścicielowi to, co zebrał (podchodzi i wyrzuca mu pod nogi)
J.deliver = {
  label: (a) => 'przynoszę ci ' + (a.what || 'rzeczy'),
  run: async (ctx, job, sig) => {
    // 3.5: podchodzi do gracza (tam, gdzie jest teraz) na 1–2 bloki – z dalszej odległości rzut nie doleci
    const near = () => { const e = ctx.ownerEntity(); return e && e.position.distanceTo(ctx.bot.entity.position) <= 2.6 }
    for (let i = 0; i < 3 && !near(); i++) {
      const o = ctx.ownerPos(); if (!o) return { ok: false, why: 'nie wiem, gdzie jesteś' }
      const r = await ctx.act.goto(sig, { pos: U.arr(o.pos), range: 1 }, job); if (!r.ok && i === 2) return r
    }
    if (!ctx.ownerEntity()) return { ok: false, why: 'nie widzę cię – nie mam komu oddać' }
    const d = await ctx.act.drop(sig, { item: job.args.item, count: job.args.count, toOwner: true })
    if (!d.ok) return d
    const what = job.args.what || 'rzeczy'
    // 3.5: „masz” dopiero, gdy gracz to podniósł (rzucone da się podnieść po ~2 s); inaczej mówi prawdę, gdzie leży
    const ids = d.ids || []; const t0 = Date.now()
    while (ids.some(id => ctx.bot.entities[id]) && Date.now() - t0 < 5000) { U.check(sig); await U.sleep(250) }
    const left = ids.filter(id => ctx.bot.entities[id]).length
    return { ok: true, say: !left ? `Masz ${d.dropped} – ${what}.` : `Położyłem przy tobie ${what} (${d.dropped}) – podejdź i podnieś.` }
  }
}
J.escapeUp = {
  label: () => 'wykopuję się na powierzchnię',
  run: (ctx, job, sig) => ctx.act.escapeUp(sig)
}


// ---------- jedzenie, sen ----------
J.eat = {
  label: () => 'jem',
  run: async (ctx, job, sig) => {
    const bot = () => ctx.bot
    let r = await ctx.act.eat(sig, { urgent: job.args.urgent })
    if (!r.ok && /nie mam nic do jedzenia/.test(r.why) && U.flag('food')) { // problem: brak jedzenia → rozwiązanie: zdobądź
      const g = await getFood(ctx, job, sig)
      if (!g.ok) return { ok: false, why: 'nie mam jedzenia i nie dałem rady zdobyć: ' + g.why }
      r = await ctx.act.eat(sig, { urgent: job.args.urgent })
    }
    // 3.3 (nadzór): bot z 1 HP i głodem 15 mówił „najedzony”, a życie odnawia się dopiero od głodu 18 → przy braku życia jedz do 20
    const want = bot().health < 20 ? 20 : 15
    for (let n = 0; r.ok && n < 6 && bot().food < want; n++) { const more = await ctx.act.eat(sig, { urgent: job.args.urgent, noChest: true }); if (!more.ok) break }
    if (!r.ok) return r
    const st = `głód ${bot().food}/20, życie ${Math.round(bot().health)}/20`
    if (r.already) return { ok: true, say: job.by === 'bot-local' ? `Jestem najedzony (${st}).` : null, result: { food: bot().food, hp: Math.round(bot().health) } }
    return { ok: true, say: job.by === 'bot-local' ? 'Zjadłem ' + (r.ate || '') + ' (' + st + ').' : null, result: { food: bot().food, hp: Math.round(bot().health) } }
  }
}
// ZDOBYWANIE JEDZENIA – po kolei od najprostszego: bloki z jedzeniem (krzaki jagód, świecące jagody, snopki siana, arbuzy,
// dojrzałe uprawy z ponownym zasianiem) → chleb z pszenicy → zwierzęta (nie z zagród, zawsze zostawia parę) → pieczenie → pole.
// 3.4.5 (#80, #81): blok jest zawsze łatwiejszy niż zwierzę (stoi w miejscu, nie ucieka, nie trzeba piec) – bloki szuka
// dalej (do 64, potem do 128 bloków) niż zwierzęta, a do widocznych zwierząt idzie dopiero, gdy żadnego bloku nie ma.
// 3.2.7: RUCHOMY RADAR – gdy w okolicy nic nie ma, bot nie poddaje się i nie prosi o pomoc, tylko szuka coraz dalej
// (32 → 64 → 128 → 192 bloki), idąc w nowe miejsca. Każdy krok sprawdza efekt (czy przybyło jedzenia).
const FOOD_ANIMAL = /^(cow|pig|sheep|chicken|rabbit|mooshroom)$/
const RAW_COOK = { beef: 'cooked_beef', porkchop: 'cooked_porkchop', mutton: 'cooked_mutton', chicken: 'cooked_chicken', rabbit: 'cooked_rabbit', cod: 'cooked_cod', salmon: 'cooked_salmon', potato: 'baked_potato' }
const CROPS = { carrots: { age: 7, seed: 'carrot' }, potatoes: { age: 7, seed: 'potato' }, beetroots: { age: 3, seed: 'beetroot_seeds' }, wheat: { age: 7, seed: 'wheat_seeds' } }
async function getFood (ctx, job, sig) {
  const { bot, act, world } = ctx
  const edible = () => bot.inventory.items().filter(i => act.FOOD_RE.test(i.name) && !/^(rotten_flesh|spider_eye|poisonous_potato|pufferfish|chicken)$/.test(i.name)).reduce((a, i) => a + i.count, 0)
  // 3.4.5: „wystarczy” liczone w punktach najedzenia, nie w sztukach – 3 chleby z jednego snopka (15 pkt) to dość,
  // 4 jagody (8 pkt) też; wcześniej po sianie bot i tak szedł polować, bo „3 sztuki < 4”
  const points = () => bot.inventory.items().filter(i => act.FOOD_RE.test(i.name) && !/^(rotten_flesh|spider_eye|poisonous_potato|pufferfish|chicken)$/.test(i.name)).reduce((a, i) => a + i.count * ((bot.registry.foodsByName && bot.registry.foodsByName[i.name] && bot.registry.foodsByName[i.name].foodPoints) || 2), 0)
  const start = edible(); const start2 = points(); const tried = new Set()
  const enough = () => points() - start2 >= 8
  const bread = async () => { if (act.count('wheat') >= 3) { ctx.brain.step('piekę chleb'); await act.craft(sig, { item: 'bread', count: Math.floor(act.count('wheat') / 3) }, job).catch(() => {}) } }
  const nearFence = (pos) => !!bot.findBlock({ matching: (b) => /_fence$|_fence_gate$|_wall$/.test(b.name), maxDistance: 3, point: pos })

  // jedna runda szukania w promieniu r wokół miejsca, gdzie bot teraz stoi
  const ids = (...n) => n.map(x => bot.registry.blocksByName[x]?.id).filter(Number.isInteger)
  // snopek siana „wygląda na budowlę” (MANMADE_RE), ale we wioskach i na polach to jedzenie: wolno, gdy nie postawił go
  // gracz (właściciel ani nikt inny) i nie stoi w rozpoznanej budowli
  const hayOk = (p) => { const ch = world.lastChangeAt && world.lastChangeAt(p); return !world.isProtected(p, 'dirt') && (!ch || ch.who === 'świat') }
  const free = (p, name) => name === 'hay_block' ? hayOk(p) : !world.isProtected(p, name) && (!ctx.policy || ctx.policy.canBreak(p, job, name).ok)
  // 3.4.5 (#80): bloki, które od razu dają jedzenie (bez uprawy i bez zwierząt)
  const foodBlocks = (r) => [
    ...bot.findBlocks({ matching: ids('hay_block', 'melon'), maxDistance: r, count: 8 }),
    ...bot.findBlocks({ matching: ids('cave_vines', 'cave_vines_plant'), useExtraInfo: b => !!b.getProperties().berries, maxDistance: r, count: 6 })
  ].map(p => bot.blockAt(p)).filter(b => b && free(b.position, b.name)).sort((x, y) => x.position.distanceTo(bot.entity.position) - y.position.distanceTo(bot.entity.position))
  async function takeBlock (b) {
    const p = b.position; const name = b.name
    if (/^cave_vines/.test(name)) { // świecące jagody: prawy klik, pnącze zostaje
      ctx.brain.step('zrywam świecące jagody'); tried.add('świecące jagody')
      if (!(await act.goNear(sig, p)).ok) return
      await bot.activateBlock(b).catch(() => {}); await act.pickup(sig, { near: U.arr(p), radius: 3, maxMs: 2500, settle: 300 }); return
    }
    ctx.brain.step(name === 'hay_block' ? 'biorę snopek siana (chleb)' : 'zbieram arbuza'); tried.add(name === 'hay_block' ? 'siano' : 'arbuz')
    const jb = name === 'hay_block' ? Object.assign({}, job, { grants: Object.assign({}, job.grants, { area: [U.arr(p), U.arr(p)] }) }) : job // sprawdzone w hayOk
    const d = await act.dig(sig, { pos: U.arr(p) }, jb).catch(() => ({ ok: false })); if (!d.ok) return
    await act.pickup(sig, { near: U.arr(p), radius: 3, maxMs: 2000, settle: 300 })
    if (name === 'hay_block') await act.prepareFood(sig, job)
  }
  async function round (r) {
    // 0) bloki z jedzeniem – szuka dalej niż zwierząt (blok zawsze łatwiejszy)
    for (const b of foodBlocks(Math.max(r, 64)).slice(0, 6)) { U.check(sig); await takeBlock(b); if (enough()) return true }
    // a) dojrzałe krzaki jagód: zrywanie (prawy klik), krzak zostaje
    for (const p of bot.findBlocks({ matching: bot.registry.blocksByName.sweet_berry_bush?.id ?? -1, useExtraInfo: b => (b.getProperties().age || 0) >= 2, maxDistance: Math.max(r, 64), count: 6 })) {
      U.check(sig); ctx.brain.step('zrywam jagody'); tried.add('jagody')
      const b = bot.blockAt(p); if (!b) continue
      if (!(await act.goNear(sig, p)).ok) continue
      await bot.activateBlock(b).catch(() => {}); await act.pickup(sig, { near: U.arr(p), radius: 3, maxMs: 2500, settle: 300 })
      if (enough()) return true
    }
    // b) dojrzałe uprawy (też w wioskach) – zbiór i od razu zasianie z powrotem
    const ripe = bot.findBlocks({ matching: Object.keys(CROPS).map(n => bot.registry.blocksByName[n]?.id).filter(Number.isInteger), useExtraInfo: b => (b.getProperties().age || 0) >= CROPS[b.name].age, maxDistance: Math.max(r, 64), count: 12 })
    for (const p of ripe) {
      U.check(sig); const b = bot.blockAt(p); if (!b || !CROPS[b.name]) continue
      ctx.brain.step('zbieram ' + b.name); tried.add('uprawy')
      const name = b.name
      const d = await act.dig(sig, { pos: U.arr(p) }, job).catch(() => ({ ok: false }))
      if (!d.ok) continue
      await act.pickup(sig, { near: U.arr(p), radius: 3, maxMs: 2000, settle: 300 })
      if (act.count(CROPS[name].seed)) await act.place(sig, { pos: U.arr(p), item: CROPS[name].seed }, job).catch(() => {})
      await bread()
      if (enough()) return true
    }
    await bread(); if (enough()) return true
    // c) zwierzęta (nie przy płotach – to czyjaś zagroda; zostaw co najmniej 2 danego gatunku)
    for (let n = 0; n < 4 && !enough(); n++) {
      U.check(sig)
      const animals = Object.values(bot.entities).filter(e => FOOD_ANIMAL.test(e.name || '') && e.position.distanceTo(bot.entity.position) < r)
      const target = animals.filter(e => animals.filter(x => x.name === e.name).length >= 3 && !nearFence(e.position) && !world.buildingAt(e.position, 1))
        .sort((x, y) => x.position.distanceTo(bot.entity.position) - y.position.distanceTo(bot.entity.position))[0]
      if (!target) break
      ctx.brain.step('poluję: ' + target.name); tried.add('polowanie')
      await act.attack(sig, { entity: target.id, hits: 8 }, job).catch(() => {})
      await act.pickup(sig, { near: U.arr(target.position), radius: 6, maxMs: 6000, settle: 500 })
    }
    // d) upiecz surowe (jeśli jest czym palić); surowe mięso (poza kurczakiem) też da się zjeść
    const raw = Object.keys(RAW_COOK).find(k => act.count(k) > 0)
    if (raw && (act.count(/^(coal|charcoal)$/) || act.count(/_planks$/) >= 2 || act.count(/_log$/))) { ctx.brain.step('piekę ' + raw); await act.smelt(sig, { item: RAW_COOK[raw], count: act.count(raw) }, job).catch(() => {}) }
    return edible() > start
  }

  if (await round(32)) return { ok: true }
  // e) własne pole
  if (world.places().farm) { ctx.brain.step('zbieram z pola'); tried.add('pole'); await ctx.JOBS.farm.run(ctx, Object.assign({}, job, { args: { harvest: true }, cp: {} }), sig).catch(() => {}); await bread(); if (edible() > start) return { ok: true } }
  // e1) 3.4.5 (#81): bloki z jedzeniem dalej (do 128) – zanim pójdzie polować na widoczne zwierzęta
  {
    const anyBlock = () => foodBlocks(128)[0] || bot.findBlock({ matching: bot.registry.blocksByName.sweet_berry_bush?.id ?? -1, useExtraInfo: b => (b.getProperties().age || 0) >= 2, maxDistance: 128 }) ||
      bot.findBlock({ matching: Object.keys(CROPS).map(n => bot.registry.blocksByName[n]?.id).filter(Number.isInteger), useExtraInfo: b => (b.getProperties().age || 0) >= CROPS[b.name].age, maxDistance: 128 })
    const b = anyBlock()
    if (b) {
      const t = b.position; ctx.brain.step('idę do jedzenia, które widzę: ' + b.name); tried.add('jedzenie w zasięgu wzroku')
      await act.goto(sig, { pos: [t.x, t.y, t.z], range: 3 }, job).catch(() => {})
      if (await round(32)) return { ok: true }
    }
  }
  // e2) 3.3 (nadzór): krowy 50–60 bloków dalej były widoczne, a bot szedł losowo w drugą stronę – najpierw idź do zwierząt, które już widać
  for (let n = 0; n < 2; n++) {
    U.check(sig)
    const all = Object.values(bot.entities).filter(e => FOOD_ANIMAL.test(e.name || '') && e.position.distanceTo(bot.entity.position) < 128)
    const seen = all.filter(e => all.filter(x => x.name === e.name).length >= 3 && !nearFence(e.position) && !world.buildingAt(e.position, 1))
      .sort((x, y) => x.position.distanceTo(bot.entity.position) - y.position.distanceTo(bot.entity.position))[0]
    if (!seen) break
    ctx.brain.step('idę do zwierząt, które widzę: ' + seen.name); tried.add('zwierzęta w zasięgu wzroku')
    const t = seen.position.floored()
    await act.goto(sig, { pos: [t.x, t.y, t.z], range: 6 }, job).catch(() => {})
    if (await round(32)) return { ok: true }
  }
  // f) ruchomy radar: idź w nowe strony coraz dalej i szukaj od nowa (zwierzęta widać dopiero z bliska)
  const home = bot.entity.position.clone()
  const dirs = [0, 1, 2, 3, 4, 5, 6, 7].map(i => i * Math.PI / 4).sort(() => Math.random() - 0.5)
  let k = 0
  for (const R of [48, 96, 160]) {
    for (let i = 0; i < 3; i++, k++) {
      U.check(sig)
      const ang = dirs[k % dirs.length]
      const to = home.offset(Math.round(Math.cos(ang) * R), 0, Math.round(Math.sin(ang) * R))
      ctx.brain.step(`szukam jedzenia dalej (${R} bloków)`); tried.add('szukanie do ' + R + ' bloków')
      await act.goto(sig, { pos: [to.x, Math.round(to.y), to.z], range: 8 }, job).catch(() => {})
      if (await round(48)) return { ok: true }
    }
  }
  return edible() > start ? { ok: true } : { ok: false, why: 'szukałem do 160 bloków: ' + ([...tried].join(', ') || 'nic jadalnego') }
}
J.sleep = {
  label: (a) => a.night ? 'śpię (noc)' : 'idę spać',
  run: async (ctx, job, sig) => {
    if (!ctx.isNight()) return job.args.night ? { ok: true } : { ok: false, why: 'teraz jest dzień — położę się, jak się ściemni' } // noc minęła = nie ma czego robić
    const r = await ctx.act.sleep(sig, {}, job)
    return r.ok ? { ok: true } : r
  }
}

// ---------- jedna prosta czynność (z polecenia albo od Sonneta) ----------
const PRIM = ['goto', 'dig', 'digArea', 'place', 'placeArea', 'craft', 'smelt', 'open', 'take', 'put', 'equip', 'use', 'drop', 'pickup', 'look', 'eat', 'sleep', 'attack', 'stairsDown']
J.prim = {
  label: (a) => a.label || (a.do + ' ' + JSON.stringify(Object.assign({}, a, { do: undefined, label: undefined })).slice(0, 60)),
  run: async (ctx, job, sig) => {
    const a = job.args
    if (!PRIM.includes(a.do)) return { ok: false, why: 'nie znam czynności ' + a.do }
    return ctx.act[a.do](sig, a, job)
  }
}

// ---------- PLAN (Sonnet składa z prostych czynności; bot wykonuje krok po kroku i sprawdza efekt) ----------
// args: { goal, steps: [{do:'dig', pos:[..]}, {do:'say', text}, {do:'wait', ms}, {do:'expect', pos, block}...] }
async function runPlanStep (ctx, job, sig, s) {
  U.check(sig)
  let r
  if (s.do === 'say') {
    const say = () => ctx.chat.say(s.text, { to: s.to || job.for, public: s.public })
    if (U.flag('channels29') && ctx.channels) await ctx.channels.run(['chat'], 'wiadomość', sig, say)
    else say()
    r = { ok: true }
  } else if (s.do === 'wait') { await U.wait(sig, Math.min(s.ms || 1000, 600000)); r = { ok: true } } else if (s.do === 'expect') {
    // sprawdzenie efektu: czy w miejscu stoi oczekiwany blok (na żywo)
    const b = ctx.bot.blockAt(U.v(s.pos))
    const want = new RegExp('^(' + String(s.block).replace(/\*/g, '.*') + ')$')
    r = b ? (want.test(b.name) ? { ok: true } : { ok: false, why: `w ${U.fmt(U.v(s.pos))} jest ${b.name}, a miało być ${s.block}` }) : { ok: false, why: 'nie widzę ' + U.fmt(U.v(s.pos)) }
  } else if (s.do === 'have') {
    const n = ctx.act.count(s.item); r = n >= (s.count || 1) ? { ok: true } : { ok: false, why: `mam ${n}× ${s.item}, potrzeba ${s.count || 1}`, blocked: { kind: 'item', item: s.item, count: s.count || 1 } }
  } else if (PRIM.includes(s.do)) r = await ctx.act[s.do](sig, s, job)
  else r = { ok: false, why: 'nieznany krok: ' + s.do }
  return r
}

const PLAN_ACTIONS = new Set([...PRIM, 'say', 'wait', 'have', 'expect'])

function validParallel (step) {
  return Array.isArray(step.steps) && step.steps.length >= 2 && step.steps.length <= 6 &&
    step.steps.every(s => s && PLAN_ACTIONS.has(s.do) && s.do !== 'have' && s.do !== 'expect')
}
const validPlanStep = step => !!step && (PLAN_ACTIONS.has(step.do) || (step.do === 'parallel' && validParallel(step)))

async function runParallel (ctx, job, sig, group, index) {
  if (!validParallel(group)) return { ok: false, why: 'grupa wymaga od 2 do 6 prostych czynności' }
  if (job.cp.parallel?.index !== index) job.cp.parallel = { index, results: [] }
  const progress = job.cp.parallel.results
  const run = async (step, n) => {
    if (progress[n] && (progress[n].ok || step.optional)) return progress[n]
    const result = await runPlanStep(ctx, job, sig, step)
    const { ok, why, tried, blocked, loop, protected: protectedBlock } = result
    progress[n] = { ok, why, tried, blocked, loop, protected: protectedBlock }
    ctx.store.mark('zadania')
    return result
  }
  let results = []
  if (U.flag('channels29') && ctx.channels) {
    // Zaczekaj też na sprzątanie pozostałych akcji, gdy jedna została przerwana.
    const settled = await Promise.allSettled(group.steps.map(run))
    const failed = settled.find(r => r.status === 'rejected')
    if (failed) throw failed.reason
    results = settled.map(r => r.value)
  } else {
    // Zapisany plan nadal da się wykonać po wyłączeniu Alfy.
    for (let n = 0; n < group.steps.length; n++) {
      const result = await run(group.steps[n], n)
      results.push(result)
      if (!result.ok && !group.steps[n].optional) break
    }
  }
  const failed = results.findIndex((r, n) => !r.ok && !group.steps[n].optional)
  if (failed >= 0) return { ...results[failed], why: group.steps[failed].do + ': ' + results[failed].why }
  return { ok: true }
}

J.plan = {
  label: (a) => a.goal || 'plan',
  run: async (ctx, job, sig) => {
    const steps = job.args.steps || []
    const i0 = job.cp.i || 0
    job.cp.results = job.cp.results || []
    for (let i = i0; i < steps.length; i++) {
      U.check(sig)
      const s = steps[i]
      job.progress = `krok ${i + 1}/${steps.length}`
      const r = s.do === 'parallel'
        ? await runParallel(ctx, job, sig, s, i)
        : await runPlanStep(ctx, job, sig, s)
      job.cp.results[i] = { do: s.do, ok: r.ok, why: r.why }
      if (!r.ok && !s.optional) { job.cp.i = i; return { ok: false, why: `krok ${i + 1} (${s.do}): ${r.why}`, step: i, results: job.cp.results, tried: r.tried, blocked: r.blocked, loop: r.loop, protected: r.protected } }
      if (s.do === 'parallel') delete job.cp.parallel
      job.cp.i = i + 1; ctx.store.mark('zadania')
    }
    return { ok: true, say: job.args.done || null, results: job.cp.results }
  }
}

// ---------- ZBIERANIE DREWNA ----------
// Zasady: najbliższe drzewo (3.4.3 #74: akacja, brzoza i rzadkie gatunki to tylko lekka preferencja – nigdy powód, żeby
// zostawić drzewo obok i iść do lasu); nigdy kłód z budowli (world.isProtected); zawsze od pnia przy ziemi; ścina całe
// drzewo; podnosi kłody (także po przerwie na jedzenie/walkę); sadzi sadzonkę.
J.collect = {
  label: (a) => `zbieram drewno (${a.count || 16}${a.species ? ', ' + (PL_WOOD[a.species] || a.species) : ''})`,
  run: async (ctx, job, sig) => {
    const { bot, act, world, move } = ctx
    const want = job.args.count || 16
    if (job.cp.start == null) { job.cp.start = act.count(/_log$|_stem$/); job.cp.bad = [] }
    const got = () => act.count(/_log$|_stem$/) - job.cp.start
    let misses = 0
    while (got() < want) {
      U.check(sig)
      job.progress = `${got()}/${want}`
      // 3.4.3 (#75): kłody ściętego drzewa leżą jeszcze na ziemi (zadanie przerwał głód albo walka) – najpierw po nie
      if (job.cp.pickAt) {
        const at = job.cp.pickAt
        await act.pickup(sig, { near: at, radius: 8, maxMs: 20000, settle: 600, item: /_log$|_stem$|_sapling$|^stick$|^apple$/ })
        delete job.cp.pickAt
        continue
      }
      const tree = pickTree(ctx, job)
      // 3.5 AKACJA (easter egg Piotrka): bot może ją ściąć, ale najpierw się upewnia – raz na zadanie. Na „nie” zbiera
      // dalej, tylko bez akacji. Sam z siebie (praca w wolnym czasie) akacji nie tnie i nie pyta.
      if (tree && tree.species === 'acacia' && job.args.species !== 'acacia' && !(job.answers && job.answers.acacia)) {
        if (job.by === 'bot' || /^pomagam/.test(job.why || '') || (job.answers && job.answers.acacia === false)) { job.cp.noAcacia = true; continue } // pomocnik z drużyny też nie pyta
        ctx.brain.ask(job, 'Jesteś pewien, że mam ściąć akację? To najbrzydsze drewno w całym Minecrafcie – pomarańczowe deski, krzywy pień… Napisz „tak” albo „nie”.',
          { kind: 'acacia', onNo: 'continue', noSay: 'Słusznie. Akację zostawiam w spokoju – szukam ładniejszego drewna.' })
      }
      if (!tree) {
        // las z pamięci, potem szukanie coraz dalej
        const sp = job.args.species ? [job.args.species] : null
        // 3.4.0 (#17): las to kolumna (x,z) – wysokość w pos to tylko wysokość bota, więc nie wchodzi do klucza
        const fk = (q) => 'las:' + (q.pos[0] >> 4) + ',' + (q.pos[2] >> 4)
        const f = world.forests(sp).find(q => q.dist > 20 && !job.cp.bad.includes(fk(q)))
        if (f && misses < 6) {
          misses++
          ctx.brain.step('idę do lasu, który pamiętam (' + f.dist + ' bloków)')
          await move.goto(sig, f.pos.map((v, i) => i === 1 ? Math.floor(bot.entity.position.y) : v), 6)
          job.cp.bad.push(fk(f)) // 3.4.0 (#17): byłem tam – drzewa z okolicy weźmie pickTree, drugi raz nie wracam
          continue
        }
        if (misses >= 10) return { ok: false, why: `nie znajduję więcej drzew (mam ${got()}/${want})` }
        misses++
        const ang = (misses * 137) % 360 * Math.PI / 180; const dist = 40 + misses * 24
        const me = bot.entity.position
        ctx.brain.step('szukam drzew dalej (' + dist + ' bloków)')
        await move.goto(sig, [Math.round(me.x + Math.cos(ang) * dist), Math.floor(me.y), Math.round(me.z + Math.sin(ang) * dist)], 8)
        continue
      }
      // 3.4.1 (#55): pełny plecak – kłody zostałyby na ziemi, a bot ścinałby drzewa bez końca
      if (!act.roomFor(/_log$|_stem$/)) return { ok: false, why: `pełny plecak – mam ${got()}/${want} drewna; zrób miejsce albo powiedz „schowaj rzeczy”` }
      job.cp.pickAt = U.arr(tree.base) // gdyby coś przerwało przed podniesieniem kłód
      KU.claim(U.key(tree.base), bot.username, 180000) // 3.5: inny bot z drużyny weźmie inne drzewo
      let r
      try { r = await chopTree(ctx, job, sig, tree) } finally { KU.release(U.key(tree.base), bot.username) }
      delete job.cp.pickAt
      // 3.4.0 (#17): nie wszedł na skarpę do tego drzewa → inne drzewa wysoko nad nim też odpuszcza (szuka dalej, na równym)
      if (!r.ok) { job.cp.bad.push(U.key(tree.base)); U.log('drzewo ' + U.fmt(tree.base) + ': ' + r.why); if (tree.base.y - Math.floor(bot.entity.position.y) > 4) { job.cp.highFail = (job.cp.highFail || 0) + 1; job.cp.bad.push('las:' + (tree.base.x >> 4) + ',' + (tree.base.z >> 4)) } } else misses = 0
    }
    await removeScaffold(ctx, job, sig)
    return { ok: true, say: `Mam drewno: ${got()} ${U.plural(got(), 'kłoda', 'kłody', 'kłód')}.` }
  }
}
function pickTree (ctx, job) {
  const { bot, world } = ctx
  const share = world.treeShare()
  // 3.4.3 (#74): gatunek z polecenia = tylko ten; poza tym każde drzewo. Akacja, brzoza i rzadkie gatunki dostają
  // tylko kilka „bloków kary” – przy dwóch podobnie bliskich drzewach bot weźmie inne, ale akacji 2 bloki obok nie
  // zostawi, żeby iść do dębów 30 bloków dalej (wcześniej akacji nie ciął wcale – na sawannie szukał lasu w kółko)
  const allowed = (sp) => job.args.species ? sp === job.args.species : !(sp === 'acacia' && job.cp.noAcacia)
  const penalty = (sp) => {
    if (job.args.species) return 0
    let k = 0
    if (sp === 'acacia' || sp === 'birch') k += 6
    if ((share[sp] || 0) < 0.15 && Object.keys(share).length > 1) k += 4
    return k
  }
  const logs = bot.findBlocks({ matching: (b) => LOG_RE.test(b.name), maxDistance: 48, count: 200 })
  const cands = []
  for (const p of logs) {
    const b = bot.blockAt(p); if (!b) continue
    const below = bot.blockAt(p.offset(0, -1, 0))
    if (!below || !/^(dirt|grass_block|podzol|coarse_dirt|rooted_dirt|mycelium|moss_block|mud|muddy_mangrove_roots|mangrove_roots|snow_block|crimson_nylium|warped_nylium|netherrack|pale_moss_block)$/.test(below.name)) continue // tylko pień przy ziemi (3.4.1 #61: Nether, namorzyny)
    if (world.isProtected(p, b.name)) continue
    if (job.cp.bad.includes(U.key(p))) continue
    if (KU.claimedByOther(U.key(p), bot.username)) continue // 3.5: to drzewo ścina już inny bot z drużyny
    const sp = b.name.replace(/_(log|stem)$/, '')
    if (!allowed(sp)) continue
    // kłoda w budowli (obok desek/szkła/drzwi) to nie drzewo
    let manmade = false
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) { const n = bot.blockAt(p.offset(dx, dy, dz)); if (n && world.isManMade(n.name)) manmade = true }
    if (manmade) continue
    // 3.4.0 (#17): drzewo na skarpie 12 bloków wyżej nie jest „najbliższe” – wspinaczka liczy się potrójnie, zejście podwójnie
    const me = bot.entity.position; const dy = p.y - Math.floor(me.y)
    if (dy > 4 && job.cp.highFail) continue
    const d = Math.hypot(p.x - me.x, p.z - me.z) + (dy > 1 ? dy * 3 : dy < -2 ? -dy * 2 : 0)
    cands.push({ base: p, species: sp, d: d + penalty(sp) })
  }
  cands.sort((a, b) => a.d - b.d)
  return cands[0] || null
}
async function chopTree (ctx, job, sig, tree) {
  const { bot, act, move, world } = ctx
  // całe drzewo: kłody tego gatunku połączone z pniem (także gałęzie)
  const logs = []; const seen = new Set([U.key(tree.base)]); const q = [tree.base]
  while (q.length && logs.length < 80) {
    const p = q.shift(); const b = bot.blockAt(p)
    if (!b || b.name.replace(/_(log|stem)$/, '') !== tree.species || !LOG_RE.test(b.name)) continue
    if (world.isProtected(p, b.name)) continue
    logs.push(p)
    for (let dx = -1; dx <= 1; dx++) for (let dy = 0; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const n = p.offset(dx, dy, dz); const k = U.key(n)
      if (seen.has(k) || Math.abs(n.x - tree.base.x) > 4 || Math.abs(n.z - tree.base.z) > 4) continue
      seen.add(k); q.push(n)
    }
  }
  ctx.brain.step(`ścinam ${PL_WOOD[tree.species] || tree.species} (${logs.length} kłód) przy ${U.fmt(tree.base)}`)
  // 3.4.0 (#17): bez postępu (żadnej kłody) przez 30 s → to drzewo odpuszczamy i bierzemy następne. Wcześniej jedno
  // drzewo nie do dojścia (np. na skarpie nad dołem z wodą) zjadało całe zadanie: każde podejście miało do 90 s.
  const outer = sig
  sig = U.signal()
  const offOuter = outer.onAbort ? outer.onAbort(() => sig.abort(outer.why)) : null
  let progressT = Date.now()
  const stall = setInterval(() => { if (outer.aborted) sig.abort(outer.why); else if (Date.now() - progressT > (ctx.STALL_MS || 30000)) sig.abort('drzewo: brak postępu') }, 500)
  const gotLog = () => { progressT = Date.now() }
  let left = []
  try {
  logs.sort((a, b) => a.y - b.y)
  act.planWork(logs.map(U.arr), job) // wycinka = praca dla siekiery (≥ 6 kłód → zrobi ją od razu)
  if (job.args && job.args.count >= 6) job.cp.workload.axe = Math.max(job.cp.workload.axe || 0, job.args.count)
  // 1) wszystko, co sięgam z ziemi
  for (const p of logs) {
    U.check(sig)
    if (!act.reachOk(p) && p.y - tree.base.y <= 4) await act.goNear(sig, p)
    if (!act.reachOk(p)) { left.push(p); continue }
    const r = await act.dig(sig, { pos: U.arr(p), collect: false }, job)
    if (!r.ok && !r.already) left.push(p); else gotLog()
  }
  // 2) wyższe: wejdź w pień i podbuduj się (bloki robocze, potem je zabierze)
  if (left.length) {
    const col = tree.base
    const r = await move.goto(sig, col, 0)
    if (r.ok) {
      for (let h = 0; h < 8 && left.some(p => !act.reachOk(p)); h++) {
        U.check(sig)
        const ok = await pillarUp(ctx, job, sig); if (!ok) break
        for (const p of left.slice()) {
          if (!act.reachOk(p)) continue
          const b = bot.blockAt(p); if (!b || !LOG_RE.test(b.name)) { left = left.filter(x => x !== p); continue }
          const rr = await act.dig(sig, { pos: U.arr(p), collect: false }, job); if (rr.ok) { left = left.filter(x => x !== p); gotLog() }
        }
      }
      for (const p of left.slice()) { const b = bot.blockAt(p); if (b && LOG_RE.test(b.name) && act.reachOk(p)) { const rr = await act.dig(sig, { pos: U.arr(p), collect: false }, job); if (rr.ok) { left = left.filter(x => x !== p); gotLog() } } }
    }
  }
  } catch (e) {
    if (outer.aborted || !e.abort) throw e
    U.log('drzewo ' + U.fmt(tree.base) + ': nie dojdę do kłód w rozsądnym czasie – biorę inne')
    left = logs.filter(p => { const b = bot.blockAt(p); return b && LOG_RE.test(b.name) })
  } finally { clearInterval(stall); if (offOuter) offOuter() }
  sig = outer
  try { bot.pathfinder.setGoal(null) } catch (e) {}
  await removeScaffold(ctx, job, sig)
  await act.pickup(sig, { near: U.arr(tree.base), radius: 8, maxMs: 20000, settle: 1200, item: /_log$|_stem$|_sapling$|^stick$|^apple$/ })
  // sadzonka w miejscu pnia
  const sap = act.findItem(tree.species + '_sapling')
  const under = bot.blockAt(tree.base.offset(0, -1, 0)); const at = bot.blockAt(tree.base)
  const replant = ((ctx.settings && ctx.settings().behavior) || {}).replant !== false // przełącznik w aplikacji
  if (replant && sap && under && /dirt|grass_block|podzol/.test(under.name) && at && at.name === 'air') await act.place(sig, { pos: U.arr(tree.base), item: sap.name, tag: 'sadzonka' }, job).catch(() => {})
  return left.length && left.length === logs.length ? { ok: false, why: 'nie dosięgam kłód' } : { ok: true }
}
/** Skok + blok pod siebie (rusztowanie, zapisane jako robocze). */
async function pillarUp (ctx, job, sig) {
  const { bot, act, world } = ctx
  const blk = act.findItem(/^dirt$/) || act.findItem(/^(coarse_dirt|cobblestone|cobbled_deepslate|netherrack)$/) || act.findItem(/_planks$/) // słupek najlepiej z ziemi
  let item = blk
  if (!item) { const lg = act.findItem(/_log$|_stem$/); if (lg) { await act.craft(sig, { item: lg.name.replace(/^stripped_/, '').replace(/_(log|stem)$/, '_planks'), count: 4 }, job); item = act.findItem(/_planks$/) } }
  if (!item) return false
  const head = bot.blockAt(bot.entity.position.offset(0, 2, 0))
  if (head && head.boundingBox === 'block') { const r = await act.dig(sig, { pos: U.arr(head.position), collect: false }, job); if (!r.ok) return false }
  const y0 = Math.floor(bot.entity.position.y)
  const below = bot.blockAt(bot.entity.position.offset(0, -1, 0))
  await bot.equip(item, 'hand')
  await bot.look(bot.entity.yaw, -Math.PI / 2, true)
  bot.setControlState('jump', true)
  const t0 = Date.now(); while (bot.entity.position.y < y0 + 1 && Date.now() - t0 < 1000) await U.sleep(30)
  const target = new Vec3(Math.floor(bot.entity.position.x), y0, Math.floor(bot.entity.position.z))
  world.expect(target, job.label, 'temp')
  try { await bot.placeBlock(below, new Vec3(0, 1, 0)) } catch (e) {}
  bot.setControlState('jump', false)
  await U.sleep(300)
  const b = bot.blockAt(target)
  if (!b || b.boundingBox !== 'block') return false
  job.cp.scaffold = (job.cp.scaffold || []).concat([U.arr(target)])
  return true
}
/** Zabierz własne rusztowanie (tylko bloki, które bot SAM postawił jako robocze). */
async function removeScaffold (ctx, job, sig) {
  const list = (job.cp.scaffold || []).slice().sort((a, b) => b[1] - a[1])
  for (const p of list) {
    U.check(sig)
    const b = ctx.bot.blockAt(U.v(p)); if (!b || b.name === 'air') continue
    // stoi na nim? rusztowanie pod stopami to mój blok — zejdź kopiąc go (zgoda tylko na własne bloki)
    await ctx.act.dig(sig, { pos: p, collect: true }, Object.assign({}, job, { grants: Object.assign({}, job.grants, { digDown: true }) }))
  }
  job.cp.scaffold = []
}

// ---------- SCHRONIENIE NA NOC: słaby (bez broni i zbroi) i bez łóżka – jak gracz: do domu albo budka 1×1 do rana ----------
// schronienie bez niczego: dół 1×3 w naturalnym gruncie (ściany z ziemi/kamienia dookoła), otwór zamknięty wykopanym blokiem
const SOFT = /^(dirt|grass_block|coarse_dirt|podzol|rooted_dirt|mud|sand|red_sand|gravel|clay|snow_block)$/
const ROCK = /^(stone|deepslate|andesite|diorite|granite|tuff)$/
async function digIn (ctx, job, sig) {
  const { bot, act } = ctx
  const p = bot.entity.position.floored()
  const at = (q) => bot.blockAt(q)
  const solid = (q) => { const b = at(q); return !!b && b.boundingBox === 'block' && !/lava|water/.test(b.name) }
  // 3.4.1 (#58): 3 bloki w dół – bot stoi na dnie (nogi p−3, głowa p−2), a otwór p−1 ma ziemię po bokach, więc jest
  // się czego zaczepić. Wcześniej (2 w dół) blok szedł w miejsce głowy, a na poziomie gruntu nie ma podparcia.
  const holes = [p.offset(0, -1, 0), p.offset(0, -2, 0), p.offset(0, -3, 0)]
  const sidesOk = holes.every(h => [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => solid(h.offset(dx, 0, dz))))
  const pick = !!act.findItem(/_pickaxe$/) // kamień tylko z kilofem (bez niego bot utknąłby w połowie dołu)
  if (!holes.every(h => { const b = at(h); return b && (SOFT.test(b.name) || (pick && ROCK.test(b.name))) }) || !solid(p.offset(0, -4, 0)) || !sidesOk) return false
  ctx.brain.step('wkopuję się w ziemię na noc')
  for (const h of holes) { U.check(sig); const r = await act.dig(sig, { pos: U.arr(h), grants: { digDown: true } }, Object.assign({}, job, { grants: { digDown: true } })).catch(e => ({ ok: false, why: e.message })); if (!r.ok) { U.log('wkopanie: ' + r.why); return false } }
  await U.wait(sig, 700) // spadnij na dno
  const item = act.findItem(/^(dirt|cobblestone|cobbled_deepslate|sand|red_sand|gravel|andesite|diorite|granite|tuff|netherrack)$/)
  if (!item) return false
  const top = p.offset(0, -1, 0) // otwór nad głową (bot stoi 3 niżej)
  await act.place(sig, { pos: U.arr(top), item: item.name, tag: 'temp' }, job).catch(() => {})
  return solid(top)
}

J.shelter = {
  label: () => 'chowam się na noc',
  run: async (ctx, job, sig) => {
    const { bot, world, move, act } = ctx
    const me = bot.entity.position
    const mid = (b) => U.v(b.min).plus(U.v(b.max)).scaled(0.5)
    let inside = false
    // 1) najbliższy dom z drzwiami (do 96 bloków)
    const home = world.buildings().filter(b => !b.demolish && !b.noEnter && (b.doors || []).length).map(b => ({ b, d: mid(b).distanceTo(me) })).filter(o => o.d < 96).sort((a, b) => a.d - b.d)[0]
    if (home) {
      ctx.brain.step('idę na noc do: ' + home.b.name)
      const c = mid(home.b).floored()
      await move.goto(sig, new Vec3(c.x, home.b.min[1] + 1, c.z), 2).catch(() => {})
      inside = !!world.buildingAt(bot.entity.position, 0)
    }
    // 2) brak domu: budka – ściany wokół (stopy + głowa) i daszek z bloków z plecaka; zniknie rano (bloki robocze)
    if (!inside) {
      const item = act.findItem(/^(cobblestone|cobbled_deepslate|dirt|netherrack|andesite|diorite|granite|tuff)$/) || act.findItem(/_planks$/)
      const p = bot.entity.position.floored()
      const cells = []
      for (const dy of [0, 1]) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) cells.push(p.offset(dx, dy, dz))
      cells.push(p.offset(0, 2, 0))
      const need = cells.filter(q => { const b = bot.blockAt(q); return b && b.boundingBox !== 'block' }).length
      if (item && act.count(item.name) >= need) {
        ctx.brain.step('stawiam budkę na noc')
        for (const q of cells) { U.check(sig); const b = bot.blockAt(q); if (b && b.boundingBox === 'block') continue; await act.place(sig, { pos: U.arr(q), item: item.name, tag: 'temp' }, job).catch(() => {}) }
        inside = cells.every(q => { const b = bot.blockAt(q); return b && b.boundingBox === 'block' })
      }
    }
    // 3) 3.3 (nadzór): bez domu i bez bloków – wkop się w ziemię: 2 bloki w dół i zamknij otwór nad głową wykopaną ziemią
    if (!inside) inside = await digIn(ctx, job, sig)
    if (!inside) return { ok: false, why: 'nie mam domu w pobliżu, bloków na budkę ani miękkiego gruntu do wkopania – trzymam się blisko i bronię' }
    // 3) do rana: siedzę, jem, gdy trzeba
    ctx.brain.step('czekam do rana w schronieniu')
    while (ctx.isNight()) { U.check(sig); await U.wait(sig, 3000); if (bot.health < 12 && bot.food < 18) await act.eat(sig, {}).catch(() => {}) }
    return { ok: true }
  }
}

// ---------- SPRZĄTANIE bloków roboczych ----------
J.cleanup = {
  label: () => 'zabieram swoje bloki robocze',
  run: async (ctx, job, sig) => {
    const fur = ctx.world.places().furnaces || {}
    // kilka przejść: żeby dosięgnąć wysokiego bloku, pathfinder potrafi postawić NOWE rusztowanie – ono też jest blokiem
    // roboczym i musi zniknąć (wcześniej lista była liczona raz i nowe „fundamenty” zostawały)
    let n = 0; let bad = []; const failed = new Set()
    for (let pass = 0; pass < 4; pass++) {
      // nie ruszaj: pieca, który jeszcze piecze; bloków planu domu (keep); w budowli – niczego poza ziemią (rusztowanie jest z ziemi)
      const keep = job.args.keep ? new Set(job.args.keep) : null
      const near = job.args.near ? U.v(job.args.near) : null
      const list = ctx.world.myTempBlocks(job.args.since).filter(e => { const k = e.p.join(','); return !fur[k] && !failed.has(k) && !(keep && keep.has(k)) && !(ctx.world.buildingAt(e.p, 0) && !/^(dirt|coarse_dirt|cobblestone|cobbled_deepslate|netherrack|andesite|diorite|granite|tuff)$/.test(e.to || '')) && (!near || U.v(e.p).distanceTo(near) <= (job.args.r || 48)) })
      if (!list.length) break
      bad = []
      if (!pass) ctx.act.planWork(list.map(e => e.p), job)
      for (const e of list.sort((a, b) => b.p[1] - a.p[1])) {
        U.check(sig)
        // uczciwie: tylko blok, który nadal jest tym, co sam postawiłem; status mówi dokładnie, co i gdzie
        const now = ctx.bot.blockAt(U.v(e.p)); if (now && now.name !== e.to) { failed.add(e.p.join(',')); continue }
        ctx.brain.step(`zabieram swój blok roboczy: ${e.to} na ${e.p.join(' ')}${e.why ? ' (' + e.why + ')' : ''}`)
        let r = await ctx.act.dig(sig, { pos: e.p, collect: true }, Object.assign({}, job, { grants: { digDown: true } }))
        await U.sleep(10) // 1/100 s na pewność
        const still = ctx.bot.blockAt(U.v(e.p)); if (r.ok && still && still.name === e.to) r = await ctx.act.dig(sig, { pos: e.p, collect: true }, Object.assign({}, job, { grants: { digDown: true } }))
        if (r.ok) n++; else { bad.push(e.p.join(' ') + ': ' + r.why); if (r.protected || r.fall || pass >= 1) failed.add(e.p.join(',')) }
      }
    }
    if (job.args.sweep) await ctx.act.pickup(sig, { radius: 10, maxMs: 15000 }) // i podnieś, co leży
    if (job.args.quiet) return bad.length ? { ok: false, why: `nie zabrałem ${bad.length} bloków: ${bad.slice(0, 2).join('; ')}` } : { ok: true }
    return bad.length ? { ok: false, why: `zabrałem ${n}, zostało ${bad.length}: ${bad.slice(0, 3).join('; ')}` } : { ok: true, say: n ? `Zabrałem ${n} bloków roboczych.` : 'Nie mam żadnych bloków roboczych do zabrania.' }
  }
}

// ---------- PODPALENIE budowli (tylko na polecenie właściciela; pyta raz „na pewno?”) ----------
J.burn = {
  label: (a) => 'podpalam ' + (a.name || 'budowlę'),
  run: async (ctx, job, sig) => {
    const { bot, act, brain, move } = ctx
    if (!U.trusted(job)) return { ok: false, why: 'podpalam tylko na polecenie gracza ' + U.owner() }
    const { min, max, name } = job.args; if (!min || !max) return { ok: false, why: 'nie wiem, gdzie jest ta budowla' }
    if (!job.confirmed) brain.ask(job, `Na pewno mam podpalić ${name || 'tę budowlę'}? Tego nie cofnę, a ogień może się rozejść. Napisz „tak” albo „nie”.`)
    if (!act.count('flint_and_steel')) { const r = await act.craft(sig, { item: 'flint_and_steel', count: 1 }, job); if (!r.ok) return { ok: false, why: 'nie mam krzesiwa: ' + r.why } }
    // miejsca na ogień: palny blok budowli, a przy nim powietrze od zewnątrz (stawiam ogień na palnej ścianie/podłodze)
    const FLAM = /_planks$|_log$|_wood$|_stairs$|_slab$|_fence|_wool$|_carpet$|bookshelf|hay_block|_leaves$/
    const spots = []
    for (let y = min[1]; y <= max[1] + 1; y++) for (let x = min[0] - 1; x <= max[0] + 1; x++) for (let z = min[2] - 1; z <= max[2] + 1; z++) {
      const p = new Vec3(x, y, z); const b = bot.blockAt(p); if (!b || !/^(air|cave_air)$/.test(b.name)) continue
      const under = bot.blockAt(p.offset(0, -1, 0)); if (under && FLAM.test(under.name)) spots.push({ ref: under, at: p })
    }
    if (!spots.length) return { ok: false, why: 'nie ma tu nic palnego (kamień się nie pali)' }
    // 4 miejsca jak najdalej od siebie (ogień od kilku stron)
    const pick = [spots[0]]; while (pick.length < 4 && pick.length < spots.length) pick.push(spots.slice().sort((a, b) => Math.min(...pick.map(q => q.at.distanceTo(b.at))) - Math.min(...pick.map(q => q.at.distanceTo(a.at))))[0])
    let lit = 0
    for (const s of pick) {
      U.check(sig)
      if (!act.reachOk(s.ref.position)) { const r = await act.goNear(sig, s.ref.position, null, job); if (!r.ok) continue }
      const fl = act.findItem('flint_and_steel'); if (!fl) break
      await bot.equip(fl, 'hand')
      try { await bot.lookAt(s.ref.position.offset(0.5, 1, 0.5), true); await bot.activateBlock(s.ref, new Vec3(0, 1, 0)); await U.sleep(250) } catch (e) { continue }
      const f = bot.blockAt(s.at); if (f && /fire/.test(f.name)) lit++
      brain.step(`podpalam ${name || 'budowlę'} (${lit}/${pick.length})`)
    }
    // odejdź od ognia
    const c = U.v(min).plus(U.v(max)).scaled(0.5); const away = bot.entity.position.minus(c); const len = Math.max(1, Math.hypot(away.x, away.z))
    await move.goto(sig, bot.entity.position.offset(away.x / len * 10, 0, away.z / len * 10), 3).catch(() => {})
    return lit ? { ok: true, say: `Podpalone: ${name || 'budowla'} (ogień w ${lit} miejscach). Odsunąłem się.` } : { ok: false, why: 'ogień nie chciał się zapalić (deszcz? brak palnych bloków od góry?)' }
  }
}

// ---------- ROZBIÓRKA budowli (tylko na polecenie; pyta raz „na pewno?”) ----------
J.demolish = {
  label: (a) => 'rozbieram ' + (a.name || 'budowlę'),
  run: async (ctx, job, sig) => {
    const { world, policy, brain } = ctx
    const b = world.building(job.args.id) || (job.args.pos && world.buildingAt(job.args.pos, 2))
    if (!b) return { ok: false, why: 'nie wiem, którą budowlę rozebrać' }
    const area = [b.min, b.max]
    if (!U.trusted(job)) return { ok: false, why: 'rozbieram budowle tylko na polecenie gracza ' + U.owner() }
    job.grants = Object.assign({}, job.grants, { area, breakBuildings: true, digDown: true })
    if (!job.confirmed) {
      const n = (b.max[0] - b.min[0] + 1) * (b.max[1] - b.min[1] + 1) * (b.max[2] - b.min[2] + 1)
      if (n > 20 || b.owner === U.owner()) brain.ask(job, `Na pewno mam rozwalić ${b.name}${b.owner === U.owner() ? ' (twój)' : ''}? Tego nie cofnę. Napisz „tak” albo „nie”.`)
    }
    const r = await ctx.act.digArea(sig, { from: b.max, to: b.min, collect: true }, job)
    if (r.ok || r.done) { world.updateBuilding(b.id, { demolish: true, status: 'rozebrany' }); world.removeBuilding(b.id) }
    return r.ok ? { ok: true, say: `Rozebrane: ${b.name} (${r.done} bloków).` } : r
  }
}

// ---------- SCHODY W DÓŁ (kopalnia / zejście do jaskini) ----------
J.stairs = {
  label: (a) => 'kopię schody w dół' + (a.depth ? ` (${a.depth})` : ''),
  run: async (ctx, job, sig) => {
    if (!U.trusted(job)) return { ok: false, why: 'schody w dół kopię tylko na polecenie gracza ' + U.owner() }
    job.grants = Object.assign({}, job.grants, { digDown: true })
    const r = await ctx.act.stairsDown(sig, job.args, job)
    return r.ok ? { ok: true, say: `Zszedłem ${r.steps} stopni, jestem na y=${r.y}. Wrócę tą samą drogą.` } : r
  }
}

// ---------- ODZYSKIWANIE RZECZY PO ŚMIERCI ----------
J.recover = {
  label: () => 'idę po swoje rzeczy (po śmierci)',
  run: async (ctx, job, sig) => {
    const { bot, act, move, combat, world } = ctx
    const { pos, t, items, reason, dimension } = job.args
    const p = U.v(pos)
    const remaining = () => 285000 - (Date.now() - t)
    if (!p || !Number.isFinite(t) || !items) return { ok: false, why: 'brak danych o utraconych rzeczach' }
    if (dimension && world.dim() !== dimension) return { ok: false, why: 'rzeczy są w innym wymiarze' }
    if (/lava|lawa|void|pustk/i.test(reason || '')) return { ok: false, why: 'miejsce śmierci jest niebezpieczne (' + reason + ')' }
    let baseline = job.cp.before ||= act.carriedInventory()
    const counts = Object.entries(items).filter(([, count]) => count > 0)
    const missing = () => {
      const current = act.carriedInventory()
      return new Map(counts.map(([name, count]) => [name, Math.max(0, count - Math.max(0, (current[name] || 0) - (baseline[name] || 0)))]).filter(([, count]) => count > 0))
    }
    const foesNear = (where, range) => Object.values(bot.entities).filter(e =>
      e.isValid !== false && combat.isEnemy(e) && e.position.distanceTo(where) < range)
    const safeToCollect = () => {
      if (bot.health <= 6 || move.danger(bot.entity.position)) return false
      const foes = foesNear(bot.entity.position, 6)
      return !foes.some(combat.creeperPrimed) && (!foes.length || combat.canTake(foes.length))
    }
    // przed powrotem: broń, zbroja i jedzenie z pobliskich skrzyń (max ~30 s, tylko gdy jest dość czasu)
    if (!job.cp.geared) {
      job.cp.geared = true
      const t0 = Date.now()
      for (const re of [/_(sword|axe)$/, /_(helmet|chestplate|leggings|boots)$/, /^shield$/, act.FOOD_RE]) {
        if (Date.now() - t0 > 30000 || remaining() < 150000) break
        if (re !== act.FOOD_RE && Object.keys(act.carriedInventory()).some(n => re.test(n))) continue
        const c = world.findInChests(re).map(x => Object.assign(x, { d: U.v(x.chest).distanceTo(bot.entity.position) })).filter(x => x.d < 48).sort((x, y) => x.d - y.d)[0]
        if (!c) continue
        ctx.brain.step('biorę ze skrzyni: ' + c.item)
        const r = await act.take(sig, { pos: c.chest, item: c.item, count: re === act.FOOD_RE ? 8 : 1 }).catch(() => null)
        if (r?.ok && /_(helmet|chestplate|leggings|boots)$|^shield$/.test(c.item)) {
          const it = act.findItem(c.item)
          if (it) await bot.equip(it, c.item === 'shield' ? 'off-hand' : /helmet/.test(c.item) ? 'head' : /chestplate/.test(c.item) ? 'torso' : /leggings/.test(c.item) ? 'legs' : 'feet').catch(() => {})
        }
      }
      if (bot.food < 18) await act.eat(sig, {}).catch(() => {})
      baseline = job.cp.before = act.carriedInventory() // rzeczy ze skrzyń to nie odzyskane rzeczy
      ctx.store.mark('zadania')
    }
    let failure = 'nie znalazłem swoich rzeczy'
    const total = counts.reduce((sum, [, count]) => sum + count, 0)
    for (let attempt = job.cp.attempts || 0; attempt < 4 && remaining() > 0 && missing().size; attempt++) {
      U.check(sig)
      ctx.brain.step(`po rzeczy: podejście ${attempt + 1} (zostało ${Math.ceil(remaining() / 1000)} s)`)
      const approach = await move.goto(sig, p, 8, { maxMs: Math.min(30000, remaining()) })
      if (remaining() <= 0) break
      if (!approach.ok && bot.entity.position.distanceTo(p) > 9) {
        failure = 'nie dochodzę do miejsca śmierci (' + approach.why + ')'
      } else {
        const foes = foesNear(p, 9)
        if (!safeToCollect() || (foes.length && (!combat.canTake(foes.length) || foes.some(combat.creeperPrimed)))) {
          failure = bot.health <= 6 ? 'mam za mało życia, żeby bezpiecznie wrócić' :
            move.danger(bot.entity.position) ? 'niebezpieczne bloki na drodze do rzeczy' : 'potwory nadal pilnują miejsca śmierci'
          const near = () => foesNear(bot.entity.position, 9)
          if (near().length) await move.retreatFromGroup(sig, near)
        } else {
          const wanted = missing()
          const picked = await act.pickup(sig, {
            near: pos, radius: 8, settle: attempt ? 0 : 650, retry: true,
            maxMs: Math.min(14000, remaining()), strictTime: true, safe: safeToCollect,
            accept: item => wanted.has(item.name)
          })
          if (picked.full) { failure = 'nie mam miejsca w ekwipunku'; break }
          if (!picked.left && safeToCollect()) break
        }
      }
      job.cp.attempts = attempt + 1
      ctx.store.mark('zadania')
      if (remaining() > 1200) await U.wait(sig, 1200)
    }
    const left = [...missing().values()].reduce((sum, count) => sum + count, 0)
    const recovered = total - left
    if (recovered > 0) return { ok: true, recovered, left, say: `Odzyskałem ${recovered}/${total} szt. ekwipunku.` }
    return { ok: false, why: remaining() <= 0 ? 'minął czas na powrót po rzeczy' : failure }
  }
}

module.exports = { JOBS: J, PRIM, validPlanStep, PL_WOOD, chopTree, pickTree }

// ---------- FARMA PSZENICY: pole przy wodzie, zbiór dojrzałej i ponowne sadzenie, nasiona z trawy ----------
J.farm = {
  label: (a) => a.harvest ? 'zbieram pszenicę z pola' : 'robię i obsiewam pole',
  run: async (ctx, job, sig) => {
    const { bot, act, world, store } = ctx
    const P = world.places()
    const center = job.args.pos ? U.v(job.args.pos) : P.farm ? U.v(P.farm) : (world.base() || bot.entity.position)
    if (bot.entity.position.distanceTo(center) > 24) await ctx.move.goto(sig, center, 4)
    const water = bot.findBlock({ matching: bot.registry.blocksByName.water?.id ?? -1, maxDistance: 20, point: center })
    if (!water && !job.args.harvest) return { ok: false, why: 'nie widzę wody w pobliżu — pole musi być przy wodzie' }
    if (!P.farm) { P.farm = U.arr(water.position); store.mark('miejsca') }
    const W = water ? water.position : center
    const F = U.v(P.farm)
    const near = (p, r) => Math.abs(p.x - W.x) <= r && Math.abs(p.z - W.z) <= r && Math.abs(p.y - W.y) <= 1
    let harvested = 0, planted = 0, tilled = 0
    // 1) całe pole (do 14 bloków od pola): zbiór dojrzałej (age 7) + sadzenie od razu; puste grządki obsiewa
    const onField = (p) => p.distanceTo(F) <= 14
    for (const p of bot.findBlocks({ matching: bot.registry.blocksByName.wheat?.id ?? -1, useExtraInfo: b => b.getProperties().age === 7, maxDistance: 20, count: 300, point: F }).filter(onField).sort((a, b) => a.distanceTo(bot.entity.position) - b.distanceTo(bot.entity.position))) {
      U.check(sig)
      const r = await act.dig(sig, { pos: U.arr(p), collect: false }, job); if (r.ok) harvested++
      if (act.count('wheat_seeds')) { const r2 = await act.place(sig, { pos: U.arr(p), item: 'wheat_seeds', tag: 'pole' }, job); if (r2.ok) planted++ }
      if (harvested % 8 === 0) await act.pickup(sig, { near: U.arr(p), radius: 8, maxMs: 6000 })
    }
    for (const p of bot.findBlocks({ matching: bot.registry.blocksByName.farmland?.id ?? -1, maxDistance: 20, count: 300, point: F }).filter(onField)) {
      U.check(sig); if (!act.count('wheat_seeds')) break
      const u = bot.blockAt(p.offset(0, 1, 0)); if (!u || u.name !== 'air') continue
      const r2 = await act.place(sig, { pos: U.arr(p.offset(0, 1, 0)), item: 'wheat_seeds', tag: 'pole' }, job); if (r2.ok) planted++
    }
    await act.pickup(sig, { near: U.arr(F), radius: 14, maxMs: 15000 })
    if (!job.args.harvest) {
      // 2) nasiona: z trawy w okolicy, gdy mało
      if (act.count('wheat_seeds') < 8) {
        for (const p of bot.findBlocks({ matching: (b) => /^(short_grass|tall_grass)$/.test(b.name), maxDistance: 24, count: 40 })) {
          U.check(sig); if (act.count('wheat_seeds') >= 24) break
          await act.dig(sig, { pos: U.arr(p), collect: true }, job)
        }
      }
      // 3) motyka
      if (!act.findItem(/_hoe$/)) {
        if (act.count(/_planks$/) < 4) { const lg = act.findItem(/_log$|_stem$/); if (lg) await act.craft(sig, { item: lg.name.replace(/^stripped_/, '').replace(/_(log|stem)$/, '_planks'), count: 4 }, job) }
        if (act.count('stick') < 2) await act.craft(sig, { item: 'stick', count: 4 }, job)
        await act.craft(sig, { item: act.count('cobblestone') >= 2 ? 'stone_hoe' : 'wooden_hoe', count: 1 }, job)
      }
      const hoe = act.findItem(/_hoe$/)
      // 4) orka i sadzenie w zasięgu wody (4 bloki)
      const spots = bot.findBlocks({ matching: (b) => /^(grass_block|dirt|farmland)$/.test(b.name), maxDistance: 8, count: 120, point: W })
        .filter(p => near(p, 4) && p.y === W.y && !world.isProtected(p, 'dirt'))
        .sort((a, b) => a.distanceTo(W) - b.distanceTo(W)).slice(0, job.args.size || 40)
      for (const p of spots) {
        U.check(sig)
        if (!act.count('wheat_seeds')) break
        const up = bot.blockAt(p.offset(0, 1, 0)); if (!up || !/^(air|short_grass|tall_grass)$/.test(up.name)) continue
        if (up.name !== 'air') await act.dig(sig, { pos: U.arr(up.position), collect: true }, job)
        let b = bot.blockAt(p)
        if (b.name !== 'farmland') { if (!hoe) break; const r = await act.use(sig, { item: hoe.name, pos: U.arr(p) }, job); b = bot.blockAt(p); if (b && b.name === 'farmland') tilled++; else continue }
        const r2 = await act.place(sig, { pos: U.arr(p.offset(0, 1, 0)), item: 'wheat_seeds', tag: 'pole' }, job); if (r2.ok) planted++
      }
      if (!hoe && !planted && !harvested) return { ok: false, why: 'nie mam motyki ani z czego jej zrobić (deski + patyki)' }
    }
    return { ok: true, say: `Pole przy ${U.fmt(W)}: zebrane ${harvested}, zaorane ${tilled}, zasiane ${planted}.` }
  }
}

// ---------- ODKŁADANIE do skrzyni + POWIĘKSZANIE MAGAZYNU (problem → rozwiązanie) ----------
// Sposoby po kolei: skrzynie w bazie z wolnym miejscem → nowa skrzynia obok (z desek) → deski z kłód → zebrać drewno → zgłosić problem.
J.deposit = {
  label: () => 'odkładam rzeczy do magazynu',
  run: async (ctx, job, sig) => {
    const { world, act, bot } = ctx
    const base = world.base() || bot.entity.position
    const keep = /_(sword|pickaxe|axe|shovel|hoe|helmet|chestplate|leggings|boots)$|^(shield|torch|bread|cooked_\w+|baked_potato|golden_\w+|wheat_seeds)$|_bed$/
    const re = new RegExp('^(?!.*(' + keep.source + ')).*$')
    const left = () => bot.inventory.items().filter(i => re.test(i.name)).length
    const tried = []; let put = 0
    const chests = () => world.findKnown(/^(chest|barrel)$/, { near: base, n: 8 }).filter(c => U.v(c.pos).distanceTo(base) < 24)
    for (const ch of chests()) { U.check(sig); if (!left()) break; const r = await act.put(sig, { pos: ch.pos, item: re }, job); if (r.ok) put += r.put; else tried.push(ch.pos.join(' ') + ': ' + r.why) }
    // brak miejsca → powiększ magazyn
    for (let n = 0; left() > 2 && n < 3; n++) {
      U.check(sig)
      if (!act.count('chest')) {
        if (act.count(/_planks$/) < 8) { const lg = act.findItem(/_log$|_stem$/); if (lg) await act.craft(sig, { item: lg.name.replace(/^stripped_/, '').replace(/_(log|stem)$/, '_planks'), count: 8 }, job) }
        if (act.count(/_planks$/) < 8) { tried.push('brak desek → zbieram drewno'); const sub = { kind: 'collect', args: { count: 3 }, cp: {}, grants: {}, label: 'drewno na skrzynię' }; const r = await ctx.JOBS.collect.run(ctx, sub, sig); if (!r.ok) { tried.push('drewno: ' + r.why); break } continue }
        const r = await act.craft(sig, { item: 'chest', count: 1 }, job); if (!r.ok) { tried.push('skrzynia: ' + r.why); break }
      }
      // nowa skrzynia obok istniejącej (najlepiej w domu), inaczej przy bazie
      const old = chests()[0]; const at = old ? U.v(old.pos) : U.v(base)
      let spot = null
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [0, 2], [-2, 0], [0, -2]]) {
        const p = at.offset(dx, old ? 0 : 1, dz); const b = bot.blockAt(p), u = bot.blockAt(p.offset(0, -1, 0)), h = bot.blockAt(p.offset(0, 1, 0))
        if (b && u && h && b.name === 'air' && u.boundingBox === 'block' && h.name === 'air' && !(world.buildingAt(p, 0) || {}).doors?.some(d => Math.abs(d[0] - p.x) + Math.abs(d[2] - p.z) <= 1)) { spot = p; break }
      }
      if (!spot) { tried.push('nie ma miejsca na nową skrzynię'); break }
      const r = await act.place(sig, { pos: U.arr(spot), item: 'chest', tag: 'magazyn' }, Object.assign({}, job, { grants: { build: true } }))
      if (!r.ok) { tried.push('nowa skrzynia: ' + r.why); break }
      const r2 = await act.put(sig, { pos: U.arr(spot), item: re }, job); if (r2.ok) put += r2.put
      ctx.chat.say('Magazyn był pełny — dostawiłem skrzynię (' + U.fmt(spot) + ').')
    }
    if (left() > 2) return { ok: false, why: 'nie zmieściłem wszystkiego (' + tried.slice(-3).join('; ') + ')', tried }
    return { ok: true, say: put ? `Odłożyłem ${put} rzeczy do magazynu.` : null }
  }
}
