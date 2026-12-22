// RDZEŃ: składa wszystkie części bota w jeden kontekst (ctx). Używany przez bot.js i testy na sucho.
'use strict'
const path = require('path')
const U = require('./util')
const { Vec3 } = U
const { createWorld } = require('./world')
const { createMove } = require('./move')
const { createPolicy } = require('./policy')
const { createActions } = require('./actions')
const { createBrain, createChannels, BODY } = require('./brain')
const { createInstinct } = require('./instinct')
const { createChat, parseChat, serverNote } = require('./chat')
const { createCommands } = require('./commands')
const { createCombat } = require('./combat')
const { JOBS, PRIM } = require('./jobs')
const { createOps } = require('./ops')
const { createHot } = require('./hot')
const { createBuildJob } = require('./build')
const { createTeach } = require('./teach')
const fs = require('fs')
const { address } = require('./address')
const KU = require('./kumple')

function createCore (bot, store, o) {
  const { CFG, flags } = o
  if (o.settings) U.useSettings(o.settings)
  const c = { bot, store, flags, CFG, BRIDGE: U.BRIDGE, exit: o.exit || (() => {}), settings: o.settings || (() => ({})), devMode: !!o.devMode }
  c.prof = require('./profile')(store)
  store.prof = c.prof
  c.channels = createChannels()
  const enableChannels = () => U.flag('channels29') || c.channels.active()
  let lastCarried = null
  // właściciel: z ustawień aplikacji; gdy pusty – pierwszy gracz, którego bot zobaczy
  c.ownerName = () => {
    let set = (c.settings().bot || {}).owner
    // 3.4.1 (#69): w ustawieniach „piotrek”, w grze „Piotrek” – bierzemy nick tak, jak go pisze gra
    if (set) { set = Object.keys(bot.players).find(n => n.toLowerCase() === set.toLowerCase()) || set; U.setOwner(set); return set }
    for (const n of Object.keys(bot.players)) if (n !== bot.username && !KU.isFriend(n)) { U.guessOwner(n); break } // 3.5: inny bot to nie właściciel
    return U.owner() === 'właściciel' ? null : U.owner()
  }
  c.ownerEntity = () => { const n = c.ownerName(); return n && bot.players[n] ? bot.players[n].entity || null : null }
  // pozycja: na żywo, a gdy jest poza zasięgiem widzenia – ostatnia znana (dawniej podawał ją mod)
  c.ownerPos = () => {
    const e = c.ownerEntity()
    if (e) { c._ownerLast = { pos: e.position.clone(), t: Date.now() }; return { pos: e.position, entity: e } }
    if (c._ownerLast && Date.now() - c._ownerLast.t < 600000) return { pos: c._ownerLast.pos, entity: null, stale: true }
    return null
  }
  // słaby = bez broni i bez zbroi albo mało życia (wtedy noc to nie czas na spacery)
  c.weak = () => {
    const inv = bot.inventory.items(); const armor = [5, 6, 7, 8].some(i => bot.inventory.slots[i])
    const weapon = inv.some(i => /_(sword|axe)$/.test(i.name))
    return (!weapon && !armor) || bot.health < 8
  }
  c.gameStage = () => gameStage(c)
  c.isNight = () => { const t = bot.time && bot.time.timeOfDay; return t != null && t > 12540 && t < 23460 }
  c.hasWeapon = () => bot.inventory.items().some(i => /_(sword|axe)$/.test(i.name))
  c.nearestEntity = (name, r) => !name ? null : Object.values(bot.entities).filter(e => e !== bot.entity && (e.name === name || e.username === name) && e.position.distanceTo(bot.entity.position) < (r || 24)).sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))[0] || null

  c.chat = createChat(bot, store, { settings: c.settings, owner: () => c.ownerName() })
  c.world = createWorld(bot, store, { ownerPos: c.ownerPos, light: ((c.settings() || {}).app || {}).extraBot === 'swarm' }) // 3.6.14: rój – migawki chunków wolniej
  c.move = createMove(bot, c.world, true)
  c.move.prof = c.prof
  const schedule = (target, method, lanes, label) => {
    const run = target[method]
    target[method] = (sig, ...args) => enableChannels()
      ? c.channels.run(typeof lanes === 'function' ? lanes(...args) : lanes, label, sig, () => run(sig, ...args))
      : run(sig, ...args)
  }
  const walking = ['legs', 'head']
  schedule(c.move, 'goto', (target, range, options) => options?.walkOnly ? walking : BODY, 'ruch')
  for (const method of ['follow', 'pf', 'clearDanger']) schedule(c.move, method, BODY, 'ruch')
  c.move.runWalkHands = (action, sig) => enableChannels()
    ? c.channels.duringWalk(action.kind, sig, () => action.run(sig))
    : action.run(sig)
  c.move.closeDoor = action => {
    if (!enableChannels()) return action()
    return c.channels.tryRun(['head', 'hands'], 'zamykam drzwi', null, action)
  }
  c.policy = createPolicy(bot, c.world)
  // walka Java (z wersji 1) — tylko obrona; mózg decyduje, kiedy
  c.combat = createCombat(bot, {
    goals: c.move.goals, log: U.log,
    getGoalKind: () => c._goalKind, setGoalKind: (k) => { c._goalKind = k },
    ownerInDanger: () => false, critsEnabled: () => true, hasWeapon: c.hasWeapon, dangerAt: (p) => c.move.danger(p),
    selfDefense: () => (c.settings().behavior || {}).selfDefense !== false,
    onPlayerHit: (name, what, ent) => onPlayerHit(c, name, what, ent),
    safeMoves: () => c.move.moves.safe,
    retreatFrom: (e) => { bot.pathfinder.setMovements(c.move.moves.safe); bot.pathfinder.setGoal(new c.move.goals.GoalInvert(new c.move.goals.GoalFollow(e, 10)), true) },
    equipGear: (item) => {
      const equip = () => bot.equip(item, 'off-hand')
      if (c.dead) return
      const work = !enableChannels() || c.combat.target ? equip() : c.channels.tryRun(['hands'], 'zakładam ochronę', null, equip)
      if (work) work.catch(() => {})
    }
  })
  // TRYB KREATYWNY: nieśmiertelny – bez odruchów walki/ucieczki/jedzenia/spania, bez zbierania; materiały z ekwipunku
  // twórczego, a z eksperymentem „komendy” (i OP) budowa /fill i podróż /tp. Jedno miejsce prawdy dla całego bota.
  c.creative = () => !!(bot.game && /creative|spectator/.test(bot.game.gameMode))
  c.act = createActions(c)
  const actionLanes = {
    look: ['head'],
    equip: ['hands'],
    drop: ['head', 'hands'],
    goto: a => a?.walkOnly === true ? walking : BODY
  }
  for (const method of PRIM) schedule(c.act, method, actionLanes[method] || BODY, method)
  schedule(c.act, 'obtain', BODY, 'zdobywam materiały')
  schedule(c.act, 'escapeUp', BODY, 'wykopuję się na powierzchnię')
  schedule(c.act, 'reachFromSide', BODY, 'szukam dojścia')
  c.move.walkHands = () => {
    const active = c.brain?.cur
    if (!U.flag('channels29') || !active || active.type === 'reflex' || c.combat.target || c.creative() ||
      bot.isSleeping || bot.currentWindow || bot.usingHeldItem || bot.entity?.isInWater) return null
    const kind = active.job?.kind
    if (/^(eat|sleep|recover)$/.test(kind)) return null
    const now = Date.now()
    const food = bot.food > 6 && bot.food <= 14 && now - (c._eatT || 0) > 30000 && c.act.walkingFood()
    if (food) return { kind: 'eat', run: sig => {
      c._eatT = Date.now()
      return c.act.eatWhileWalking(sig, food)
    } }
    // Tarcza tylko podczas podejścia na budowie, gdy wróg jest przed botem. Walka ma własny odruch.
    if (!/^(build|cave)$/.test(kind) || now - (c._shieldT || 0) < 4000 || bot.inventory.slots[45]?.name !== 'shield') return null
    const threat = c.combat.pickTarget(null, 12)
    if (!threat) return null
    const d = threat.position.minus(bot.entity.position)
    const forward = -Math.sin(bot.entity.yaw) * d.x - Math.cos(bot.entity.yaw) * d.z
    if (forward < Math.hypot(d.x, d.z) * 0.6) return null
    return { kind: 'shield', run: async sig => {
      U.check(sig)
      c._shieldT = Date.now()
      bot.activateItem(true)
      try { await U.wait(sig, 1200) } finally { bot.deactivateItem() }
    } }
  }
  c.instinct = createInstinct(c)
  c.move.fastTravel = async (T) => {
    const top = c.brain && c.brain.top && c.brain.top()
    if (!c.creative() || !U.flag('commands') || c._cmdPerm === false || !U.ownerOrder(top)) return false
    const p0 = bot.entity.position.clone()
    await c.chat.cmd(`tp @s ${T.x} ${T.y} ${T.z}`)
    const t = Date.now(); while (Date.now() - t < 2500) { await U.sleep(150); if (bot.entity.position.distanceTo(p0) > 4) { c._cmdPerm = true; return true } }
    c._cmdPerm = false; c._cmdPermT = Date.now(); return false
  }
  c.JOBS = Object.assign({}, JOBS, createBuildJob()) // ten sam obiekt dostają mózg i wtyczki
  c.brain = createBrain(c)
  c.teach = createTeach(c)
  Object.assign(c.JOBS, c.teach.jobs)
  c.commands = createCommands(c)
  c.selfTest = () => selfTest(c)
  // ZDOBYCZE: bot sam ocenia, czy warto zareagować (rzadkie/pierwsze rzeczy, bez spamu). Gdy Claude słucha — on decyduje
  // i mówi (zdarzenie `gain`); gdy nie — bot mówi krótko tylko o naprawdę rzadkich rzeczach.
  const VALUE = { diamond: 10, emerald: 8, ancient_debris: 10, netherite_scrap: 10, netherite_ingot: 10, totem_of_undying: 10, enchanted_golden_apple: 10, enchanted_book: 6, golden_apple: 5, raw_gold: 4, gold_ingot: 4, raw_iron: 2, iron_ingot: 2, lapis_lazuli: 2, redstone: 1, saddle: 5, name_tag: 5, music_disc: 6, heart_of_the_sea: 10, trident: 10, elytra: 10, nautilus_shell: 4, echo_shard: 8, ender_pearl: 4, blaze_rod: 4, nether_star: 10 }
  let lastInv = c.act.inventory(); const firstSeen = c.store.get('zdobycze', () => ({}))
  c.gainTimer = setInterval(() => {
    if (!bot.entity) return
    const inv = c.act.inventory()
    for (const [n, v] of Object.entries(inv)) {
      const d = v - (lastInv[n] || 0); const val = VALUE[n] || (/^music_disc/.test(n) ? 6 : 0)
      if (d <= 0 || !val) continue
      const first = !firstSeen[n]; firstSeen[n] = (firstSeen[n] || 0) + d; c.store.mark('zdobycze')
      const worth = val >= 8 || (first && val >= 2) || d * val >= 12
      if (!worth || Date.now() - (c._gainT || 0) < 90000) continue
      c._gainT = Date.now()
      U.emit('gain', { item: n, count: d, total: v, first, value: val, state: c.brain.brief().doing })
      if (!c.chat.aiListening() && val >= 8) c.chat.say(`O, mam ${d}× ${n}!` + (first ? ' Pierwszy raz!' : ''))
    }
    lastInv = inv
  }, 2000)
  // PODNIESIONE RZECZY: „+10 białej wełny”, a za rzeczy, które wykopał/wyrzucił gracz – „o, dzięki!”
  // (przedmiot, który pojawił się tuż przy graczu, a dalej od bota = od gracza). Zbiorczo co ~2,5 s, bez spamu.
  const fromPlayer = new Map() // id przedmiotu → nick gracza
  const picked = { items: {}, from: null, timer: null }
  const onItemSpawn = (e) => {
    if (e.name !== 'item' || !bot.entity) return
    const near = Object.values(bot.players).map(p => p.entity).filter(pe => pe && pe !== bot.entity && pe.position.distanceTo(e.position) < 4.5)
      .sort((x, y) => x.position.distanceTo(e.position) - y.position.distanceTo(e.position))[0]
    if (near && near.position.distanceTo(e.position) + 1 < bot.entity.position.distanceTo(e.position)) { fromPlayer.set(e.id, near.username); setTimeout(() => fromPlayer.delete(e.id), 300000) }
  }
  const onCollect = (collector, collected) => {
    if (collector !== bot.entity || !collected || collected.name !== 'item') return
    if ((c.settings().behavior || {}).itemMessages === false || c.creative()) return
    const it = collected.getDroppedItem && collected.getDroppedItem(); if (!it) return
    picked.items[it.name] = (picked.items[it.name] || 0) + it.count
    const who = fromPlayer.get(collected.id); if (who) picked.from = who
    if (!picked.timer) picked.timer = setTimeout(flushPicked, 2500)
  }
  function flushPicked () {
    const items = picked.items; const from = picked.from
    picked.items = {}; picked.from = null; picked.timer = null
    if (c.dead) return
    const nice = (n) => ((bot.registry.itemsByName[n] || {}).displayName || n).toLowerCase()
    const list = Object.entries(items).sort((a, b) => b[1] - a[1]).map(([n, k]) => '+' + k + ' ' + nice(n))
    if (from) { c.chat.say(`O, dzięki, ${from}! (${list.slice(0, 3).join(', ')})`); return }
    const big = Object.entries(items).filter(([, k]) => k >= 5)
    if (!big.length || Date.now() - (c._pickSayT || 0) < 20000) return
    c._pickSayT = Date.now(); c.chat.say(list.slice(0, 3).join(', ') + ' do ekwipunku')
  }
  bot.on('entitySpawn', onItemSpawn)
  bot.on('playerCollect', onCollect)
  // po każdym zadaniu: zabierz swoje bloki pomocnicze z tego zadania (stół/piec poza domem, rusztowanie) i podnieś, co leży
  c.afterJob = (job) => {
    if (/^(cleanup|follow|wait|sleep|eat|come|recover)$/.test(job.kind)) return
    const fur = c.world.places().furnaces || {}
    const temp = c.world.myTempBlocks(job.t).filter(e => !fur[e.p.join(',')])
    const drops = !c.creative() && Object.values(bot.entities).some(e => e.name === 'item' && e.position.distanceTo(bot.entity.position) < 10)
    if (temp.length || drops) c.brain.add('cleanup', { since: job.t, sweep: true, quiet: true }, { by: 'bot', for: 'ja', why: 'sprzątam po sobie', label: 'sprzątam po sobie' })
  }
  // STATUS (2.7): w trakcie długiego zadania od gracza/AI co ~45 s krótki meldunek „jak idzie” (gdy bot dawno nic nie mówił)
  c.progressTimer = setInterval(() => {
    try {
      if (!c.brain.statusOn || !c.brain.statusOn()) return
      const j = c.brain.top(); if (!j || j.status !== 'trwa' || j.by === 'bot' || /^(follow|wait|come|eat|sleep|cleanup|shelter|prim)$/.test(j.kind)) return
      const now = Date.now(); const st = j.startT || j.t
      if (now - st < 30000 || now - (j._progT || st) < 45000 || now - (c.chat.lastSayT || 0) < 20000) return
      j._progT = now
      const b = c.brain.brief()
      c.chat.say(`⏳ ${j.label}: ${Math.round((now - st) / 1000)} s` + (j.progress ? `, ${j.progress}` : '') + (b.step ? ` – ${b.step}` : '') + '.', { to: j.for })
    } catch (e) {}
  }, 5000)
  c.photo = (kind) => photo(c, kind)
  c.situation = () => situation(c)
  c.needs = (top) => needs(c, top)
  c.routineStep = (sig, setText) => routineStep(c, sig, setText)
  c.ops = createOps(c)
  c.hot = createHot(c)

  // auto-jedzenie poza walką (bez osobnej biblioteki: zadanie „jem” przez mózg)
  // 3.2.7: z powrotem zwykły czat Mineflayera – rozpoznawanie po typie wiadomości (parseChat z 3.2.4) na serwerze Piotrka
  // brało prawdziwe wiadomości za komendy i bot nie odpowiadał. Wyłączone, dopóki nie sprawdzimy formatu czatu tego serwera.
  // 3.4.0 (#19): ale bez wyników komend, /say, /me, śmierci (klucz tłumaczenia komunikatu od serwera)
  bot.on('chat', (username, message, translate, msg) => { if (!serverNote(translate, msg)) onChat(c, username, message, false) })
  bot.on('whisper', (username, message, translate, msg) => { if (!serverNote(translate, msg)) onChat(c, username, message, true) })
  c.onChat = (u, m, d) => onChat(c, u, m, d)
  let inventoryChanged = true
  const markInventory = () => { inventoryChanged = true }
  const inventory = bot.inventory
  inventory.on?.('updateSlot', markInventory)
  let feet, head, blockPos, refreshAt = 0
  const refresh = () => { refreshAt = 0 }
  const offBlocks = c.world.onBlockChanged(p => {
    if (blockPos && p.x === blockPos.x && p.z === blockPos.z && (p.y === blockPos.y || p.y === blockPos.y + 1)) refresh()
  })
  bot.on('respawn', refresh)
  bot.on('chunkColumnLoad', refresh)
  bot.on('chunkColumnUnload', refresh)
  const phases = [
    ['Odruchy', () => {
      c.instinct.physics()
      const pos = bot.entity.position
      const now = Date.now()
      if (now >= refreshAt || blockPos.x !== Math.floor(pos.x) || blockPos.y !== Math.floor(pos.y) || blockPos.z !== Math.floor(pos.z)) {
        blockPos = pos.floored()
        feet = bot.blockAt(blockPos)?.name
        head = bot.blockAt(blockPos.offset(0, 1, 0))?.name
        refreshAt = feet && head ? now + 500 : 0
      }
      if (feet === 'lava' || head === 'lava') c.brain.kick()
    }],
    ['Walka', () => {
      c.combat.physics()
      if (!c.creative() && (!c.move.handsBusy || c.combat.target)) c.combat.tick()
    }],
    ['Ruch', () => { c.move.physics(head); c.move.doors(Date.now()) }],
    ['Ekwipunek', () => {
      if (bot.isAlive === false || bot.health <= 0) return
      if (inventoryChanged || !inventory.on || bot.inventory !== inventory || !lastCarried || Date.now() - lastCarried.t >= 1000) {
        lastCarried = { items: c.act.carriedInventory(), t: Date.now() }
        inventoryChanged = false
      }
    }]
  ]
  function physics () {
    if (!bot.entity || c.dead) return
    for (const [name, run] of phases) {
      try { c.prof.measure(name, run) } catch (e) { U.log(name + ': ' + e.message) }
    }
  }
  bot.on('physicsTick', physics)
  bot.on('death', () => onDeath(c, lastCarried))
  bot.on('spawn', () => { U.emit('bot_spawn', { pos: U.arr(bot.entity.position) }); onRespawn(c) })
  let lastMode = bot.game && bot.game.gameMode
  bot.on('game', () => { const m = bot.game && bot.game.gameMode; if (m && m !== lastMode) { U.log(`Tryb gry: ${lastMode || '?'} → ${m}` + (m === 'creative' ? ' (odruchy przetrwania wyłączone, materiały z ekwipunku twórczego)' : ' (znowu przetrwanie: odruchy włączone, bloki zbieram sam)')); U.emit('gamemode', { from: lastMode, to: m }); lastMode = m } })
  bot.on('wake', () => { if (bot.isSleeping === false) U.log('wstałem') })

  U.emit('bot_ready', { version: bot.version, pos: U.arr(bot.entity.position), memory: c.world.summary(), jobs: c.brain.jobs().map(j => j.label) })
  let lastScan, changed = true
  const invalidate = () => { changed = true }
  const unsubscribe = c.world.onBlockChanged(p => {
    if (lastScan && p.distanceTo(lastScan) <= 40) invalidate()
  })
  bot.on('chunkColumnLoad', invalidate)
  bot.on('respawn', invalidate)
  c.scanIfNeeded = () => {
    const p = bot.entity?.position
    if (!p || c.dead || (!changed && lastScan && p.distanceTo(lastScan) <= 16)) return
    try {
      c.prof.measure('Budowle', () => c.world.scanBuildings())
      lastScan = p.clone()
      changed = false
    } catch (e) { U.log('Skan: ' + e.message) }
  }
  const firstScan = setTimeout(c.scanIfNeeded, 8000)
  c.scanTimer = setInterval(c.scanIfNeeded, 20000)
  c.stop = () => {
    clearTimeout(firstScan)
    unsubscribe()
    bot.removeListener('chunkColumnLoad', invalidate)
    bot.removeListener('respawn', invalidate)
    bot.removeListener('physicsTick', physics)
    offBlocks()
    bot.off('respawn', refresh)
    bot.off('chunkColumnLoad', refresh)
    bot.off('chunkColumnUnload', refresh)
    inventory.off?.('updateSlot', markInventory)
    c.prof.stop()
    store.prof = null
    c.dead = true
    bot.removeListener('entitySpawn', onItemSpawn); bot.removeListener('playerCollect', onCollect); clearTimeout(picked.timer); c.chat.dispose(); clearInterval(c.scanTimer); clearInterval(c.gainTimer); clearInterval(c.progressTimer); for (const k of ['hot', 'brain', 'world']) { try { c[k].stop() } catch (e) {} } try { c.move.dispose() } catch (e) {} try { c.combat.dispose && c.combat.dispose() } catch (e) {} }
  setTimeout(() => { if (!c.dead) selfTest(c).then(r => { U.log(r.summary); if (!r.ok) U.emit('selftest', r) }).catch(e => U.log('autotest: ' + e.message)) }, 10000)
  // 3.5: przedstaw się innym botom Craftmate – raz na wejście, tylko główny bot drużyny i tylko, gdy na serwerze jest
  // ktoś poza właścicielem i naszymi botami (w LAN-ie we dwóch nie ma komu)
  setTimeout(() => {
    if (c.dead || (c.settings().team || {}).greet !== true) return
    const me = KU.me(bot.username); if (me && !me.leader) return
    const owner = c.ownerName()
    const strangers = Object.keys(bot.players).filter(n => n !== bot.username && !KU.isLocal(n) && (!owner || n.toLowerCase() !== owner.toLowerCase()))
    if (!strangers.length) return
    const mine = KU.team() ? [...KU.local.values()].map(b => b.nick) : [bot.username]
    c.chat.say(KU.hello(owner || '?', mine), { raw: true, forcePublic: true })
  }, 12000)
  const resumed = c.brain.jobs().filter(j => j.status === 'wstrzymane')
  if (resumed.length) U.log('Wznawiam po restarcie: ' + resumed.map(j => j.label).join(', '))
  return c
}

// ---------- AUTOTEST: czy wszystkie części działają i są połączone ----------
async function selfTest (c) {
  const bot = c.bot; const R = []
  const ok = (name, good, info) => R.push({ name, ok: !!good, info: info || '' })
  ok('połączenie', bot.entity && bot.player, bot.version)
  ok('pamięć na dysku', fs.existsSync(c.store.dir), c.world.knownColumns() + ' chunków')
  try { const f = require('path').join(c.store.dir, '.test'); fs.writeFileSync(f, '1'); fs.unlinkSync(f); ok('zapis pamięci', true) } catch (e) { ok('zapis pamięci', false, e.message) }
  try { fs.accessSync(U.INBOX, fs.constants.W_OK); ok('most (inbox/outbox)', true) } catch (e) { ok('most (inbox/outbox)', false, e.message) }
  ok('właściciel znany', c.ownerName(), c.ownerName() || 'nikogo nie widzę')
  const base = c.world.base(); ok('baza', base, base ? U.fmt(base) : 'brak — „tu jest baza”')
  const bed = c.world.bed('mine'); ok('moje łóżko', bed, bed ? U.fmt(bed) : 'brak — śpię tylko gdy wskażesz łóżko')
  if (base && bot.entity.position.distanceTo(base) < 96) {
    try { const r = bot.pathfinder.getPathTo(c.move.moves.safe, new c.move.goals.GoalNear(base.x, base.y, base.z, 2), 3000); ok('droga do bazy (bez kopania)', r.status === 'success' || r.status === 'partial', r.status) } catch (e) { ok('droga do bazy', false, e.message) }
  }
  ok('zadania', true, c.brain.jobs().map(j => j.label + ' [' + j.status + ']').join(', ') || 'brak')
  ok('wtyczki', true, c.hot.list().map(p => p.name).join(', ') || 'brak')
  ok('Sonnet słucha', c.chat.aiListening(), c.chat.aiListening() ? 'tak' : 'nie (działam sam na szybkich poleceniach)')
  const bad = R.filter(r => !r.ok && !/Sonnet|łóżko|baza/.test(r.name))
  return { ok: !bad.length, items: R, summary: bad.length ? 'Autotest: problem — ' + bad.map(b => b.name + (b.info ? ' (' + b.info + ')' : '')).join(', ') : 'Autotest OK (' + R.filter(r => r.ok).length + '/' + R.length + ').' }
}

// ---------- ZDJĘCIE trudnej sytuacji (dla Sonneta do analizy po fakcie) ----------
function photo (c, kind) {
  const v = c.hot && c.hot.plugin('widok'); if (!v || !v.render) return null
  const dir = require('path').join(U.BRIDGE, 'zdjecia', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '_' + (kind || 'sytuacja'))
  const data = Object.assign({ kind, state: c.brain.brief() }, situation(c))
  setTimeout(() => { // po odruchu — nie spowalnia ratowania się
    try {
      fs.mkdirSync(dir, { recursive: true })
      U.writeJson(require('path').join(dir, 'sytuacja.json'), data, true)
      v.render({ at: 'bot', mode: 'top', r: 12, dir, file: 'z_gory.png' })
      v.render({ at: 'bot', mode: 'side', r: 10, dir, file: 'przekroj.png' })
    } catch (e) { U.log('zdjęcie: ' + e.message) }
  }, 300)
  return dir
}

// ---------- czat ----------
function onChat (c, username, message, direct) {
  const bot = c.bot
  if (!username || username === bot.username) return
  if (!bot.players[username]) return // tylko prawdziwi gracze (nie komunikaty serwera)
  const text = String(message).trim()
  const set = c.settings(); const sb = set.bot || {}; const sbh = set.behavior || {}
  // 3.5: powitanie innego bota Craftmate – zapamiętaj go jako kumpla (i odpowiedz szeptem, żeby on też nas znał)
  const hi = KU.parseHello(text)
  if (hi) { greetBack(c, username, hi, direct); return }
  // wiadomości innych botów (z drużyny i rozpoznanych) to nie polecenia – bez pętli bot↔bot
  if (KU.isFriend(username)) { c.chat.remember(username + ' (bot)', text); return }
  const me = KU.me(bot.username)
  const asking = !!c.brain.brief().queue.find(j => j.status === 'pyta')
  const a = address(username, text, {
    botName: bot.username, aliases: [sb.username, ...(sb.aliases || [])], prefixes: sbh.chatPrefix || ['!'],
    owner: c.ownerName(), obeyOthers: sb.obeyOthers !== false, ignore: sbh.ignorePlayers || [],
    noPrefixOwner: sbh.noPrefixOwner !== false, direct,
    team: KU.team() ? { others: KU.others(bot.username), leader: !me || me.leader, asking } : null
  })
  c.chat.remember(username + (direct ? ' (szept)' : ''), text)
  if (askedBack(c, username, text)) return
  if (!a.forMe) { U.emit('chat_other', { player: username, text }); return }
  c.chat.replyTo = { name: username, t: Date.now() }
  c._asker = username
  let r
  try { r = c.commands.handle(a.text || 'co robisz') } finally { c._asker = null }
  // 3.5: „tak/nie” na pytanie AI (nie zadania) – AI dostaje też swoje pytanie, inaczej samo „tak” nic dla niego nie znaczy
  const lq = c.chat.lastQuestion
  const answerTo = !r.handled && U.yesNo(a.text) && lq && Date.now() - lq.t < 300000 && (!lq.to || lq.to === username) ? lq.text : null
  U.emit('chat', { player: username, owner: a.isOwner, how: a.how, whisper: !!direct, text: answerTo ? `${a.text} (odpowiedź na moje pytanie: „${answerTo}”)` : a.text, answer_to: answerTo || undefined, raw: text, handled: r.handled, reply: r.reply, state: c.brain.brief(), recent: c.chat.recent(8), situation: situation(c) })
  // STATUS (2.7): wiadomość poszła do AI – jeśli w 1,5 s nic nie odpowie, krótko „słyszę, myślę”, żeby było wiadomo, że dotarło
  // Liczy się tylko ODPOWIEDŹ myślenia – wcześniej każda inna wiadomość bota (np. „+3 drewno”, „Zaczynam…”) w tej 1,5 s
  // kasowała „słyszę”, więc często go nie było. Gdy myślenie trwa długo (Claude z aplikacji, wolny model) – po 25 s „jeszcze myślę”.
  if (!r.handled && c.chat.aiListening() && c.brain.statusOn && c.brain.statusOn()) {
    const t0 = Date.now()
    const answered = () => c.dead || (c.chat.lastAiT || 0) >= t0
    setTimeout(() => { if (!answered()) c.chat.say('👂 Słyszę – myślę, zaraz ci odpowiem…', { to: username }) }, 1500)
    setTimeout(() => { if (!answered()) c.chat.say('⏳ Jeszcze myślę nad tym…', { to: username }) }, 25000)
  }
  if (!r.handled && !c.chat.aiListening() && Date.now() - (c._noAiMsg || 0) > 180000) {
    c._noAiMsg = Date.now()
    c.chat.say('Teraz nie mam głowy do rozmowy, ale proste polecenia rozumiem — napisz „pomoc”.', { to: username })
  }
}
// ---------- sytuacja (dla Sonneta i do zdarzeń) ----------
function situation (c) {
  const bot = c.bot; const CFG = c.CFG; const flags = c.flags
  const e = bot.entity; if (!e) return null
  const o = c.ownerPos()
  const foes = Object.values(bot.entities).filter(x => c.combat.isEnemy(x) && x.position.distanceTo(e.position) < 16).map(x => x.name + '@' + Math.round(x.position.distanceTo(e.position)))
  const b = (dy) => { const bl = bot.blockAt(e.position.offset(0, dy, 0)); return bl ? bl.name : '?' }
  return {
    pos: U.arr(e.position), hp: Math.round(bot.health), food: bot.food, oxygen: bot.oxygenLevel, night: c.isNight(),
    feet: b(0), head: b(1), below: b(-1), in_water: !!e.isInWater, sky: c.world.openSky(e.position),
    in_building: (c.world.buildingAt(e.position, 0) || {}).name || null,
    owner: o ? { pos: U.arr(o.pos), dist: Math.round(o.pos.distanceTo(e.position)), hp: o.hp } : null,
    enemies: foes, inv: c.act.inventory(), base: c.world.places().base,
    senses: c.combat.perception ? c.combat.perception() : undefined // 2.7: co słyszę i co mnie zraniło
  }
}

// ---------- potrzeby (mogą wyprzedzić zadanie) ----------
function needs (c, top) {
  const bot = c.bot; const CFG = c.CFG; const flags = c.flags
  if (c.creative()) return null // kreatywny: nie je, nie śpi, nie chowa się
  if (c.brain.has(j => j.kind === 'sleep' || j.kind === 'eat')) return null
  // głód: zjedz, gdy jest co
  const hasFood = bot.food <= 14 && (bot.inventory.items().some(i => c.act.FOOD_RE.test(i.name) && !/rotten|spider_eye|poisonous|pufferfish|^chicken$/.test(i.name)) || (c.act.foodSoon && c.act.foodSoon())) // 3.4.5 (#80): siano/pszenica = chleb
  const walkingMeal = top && bot.food <= 14 && bot.food > 6 && U.flag('channels29') && c.act.walkingFood() &&
    (/^(goto|come)$/.test(top.kind) || c.move.handsBusy === 'eat')
  if (!walkingMeal && bot.food <= 14 && Date.now() - (c._eatT || 0) > 30000 && hasFood) {
    c._eatT = Date.now(); return { kind: 'eat', args: {}, meta: { by: 'bot', for: 'ja', why: 'jestem głodny', label: 'jem (głód)' } }
  }
  // głodny i nic nie ma → zadanie „jem” samo zdobędzie jedzenie (problem → rozwiązanie), co najwyżej raz na 3 min
  if (U.flag('food') && bot.food <= 10 && !hasFood && Date.now() - (c._eatT || 0) > 180000) {
    c._eatT = Date.now(); return { kind: 'eat', args: {}, meta: { by: 'bot', for: 'ja', why: 'jestem głodny, a nie mam jedzenia', label: 'zdobywam jedzenie (głód)' } }
  }
  // Pierwsze łóżko ma pierwszeństwo przed pracą wykonywaną w wolnym czasie.
  const bed = c.world.bed('mine')
  const knownBed = bed && bot.blockAt(bed)
  if (knownBed && !bot.isABed(knownBed)) c.world.setBed('mine', null)
  if (!top && flags.idleWork !== false && !c.isNight() && !bot.isSleeping && !bot.entity.isInWater &&
    c.world.dim() === 'overworld' && !c.world.bed('mine') && Date.now() - (c._bedT || 0) > 180000) {
    c._bedT = Date.now()
    return { kind: 'bed', args: {}, meta: { by: 'bot', for: 'ja', why: 'potrzebuję łóżka przed nocą' } }
  }
  // NOC, a ja słaby (bez broni i zbroi albo mało życia) i bez łóżka: nie łażę po ciemku – chowam się do domu i przeczekuję.
  // (Historia: po śmierci w nocy bot od razu szedł w ciemność bez niczego i ginął co 20–30 s.)
  if (U.flag('safety') && c.isNight() && !bot.isSleeping && !c.world.bed('mine') && c.weak() && Date.now() - (c._shelterT || 0) > 120000) {
    if (top && (top.kind === 'shelter' || top.kind === 'recover' || (top.by && top.by !== 'bot'))) return null // polecenia gracza i ważny powrót po rzeczy mają pierwszeństwo
    c._shelterT = Date.now()
    return { kind: 'shelter', args: {}, meta: { by: 'bot', for: 'ja', why: 'noc, a nie mam czym walczyć', label: 'chowam się na noc' } }
  }
  // noc: przerwij długą pracę i śpij (nie przy „chodź”/„czekaj”), rano wróć do pracy
  if (c.isNight() && !bot.isSleeping && Date.now() - (c._sleepT || 0) > 90000 && (c.world.bed('mine') || flags.sleepTonight)) {
    if (top && (top.kind === 'follow' || top.kind === 'wait' || top.kind === 'stairs' || top.kind === 'plan' || top.kind === 'prim' || top.kind === 'goto' || top.kind === 'come')) return null
    if (top && top.kind === 'collect' && top.args.night === 'ok') return null
    c._sleepT = Date.now(); flags.sleepTonight = false
    return { kind: 'sleep', args: { night: true }, meta: { by: 'bot', for: 'ja', why: 'jest noc', label: 'śpię (noc)' } }
  }
  return null
}

// ---------- rutyna: pilnuj bazy, trzymaj się blisko Piotrka, zbieraj leżące rzeczy ----------
async function routineStep (c, sig, setText) {
  const bot = c.bot; const CFG = c.CFG; const flags = c.flags
  const me = bot.entity.position
  // 3.3 (nadzór): przy 1 HP i głodzie 0 bot ruszył nocą 560 bloków do bazy, gdzie nie było jedzenia, i sprint zjadł mu resztę głodu.
  // Przetrwanie przed powrotem: głodny bez jedzenia albo ranny nocą – stoi i czeka na zadanie jedzenia/schronienia z needs().
  const starving = bot.food <= 6 && !bot.inventory.items().some(i => c.act.FOOD_RE.test(i.name))
  if (starving || (bot.health < 8 && c.isNight())) { setText(starving ? 'jestem głodny – szukam jedzenia, nie wracam teraz do bazy' : 'mam mało życia – czekam, aż wróci'); await U.wait(sig, 3000); return true }
  const o = c.ownerPos()
  if (o && o.pos.distanceTo(me) > CFG.leashFar) {
    setText('wracam bliżej ciebie (' + Math.round(o.pos.distanceTo(me)) + ' bloków)')
    await c.move.goto(sig, o.pos, CFG.leashNear - 5); return true
  }
  // 3.4.0 (#20): drzwi, które bot otworzył i nie zdążył zamknąć (odbiegł dalej niż ręka sięga) – wraca i zamyka,
  // gdy nie ma nic pilnego; nie przy wrogach obok drzwi i nie przed nosem gracza, który właśnie przez nie idzie
  const door = c.move.missedDoors && [...c.move.missedDoors.values()].filter(d => Date.now() - d.t < 600000 && d.pos.distanceTo(me) < 48)
    .sort((a, b) => a.pos.distanceTo(me) - b.pos.distanceTo(me))[0]
  if (c.move.missedDoors) for (const [k, d] of c.move.missedDoors) if (Date.now() - d.t >= 600000 || d.pos.distanceTo(me) >= 96) c.move.missedDoors.delete(k)
  if (door && !c.combat.target) {
    const k = U.key(door.pos); c.move.missedDoors.delete(k)
    const open = () => { const b = bot.blockAt(door.pos); return b && /_door$/.test(b.name) && b.getProperties().open ? b : null }
    const foes = Object.values(bot.entities).some(e => e.isValid !== false && c.combat.isEnemy(e) && e.position.distanceTo(door.pos) < 8)
    const someone = Object.values(bot.players).some(p => p.entity && p.username !== bot.username && p.entity.position.distanceTo(door.pos.offset(0.5, 0, 0.5)) < 2)
    if (open() && !foes && !someone) {
      setText('wracam zamknąć drzwi na ' + U.fmt(door.pos))
      const r = await c.move.goto(sig, door.pos, 2)
      const b = r.ok && open()
      if (b && bot.entity.position.distanceTo(door.pos.offset(0.5, 0, 0.5)) > 1.2) { await bot.activateBlock(b).catch(() => {}); U.log('zamknąłem drzwi na ' + U.fmt(door.pos)) } else if (b) c.move.missedDoors.set(k, door)
      return true
    }
  }
  const base = c.world.base()
  if (base && base.distanceTo(me) > 10) { setText('wracam do bazy'); const r = await c.move.goto(sig, base, 3); if (!r.ok) await U.wait(sig, 10000); return true }
  const fur = Object.entries(c.world.places().furnaces || {}).map(([k, v]) => ({ pos: k.split(',').map(Number), v })).find(x => x.v.ready && Date.now() > x.v.ready && U.v(x.pos).distanceTo(me) < 48)
  if (fur) { setText('odbieram rzeczy z pieca'); const r = await c.act.furnaceCollect(sig, { pos: fur.pos }); if (r.got) c.chat.say(`Odebrałem z pieca ${r.got}× ${fur.v.out || 'rzeczy'}.`); if (!r.ok || !r.got) c.world.setFurnace(fur.pos, r.ok ? Object.assign(fur.v, { ready: Date.now() + 60000 }) : null); return true }
  const drop = Object.values(bot.entities).find(e => c.act.reachableDrop(e) && e.position.distanceTo(me) < 12)
  if (drop && !c.creative() && bot.inventory.emptySlotCount() > 2 && Date.now() - (c._pickT || 0) > 15000) { c._pickT = Date.now(); setText('podnoszę rzeczy'); await c.act.pickup(sig, { radius: 12, maxMs: 12000 }); return true }
  setText(base ? 'pilnuję bazy' : 'jestem przy tobie')
  return idleWork(c, setText)
}

// ---------- GDY NIE MA CELU: coś pożytecznego (lista Piotrka → jedzenie → farma → baza → zapasy) ----------
// ETAP GRY: dni w świecie + dobytek → czy jesteśmy w tyle względem typowego tempa (podpowiedź, nie przymus)
function gameStage (c) {
  const bot = c.bot; const inv = c.act.inventory()
  const day = bot.time && bot.time.day != null ? Math.floor(bot.time.day) : 0
  const has = (re) => Object.keys(inv).some(n => re.test(n))
  const armor = [5, 6, 7, 8].filter(i => bot.inventory.slots[i]).length
  const steps = [
    { ok: has(/_(pickaxe|axe)$/), what: 'narzędzia', when: 0 },
    { ok: !!c.world.bed('mine'), what: 'łóżko', when: 1 },
    { ok: c.world.buildings().some(b => b.made === 'Claude'), what: 'dom', when: 2 },
    { ok: has(/^stone_|^iron_/), what: 'kamienne narzędzia', when: 1 },
    { ok: has(/^iron_/) || armor >= 2, what: 'żelazo (narzędzia albo zbroja)', when: 5 },
    { ok: has(/^diamond_/), what: 'diamenty', when: 12 }
  ]
  const missing = steps.filter(s => !s.ok && day >= s.when)
  const done = steps.filter(s => s.ok).length
  const behind = missing.length > 0 && day >= 2
  const text = `Dzień ${day}. Mamy: ${steps.filter(s => s.ok).map(s => s.what).join(', ') || 'nic jeszcze'}.` +
    (missing.length ? ` Brakuje: ${missing.map(s => s.what).join(', ')}.` : '') +
    (behind ? ' Jesteśmy trochę w tyle.' : done >= 5 ? ' Jesteśmy do przodu – możemy odpocząć, ale jak chcesz, lecimy dalej.' : ' Idzie normalnie.')
  return { day, behind, missing: missing.map(s => s.what), text, nudge: behind ? `Dzień ${day}, a nie mamy jeszcze: ${missing[0].what}. Ogarniemy to?` : null }
}

const RAW = { beef: 'cooked_beef', porkchop: 'cooked_porkchop', mutton: 'cooked_mutton', chicken: 'cooked_chicken', cod: 'cooked_cod', salmon: 'cooked_salmon', potato: 'baked_potato', rabbit: 'cooked_rabbit' }
function idleWork (c, setText) {
  const bot = c.bot; const flags = c.flags; const now = Date.now()
  if (flags.idleWork === false || c.brain.jobs().length) return false
  c._idle = c._idle || {}
  const creative = c.creative()
  if (now - (c._idle.any || 0) < 60000) return false
  const ready = (k, ms) => now - (c._idle[k] || 0) > ms
  const go = (k, kind, args, label, why) => { c._idle[k] = now; c._idle.any = now; c.brain.add(kind, args, { by: 'bot', for: 'baza', why, label }); setText(label); return true }
  const day = !c.isNight(); const inv = c.act.inventory(); const cnt = (re) => Object.entries(inv).filter(([n]) => re.test(n)).reduce((a, [, v]) => a + v, 0)
  // 1) lista rzeczy do zrobienia od Piotrka
  const td = c.store.get('todo', () => ({ list: [], next: 1 }))
  if (td.list.length && ready('todo', 120000)) {
    const it = td.list[0]; c._idle.todo = now
    const r = c.commands.handle(it.text)
    if (r.handled) { td.list.shift(); c.store.mark('todo'); c.chat.say('Biorę z listy: ' + it.text + '.'); c._idle.any = now; return true }
    if (c.chat.aiListening()) { U.emit('todo', { item: it, all: td.list }); c._idle.any = now; return false }
  }
  if (creative) return false // kreatywny: bez jedzenia, pola, drewna i pochodni – tylko lista gracza
  // 1b) najpierw zdrowie: z małym życiem nie łazi po robotę (sprzątanie, drewno) – je i czeka, aż się wyleczy
  if (bot.health < 12) {
    if (bot.food < 20 && Object.keys(inv).some(n => c.act.FOOD_RE.test(n)) && ready('heal', 30000)) return go('heal', 'eat', {}, 'jem, żeby się wyleczyć', 'mało życia')
    setText('odpoczywam, żeby się wyleczyć (' + Math.round(bot.health) + '/20)'); return false
  }
  // 1d) etap gry: raz na dzień gry, gdy jesteśmy w tyle – podpowiedź (bez zmuszania)
  const stage = gameStage(c)
  if (stage.behind && day && ready('stage', 1200000)) { c._idle.stage = now; c.chat.say(stage.nudge) }
  // 2) wyżywienie: chleb z pszenicy, pieczenie surowego mięsa
  if (inv.wheat >= 3 && ready('bread', 300000)) return go('bread', 'prim', { do: 'craft', item: 'bread', count: Math.floor(inv.wheat / 3) }, 'piekę chleb z pszenicy', 'zapas jedzenia')
  const raw = Object.keys(RAW).find(k => (inv[k] || 0) >= 2)
  if (raw && (cnt(/^(coal|charcoal)$/) || cnt(/_planks$/) >= 4) && ready('cook', 300000)) return go('cook', 'prim', { do: 'smelt', item: RAW[raw], count: inv[raw] }, 'piekę ' + raw, 'zapas jedzenia')
  // 2b) broń (po jedzeniu) (zasada Piotrka): zawsze siekiera i miecz; najpierw siekiera; z samym kamieniem – kamienna
  const tier = () => inv.iron_ingot >= 3 ? 'iron' : (cnt(/^(cobblestone|cobbled_deepslate|blackstone)$/) >= 3 || cnt(/_pickaxe$/)) ? 'stone' : 'wooden'
  const better = (kind) => { const have = Object.keys(inv).filter(n => n.endsWith('_' + kind)); const t = tier(); const rank = ['wooden', 'golden', 'stone', 'copper', 'iron', 'diamond', 'netherite']; return !have.length || (t !== 'wooden' && have.every(n => rank.indexOf(n.split('_')[0]) < rank.indexOf(t))) }
  for (const kind of ['axe', 'sword']) {
    if (better(kind) && ready('weapon-' + kind, 600000)) return go('weapon-' + kind, 'prim', { do: 'craft', item: tier() + '_' + kind, count: 1 }, 'robię ' + (kind === 'axe' ? 'siekierę' : 'miecz') + ' (' + tier() + ')', kind === 'axe' ? 'zawsze noszę siekierę' : 'zawsze noszę miecz')
  }
  // 3) farma: zbiór dojrzałej pszenicy, obsiewanie (tylko w dzień)
  const P = c.world.places()
  if (!P.farm) { // pole, które już jest (np. zrobione wcześniej) — przejmij opiekę
    const w = bot.findBlock({ matching: [bot.registry.blocksByName.wheat.id, bot.registry.blocksByName.farmland.id], maxDistance: 48, point: c.world.base() || bot.entity.position })
    if (w) { P.farm = U.arr(w.position); c.store.mark('miejsca') }
  }
  if (day && P.farm && ready('harvest', 180000)) {
    c._idle.harvest = now
    const ripe = bot.findBlocks({ matching: bot.registry.blocksByName.wheat?.id ?? -1, useExtraInfo: b => b.getProperties().age === 7, maxDistance: 16, count: 6, point: U.v(P.farm) }).length
    const empty = bot.findBlocks({ matching: bot.registry.blocksByName.farmland?.id ?? -1, maxDistance: 16, count: 40, point: U.v(P.farm) }).filter(p => { const u = bot.blockAt(p.offset(0, 1, 0)); return u && u.name === 'air' }).length
    if (ripe >= 3 || (empty >= 3 && cnt(/^wheat_seeds$/))) return go('harvest', 'farm', { harvest: true }, 'dbam o pole: zbiór i sadzenie', 'zapas jedzenia')
  }
  if (day && ready('farm', 900000) && (P.farm || cnt(/^wheat_seeds$/) >= 4)) return go('farm', 'farm', {}, P.farm ? 'dbam o pole (sadzę, powiększam)' : 'zakładam pole przy wodzie', 'żeby było jedzenie')
  // 4) baza: pełny plecak → do skrzyni; dom do poprawy; pochodnie
  // stare bloki robocze (rusztowania, słupki, budki), które zostały po przerwanych zadaniach / restarcie – posprzątaj
  // tylko bloki w okolicy (do 48 od bazy/bota) – bez wyprawy do starej kopalni pod hasłem „sprzątam”
  // 3.5: także tam, gdzie bot JEST (do 24 bloków) – słupki z odruchów, rusztowania po przerwanych zadaniach daleko od bazy
  // (kopalnia, las) zostawały na zawsze, bo sprzątanie patrzyło tylko na okolicę bazy
  const home = c.world.base() || bot.entity.position
  const temps = c.world.myTempBlocks().filter(e => !(P.furnaces || {})[e.p.join(',')])
  const mess = temps.filter(e => U.v(e.p).distanceTo(home) <= 48)
  const here = temps.filter(e => U.v(e.p).distanceTo(bot.entity.position) <= 24)
  if (day && U.flag('tidy') && ready('sweep', 600000) && (mess.length || here.length)) {
    return here.length > mess.length || !mess.length
      ? go('sweep', 'cleanup', { quiet: true, sweep: true, near: U.arr(bot.entity.position), r: 24 }, `sprzątam swoje bloki robocze tutaj (${here.length})`, 'porządek po sobie')
      : go('sweep', 'cleanup', { quiet: true, sweep: true, near: U.arr(home), r: 48 }, `sprzątam swoje bloki robocze przy bazie (${mess.length})`, 'porządek w okolicy')
  }
  if (bot.inventory.emptySlotCount() < 8 && ready('deposit', 300000)) return go('deposit', 'deposit', {}, 'odkładam rzeczy do skrzyni', 'pełny plecak')
  const h = c.world.buildings().find(b => b.made === 'Claude' && b.status === 'niedokończony' && b.origin)
  if (h && day && ready('fix', 1800000)) return go('fix', 'build', { plan: h.plan, id: h.id, fix: true }, 'dokańczam dom', 'baza ma być cała')
  if (!inv.torch && cnt(/^(coal|charcoal)$/) && ready('torch', 600000)) return go('torch', 'plan', { goal: 'pochodnie', steps: [{ do: 'craft', item: 'stick', count: 4, optional: true }, { do: 'craft', item: 'torch', count: 8 }] }, 'robię pochodnie', 'światło w bazie')
  // 5) zapas drewna
  if (day && cnt(/_log$|_stem$/) + cnt(/_planks$/) / 4 < 12 && ready('wood', 1800000)) return go('wood', 'collect', { count: 16 }, 'zbieram drewno na zapas', 'zapas na budowy i opał')
  return false
}

// ---------- OBRONA PRZED GRACZAMI (combat.playerHit decyduje, tu reakcja na czacie) ----------
function onPlayerHit (c, name, what, ent) {
  const bot = c.bot; const now = Date.now()
  c._hitSay = c._hitSay || {}
  if (now - (c._hitSay[name + what] || 0) < 30000) return
  c._hitSay[name + what] = now
  if (what === 'accident') c.chat.say(`${name}, ała! Mógł to być przypadek – traktuję to jako przypadek.`, { public: true })
  else if (what === 'defend') c.chat.say(`${name}, to już drugi raz – bronię się.`, { public: true })
  else if (what === 'leave') {
    c.chat.say(`${name}, nie bij mnie – odchodzę.`, { public: true })
    if (ent && ent.position && bot.entity) {
      const away = bot.entity.position.minus(ent.position); const len = Math.max(1, Math.hypot(away.x, away.z))
      c.brain.add('goto', { pos: U.arr(bot.entity.position.offset(away.x / len * 14, 0, away.z / len * 14)), range: 3 }, { by: 'bot', for: 'ja', why: name + ' mnie bije', label: 'odchodzę od ' + name })
    }
  }
}
// zabity jednym ciosem przez gracza → po odrodzeniu prośba o zwrot; odmowa albo śmiech → atak
/** 3.5: obcy bot Craftmate się przedstawił – kumpel; odpowiedz raz szeptem (tylko główny bot z drużyny). */
function greetBack (c, from, hi, direct) {
  for (const n of new Set([from, ...hi.bots])) if (!KU.isLocal(n)) KU.addFriend(n, { owner: hi.owner, version: hi.version })
  U.log(`Kumpel: bot Craftmate gracza ${hi.owner} (${hi.bots.join(', ')})`)
  U.emit('friend_bot', { from, owner: hi.owner, bots: hi.bots, version: hi.version })
  const me = KU.me(c.bot.username)
  c._greeted = c._greeted || new Set()
  if (direct || (me && !me.leader) || c._greeted.has(from.toLowerCase())) return
  c._greeted.add(from.toLowerCase())
  const mine = KU.team() ? [...KU.local.values()].map(b => b.nick) : [c.bot.username]
  c.chat.say(KU.hello(c.ownerName() || '?', mine), { raw: true, forceTo: from })
}
function askedBack (c, name, text) {
  const q = c._askBack
  // 3.4.1 (#43): tylko gdy bot naprawdę poprosił o zwrot; najpierw zgoda („no jasne”, „nie ma sprawy”, „nie no, oddam” to zgoda)
  if (!q || !q.asked || q.name !== name || Date.now() - q.t > 120000) return false
  const t = String(text).trim().toLowerCase().replace(/^@?\S+[,:]\s+/, '')
  if ((U.yesNo(t) === 'yes' || /^(no )?(sorry|sory|przepraszam|oddam|łap|lap|masz|trzymaj)\b|^no to (łap|lap|masz|trzymaj)|^nie no\b|\boddam\b(?!.*\bnie\b)/iu.test(t)) && !/\bnie oddam\b/iu.test(t)) {
    c._askBack = null; c.combat.forgive(name)
    c.chat.say(`Dzięki, ${name}! Zbieram.`); return true
  }
  if (/^(nie\b|nope|spadaj|haha|hehe|xd|lol|ha ha|zapomnij|frajer)|\bnie oddam\b/iu.test(t)) {
    c._askBack = null; c.combat.markHostile(name, 'nie oddał rzeczy')
    c.chat.say(`${name}, dobra – to traktuję jako atak.`, { public: true }); return true
  }
  return false
}

// ---------- śmierć i odzyskiwanie ----------
function onDeath (c, lastCarried) {
  const bot = c.bot
  c.deathSerial = (c.deathSerial || 0) + 1
  const current = c.brain.cur
  if (current && !current.done) { current.sig.abort('śmierć'); c.move.stop() }
  c.combat.stop()
  if (current?.job?.kind === 'recover') {
    current.job.cp.deaths = (current.job.cp.deaths || 0) + 1
    if (current.job.cp.deaths >= 2) c.brain.cancel(current.job.id, 'dwie śmierci przy odzyskiwaniu')
    else c.store.mark('zadania')
  }
  const live = c.act.carriedInventory()
  const inv = !Object.keys(live).length && lastCarried && Date.now() - lastCarried.t < 1250 ? lastCarried.items : live
  const lh = c.combat.lastHurt && c.combat.lastHurt()
  c.deathInfo = { pos: U.arr(bot.entity.position), t: Date.now(), items: inv, dimension: c.world.dim(), reason: lh && Date.now() - lh.t < 10000 ? 'zabity przez: ' + lh.by + (lh.via ? ' (' + lh.via + ')' : '') : '' }
  U.emit('bot_died', c.deathInfo)
  const killer = lh && Date.now() - lh.t < 10000 && bot.players[lh.by] && !U.isOwner(lh.by) ? lh.by : null
  if (killer) { const p = (c.combat.players || {})[killer]; c._askBack = { name: killer, t: Date.now(), oneHit: !p || p.hits <= 1 } }
  U.log('Zginąłem na ' + c.deathInfo.pos.join(' '))
}
// Ile warte są rzeczy, które zostały na miejscu śmierci (jak liczy gracz: miecz i zbroja tak, zgniłe mięso nie).
const GEAR_RE = /_(sword|axe|pickaxe|shovel|hoe|helmet|chestplate|leggings|boots)$|^(shield|bow|crossbow|trident|elytra|totem_of_undying|fishing_rod|shears|flint_and_steel)$/
const RICH_RE = /diamond|netherite|emerald|_ingot$|^raw_(iron|gold|copper)$|ancient_debris|enchanted|golden_apple|ender_pearl|blaze_rod/
const JUNK_RE = /^(rotten_flesh|string|spider_eye|bone|gunpowder|feather|poisonous_potato|stick|.*_seeds|dirt|gravel|sand|flint|.*_sapling|.*_flower|dandelion|poppy)$/
function lootValue (items) {
  let v = 0
  for (const [n, k] of Object.entries(items || {})) v += GEAR_RE.test(n) ? 10 * k : RICH_RE.test(n) ? 3 * k : JUNK_RE.test(n) ? 0 : 0.1 * k
  return Math.round(v * 10) / 10
}
function onRespawn (c) {
  if (!c.deathInfo || !Object.keys(c.deathInfo.items).length) return
  const d = c.deathInfo; c.deathInfo = null
  const serial = c.deathSerial
  setTimeout(() => {
    if (c.dead || c.deathSerial !== serial || c.bot.isAlive === false) return
    const kept = c.act.carriedInventory()
    d.items = Object.fromEntries(Object.entries(d.items).map(([name, count]) => [name, count - (kept[name] || 0)]).filter(([, count]) => count > 0))
    if (!Object.keys(d.items).length || c.brain.has(j => j.kind === 'recover' && U.d3(j.args.pos, d.pos) < 3)) return
    if (U.flag('safety')) {
      // Drobiazgi pomijamy. Ryzyko powrotu po sprzęt bot ocenia na miejscu.
      const v = lootValue(d.items)
      if (v < 5) { c.chat.say('Zginąłem na ' + d.pos.join(' ') + ' – zostały same drobiazgi, nie wracam po nie.'); return }
    }
    if (c._askBack && c._askBack.oneHit && Date.now() - c._askBack.t < 60000) { c._askBack.t = Date.now(); c._askBack.asked = true; c.chat.say(`${c._askBack.name}, zabiłeś mnie jednym ciosem – oddasz moje rzeczy?`, { public: true }) }
    c.chat.say('Zginąłem na ' + d.pos.join(' ') + ' — idę po swoje rzeczy.')
    const job = c.brain.add('recover', d, { by: 'bot', for: 'ja', why: 'zginąłem' })
    job.cp.before = kept
    c.store.mark('zadania')
  }, 700)
}


module.exports = { gameStage, createCore, lootValue }
