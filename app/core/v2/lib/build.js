// BUDOWA DOMU (zadanie `build`) — z JEDNEGO gatunku drewna (słupy, ściany, podłoga, dach, drzwi), fundament z bruku
// (jak brak — deski tego samego gatunku), okna ze szkła (jak brak — zostają otwory). Stoi na prostych czynnościach:
// projekt → miejsce → materiały (sam zbiera drewno) → teren → blok po bloku → sprawdzenie → wpis w pamięci (budowla).
// Wznawialne: miejsce, gatunek i postęp w job.cp. „Popraw dom” = to samo zadanie na tej samej budowli (tylko braki).
'use strict'
const U = require('./util')
const { Vec3 } = U

function houseBlueprint (W, D, v2) {
  const blocks = []
  const add = (x, y, z, m, extra) => blocks.push(Object.assign({ p: [x, y, z], m }, extra || {}))
  const isCorner = (x, z) => (x === 0 || x === W - 1) && (z === 0 || z === D - 1)
  const isEdge = (x, z) => x === 0 || x === W - 1 || z === 0 || z === D - 1
  const doorX = Math.floor(W / 2)
  const windows = new Set([`0,${Math.floor(D / 2)}`, `${W - 1},${Math.floor(D / 2)}`, `${Math.floor(W / 2)},${D - 1}`])
  if (W >= 7) { windows.add('1,0'); windows.add(`${W - 2},0`) }
  for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) add(x, 0, z, isCorner(x, z) ? 'LOG' : isEdge(x, z) ? 'FOUND' : 'PLANKS')
  for (let y = 1; y <= 3; y++) {
    for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) {
      if (!isEdge(x, z)) continue
      if (x === doorX && z === 0 && y <= 2) continue
      if (y === 2 && windows.has(`${x},${z}`)) { add(x, y, z, 'GLASS'); continue }
      add(x, y, z, isCorner(x, z) ? 'LOG' : 'PLANKS')
    }
  }
  // dach schodkowy z okapem
  const layers = []
  for (let inset = -1, layer = 4; layer <= 6; inset++, layer++) {
    const x1 = inset, x2 = W - 1 - inset, z1 = inset, z2 = D - 1 - inset
    if (x2 - x1 < 2 || z2 - z1 < 2) break
    layers.push({ layer, x1, x2, z1, z2 })
  }
  layers.forEach((L, idx) => {
    const full = idx === 0 || idx === layers.length - 1
    for (let x = L.x1; x <= L.x2; x++) for (let z = L.z1; z <= L.z2; z++) {
      // pierścień na 2 bloki: następna (węższa) warstwa ma pod sobą oparcie — inaczej dach „wisi” i się nie stawia
      const edge = x <= L.x1 + 1 || x >= L.x2 - 1 || z <= L.z1 + 1 || z >= L.z2 - 1
      if (!full && !edge) continue
      const onWall = L.layer === 4 && (x === 0 || x === W - 1 || z === 0 || z === D - 1) && x >= 0 && x <= W - 1 && z >= 0 && z <= D - 1
      add(x, L.layer, z, onWall && W >= 7 ? 'LOG' : 'PLANKS', { roof: true })
    }
  })
  const furniture = [{ p: [1, 1, D - 2], m: 'TABLE' }, { p: [W - 2, 1, D - 2], m: 'CHEST' }, { p: [1, 1, 1], m: 'TORCH' }, { p: [W - 2, 1, 1], m: 'TORCH' }]
  if (v2) { // nowe budowanie: piec w dużym domu i pochodnie dookoła (na zewnątrz nie spawnują się potwory)
    if (W >= 7) furniture.push({ p: [W - 2, 1, D - 3], m: 'FURNACE' })
    for (const p of [[doorX - 1, 1, -1], [doorX + 1, 1, -1], [-1, 1, -1], [W, 1, -1], [-1, 1, D], [W, 1, D]]) furniture.push({ p, m: 'TORCH', outside: true })
  }
  const top = Math.max(...blocks.map(b => b.p[1]))
  return { W, D, blocks, furniture, door: [doorX, 1, 0], top, name: `dom ${W}x${D}` }
}
// ---------- STYLE (nowe budowanie): najpierw styl, potem projekt – za każdym razem trochę inny dom ----------
// Materiały: jeden gatunek drewna (kłody, deski) + bruk + szkło – tak jak zasada „dom z jednego drewna”.
// Dachy schodkowe zawsze opierają się na warstwie niżej (każda warstwa węższa o 1) – równy sufit i nic nie wisi.
const STYLES = {
  klasyczny: { name: 'klasyczny', roof: 'hip', wall: () => 'PLANKS', win: 'single' },
  chata: { name: 'chata z bali', roof: 'gable', wall: () => 'LOG', win: 'single' },
  dworek: { name: 'kamienny dworek', roof: 'hip', wall: (y) => y === 1 ? 'FOUND' : 'PLANKS', win: 'double' },
  nowoczesny: { name: 'nowoczesny', roof: 'flat', wall: (y) => y === 3 ? 'PLANKS' : 'FOUND', win: 'strip' }
}
const STYLE_PL = { klasyczny: 'klasyczny', chata: 'chata', bale: 'chata', drewniany: 'chata', kamienny: 'dworek', dworek: 'dworek', nowoczesny: 'nowoczesny', modern: 'nowoczesny' }
// PALETY (2.8, mistrz budowy): zestawy bloków jak u budowniczych – ściany, rama/belki, dach (schody + półbloki),
// fundament, okna. W przetrwaniu: jedno drewno na cały dom (zasada właściciela) – dach to schody z tego drewna.
// W kreatywnym (materiały za darmo) styl dostaje swoją paletę z kontrastem; paletę można też podać w poleceniu.
const PALETTES = {
  jednolity: { name: 'jedno drewno', PLANKS: '$W_planks', LOG: '$LOG', FOUND: 'cobblestone', GLASS: 'glass', STAIR: '$W_stairs', SLAB: '$W_slab' },
  wiejski: { name: 'wiejski', PLANKS: 'oak_planks', LOG: 'oak_log', FOUND: 'cobblestone', GLASS: 'glass_pane', STAIR: 'spruce_stairs', SLAB: 'spruce_slab' },
  skandynawski: { name: 'skandynawski', PLANKS: 'spruce_planks', LOG: 'stripped_spruce_log', FOUND: 'stone_bricks', GLASS: 'glass_pane', STAIR: 'dark_oak_stairs', SLAB: 'dark_oak_slab' },
  dworski: { name: 'dworski', PLANKS: 'birch_planks', LOG: 'dark_oak_log', FOUND: 'stone_bricks', GLASS: 'glass_pane', STAIR: 'deepslate_tile_stairs', SLAB: 'deepslate_tile_slab' },
  nowoczesny: { name: 'nowoczesny', PLANKS: 'white_concrete', LOG: 'polished_andesite', FOUND: 'smooth_stone', GLASS: 'glass_pane', STAIR: 'smooth_quartz_stairs', SLAB: 'smooth_stone_slab' },
  pustynny: { name: 'pustynny', PLANKS: 'smooth_sandstone', LOG: 'cut_sandstone', FOUND: 'sandstone', GLASS: 'glass_pane', STAIR: 'sandstone_stairs', SLAB: 'sandstone_slab' }
}
const STYLE_PALETTE = { klasyczny: 'wiejski', chata: 'skandynawski', dworek: 'dworski', nowoczesny: 'nowoczesny' }
const PALETTE_PL = { wiejski: 'wiejski', wiejska: 'wiejski', skandynawski: 'skandynawski', skandynawska: 'skandynawski', dworski: 'dworski', dworska: 'dworski', pustynny: 'pustynny', pustynna: 'pustynny', jednolity: 'jednolity', jednolita: 'jednolity' }
/** Paleta → nazwy bloków (z podstawionym drewnem); bloku nieznanego w tej wersji gry → zamiennik z jednolitej. */
function paletteFor (id, W, reg) {
  const base = PALETTES.jednolity; const p = PALETTES[id] || base
  const sub = (v) => v.replace('$W', W).replace('$LOG', logName(W))
  const out = { id: PALETTES[id] ? id : 'jednolity', name: p.name }
  for (const k of ['PLANKS', 'LOG', 'FOUND', 'GLASS', 'STAIR', 'SLAB']) { const v = sub(p[k]); out[k] = !reg || reg.blocksByName[v] ? v : sub(base[k]) }
  return out
}
/** Stan bloku jak w komendzie: oak_stairs[facing=south,half=bottom]. */
const withState = (name, s) => s && Object.keys(s).length ? `${name}[${Object.entries(s).map(([k, v]) => k + '=' + v).join(',')}]` : name
function styledBlueprint (W, D, styleId) {
  const st = STYLES[styleId] || STYLES.klasyczny
  const blocks = []; const seen = new Set()
  const add = (x, y, z, m, extra) => { const k = x + ',' + y + ',' + z; if (seen.has(k)) return; seen.add(k); blocks.push(Object.assign({ p: [x, y, z], m }, extra || {})) }
  const isCorner = (x, z) => (x === 0 || x === W - 1) && (z === 0 || z === D - 1)
  const isEdge = (x, z) => x === 0 || x === W - 1 || z === 0 || z === D - 1
  const doorX = Math.floor(W / 2)
  // SYMETRIA: wymiary są nieparzyste (prawdziwy środek), drzwi na środku dłuższej ściany, okna lustrzanie
  // co 2 bloki od środka (nie przy narożnikach) – tak samo z przodu i z tyłu, po bokach względem środka ściany.
  const cz = (D - 1) / 2
  const sym = (d, half) => d >= 2 && d % 2 === 0 && d <= half - 1 // odległość od środka ściany
  const win = (x, z, y) => {
    if (isCorner(x, z) || (x === doorX && z === 0)) return false
    if (st.win === 'strip') return y === 2 && ((z === 0 || z === D - 1) ? x % 2 === 1 : z % 2 === 1)
    const front = z === 0 || z === D - 1
    const d = front ? Math.abs(x - doorX) : Math.abs(z - cz)
    const half = front ? (W - 1) / 2 : cz
    const ok = front ? (sym(d, half) || (z === D - 1 && d === 0)) : (d === 0 || (st.win === 'double' && sym(d, half)))
    return ok && (y === 2 || (st.win === 'double' && y === 3 && !front))
  }
  for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) add(x, 0, z, isCorner(x, z) ? 'LOG' : isEdge(x, z) ? 'FOUND' : 'PLANKS')
  for (let y = 1; y <= 3; y++) for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) {
    if (!isEdge(x, z)) continue
    if (x === doorX && z === 0 && y <= 2) continue
    if (win(x, z, y)) { add(x, y, z, 'GLASS'); continue }
    add(x, y, z, isCorner(x, z) ? 'LOG' : st.wall(y))
  }
  if (st.roof === 'flat') { // płaski strop + attyka
    for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) add(x, 4, z, 'PLANKS', { roof: true })
    for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) if (isEdge(x, z)) add(x, 5, z, 'FOUND', { roof: true })
  } else if (st.roof === 'gable') {
    // DACH DWUSPADOWY ZE SCHODÓW (2.8): strop, z obu stron rzędy schodów (okap 1 blok wokół), szczyty ścian
    // zamknięte deskami, na kalenicy półbloki – jak u budowniczych, a nie „schodki z pełnych bloków”
    for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) add(x, 4, z, 'PLANKS', { roof: true })
    for (let k = 0; ; k++) {
      const y = 5 + k, zf = -1 + k, zb = D - k
      if (zf > zb) break
      if (zf === zb) { for (let x = -1; x <= W; x++) add(x, y, zf, 'SLAB', { roof: true, s: { type: 'bottom' } }); break }
      for (let x = -1; x <= W; x++) { add(x, y, zf, 'STAIR', { roof: true, s: { facing: 'south', half: 'bottom' } }); add(x, y, zb, 'STAIR', { roof: true, s: { facing: 'north', half: 'bottom' } }) }
      for (let z = zf + 1; z <= zb - 1; z++) { add(0, y, z, 'PLANKS', { roof: true }); add(W - 1, y, z, 'PLANKS', { roof: true }) }
    }
  } else {
    // DACH CZTEROSPADOWY ZE SCHODÓW: pierścienie schodów (narożniki gra łączy sama), pod nimi tylko podparcie
    // następnego pierścienia, na szczycie półbloki
    for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) add(x, 4, z, 'PLANKS', { roof: true })
    for (let k = 0; ; k++) {
      const y = 5 + k, x1 = -1 + k, x2 = W - k, z1 = -1 + k, z2 = D - k
      if (x1 > x2 || z1 > z2) break
      if (x1 === x2 || z1 === z2) { for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) add(x, y, z, 'SLAB', { roof: true, s: { type: 'bottom' } }); break }
      for (let x = x1; x <= x2; x++) { add(x, y, z1, 'STAIR', { roof: true, s: { facing: 'south', half: 'bottom' } }); add(x, y, z2, 'STAIR', { roof: true, s: { facing: 'north', half: 'bottom' } }) }
      for (let z = z1 + 1; z <= z2 - 1; z++) { add(x1, y, z, 'STAIR', { roof: true, s: { facing: 'east', half: 'bottom' } }); add(x2, y, z, 'STAIR', { roof: true, s: { facing: 'west', half: 'bottom' } }) }
      for (let x = x1 + 1; x <= x2 - 1; x++) for (let z = z1 + 1; z <= z2 - 1; z++) if (x === x1 + 1 || x === x2 - 1 || z === z1 + 1 || z === z2 - 1) add(x, y, z, 'PLANKS', { roof: true })
    }
  }
  const furniture = [{ p: [1, 1, D - 2], m: 'TABLE' }, { p: [W - 2, 1, D - 2], m: 'CHEST' }, { p: [1, 1, 1], m: 'TORCH' }, { p: [W - 2, 1, 1], m: 'TORCH' }]
  if (W >= 7) furniture.push({ p: [W - 2, 1, D - 3], m: 'FURNACE' })
  for (const p of [[doorX - 1, 1, -1], [doorX + 1, 1, -1], [-1, 1, -1], [W, 1, -1], [-1, 1, D], [W, 1, D]]) furniture.push({ p, m: 'TORCH', outside: true })
  const top = Math.max(...blocks.map(b => b.p[1]))
  return { W, D, blocks, furniture, door: [doorX, 1, 0], top, name: `${st.name} ${W}x${D}`, style: styleId }
}
// rozmiary: lekko różne za każdym razem (styl i wymiary losowane, ale nie taki sam jak poprzedni dom)
// prostokąty o nieparzystych bokach (środek dla drzwi i symetrycznych okien), dłuższy bok = front z drzwiami
const SIZES = { dom: [[7, 5], [7, 5], [9, 5]], duzy: [[9, 7], [9, 7], [11, 7]], wielki: [[11, 7], [11, 9], [13, 9]] }
const PLANS = { dom: (v2, st, sz) => v2 ? styledBlueprint(...(sz || [5, 5]), st) : houseBlueprint(5, 5, v2), duzy: (v2, st, sz) => v2 ? styledBlueprint(...(sz || [7, 7]), st) : houseBlueprint(7, 7, v2), wielki: (v2, st, sz) => v2 ? styledBlueprint(...(sz || [9, 7]), st) : houseBlueprint(9, 7, v2) }
const PLAN_PL = { dom: 'mały dom', duzy: 'duży dom', wielki: 'wielki dom' }
const WOOD_PL = { oak: 'dąb', spruce: 'świerk', birch: 'brzoza', jungle: 'drewno z dżungli', acacia: 'akacja', dark_oak: 'ciemny dąb', mangrove: 'namorzyn', cherry: 'wiśnia', pale_oak: 'blady dąb', bamboo: 'bambus', crimson: 'szkarłat', warped: 'spaczone drewno' }

const woodOf = (n) => n.replace(/^stripped_/, '').replace(/_(log|stem|wood|hyphae|planks)$/, '')
const logName = (w) => /^(crimson|warped)$/.test(w) ? w + '_stem' : w + '_log'

/** Budowa komendami: czyszczenie obrysu, fundament, bloki ciągami /fill, drzwi i wyposażenie /setblock. */
async function cmdBuild (ctx, job, sig, O, plan, W, pal) {
  const { bot, chat } = ctx
  const P = (v) => `${v.x} ${v.y} ${v.z}`
  pal = pal || paletteFor('jednolity', W, bot.registry)
  const mat = (m) => m === 'FOUND' && pal.id === 'jednolity' ? 'cobblestone' : pal[m] || null
  const at = (p) => O.offset(p[0], p[1], p[2])
  // próba uprawnień: „nie” pamiętane 10 min; próbny blok musi być INNY niż jest (inaczej „udało się” bez komendy),
  // a odpowiedź serwera czekamy do 3 s (wcześniej 0,9 s – stąd raz komendami, raz ręcznie)
  if (ctx._cmdPerm === false && Date.now() - (ctx._cmdPermT || 0) < 600000) return { ok: false, noPerm: true }
  {
    const probe = plan.blocks.find(b => { const x = bot.blockAt(at(b.p)); return x && x.name !== mat(b.m) })
    if (probe) {
      await chat.cmd(`setblock ${P(at(probe.p))} ${mat(probe.m)}`)
      const t = Date.now(); let fb = null
      while (Date.now() - t < 3000) { U.check(sig); fb = bot.blockAt(at(probe.p)); if (fb && fb.name === mat(probe.m)) break; await U.sleep(150) }
      ctx._cmdPerm = !!(fb && fb.name === mat(probe.m)); ctx._cmdPermT = Date.now()
      if (!ctx._cmdPerm) return { ok: false, noPerm: true }
    }
  }
  ctx.brain.step('buduję komendami')
  await chat.cmd(`fill ${P(O.offset(-1, 1, -1))} ${P(O.offset(plan.W, plan.top + 1, plan.D))} air`) // obrys wolny
  if (U.flag('build2')) await chat.cmd(`fill ${P(O.offset(0, -4, 0))} ${P(O.offset(plan.W - 1, -1, plan.D - 1))} dirt replace air`) // fundament do gruntu
  // ciągi wzdłuż x tego samego bloku → jedna komenda /fill
  const rows = {}
  for (const b of plan.blocks) { const k = b.p[1] + '|' + b.p[2] + '|' + withState(mat(b.m), b.s); (rows[k] = rows[k] || []).push(b.p[0]) }
  for (const [k, xs] of Object.entries(rows).sort((a, b) => Number(a[0].split(',')[0]) - Number(b[0].split(',')[0]))) {
    U.check(sig)
    const [y, z, m] = k.split('|'); xs.sort((a, b) => a - b)
    let s = xs[0]
    for (let i = 1; i <= xs.length; i++) {
      if (i < xs.length && xs[i] === xs[i - 1] + 1) continue
      const a = O.offset(s, Number(y), Number(z)); const e = O.offset(xs[i - 1], Number(y), Number(z))
      await chat.cmd(s === xs[i - 1] ? `setblock ${P(a)} ${m}` : `fill ${P(a)} ${P(e)} ${m}`)
      s = xs[i]
    }
  }
  const d = plan.door
  await chat.cmd(`setblock ${P(at(d))} ${W}_door[facing=south,half=lower]`)
  await chat.cmd(`setblock ${P(at([d[0], d[1] + 1, d[2]]))} ${W}_door[facing=south,half=upper]`)
  for (const f of plan.furniture) {
    const it = f.m === 'TABLE' ? 'crafting_table' : f.m === 'CHEST' ? 'chest[facing=north]' : f.m === 'FURNACE' ? 'furnace[facing=north]' : 'torch'
    if (f.outside) { const g = bot.blockAt(O.offset(f.p[0], 0, f.p[2])); if (!g || g.boundingBox !== 'block') continue }
    await chat.cmd(`setblock ${P(at(f.p))} ${it}`)
  }
  await U.wait(sig, 1500) // serwer stawia, klient dostaje zmiany
  return { ok: true }
}

// ---------- DOM WYKOPANY W SKALE (2.8) ----------
// Pokój wydrążony w zboczu: szukam ściany ze skały/ziemi, w którą wejdzie prostokątny pokój z równą podłogą
// i sufitem, ze ścianami grubości min. 1 i stropem min. 2 bloki, bez lawy i wody za ścianą i bez spadających
// bloków (żwir, piasek) w suficie. Wejście z drzwiami od strony zbocza, okna w ścianie od zbocza, pochodnie
// (bez ciemnych miejsc → bez spawnów), urobek do skrzyni. Układ lokalny: u = w głąb (0 = ściana frontowa),
// v = w poprzek (0 = oś drzwi), h = w górę (0 = poziom stóp; -1 podłoga, H sufit).
const CAVE_DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }
const CAVE_SOLID_RE = /^(stone|andesite|diorite|granite|tuff|deepslate|calcite|dripstone_block|cobblestone|mossy_cobblestone|dirt|coarse_dirt|rooted_dirt|grass_block|podzol|mycelium|moss_block|mud|clay|packed_mud|sandstone|red_sandstone|.*terracotta|basalt|smooth_basalt|blackstone|netherrack|.*_ore|raw_.*_block|amethyst_block|budding_amethyst|obsidian|snow_block|packed_ice)$/
const CAVE_FALL_RE = /^(sand|red_sand|gravel|suspicious_sand|suspicious_gravel|.*concrete_powder)$/
const OPP_DIR = { north: 'south', south: 'north', east: 'west', west: 'east' }
const CAVE_SIZES = { dom: { W: 5, L: 6, H: 3 }, duzy: { W: 7, L: 8, H: 4 } }

/** Układ pokoju: z punktu S (gdzie stoję przed zboczem) i kierunku d. */
function caveFrame (S, dir) {
  const [dx, dz] = CAVE_DIRS[dir]; const rx = -dz, rz = dx // prawa ręka patrząc w głąb
  return (u, v, h) => new Vec3(S.x + dx * (1 + u) + rx * v, S.y + h, S.z + dz * (1 + u) + rz * v)
}

/** Szuka zbocza na dom w skale. blockAt(Vec3) → blok; opts.excluded(pos) → czy to cudze/postawione. */
function findCaveSite (blockAt, near, dims, opts) {
  opts = opts || {}
  const { W, L, H } = dims; const hw = (W - 1) / 2
  const nm = (p) => { const b = blockAt(p); return b ? b.name : null }
  const solid = (p) => { const n = nm(p); return !!n && CAVE_SOLID_RE.test(n) && !(opts.excluded && opts.excluded(p)) }
  const free = (p) => { const n = nm(p); return !!n && /^(air|cave_air|short_grass|tall_grass|fern|snow|dead_bush)$/.test(n) }
  const check = (S, dir) => {
    const P = caveFrame(S, dir)
    if (!solid(P(0, 0, 0)) || !solid(P(0, 0, 1)) || !solid(P(2, 0, 1))) return null // szybki odsiew: zbocze przede mną
    let shell = 0, shellOk = 0, cover = 0, coverOk = 0
    for (let u = -1; u <= L + 2; u++) for (let v = -hw - 2; v <= hw + 2; v++) for (let h = -2; h <= H + 2; h++) {
      const p = P(u, v, h); const n = nm(p); if (n == null) return null
      if (/lava/.test(n)) return { bad: 'lawa za ścianą (' + U.fmt(p) + ')' }
      const inBox = u >= 0 && u <= L + 1 && Math.abs(v) <= hw + 1 && h >= -1 && h <= H
      if (inBox && /water|bubble_column|seagrass|kelp/.test(n)) return { bad: 'woda za ścianą (' + U.fmt(p) + ')' }
      if (inBox && opts.excluded && opts.excluded(p)) return { bad: 'czyjaś budowla' }
      if (!inBox) continue
      const interior = u >= 1 && u <= L && Math.abs(v) <= hw && h >= 0 && h <= H - 1
      if (interior) continue
      if (h === H && u >= 1 && u <= L && Math.abs(v) <= hw && CAVE_FALL_RE.test(n)) return { bad: 'żwir/piasek w suficie' }
      shell++; if (solid(p)) shellOk++
    }
    for (let u = 1; u <= L; u++) for (let v = -hw; v <= hw; v++) { cover++; const p = P(u, v, H + 1); if (solid(p) || CAVE_FALL_RE.test(nm(p) || '')) coverOk++ }
    const s = shellOk / shell, c = coverOk / cover
    if (s < 0.85 || c < 0.6) return null
    return { score: s + c * 0.5 }
  }
  const c = new Vec3(Math.floor(near.x), Math.floor(near.y), Math.floor(near.z))
  let reason = null
  for (let r = 0; r <= (opts.radius || 28); r++) {
    const ring = []
    for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) if (Math.max(Math.abs(x), Math.abs(z)) === r) ring.push([x, z])
    let best = null
    for (const [x, z] of ring) {
      for (let y = c.y + 6; y >= c.y - 8; y--) {
        const S = new Vec3(c.x + x, y, c.z + z)
        if (!free(S) || !free(S.offset(0, 1, 0))) continue
        const g = blockAt(S.offset(0, -1, 0)); if (!g || g.boundingBox !== 'block') continue
        for (const dir of Object.keys(CAVE_DIRS)) {
          const r2 = check(S, dir); if (!r2) continue
          if (r2.bad) { reason = reason || r2.bad; continue }
          if (!best || r2.score > best.score) best = { S, dir, score: r2.score }
        }
      }
    }
    if (best) return best
  }
  return { none: true, why: reason ? 'najbliższe zbocze odpada: ' + reason : 'nie widzę w pobliżu zbocza ze skały, w które zmieści się pokój' }
}

function createBuildJob () {
  const J = {}
  J.build = {
    label: (a) => (a.fix ? 'poprawiam ' : 'buduję ') + (PLAN_PL[a.plan] || 'dom') + (a.wood ? ' (' + a.wood + ')' : ''),
    run: async (ctx, job, sig) => {
      const { bot, act, world, brain } = ctx
      const a = job.args; const cp = job.cp
      const v2 = U.flag('build2')
      const sizes = SIZES[a.plan] || SIZES.dom
      // Naprawa używa wymiarów i stylu domu zapisanych podczas budowania.
      if (a.id && !cp.origin) {
        const b = world.building(a.id); if (!b || !b.origin) return { ok: false, why: 'nie pamiętam tej budowy' }
        cp.origin = b.origin; cp.wood = b.wood; cp.bid = b.id
        if (b.design) {
          cp.style = b.design.style
          cp.size = b.design.size
          cp.palette = b.design.palette
        }
      }
      if (!cp.origin && !cp.style) {
        const requestedStyle = STYLE_PL[a.style] || (a.palette && PALETTE_PL[a.palette] ? 'klasyczny' : null)
        if (requestedStyle) {
          cp.style = requestedStyle
          cp.size = sizes[0]
        } else if (v2) {
          const hist = ctx.store.get('style', () => ({ last: [] }))
          const styles = Object.keys(STYLES).filter(k => !hist.last.includes(k))
          cp.style = styles[Math.floor(Math.random() * styles.length)] || 'klasyczny'
          cp.size = sizes[Math.floor(Math.random() * sizes.length)]
          hist.last = [cp.style].concat(hist.last).slice(0, 2); ctx.store.mark('style')
        }
      }
      const plan = (PLANS[a.plan] || PLANS.dom)(!!cp.style, cp.style, cp.size)
      // --- gatunek: z polecenia, albo ten, którego mam / widzę najwięcej (bez akacji, brzoza na końcu) ---
      if (!cp.wood) cp.wood = a.wood || chooseWood(ctx)
      // 3.5: gatunek wybrany przez bota (nie z polecenia) – pytam właściciela, zanim cokolwiek zbuduję. Bez pytania przy
      // poprawkach domu i budowie z własnej inicjatywy (tam gatunek jest już ustalony albo nikt nie czeka na odpowiedź).
      if (!a.wood && !a.fix && job.by !== 'bot' && !(job.answers && job.answers.wood)) {
        ctx.brain.ask(job, `Zbuduję ${PLAN_PL[a.plan] || 'dom'} z drewna: ${WOOD_PL[cp.wood] || cp.wood}. Pasuje? Napisz „tak” albo „nie” (albo od razu np. „zbuduj dom ze świerku”).`,
          { kind: 'wood', noSay: 'OK, nie buduję. Powiedz, z jakiego drewna – np. „zbuduj dom ze świerku”.' })
      }
      const W = cp.wood
      const free = !!(act.creative && act.creative())
      if (!cp.palette) cp.palette = free ? (PALETTE_PL[a.palette] || (v2 && STYLE_PALETTE[cp.style]) || 'jednolity') : 'jednolity'
      // --- miejsce ---
      if (!cp.origin) {
        const near = a.near ? U.v(a.near) : (ctx.ownerPos() ? ctx.ownerPos().pos : bot.entity.position)
        const o = findSite(ctx, plan, near); if (!o) return { ok: false, why: 'nie znalazłem miejsca w pobliżu – nawet do wyrównania (spróbuj stanąć gdzie indziej)' }
        if (o.leveling && job.by !== 'sonnet') ctx.chat.say(`Teren nierówny – najpierw wyrównam${o.leveling.trees ? ' i zetnę drzewa' : ''}, potem buduję.`, { to: job.for })
        cp.origin = U.arr(o)
        const b = world.addBuilding({ name: (PLAN_PL[a.plan] || 'dom') + ' z ' + W, owner: U.owner(), made: 'Claude', plan: a.plan || 'dom', wood: W, origin: cp.origin,
          design: { style: cp.style || null, size: cp.size || null, palette: cp.palette },
          min: [cp.origin[0] - 1, cp.origin[1], cp.origin[2] - 1], max: [cp.origin[0] + plan.W, cp.origin[1] + plan.top, cp.origin[2] + plan.D], doors: [], status: 'w budowie' })
        cp.bid = b.id
        if (job.by !== 'sonnet') ctx.chat.say(`Buduję ${PLAN_PL[a.plan] || 'dom'} z drewna ${W} na ${cp.origin.join(' ')}.`, { to: job.for })
      }
      const O = U.v(cp.origin)
      const B = world.building(cp.bid)
      if (B && !B.design && cp.style) world.updateBuilding(B.id, { design: { style: cp.style, size: cp.size, palette: cp.palette } })
      // dig: przeszkody po drodze (liście, krzaki, ziemia, drzewa obok budowy) może usuwać – budowli nigdy
      job.grants = Object.assign({}, job.grants, { area: [[O.x - 1, O.y, O.z - 1], [O.x + plan.W, O.y + plan.top + 1, O.z + plan.D]], build: true, dig: true })
      // rusztowanie tylko z zewnątrz: obrys domu z okapem jest dla pathfindera strefą „nie stawiaj” (zdejmowaną po budowie)
      ctx.move.noPlaceZone = { min: [O.x - 1, O.y, O.z - 1], max: [O.x + plan.W, O.y + plan.top + 1, O.z + plan.D] }
      if (act.creative && act.creative() && !U.flag('commands') && !ctx._cmdHint) { ctx._cmdHint = true; ctx.chat.say('Jestem w kreatywnym – mogę budować komendami (/fill) w kilka sekund. Włącz w aplikacji: Alfa → „Tryb kreatywny i komendy”. Na razie latam i stawiam ręcznie.', { to: job.for }) }
      const pal = paletteFor(cp.palette, W, bot.registry)
      // --- eksperyment „komendy”: z uprawnieniami OP buduje /fill i /setblock w kilka sekund, potem sprawdza każdy blok ---
      if (U.flag('commands') && U.ownerOrder(job) && !cp.cmdTried) { // komendy tylko w zadaniach od właściciela
        cp.cmdTried = true
        const r = await cmdBuild(ctx, job, sig, O, plan, W, pal)
        if (r.noPerm) { if (!ctx._cmdPermSaid) ctx.chat.say('Nie mam uprawnień do komend (OP) – buduję normalnie.', { to: job.for }); ctx._cmdPermSaid = true }
        else { cp.cleared = true; cp.filled = true; cp.table = cp.chest = true; cp.found = 'cobblestone'; brain.step('sprawdzam każdy blok po komendach') }
      }
      // 3.4.0 (#31): okno z takiego szkła, jakie bot ma (szkło, szyby, barwione) – wcześniej „mam szkło” liczyło szyby,
      // a stawiać chciał tylko zwykłe „glass”, więc dom nigdy nie był gotowy. Butelka (glass_bottle) to nie szkło.
      const GLASS_RE = /^(\w+_)?glass(_pane)?$/
      const glassItem = () => free || act.count(pal.GLASS) > 0 ? pal.GLASS : ((act.findItem(GLASS_RE) || {}).name || pal.GLASS)
      // 3.4.1 (#57): fundament raz wybrany (cp.found) zostaje – wcześniej cel skakał bruk ↔ deski razem z liczbą bruku w plecaku
      const want = (m) => m === 'FOUND' && pal.id === 'jednolity' ? ((cp.found ? cp.found === 'cobblestone' : act.count('cobblestone') >= 4) ? 'cobblestone' : W + '_planks') : m === 'GLASS' ? glassItem() : pal[m] || null
      // gotowe = właściwy blok I właściwy stan (schody odwrócone w złą stronę to nie dach)
      const isDone = (b, item, st) => { const x = bot.blockAt(U.v(b)); return x && (x.name === item || (GLASS_RE.test(item) && GLASS_RE.test(x.name))) && act.stateOk(x, st) }
      const hasGlass = () => free || act.count(GLASS_RE) > 0
      const todo = () => plan.blocks.filter(b => { const it = want(b.m); if (b.m === 'GLASS' && !hasGlass()) return false; return !isDone(O.offset(...b.p), it, b.s) })

      // --- materiały (liczone tylko na BRAKI) ---
      for (let round = 0; round < 3; round++) {
        U.check(sig)
        const left = todo()
        if (!left.length) break
        const need = { LOG: 0, PLANKS: 0, FOUND: 0, STAIR: 0, SLAB: 0 }
        for (const b of left) if (need[b.m] != null) need[b.m]++
        if (!cp.found) cp.found = act.count('cobblestone') >= need.FOUND ? 'cobblestone' : 'planks'
        // schody: 6 desek → 4 schody; półbloki: 3 deski → 6 (liczone tylko na braki w ekwipunku)
        const stairsMiss = Math.max(0, need.STAIR - act.count(pal.STAIR)), slabsMiss = Math.max(0, need.SLAB - act.count(pal.SLAB))
        let planks = need.PLANKS + (cp.found === 'planks' ? need.FOUND : 0) + Math.ceil(stairsMiss / 4) * 6 + Math.ceil(slabsMiss / 6) * 3
        if (!act.count(/_door$/) && !doorPlaced(ctx, O, plan)) planks += 6
        if (!act.count('crafting_table') && !cp.table) planks += 4
        if (!act.count('chest') && !cp.chest) planks += 8
        planks += 2 // patyki na pochodnie
        const logsNeed = need.LOG + Math.max(0, Math.ceil((planks - act.count(W + '_planks')) / 4))
        const logsHave = act.count(logName(W))
        if (logsHave < logsNeed) {
          brain.step(`brakuje ${logsNeed - logsHave} kłód ${W} — zbieram`)
          const sub = cp.sub || (cp.sub = { kind: 'collect', args: { count: logsNeed - logsHave + 2, species: W }, cp: {}, grants: {}, label: 'drewno na dom' })
          const r = await ctx.JOBS.collect.run(ctx, sub, sig)
          cp.sub = null
          if (!r.ok) return { ok: false, why: 'za mało drewna ' + W + ': ' + r.why, keepBuilding: true }
          continue
        }
        // deski i rzeczy do wyposażenia
        const pl = planks - act.count(W + '_planks')
        if (pl > 0) { const r = await act.craft(sig, { item: W + '_planks', count: pl }, job); if (!r.ok && act.count(W + '_planks') < planks - 12) return { ok: false, why: 'nie zrobiłem desek: ' + r.why } }
        if (stairsMiss) await act.craft(sig, { item: pal.STAIR, count: Math.ceil(stairsMiss / 4) * 4 }, job)
        if (slabsMiss) await act.craft(sig, { item: pal.SLAB, count: Math.ceil(slabsMiss / 6) * 6 }, job)
        break
      }
      if (!act.count(/_door$/) && !doorPlaced(ctx, O, plan)) await act.craft(sig, { item: W + '_door', count: 1 }, job)
      if (!act.count('crafting_table') && !cp.table) await act.craft(sig, { item: 'crafting_table', count: 1 }, job)
      if (!act.count('chest') && !cp.chest) await act.craft(sig, { item: 'chest', count: 1 }, job)
      const torchesNeed = plan.furniture.filter(f => f.m === 'TORCH').length
      if (act.count('torch') < torchesNeed && (act.count('coal') || act.count('charcoal'))) { if (!act.count('stick')) await act.craft(sig, { item: 'stick', count: 4 }, job); await act.craft(sig, { item: 'torch', count: Math.ceil((torchesNeed - act.count('torch')) / 4) * 4 }, job) }
      if (v2 && plan.furniture.some(f => f.m === 'FURNACE') && !act.count('furnace') && act.count(/^(cobblestone|cobbled_deepslate|blackstone)$/) >= 8) await act.craft(sig, { item: 'furnace', count: 1 }, job)

      // --- drzewa w obrysie i tuż przy nim: CAŁE (nie tylko gałęzie/liście w obrysie – inaczej zostaje pół drzewa przy ścianie) ---
      if (!cp.trees && U.flag('tidy') && !(ctx.creative && ctx.creative())) { // kreatywny: drzew obok nie ścina
        cp.removedTrees = cp.removedTrees || []
        const { chopTree } = require('./jobs')
        for (let guard = 0; guard < 12; guard++) {
          U.check(sig)
          let log = null
          for (let y = O.y; y <= O.y + plan.top + 6 && !log; y++) for (let x = O.x - 2; x <= O.x + plan.W + 1 && !log; x++) for (let z = O.z - 2; z <= O.z + plan.D + 1 && !log; z++) {
            const b = bot.blockAt(new Vec3(x, y, z)); if (b && /_log$|_stem$/.test(b.name) && !world.isProtected(b.position, b.name) && !world.isManMade(b.name)) log = b
          }
          if (!log) break
          const species = log.name.replace(/_(log|stem)$/, '')
          // pień: najniższa kłoda tego gatunku połączona z tą (gałąź w obrysie może należeć do drzewa obok)
          let base = log.position; const seen = new Set([U.key(base)]); const q = [base]
          while (q.length && seen.size < 120) { const p = q.shift(); if (p.y < base.y) base = p; for (const [dx, dy, dz] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, -1, 0], [-1, -1, 0], [0, -1, 1], [0, -1, -1]]) { const n = p.offset(dx, dy, dz); const k = U.key(n); if (seen.has(k)) continue; seen.add(k); const nb = bot.blockAt(n); if (nb && nb.name === log.name) q.push(n) } }
          brain.step('ścinam całe drzewo przy budowie (' + U.fmt(base) + ')')
          await chopTree(ctx, job, sig, { base, species })
          cp.removedTrees.push({ pos: U.arr(base), species })
          const still = bot.blockAt(log.position); if (still && still.name === log.name) break // nie dał rady – nie kręć się
        }
        cp.trees = true
      }

      // --- teren: usuń to, co przeszkadza w obrysie (trawa, kwiaty, ziemia ponad poziomem) ---
      if (!cp.cleared) {
        brain.step('przygotowuję teren')
        const rm = []
        for (let y = O.y + plan.top + 1; y >= O.y; y--) for (let x = O.x - 1; x <= O.x + plan.W; x++) for (let z = O.z - 1; z <= O.z + plan.D; z++) {
          U.check(sig)
          const p = new Vec3(x, y, z); const b = bot.blockAt(p)
          if (!b || /^(air|cave_air|water)$/.test(b.name)) continue
          const inPlan = plan.blocks.find(q => q.p[0] === x - O.x && q.p[1] === y - O.y && q.p[2] === z - O.z)
          if (inPlan && isDone(p, want(inPlan.m), inPlan.s)) continue
          if (y === O.y && !inPlan) continue // poziom fundamentu poza obrysem zostaje
          // nigdy nie ruszaj wyposażenia, drzwi, łóżek, skrzyń (zawartość!) ani rzeczy postawionych przez Piotrka
          if (/_door$|_bed$|chest|barrel|furnace|smoker|crafting_table|torch|lantern|shulker|anvil|enchanting|brewing|_sign$|_banner$|flower_pot|ladder/.test(b.name)) continue
          if (!inPlan && world.isManMade(b.name)) continue // coś dobudowanego — nie moje, zostaje
          if (b.boundingBox !== 'block' && !act.REPLACEABLE_RE.test(b.name)) rm.push([p, false])
          else if (b.boundingBox === 'block') rm.push([p, true])
        }
        // najpierw ocena, ile tego jest (drewno/kamień/ziemia) → odpowiednie narzędzie, potem kopanie
        act.planWork(rm.map(([p]) => U.arr(p)), job)
        for (const [p, collect] of rm) { U.check(sig); await act.dig(sig, { pos: U.arr(p), collect }, job) }
        cp.cleared = true
      }

      // --- nowe budowanie: pustki pod podłogą wypełnij do gruntu (dom nie wisi nad dziurą, nic się pod nim nie spawnuje) ---
      if (!cp.filled) {
        brain.step('dopełniam fundament do gruntu')
        for (let x = 0; x < plan.W; x++) for (let z = 0; z < plan.D; z++) {
          // od dna dołka w górę (każdy blok ma podparcie pod sobą) – po wyrównaniu terenu dołki mają do 3–4 bloków
          let depth = 0; while (depth < 4) { const b = bot.blockAt(O.offset(x, -depth - 1, z)); if (!b || b.boundingBox === 'block') break; depth++ }
          for (let dy = depth; dy >= 1; dy--) {
            U.check(sig)
            if (!act.count('SCAFFOLD')) break
            await act.place(sig, { pos: U.arr(O.offset(x, -dy, z)), item: 'SCAFFOLD', tag: 'fundament' }, job)
          }
        }
        cp.filled = true
      }

      // --- budowa: warstwami od dołu, kilka przejść (dach potrzebuje podparcia) ---
      const failed = {}
      // poprawianie: ile złych bloków trzeba zdjąć (np. drewno) → narzędzie do tego od razu
      act.planWork(todo().map(b => O.offset(...b.p)).filter(p => { const c = bot.blockAt(p); return c && c.boundingBox === 'block' }).map(U.arr), job)
      // kreatywny: wszystkie materiały z ekwipunku twórczego OD RAZU (inaczej np. szkło „pomijane, bo brak” = dziury w oknach)
      if (act.creative && act.creative()) {
        cp.found = 'cobblestone'
        for (const it of new Set(plan.blocks.map(b => want(b.m)).concat(['cobblestone', W + '_door', 'torch', 'chest', 'crafting_table']).filter(Boolean))) { U.check(sig); if (act.count(it) < 32) await act.creativeGive(it, 64) }
      }
      for (let pass = 0; pass < 3; pass++) {
        let left = todo()
        if (!left.length) break
        job.progress = `${plan.blocks.length - left.length}/${plan.blocks.length}`
        // KOLEJNOŚĆ: warstwa po warstwie od dołu, a w warstwie zawsze NAJBLIŻSZY blok – co sięga ręką z miejsca, stawia
        // od razu, zamiast biegać od lewej do prawej po 2 bloki (cała ściana za jednym przejściem)
        // warstwa po warstwie; po każdej warstwie sprawdzenie i dołożenie pominiętych, ZANIM pójdzie wyżej
        const order = []
        while (left.length) {
          const y = Math.min(...left.map(b => b.p[1])); const layer = left.filter(b => b.p[1] === y); left = left.filter(b => b.p[1] !== y)
          const all = layer.slice()
          const lastB = [...order].reverse().find(q => q.p); let at = lastB ? O.offset(...lastB.p) : bot.entity.position
          while (layer.length) {
            let bi = 0, bd = Infinity
            for (let i = 0; i < layer.length; i++) { const d = O.offset(...layer[i].p).distanceTo(at); if (d < bd) { bd = d; bi = i } }
            const b = layer.splice(bi, 1)[0]; order.push(b); at = O.offset(...b.p)
          }
          order.push({ check: all })
        }
        for (const b of order) {
          U.check(sig)
          if (b.check) { // koniec warstwy: czego brakuje? → dołóż od razu (bez zwalniania budowy)
            for (const m of b.check.filter(q => !isDone(O.offset(...q.p), want(q.m), q.s) && act.count(want(q.m)))) { U.check(sig); await act.place(sig, { pos: U.arr(O.offset(...m.p)), item: want(m.m), state: m.s, tag: 'dom' }, job).catch(() => {}) }
            continue
          }
          const item = want(b.m)
          if (!act.count(item)) { failed['brak ' + item] = (failed['brak ' + item] || 0) + 1; continue }
          const p = O.offset(...b.p)
          const cur = bot.blockAt(p)
          if (cur && !/^(air|cave_air|void_air)$/.test(cur.name) && (cur.boundingBox === 'block' || cur.name === item) && !isDone(p, item, b.s)) await act.dig(sig, { pos: U.arr(p), collect: true }, job)
          const r = await act.place(sig, { pos: U.arr(p), item, state: b.s, tag: 'dom' }, job)
          if (!r.ok) failed[r.why.split(' (')[0]] = (failed[r.why.split(' (')[0]] || 0) + 1
          job.progress = `${plan.blocks.length - todo().length}/${plan.blocks.length}`
          // ważne zadanie: co N bloków (domyślnie każdy) zapis postępu na dysk + w pamięci budowli (po restarcie/kicku wraca dokładnie tu)
          const every = Math.max(1, Math.min(20, Number(((ctx.settings && ctx.settings()) || {}).behavior?.checkpointEvery) || 1)) // ustawienia: co ile bloków
          if ((cp.placed = (cp.placed || 0) + 1) % every === 0) { brain.checkpoint && brain.checkpoint(); world.updateBuilding(cp.bid, { progress: job.progress, t: Date.now() }) }
        }
      }
      // --- drzwi i wyposażenie ---
      if (!doorPlaced(ctx, O, plan) && act.count(/_door$/)) {
        const dp = O.offset(...plan.door)
        const out = O.offset(plan.door[0], 1, -2)
        await ctx.move.goto(sig, out, 0).catch(() => {})
        await act.place(sig, { pos: U.arr(dp), item: act.findItem(/_door$/).name, tag: 'dom' }, job)
      }
      for (const f of plan.furniture) {
        U.check(sig)
        const it = f.m === 'TABLE' ? 'crafting_table' : f.m === 'CHEST' ? 'chest' : f.m === 'FURNACE' ? 'furnace' : 'torch'
        if (f.outside) { const g = bot.blockAt(O.offset(f.p[0], 0, f.p[2])); if (!g || g.boundingBox !== 'block') continue } // pochodnia na zewnątrz tylko na gruncie
        const p = O.offset(...f.p)
        const cur = bot.blockAt(p); if (cur && (cur.name === it || (it === 'torch' && /torch/.test(cur.name)))) { if (f.m === 'TABLE') cp.table = true; if (f.m === 'CHEST') cp.chest = true; continue }
        if (!act.count(it)) continue
        const r = await act.place(sig, { pos: U.arr(p), item: it, tag: 'dom' }, job)
        if (r.ok && f.m === 'TABLE') cp.table = true
        if (r.ok && f.m === 'CHEST') cp.chest = true
      }
      // --- za każde ścięte drzewo sadzonka kawałek od domu (wygląd), nie na drodze do drzwi ---
      if (cp.removedTrees?.length && !cp.replanted && ((ctx.settings && ctx.settings().behavior) || {}).replant !== false) {
        for (const t of cp.removedTrees) {
          U.check(sig)
          const sap = act.findItem(new RegExp('^' + t.species + '_sapling$')) || act.findItem(/_sapling$/); if (!sap) break
          let spot = null
          for (let r = 4; r <= 8 && !spot; r++) for (let k = 0; k < 12 && !spot; k++) {
            const x = Math.round(O.x + plan.W / 2 + Math.cos(k / 12 * Math.PI * 2 + r) * (plan.W / 2 + r)); const z = Math.round(O.z + plan.D / 2 + Math.sin(k / 12 * Math.PI * 2 + r) * (plan.D / 2 + r))
            if (z < O.z && Math.abs(x - (O.x + plan.door[0])) <= 2) continue // przed drzwiami zostaw przejście
            for (let y = O.y + 2; y >= O.y - 3; y--) { const g = bot.blockAt(new Vec3(x, y, z)); const up = bot.blockAt(new Vec3(x, y + 1, z)); const up2 = bot.blockAt(new Vec3(x, y + 2, z)); if (g && /^(grass_block|dirt|podzol|coarse_dirt|rooted_dirt)$/.test(g.name) && up && up.name === 'air' && up2 && up2.name === 'air') { spot = new Vec3(x, y + 1, z); break } }
          }
          if (spot) await act.place(sig, { pos: U.arr(spot), item: sap.name, tag: 'drzewo' }, job)
        }
        cp.replanted = true
      }
      // --- najpierw sprzątnij rusztowanie (tylko bloki robocze, NIGDY bloki planu domu), potem sprawdź na żywo ---
      const keep = plan.blocks.map(b => U.arr(O.offset(...b.p)).join(','))
      await ctx.JOBS.cleanup.run(ctx, Object.assign({}, job, { args: { since: job.t, keep, quiet: true }, cp: job.cp }), sig).catch(() => {})
      // --- sprawdzenie: liczę bloki na żywo, nie wierzę sobie na słowo (każda dziura w ścianie/podłodze/fundamencie) ---
      const left = plan.blocks.filter(b => !isDone(O.offset(...b.p), want(b.m), b.s) && !(b.m === 'GLASS' && !hasGlass()))
      const holes = left.filter(b => { const x = bot.blockAt(O.offset(...b.p)); return !x || x.boundingBox !== 'block' })
      if (holes.length) U.log(`sprawdzenie domu: ${holes.length} dziur – np. ${holes.slice(0, 4).map(b => U.fmt(O.offset(...b.p))).join(', ')}`)
      const d = world.detectBuilding(O.offset(plan.door[0], 1, 0), { minBlocks: 10 })
      const patch = { status: left.length ? 'niedokończony' : 'gotowy', missing: left.length, doors: d ? d.doors : B.doors, t: Date.now() }
      world.updateBuilding(cp.bid, patch)
      if (left.length && v2 && !cp.selfFix) { // nowe budowanie: sam sprawdza i raz dokańcza (z dozbieraniem materiałów)
        cp.selfFix = true
        brain.step(`brakuje ${left.length} bloków – dokańczam sam`)
        return J.build.run(ctx, job, sig)
      }
      if (left.length) {
        const why = Object.entries(failed).map(([k, v]) => `${k} (${v})`).join(', ') || 'nie wszystko się postawiło'
        return { ok: false, why: `prawie gotowe — brakuje ${left.length} bloków (np. ${left.slice(0, 3).map(b => U.fmt(O.offset(...b.p))).join(', ')}): ${why}. Napisz „popraw dom”, dokończę`, missing: left.map(b => U.arr(O.offset(...b.p))) }
      }
      bot.emit('claude_photo', { name: 'dom-gotowy', at: [O.x + Math.floor(plan.W / 2), O.y, O.z + Math.floor(plan.D / 2)], r: Math.max(plan.W, plan.D) + 6 }) // zdjęcie po (porównanie z „miejsce-budowy”)
      return { ok: true, say: `Dom gotowy (${plan.name}, ${W}${cp.style ? ', styl: ' + (STYLES[cp.style] || {}).name : ''}${pal.id !== 'jednolity' ? ', paleta: ' + pal.name : ''}). Drzwi od północy.` }
    }
  }

  function doorPlaced (ctx, O, plan) { const b = ctx.bot.blockAt(O.offset(...plan.door)); return !!(b && /_door$/.test(b.name)) }

  function chooseWood (ctx) {
    const { bot, act, world } = ctx
    const score = {}
    for (const [n, c] of Object.entries(act.inventory())) if (/_log$|_stem$|_planks$/.test(n)) { const t = woodOf(n); score[t] = (score[t] || 0) + (/_planks$/.test(n) ? c : c * 4) }
    const share = world.treeShare()
    for (const [t, s] of Object.entries(share)) score[t] = (score[t] || 0) + s * 40
    let best = null; let bs = -1
    for (let [t, v] of Object.entries(score)) { if (t === 'acacia') continue; if (t === 'birch') v *= 0.35; if (v > bs) { bs = v; best = t } }
    return best || 'oak'
  }

  /** Płaskie, wolne miejsce (bez drzew, wody i budowli) w spirali wokół punktu. */
  function findSite (ctx, plan, near) {
    const { bot, world } = ctx
    // GRUNT = naturalny teren pod gołym niebem: nie kupa ziemi postawiona przez kogoś, nie podłoga ani dach
    // innego domu, nie rusztowanie. (Historia: bot postawił dom na kupie ziemi w środku innego domu.)
    const NATURAL_RE = /^(grass_block|dirt|coarse_dirt|podzol|mycelium|rooted_dirt|moss_block|mud|sand|red_sand|gravel|clay|snow_block|stone|andesite|diorite|granite|tuff|deepslate|calcite|dripstone_block|.*terracotta|sandstone|red_sandstone)$/
    // drzewa nie przekreślają miejsca (budowa i tak ścina całe drzewa przy domu) – grunt szukamy pod nimi
    const groundY = (x, z, y0) => {
      for (let y = y0 + 8; y >= y0 - 8; y--) {
        const b = bot.blockAt(new Vec3(x, y, z)); if (!b) return null
        if (/water|lava/.test(b.name)) return null
        if (/_log$|_stem$|_leaves$/.test(b.name)) continue
        if (b.boundingBox === 'block') {
          if (!NATURAL_RE.test(b.name) || world.placedAt(b.position)) return null // postawione / budowla – to nie grunt
          return y
        }
      }
      return null
    }
    const TREE_RE = /_log$|_stem$|_leaves$|vine|bee_nest/
    const cx = Math.floor(near.x), cz = Math.floor(near.z), cy = Math.floor(near.y)
    // dwa przejścia: najpierw płasko i bez drzew (jak dotąd), potem z WYRÓWNANIEM terenu (różnica do 3 bloków, drzewa
    // do ścięcia) – wybór miejsca z najmniejszą robotą ziemną; poziom podłogi = ten, przy którym trzeba najmniej kopać i sypać
    for (const relaxed of [false, true]) {
      let best = null
      for (let r = 4; r <= 24; r++) {
        for (let k = 0; k < 16; k++) {
          const x0 = Math.round(cx + Math.cos(k / 16 * Math.PI * 2) * r) - Math.floor(plan.W / 2)
          const z0 = Math.round(cz + Math.sin(k / 16 * Math.PI * 2) * r) - Math.floor(plan.D / 2)
          const hs = []; let bad = false; let trees = 0
          for (let x = x0 - 1; x <= x0 + plan.W && !bad; x++) for (let z = z0 - 1; z <= z0 + plan.D && !bad; z++) {
            const g = groundY(x, z, cy); if (g == null) { bad = true; break }
            hs.push(g)
            if (world.buildingAt(new Vec3(x, g + 1, z), 3)) bad = true // z odstępem od innych domów
            for (let y = g + 1; y <= g + plan.top + 1 && !bad; y++) {
              const b = bot.blockAt(new Vec3(x, y, z)); if (!b || b.boundingBox !== 'block') continue
              if (TREE_RE.test(b.name)) { if (!relaxed) bad = true; else trees++ } else bad = true
            }
            if (!relaxed && world.openSky && !world.openSky(new Vec3(x, g + 1, z))) bad = true // pod dachem / w jaskini
          }
          // nie buduj na sobie ani na Piotrku
          for (const e of [bot.entity, ctx.ownerEntity()].filter(Boolean)) if (e.position.x >= x0 - 2 && e.position.x <= x0 + plan.W + 1 && e.position.z >= z0 - 2 && e.position.z <= z0 + plan.D + 1) bad = true
          if (bad) continue
          const lo = Math.min(...hs), hi = Math.max(...hs)
          if (hi - lo > (relaxed ? 3 : 1)) continue
          let g = lo, cost = Infinity
          for (let lvl = lo; lvl <= hi; lvl++) { const c = hs.reduce((a, h) => a + (h > lvl ? h - lvl : (lvl - h) * 1.5), 0); if (c < cost) { cost = c; g = lvl } }
          if (!relaxed) { const freq = {}; for (const h of hs) freq[h] = (freq[h] || 0) + 1; g = +Object.entries(freq).sort((p, q) => q[1] - p[1])[0][0] }
          const score = cost + trees * 0.5 + r * 0.3
          if (!best || score < best.score) best = { x0, z0, g, score, diff: hi - lo, trees, dig: hs.filter(h => h > g).reduce((a, h) => a + h - g, 0), fill: hs.filter(h => h < g).reduce((a, h) => a + g - h, 0) }
          if (!relaxed) break // płaskie miejsce bez roboty – bierz pierwsze najbliższe
        }
        if (best && !relaxed) break
      }
      if (best) {
        const site = new Vec3(best.x0, best.g + 1, best.z0)
        U.log(`miejsce na dom: ${U.fmt(site)} – ${relaxed ? `wyrównuję teren (różnica ${best.diff}, kopię ~${best.dig}, sypię ~${best.fill}, drzewa: ${best.trees ? 'tak' : 'nie'})` : 'naturalny grunt, płasko'}`)
        bot.emit('claude_photo', { name: 'miejsce-budowy', at: [best.x0 + Math.floor(plan.W / 2), best.g + 1, best.z0 + Math.floor(plan.D / 2)], r: Math.max(plan.W, plan.D) + 6 })
        site.leveling = relaxed ? { dig: best.dig, fill: best.fill, trees: best.trees } : null
        return site
      }
    }
    return null
  }

  // ---------- PIERWSZE ŁÓŻKO ----------
  const woolColors = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray',
    'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black']
  const enoughWool = act => woolColors.map(color => color + '_wool').find(name => act.count(name) >= 3)
  async function getBedWool (ctx, job, sig) {
    const { bot, act, world, move } = ctx
    const keys = bot.registry.entitiesByName.sheep?.metadataKeys || []
    const woolIndex = keys.indexOf('wool')
    const babyIndex = keys.indexOf('baby')
    const woolOf = e => woolColors[(e.metadata?.[woolIndex] ?? 0) & 15] + '_wool'
    const clipped = e => ((e.metadata?.[woolIndex] ?? 0) & 16) !== 0
    const used = new Set()
    if (!act.count('shears') && act.count('iron_ingot') >= 2) await act.craft(sig, { item: 'shears', count: 1 }, job)
    const nearby = e => Object.values(bot.entities).filter(other =>
      other.name === 'sheep' && other.isValid !== false && other.position.distanceTo(e.position) <= 16).length
    const wild = e => !world.buildingAt(e.position, 1) && !bot.findBlock({
      matching: b => /_fence$|_fence_gate$|_wall$/.test(b.name), point: e.position, maxDistance: 3
    })
    for (let attempt = 0; attempt < 8 && !enoughWool(act); attempt++) {
      U.check(sig)
      const candidates = Object.values(bot.entities).filter(e =>
        e.name === 'sheep' && e.isValid !== false && !used.has(e.id) && !clipped(e) &&
        !e.metadata?.[babyIndex] && e.position.distanceTo(bot.entity.position) <= 32)
      const count = name => candidates.filter(e => woolOf(e) === name).length
      candidates.sort((a, b) => act.count(woolOf(b)) - act.count(woolOf(a)) ||
        count(woolOf(b)) - count(woolOf(a)) || a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))
      const shears = act.findItem('shears')
      const target = candidates.find(e => wild(e) && (shears || nearby(e) > 2))
      if (!target) break
      used.add(target.id)
      ctx.brain.step(shears ? 'strzygę owcę na wełnę' : 'zdobywam wełnę na łóżko')
      const path = await move.pf(sig, new move.goals.GoalFollow(target, 2), move.moves.safe, { maxMs: 6500, stuckMs: 2500 })
      if (!path.ok || !target.isValid || !wild(target) || clipped(target)) continue
      const before = new Set(Object.keys(bot.entities).map(Number))
      if (shears) {
        await bot.equip(shears, 'hand')
        U.check(sig)
        await bot.activateEntity(target)
      } else {
        if (nearby(target) <= 2) continue
        const weapon = act.findItem(/_(sword|axe)$/)
        if (weapon) await act.equip(sig, { item: weapon.name, dest: 'hand' })
        await act.attack(sig, { entity: target, hits: 9, maxMs: 11000 }, job)
      }
      await act.pickup(sig, { near: U.arr(target.position), item: /_wool$/, before, settle: 800, radius: 5, maxMs: 3500 })
    }
    return enoughWool(act)
  }

  J.bed = {
    label: () => 'robię i stawiam swoje łóżko',
    run: async (ctx, job, sig) => {
      const { act, world, bot, move } = ctx
      if (!act.count(/_bed$/)) {
        const wool = enoughWool(act) || await getBedWool(ctx, job, sig)
        if (!wool) return { ok: false, why: 'potrzebuję trzech sztuk wełny jednego koloru' }
        const table = act.count('crafting_table') || bot.findBlock({ matching: bot.registry.blocksByName.crafting_table?.id ?? -1, maxDistance: 32 })
        const planks = table ? 3 : 7
        if (act.count(/_planks$/) < planks && !act.count(/_log$|_stem$/) && !job.cp.woodTried) {
          const cp = job.cp.bedWood ||= {}
          await ctx.JOBS.collect.run(ctx, { ...job, args: { count: 2 }, cp }, sig)
          job.cp.woodTried = true
        }
        const lg = act.findItem(/_log$|_stem$/)
        if (act.count(/_planks$/) < planks && lg) await act.craft(sig, { item: woodOf(lg.name) + '_planks', count: planks - act.count(/_planks$/) }, job)
        const r = await act.craft(sig, { item: wool.replace('_wool', '_bed'), count: 1 }, job)
        if (!r.ok) return r
      }
      const home = world.buildings().find(b => b.made === 'Claude' && b.status === 'gotowy')
      const center = home?.origin ? U.v(home.origin).offset(2, 1, 2) : (world.base() || bot.entity.position)
      await move.goto(sig, center, 2)
      const safe = p => move.fits(p) && !move.danger(p) && !world.isOwnerBed(p) && !act.placementOccupied(p) &&
        (!world.buildingAt(p, 0) || world.buildingAt(p, 0) === home)
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [2, 0], [0, 2], [-2, 0], [0, -2]]) {
        const p = U.v(center).floored().offset(dx, 0, dz)
        if (!safe(p)) continue
        for (const [facing, x, z] of [['north', 0, -1], ['south', 0, 1], ['east', 1, 0], ['west', -1, 0]]) {
          U.check(sig)
          const head = p.offset(x, 0, z)
          if (!safe(head) || head.equals(bot.entity.position.floored())) continue
          const bed = act.findItem(/_bed$/)
          if (!bed) return { ok: false, why: 'brak łóżka w ekwipunku' }
          const r = await act.place(sig, { pos: U.arr(p), item: bed.name, state: { facing }, tag: 'łóżko' },
            { ...job, grants: { ...job.grants, build: true } })
          const footBlock = bot.blockAt(p)
          const properties = footBlock?.getProperties()
          const actualDir = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[properties?.facing]
          const other = actualDir && (properties.part === 'head'
            ? p.offset(-actualDir[0], 0, -actualDir[1])
            : p.offset(actualDir[0], 0, actualDir[1]))
          const otherBlock = other && bot.blockAt(other)
          const otherProperties = otherBlock?.getProperties()
          if (r.ok && footBlock?.name === bed.name && otherBlock?.name === bed.name &&
            otherProperties.facing === properties.facing && otherProperties.part !== properties.part) {
            world.setBed('mine', properties.part === 'head' ? other : p)
            return { ok: true, say: 'Łóżko stoi (' + U.fmt(world.bed('mine')) + '). W nocy w nim śpię.' }
          }
        }
      }
      return { ok: false, why: 'nie znalazłem dwóch wolnych miejsc na łóżko' }
    }
  }
  // ---------- DOM WYKOPANY W SKALE ----------
  J.cave = {
    label: (a) => 'kopię dom w skale' + (a.size === 'duzy' ? ' (duży)' : ''),
    run: async (ctx, job, sig) => {
      const { bot, act, world, brain, chat } = ctx
      const a = job.args; const cp = job.cp
      const dims = CAVE_SIZES[a.size] || CAVE_SIZES.dom; const { W, L, H } = dims; const hw = (W - 1) / 2
      const free = !!(act.creative && act.creative())
      // --- miejsce: zbocze z grubą skałą (sprawdzone raz, zapamiętane w postępie zadania) ---
      if (!cp.S) {
        brain.step('szukam zbocza ze skały')
        const near = a.near ? U.v(a.near) : (ctx.ownerPos() ? ctx.ownerPos().pos : bot.entity.position)
        const site = findCaveSite((p) => bot.blockAt(p), near, dims, { excluded: (p) => !!world.buildingAt(p, 0) || world.placedAt(p) })
        if (site.none) return { ok: false, why: site.why + ' – podejdź do góry/zbocza i powiedz jeszcze raz' }
        cp.S = U.arr(site.S); cp.dir = site.dir
        U.log(`dom w skale: wejście ${U.fmt(site.S)} → ${site.dir}, ocena ${site.score.toFixed(2)}`)
      }
      const S = U.v(cp.S); const P = caveFrame(S, cp.dir)
      const box = [P(0, -hw - 1, -1), P(L + 1, hw + 1, H)]
      const min = [0, 1, 2].map(i => Math.min(U.arr(box[0])[i], U.arr(box[1])[i])), max = [0, 1, 2].map(i => Math.max(U.arr(box[0])[i], U.arr(box[1])[i]))
      job.grants = Object.assign({}, job.grants, { area: [min, max], build: true, dig: true })
      if (!cp.announced) { cp.announced = true; bot.emit('claude_photo', { name: 'miejsce-domu-w-skale', at: U.arr(P(L / 2, 0, 1)), r: L + 6 }); if (job.by !== 'sonnet') chat.say(`Kopię dom w skale (${W}x${L}, wys. ${H}) – wejście na ${U.fmt(S)}.`, { to: job.for }) }
      const isAir = (p) => { const b = bot.blockAt(p); return b && /^(air|cave_air|void_air)$/.test(b.name) }
      const isSolid = (p) => { const b = bot.blockAt(p); return b && b.boundingBox === 'block' && !CAVE_FALL_RE.test(b.name) }
      // --- 0. rzeczy do zrobienia PRZED kopaniem (drzwi, skrzynia, pochodnie): stół stanie na zewnątrz, nie w pokoju ---
      if (!free && !cp.prep) {
        const planks = () => act.count(/_planks$/)
        const morePlanks = async (n) => { if (planks() >= n) return; const lg = act.findItem(/_log$|_stem$/); if (lg) await act.craft(sig, { item: woodOf(lg.name) + '_planks', count: Math.ceil((n - planks()) / 4) * 4 }, job).catch(() => {}) }
        if (!act.count(/_door$/)) { await morePlanks(6); const pl = act.findItem(/_planks$/); if (pl && planks() >= 6) await act.craft(sig, { item: woodOf(pl.name) + '_door', count: 1 }, job).catch(() => {}) }
        if (!act.count('chest')) { await morePlanks(8); if (planks() >= 8) await act.craft(sig, { item: 'chest', count: 1 }, job).catch(() => {}) }
        if (act.count('torch') < 6 && (act.count('coal') || act.count('charcoal'))) { await morePlanks(2); if (!act.count('stick')) await act.craft(sig, { item: 'stick', count: 4 }, job).catch(() => {}); await act.craft(sig, { item: 'torch', count: 8 }, job).catch(() => {}) }
        cp.prep = true
      }
      // --- 1. wykop: drzwi, potem pokój plaster po plastrze (od góry, od środka), stojąc w już wykopanym ---
      const door = [P(0, 0, 0), P(0, 0, 1)]
      const dig = []
      dig.push(door[1], door[0])
      for (let u = 1; u <= L; u++) for (let h = H - 1; h >= 0; h--) for (const v of [0].concat(...Array.from({ length: hw }, (_, i) => [i + 1, -(i + 1)]))) dig.push(P(u, v, h))
      act.planWork(dig.map(U.arr), job) // ile kopania → od razu kilof (kamienny, gdy dużo)
      for (const p of dig) {
        U.check(sig)
        if (isAir(p)) continue
        const r = await act.dig(sig, { pos: U.arr(p), collect: true }, job)
        if (!r.ok && !isAir(p)) return { ok: false, why: 'nie wykopałem ' + U.fmt(p) + ': ' + r.why }
        job.progress = `kopanie ${dig.indexOf(p) + 1}/${dig.length}`
      }
      // --- 2. skorupa: równa podłoga, cały sufit, ściany bez dziur (urobkiem: bruk/ziemia) ---
      const SPOIL = /^(cobblestone|cobbled_deepslate|dirt|andesite|diorite|granite|tuff|netherrack|blackstone|stone)$/
      const shell = []
      for (let u = 1; u <= L; u++) for (let v = -hw; v <= hw; v++) shell.push(P(u, v, -1), P(u, v, H))
      for (let u = 1; u <= L; u++) for (let h = 0; h < H; h++) shell.push(P(u, -hw - 1, h), P(u, hw + 1, h))
      for (let v = -hw; v <= hw; v++) for (let h = 0; h < H; h++) shell.push(P(L + 1, v, h))
      for (let v = -hw; v <= hw; v++) for (let h = 0; h < H; h++) if (!(v === 0 && h <= 1)) shell.push(P(0, v, h))
      let patched = 0
      for (const p of shell) {
        U.check(sig)
        if (isSolid(p)) continue
        if (free) await act.creativeGive('cobblestone', 64)
        const it = act.findItem(SPOIL); if (!it) { brain.step('brak urobku na łatanie ' + U.fmt(p)); continue }
        const b = bot.blockAt(p); if (b && b.boundingBox === 'block') await act.dig(sig, { pos: U.arr(p) }, job).catch(() => {}) // żwir w ścianie → na bruk
        const r = await act.place(sig, { pos: U.arr(p), item: it.name, tag: 'dom w skale' }, job); if (r.ok) patched++
      }
      // --- 3. okna w ścianie od zbocza (tylko tam, gdzie za ścianą jest powietrze) ---
      const glass = free ? 'glass_pane' : (act.findItem(/glass_pane$|^glass$/) || {}).name
      if (glass && hw >= 2) {
        for (const v of [-2, 2]) {
          const p = P(0, v, 1); if (!isAir(P(-1, v, 1))) continue
          if (free) await act.creativeGive(glass, 4)
          if (!act.count(glass)) break
          const b = bot.blockAt(p); if (b && !/glass/.test(b.name)) await act.dig(sig, { pos: U.arr(p), collect: true }, job).catch(() => {})
          await act.place(sig, { pos: U.arr(p), item: glass, tag: 'dom w skale' }, job).catch(() => {})
        }
      }
      // --- 4. wykończenie deskami (na prośbę): ściany wewnątrz i podłoga ---
      if (a.planks) {
        const wood = a.wood || 'oak'; const pl = wood + '_planks'
        const lining = shell.filter(p => p.y !== P(0, 0, H).y && isSolid(p) && !/_planks$|glass/.test(bot.blockAt(p).name) && !(p.x === door[0].x && p.z === door[0].z))
        if (free) await act.creativeGive(pl, 64)
        if (act.count(pl) < lining.length && !free) {
          const logs = Math.ceil((lining.length - act.count(pl)) / 4)
          if (act.count(logName(wood)) < logs) brain.step(`na deski potrzebuję ${logs} kłód ${wood} – wykładam, ile mam`)
          else await act.craft(sig, { item: pl, count: lining.length - act.count(pl) }, job)
        }
        for (const p of lining) { U.check(sig); if (!act.count(pl)) break; await act.dig(sig, { pos: U.arr(p), collect: true }, job).catch(() => {}); await act.place(sig, { pos: U.arr(p), item: pl, tag: 'dom w skale' }, job).catch(() => {}) }
      }
      // --- 5. światło wszędzie (pochodnie w narożnikach i co 4 bloki) – w ciemnym miejscu spawnują się moby ---
      const torchAt = []
      for (let u = 1; u <= L; u += 3) for (const v of [-hw, hw]) torchAt.push(P(u, v, 0))
      torchAt.push(P(L, -hw, 0), P(L, hw, 0))
      if (free) await act.creativeGive('torch', 16)
      let lit = 0
      for (const p of torchAt) { U.check(sig); if (!act.count('torch')) break; const b = bot.blockAt(p); if (b && /torch/.test(b.name)) { lit++; continue } if (isAir(p)) { const r = await act.place(sig, { pos: U.arr(p), item: 'torch', tag: 'dom w skale' }, job); if (r.ok) lit++ } }
      // --- 6. drzwi (od zbocza, otwierane do środka) ---
      let doorOk = false
      { const b = bot.blockAt(door[0]); doorOk = !!(b && /_door$/.test(b.name)) }
      if (!doorOk) {
        if (free && !act.count(/_door$/)) await act.creativeGive('spruce_door', 1)
        const d = act.findItem(/_door$/)
        if (d) { const r = await act.place(sig, { pos: U.arr(door[0]), item: d.name, state: { facing: cp.dir }, tag: 'dom w skale' }, job); doorOk = r.ok }
      }
      // --- 7. urobek do skrzyni w głębi pokoju (16 bruku zostawiam na narzędzia/łatanie) ---
      let stored = 0
      const chestP = P(L, 0, 0)
      if (!free) {
        const cb = bot.blockAt(chestP)
        if (cb && !/chest/.test(cb.name) && act.count('chest')) await act.place(sig, { pos: U.arr(chestP), item: 'chest', state: { facing: OPP_DIR[cp.dir] }, tag: 'dom w skale' }, job).catch(() => {})
        if (/chest/.test((bot.blockAt(chestP) || {}).name || '')) {
          const keep = Math.min(16, act.count('cobblestone'))
          for (const [n, c] of Object.entries(act.inventory())) {
            if (!SPOIL.test(n) && !/^(gravel|flint|cobbled_deepslate|deepslate|clay_ball)$/.test(n)) continue
            const cnt = n === 'cobblestone' ? c - keep : c; if (cnt <= 0) continue
            const r = await act.put(sig, { pos: U.arr(chestP), item: n, count: cnt }, job).catch(() => null); if (r && r.ok) stored += cnt
          }
          world.addChest && world.addChest(chestP)
        }
      }
      // --- zapis budowli (chroniona jak dom) + zdjęcie po ---
      const b = world.addBuilding({ name: 'dom w skale', owner: U.owner(), made: 'Claude', plan: 'jaskinia', origin: U.arr(S), min, max, doors: doorOk ? [U.arr(door[0])] : [], status: 'gotowy' })
      bot.emit('claude_photo', { name: 'dom-w-skale-gotowy', at: U.arr(P(L / 2, 0, 1)), r: L + 6 })
      const notes = [patched ? `załatałem ${patched} dziur` : '', lit < torchAt.length ? `pochodni ${lit}/${torchAt.length} (brak węgla?)` : '', doorOk ? '' : 'bez drzwi (brak desek)', stored ? `urobek w skrzyni (${stored})` : ''].filter(Boolean)
      return { ok: true, say: `Dom w skale gotowy (${W}x${L}, wejście ${U.fmt(S)})` + (notes.length ? ' – ' + notes.join(', ') : '') + '.', building: b.id }
    }
  }
  { const inner = J.build.run; J.build.run = async (ctx, job, sig) => { try { return await inner(ctx, job, sig) } finally { if (ctx.move) ctx.move.noPlaceZone = null } } } // strefa „nie stawiaj” tylko na czas budowy
  J._findSite = findSite // do testów
  return J
}

module.exports = { createBuildJob, houseBlueprint, styledBlueprint, PLANS, STYLES, PALETTES, paletteFor, withState, findCaveSite, caveFrame, CAVE_SIZES }
