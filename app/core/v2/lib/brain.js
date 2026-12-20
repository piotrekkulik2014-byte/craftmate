// JEDEN MÓZG DECYZJI. Priorytety: INSTYNKT (lawa, tonięcie, wrogowie, mało HP — co tick) → POLECENIA/ZADANIA (stos:
// najnowsze polecenie na górze) → RUTYNA (pilnuje bazy, śpi w nocy, je, trzyma się blisko Piotrka).
// Zadanie pierwszoplanowe koordynuje akcje. W Alfie zgodne akcje mogą pracować równolegle.
// Zawsze jest jeden stan: co robię, po co i dla kogo (+ bieżący krok). Zadania mają id; przerwane wracają same,
// a gotowe / anulowane NIGDY nie wracają.
'use strict'
const { AsyncLocalStorage } = require('async_hooks')
const U = require('./util')

const OPEN = new Set(['czeka', 'trwa', 'wstrzymane'])
const TERMINAL = new Set(['gotowe', 'nieudane', 'anulowane'])

const BODY = ['legs', 'head', 'hands']

function createChannels () {
  const owners = new Map()
  const scope = new AsyncLocalStorage()
  let stopped = false

  const blocked = (lanes, parent) => lanes.map(lane => owners.get(lane))
    .filter(lease => lease && !parent.includes(lease))

  function tryRun (lanes, label, sig, action) {
    U.check(sig)
    if (stopped) throw new U.Abort('harmonogram zatrzymany')
    const parent = scope.getStore() || []
    if (blocked(lanes, parent).length) return null
    const leased = lanes.filter(lane => !owners.has(lane))
    let release
    const lease = { label, done: new Promise(resolve => { release = resolve }), activity: new Map() }
    for (const lane of leased) owners.set(lane, lease)
    return scope.run([...parent, lease], async () => {
      try {
        U.check(sig)
        return await action()
      } finally {
        for (const lane of leased) owners.delete(lane)
        release()
      }
    })
  }

  return {
    tryRun,
    async run (lanes, label, sig, action) {
      while (true) {
        const execution = tryRun(lanes, label, sig, action)
        if (execution) return execution
        const blockers = blocked(lanes, scope.getStore() || [])
        await Promise.race([...blockers.map(lease => lease.done), U.wait(sig, 50)])
      }
    },
    // Bezpieczny odcinek drogi przekazuje ręce tylko swojej akcji pobocznej.
    async duringWalk (label, sig, action) {
      const lease = owners.get('hands')
      if (!lease || !(scope.getStore() || []).includes(lease)) return this.run(['hands'], label, sig, action)
      U.check(sig)
      lease.activity.set('hands', label)
      try { return await action() } finally { lease.activity.delete('hands') }
    },
    status () {
      return Object.fromEntries([...owners].map(([lane, lease]) => [lane, lease.activity.get(lane) || lease.label]))
    },
    active () { return owners.size > 0 },
    stop () { stopped = true }
  }
}

function createBrain (ctx) {
  const { bot, world, move, store, chat } = ctx
  const S = store.get('zadania', () => ({ jobs: [], hist: [], nextId: 1 }))
  // po restarcie: to, co trwało, jest wstrzymane (wznowi się samo)
  for (const j of S.jobs) if (j.status === 'trwa') j.status = 'wstrzymane'
  // 3.3: polecenia chwili (czekaj, chodź, za mną) nie wracają po restarcie – nadzór: bot z 1 HP stał w starym „czekam tutaj”
  S.jobs = S.jobs.filter(j => !(j.status === 'wstrzymane' && /^(wait|come|follow)$/.test(j.kind)))
  const save = () => store.mark('zadania')
  const B = { cur: null, lastFail: null, stepText: null, stepT: 0, lastFailSay: {} }
  // komunikaty o stanie (przed / w trakcie / po zadaniu) – ustawienie „Zachowanie → meldunki”, domyślnie włączone
  const statusOn = () => { try { const st = ctx.settings && ctx.settings(); return !(st && st.behavior && st.behavior.statusMessages === false) } catch (e) { return true } }
  const QUIET_KINDS = /^(follow|wait|come|eat|sleep|cleanup|shelter|prim)$/
  B.statusOn = statusOn
  /** Zapis postępu od razu na dysk (ważne zadania: budowa – po kilku blokach, żeby po wyrzuceniu/restarcie nic nie zginęło). */
  B.checkpoint = () => { save(); try { store.flush() } catch (e) {} }
  let JOBS = ctx.JOBS
  B.setJobs = (J) => { JOBS = J }

  // ---------- stan (prawda o sobie) ----------
  B.step = (t) => { B.stepText = t; B.stepT = Date.now() }
  B.describe = () => {
    const parts = []
    const e = bot.entity
    if (bot.isSleeping) parts.push('leżę w łóżku')
    else if (e && e.isInWater) parts.push('pływam')
    else if (bot.pathfinder.isMoving()) parts.push('idę')
    else parts.push('stoję')
    const c = B.cur
    if (c && c.type === 'reflex') parts.push(c.label)
    else if (c && c.type === 'job') {
      const j = c.job
      parts.push(j.label + (j.progress ? ` (${j.progress})` : '') + (j.for && j.for !== 'ja' ? ` — dla ${j.for}` : '') + (j.why ? `, bo ${j.why}` : ''))
      if (B.stepText && Date.now() - B.stepT < 20000) parts.push('teraz: ' + B.stepText)
    } else parts.push(routineText())
    if (move.handsBusy === 'eat') parts.push('jem w marszu')
    if (move.handsBusy === 'shield') parts.push('osłaniam się tarczą')
    const held = bot.heldItem ? bot.heldItem.name : null
    if (held) parts.push('w ręce: ' + held)
    const paused = S.jobs.filter(j => j.status === 'wstrzymane' && (!c || c.job !== j))
    if (paused.length) parts.push('wstrzymane: ' + paused.map(j => j.label).join(', '))
    const asking = S.jobs.find(j => j.status === 'pyta'); if (asking) parts.push('czekam na odpowiedź: ' + asking.question)
    return parts.join('; ')
  }
  B.brief = () => ({
    doing: B.cur ? (B.cur.type === 'job' ? B.cur.job.label : B.cur.type === 'reflex' ? B.cur.label : routineText()) : 'nic',
    job: B.cur && B.cur.job ? { id: B.cur.job.id, kind: B.cur.job.kind, for: B.cur.job.for, by: B.cur.job.by, progress: B.cur.job.progress } : null,
    // 3.5: krok tylko świeży i tylko w trakcie zadania (po końcu zadania panel pokazywał „nic” + stary krok)
    step: B.cur && B.cur.type === 'job' && B.stepText && Date.now() - B.stepT < 20000 ? B.stepText : null,
    paused: S.jobs.filter(j => j.status === 'wstrzymane' && (!B.cur || B.cur.job !== j)).map(j => j.label),
    queue: S.jobs.filter(j => OPEN.has(j.status) || j.status === 'pyta').map(j => ({ id: j.id, label: j.label, status: j.status })),
    last_fail: B.lastFail, text: B.describe(),
    ...(U.flag('channels29') && ctx.channels ? { channels: { chat: ctx.chat.activity?.() || null, ...ctx.channels.status() } } : {})
  })
  let routineState = 'pilnuję bazy'
  const routineText = () => routineState

  // ---------- zadania ----------
  /** Dodaj zadanie na górę stosu (wyprzedza bieżące; bieżące wróci po nim). */
  B.add = (kind, args, meta) => {
    meta = meta || {}
    if (!JOBS[kind]) throw new Error('nieznane zadanie: ' + kind)
    // tryby otwarte (chodź/czekaj) zastępują się nawzajem, nie piętrzą
    if (JOBS[kind].open) for (const j of S.jobs) if (OPEN.has(j.status) && JOBS[j.kind] && JOBS[j.kind].open) endJob(j, 'anulowane', 'zastąpione')
    const job = {
      id: S.nextId++, kind, args: args || {}, label: meta.label || JOBS[kind].label(args || {}), why: meta.why || null,
      for: meta.for || U.owner(), by: meta.by || 'bot', grants: meta.grants || {}, status: 'czeka', t: Date.now(), cp: {}
    }
    S.jobs.push(job); save()
    U.emit('job_added', { id: job.id, kind, label: job.label, by: job.by, for: job.for, args: kind === 'plan' ? undefined : job.args })
    kick()
    return job
  }
  B.get = (id) => S.jobs.find(j => j.id === id) || S.hist.find(j => j.id === id) || null
  B.jobs = () => S.jobs
  B.history = (n) => S.hist.slice(-(n || 10))
  B.top = () => { for (let i = S.jobs.length - 1; i >= 0; i--) if (OPEN.has(S.jobs[i].status)) return S.jobs[i]; return null }
  B.has = (pred) => S.jobs.some(j => OPEN.has(j.status) && pred(j))

  function endJob (job, status, why, res) {
    if (TERMINAL.has(job.status)) return
    job.status = status; job.end = Date.now(); if (why) job.result = why
    S.jobs = S.jobs.filter(j => j !== job)
    S.hist.push({ id: job.id, kind: job.kind, label: job.label, status, why: why || null, by: job.by, t: job.t, end: job.end })
    if (S.hist.length > 80) S.hist.splice(0, S.hist.length - 80)
    save()
    // UCZENIE W GRZE: plan z prostych czynności, który się udał, zostaje jako umiejętność (cel → kroki). Model dostaje je
    // potem jako gotowe przykłady, więc z każdą udaną rzeczą bot robi podobne szybciej i pewniej. Max 60, najczęstsze zostają.
    if (status === 'gotowe' && job.kind === 'plan' && job.by !== 'bot' && Array.isArray(job.args?.steps) && job.args.goal) {
      try {
        const K = store.get('umiejetnosci', () => ({ list: [] }))
        const key = String(job.args.goal).toLowerCase().replace(/[^\p{L}\d ]/gu, '').trim().slice(0, 80)
        const old = K.list.find(x => x.key === key)
        if (old) { old.uses = (old.uses || 1) + 1; old.t = Date.now(); old.steps = job.args.steps.slice(0, 24) } else K.list.push({ key, goal: String(job.args.goal).slice(0, 120), steps: job.args.steps.slice(0, 24), at: bot.entity ? U.arr(bot.entity.position) : null, uses: 1, t: Date.now() })
        if (K.list.length > 60) { K.list.sort((a, b) => (b.uses - a.uses) || (b.t - a.t)); K.list.length = 60 }
        store.mark('umiejetnosci')
      } catch (e) { U.log('umiejętności: ' + e.message) }
    }
    if (status !== 'anulowane' || job.kind === 'build') { try { ctx.afterJob && ctx.afterJob(job, status) } catch (e) { U.log('afterJob: ' + e.message) } }
    U.emit('job_done', { id: job.id, kind: job.kind, label: job.label, status, ok: status === 'gotowe', why: why || null, by: job.by, result: res ? strip(res) : undefined })
    if (B.cur && B.cur.job === job && !B.cur.done) { B.cur.sig.abort(status); move.stop() }
  }
  const strip = (r) => { try { const o = Object.assign({}, r); delete o.window; return JSON.parse(JSON.stringify(o)) } catch (e) { return null } }
  /** Anuluj zadanie (id), kilka (predykat) albo wszystko ('all'). Anulowane nigdy nie wraca. */
  B.cancel = (sel, why) => {
    const list = S.jobs.filter(j => (OPEN.has(j.status) || j.status === 'pyta') && (sel === 'all' || j.id === sel || (typeof sel === 'function' && sel(j))))
    for (const j of list) endJob(j, 'anulowane', why || 'polecenie')
    kick()
    return list.map(j => j.label)
  }
  /** Zapytaj „na pewno?” — zadanie czeka (inne mogą iść), aż Piotrek odpowie. */
  // o.kind: o co pytam (wynik trafia do job.answers[kind] = true/false); o.onNo: 'continue' = przy „nie” zadanie idzie dalej
  // bez tej rzeczy (np. bez akacji), inaczej „nie” kończy zadanie; o.noSay: co powiedzieć po „nie”
  B.ask = (job, question, o) => {
    job.status = 'pyta'; job.question = question; job.askT = Date.now(); job.asking = o && o.kind ? { kind: o.kind, onNo: o.onNo || 'cancel', noSay: o.noSay || null } : null; save()
    chat.say(question, { to: job.for })
    U.emit('confirm_needed', { id: job.id, label: job.label, question })
    throw new U.Abort('czekam na potwierdzenie')
  }
  B.pendingQuestion = () => S.jobs.find(j => j.status === 'pyta') || null
  // 3.4.1 (#41): „tak/nie” liczy się tylko od właściciela albo gracza, dla którego jest zadanie – nie od dowolnego gracza
  B.answer = (yes, who) => {
    const j = B.pendingQuestion(); if (!j) return null
    if (who && !U.isOwner(who) && String(who).toLowerCase() !== String(j.for || '').toLowerCase()) return null
    const k = j.asking
    if (k) { j.answers = Object.assign({}, j.answers, { [k.kind]: !!yes }); j.asking = null } // pytanie z rodzajem – nie rusza „confirmed” (ono zdejmuje ochronę budowli)
    if (yes) { if (!k) j.confirmed = true; j.status = 'czeka'; save(); kick(); return j }
    if (k && k.onNo === 'continue') { j.status = 'czeka'; save(); kick(); j.noSay = k.noSay; return j }
    endJob(j, 'anulowane', 'brak potwierdzenia'); j.noSay = k && k.noSay; return j
  }

  // ---------- zadanie pierwszoplanowe i wyprzedzające odruchy ----------
  let switching = false
  let stopped = false
  let pendingReflex = null
  const instinct = ctx.instinct
  let kickT = null
  const kick = () => { if (stopped) return; clearTimeout(kickT); kickT = setTimeout(() => tick().catch(e => U.log('brain: ' + (e.stack || e.message))), 0) }
  function tick () { return ctx.prof ? ctx.prof.measure('Mózg', decide) : decide() }
  async function decide () {
    if (stopped || switching || !bot.entity || bot.isAlive === false) return
    // potwierdzenia, które wiszą za długo
    for (const j of S.jobs) if (j.status === 'pyta' && Date.now() - j.askT > 180000) { endJob(j, 'anulowane', 'brak odpowiedzi na pytanie'); chat.say('Nie dostałem odpowiedzi — nie robię: ' + j.label + '.', { to: j.for }) }
    let want = null
    const currentReflex = instinct && (ctx.prof ? ctx.prof.measure('Instynkt', () => instinct.check(B.cur)) : instinct.check(B.cur))
    const r = currentReflex?.urgent ? currentReflex : pendingReflex || currentReflex
    if (r) want = { type: 'reflex', key: 'r:' + r.kind, label: r.label, run: r.run, kind: r.kind }
    else {
      const sj = ctx.needs && ctx.needs(B.top())
      if (sj) B.add(sj.kind, sj.args, sj.meta)
      const j = B.top()
      want = j ? { type: 'job', key: 'j:' + j.id, job: j } : { type: 'routine', key: 'routine' }
    }
    const c = B.cur
    if (c && !c.done) {
      if (c.key === want.key) return
      if (c.type === 'reflex' && want.type !== 'reflex') return // odruch kończy się sam (krótki)
      if (c.type === 'reflex' && want.type === 'reflex' && !r.urgent) return
      if (U.flag('channels29') || ctx.channels?.active()) {
        if (want.type === 'reflex') pendingReflex = r
        if (c.job) c.job.pausedBy = want.type === 'job' ? want.job.by : want.type
        if (!c.sig.aborted) {
          c.sig.abort(want.type === 'reflex' ? 'odruch: ' + want.label : 'coś ważniejszego')
          move.stop()
        }
        // Zakończenie akcji budzi wykonawcę. Do tego czasu nadal oceniamy nowe zagrożenia.
        return
      }
    }
    switching = true
    try {
      if (c && !c.done) {
        c.sig.abort(want.type === 'reflex' ? 'odruch: ' + want.label : 'coś ważniejszego')
        move.stop()
        await Promise.race([c.promise, U.sleep(4000)])
        if (stopped) return
        if (c.job && OPEN.has(c.job.status)) { c.job.status = 'wstrzymane'; c.job.pausedBy = want.type === 'job' ? want.job.by : want.type; save() }
      }
      pendingReflex = null
      start(want)
    } finally { switching = false }
  }
  // Rozwiąż brakujący warunek pod tym samym zadaniem. Punkt kontrolny pozostaje na nieudanym kroku.
  async function runJob (j, sig) {
    const run = JOBS[j.kind].run
    while (true) {
      const result = await run(ctx, j, sig)
      U.check(sig)
      if (!U.flag('goals29') || !result || result.ok !== false || !result.blocked || result.loop || result.protected) return result
      const { blocked } = result
      const step = result.step ?? null
      if (j.cp.goals?.step !== step) j.cp.goals = { step, tried: [] }
      const tried = j.cp.goals.tried
      const key = JSON.stringify(blocked)
      if (tried.includes(key) || tried.length >= 3) return { ...result, why: result.why + ' (wyczerpałem próby rozwiązania)' }
      const recovery = await solveGoal(blocked, j, sig)
      U.check(sig)
      if (!recovery.ok) return { ...result, why: result.why + ' — ' + recovery.why }
      tried.push(key)
      B.checkpoint()
    }
  }

  const validPos = pos => Array.isArray(pos) && pos.length === 3 && pos.every(n => Number.isSafeInteger(n) && Math.abs(n) <= 30000000)

  async function solveGoal (blocked, j, sig) {
    const { act, bot } = ctx
    // Podcel nie przejmuje zgód na kopanie, stawianie komendami ani niszczenie budowli.
    const sub = { kind: 'recovery', by: 'bot', for: j.for, grants: {}, t: j.t }
    if (blocked.kind === 'item' || blocked.kind === 'tool') {
      const items = (blocked.kind === 'tool' ? (blocked.items || []) : [blocked.item])
        .filter(n => typeof n === 'string' && Object.hasOwn(bot.registry.itemsByName, n))
      const count = blocked.count ?? 1
      if (!items.length || !Number.isInteger(count) || count < 1 || count > 256) return { ok: false, why: 'brak dostępnego podcelu materiałowego' }
      let why = 'nie udało się zdobyć przedmiotu'
      for (const item of items) {
        U.check(sig)
        if (act.count(item) >= count) return { ok: true }
        B.step('zdobywam ' + item + ' przed wznowieniem')
        const r = await act.obtain(sig, { item, count }, sub)
        if (act.count(item) >= count) return { ok: true }
        if (r.why) why = r.why
      }
      return { ok: false, why }
    }
    if (blocked.kind === 'reach') return act.reachFromSide(sig, blocked.pos)
    if (blocked.kind === 'route' && validPos(blocked.pos)) {
      B.step('szukam innego dojścia')
      return act.reachFromSide(sig, blocked.pos, blocked.range)
    }
    if (blocked.kind === 'fuel') {
      const count = blocked.count
      if (!Number.isInteger(count) || count < 1 || count > 64) return { ok: false, why: 'nieznana ilość paliwa' }
      B.step('zdobywam paliwo do pieca')
      for (const item of ['coal', 'charcoal', 'oak_planks']) {
        const r = await act.obtain(sig, { item, count: item === 'oak_planks' ? count * 6 : count }, sub)
        if (r.ok) return r
      }
      return { ok: false, why: 'nie znalazłem paliwa' }
    }
    if (blocked.kind === 'support' && validPos(blocked.pos)) {
      const pos = U.v(blocked.pos).offset(0, -1, 0)
      const block = bot.blockAt(pos)
      const floor = bot.blockAt(pos.offset(0, -1, 0))
      if (!block || !/^(air|cave_air|void_air)$/.test(block.name) || floor?.boundingBox !== 'block' || world.isProtected(pos)) {
        return { ok: false, why: 'brak bezpiecznego miejsca na podparcie' }
      }
      const material = act.findItem('SCAFFOLD')
      if (!material) return { ok: false, why: 'brak bloku na podparcie' }
      B.step('stawiam podparcie')
      return act.place(sig, { pos: U.arr(pos), item: material.name, tag: 'podparcie' }, sub)
    }
    if (blocked.kind === 'food' && j.kind !== 'eat') return JOBS.eat.run(ctx, { ...sub, args: {}, cp: {} }, sig)
    return { ok: false, why: 'nie umiem sam spełnić tego warunku' }
  }

  function body (label, sig, action) {
    return U.flag('channels29') && ctx.channels ? ctx.channels.run(BODY, label, sig, action) : action()
  }

  function start (w) {
    const sig = U.signal()
    const cur = Object.assign({ sig, t: Date.now(), done: false }, w)
    B.cur = cur; B.stepText = null
    let p
    if (w.type === 'job') {
      const j = w.job
      if (j.status !== 'trwa') {
        // „Wracam do…” tylko po przerwie od polecenia Piotrka — nie po każdej walce, jedzeniu czy śnie (bez spamu)
        const resumed = j.status === 'wstrzymane'; const by = j.pausedBy; j.status = 'trwa'; j.pausedBy = null
        if (resumed && j.by !== 'sonnet' && j.by !== 'bot' && !JOBS[j.kind].open && (by === 'bot-local' || by === 'sonnet')) chat.say('Wracam do: ' + j.label + '.', { to: j.for })
        // STATUS (2.7): zadanie od AI – od razu widać, że ruszyło (polecenia z czatu mają już swoją odpowiedź)
        if (!resumed && !j.startT && j.by === 'sonnet' && statusOn() && !QUIET_KINDS.test(j.kind)) chat.say('▶ Zaczynam: ' + j.label + '.', { to: j.for })
        if (!j.startT) j.startT = Date.now()
        save()
      }
      p = Promise.resolve().then(async () => {
        if (bot.isSleeping && j.kind !== 'sleep') await body('wstaję', sig, () => bot.wake().catch(() => {}))
        if (j.kind === 'plan' || j.kind === 'prim' || j.kind === 'wait') return runJob(j, sig)
        return body(j.label, sig, () => runJob(j, sig))
      })
    } else if (w.type === 'reflex') {
      const shot = /lawa|tonę|uciekam|creeper/.test(w.kind) && ctx.photo ? ctx.photo(w.kind) : null
      U.emit('reflex', { kind: w.kind, label: w.label, hp: Math.round(bot.health), pos: U.arr(bot.entity.position), job: B.top() ? B.top().label : null, photo: shot })
      p = Promise.resolve().then(() => body(w.label, sig, () => w.run(sig)))
    } else p = routine(sig)
    cur.promise = p.then((res) => done(cur, res, null), (err) => done(cur, null, err))
  }
  function done (cur, res, err) {
    cur.done = true
    if (B.cur === cur) B.stepText = null // 3.5: status nie pokazuje kroku zadania, które już się skończyło
    if (!stopped && B.cur === cur) move.stop()
    const j = cur.job
    if (j && !TERMINAL.has(j.status)) {
      if (err && err.abort) { if (j.status === 'trwa') j.status = 'wstrzymane'; save() } else if (err) {
        U.log('zadanie ' + j.label + ' — błąd: ' + (err.stack || err.message))
        failJob(j, 'błąd: ' + err.message)
      } else if (res && res.ok === false) failJob(j, res.why || 'nie wyszło', res)
      else if (res && res.keep) { j.status = 'wstrzymane'; save() } else {
        endJob(j, 'gotowe', null, res)
        if (j.by !== 'sonnet' && res && res.say) chat.say(res.say, { to: j.for })
        else if (j.by === 'sonnet' && statusOn() && !QUIET_KINDS.test(j.kind)) chat.say('✅ Gotowe: ' + j.label + (res && res.say ? ' – ' + res.say : '.'), { to: j.for }) // STATUS: koniec
      }
    }
    if (B.cur === cur) B.cur = null
    kick()
  }
  function failJob (j, why, res) {
    B.lastFail = { label: j.label, why, t: Date.now() }
    // lekcja na przyszłość (bez przerwań i anulowań): ta sama porażka liczona razem, max 30 ostatnich
    if (why && !/przerw|anulow|stop od|wyłączam/.test(why)) {
      const L = store.get('lekcje', () => ({ list: [] })); const key = j.kind + '|' + String(why).slice(0, 80)
      const old = L.list.find(x => x.key === key)
      if (old) { old.n = (old.n || 1) + 1; old.t = Date.now(); L.list.splice(L.list.indexOf(old), 1); L.list.push(old) } else L.list.push({ key, what: j.label, why: String(why).slice(0, 160), n: 1, t: Date.now() })
      if (L.list.length > 30) L.list.splice(0, L.list.length - 30)
      store.mark('lekcje')
    }
    endJob(j, 'nieudane', why, res)
    // zadania, które bot zaczął sam (sen, jedzenie): mów o porażce najwyżej raz na 5 min, żeby nie spamować
    const quiet = j.by === 'bot' && Date.now() - (B.lastFailSay[j.kind] || 0) < 300000
    if (j.by !== 'sonnet' && !quiet) { chat.say(`Nie wyszło: ${j.label} — ${why}.`, { to: j.for }); if (j.by === 'bot') B.lastFailSay[j.kind] = Date.now() }
    else if (j.by === 'sonnet' && statusOn() && !QUIET_KINDS.test(j.kind)) chat.say(`❌ Nie wyszło: ${j.label} — ${why}. Myślę, jak inaczej.`, { to: j.for }) // STATUS: porażka też widać
    // do przemyślenia: Sonnet dostaje problem z sytuacją i może zaproponować inny sposób
    U.emit('think', { problem: j.label + ': ' + why, job: { id: j.id, kind: j.kind, args: j.args, by: j.by, for: j.for }, tried: res && res.tried, situation: ctx.situation() })
  }

  // ---------- rutyna (gdy nie ma zadań) ----------
  async function routine (sig) {
    let lastLook = 0
    while (true) {
      U.check(sig)
      const r = ctx.routineStep && await ctx.routineStep(sig, (t) => { routineState = t })
      if (!r) {
        if (Date.now() - lastLook > 3000) {
          lastLook = Date.now()
          const o = ctx.ownerEntity()
          if (o && o.position.distanceTo(bot.entity.position) < 16) {
            const look = () => bot.lookAt(o.position.offset(0, 1.6, 0))
            const work = U.flag('channels29') && ctx.channels ? ctx.channels.tryRun(['head'], 'patrzę na gracza', sig, look) : look()
            if (work) await work.catch(() => {})
          }
        }
        await U.wait(sig, 700)
      }
    }
  }

  // Spokojny postój bez innych istot. Nowe zadania nadal budzą mózg przez kick().
  let lastCheck = 0, lastPos
  const poll = () => {
    const e = bot.entity
    if (!e || stopped) return
    const now = Date.now()
    if (B.cur?.type === 'routine' && !B.cur.done && !pendingReflex && !S.jobs.length &&
        now - lastCheck < 950 && lastPos?.equals(e.position) && e.onGround &&
        !e.onFire && !e.isInWater && !e.isInLava && (bot.oxygenLevel ?? 20) >= 20 && bot.health >= 20 && bot.food >= 15 &&
        !bot.isSleeping && !Object.values(bot.entities).some(other => other !== e)) return
    lastCheck = now
    lastPos = e.position.clone()
    tick().catch(e => U.log('brain: ' + (e.stack || e.message)))
  }
  const wake = () => { lastCheck = 0 }
  const off = ctx.world?.onBlockChanged?.(p => {
    if (bot.entity && p.distanceTo(bot.entity.position) <= 6) wake()
  })
  const timer = setInterval(poll, 200)
  B.stop = () => {
    stopped = true
    off?.(); clearTimeout(kickT); clearInterval(timer)
    if (B.cur && !B.cur.done) { B.cur.sig.abort('wyłączam się'); move.stop() }
    ctx.channels?.stop()
  }
  B.kick = kick
  B.isBusy = () => !!(B.cur && B.cur.type !== 'routine')
  return B
}

module.exports = { createBrain, createChannels, BODY, OPEN, TERMINAL }
