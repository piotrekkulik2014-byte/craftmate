'use strict'
// Test na sucho eksperymentu „komendy”: budowa /fill i /setblock z OP, brak uprawnień = budowa normalna, komendy tylko od właściciela, tryb kreatywny.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb11-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const bot = makeBot(); flat(bot, 24); pathfinder(bot)
const reg = bot.registry
const Recipe = require('prismarine-recipe')(reg).Recipe
// ekwipunek i crafting jak w grze (przepisy z danych 26.1)
const inv = new Map()
const give = (name, n) => inv.set(name, (inv.get(name) || 0) + n)
bot.inventory.items = () => [...inv].filter(([, n]) => n > 0).map(([name, count]) => ({ name, count, type: reg.itemsByName[name].id }))
bot.inventory.count = (id) => inv.get(reg.items[id].name) || 0
bot.inventory.emptySlotCount = () => 30
const can = (r) => (r.delta || []).every(d => d.count >= 0 || bot.inventory.count(d.id) >= -d.count)
bot.recipesAll = (id, meta, table) => Recipe.find(id, null).filter(r => table || !r.requiresTable)
bot.recipesFor = (id, meta, n, table) => bot.recipesAll(id, meta, table).filter(can)
bot.craft = async (r) => { for (const d of r.delta) give(reg.items[d.id].name, d.count) }
const dug = []
bot.dig = async (b) => { dug.push(b.name); const drop = (reg.blocks[b.type].drops || [])[0]; bot.setBlock(b.position, 'air'); if (drop != null) give(reg.items[typeof drop === 'object' ? drop.drop : drop].name, 1) }
bot.placeBlock = async (ref, face) => { bot.setBlock(ref.position.plus(face), bot.heldItem.name); give(bot.heldItem.name, -1) }
bot.equip = async (it) => { bot.heldItem = it }

const store = createStore(U.MEM)
const settings = { lab: { algo: '2.2' } }
const c = createCore(bot, store, { CFG: { leashFar: 100, leashNear: 60 }, flags: { idleWork: false }, settings: () => settings })
c.chat.gap = 5; c.act.settleMs = 0
const standable = (p) => c.move.fits(p)
c.move.pf = async (sig, goal) => {
  for (let r = 0; r <= 8; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -3; dy <= 3; dy++) for (let dz = -r; dz <= r; dz++) {
    const p = new Vec3(Math.floor(goal.x || 0) + dx, Math.floor(goal.y != null ? goal.y : 64) + dy, Math.floor(goal.z || 0) + dz)
    if (standable(p) && goal.isEnd(p)) { bot.entity.position = p.offset(0.5, 0, 0.5); await sleep(2); return { ok: true } }
  }
  return { ok: false, why: 'brak miejsca (test)' }
}
const tree = (x, z, h) => { for (let y = 64; y < 64 + h; y++) bot.setBlock(new Vec3(x, y, z), 'oak_log', null, true) }
const job = (kind) => ({ id: 99, kind, for: 'Piotrek', by: 'bot-local', grants: {}, cp: {}, args: {} })



// udawany serwer: wykonuje /fill i /setblock (gdy bot ma OP)
let op = true; const sent = []
bot.chat = (s) => {
  bot._said = (bot._said || []).concat([s])
  if (!s.startsWith('/')) return
  sent.push(s); if (!op) return
  const a = s.slice(1).split(' '); const n = (i) => Number(a[i])
  const block = (t) => { const m = t.match(/^([a-z_]+)(\[(.*)\])?$/); const props = {}; if (m[3]) for (const kv of m[3].split(',')) { const [k, v] = kv.split('='); props[k] = v === 'true' ? true : v === 'false' ? false : v } return [m[1], m[3] ? props : null] }
  if (a[0] === 'setblock') { const [nm, pr] = block(a[4]); try { bot.setBlock(new Vec3(n(1), n(2), n(3)), nm, pr) } catch (e) { bot.setBlock(new Vec3(n(1), n(2), n(3)), nm) } }
  if (a[0] === 'fill') {
    const [nm] = block(a[7]); const onlyAir = a[8] === 'replace' && a[9] === 'air'
    for (let x = Math.min(n(1), n(4)); x <= Math.max(n(1), n(4)); x++) for (let y = Math.min(n(2), n(5)); y <= Math.max(n(2), n(5)); y++) for (let z = Math.min(n(3), n(6)); z <= Math.max(n(3), n(6)); z++) {
      const p = new Vec3(x, y, z); const cur = bot.blockAt(p); if (onlyAir && cur && cur.name !== 'air') continue; bot.setBlock(p, nm)
    }
  }
}
c.chat.cmdGap = 1

;(async () => {
  await sleep(150)
  await T('z OP: dom komendami w chwilę, każdy blok sprawdzony, zadanie gotowe', async () => {
    settings.lab.commands = true
    bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(0.5, 64, -8.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
    const t0 = Date.now()
    const done = new Promise(res => { const h = (ev) => { if (ev.type === 'job_done' && ev.kind === 'build') { U.bus.off('event', h); res(ev) } }; U.bus.on('event', h) })
    c.brain.add('build', { plan: 'dom', wood: 'oak' }, { by: 'bot-local', for: 'Piotrek', label: 'buduję dom' })
    const ev = await Promise.race([done, sleep(40000).then(() => null)])
    assert(ev && ev.ok, 'zadanie: ' + JSON.stringify(ev))
    assert(sent.some(s => s.startsWith('/fill')) && sent.length < 80, 'komend: ' + sent.length)
    assert(Date.now() - t0 < 30000)
    const b = c.world.buildings().find(x => x.made === 'Claude'); assert(b && b.status === 'gotowy', JSON.stringify(b && b.status))
  })
  await T('bez OP: zauważa brak uprawnień i mówi, że buduje normalnie', async () => {
    op = false; sent.length = 0
    const cpj = { id: 77, kind: 'build', for: 'Piotrek', by: 'bot-local', grants: {}, cp: { origin: [12, 64, 12], wood: 'oak' }, args: { plan: 'dom', wood: 'oak' } }
    c.world.addBuilding({ name: 'test', owner: 'Piotrek', made: 'Claude', plan: 'dom', wood: 'oak', origin: [12, 64, 12], min: [11, 64, 11], max: [17, 72, 17], doors: [] })
    const said0 = (bot._said || []).length
    const sig = U.signal(); setTimeout(() => sig.abort('test'), 4500)
    await c.JOBS.build.run(c, cpj, sig).catch(() => {})
    assert((bot._said || []).slice(said0).some(s => /uprawnie/.test(s)), (bot._said || []).slice(-3).join(' | '))
    op = true
  })
  await T('strefa miasta: rogi od właściciela, w strefie nie kopie ziemi; kreatywny bez odruchów', async () => {
    bot.players.Piotrek.entity.position = new Vec3(-20.5, 64, -20.5)
    assert(/Róg A miasta „Kokosowo”/.test(c.commands.handle('róg A miasta Kokosowo').reply || ''))
    bot.players.Piotrek.entity.position = new Vec3(-5.5, 64, -5.5)
    c.commands.handle('róg C miasta Kokosowo')
    assert.strictEqual(c.world.townAt(new Vec3(-10, 64, -12)), 'kokosowo')
    assert(c.world.keepPretty(new Vec3(-10, 63, -12), 'grass_block') && !c.world.keepPretty(new Vec3(-10, 50, -12), 'stone'))
    assert(/kokosowo/i.test(c.commands.handle('jakie miasta').reply || ''))
    bot.game.gameMode = 'creative'; assert(c.creative() && c.instinct.check(null) === null && c.needs(null) === null)
    bot.game.gameMode = 'survival'
  })
  await T('kreatywny + komendy: stawianie /setblock, obszar jednym /fill (zadanie właściciela)', async () => {
    settings.lab.commands = true; bot.game.gameMode = 'creative'; const had = bot.creative; bot.creative = bot.creative || {}; c._cmdPerm = true
    sent.length = 0
    const job = { id: 900, kind: 'plan', by: 'sonnet', for: 'Piotrek', grants: {}, cp: {} }
    const r = await c.act.place(U.signal(), { pos: [30, 64, 30], item: 'stone' }, job)
    assert(r.ok && r.cmd && sent.some(x => x.startsWith('/setblock 30 64 30 stone')), JSON.stringify(r) + ' ' + sent.join(' | '))
    const r2 = await c.act.placeArea(U.signal(), { from: [30, 65, 30], to: [32, 66, 31], item: 'oak_planks' }, job)
    assert(r2.ok && r2.cmd && sent.some(x => x.startsWith('/fill 30 65 30 32 66 31 oak_planks')), JSON.stringify(r2) + ' ' + sent.join(' | '))
    const own = { id: 901, kind: 'plan', by: 'bot', for: 'baza', grants: {}, cp: {} }; assert(!c.act.useCmds(own), 'własny pomysł bota – bez komend')
    bot.game.gameMode = 'survival'; bot.creative = had
  })
  await T('komendy przez bota tylko od właściciela', async () => {
    sent.length = 0
    bot.players.Kolega = { username: 'Kolega', entity: { position: new Vec3(2, 64, 2), height: 1.8, type: 'player', username: 'Kolega', isValid: true } }
    bot.emit('chat', 'Kolega', 'Claude komenda: time set day'); await sleep(80)
    assert(!sent.length, 'kolega nie może: ' + sent.join(','))
    bot.emit('chat', 'Piotrek', 'komenda: time set day'); await sleep(80)
    assert(sent.includes('/time set day'), sent.join(','))
    settings.lab.commands = false; sent.length = 0
    bot.emit('chat', 'Piotrek', 'komenda: time set night'); await sleep(80)
    assert(!sent.length, 'wyłączone = nic')
  })
  await T('tryb kreatywny: brakujący blok bierze z ekwipunku kreatywnego (nie zbiera)', async () => {
    settings.lab.commands = true; bot.game.gameMode = 'creative'
    const given = []
    bot.creative = { setInventorySlot: async (slot, item) => { given.push(item.name); give(item.name, item.count) } }
    inv.clear()
    const r = await c.act.obtain(null, { item: 'stone_bricks', count: 10 }, job('prim'))
    assert(r.ok && given.includes('stone_bricks') && inv.get('stone_bricks') >= 10, JSON.stringify([r, given]))
    bot.game.gameMode = 'survival'; settings.lab.commands = false
  })
  // ---------- 3.0.0 ----------
  await T('3.0 broń: jeden wróg → siekiera, wróg z mieczem albo grupa → miecz', async () => {
    inv.clear(); give('stone_axe', 1); give('stone_sword', 1)
    const zombie = { id: 700, name: 'zombie', type: 'hostile', position: bot.entity.position.offset(2, 0, 0), height: 1.9, isValid: true }
    assert.strictEqual(c.combat.pickWeapon(zombie).name, 'stone_axe')
    assert.strictEqual(c.combat.pickWeapon(Object.assign({}, zombie, { heldItem: { name: 'iron_sword' } })).name, 'stone_sword')
    bot.entities[701] = Object.assign({}, zombie, { id: 701 }); bot.entities[702] = Object.assign({}, zombie, { id: 702, position: bot.entity.position.offset(-2, 0, 0) })
    try { assert.strictEqual(c.combat.pickWeapon(zombie).name, 'stone_sword', 'grupa → miecz') } finally { delete bot.entities[701]; delete bot.entities[702] }
  })
  await T('3.0 obrona: 1. cios gracza = przypadek, 2. = obrona; właściciel nigdy wrogiem', async () => {
    assert.strictEqual(c.combat.playerHit('Zbyszek'), 'accident')
    assert(!c.combat.isEnemy({ type: 'player', username: 'Zbyszek', position: bot.entity.position }))
    assert.strictEqual(c.combat.playerHit('Zbyszek'), 'defend')
    assert(c.combat.isEnemy({ type: 'player', username: 'Zbyszek', position: bot.entity.position }), 'po 2. ciosie broni się')
    assert.strictEqual(c.combat.playerHit('Piotrek'), null); c.combat.playerHit('Piotrek')
    assert(!c.combat.isEnemy({ type: 'player', username: 'Piotrek', position: bot.entity.position }), 'właściciel nietykalny')
    c.combat.forgive('Zbyszek')
    settings.behavior = { selfDefense: false }
    c.combat.playerHit('Heniek'); assert.strictEqual(c.combat.playerHit('Heniek'), 'leave', 'obrona wyłączona → odchodzi')
    settings.behavior = {}
  })
  await T('3.0 miejsca głosem: jedno takie → od razu; kilka → wioska, potem pytanie', async () => {
    bot.players.Piotrek = bot.players.Piotrek || { username: 'Piotrek', entity: { position: new Vec3(0, 64, 0), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
    const r1 = c.commands.handle('tu jest dom kowala'); assert(r1.handled && /dom kowala/.test(r1.reply), JSON.stringify(r1))
    const p1 = c.world.place('dom kowala'); assert(p1 && !p1.ask, 'jeden → od razu')
    c.world.addSpot('kuźnia', new Vec3(5, 64, 5), 'Gugunule'); c.world.addSpot('kuźnia', new Vec3(900, 64, 900), 'Tataralandia')
    const amb = c.world.findSpot('kuźnia', new Vec3(2000, 64, 2000)); assert(amb && amb.ask && /Gugunule/.test(amb.ask) && /Tataralandia/.test(amb.ask), JSON.stringify(amb))
    const near = c.world.findSpot('kuźni', new Vec3(10, 64, 10)); assert(near && near.pos && near.pos[0] === 5, 'najbliższa w promieniu 500 – bez pytania')
  })
  await T('3.0 etap gry i lekcje', async () => {
    const st = c.gameStage(); assert(/Dzień/.test(st.text), st.text)
    const r = c.commands.handle('jak nam idzie'); assert(r.handled && /Dzień/.test(r.reply))
    const L = store.get('lekcje', () => ({ list: [] })); assert(Array.isArray(L.list))
  })
  await T('3.0.1 „spal dom Janka”: tylko właściciel, zadanie z pytaniem „na pewno?”', async () => {
    c.world.addBuilding({ name: 'dom Janka', owner: 'Janek', made: 'wykryta', min: [40, 64, 40], max: [45, 68, 45], doors: [], status: 'gotowy' })
    c._asker = 'Obcy'; const r0 = c.commands.handle('spal dom Janka'); c._asker = null
    assert(r0.handled && /tylko na polecenie/.test(r0.reply), JSON.stringify(r0))
    const r = c.commands.handle('spal dom Janka'); assert(r.handled, JSON.stringify(r))
    const j = c.brain.jobs().find(x => x.kind === 'burn'); assert(j && /Janka/.test(j.label), JSON.stringify(c.brain.jobs().map(x => x.label)))
    c.brain.cancel(j.id, 'test')
  })
  await T('3.0.1 wyrównanie terenu: bez płaskiego miejsca wybiera nierówne (do 3) z najmniejszą robotą, drzewa nie przeszkadzają', async () => {
    const J = require('../lib/build').createBuildJob()
    const plan = require('../lib/build').PLANS.dom(false)
    const changed = []
    for (let x = -30; x <= 30; x++) for (let z = -30; z <= 30; z++) if ((x + z) % 2 === 0) for (const y of [64, 65]) { const p = new Vec3(x, y, z); if (bot.blockAt(p).name === 'air') { bot.setBlock(p, 'dirt'); changed.push(p) } }
    bot.setBlock(new Vec3(8, 66, 2), 'oak_log'); changed.push(new Vec3(8, 66, 2))
    const placedAt = c.world.placedAt; c.world.placedAt = () => false // teren testowy stawiany ręcznie – traktuj jak naturalny
    try {
      const site = J._findSite(c, plan, new Vec3(0, 64, 0))
      assert(site && site.leveling, 'nierówny teren → miejsce do wyrównania: ' + JSON.stringify(site))
      assert(site.y >= 64 && site.y <= 66, 'poziom podłogi: ' + site.y)
    } finally { c.world.placedAt = placedAt; for (const p of changed) bot.setBlock(p, 'air') }
  })
  await T('3.1 uczenie w grze: udany plan modelu zostaje umiejętnością (×2 przy powtórce)', async () => {
    const steps = [{ do: 'say', text: 'raz' }, { do: 'wait', ms: 10 }]
    for (let i = 0; i < 2; i++) {
      const j = c.brain.add('plan', { goal: 'Powitanie gracza', steps }, { by: 'sonnet', for: 'Piotrek' })
      for (let k = 0; k < 60 && c.brain.jobs().some(x => x.id === j.id); k++) await sleep(50)
    }
    const K = store.get('umiejetnosci', () => ({ list: [] })).list
    const sk = K.find(x => x.key === 'powitanie gracza'); assert(sk && sk.uses === 2 && sk.steps.length === 2, JSON.stringify(K))
  })
  await T('3.2.4: wynik komendy i komunikaty serwera to nie wiadomości gracza (rozpoznanie po typie, nie po tekście)', async () => {
    const { parseChat } = require('../lib/chat')
    const ChatMessage = require('prismarine-chat')('1.20.4')
    const b = { players: { Piotrek: { username: 'Piotrek', uuid: 'u-1' }, Craftmate: { username: 'Craftmate', uuid: 'u-2' } } }
    const M = (j) => ChatMessage.fromNotch(JSON.stringify(j))
    const tr = (key, ...w) => M({ translate: key, with: w.map(x => typeof x === 'string' ? { text: x } : x) })
    // prawdziwa rozmowa
    assert.deepStrictEqual(parseChat(b, tr('chat.type.text', 'Piotrek', 'zbuduj dom'), 'chat', 'u-1'), { username: 'Piotrek', text: 'zbuduj dom', direct: false })
    assert.deepStrictEqual(parseChat(b, tr('commands.message.display.incoming', 'Piotrek', 'co masz'), 'chat', 'u-1'), { username: 'Piotrek', text: 'co masz', direct: true })
    assert.strictEqual(parseChat(b, M({ text: '<Piotrek> hej' }), 'system', null).text, 'hej', 'serwer z wtyczką czatu (zwykły tekst)')
    // to NIE są pytania: wynik komend (też komend bota), ogłoszenia, /me, śmierci
    assert.strictEqual(parseChat(b, tr('chat.type.admin', 'Piotrek', tr('commands.time.set', '1000')), 'system', null), null)
    assert.strictEqual(parseChat(b, M({ text: '[Piotrek: Set the time to 1000]' }), 'system', null), null, 'admin jako zwykły tekst')
    assert.strictEqual(parseChat(b, tr('commands.give.success.single', '64', '[Stone]', 'Craftmate'), 'system', null), null)
    assert.strictEqual(parseChat(b, tr('commands.gamemode.success.self', 'Creative Mode'), 'system', null), null)
    assert.strictEqual(parseChat(b, tr('chat.type.announcement', 'Piotrek', 'hej'), 'chat', 'u-1'), null, '/say')
    assert.strictEqual(parseChat(b, tr('chat.type.emote', 'Piotrek', 'macha'), 'chat', 'u-1'), null, '/me')
    assert.strictEqual(parseChat(b, tr('death.attack.mob', 'Piotrek', 'Zombie'), 'system', null), null)
    assert.strictEqual(parseChat(b, M({ text: 'Piotrek: nie ma takiego gracza' }), 'game_info', null), null, 'pasek nad hotbarem')
    assert.strictEqual(parseChat(b, M({ text: 'Obcy: hej' }), 'system', null), null, 'tylko gracze z listy')
  })
  await T('3.4.0: „nie kop w dół”, „dom gotowy?”, filtr słów, wyniki komend, szept zgodny z serwerem (#25 #26 #27 #19 #23)', async () => {
    const stairs = () => c.brain.jobs().filter(j => j.kind === 'stairs' && ['czeka', 'trwa', 'wstrzymane'].includes(j.status))
    c.brain.cancel('all', 'test')
    for (const t of ['nie kop w dół', 'zrób schody do domu', 'zrób schody na górę', 'tylko nie kop w dół']) { c.commands.handle(t); assert(!stairs().length, t) }
    c.commands.handle('kop schody w dół 3'); assert(stairs().length === 1, 'zwykłe polecenie dalej działa'); c.brain.cancel('all', 'test')
    // #26: pytanie o dom nie przerywa budowy
    const id = c.world.addBuilding({ name: 'mały dom', owner: 'Piotrek', made: 'Claude', plan: 'maly', origin: [5, 64, 5], min: [4, 64, 4], max: [12, 70, 10], doors: [], status: 'w budowie', t: Date.now() + 1e6 }).id
    for (const q of ['dom gotowy?', 'czy dom jest gotowy', 'czy dom już gotowy?']) {
      const r = c.commands.handle(q); assert(r.handled && !/Zapisane/.test(r.reply), q + ' → ' + r.reply)
      assert.strictEqual(c.world.buildings().find(b => b.id === id).status, 'w budowie', q)
    }
    assert(/Zapisane/.test(c.commands.handle('dom gotowy').reply || ''), 'polecenie „dom gotowy” dalej zapisuje')
    c.world.removeBuilding(id)
    // #27: zwykłe słowa zostają, nazwy modeli i „przekazuję do mózgu” wypadają
    assert.strictEqual(c.chat.clean('Opuszczam kopalnię. Idę do bazy.'), 'Opuszczam kopalnię. Idę do bazy.')
    assert.strictEqual(c.chat.clean('Przekazuję ci 10 desek.'), 'Przekazuję ci 10 desek.')
    assert.strictEqual(c.chat.clean('Zapytam Opusa. Zaraz wracam.'), 'Zaraz wracam.')
    assert.strictEqual(c.chat.clean('Przekazuję to do drugiego mózgu. Idę.'), 'Idę.')
    assert.strictEqual(c.chat.clean('Przekazuję to, zaraz będzie. Hej'), 'Hej')
    assert.strictEqual(c.chat.clean('Ok, przekazuję.'), 'Ok.')
    for (const t of ['zrób kopalnię', 'kop schody', 'zejdź na dół']) { c.brain.cancel('all', 'test'); c.commands.handle(t); assert(stairs().length === 1, t) }
    c.brain.cancel('all', 'test')
    // #19: wynik komendy (klucz commands.*, chat.type.admin) to nie pytanie; zwykły czat i szept tak
    const seen = []; const h0 = c.commands.handle; c.commands.handle = (t) => { seen.push(t); return { handled: true, reply: null } }
    try {
      bot.emit('chat', 'Piotrek', 'Set the time to 1000', 'chat.type.admin', { toString: () => '[Piotrek: Set the time to 1000]' })
      bot.emit('chat', 'Piotrek', 'macha', 'chat.type.emote', { toString: () => '* Piotrek macha' })
      bot.emit('chat', 'Piotrek', 'Set the time to 1000', undefined, { toString: () => '[Piotrek: Set the time to 1000]' })
      assert(!seen.length, 'wyniki komend wzięte za pytania: ' + seen.join(' | '))
      bot.emit('chat', 'Piotrek', 'co masz', 'chat.type.text', { toString: () => '<Piotrek> co masz' })
      bot.emit('chat', 'Piotrek', 'co robisz', undefined, { toString: () => '[VIP] Piotrek » co robisz' })
      bot.emit('whisper', 'Piotrek', 'jak nam idzie', 'commands.message.display.incoming', { toString: () => 'Piotrek whispers to you: jak nam idzie' })
      assert.deepStrictEqual(seen, ['co masz', 'co robisz', 'jak nam idzie'])
    } finally { c.commands.handle = h0 }
    // #23: szept komendą, którą serwer ma
    const cmds = (...names) => ({ rootIndex: 0, nodes: [{ children: names.map((_, i) => i + 1) }, ...names.map(name => ({ children: [], extraNodeData: { name } }))] })
    const sb = settings.behavior; settings.behavior = { whisper: true }
    bot.players.Piotrek = bot.players.Piotrek || { username: 'Piotrek' }
    const said = () => (bot._said || []).slice(-1)[0]
    const w0 = bot.whisper; bot.whisper = (to, t) => { bot._said = (bot._said || []).concat(['/tell ' + to + ' ' + t]) }
    try {
      bot._client.emit('declare_commands', cmds('help', 'msg', 'w')); c.chat.say('raz', { to: 'Piotrek' }); await sleep(30)
      assert.strictEqual(said(), '/msg Piotrek Raz')
      bot._client.emit('declare_commands', cmds('help', 'spawn')); c.chat.say('dwa', { to: 'Piotrek' }); await sleep(30)
      assert.strictEqual(said(), 'Dwa', 'bez komendy szeptu → publicznie')
      bot._client.emit('declare_commands', cmds('tell', 'msg')); c.chat.say('trzy', { to: 'Piotrek' }); await sleep(30)
      assert.strictEqual(said(), '/tell Piotrek Trzy')
    } finally { settings.behavior = sb; bot.whisper = w0 }
  })
  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
