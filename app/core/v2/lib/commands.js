// SZYBKIE POLECENIA — bot rozumie je sam i wykonuje od razu (bez czekania na Sonneta).
// Wszystko inne (rozmowa, nietypowe prośby) idzie do Sonneta jako zdarzenie `chat`.
// Zasada posłuszeństwa: wyraźne polecenie Piotrka daje zadaniu zgodę (grants), np. „zniszcz mój dom” = może niszczyć.
'use strict'
const U = require('./util')
const { PL_WOOD } = require('./jobs')

const WOOD = [[/ciemn\w* d[ęe]b/, 'dark_oak'], [/blad\w* d[ęe]b/, 'pale_oak'], [/d[ęe]b/, 'oak'], [/[śs]wierk/, 'spruce'], [/brzoz/, 'birch'], [/d[żz]ungl/, 'jungle'], [/akacj|sawann/, 'acacia'], [/namorzyn|mangrow/, 'mangrove'], [/wi[śs]n/, 'cherry']]
const wood = (t) => { for (const [re, w] of WOOD) if (re.test(t)) return w; return null }
const num = (t, d) => { const m = /(\d+)/.exec(t); return m ? parseInt(m[1], 10) : d }

function createCommands (ctx) {
  const { brain, world, chat } = ctx
  // dla kogo: ten, kto napisał polecenie; zgody (niszczenie, kopanie w dół, atak) daje tylko właściciel
  const L = (meta) => {
    const m = Object.assign({ by: 'bot-local', for: ctx._asker || U.owner(), why: 'kazałeś', grants: {} }, meta || {})
    if (ctx._asker && !U.isOwner(ctx._asker)) m.grants = {}
    return m
  }
  const ownerSpot = () => { const o = ctx.ownerPos(); return o ? o.pos : ctx.bot.entity.position }
  const R = []
  const on = (re, fn) => R.push([re, fn])

  on(/^(?:wykop|wygrzeb) si[ęe] (?:na powierzchni[ęe]|spod ziemi)[.!]*$/iu, () => {
    brain.add('escapeUp', {}, L())
    return 'Szukam bezpiecznej drogi schodami na powierzchnię.'
  })

  // --- odpowiedzi na pytanie „na pewno?” ---
  // 3.5: każde „tak/nie” (U.yesNo: „ok”, „jasne”, „spoko”, „tak 👍”, „nie trzeba”…). Bez pytania zadania → false:
  // odpowiedź idzie dalej do AI razem z jego ostatnim pytaniem (core.onChat)
  const YN = { test: (t) => !!U.yesNo(t), exec: (t) => U.yesNo(t) ? [t] : null } // jak wyrażenie regularne (isCommand/handle)
  on(YN, (m, text) => {
    const yn = U.yesNo(text); if (!yn || !(brain.pendingQuestion && brain.pendingQuestion())) return false
    const j = brain.answer(yn === 'yes', ctx._asker); if (!j) return false
    if (yn === 'yes') return 'OK, robię: ' + j.label + '.'
    return j.noSay || 'OK, nie robię tego.'
  })

  // --- przerwij / tryby ---
  on(/^(stop|przesta[nń]|anuluj( wszystko)?|zostaw to|nie r[óo]b tego|koniec)(?![\p{L}\d])/iu, () => { const c = brain.cancel('all', 'stop od ' + (ctx._asker || U.owner())); return c.length ? 'Przerywam: ' + c.join(', ') + '.' : 'OK, nic nie robię — pilnuję bazy.' })
  // 3.4.1 (#51): „chodź do/na <miejsce>” to miejsce, nie „idź za mną”; przeczenie („do mnie nie podchodź”) nie włącza chodzenia
  on(/^(chod[źz]|cho[ćc]|do mnie|za mn[ąa]|follow|id[źz] za mn[ąa])(?![\p{L}\d])(?! (do|na) (?!mnie(?![\p{L}\d])))(?!.*(^|\s)nie(?![\p{L}\d]))/iu, () => { brain.add('follow', {}, L()); return 'Idę za tobą.' })
  on(/^(czekaj|st[óo]j|zosta[nń]( tu)?|wait|poczekaj)(?![\p{L}\d])/iu, () => { brain.add('wait', {}, L()); return 'Czekam tu.' })
  on(/^(r[óo]b swoje|wzn[óo]w|kontynuuj|wracaj do pracy|r[óo]b dalej|luz|ju[żz] starczy|starczy|swobodnie|mo[żz]esz i[śs][ćc])(?![\p{L}\d])/iu, () => {
    brain.cancel((j) => j.kind === 'follow' || j.kind === 'wait', 'rób swoje')
    const top = brain.top(); return top ? 'Wracam do: ' + top.label + '.' : 'OK, wracam pilnować bazy.'
  })
  on(/^(przyjd[źz]|podejd[źz]|chod[źz] tu)(?![\p{L}\d])/iu, () => { brain.add('come', {}, L()); return 'Już idę.' })

  // --- strefy miast / wsi i nazwy domów (tylko właściciel) ---
  const owner = () => !ctx._asker || U.isOwner(ctx._asker)
  on(/^r[óo]g ([abcd1-4])\s+(miasta|wsi|wioski|osady)\s+(.+)$/iu, (m) => {
    if (!owner()) return 'Strefy wyznacza tylko ' + U.owner() + '.'
    const corner = { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }[m[1]] || m[1].toUpperCase()
    const kind = /^mias/i.test(m[2]) ? 'miasto' : 'wieś'
    const got = world.setTownCorner(m[3], corner, ownerSpot(), kind)
    return `Róg ${corner} ${kind === 'miasto' ? 'miasta' : 'wsi'} „${m[3].trim()}” zapisany (mam rogi: ${got.join(', ')}).` + (got.length >= 2 ? ' Strefa działa – tu okolica zostaje ładna (nie kopię ziemi ani piasku, nie zostawiam kikutów drzew).' : ' Dodaj następne rogi (B, C, D) – wystarczą 2 na prostokąt.')
  })
  on(/^(jakie|lista|poka[żz]) (miasta|wsie|strefy|miejscowo[śs]ci)\??$/iu, () => {
    const t = world.towns(); if (!t.length) return 'Nie mam jeszcze żadnych miast ani wsi. Ustaw: „róg A miasta Nazwa” (stań w rogu).'
    return t.map(x => `${x.kind} ${x.name} (rogi ${Object.keys(x.corners).sort().join('')}, domów: ${world.buildings().filter(b => !b.demolish && world.townAt(U.v(b.min).plus(U.v(b.max)).scaled(0.5)) === x.name).length})`).join('; ')
  })
  on(/^usu[nń] (miasto|wie[śs]|stref[eę]) (.+)$/iu, (m) => owner() ? (world.removeTown(m[2]) ? `Usunąłem strefę „${m[2].trim()}”.` : 'Nie znam takiej strefy.') : 'Strefy zmienia tylko ' + U.owner() + '.')
  on(/^(nazwij|to jest) (ten |m[óo]j )?(dom|budynek|budowl[eę])( nazwą)?:? (.+)$/iu, (m) => {
    if (!owner()) return 'Nazwy domów nadaje tylko ' + U.owner() + '.'
    const b = world.buildingAt(ownerSpot(), 2); if (!b) return 'Nie stoisz przy żadnym znanym mi domu.'
    world.updateBuilding(b.id, { name: m[5].trim() }); const town = world.townAt(U.v(b.min).plus(U.v(b.max)).scaled(0.5))
    return `Ten dom nazywa się teraz „${m[5].trim()}”` + (town ? ` (${town}).` : '.')
  })

  // --- stan ---
  on(/^(co robisz|status|stan|co tam|jak tam|co jest)\??$/iu, () => brain.describe())
  on(/^(gdzie jeste[śs]|twoje kordy|kordy)\??$/iu, () => 'Jestem na ' + U.fmt(ctx.bot.entity.position) + ' (' + Math.round(ctx.bot.entity.position.distanceTo(ownerSpot())) + ' bloków od ciebie).')
  on(/^(co masz|ekwipunek|eq|plecak)\??$/iu, () => { const inv = ctx.act.inventory(); const s = Object.entries(inv).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => v + ' ' + k).join(', '); return s ? 'Mam: ' + s + '.' : 'Nic nie mam.' })
  // zakaz / zgoda na wchodzenie do budowli (dom, przy którym stoi właściciel, albo jego dom)
  on(/^(nie wchod[źz]|zakaz wchodzenia)( do| w)? ?(mojego |naszego |tego )?(domu|budynku|[śs]rodka)?/iu, () => {
    if (ctx._asker && !U.isOwner(ctx._asker)) return 'Zakazy ustawia ' + U.owner() + '.'
    const b = world.buildingAt(ownerSpot(), 3) || world.buildings().find(x => x.owner === U.owner())
    if (!b) return 'Nie wiem, o który dom chodzi – stań w nim albo napisz „to mój dom”.'
    world.updateBuilding(b.id, { noEnter: true })
    if (world.buildingAt(ctx.bot.entity.position, 0) === b) brain.add('goto', { pos: U.arr(ownerSpot().offset(0, 0, -6)), range: 3 }, L({ label: 'wychodzę z domu' }))
    return 'Dobra, do ' + b.name + ' nie wchodzę.'
  })
  on(/^(mo[żz]esz wchodzi[ćc]|wchod[źz] (do domu|[śs]mia[łl]o))/iu, () => {
    const b = world.buildingAt(ownerSpot(), 3) || world.buildings().find(x => x.owner === U.owner()); if (!b) return false
    world.updateBuilding(b.id, { noEnter: false }); return 'OK, mogę wchodzić do ' + b.name + '.'
  })
  // eksperyment „komendy”: właściciel każe użyć komendy serwera, np. „komenda: time set day”
  on(/^(komenda|wykonaj komend[ęe])[:,]? \/?(.+)$/iu, (m) => {
    if (!U.flag('commands')) return 'Komendy mam wyłączone (aplikacja → Alfa).'
    if (ctx._asker && !U.isOwner(ctx._asker)) return 'Komend używam tylko na polecenie ' + U.owner() + '.'
    ctx.chat.cmd(m[2].trim()); return 'Wysłane: /' + m[2].trim()
  })
  on(/^(jak nam idzie|etap gry|jak idzie gra|gdzie jeste[śs]my w grze|jak nam posz[łl]o)\??$/iu, () => ctx.gameStage ? ctx.gameStage().text : false)
  on(/^(wersja|jaka wersja|jak[aą] masz wersj[eę])\??$/iu, () => 'Mam wersję ' + (ctx.appVersion || 'nieznaną') + '.')
  on(/^(pomoc|co umiesz|komendy|help)\??$/iu, () => 'Rozumiem od razu: chodź, czekaj, stop, rób swoje, przyjdź, co robisz, co masz, zbierz drewno [ile] [gatunek], zrób kilof, jedz, śpij, tu jest baza, wracaj do bazy, zapamiętaj miejsce X, idź do X, tu jest twoje łóżko, to moje łóżko, to mój dom, jakie pokoje, co się zmieniło, kop schody w dół, usuń bloki robocze, zniszcz/rozwal (dom), zaatakuj. Resztę po prostu napisz — pomyślę.')

  // --- baza, miejsca, łóżka, budowle ---
  on(/^(tu jest baza|to (jest )?nasza baza|ustaw baz[eę]|pilnuj tu)(?![\p{L}\d])/iu, () => { world.setBase(ownerSpot(), ctx._asker || U.owner()); return 'OK, to nasza baza — pilnuję jej.' })
  on(/^(wracaj do bazy|do bazy|wr[óo][ćc] do bazy|id[źz] do bazy)(?![\p{L}\d])/iu, () => { const b = world.base(); if (!b) return 'Nie mam jeszcze bazy — powiedz „tu jest baza”.'; brain.add('goto', { pos: U.arr(b), range: 2, name: 'baza' }, L()); return 'Wracam do bazy.' })
  on(/^(zapami[ęe]taj|zapisz) miejsce (.+)$/iu, (m) => { world.setPlace(m[2].trim(), ownerSpot().floored()); return `Zapamiętałem miejsce „${m[2].trim()}”.` })
  on(/^(id[źz]|chod[źz]|wr[óo][ćc]) (do|na) (.+)$/iu, (m) => { const p = world.place(m[3]); if (!p) return false; if (p.ask) return p.ask; brain.add('goto', { pos: p.pos, range: 2, name: p.name }, L()); return 'Idę: ' + p.name + '.' })
  on(/^(?!.*\?)(?:(tu|tutaj|to)( jest)? (twoje|dla ciebie) (łóżko|lozko)|twoje (łóżko|lozko))/iu, () => {
    const b = ctx.bot.findBlock({ matching: (x) => ctx.bot.isABed(x) && !world.isOwnerBed(x.position), maxDistance: 6, point: ownerSpot() })
    if (!b) return 'Nie widzę wolnego łóżka obok ciebie.'
    world.setBed('mine', b.position); return 'OK, to moje łóżko (' + U.fmt(b.position) + ').'
  })
  on(/^(?!.*\?)(?:(tu|tutaj|to)( jest)? (moje) (łóżko|lozko)|moje (łóżko|lozko) (jest )?(tu|tutaj))/iu, () => {
    const b = ctx.bot.findBlock({ matching: (x) => ctx.bot.isABed(x), maxDistance: 6, point: ownerSpot() })
    if (!b) return 'Nie widzę łóżka obok ciebie.'
    world.setBed('owner', b.position); return 'Zapamiętane: to twoje łóżko — nigdy w nim nie śpię.'
  })
  on(/^(to|tu) (jest )?(m[óo]j|nasz) (dom|domek|budynek|baza)/iu, (m) => {
    const o = ownerSpot().floored()
    let start = null
    for (let r = 0; r <= 6 && !start; r++) for (let dx = -r; dx <= r && !start; dx++) for (let dy = -2; dy <= 3 && !start; dy++) for (let dz = -r; dz <= r && !start; dz++) { const b = ctx.bot.blockAt(o.offset(dx, dy, dz)); if (b && world.isManMade(b.name)) start = b.position }
    if (!start) return 'Nie widzę budynku przy tobie.'
    const d = world.detectBuilding(start, { minBlocks: 12 }); if (!d) return 'Nie umiem wyznaczyć obrysu tego budynku.'
    const ex = world.buildingAt(start, 1)
    const b = ex ? world.updateBuilding(ex.id, { owner: U.owner(), min: d.min, max: d.max, doors: d.doors }) : world.addBuilding({ name: m[3].toLowerCase() === 'nasz' ? 'nasz dom' : 'dom gracza ' + U.owner(), owner: U.owner(), made: U.owner(), min: d.min, max: d.max, doors: d.doors })
    return `Zapamiętane: ${b.name}, ${d.max[0] - d.min[0] + 1}x${d.max[2] - d.min[2] + 1}, drzwi: ${d.doors.length}. Nie ruszam go.`
  })
  on(/^(jakie|ile) (s[ąa] )?(pokoje|pokoj[óo]w)|^(sprawd[źz]|wykryj) pokoje/iu, () => {
    const b = world.buildingAt(ownerSpot(), 2) || world.buildingAt(ctx.bot.entity.position, 2)
    if (!b) return 'Nie stoisz w żadnej znanej budowli (powiedz „to mój dom”).'
    const r = world.rooms(b); if (!r.ok) return r.why
    if (!r.rooms.length) return 'Nie znalazłem zamkniętych pokoi.'
    return `${b.name}: ` + r.rooms.map(x => `${x.name} (${x.area} pól${Object.keys(x.items).length ? ', ' + Object.entries(x.items).map(([k, v]) => v + ' ' + k).join(', ') : ''})`).join('; ') + (r.stale ? ' (część z pamięci)' : '')
  })
  on(/^co si[ęe] zmieni[łl]o|^kto (to )?(zrobi[łl]|rozwali[łl]|postawi[łl])/iu, () => {
    const l = world.changes({ near: U.arr(ownerSpot()), r: 24, n: 8, since: Date.now() - 6 * 3600e3 })
    if (!l.length) return 'W okolicy nic się nie zmieniło (ostatnie 6 h).'
    return l.map(e => `${U.hhmm(e.t)} ${e.who}: ${e.from}→${e.to} ${e.p.join(' ')}${e.why ? ' (' + e.why + ')' : ''}`).slice(-5).join(' | ')
  })

  // „tu jest dom kowala”, „tutaj jest kuźnia w wiosce Gugunule”, „to dom Janka” – miejsce z wioską, bez pytania „gdzie?”
  on(/^(?:tu|tutaj|to)(?: jest| to)? ((?:dom|domek|chat[aka]|ku[źz]nia|piekarnia|ko[śs]ci[óo][łl]|wie[żz]a|stajnia|farma|sklep|biblioteka|zamek|port|kopalnia|magazyn|warsztat|plac|studnia|most|ratusz)(?: [\p{L}\d-]+){0,2}?)(?: w (?:wiosce|mie[śs]cie|wsi|osadzie) (.+?))?[.!]*$/iu, (m) => {
    if (!owner()) return 'Miejsca zapisuje tylko ' + U.owner() + '.'
    const r = world.addSpot(m[1], ownerSpot(), m[2])
    return `Zapamiętałem: ${r.label}` + (r.town ? ` (${r.town})` : '') + '. Jak powiesz „idź do …” – wiem, które.'
  })

  // --- zadania ---

  on(/^(?:zr[óo]b|skraf[ćc]|wytw[óo]rz)(?: sobie)? (?:(drewnian[yaą]|kamienn[yaą]|miedzian[yaą]|[żz]elazn[yaą]|z[łl]ot[yaą]|diamentow[yaą]) )?(kilof|siekier[ęe]|[łl]opat[ęe]|miecz)[.!]*$/iu, (m) => {
    const tool = { kilof: 'pickaxe', siekier: 'axe', lopat: 'shovel', miecz: 'sword' }
    const tier = { drewnian: 'wooden', kamienn: 'stone', miedzian: 'copper', zelazn: 'iron', zlot: 'golden', diamentow: 'diamond' }
    const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l')
    const noun = normalize(m[2]).replace(/e$/, '')
    const material = m[1] ? tier[normalize(m[1]).slice(0, -1)] : 'wooden'
    const item = material + '_' + tool[noun]
    if (!ctx.bot.registry.itemsByName[item]) return 'W tej wersji gry nie ma takiego narzędzia.'
    brain.add('prim', { do: 'craft', item, count: 1 }, L())
    return 'Robię ' + [m[1], m[2]].filter(Boolean).join(' ').toLowerCase() + '.'
  })
  on(/^(zbierz|zetnij|nazbieraj|[śs]cinaj|nar[ąa]b) ?(troch[ęe] |wi[ęe]cej )?(drewn[oa]|drzew[oa]|k[łl]ody|k[łl][óo]d)(.*)$/iu, (m) => { const sp = wood(m[4] || ''); const n = num(m[4] || '', 16); const fast = /szybk|pilne|na szybko/i.test(m[0]); brain.add('collect', { count: n, species: sp, fast }, L()); return `Zbieram ${n} kłód${sp ? ' ' + (PL_WOOD[sp] || sp) : ''}${fast ? ' (szybko – biorę, co najbliżej)' : ''}.` })
  on(/^(jedz|zjedz|najedz si[ęe])(?![\p{L}\d])/iu, () => { brain.add('eat', { urgent: true }, L()); return null })
  on(/^([śs]pij|id[źz] spa[ćc]|po[łl]ó[żz] si[ęe]|k[łl]ad[źz] si[ęe])(?![\p{L}\d])/iu, () => {
    if (!ctx.isNight()) { ctx.flags.sleepTonight = true; return 'Teraz jest dzień — położę się, jak się ściemni.' }
    brain.add('sleep', {}, L()); return 'Idę spać.'
  })
  on(/^(usu[nń]|zabierz|posprz[ąa]taj)( swoje)? (bloki )?(robocze|rusztowani\w*|s[łl]upki|tymczasowe)/iu, () => { brain.add('cleanup', {}, L()); return null })
  // 3.4.0 (#25): tylko na początku wiadomości – „nie kop w dół” ani „zrób schody do domu” to nie kopanie w dół
  on(/^(kop|wykop|zr[óo]b|zejd[źz]|kopiemy)\p{L}* (schody|w d[óo][łl]|do jaskini|kopalni\p{L}*|na d[óo][łl])(?![\p{L}\d])/iu, (m) => {
    if (/(do|przy|w|na|ko[łl]o) (dom\p{L}*|baz\p{L}*|budynk\p{L}*|g[óo]r[ęeyz]\p{L}*|piętr\p{L}*|wie[żz]\p{L}*)/iu.test(m.input.slice(m[0].length))) return false
    const n = num(m.input, null)
    brain.add('stairs', { depth: n && n < 128 ? n : 12 }, L({ grants: { digDown: true } })); return 'Kopię bezpieczne schody w dół' + (n ? ` (${n})` : '') + '.'
  })
  on(/^(zniszcz|rozwal|rozbierz|zburz|wysadź)( m[óo]j| nasz| ten| tamten)? (dom|domek|budynek|budowl[ęe]|chat[ęe])/iu, (m) => {
    const b = world.buildingAt(ownerSpot(), 3) || (/(m[óo]j|nasz)/i.test(m[2] || '') ? world.buildings().find(x => x.owner === U.owner()) : null)
    if (!b) return 'Nie wiem, który budynek — stań w nim albo obok i powtórz.'
    brain.add('demolish', { id: b.id, name: b.name }, L({ grants: { breakBuildings: true, area: [b.min, b.max] } })); return null
  })
  // „spal dom Janka” / „podpal kuźnię” / „spal ten dom” – tylko właściciel, zawsze jedno „na pewno?” (za zasady serwera
  // odpowiada ten, kto wydał polecenie). Budowla: po nazwie/miejscu głosem, inaczej ta, przy której stoisz.
  on(/^(spal|podpal)( ten| tamten| m[óo]j| nasz)? (.+?)[.!]*$/iu, (m) => {
    if (!owner()) return 'Podpalam tylko na polecenie ' + U.owner() + '.'
    const q = m[3].trim(); const here = ownerSpot()
    let b = null
    if (/^(dom|domek|budynek|budowl[ęe]|chat[ęe])$/i.test(q)) b = world.buildingAt(here, 3)
    if (!b) {
      const stem = (t) => String(t).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').split(/\s+/).map(w => w.slice(0, Math.max(3, w.length - 2))).join(' ')
      const sq = stem(q)
      b = world.buildings().filter(x => !x.demolish && (stem(x.name || '').startsWith(sq) || (x.owner && sq.includes(stem(x.owner)))))
        .sort((x, y) => U.v(x.min).distanceTo(here) - U.v(y.min).distanceTo(here))[0] || null
      if (!b) { const sp = world.findSpot(q, here); if (sp && sp.ask) return sp.ask; if (sp) b = world.buildingAt(sp.pos, 3) || { id: null, name: sp.label, min: U.arr(U.v(sp.pos).offset(-4, -1, -4)), max: U.arr(U.v(sp.pos).offset(4, 6, 4)) } }
    }
    if (!b) return 'Nie wiem, który to budynek — powiedz przy nim „tu jest ' + q + '” albo stań obok i napisz „spal ten dom”.'
    brain.add('burn', { id: b.id, name: b.name, min: b.min, max: b.max }, L()); return null
  })
  on(/^(zaatakuj|atakuj|bij|walcz)( si[ęe])?( z)? ?(.*)$/iu, (m) => {
    const t = (m[4] || '').trim().toLowerCase()
    const owner = ctx.ownerName()
    if (/^(mnie|piotrk\w*)$/.test(t) || (owner && t === owner.toLowerCase())) { brain.add('prim', { do: 'attack', player: owner, hits: 3, label: 'atakuję cię (kazałeś)' }, L({ grants: { attackPlayer: owner } })); return 'Skoro każesz… 3 ciosy.' }
    const e = ctx.combat.pickTarget(ctx.ownerEntity(), 32)
    if (!e) return 'Nie widzę wroga w pobliżu.'
    brain.add('prim', { do: 'attack', entity: e.id, label: 'atakuję ' + e.name }, L()); return 'Atakuję ' + e.name + '!'
  })


  // --- budowa ---
  const lastHouse = () => world.buildings().filter(b => b.made === 'Claude' && b.origin).sort((a, b) => (b.t || 0) - (a.t || 0))[0] || null
  // dom wykopany w skale / zboczu (przed zwykłym „zbuduj dom”, bo „zbuduj dom w skale” to nie dom z desek)
  on(/^(wykop|wydr[ąa][żz]|wy[żz][łl]ob|zr[óo]b|zbuduj|postaw)( mi| nam)?( du[żz]y| wi[ęe]kszy)? (dom|domek|ziemiank[ęe]|nor[ęe]|pok[óo]j|mieszkanie|schron)( du[żz]y)? (w skale|w g[óo]rze|w zboczu|w jaskini|w ziemi|pod ziemi[ąa]|w ska[łl]ach)(.*)$/iu, (m) => {
    if (brain.has(j => j.kind === 'cave' || j.kind === 'build')) return 'Już buduję — jak chcesz nowy, najpierw „stop”.'
    const rest = m[7] || ''
    brain.add('cave', { size: /du[żz]y|wi[ęe]kszy/i.test((m[3] || '') + (m[5] || '') + rest) ? 'duzy' : 'dom', planks: /desk|drewn/i.test(rest), wood: wood(rest) || undefined, near: U.arr(ownerSpot()) }, L()); return null
  })
  on(/^(zbuduj|postaw|wybuduj) ?(nam |mi )?(nowy |drugi |kolejny )?(mały |maly |duży |duzy |większy |wiekszy |wielki )?(?:(nowoczesny|klasyczny|kamienny|drewniany) )?(domek|dom|chat[ęe]|chatk[ęe]|dworek)(?![\p{L}\d])(.*)$/iu, (m) => {
    const plan = /du[żz]y|wi[ęe]kszy/i.test(m[4] || '') ? 'duzy' : /wielki/i.test(m[4] || '') ? 'wielki' : 'dom'
    const sp = wood(m[7] || '')
    const stTxt = [m[5], m[6], m[7]].filter(Boolean).join(' ')
    const style = /chat|bal|drewnian/i.test(stTxt) ? 'chata' : /kamien|dworek/i.test(stTxt) ? 'dworek' : /nowoczesn|modern/i.test(stTxt) ? 'nowoczesny' : /klasyczn/i.test(stTxt) ? 'klasyczny' : null
    const pm = /(wiejsk|skandynawsk|dworsk|pustynn|jednolit)\S*/iu.exec(m[7] || '')
    const palette = pm ? { wiejsk: 'wiejski', skandynawsk: 'skandynawski', dworsk: 'dworski', pustynn: 'pustynny', jednolit: 'jednolity' }[pm[1].toLowerCase()] : null
    const unfinished = !m[3] && lastHouse() && lastHouse().status !== 'gotowy' ? lastHouse() : null
    if (brain.has(j => j.kind === 'build')) return 'Już buduję — jak chcesz nowy, najpierw „stop”.'
    // 3.5: dom czekający na „pasuje drewno?” – nowe polecenie (np. „zbuduj dom ze świerku”) jest odpowiedzią i go zastępuje
    brain.cancel(j => j.kind === 'build' && j.status === 'pyta', 'nowe polecenie budowy')
    if (unfinished) { brain.add('build', { plan: unfinished.plan, id: unfinished.id, fix: true }, L()); return 'Kończę niedokończony dom na ' + unfinished.origin.join(' ') + '.' }
    brain.add('build', { plan, wood: sp, style, palette, near: U.arr(ownerSpot()) }, L()); return null
  })
  on(/^(popraw|dokończ|dokoncz|napraw|uzupełnij|uzupelnij)( ten| nasz| m[óo]j)? (dom|domek|budow[ęe])|^(dodaj|zr[óo]b|po[łl]ó[żz]) dach/iu, () => {
    const h = world.buildingAt(ownerSpot(), 3) && world.buildingAt(ownerSpot(), 3).made === 'Claude' ? world.buildingAt(ownerSpot(), 3) : lastHouse()
    if (!h) return 'Nie pamiętam żadnej swojej budowy.'
    brain.add('build', { plan: h.plan, id: h.id, fix: true }, L()); return 'Poprawiam dom na ' + h.origin.join(' ') + ' (tylko braki).'
  })
  // 3.4.0 (#26): pytanie „dom gotowy?” / „czy dom jest gotowy?” to pytanie o stan, nie polecenie „zostaw dom”
  on(/^(czy )?(ten |nasz |m[óo]j )?(dom|domek|budowa)( ju[żz])?( jest)?( ju[żz])? (gotow|skończon|skonczon|zrobion)\p{L}*( ju[żz])?\s*\?+$|^czy (ten |nasz |m[óo]j )?(dom|domek|budowa)/iu, () => {
    const run = brain.jobs().find(j => j.kind === 'build' && ['czeka', 'trwa', 'wstrzymane'].includes(j.status))
    const h = lastHouse()
    if (run) return 'Jeszcze nie — ' + (run.progress || 'buduję') + '.'
    if (!h) return 'Nie pamiętam żadnej swojej budowy.'
    return h.status === 'gotowy' ? 'Tak, dom na ' + h.origin.join(' ') + ' jest gotowy.' : 'Dom na ' + h.origin.join(' ') + ': ' + (h.status || 'nie wiem') + '. Napisz „popraw dom”, żebym dokończył.'
  })
  on(/^((ten |nasz |m[óo]j )?(dom|domek|budowa)( jest)? (gotow|skończon|skonczon|zrobion)\p{L}*[.!]*$|nie (wznawiaj|naprawiaj|ruszaj) (już )?(domu|budowy)|zostaw (ten |nasz )?(dom|domek|budow[ęe])(?![\p{L}\d]))/iu, () => {
    brain.cancel(j => j.kind === 'build', 'dom gotowy')
    const h = lastHouse(); if (h) world.updateBuilding(h.id, { status: 'gotowy' })
    return 'Zapisane: dom gotowy — nie wznawiam go.'
  })
  on(/^(zr[óo]b|zbuduj|postaw)( sobie)? (łóżko|lozko)/iu, () => { brain.add('bed', {}, L()); return null })
  on(/^(co (jest )?w okolicy|mapa|co odkry[łl]e[śs]|co znasz)\??$/iu, () => {
    const s = world.summary(); const st = world.structures().slice(0, 4)
    return `Pamiętam ${s.columns} kawałków terenu. ` + (st.length ? 'Ciekawe: ' + st.map(x => `${x.name} ${x.pos.join(' ')} (${x.dist} bl.)`).join('; ') + '. ' : '') + `Budowle: ${s.buildings.map(b => b.name).join(', ') || 'brak'}.`
  })
  on(/^gdzie (jest|s[ąa]|znajd[ęe]|widzia[łl]e[śs]) (.+?)\??$/iu, (m) => {
    const q = m[2].toLowerCase().replace(/^(jaka[śs]|jaki[śs]|najbli[żz]sz\p{L}*) /u, '')
    const st = world.structures().filter(x => x.name.includes(q.slice(0, 5))); if (st.length) return st.slice(0, 3).map(x => `${x.name}: ${x.pos.join(' ')} (${x.dist} bl.)`).join(' | ')
    const p = world.place(q); if (p) return p.ask || `${p.name}: ${p.pos.join(' ')}`
    const MAP = { skrzyni: 'chest', skrzynia: 'chest', stół: 'crafting_table', stol: 'crafting_table', piec: 'furnace', łóżko: '.*_bed', lozko: '.*_bed', żelazo: '(deepslate_)?iron_ore', zelazo: '(deepslate_)?iron_ore', diament: '(deepslate_)?diamond_ore', węgiel: '(deepslate_)?coal_ore', wegiel: '(deepslate_)?coal_ore', drzwi: '.*_door' }
    const key = Object.keys(MAP).find(k => q.startsWith(k.slice(0, 4))); if (!key) return false
    const f = world.findKnown(new RegExp('^' + MAP[key] + '$'), { n: 3 })
    return f.length ? f.map(x => `${x.name} ${x.pos.join(' ')} (${x.dist} bl.${x.live ? '' : ', z pamięci'})`).join(' | ') : 'Nie widziałem ' + q + '.'
  })
  on(/^(test|autotest|sprawd[źz] si[ęe]|diagnostyka)$/iu, () => { ctx.selfTest().then(r => chat.say(r.summary)); return null })

  // --- lista rzeczy do zrobienia (TODO) ---
  const TD = () => ctx.store.get('todo', () => ({ list: [], next: 1 }))
  on(/^(dodaj|wpisz|zapisz) (do listy|na list[ęe])[:,]? (.+)$/iu, (m) => { const t = TD(); t.list.push({ id: t.next++, text: m[3].trim(), t: Date.now() }); ctx.store.mark('todo'); return `Dopisane do listy (#${t.next - 1}). Zrobię, jak będę wolny.` })
  on(/^(lista|todo|co (masz )?do zrobienia|co jest na li[śs]cie)\??$/iu, () => { const t = TD(); const z = brain.jobs().map(j => j.label + ' [' + j.status + ']'); return (t.list.length ? 'Lista: ' + t.list.map(x => `#${x.id} ${x.text}`).join('; ') : 'Lista pusta.') + (z.length ? ' | Teraz: ' + z.join(', ') : '') })
  on(/^(usu[nń] z listy|skre[śs]l|zrobione) #?(\d+)$/iu, (m) => { const t = TD(); const n = t.list.length; t.list = t.list.filter(x => x.id !== +m[2]); ctx.store.mark('todo'); return t.list.length < n ? 'Skreślone.' : 'Nie ma takiego punktu.' })
  on(/^(wyczy[śs][ćc] list[ęe])$/iu, () => { TD().list = []; ctx.store.mark('todo'); return 'Lista wyczyszczona.' })
  // --- farma, odkładanie, wstawanie, tryb „rób coś pożytecznego” ---
  on(/^(zr[óo]b|za[łl][óo][żz]|zasiej|obsiej|powi[ęe]ksz) (farm[ęe]|pole|pszenic[ęe])|^zasad[źz] (pszenic[ęe]|nasiona)/iu, () => { brain.add('farm', {}, L()); return 'Robię pole przy wodzie.' })
  on(/^(zbierz|zbi[óo]r|[żz]niwa)( pszenic[ęe]| plony| zbiory)?$/iu, () => { brain.add('farm', { harvest: true }, L()); return 'Zbieram dojrzałą pszenicę.' })
  on(/^(od[łl][óo][żz]|schowaj|w[łl][óo][żz]) (rzeczy|wszystko|to) (do skrzyni|do bazy)/iu, () => { brain.add('deposit', {}, L()); return null })
  on(/^(wsta[nń]|wyjd[źz] z [łl][óo][żz]ka|pobudka|obud[źz] si[ęe])/iu, () => { brain.cancel(j => j.kind === 'sleep', 'wstań'); if (ctx.bot.isSleeping) ctx.bot.wake().catch(() => {}); return 'Wstaję.' })
  on(/^(odpocznij|nic nie r[óo]b|nie r[óo]b nic sam)/iu, () => { ctx.flags.idleWork = false; return 'OK, sam z siebie nic nie zaczynam.' })
  on(/^(r[óo]b co[śs] po[żz]ytecznego|pracuj sam|r[óo]b co[śs] jak nie masz co)/iu, () => { ctx.flags.idleWork = true; return 'OK — jak nie będzie zadań, sam zrobię coś pożytecznego.' })

  /** Obsłuż tekst. Zwraca {handled, reply}. */
  ctx.extraCommands = ctx.extraCommands || []
  return {
    // czy tekst to wbudowane polecenie (makro nie może go zasłonić)
    isCommand: (text) => ctx.extraCommands.concat(R).some(([re]) => re.test(String(text).trim())),
    handle (text) {
      const t = String(text).trim().replace(/^@?claude[,:]?\s*/i, '')
      if (ctx.teach) { const r = ctx.teach.handle(t); if (r.handled) return r }
      for (const [re, fn] of ctx.extraCommands.concat(R)) {
        const m = re.exec(t); if (!m) continue
        let r
        try { r = fn(m, t) } catch (e) { U.log('komenda: ' + e.message); r = 'Coś mi się wysypało: ' + e.message }
        if (r === false) continue
        if (r) chat.say(r)
        return { handled: true, reply: r || null }
      }
      return { handled: false }
    }
  }
}

module.exports = { createCommands, wood }
