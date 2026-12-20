'use strict'
// TEST NA PRAWDZIWYM SERWERZE (GitHub Actions, 2.7): pobiera oficjalny serwer Minecraft (Mojang), uruchamia go
// lokalnie (offline, płaski świat), łączy bota przez mineflayer z naszymi poprawkami bibliotek i sprawdza to,
// czego „udawany świat” w testach nie pokaże:
//   1. połączenie i wejście do świata,
//   2. kopanie: czas z serwera vs czas wyliczony przez bota (błąd „kopie 5× dłużej”) – z siekierą i ręką,
//   3. stawianie: 8 bloków szybko po sobie – czy żaden nie przepadł (błąd „pomija bloki”),
//   4. dźwięki: syk zapalonego creepera i wybuch (percepcja 2.7) + który indeks metadanych to „zapalony”,
//   5. źródło obrażeń: pakiet damage_event po /damage.
//   6. wyjście z mokrego zamknięcia i odwrót przed grupą zombie,
//   7. (3.5) wyjście z dołu bez sufitu – sucho i z wodą przy nogach; węgiel z rudy w ścianie trafia do plecaka.
// Wynik: raport w konsoli i w pliku dist/test-serwer.json. Kod wyjścia ≠ 0, gdy zawiodą podstawowe testy ruchu lub przetrwania.
// Użycie: node build/test-serwer.js [wersja]   (domyślnie najnowsza 26.1.x z listy Mojanga)
const fs = require('fs')
const path = require('path')
const os = require('os')
const https = require('https')
const { spawn } = require('child_process')

const ROOT = path.join(__dirname, '..')
const PORT = 25599
const NAME = 'TestBot'
const out = { version: null, checks: {}, notes: [] }
const ok = (k, v, note) => { out.checks[k] = { ok: !!v, note: note || '' }; console.log((v ? '✓ ' : '✗ ') + k + (note ? ' – ' + note : '')) }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

function get (url, file) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return resolve(get(res.headers.location, file))
      if (res.statusCode !== 200) return reject(new Error(url + ': HTTP ' + res.statusCode))
      if (file) { const f = fs.createWriteStream(file); res.pipe(f); f.on('finish', () => f.close(() => resolve(file))) } else { let b = ''; res.on('data', d => { b += d }); res.on('end', () => resolve(JSON.parse(b))) }
    }).on('error', reject)
  })
}

async function main () {
  const want = process.argv[2]
  const man = await get('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')
  const v = want ? man.versions.find(x => x.id === want) : man.versions.find(x => /^26\.1(\.\d+)?$/.test(x.id))
  if (!v) throw new Error('nie ma wersji ' + (want || '26.1.x') + ' na liście Mojanga')
  out.version = v.id
  const meta = await get(v.url)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-test-'))
  console.log('Serwer ' + v.id + ' → ' + dir)
  await get(meta.downloads.server.url, path.join(dir, 'server.jar'))
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
  fs.writeFileSync(path.join(dir, 'server.properties'), [
    'online-mode=false', 'server-ip=127.0.0.1', 'server-port=' + PORT, 'level-type=minecraft\\:flat', 'spawn-protection=0', 'difficulty=easy',
    'spawn-monsters=false', 'generate-structures=false', 'view-distance=4', 'simulation-distance=4', 'gamemode=survival', 'motd=craftmate-test'
  ].join('\n') + '\n')
  const srv = spawn('java', ['-Xmx1500M', '-jar', 'server.jar', 'nogui'], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] })
  let log = ''
  srv.stdout.on('data', d => { log += d; process.stdout.write('[serwer] ' + d) })
  srv.stderr.on('data', d => { log += d })
  const cmd = (c) => srv.stdin.write(c + '\n')
  const t0 = Date.now(); while (!/Done \(/.test(log)) { if (Date.now() - t0 > 300000 || srv.exitCode != null) throw new Error('serwer nie wstał'); await sleep(500) }

  require(path.join(ROOT, 'app/core/v2/lib/patches.js')) // nasze poprawki bibliotek – tak jak w aplikacji
  const mineflayer = require('mineflayer')
  // Test uruchamia konkretną wersję serwera i może od razu użyć jej protokołu.
  const bot = mineflayer.createBot({ host: '127.0.0.1', port: PORT, username: NAME, auth: 'offline', version: v.id })
  const errors = []
  bot.on('error', e => errors.push(e.message)); bot.on('kicked', r => errors.push('kick: ' + JSON.stringify(r)))
  const spawned = await Promise.race([new Promise(r => bot.once('spawn', () => r(true))), sleep(60000).then(() => false)])
  ok('połączenie i spawn', spawned, spawned ? 'wersja ' + bot.version : errors.join('; '))
  if (!spawned) { srv.kill(); return finish(1) }
  await sleep(2000)
  // #18: na 26.1.x „spawn-monsters=false” w server.properties nie wyłącza potworów (gamerule spawn_monsters zostaje true),
  // przez co slime losowo zabijał bota w scenariuszu z łóżkiem → gamerule wprost + sprzątnięcie tego, co już się pojawiło
  cmd('op ' + NAME); cmd('time set day'); cmd('gamerule spawn_monsters false'); cmd('kill @e[type=!player]'); await sleep(800)
  const Vec3 = require('vec3').Vec3
  const me = bot.entity.position.floored()

  // --- 2. kopanie: czas serwera vs czas wyliczony ---
  cmd(`give ${NAME} iron_axe`); cmd(`give ${NAME} oak_planks 32`); await sleep(800)
  const digTest = async (label, tool) => {
    const p = me.offset(2, 0, 0)
    cmd(`setblock ${p.x} ${p.y} ${p.z} oak_planks`); await sleep(600)
    const it = tool ? bot.inventory.items().find(i => i.name === tool) : null
    if (it) await bot.equip(it, 'hand'); else await bot.unequip('hand').catch(() => {})
    await sleep(300)
    const b = bot.blockAt(p); const expect = bot.digTime(b); const t = Date.now()
    try { await Promise.race([bot.dig(b, true), sleep(20000).then(() => { throw new Error('timeout') })]) } catch (e) { return ok('kopanie ' + label, false, e.message) }
    const took = Date.now() - t; const ratio = took / Math.max(50, expect)
    out.notes.push({ dig: label, expectMs: expect, tookMs: took, held: bot.heldItem && bot.heldItem.name, onGround: bot.entity.onGround })
    ok('kopanie ' + label, ratio < 2, `oczekiwane ${expect} ms, serwer ${took} ms (×${ratio.toFixed(1)}), w ręce: ${bot.heldItem ? bot.heldItem.name : 'nic'}`)
  }
  await digTest('siekierą', 'iron_axe')
  await digTest('ręką', null)

  // --- 3. stawianie: 8 bloków szybko po sobie, żaden nie może przepaść ---
  const planks = bot.inventory.items().find(i => i.name === 'oak_planks')
  if (planks) await bot.equip(planks, 'hand')
  let placed = 0; const spots = []
  for (let i = 0; i < 8; i++) {
    const p = me.offset(-2 + (i % 4), 0, 2 + Math.floor(i / 4)); spots.push(p)
    const ref = bot.blockAt(p.offset(0, -1, 0))
    try { await bot.lookAt(p.offset(0.5, 0, 0.5), true); await bot.placeBlock(ref, new Vec3(0, 1, 0)); placed++ } catch (e) {}
  }
  await sleep(1500)
  const stand = spots.filter(p => { const b = bot.blockAt(p); return b && b.name === 'oak_planks' }).length
  ok('stawianie 8 bloków szybko', stand === 8, `stoi ${stand}/8 (placeBlock zgłosił ${placed})`)

  // --- 4. Creeper sam rozpoczyna odliczanie, więc serwer wysyła naturalny dźwięk ---
  const { createCombat } = require('../app/core/v2/lib/combat')
  const sensor = createCombat(bot, {})
  let explosion = false
  bot._client.once('explosion', () => { explosion = true })
  const cp = bot.entity.position.offset(2, 0, 0)
  cmd(`summon creeper ${cp.x} ${cp.y} ${cp.z} {ExplosionRadius:0b}`)
  let primed = false
  for (let n = 0; n < 60 && !explosion; n++) {
    const creeper = Object.values(bot.entities).find(e => e.name === 'creeper')
    if (sensor.creeperPrimed(creeper)) primed = true
    await sleep(100)
  }
  ok('metadane: zapalony creeper', primed)
  const heard = sensor.senses.heard.filter(e => e.what === 'syk creepera')
  ok('dźwięk: syk creepera', heard.length > 0, heard.map(e => e.sound).join(', '))
  ok('dźwięk: wybuch', explosion)
  sensor.dispose()

  // --- 5. źródło obrażeń ---
  cmd(`gamemode survival ${NAME}`); await sleep(500)
  const dmg = new Promise(r => { bot._client.once('damage_event', (pk) => r(pk)); setTimeout(() => r(null), 5000) })
  cmd(`damage ${NAME} 2 minecraft:cactus`)
  const pk = await dmg
  ok('źródło obrażeń (damage_event)', !!pk && pk.entityId === bot.entity.id, pk ? 'typ obrażeń id ' + pk.sourceTypeId : 'brak pakietu')

  // --- 6. Przetrwanie: mokre zamknięcie i odwrót przed grupą ---
  bot.loadPlugin(require('mineflayer-pathfinder').pathfinder)
  const U = require('../app/core/v2/lib/util')
  const { createStore } = require('../app/core/v2/lib/store')
  const { createCore } = require('../app/core/v2/lib/core')
  U.init(path.join(dir, 'bot'))
  const core = createCore(bot, createStore(U.MEM), { CFG: {}, flags: { idleWork: false }, settings: () => ({}) })
  core.brain.stop() // Wywołujemy odruch po przygotowaniu każdego scenariusza.
  const at = p => [p.x, p.y, p.z].join(' ')
  const teleport = p => cmd(`tp ${NAME} ${at(p.offset(0.5, 0, 0.5))}`)
  const scenario = async (label, run) => {
    const sig = U.signal()
    const timeout = setTimeout(() => sig.abort('limit czasu scenariusza'), 30000)
    try { await run(sig); ok(label, true) } catch (e) { ok(label, false, e.message) } finally { clearTimeout(timeout); core.move.stop() }
  }
  try {
    await scenario('wyjście z zamknięcia z wodą', async (sig) => {
      const room = me.offset(18, 0, 0)
      const east = room.offset(1, 0, 0)
      for (const p of [east, room.offset(-1, 0, 0), room.offset(0, 0, 1), room.offset(0, 0, -1)]) {
        const name = p.equals(east) ? 'dirt' : 'oak_planks'
        cmd(`fill ${at(p)} ${at(p.offset(0, 1, 0))} ${name}`)
      }
      cmd(`setblock ${at(room.offset(0, 2, 0))} dirt`)
      cmd(`fill ${at(room)} ${at(room.offset(0, 1, 0))} water`)
      cmd(`give ${NAME} iron_shovel`)
      teleport(room)
      await sleep(900)
      const reflex = core.instinct.check(null)
      if (reflex?.kind !== 'zamknięcie') throw new Error('bot nie wykrył zamknięcia')
      const result = await reflex.run(sig)
      if (!result.ok || bot.entity.position.x < east.x + 1 ||
        bot.blockAt(room.offset(0, 2, 0))?.name !== 'dirt' ||
        bot.blockAt(room.offset(-1, 0, 0))?.name !== 'oak_planks') throw new Error(result.why || 'bot nie dotarł do wyjścia albo uszkodził obudowę')
    })
    await scenario('odwrót przed trzema zombie', async (sig) => {
      const start = me.offset(0, 0, -18)
      teleport(start)
      cmd('time set midnight')
      for (const p of [start.offset(-2, 0, 0), start.offset(-3, 0, 3), start.offset(-2, 0, -3)]) {
        cmd(`summon zombie ${at(p.offset(0.5, 0, 0.5))} {Tags:["test-group"]}`)
      }
      await sleep(900)
      const reflex = core.instinct.check(null)
      if (reflex?.kind !== 'odwrót grupowy') throw new Error('bot nie wykrył przewagi grupy')
      await reflex.run(sig)
      if (bot.entity.position.x < start.x + 3 || core.combat.target) throw new Error('bot nie oddalił się od grupy')
    })
    await scenario('pierwsze łóżko z wełny owiec', async (sig) => {
      cmd('kill @e[tag=test-group]')
      cmd('time set day')
      cmd(`clear ${NAME}`)
      const site = me.offset(-20, 0, 0)
      teleport(site)
      cmd(`give ${NAME} shears`)
      cmd(`give ${NAME} oak_planks 8`)
      cmd('kill @e[type=slime]')
      for (let i = 0; i < 4; i++) cmd(`summon sheep ${at(site.offset(2 + i, 0, 1))} {NoAI:1b,Color:0b,Tags:["test-sheep"]}`)
      await sleep(800)
      core.flags.idleWork = true
      const next = core.needs(null)
      core.flags.idleWork = false
      if (next?.kind !== 'bed') throw new Error('pierwsze łóżko nie weszło do kolejki potrzeb')
      const result = await core.JOBS.bed.run(core, { ...next, by: 'bot', grants: {}, cp: {} }, sig)
      if (!result.ok || !bot.isABed(bot.blockAt(core.world.bed('mine'))) || Object.values(bot.entities).filter(e => e.name === 'sheep').length < 4) {
        throw new Error(result.why || 'nie postawiono łóżka albo owca zginęła')
      }
    })
    // 3.5: dół bez sufitu – ściany za wysokie, żeby wyjść skokiem; bot ma wyjść po schodach wykopanych w ścianie
    const pitAt = (site, water) => {
      cmd(`fill ${at(site.offset(-1, 0, -1))} ${at(site.offset(1, 2, 1))} dirt`)
      cmd(`fill ${at(site)} ${at(site.offset(0, 2, 0))} air`)
      if (water) cmd(`setblock ${at(site)} water`)
      teleport(site)
    }
    // dół stoi na powierzchni (kopiec) – po wyjściu bot może stać na tej samej wysokości, ale poza ścianami
    const outOfPit = (site) => { const p = bot.entity.position.floored(); return !core.act.inPit(bot.entity.position) && (p.y > site.y || Math.max(Math.abs(p.x - site.x), Math.abs(p.z - site.z)) >= 2) }
    await scenario('wyjście z suchego dołu bez sufitu', async (sig) => {
      cmd(`clear ${NAME}`); cmd(`give ${NAME} iron_shovel`)
      const site = me.offset(20, 0, 20)
      pitAt(site)
      await sleep(900)
      if (!core.act.inPit(bot.entity.position)) throw new Error('bot nie rozpoznał dołu')
      core.instinct.last = {}; core.instinct.check(null) // pierwsze spojrzenie: zapamiętuje miejsce
      core.instinct.pitT = Date.now() - 5000; core.instinct.last = {}
      const reflex = core.instinct.check(null)
      if (reflex?.kind !== 'zamknięcie') throw new Error('brak odruchu po 3 s w dole')
      const result = await reflex.run(sig)
      await sleep(500)
      if (!result.ok || !outOfPit(site)) throw new Error((result.why || 'nadal w dole') + ' (pozycja ' + at(bot.entity.position.floored()) + ')')
    })
    await scenario('wyjście z dołu z wodą przy nogach', async (sig) => {
      const site = me.offset(-20, 0, -20)
      pitAt(site, true)
      await sleep(900)
      const plan = core.act.enclosureExit()
      if (!plan || !plan.pit) throw new Error('bot nie rozpoznał dołu z wodą: ' + JSON.stringify(plan))
      const result = await core.act.escapeEnclosure(sig, plan)
      await sleep(500)
      if (!result.ok || !outOfPit(site)) throw new Error((result.why || 'nadal w dole') + ' (pozycja ' + at(bot.entity.position.floored()) + ')')
    })
    // 3.4.6 (#83): węgiel z rudy wysoko w ścianie zostaje w dziurze – bot ma się do niego dokopać i go podnieść
    await scenario('węgiel z rudy w ścianie trafia do plecaka', async (sig) => {
      cmd(`clear ${NAME}`); cmd(`give ${NAME} iron_pickaxe`)
      const site = me.offset(-20, 0, 20)
      cmd(`fill ${at(site.offset(2, 0, -1))} ${at(site.offset(3, 3, 1))} stone`)
      const ore = site.offset(2, 2, 0)
      cmd(`setblock ${at(ore)} coal_ore`)
      teleport(site)
      await sleep(900)
      const job = { id: 9901, kind: 'plan', args: {}, cp: {}, grants: {}, by: 'bot', for: 'ja', label: 'ruda' }
      const result = await core.act.dig(sig, { pos: [ore.x, ore.y, ore.z] }, job)
      await sleep(500)
      const coal = bot.inventory.items().filter(i => i.name === 'coal').reduce((n, i) => n + i.count, 0)
      if (!result.ok || bot.blockAt(ore)?.name === 'coal_ore' || coal < 1) throw new Error((result.why || 'węgla nie ma w plecaku') + ' (węgiel: ' + coal + ')')
    })
    await scenario('powrót po miecz i założoną zbroję', async (sig) => {
      cmd('difficulty peaceful')
      const site = me.offset(0, 0, 21)
      const spawn = site.offset(9, 0, 0)
      cmd(`spawnpoint ${NAME} ${at(spawn)}`)
      teleport(site)
      cmd(`clear ${NAME}`)
      cmd(`give ${NAME} iron_sword`)
      cmd(`item replace entity ${NAME} armor.chest with iron_chestplate`)
      await sleep(700)
      cmd(`damage ${NAME} 100 minecraft:generic`)
      let job
      for (let i = 0; i < 32 && !job; i++) {
        await U.wait(sig, 150)
        job = core.brain.jobs().find(j => j.kind === 'recover')
      }
      if (!job?.args.items.iron_sword || !job.args.items.iron_chestplate) throw new Error('brak miecza albo zbroi w zapisie śmierci: ' + JSON.stringify(job?.args.items))
      const result = await core.JOBS.recover.run(core, job, sig)
      const carried = core.act.carriedInventory()
      if (!result.ok || !carried.iron_sword || !carried.iron_chestplate) {
        throw new Error((result.why || 'nie odzyskałem całego ekwipunku') + ' (HP ' + bot.health + ', pozycja ' + at(bot.entity.position.floored()) + ')')
      }
    })
  } finally { core.stop() }

  bot.quit(); cmd('stop'); await sleep(3000); try { srv.kill() } catch (e) {}
  const must = ['połączenie i spawn', 'kopanie siekierą', 'kopanie ręką', 'stawianie 8 bloków szybko', 'wyjście z zamknięcia z wodą', 'odwrót przed trzema zombie', 'dźwięk: syk creepera', 'pierwsze łóżko z wełny owiec', 'wyjście z suchego dołu bez sufitu', 'wyjście z dołu z wodą przy nogach', 'węgiel z rudy w ścianie trafia do plecaka', 'powrót po miecz i założoną zbroję']
  finish(must.every(k => out.checks[k] && out.checks[k].ok) ? 0 : 1)
}

function finish (code) {
  try { fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true }); fs.writeFileSync(path.join(ROOT, 'dist', 'test-serwer.json'), JSON.stringify(out, null, 1)) } catch (e) {}
  console.log('\nRaport: dist/test-serwer.json')
  process.exit(code)
}

main().catch(e => { console.error('✗ ' + e.message); out.error = e.message; finish(1) })
