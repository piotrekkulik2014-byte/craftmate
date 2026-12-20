// Wiedza o mechanice Minecraft Java (26.x) potrzebna botowi.
'use strict'

// ---- Walka (Java Edition, od 1.9) ----
// Szybkość ataku (atak/s) i obrażenia bazowe broni. Cooldown = 20 / szybkość ticków.
// Pełna siła ciosu dopiero po naładowaniu paska; krytyk = cios w trakcie spadania
// (nie na ziemi, nie w wodzie, nie na drabinie, bez sprintu) => x1.5 obrażeń.
const WEAPONS = {
  hand: { speed: 4.0, dmg: 1 },
  wooden_sword: { speed: 1.6, dmg: 4 }, golden_sword: { speed: 1.6, dmg: 4 },
  stone_sword: { speed: 1.6, dmg: 5 }, copper_sword: { speed: 1.6, dmg: 5 },
  iron_sword: { speed: 1.6, dmg: 6 }, diamond_sword: { speed: 1.6, dmg: 7 }, netherite_sword: { speed: 1.6, dmg: 8 },
  wooden_axe: { speed: 0.8, dmg: 7 }, golden_axe: { speed: 1.0, dmg: 7 }, stone_axe: { speed: 0.8, dmg: 9 },
  copper_axe: { speed: 0.8, dmg: 9 }, iron_axe: { speed: 0.9, dmg: 9 }, diamond_axe: { speed: 1.0, dmg: 9 }, netherite_axe: { speed: 1.0, dmg: 10 },
  trident: { speed: 1.1, dmg: 9 }, mace: { speed: 0.6, dmg: 6 },
  wooden_pickaxe: { speed: 1.2, dmg: 2 }, stone_pickaxe: { speed: 1.2, dmg: 3 }, iron_pickaxe: { speed: 1.2, dmg: 4 },
  diamond_pickaxe: { speed: 1.2, dmg: 5 }, netherite_pickaxe: { speed: 1.2, dmg: 6 },
  wooden_shovel: { speed: 1.0, dmg: 2.5 }, stone_shovel: { speed: 1.0, dmg: 3.5 }, iron_shovel: { speed: 1.0, dmg: 4.5 },
  diamond_shovel: { speed: 1.0, dmg: 5.5 }, netherite_shovel: { speed: 1.0, dmg: 6.5 }
}

function weaponStats (itemName) {
  if (!itemName) return WEAPONS.hand
  return WEAPONS[itemName] || { speed: 4.0, dmg: 1 } // inne przedmioty = jak ręka
}

/** Ile ticków czekać na pełny cios. */
function cooldownTicks (itemName) { return Math.ceil(20 / weaponStats(itemName).speed) }

/** DPS przy pełnych ciosach (do wyboru broni). */
function dps (itemName) { const w = weaponStats(itemName); return w.dmg * Math.min(w.speed, 4) }

// Wytrzymałość narzędzi wg materiału (Java 26.x): ile użyć, zanim się zepsuje
const DURABILITY = { wooden: 59, golden: 32, stone: 131, copper: 190, iron: 250, diamond: 1561, netherite: 2031 }
function durability (itemName) { const m = /^(wooden|golden|stone|copper|iron|diamond|netherite)_/.exec(itemName || ''); return m ? DURABILITY[m[1]] : null }

// MAPA MOBÓW: życie (pół-serduszka), obrażenia na trudnym „normal”, jak atakuje i jak z nim walczyć
const MOBS = {
  zombie: { hp: 20, dmg: 3, how: 'wręcz', tip: 'siekiera, krytyki; w grupie odwrót' },
  husk: { hp: 20, dmg: 3, how: 'wręcz, głód', tip: 'jak zombie, nie pali się w dzień' },
  drowned: { hp: 20, dmg: 3, how: 'wręcz albo trójząb z dystansu', tip: 'nie walczyć w wodzie' },
  zombie_villager: { hp: 20, dmg: 3, how: 'wręcz', tip: 'jak zombie' },
  skeleton: { hp: 20, dmg: 4, how: 'łuk z dystansu', tip: 'podbiec zygzakiem, tarcza, zasłona' },
  stray: { hp: 20, dmg: 4, how: 'łuk + spowolnienie', tip: 'jak szkielet' },
  bogged: { hp: 16, dmg: 4, how: 'łuk + trucizna', tip: 'jak szkielet' },
  creeper: { hp: 20, dmg: 22, how: 'wybuch (syk 1,5 s)', tip: 'uderz i odskocz, przy syku uciekaj na 6+ bloków' },
  spider: { hp: 16, dmg: 2, how: 'skok, wspina się', tip: 'w dzień neutralny' },
  cave_spider: { hp: 12, dmg: 2, how: 'trucizna', tip: 'szybko zabić, nie dać się otoczyć' },
  enderman: { hp: 40, dmg: 7, how: 'teleport, mocny cios', tip: 'nie patrzeć w oczy; walczyć pod dachem 2 bloki' },
  witch: { hp: 26, dmg: 6, how: 'mikstury z dystansu', tip: 'szybko dobiec' },
  slime: { hp: 16, dmg: 4, how: 'skoki, dzieli się', tip: 'małe są niegroźne' },
  phantom: { hp: 20, dmg: 2, how: 'nurkuje z góry w nocy', tip: 'spać co 3 noce' },
  pillager: { hp: 24, dmg: 4, how: 'kusza', tip: 'tarcza, podbieg' },
  vindicator: { hp: 24, dmg: 13, how: 'siekiera', tip: 'bardzo groźny – tarcza albo ucieczka' },
  ravager: { hp: 100, dmg: 12, how: 'taranowanie', tip: 'uciekać' },
  blaze: { hp: 20, dmg: 6, how: 'kule ognia', tip: 'osłona, śnieżki' },
  ghast: { hp: 10, dmg: 17, how: 'kule ognia z daleka', tip: 'odbić kulę ciosem' },
  wither_skeleton: { hp: 20, dmg: 8, how: 'miecz + wither', tip: 'walczyć z dołka 2 bloki' },
  piglin_brute: { hp: 50, dmg: 13, how: 'topór', tip: 'unikać' },
  hoglin: { hp: 40, dmg: 8, how: 'podrzuca', tip: 'unikać' },
  silverfish: { hp: 8, dmg: 1, how: 'rój', tip: 'nie kopać zainfekowanych bloków' },
  breeze: { hp: 30, dmg: 1, how: 'wiatr odrzuca', tip: 'blisko i szybko' },
  warden: { hp: 500, dmg: 30, how: 'zabija w 2 ciosy', tip: 'NIE walczyć, cicho odejść' },
  creaking: { hp: 1, dmg: 3, how: 'rusza się, gdy nie patrzysz', tip: 'zniszczyć serce w drzewie' }
}
const PL_TIER = { wooden: 'drewniany', golden: 'złoty', stone: 'kamienny', copper: 'miedziany', iron: 'żelazny', diamond: 'diamentowy', netherite: 'netherytowy' }

/** Mapa wiedzy dla modelu AI: tabela broni (obrażenia, szybkość, wytrzymałość) i mobów – krótko. */
function describe () {
  const w = Object.entries(WEAPONS).filter(([n]) => /_(sword|axe)$/.test(n) || n === 'trident' || n === 'mace')
    .map(([n, v]) => `${n} ${v.dmg}dmg ${v.speed}/s${durability(n) ? ' ' + durability(n) + 'uż' : ''}`).join('; ')
  const m = Object.entries(MOBS).map(([n, v]) => `${n} ${v.hp}hp ${v.dmg}dmg (${v.how}; ${v.tip})`).join('; ')
  return 'BRONIE (obrażenia, ataki/s, wytrzymałość): ' + w + '\nMOBY (życie, obrażenia, sposób): ' + m +
    '\nZasady: siekiera bije mocniej, miecz szybciej; kamienna siekiera bije 9 jak diamentowa, ale jest wolniejsza i psuje się szybciej (131 vs 1561 użyć). Krytyk = cios w trakcie spadania po skoku ×1,5.'
}

// Moby: kto jest wrogi, kogo nie ruszać, jak walczyć
const NEUTRAL_UNLESS_ANGRY = new Set(['enderman', 'zombified_piglin', 'piglin', 'spider', 'cave_spider', 'wolf', 'bee', 'iron_golem', 'llama', 'polar_bear', 'panda', 'dolphin', 'goat'])
const ALWAYS_HOSTILE = new Set(['zombie', 'husk', 'drowned', 'zombie_villager', 'skeleton', 'stray', 'bogged', 'wither_skeleton', 'creeper', 'witch',
  'slime', 'magma_cube', 'phantom', 'pillager', 'vindicator', 'evoker', 'ravager', 'vex', 'blaze', 'ghast', 'guardian', 'elder_guardian',
  'hoglin', 'zoglin', 'piglin_brute', 'shulker', 'silverfish', 'endermite', 'breeze', 'creaking', 'warden', 'parched', 'camel_husk'])
const RANGED = new Set(['skeleton', 'stray', 'bogged', 'pillager', 'witch', 'blaze', 'ghast', 'breeze', 'parched'])
const AVOID = new Set(['warden', 'creaking']) // nie walczyć — uciekać; creaking z serca nie ginie od ciosów (3.4.1 #50)

// Jedzenie: co jeść (kolejność preferencji) i czego nie
const BAD_FOOD = ['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'suspicious_stew', 'chorus_fruit']

// Budowanie
const LOG_SUFFIXES = ['_log', '_stem']
function isLog (n) { return n.endsWith('_log') || n.endsWith('_stem') }
function isPlanks (n) { return n.endsWith('_planks') }
function woodType (logName) { return logName.replace(/^stripped_/, '').replace(/_(log|stem|wood|hyphae)$/, '') }

module.exports = { DURABILITY, durability, MOBS, PL_TIER, describe, WEAPONS, weaponStats, cooldownTicks, dps, NEUTRAL_UNLESS_ANGRY, ALWAYS_HOSTILE, RANGED, AVOID, BAD_FOOD, LOG_SUFFIXES, isLog, isPlanks, woodType }
