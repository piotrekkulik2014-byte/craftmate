'use strict'
// 3.5.0 (main): odpowiedzi „tak/nie” – jedno miejsce (U.yesNo) dla pytań zadań, pytań AI i zwrotu rzeczy.
// Wcześniej „ok”, „jasne”, „spoko”, „tak!!”, „tak 👍”, „nie trzeba” nie działały, bo każde miejsce miało własne wyrażenie.
const assert = require('assert')
const U = require('../lib/util')
let ok = 0
const T = (name, fn) => { try { fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + e.message) } }

T('tak – różne formy', () => {
  for (const t of ['tak', 'Tak!!', 'tak 👍', 'ok', 'okej', 'jasne', 'spoko', 'tak, dawaj', 'dobra', 'pewnie', 'no', 'nie ma sprawy', 'yes', 'zrób to'])
    assert.strictEqual(U.yesNo(t), 'yes', '„' + t + '”')
})
T('nie – różne formy', () => {
  for (const t of ['nie', 'Nie.', 'nie trzeba', 'no nie', 'jednak nie', 'anuluj', 'nie rób tego', 'nope', 'lepiej nie'])
    assert.strictEqual(U.yesNo(t), 'no', '„' + t + '”')
})
T('polecenia i rozmowa to nie odpowiedź', () => {
  for (const t of ['stop', 'zbuduj dom', 'idź do domu', 'noob', 'takie coś', 'nieźle ci idzie', 'tak zrób to i jeszcze coś więcej tutaj', 'zrób kopalnię', 'dawaj drewno', 'rób swoje', ''])
    assert.strictEqual(U.yesNo(t), null, '„' + t + '”')
})

console.log(`${ok} testów OK`)
