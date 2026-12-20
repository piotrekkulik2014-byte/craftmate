// POSŁUSZEŃSTWO i ZABEZPIECZENIA — jedna bramka dla każdego kopania, stawiania i ataku.
// Domyślnie: nie niszczy budowli, nie kopie dziur ani pod siebie, nie atakuje graczy ani oswojonych zwierząt.
// Wyraźne polecenie Piotrka daje zadaniu ZGODĘ (job.grants), która zdejmuje zabezpieczenie — tylko dla tego zadania.
// Wyjątki zawsze: (a) nigdy nie atakuje Piotrka bez wyraźnego polecenia, (b) przed dużym nieodwracalnym zniszczeniem
// pyta raz krótko „na pewno?”.
'use strict'
const U = require('./util')
const KU = require('./kumple')

const UNBREAKABLE = /^(bedrock|barrier|end_portal|end_portal_frame|end_gateway|command_block|structure_block|jigsaw|light|reinforced_deepslate)$/
const PASSIVE_PROTECTED = /^(villager|wandering_trader|iron_golem|snow_golem|allay|cat|wolf|parrot|horse|donkey|mule|llama|camel|axolotl|fox|ocelot)$/
const BIG_DESTRUCTION = 20 // tyle chronionych bloków = pytaj „na pewno?”

function createPolicy (bot, world) {
  const P = {}
  const grants = (job) => (job && job.grants) || {}
  const inArea = (area, p) => area && p.x >= Math.min(area[0][0], area[1][0]) && p.x <= Math.max(area[0][0], area[1][0]) && p.y >= Math.min(area[0][1], area[1][1]) && p.y <= Math.max(area[0][1], area[1][1]) && p.z >= Math.min(area[0][2], area[1][2]) && p.z <= Math.max(area[0][2], area[1][2])

  /** Czy wolno zniszczyć blok? {ok, why} */
  P.canBreak = (pos, job, name) => {
    const p = U.v(pos).floored(); const g = grants(job)
    const bl = bot.blockAt(p)
    const nm = name || (bl && bl.name) || ''
    if (UNBREAKABLE.test(nm)) return { ok: false, why: nm + ' jest niezniszczalny' }
    if (/_bed$/.test(nm) && world.isOwnerBed(p) && !g.breakBuildings && !inArea(g.area, p)) return { ok: false, why: 'to łóżko gracza ' + U.owner() }
    const me = bot.entity.position.floored()
    if (p.x === me.x && p.z === me.z && p.y < me.y && !g.digDown) return { ok: false, why: 'nie kopię się pod siebie (bez Twojego polecenia)' }
    if (!g.breakBuildings && !inArea(g.area, p)) {
      const why = world.whyProtected(p)
      if (why) return { ok: false, why, protected: true }
    }
    return { ok: true }
  }
  /** Czy wolno postawić blok? Nie zastawiaj wejść do budowli i nie buduj w cudzym domu bez zgody. */
  P.canPlace = (pos, job) => {
    const p = U.v(pos).floored(); const g = grants(job)
    if (g.build || inArea(g.area, p)) return { ok: true }
    const b = world.buildingAt(p, 0)
    if (b && b.owner === U.owner() && !(job && job.kind === 'build')) {
      const door = (b.doors || []).some(d => Math.abs(d[0] - p.x) + Math.abs(d[2] - p.z) <= 1 && p.y - d[1] >= 0 && p.y - d[1] <= 1)
      if (door) return { ok: false, why: 'zastawiłbym wejście do ' + b.name }
    }
    return { ok: true }
  }
  /** Czy wolno zaatakować? Gracze i zwierzęta „domowe” tylko na wyraźne polecenie (z imieniem). */
  P.canAttack = (e, job) => {
    if (!e) return { ok: false, why: 'nie ma celu' }
    const g = grants(job)
    if (e.type === 'player') {
      if (KU.isLocal(e.username)) return { ok: false, why: 'nie atakuję bota z własnej drużyny' } // 3.5
      if (g.attackPlayer && String(g.attackPlayer).toLowerCase() === String(e.username).toLowerCase()) return { ok: true }
      return { ok: false, why: 'nie atakuję graczy bez wyraźnego polecenia' }
    }
    if (PASSIVE_PROTECTED.test(e.name || '') && !g.attackAny) return { ok: false, why: 'nie atakuję ' + e.name + ' bez wyraźnego polecenia' }
    return { ok: true }
  }
  /** Ile chronionych bloków zniszczyłby plan — gdy dużo, trzeba zapytać „na pewno?”. */
  P.destructionCheck = (positions, job) => {
    if (job && job.confirmed) return { ask: false }
    let n = 0; const names = new Set()
    for (const p of positions) {
      if (world.isProtected(U.v(p))) { n++; const b = world.buildingAt(U.v(p), 1); if (b) names.add(b.name) }
    }
    if (n >= BIG_DESTRUCTION) return { ask: true, n, what: [...names].join(', ') || 'budowli' }
    return { ask: false, n }
  }
  P.UNBREAKABLE = UNBREAKABLE
  return P
}

module.exports = { createPolicy }
