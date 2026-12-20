'use strict'
// Test na sucho zakładki „Alfa”: funkcje stabilne i eksperymenty (nowe PvP, budowanie, instynkty).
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
const walk = c.move.pf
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


;(async () => {
  await sleep(150)
  await T('stare ustawienie 2.0 nie wyłącza wytwarzania narzędzi ani ochrony przed upadkiem', async () => {
    settings.lab.algo = '2.0'
    settings.lab.pinned = true
    assert(U.flag('fall') && U.flag('chains'))
    inv.clear(); give('oak_log', 3); bot.setBlock(new Vec3(3, 64, 0), 'stone')
    const r = await c.act.dig(null, { pos: [3, 64, 0] }, job('prim'))
    assert(r.ok && inv.get('wooden_pickaxe') === 1, JSON.stringify(r))
  })
  const zombie = (id, x, z, name) => { const e = { id, name: name || 'zombie', type: 'mob', position: new Vec3(x, 64, z), velocity: new Vec3(0, 0, 0), height: 1.95, isValid: true }; bot.entities[id] = e; return e }
  await T('nowe PvP: łucznik dalej wybrany przed zombie bliżej; bez eksperymentu – najbliższy', () => {
    bot.entity.position = new Vec3(0.5, 64, 0.5)
    const z = zombie(901, 4, 0); const sk = zombie(902, 0, 7, 'skeleton')
    settings.lab.pvp2 = false
    assert.strictEqual(c.combat.pickTarget(null, 12), z)
    settings.lab.pvp2 = true
    assert.strictEqual(c.combat.pickTarget(null, 12), sk)
    delete bot.entities[901]; delete bot.entities[902]
  })
  await T('nowe PvP: creeper z daleka – łuk (bierze łuk, naciąga, strzela z wyprzedzeniem), nie podchodzi', async () => {
    inv.clear(); give('bow', 1); give('arrow', 16); give('iron_sword', 1)
    let active = 0; let released = 0
    bot.activateItem = () => { active++ }; bot.deactivateItem = () => { released++ }
    bot.equip = async (it) => { bot.heldItem = it }
    const cr = zombie(903, 0.5, 12.5, 'creeper'); cr.velocity = new Vec3(0, 0, -0.1)
    c.combat.engage(cr, 'test')
    for (let i = 0; i < 40; i++) { c.combat.tick(); await sleep(2) }
    assert(bot.heldItem && bot.heldItem.name === 'bow', 'łuk w ręce: ' + (bot.heldItem && bot.heldItem.name))
    assert(active >= 1 && released >= 1, `naciągnął ${active}, wypuścił ${released}`)
    c.combat.stop(); delete bot.entities[903]
  })
  await T('nowe budowanie: plan ma pochodnie dookoła i piec w dużym domu; bez eksperymentu – nie', () => {
    const { PLANS } = require('../lib/build')
    const v2 = PLANS.duzy(true), v1 = PLANS.duzy(false)
    assert(v2.furniture.filter(f => f.outside && f.m === 'TORCH').length === 6, 'pochodnie dookoła')
    assert(v2.furniture.some(f => f.m === 'FURNACE'), 'piec')
    assert(!v1.furniture.some(f => f.outside || f.m === 'FURNACE'), 'bez eksperymentu jak dawniej')
    assert(!PLANS.dom(true).furniture.some(f => f.m === 'FURNACE'), 'mały dom bez pieca')
  })
  await T('grupa przerywa walkę, wybiera odwrót od wszystkich i omija lawę', async () => {
    const start = new Vec3(0, 64, 0)
    const lava = start.offset(1, 0, 0)
    const oldPosition = bot.entity.position
    const oldLook = bot.lookAt
    const oldControl = bot.setControlState
    const oldOwner = c.ownerEntity
    const foes = [zombie(911, -2, 0.5), zombie(912, -3, 3.5), zombie(913, -2, -2.5)]
    let heading
    const controls = new Map()
    const walked = []
    try {
      bot.entity.position = start.offset(0.5, 0, 0.5)
      bot.setBlock(lava, 'lava')
      inv.clear()
      c.ownerEntity = () => null
      c.instinct.last = {}
      const path = c.move.retreatRoute(start, foes)
      assert(path?.length > 2)
      assert(!path.some(p => p.equals(lava)), 'trasa nie wchodzi do lawy')
      assert(path.at(-1).x > 0, 'trasa idzie na otwartą stronę, z dala od grupy')

      bot.lookAt = async (target) => { heading = target }
      bot.setControlState = (key, on) => {
        controls.set(key, on)
        if (key === 'forward' && on) {
          bot.entity.position = new Vec3(heading.x, 64, heading.z)
          walked.push(bot.entity.position.floored())
        }
      }
      c.combat.engage(foes[0], 'defend')
      const reflex = c.instinct.check({ kind: 'walka' })
      assert(reflex?.urgent && reflex.kind === 'odwrót grupowy')
      await reflex.run(U.signal())
      assert(walked.length > 2 && !walked.some(p => p.equals(lava)))
      assert.strictEqual(c.combat.target, null)
      assert.strictEqual(controls.get('sprint'), false)
      assert.strictEqual(controls.get('forward'), false)
    } finally {
      bot.setBlock(lava, 'air')
      bot.entity.position = oldPosition
      bot.lookAt = oldLook; bot.setControlState = oldControl
      c.ownerEntity = oldOwner
      for (const foe of foes) delete bot.entities[foe.id]
    }
  })
  await T('gdy odwrót jest odcięty, bot może się bronić bez pogoni przez grupę', () => {
    const previous = bot.entity.position
    const oldAttack = bot.attack
    const hits = []
    const start = new Vec3(0, 64, 0)
    const foes = [zombie(914, 2.5, 0.5), zombie(915, -1.5, 0.5), zombie(916, 0.5, 2.5), zombie(917, 0.5, -1.5)]
    try {
      bot.entity.position = start.offset(0.5, 0, 0.5)
      assert.strictEqual(c.move.retreatRoute(start, foes), null)
      const target = foes[0]
      bot.attack = e => hits.push(e)
      c.combat.engage(target, 'hold')
      c.combat.tick()
      assert(!bot.pathfinder.goal, 'obrona nie zamienia się w pogoń')
      assert.strictEqual(c.combat.reason, 'hold')
      assert.strictEqual(hits.length, 1)
    } finally {
      c.combat.stop(); bot.entity.position = previous; bot.attack = oldAttack
      for (const foe of foes) delete bot.entities[foe.id]
    }
  })
  await T('zamknięcie z wodą: odruch wykopuje boczne wyjście, chronione ściany zostają', async () => {
    const start = new Vec3(-18, 64, -18)
    const east = start.offset(1, 0, 0)
    const west = start.offset(-1, 0, 0)
    const roof = start.offset(0, 2, 0)
    const walls = [east, west, start.offset(0, 0, 1), start.offset(0, 0, -1)]
    const cells = [start, start.offset(0, 1, 0), roof, ...walls.flatMap(p => [p, p.offset(0, 1, 0)])]
    const before = cells.map(p => bot.blockAt(p).name)
    const old = { dig: bot.dig, position: bot.entity.position, oxygen: bot.oxygenLevel, wet: bot.entity.isInWater }
    const originalPf = c.move.pf
    const cuts = []
    try {
      bot.entity.position = start.offset(0.5, 0, 0.5)
      bot.entity.isInWater = true; bot.oxygenLevel = 6
      inv.clear()
      bot.setBlock(start, 'water')
      bot.setBlock(start.offset(0, 1, 0), 'water')
      bot.setBlock(roof, 'dirt')
      for (const wall of walls) for (const y of [0, 1]) bot.setBlock(wall.offset(0, y, 0), 'oak_planks')
      c.instinct.last = {}
      assert.strictEqual(c.act.enclosureExit(), null, 'ściany budowli są chronione')
      bot.setBlock(west, 'dirt'); bot.setBlock(west.offset(0, 1, 0), 'dirt')
      bot.dig = async block => { cuts.push(block.position); await old.dig(block) }
      c.move.pf = async (sig, goal, moves) => {
        assert.strictEqual(moves, c.move.moves.walk)
        assert.strictEqual(bot.blockAt(west).name, 'air')
        assert.strictEqual(bot.blockAt(west.offset(0, 1, 0)).name, 'air')
        bot.entity.position = new Vec3(goal.x + 0.5, goal.y, goal.z + 0.5)
        bot.entity.isInWater = false
        return { ok: true }
      }
      // na sucho przy kopaniu schodów to nie uwięzienie, tylko praca – odruch nie może jej przerywać
      bot.setBlock(start, 'air'); bot.setBlock(start.offset(0, 1, 0), 'air')
      const working = c.instinct.check({ type: 'job', kind: 'j:1', job: { kind: 'stairs', grants: { digDown: true } } })
      assert.notStrictEqual(working?.kind, 'zamknięcie', 'kopanie schodów nie jest uwięzieniem')
      bot.setBlock(start, 'water'); bot.setBlock(start.offset(0, 1, 0), 'water'); c.instinct.last = {}
      const reflex = c.instinct.check(null)
      assert(reflex?.urgent && reflex.kind === 'zamknięcie', 'wyjście ma pierwszeństwo przed bezskutecznym pływaniem pod sufitem')
      const result = await reflex.run(U.signal())
      assert(result.ok, JSON.stringify(result))
      assert.deepStrictEqual(cuts, [west.offset(0, 1, 0), west])
      assert(bot.entity.position.floored().equals(start.offset(-2, 0, 0)))
      assert.strictEqual(bot.blockAt(roof).name, 'dirt')
      assert.strictEqual(bot.blockAt(east).name, 'oak_planks')
    } finally {
      for (const [i, p] of cells.entries()) bot.setBlock(p, before[i])
      bot.dig = old.dig; bot.entity.position = old.position; bot.oxygenLevel = old.oxygen; bot.entity.isInWater = old.wet
      c.move.pf = originalPf; c.instinct.last = {}
    }
  })
  await T('nowe instynkty: płonie, woda obok → biegnie do wody', () => {
    bot.setBlock(new Vec3(4, 63, 4), 'water'); bot.entity.onFire = true; c.instinct.last = {}
    const r = c.instinct.check(null)
    assert(r && (r.kind === 'woda' || r.kind === 'lawa'), JSON.stringify(r && r.kind))
    bot.entity.onFire = false
  })

  await T('niebezpieczne bloki: krzak malin to „ból 25” (omija), lawa śmiertelna; 2.1 = zakaz', () => {
    const p = new Vec3(14, 64, 2); bot.setBlock(p, 'sweet_berry_bush', { age: 3 })
    assert.strictEqual(c.move.danger(p), 25); assert(!c.move.fits(p), 'tu nie stanie')
    // 2.2: krzak nie jest „przejściem z bólem”, tylko blokiem do zniszczenia ZANIM bot wejdzie (pathfinder go wykopie)
    const step = c.move.moves.safe.exclusionAreasStep.map(f => f(bot.blockAt(p))).reduce((a, b) => a + b, 0)
    assert.strictEqual(step, 0, 'krzak: bez kary – zniknie przed wejściem')
    const mb = c.move.moves.safe.getBlock(p, 0, 0, 0)
    assert(!mb.safe && c.move.moves.safe.safeToBreak(mb), 'krzak do wykopania nawet bez zgody na kopanie')
    const cp = new Vec3(14, 64, 3); bot.setBlock(cp, 'cactus')
    assert.strictEqual(c.move.moves.safe.exclusionAreasStep.map(f => f(bot.blockAt(cp))).reduce((a, b) => a + b, 0), 40, 'kaktus dalej omija z bólem 40')
    bot.setBlock(cp, 'air')
    bot.setBlock(p, 'air')
  })
  await T('instynkt upadku: kopanie bloku pod sobą nad przepaścią – odmawia; nad ziemią – kopie', () => {
    const me = new Vec3(12, 70, 12); bot.entity.position = me.offset(0.5, 0, 0.5); bot.entity.onGround = true; bot.health = 20
    bot.setBlock(me.offset(0, -1, 0), 'dirt') // stoi na słupku, pod nim 5 bloków powietrza do ziemi (y 64)
    for (let y = 64; y < 69; y++) bot.setBlock(new Vec3(12, y, 12), "air")
    let f = c.act.fallRisk(me.offset(0, -1, 0))
    assert(!f.bad && f.h === 6 && f.dmg === 3, 'z 6 bloków przy pełnym życiu da się (−1,5 serca): ' + JSON.stringify(f))
    bot.health = 4; f = c.act.fallRisk(me.offset(0, -1, 0))
    assert(f.bad && /spadłbym/.test(f.why), 'przy 2 sercach – nie: ' + JSON.stringify(f))
    bot.health = 20; bot.setBlock(me.offset(0, -1, 0), 'air'); bot.entity.position = new Vec3(1.5, 64, 1.5)
  })
  await T('zmysły (2.7): syk creepera = pewny zapłon, źródło obrażeń z pakietu', () => {
    const cr = { id: 501, name: 'creeper', type: 'mob', position: new Vec3(3.5, 64, 1.5), height: 1.7, metadata: [], isValid: true }
    bot.entities[501] = cr
    const soundId = Object.values(reg.sounds).find(s => s.name === 'entity.creeper.primed').id - 1
    bot._client.emit('sound_effect', { sound: { soundId }, x: 28, y: 516, z: 12 })
    assert(c.combat.hiss.has(501), 'syk przypisany do creepera')
    assert(c.combat.perception().heard.some(h => /syk creepera/.test(h)))
    const zb = { id: 502, name: 'zombie', type: 'mob', position: new Vec3(2, 64, 2), height: 1.9, isValid: true }; bot.entities[502] = zb
    bot._client.emit('damage_event', { entityId: bot.entity.id, sourceTypeId: 1, sourceCauseId: 503, sourceDirectId: 503 })
    assert.strictEqual(c.combat.lastHurt().by, 'zombie')
    delete bot.entities[501]; delete bot.entities[502]
  })
  await T('meldunki (2.7): zadanie od AI – „zaczynam” i „gotowe” widać na czacie', async () => {
    const said0 = (bot._said || []).length
    const done = new Promise(res => { const h = (ev) => { if (ev.type === 'job_done' && ev.kind === 'goto') { U.bus.off('event', h); res(ev) } }; U.bus.on('event', h) })
    c.brain.add('goto', { pos: U.arr(bot.entity.position), range: 2 }, { by: 'sonnet', for: 'Piotrek', label: 'idę na miejsce' })
    await Promise.race([done, new Promise(r => setTimeout(r, 8000))]); await new Promise(r => setTimeout(r, 300))
    const said = (bot._said || []).slice(said0).join(' | ')
    assert(/Zaczynam: idę na miejsce/.test(said) && /Gotowe: idę na miejsce/.test(said), said)
  })
  await T('po śmierci: same drobiazgi – nie wraca; miecz i zbroja – wraca', () => {
    const { lootValue } = require('../lib/core')
    assert(lootValue({ rotten_flesh: 7, string: 3, stick: 4, spruce_planks: 1 }) < 5)
    assert(lootValue({ iron_sword: 1 }) >= 5 && lootValue({ diamond: 3, iron_ingot: 4 }) >= 20)
  })
  await T('domy: prostokąt o nieparzystych bokach, okna symetryczne', () => {
    const { styledBlueprint } = require('../lib/build')
    for (const st of ['klasyczny', 'chata', 'dworek', 'nowoczesny']) {
      const b = styledBlueprint(9, 7, st); const g = new Set(b.blocks.filter(q => q.m === 'GLASS').map(q => q.p.join(',')))
      for (const k of g) { const [x, y, z] = k.split(',').map(Number); assert(g.has([8 - x, y, z].join(',')), st + ': okno ' + k + ' bez pary') }
      assert.strictEqual(b.door[0], 4, 'drzwi na środku')
    }
  })
  await T('stoi w krzaku malin → odruch: najpierw niszczy krzak (zamiast tracić HP)', async () => {
    const p = new Vec3(16, 64, 4); bot.setBlock(p, 'sweet_berry_bush', { age: 3 }); bot.entity.position = p.offset(0.5, 0, 0.5)
    c.instinct.last = {}
    const r = c.instinct.check(null)
    assert(r && r.kind === 'kolce', JSON.stringify(r && r.kind))
    await r.run({ aborted: false })
    assert.strictEqual(bot.blockAt(p).name, 'air', 'krzak zniszczony')
  })
  await T('walka: nie cofa się w krzak malin (ani w kaktus)', () => {
    bot.entity.position = new Vec3(18.5, 64, 6.5); bot.entity.yaw = 0 // patrzy na północ (-z), „do tyłu” = +z
    bot.setBlock(new Vec3(18, 64, 7), 'sweet_berry_bush', { age: 3 })
    const pressed = {}; bot.setControlState = (k, v) => { pressed[k] = v }
    const z = zombie(921, 18.5, 4.5); z.velocity = new Vec3(0, 0, 0)
    c.combat.engage(z, 'test'); c.combat.lastAttack = c.combat.t // pasek ataku się ładuje → cofanie/krążenie
    c.combat.tick()
    assert.strictEqual(pressed.back, false, 'cofnąłby się w krzak: ' + JSON.stringify(pressed))
    c.combat.stop(); delete bot.entities[921]; bot.setControlState = () => {}
  })
  await T('budowa: dojście do bloku może usuwać przeszkody po drodze (zgoda dig), zwykłe zadanie nie', async () => {
    const calls = []; const goto = c.move.goto
    c.move.goto = async (sig, p, range, o) => { calls.push(!!(o && o.dig)); return { ok: false, why: 'test' } }
    await c.act.goNear(null, [40, 64, 40], null, Object.assign(job('build'), { grants: { dig: true } }))
    await c.act.goNear(null, [40, 64, 40], null, job('prim'))
    c.move.goto = goto
    assert(calls.slice(0, 4).every(x => x === true) && calls.slice(4).every(x => x === false), JSON.stringify(calls))
  })
  await T('podnoszenie: przedmiot przy krawędzi bloku – ostatni krok prosto na niego', async () => {
    bot.entity.position = new Vec3(30.5, 64, 30.5)
    const it = { id: 931, name: 'item', position: new Vec3(33.95, 64, 30.5), isValid: true }; bot.entities[931] = it
    const pf = c.move.pf
    c.move.pf = async (sig, goal) => { bot.entity.position = new Vec3(goal.x + 0.5 - 1, 64, goal.z + 0.5); return { ok: true } } // staje blok obok (jak pathfinder przy krawędzi)
    bot.setControlState = (k, v) => { if (k === 'forward' && v) { bot.entity.position = it.position.clone(); it.isValid = false; delete bot.entities[931] } }
    const r = await c.act.pickup(null, { radius: 8, maxMs: 4000 })
    c.move.pf = pf; bot.setControlState = () => {}
    assert(!bot.entities[931] && r.picked === 1, JSON.stringify(r))
  })
  await T('głodny bez jedzenia: sam zrywa jagody z krzaka i je (patrząc w niebo, żeby nie posadzić krzaka)', async () => {
    inv.clear(); bot.food = 6
    const bush = new Vec3(26, 64, 26); bot.setBlock(bush, 'sweet_berry_bush', { age: 3 })
    bot.entity.position = new Vec3(24.5, 64, 26.5)
    const act0 = bot.activateBlock
    bot.activateBlock = async (b) => { if (b.name === 'sweet_berry_bush') give('sweet_berries', 3); else return act0(b) }
    let pitch = null; bot.look = async (yaw, p) => { pitch = p }
    bot.consume = async () => { if (pitch !== Math.PI / 2) throw new Error('patrzy w ziemię'); give(bot.heldItem.name, -1); bot.food += 2 }
    const r = await c.JOBS.eat.run(c, job('eat'), U.signal())
    bot.activateBlock = act0
    assert(r.ok, JSON.stringify(r))
    assert(bot.food > 6 && pitch === Math.PI / 2, 'zjadł patrząc w górę')
    assert.strictEqual(bot.blockAt(bush).name, 'sweet_berry_bush', 'krzak został (zrywa, nie niszczy)')
  })
  await T('3.2.7: nic jadalnego w okolicy → bot sam idzie dalej (ruchomy radar) i znajduje krzak 70 bloków dalej, nie prosi o pomoc', async () => {
    inv.clear(); bot.food = 5
    for (const p of bot.findBlocks({ matching: (b) => b.name === 'sweet_berry_bush', maxDistance: 200, count: 50 })) bot.setBlock(p, 'air') // krzaki z poprzednich testów
    const far = new Vec3(96, 64, 26); bot.setBlock(far, 'sweet_berry_bush', { age: 3 })
    bot.entity.position = new Vec3(24.5, 64, 26.5)
    const act0 = bot.activateBlock; const goto0 = c.act.goto; const fb0 = bot.findBlocks
    const walks = []
    // świat widać tylko w promieniu wyszukiwania od miejsca, gdzie bot stoi
    bot.findBlocks = (o) => fb0.call(bot, o).filter(p => p.distanceTo(bot.entity.position) <= (o.maxDistance || 32))
    c.act.goto = async (sig, a) => { walks.push(a.pos); bot.entity.position = new Vec3(a.pos[0] + 0.5, 64, a.pos[2] + 0.5); return { ok: true } }
    const near0 = c.act.goNear; c.act.goNear = async (sig, p) => { bot.entity.position = U.v(p).offset(-0.5, 0, 0.5); return { ok: true } }
    bot.activateBlock = async (b) => { if (b.name === 'sweet_berry_bush') give('sweet_berries', 3); else return act0(b) }
    bot.look = async () => {}; bot.consume = async () => { give(bot.heldItem.name, -1); bot.food += 2 }
    // zawsze idzie najpierw na wschód, żeby test był powtarzalny
    const rnd = Math.random; Math.random = () => 0.999
    const r = await c.JOBS.eat.run(c, job('eat'), U.signal())
    Math.random = rnd; bot.activateBlock = act0; c.act.goto = goto0; c.act.goNear = near0; bot.findBlocks = fb0
    assert(walks.length >= 1, 'szukał dalej: ' + JSON.stringify(r)); assert(r.ok && bot.food > 5, JSON.stringify(r) + ' ' + JSON.stringify(walks))
    bot.setBlock(far, 'air')
  })
  await T('3.3: bez domu i bloków na noc – wkopuje się w ziemię i zamyka otwór nad głową', async () => {
    inv.clear(); const night0 = c.isNight; c.isNight = () => false // po wkopaniu od razu „rano” (bez czekania w teście)
    bot.entity.position = new Vec3(-9.5, 64, -9.5)
    const p = new Vec3(-10, 64, -10); const dig0 = bot.dig
    bot.setBlock(p.offset(0, -2, 0), 'dirt'); bot.setBlock(p.offset(0, -3, 0), 'dirt') // miękki grunt (kamień tylko z kilofem)
    bot.dig = async (b) => { await dig0(b); if (b.position.y === 61) bot.entity.position = new Vec3(-9.5, 61, -9.5) } // spada na dno
    // 3.4.1 (#58): serwer nie pozwala postawić bloku w miejscu, gdzie stoi gracz (nogi albo głowa)
    const place0 = bot.placeBlock
    bot.placeBlock = async (ref, face) => { const t = ref.position.plus(face); const f = bot.entity.position.floored(); if (t.x === f.x && t.z === f.z && (t.y === f.y || t.y === f.y + 1)) throw new Error('blok w graczu'); return place0(ref, face) }
    const r = await c.JOBS.shelter.run(c, job('shelter'), U.signal())
    bot.dig = dig0; bot.placeBlock = place0; c.isNight = night0
    assert(r.ok, JSON.stringify(r))
    assert.strictEqual(bot.blockAt(p.offset(0, -3, 0)).name, 'air', 'dół wykopany')
    assert.strictEqual(bot.blockAt(p.offset(0, -2, 0)).name, 'air', 'miejsce na głowę wolne')
    assert.notStrictEqual(bot.blockAt(p.offset(0, -1, 0)).name, 'air', 'otwór nad głową zamknięty')
    bot.setBlock(p.offset(0, -3, 0), 'stone'); bot.setBlock(p.offset(0, -1, 0), 'grass_block'); bot.setBlock(p.offset(0, -2, 0), 'stone'); bot.entity.position = new Vec3(0.5, 64, 0.5)
  })
  await T('3.3: głodny bez jedzenia – rutyna NIE maszeruje do bazy (przetrwanie przed powrotem)', async () => {
    inv.clear(); bot.food = 3; c.world.setBase([20, 64, 20])
    const goto0 = c.move.goto; let went = null; c.move.goto = async (sig, p) => { went = p; return { ok: true } }
    let text = ''
    await c.routineStep(U.signal(), (t) => { text = t })
    c.move.goto = goto0; bot.food = 20
    assert.strictEqual(went, null, 'nie poszedł do bazy'); assert(/głodny/.test(text), text)
  })
  await T('3.3: jedzenie przy braku życia – je aż do 20 (życie wraca od 18) i podaje prawdziwy stan', async () => {
    inv.clear(); give('bread', 5); bot.food = 10; bot.health = 4
    bot.look = async () => {}; bot.consume = async () => { give(bot.heldItem.name, -1); bot.food = Math.min(20, bot.food + 5) }
    const r = await c.JOBS.eat.run(c, Object.assign(job('eat'), { by: 'bot-local' }), U.signal())
    assert(r.ok && bot.food === 20, JSON.stringify(r) + ' food=' + bot.food)
    assert(/głód 20\/20, życie 4\/20/.test(r.say), r.say)
    bot.health = 20
  })
  await T('3.4.0 (#32): „jedz” przy pełnym głodzie → „Jestem najedzony”, bez błędu „Food is full”', async () => {
    inv.clear(); give('bread', 5); bot.food = 20; bot.health = 20
    bot.consume = async () => { throw new Error('Food is full') }
    const r = await c.JOBS.eat.run(c, Object.assign(job('eat'), { args: { urgent: true } }), U.signal())
    assert(r.ok && /najedzony/.test(r.say), JSON.stringify(r))
    assert.strictEqual(inv.get('bread'), 5)
  })
  await T('style domów: 4 style, żaden blok nie wisi, sufit (pierwsza warstwa dachu) pełny i równy', () => {
    const { styledBlueprint, STYLES } = require('../lib/build')
    for (const st of Object.keys(STYLES)) for (const [W, D] of [[5, 5], [7, 6], [9, 7]]) {
      const p = styledBlueprint(W, D, st); const sup = new Set(p.blocks.filter(b => b.p[1] === 0).map(b => b.p.join(',')))
      let grew = true; while (grew) { grew = false; for (const b of p.blocks) { const k = b.p.join(','); if (sup.has(k)) continue; const [x, y, z] = b.p; if ([[x, y - 1, z], [x + 1, y, z], [x - 1, y, z], [x, y, z + 1], [x, y, z - 1]].some(a => sup.has(a.join(',')))) { sup.add(k); grew = true } } }
      assert.strictEqual(p.blocks.filter(b => !sup.has(b.p.join(','))).length, 0, st + ' ' + W + 'x' + D + ': wiszące bloki')
      for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) assert(p.blocks.some(b => b.p[0] === x && b.p[1] === 4 && b.p[2] === z), st + ': dziura w suficie ' + x + ',' + z)
    }
  })
  await T('rusztowanie postawione przez pathfinder po drodze = blok roboczy bota (sprzątany po zadaniu)', async () => {
    const ref = bot.blockAt(new Vec3(-20, 63, -20)); const p = new Vec3(-20, 64, -20)
    const before = c.world.myTempBlocks().length
    bot.heldItem = { name: 'dirt' }; give('dirt', 1)
    await bot.placeBlock(ref, new Vec3(0, 1, 0)) // tak stawia pathfinder (bez zapowiedzi)
    assert(c.world.myTempBlocks().some(e => e.p.join(',') === '-20,64,-20'), 'w blokach roboczych: ' + (c.world.myTempBlocks().length - before))
    bot.setBlock(p, 'air')
  })
  await T('creeper: zapalony za blisko i za mało czasu → ucieka sprintem; niezapalony, pasek gotowy → uderza', () => {
    bot.entity.position = new Vec3(0.5, 64, -10.5); bot.entity.yaw = 0
    const pressed = {}; bot.setControlState = (k, v) => { pressed[k] = v }
    let hits = 0; bot.attack = () => { hits++ }
    const cr = zombie(941, 0.5, -12.5, 'creeper'); cr.metadata = { 16: 1 } // syczy
    c.combat.engage(cr, 'test'); c.combat.fuse.set(941, c.combat.t - 25) // zostało ~5 ticków
    c.combat.tick()
    assert(pressed.forward === true && pressed.sprint === true && hits === 0, 'ucieka: ' + JSON.stringify(pressed))
    c.combat.stop(); cr.metadata = { 16: -1 }; c.combat.fuse.clear()
    c.combat.engage(cr, 'test'); c.combat.lastAttack = -100; c.combat.retreat = 0
    c.combat.tick()
    assert.strictEqual(hits, 1, 'uderza, gdy ma czas')
    c.combat.stop(); delete bot.entities[941]; bot.setControlState = () => {}
  })
  await T('3.4.0 (#33 #34): pościg z bezpiecznymi ruchami (bez kopania); ucieczka do bazy nie prowadzi obok wroga', () => {
    bot.entity.position = new Vec3(0.5, 64, -10.5)
    const set = []; const sm = bot.pathfinder.setMovements; bot.pathfinder.setMovements = (m) => { set.push(m); return sm.call(bot.pathfinder, m) }
    bot.pathfinder.setMovements(c.move.moves.work) // poprzednie zadanie miało zgodę na kopanie
    try {
      const z = zombie(942, 0.5, -20.5); c.combat.engage(z, 'test'); c.combat.tick()
      assert.strictEqual(set[set.length - 1], c.move.moves.safe, 'pościg bez kopania')
      assert.strictEqual(c.move.moves.safe.canDig, false)
      c.combat.stop(); delete bot.entities[942]
    } finally { bot.pathfinder.setMovements = sm; bot.pathfinder.setGoal(null) }
    const V = (x, z) => new Vec3(x, 64, z); const away = c.instinct.awayFrom
    assert.strictEqual(away(V(0, 0), V(100, 0), V(3, 0)), false, 'creeper między botem a bazą')
    assert.strictEqual(away(V(0, 0), V(-100, 0), V(3, 0)), true, 'baza za plecami')
    assert.strictEqual(away(V(0, 0), V(0, 100), V(3, 5)), false, 'wróg tuż przy drodze do bazy')
    assert.strictEqual(away(V(0, 0), V(0, 100), V(10, 5)), true, 'wróg daleko od drogi do bazy')
  })
  await T('drzwi: otwarte przez bota zamyka za sobą, nawet gdy właściciel stoi obok (nie w progu)', async () => {
    // 3.4.1: bez zadań mózg sam woła rutynę (np. „wracam do bazy”), która przenosiła bota w trakcie testu – tu ją wyłączamy
    const rs0 = c.routineStep; c.routineStep = async () => false
    try {
    const d0 = new Vec3(-10, 64, -10)
    bot.setBlock(d0, 'oak_door', { facing: 'north', half: 'lower', hinge: 'left', open: false, powered: false })
    bot.setBlock(d0.offset(0, 1, 0), 'oak_door', { facing: 'north', half: 'upper', hinge: 'left', open: false, powered: false })
    bot.entity.position = new Vec3(-9.5, 64, -11.5)
    bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(-8.5, 64, -8.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } } // obok, ale nie w drzwiach
    await bot.activateBlock(bot.blockAt(d0)) // bot otwiera (jak pathfinder)
    assert.strictEqual(bot.blockAt(d0).getProperties().open, true)
    bot.entity.position = new Vec3(-9.5, 64, -7.5) // przeszedł na drugą stronę
    await sleep(500)
    assert.strictEqual(bot.blockAt(d0).getProperties().open, false, 'zamknięte za sobą')
    } finally { c.routineStep = rs0 }
  })
  await T('3.4.0 (#20): drzwi zostawione za zasięgiem ręki – bot wraca i zamyka, gdy nie ma nic pilnego', async () => {
    const d0 = new Vec3(-10, 64, -14)
    bot.setBlock(d0, 'oak_door', { facing: 'north', half: 'lower', hinge: 'left', open: false, powered: false })
    bot.setBlock(d0.offset(0, 1, 0), 'oak_door', { facing: 'north', half: 'upper', hinge: 'left', open: false, powered: false })
    bot.players.Piotrek.entity.position = new Vec3(20.5, 64, 20.5)
    bot.entity.position = new Vec3(-9.5, 64, -14.4) // stoi w progu (tu drzwi się jeszcze nie zamyka)
    // każde użycie tych drzwi: z jakiej odległości (zamknąć wolno tylko z bliska, nie „na odległość”)
    const dists = []; const act0 = bot.activateBlock
    bot.activateBlock = async (b, ...r) => { if (b && b.position && b.position.equals(d0)) dists.push(bot.entity.position.distanceTo(d0.offset(0.5, 0, 0.5))); return act0(b, ...r) }
    try {
      await bot.activateBlock(bot.blockAt(d0))
      bot.entity.position = new Vec3(-9.5, 64, -3.5) // odbiegł sprintem (11 bloków) – ręką już nie sięga
      // bez zadań rutyna mózgu sama wraca do drzwi; gdyby nie zdążyła – jeden krok rutyny wołamy sami
      let missed = false
      for (let i = 0; i < 60 && bot.blockAt(d0).getProperties().open; i++) {
        await sleep(100)
        if (c.move.missedDoors.has(U.key(d0))) missed = true
        if (i === 20 && missed) await c.routineStep(U.signal(), () => {})
      }
      assert.strictEqual(bot.blockAt(d0).getProperties().open, false, 'wrócił i zamknął')
      assert(dists.length >= 2 && dists.slice(1).every(d => d < 4.4), 'zamknął z daleka: ' + dists.map(d => d.toFixed(1)).join(', '))
      assert(!c.move.missedDoors.has(U.key(d0)))
    } finally { bot.activateBlock = act0 }
  })
  await T('3.4.0: lawa w sąsiednim bloku, o którą ciało zahacza – odruch „wychodzę z lawy” (nie tylko blok pod środkiem)', async () => {
    const feet = new Vec3(15, 64, -15); const lava = feet.offset(0, 0, 1)
    assert.strictEqual(bot.blockAt(feet).name, 'air'); assert.strictEqual(bot.blockAt(feet.offset(0, 1, 0)).name, 'air')
    const pos0 = bot.entity.position.clone()
    bot.setBlock(lava, 'lava')
    try {
      bot.entity.position = new Vec3(15.5, 64, -14.25) // środek nad powietrzem, bok ciała (z + 0,3) w lawie
      c.instinct.last = {}
      assert.strictEqual(c.instinct.touchesLava(), true)
      const r = c.instinct.check(null)
      assert(r && r.kind === 'lawa' && r.urgent, JSON.stringify(r && r.kind))
      bot.entity.position = new Vec3(15.5, 64, -14.5) // na środku bloku – już nie dotyka
      assert.strictEqual(c.instinct.touchesLava(), false)
      // pathfinder: krok w blok tuż przy lawie jest drogi (bot nie chodzi brzegiem jeziora lawy), dalej od lawy – zwykły
      const step = (p) => c.move.moves.walk.exclusionStep(bot.blockAt(p))
      assert(step(feet) >= 25, 'przy lawie: ' + step(feet)); assert.strictEqual(step(feet.offset(-3, 0, 0)), 0)
    } finally { bot.setBlock(lava, 'air'); bot.entity.position = pos0; c.instinct.last = {} }
  })
  await T('„nie wchodź do domu”: środek budowli z zakazem jest dla pathfindera nie do przejścia', () => {
    const b = c.world.addBuilding({ name: 'dom testowy', owner: 'Piotrek', made: 'Piotrek', min: [-20, 63, 20], max: [-14, 68, 26], doors: [] })
    const inside = bot.blockAt(new Vec3(-17, 64, 23))
    const cost = () => c.move.moves.safe.exclusionAreasStep.map(f => f(inside)).reduce((a, x) => a + x, 0)
    assert.strictEqual(cost(), 0)
    c.world.updateBuilding(b.id, { noEnter: true })
    assert(cost() >= 1e6, 'zakaz: ' + cost())
  })
  await T('2.9: nogi idą podczas jedzenia, a ręce są zwolnione przed dalszą pracą', async () => {
    const { GoalBlock } = c.move.goals
    const original = { moving: bot.pathfinder.isMoving, goto: bot.pathfinder.goto, consume: bot.consume, look: bot.look }
    const oldHands = c.move.walkHands
    const pos = new Vec3(4, 64, 5)
    let moved = false
    try {
      bot.entity.position = new Vec3(0, 64, 0)
      bot.food = 10
      bot.pathfinder.isMoving = () => true
      bot.pathfinder.goto = async () => {
        assert.equal(c.move.handsBusy, 'eat')
        await sleep(220)
        assert.equal(bot.heldItem.name, 'bread')
        bot.entity.position = pos
        moved = true
      }
      bot.look = () => assert.fail('jedzenie przejęło głowę')
      bot.consume = async () => {
        assert.equal(moved, false)
        await sleep(170)
        bot.food += 5
      }
      c.move.walkHands = () => ({ kind: 'eat', run: sig => c.act.eatWhileWalking(sig, { name: 'bread' }) })
      const r = await walk(U.signal(), new GoalBlock(pos.x, pos.y, pos.z), c.move.moves.safe)
      assert(r.ok)
      assert.equal(bot.food, 15)
      assert.equal(c.move.handsBusy, null)
      assert.equal(c.move.moves.walk.canOpenDoors, false)
      assert.equal(c.move.moves.walk.canDig, false)
      assert.deepStrictEqual(c.move.moves.walk.scafoldingBlocks, [])
    } finally {
      bot.pathfinder.goto = original.goto
      bot.pathfinder.isMoving = original.moving
      bot.consume = original.consume
      bot.look = original.look
      c.move.walkHands = oldHands
      bot.food = 20
    }
  })
  await T('harmonogram: marsz, czat i ręce jednocześnie, dwa użycia rąk po kolei', async () => {
    const { goto, setMovements } = bot.pathfinder
    const { equip } = bot
    const trace = []
    const pos = new Vec3(6, 64, 6)
    let movement
    let finishWalk
    const walking = new Promise(resolve => { finishWalk = resolve })
    try {
      settings.lab.channels29 = true
      inv.clear(); give('bread', 1); give('stick', 1)
      bot.entity.position = new Vec3(0, 64, 0)
      bot.pathfinder.setMovements = moves => { movement = moves }
      bot.pathfinder.goto = async () => {
        trace.push('start nóg')
        await walking
        bot.entity.position = pos
        trace.push('koniec nóg')
      }
      bot.equip = async (item, dest) => {
        trace.push('start ' + item.name)
        assert.strictEqual(c.channels.status().legs, 'goto')
        assert.strictEqual(c.channels.status().hands, 'equip')
        await sleep(55)
        await equip(item, dest)
        trace.push('koniec ' + item.name)
      }
      const accepted = await c.ops.handle({ op: 'plan', goal: 'test kanałów', steps: [{ do: 'parallel', steps: [
        { do: 'goto', pos: [6, 64, 6], walkOnly: true },
        { do: 'equip', item: 'bread' },
        { do: 'equip', item: 'stick' },
        { do: 'say', text: 'Meldunek podczas marszu' }
      ] }] })
      assert(accepted.ok)
      for (let i = 0; i < 75 && !(trace.includes('koniec stick') && (bot._said || []).includes('Meldunek podczas marszu')); i++) await sleep(20)
      assert((bot._said || []).includes('Meldunek podczas marszu'))
      assert(trace.includes('koniec stick'))
      assert.strictEqual(c.brain.brief().channels.legs, 'goto')
      finishWalk()
      for (let i = 0; i < 50 && c.brain.has(j => j.id === accepted.result.id); i++) await sleep(20)
      assert.strictEqual(c.brain.get(accepted.result.id).status, 'gotowe')
      assert.strictEqual(movement, c.move.moves.walk)
      assert.deepStrictEqual(trace, ['start nóg', 'start bread', 'koniec bread', 'start stick', 'koniec stick', 'koniec nóg'])
      assert.deepStrictEqual(c.channels.status(), {})
    } finally {
      finishWalk()
      settings.lab.channels29 = false
      bot.pathfinder.goto = goto; bot.pathfinder.setMovements = setMovements; bot.equip = equip
    }
  })
  await T('odruch czeka na zwolnienie rąk i wznawia plan bez powtarzania meldunku', async () => {
    const check = c.instinct.check
    const use = bot.activateItem
    const deactivate = bot.deactivateItem
    const trace = []
    let active = false
    let reflex = false
    try {
      settings.lab.channels29 = true
      bot.activateItem = () => { active = true; trace.push('użycie') }
      bot.deactivateItem = () => { active = false; trace.push('zwolnienie') }
      c.instinct.check = () => {
        if (reflex || !active) return null
        reflex = true
        return { kind: 'test', urgent: true, label: 'odruch testu', run: async () => {
          assert(!active)
          assert.strictEqual(c.channels.status().hands, 'odruch testu')
          trace.push('odruch')
        } }
      }
      const accepted = await c.ops.handle({ op: 'plan', goal: 'test wznowienia', steps: [{ do: 'parallel', steps: [
        { do: 'say', text: 'Tylko jeden meldunek' },
        { do: 'use', ms: 350 }
      ] }] })
      assert(accepted.ok)
      for (let i = 0; i < 90 && c.brain.has(j => j.id === accepted.result.id); i++) await sleep(20)
      assert.strictEqual(c.brain.get(accepted.result.id).status, 'gotowe')
      assert.deepStrictEqual(trace, ['użycie', 'zwolnienie', 'odruch', 'użycie', 'zwolnienie'])
      assert.strictEqual((bot._said || []).filter(s => s === 'Tylko jeden meldunek').length, 1)
    } finally {
      settings.lab.channels29 = false
      c.instinct.check = check; bot.activateItem = use; bot.deactivateItem = deactivate
    }
  })
  await T('3.0: trasa omija świeżo zmieniony blok, przełączniki są niezależne', () => {
    const start = new Vec3(8, 64, 10)
    const target = new Vec3(12, 64, 10)
    const blocker = new Vec3(10, 64, 10)
    assert(c.move.localRoute(start, target).some(p => p.equals(blocker)))
    let observed = false
    const unsub = c.world.onBlockChanged(p => { if (p.equals(blocker)) observed = true })
    try {
      bot.setBlock(blocker, 'stone')
      bot.setBlock(blocker.offset(0, 1, 0), 'stone')
      assert(observed)
      const route = c.move.localRoute(start, target)
      assert(route && route.length > 4)
      assert(!route.some(p => p.equals(blocker)))
      settings.lab.kernel30 = true
      assert(U.flag('kernel30'))
      assert(!U.flag('goals29') && !U.flag('channels29'))
      settings.lab.goals29 = true
      assert(U.flag('goals29') && !U.flag('channels29'))
      settings.lab.goals29 = false
    } finally {
      settings.lab.kernel30 = false
      unsub()
      bot.setBlock(blocker, 'air')
      bot.setBlock(blocker.offset(0, 1, 0), 'air')
    }
  })
  await T('własna trasa przechodzi przez stopień i odmawia skoku pod niskim sufitem', () => {
    const start = new Vec3(17, 64, -16)
    const upper = start.offset(1, 1, 0)
    const end = start.offset(2, 0, 0)
    bot.setBlock(upper.offset(0, -1, 0), 'stone')
    try {
      assert(c.move.localRoute(start, upper)?.[0].equals(upper))
      assert(c.move.localRoute(upper, end)?.[0].equals(end))
      bot.setBlock(start.offset(0, 2, 0), 'stone')
      assert(!c.move.localRoute(start, upper)?.[0].equals(upper), 'pod sufitem musi szukać innego przejścia')
    } finally {
      bot.setBlock(upper.offset(0, -1, 0), 'air')
      bot.setBlock(start.offset(0, 2, 0), 'air')
    }
  })
  await T('zgubiona droga pod ziemią: unika lawy, wykopuje stopnie i ponawia marsz', async () => {
    const start = new Vec3(-18, 64, -18)
    const first = start.offset(1, 1, 0)
    const second = start.offset(2, 2, 0)
    const lava = first.offset(0, 1, -1)
    const rock = [
      start.offset(0, -1, 0), start.offset(0, 2, 0), start.offset(0, 3, 0),
      first.offset(0, -1, 0), first, first.offset(0, 1, 0), first.offset(0, 2, 0),
      second.offset(0, -1, 0), second, second.offset(0, 1, 0)
    ]
    const originalGoto = c.move.goto
    const originalPf = c.move.pf
    const originalDig = bot.dig
    const originalPosition = bot.entity.position
    const stops = []
    const cuts = []
    let routes = 0
    settings.lab.kernel30 = true
    try {
      inv.clear(); give('wooden_pickaxe', 1)
      bot.entity.position = start.offset(0.5, 0, 0.5)
      for (const p of rock) bot.setBlock(p, 'stone')
      bot.setBlock(lava, 'lava')
      bot.dig = async block => { cuts.push(block.position); await originalDig(block) }
      const unsafe = await c.act.escapeUp(U.signal())
      assert.match(unsafe.why, /lawa/)
      assert.strictEqual(cuts.length, 0)
      bot.setBlock(lava, 'air')
      c.move.pf = async (sig, goal, moves) => {
        assert.strictEqual(moves, c.move.moves.walk)
        const p = new Vec3(goal.x, goal.y, goal.z)
        assert(c.move.fits(p))
        stops.push(p)
        bot.entity.position = p.offset(0.5, 0, 0.5)
        return { ok: true }
      }
      c.move.goto = async () => ++routes === 1 ? { ok: false, why: 'nie widzę drogi' } : { ok: true }
      const result = await c.act.goto(U.signal(), { pos: [-15, 68, -18] }, job('prim'))
      assert(result.ok, JSON.stringify(result))
      assert.strictEqual(routes, 2)
      assert.deepStrictEqual(stops, [first, second])
      assert(cuts.some(p => p.equals(first)))
      assert.strictEqual(bot.blockAt(start.offset(0, 3, 0)).name, 'stone', 'nie wykopał pionowego szybu')
      assert.strictEqual(bot.blockAt(second.offset(0, -1, 0)).name, 'stone', 'zostawił podłoże stopnia')
    } finally {
      settings.lab.kernel30 = false
      c.move.goto = originalGoto; c.move.pf = originalPf; bot.dig = originalDig; bot.entity.position = originalPosition
      for (const p of [...rock, lava]) bot.setBlock(p, 'air')
    }
  })
  await T('3.2.5: każdy napis interfejsu (okno, podgląd, plan do 4.0, eksperymenty) ma tłumaczenie EN/DE/ES', async () => {
    const vm = require('vm'); const fs = require('fs'); const path = require('path')
    const ui = path.join(__dirname, '..', '..', '..', 'ui')
    const box = { window: {}, document: { documentElement: {} }, NodeFilter: {} }; vm.createContext(box)
    vm.runInContext(fs.readFileSync(path.join(ui, 'i18n.js'), 'utf8'), box)
    const has = (t) => box.window.i18n.has(t)
    const PL = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/
    const texts = (file) => {
      let h = fs.readFileSync(path.join(ui, file), 'utf8')
      h = h.replace(/<(script|style|svg|code|textarea|symbol)\b[\s\S]*?<\/\1>/gi, '\n') // jak w oknie: tekst wokół <code> to osobne kawałki
      const out = []
      for (const m of h.matchAll(/(?:placeholder|title|label)="([^"]*)"/g)) out.push(m[1])
      for (const part of h.replace(/<[^>]+>/g, '\n').split('\n')) out.push(part)
      return out.map(t => t.replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()).filter(t => t && PL.test(t))
    }
    // przykłady poleceń w grze zostają po polsku (bot rozumie polski)
    const GAME = /^(np\. |e\.g\. )?(zbuduj|dodaj do listy|hej )/
    const L = require('../../defaults').LAB
    const lab = [].concat(...L.experiments.map(e => [e.name, e.desc, e.howto]), ...L.roadmap.steps.map(s => [s.what, ...(s.ideas || [])]))
    const missing = [...texts('index.html'), ...texts('podglad.html'), ...lab].filter(t => !GAME.test(t) && !has(t))
    assert.deepStrictEqual([...new Set(missing)], [], 'bez tłumaczenia: ' + JSON.stringify([...new Set(missing)]))
  })
  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
