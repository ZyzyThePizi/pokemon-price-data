// node scripts/test-wrong-ids.mjs: ids TCGdex gave to the wrong card (scripts/lib/wrong-ids.mjs), kits without ids,
// and small Japanese sets that never win the expansion vote (scripts/lib/cm-match.mjs). No network.
import assert from 'node:assert/strict'
import { fixWrongIds, fillKitIds, readProduct, cardName } from './lib/wrong-ids.mjs'
import { fillCardmarketIds } from './lib/cm-match.mjs'
import { cardmarketBase } from './lib/ja-name-en.mjs'

let n = 0
const t = (name, fn) => { fn(); n++; console.log('ok', name) }
const FIELDS = ['id', 'setId', 'localId', 'name', 'rarity', 'variants', 'attacks', 'abilities']
const card = (setId, localId, name, attacks, variants, rarity = 'Rare', abilities = []) => [`${setId}-${localId}`, setId, String(localId), name, rarity, variants, attacks, abilities]
const products = (rows) => ({ fields: ['idProduct', 'name', 'idExpansion', 'idCategory'], rows: rows.map(([id, name, exp]) => [id, name, exp, 51]) })
const by = (rows) => Object.fromEntries(rows.map(r => [r[0], r[5]]))

t('names and attacks as Cardmarket writes them', () => {
  assert.deepEqual(readProduct('Absol [G] Lv.59 [Feint Attack | Doom News]'), { name: 'absolg', moves: ['feintattack', 'doomnews'], half: null })
  assert.equal(readProduct('Ho-Oh LEGEND [Top]').half, 'top')
  assert.equal(readProduct('Alakazam [4] Lv.56 [Recover]').name, cardName('Alakazam E4'))
  assert.equal(readProduct('Nidoran [F] Lv.14 [Scratch]').name, cardName('Nidoran ♀'))
  assert.equal(readProduct('Heat [R] Energy').name, cardName('Heat Fire Energy'))
})

t("a set shifted onto another expansion (EX Magma vs Aqua on Sandstorm's products)", () => {
  const rows = [
    card('ex2', 1, 'Armaldo', ['Blade Arms'], [['h', 778]]), card('ex2', 2, 'Cacturne', ['Feint Attack'], [['h', 779]]),
    card('ex4', 1, "Team Aqua's Cacturne", ['Dark Bind'], [['h', 778], ['r', 778], ['h+stamp', 5]]),
    card('ex4', 2, "Team Aqua's Crawdaunt", ['Deep Impact'], [['h', 779], ['r', 779]]),
    card('ex4', 3, 'Absol', ['Swift'], [['h', 980]]),
  ]
  const r = fixWrongIds(rows, FIELDS, products([[778, 'Armaldo [Blade Arms]', 1540], [779, 'Cacturne [Feint Attack]', 1540],
    [978, "Team Aqua's Cacturne [Dark Bind]", 1542], [979, "Team Aqua's Crawdaunt [Deep Impact]", 1542], [980, 'Absol [Swift]', 1542]]))
  assert.deepEqual(by(rows)['ex4-1'], [['h', 978], ['r', 978], ['h+stamp', 5]])
  assert.deepEqual(by(rows)['ex4-2'], [['h', 979], ['r', 979]])
  assert.deepEqual([by(rows)['ex2-1'], by(rows)['ex4-3']], [[['h', 778]], [['h', 980]]])
  assert.deepEqual(r.sets, { ex4: { fixed: 2, dropped: 0 } })
})

t("a holo and its non-holo on one product get one each; the 1st Edition moves along", () => {
  const rows = [card('neo1', 1, 'Onix', ['Rage'], [['h', 10], ['h+1st-edition', 10]]), card('neo1', 9, 'Onix', ['Rage'], [['n', 10], ['n+1st-edition', 10]])]
  fixWrongIds(rows, FIELDS, products([[10, 'Onix [Rage]', 1], [18, 'Onix [Rage]', 1]]))
  assert.deepEqual(rows.map(r => r[5]), [[['h', 10], ['h+1st-edition', 10]], [['n', 18], ['n+1st-edition', 18]]])
})

t('a later reprint beside the product: the id at the card\'s number wins', () => {
  const rows = [card('neo1', 53, 'Chikorita', ['Tackle'], [['n', 453]]), card('neo1', 54, 'Chikorita', ['Growl'], [['n', 453]])]
  fixWrongIds(rows, FIELDS, products([[453, 'Chikorita [Tackle]', 1], [454, 'Chikorita [Growl]', 1], [9000, 'Chikorita [Growl]', 1]]))
  assert.deepEqual(rows.map(r => r[5][0][1]), [453, 454])
})

t('no proof, no change: another spelling, a name we cannot place, a wrong attack text', () => {
  const rows = [card('a', 1, 'Tasty Rice Ball', [], [['n', 1]]), card('a', 2, 'Impostor Professor Oak', [], [['n', 2]]),
    card('a', 3, 'Honedge', ['Continuous Slice'], [['h', 3]]), card('b', 1, 'Honedge', ['Slash'], [['n', 4]])]
  const before = JSON.stringify(rows)
  fixWrongIds(rows, FIELDS, products([[1, 'Delicious Onigiri', 1], [2, 'Imposter Professor Oak', 1], [3, 'Honedge [Slash]', 1], [4, 'Honedge [Slash]', 2]]))
  assert.equal(JSON.stringify(rows), before)
})

t("another card's product and none of its own: the link goes", () => {
  const rows = [card('a', 1, 'Rellor', ['Collect'], [['n', 1], ['h:cosmos', 9]]), card('a', 2, 'Magcargo', ['Lava Burst'], [['n', 2]])]
  const r = fixWrongIds(rows, FIELDS, products([[1, 'Rellor [Collect]', 1], [2, 'Magcargo [Lava Burst]', 1], [9, 'Magcargo [Lava Burst]', 3]]))
  assert.deepEqual(rows[0][5], [['n', 1], ['h:cosmos', null]])
  assert.equal(r.dropped.length, 1)
})

t('known ids: a kit deck out of number order, prints the wrong way round; not onto another card', () => {
  const rows = [card('tk-hs-g', 1, 'Totodile', ['Gnaw'], [['n', 279139]]), card('tk-hs-g', 14, 'Totodile', ['Gnaw'], [['n', 279155, 'm']]),
    card('2021swsh', 21, 'Oshawott', ['Water Pulse'], [['n', 538968], ['h', 538978]]),
    card('pl3', 70, 'Milotic', ['Cleansing Ring'], [['n', 882910], ['r', 278689], ['n+pre-release', 882910]]),
    card('tk-sm-r', 19, 'Hau', [], [['n', 297254]])]
  const list = products([[279139, 'Totodile [Gnaw]', 1], [279155, 'Totodile [Gnaw]', 1], [538978, 'Oshawott [Water Pulse]', 2], [538983, 'Oshawott [Water Pulse]', 2],
    [278761, 'Milotic Lv.49 [Cleansing Ring]', 3], [882910, 'Milotic Lv.49 [Cleansing Ring]', 3], [297254, 'Hau', 4], [297282, 'Great Ball', 4]])
  const want = [[['n', 279155]], [['n', 279139]], [['n', 538978], ['h', 538983]], [['n', 278761], ['r', 278761], ['n+pre-release', 882910]], [['n', 297254]]]
  for (let i = 0; i < 2; i++) { fixWrongIds(rows, FIELDS, list); assert.deepEqual(rows.map(r => r[5]), want) }
})

t("a Cardmarket name without its attacks keeps an energy's type", () => {
  assert.deepEqual(['Wash [W] Energy', 'Hoppip [Continuous Spin]', 'Absol [G] Lv.59 [Feint Attack]', 'Pikachu (Pokémon Center)'].map(cardmarketBase),
    ['Wash [W] Energy', 'Hoppip', 'Absol', 'Pikachu'])
})

const twins = (k) => {
  const rows = [], list = [], price = new Map(), usd = new Map()
  for (let i = 1; i <= k; i++) {
    rows.push(card('ecard2', i, `Mon${i}x`, [`Hit ${i}`], [['n', i], ['r', i]]), card('ecard2', `H0${i}`, `Mon${i}x`, [`Hit ${i}`], [['h', 100 + i]], 'Holo Rare'))
    list.push([i, `Mon${i}x [Hit ${i}]`, 1], [100 + i, `Mon${i}x [Hit ${i}]`, 1])
    price.set(i, 100).set(100 + i, 4); usd.set(`ecard2-${i}`, 10).set(`ecard2-H0${i}`, 140)
  }
  return { rows, list: products(list), opts: { price: id => price.get(id), other: id => usd.get(id) } }
}
t("a whole subset with its plain twins' products is swapped, once", () => {
  const { rows, list, opts } = twins(5)
  assert.deepEqual(fixWrongIds(rows, FIELDS, list, opts).swapped, { ecard2: 5 })
  assert.deepEqual([rows[0][5], rows[1][5]], [[['n', 101], ['r', 101]], [['h', 1]]])
  const after = JSON.stringify(rows)
  assert.deepEqual(fixWrongIds(rows, FIELDS, list, opts).swapped, {})
  assert.equal(JSON.stringify(rows), after)
})
t('four pairs are too few to swap', () => {
  const { rows, list, opts } = twins(4)
  assert.deepEqual(fixWrongIds(rows, FIELDS, list, opts).swapped, {})
})

const kit = () => [
  ...['Spoink', 'Gourgeist', 'Arbok', 'Potion', 'Psychic Energy', 'Potion'].map((x, i) => card('tk-xy-n', i + 1, x, [], [['n', null]])),
  ...['Fletchling', 'Fairy Energy', 'Switch', 'Fairy Energy', 'Potion', 'Snubbull'].map((x, i) => card('tk-xy-sy', i + 1, x, [], [['n', null]])),
]
const KIT = ['Spoink [Splash | XY]', 'Fletchling [Razor Wind]', 'Gourgeist [Eerie Voice]', 'Fairy Energy', 'Arbok [Acid]', 'Switch', 'Potion', 'Fairy Energy', 'Psychic Energy', 'Potion', 'Potion', 'Snubbull [Headbutt]']
t('two decks of a kit: names in both are told apart by the order', () => {
  const rows = kit()
  assert.deepEqual(fillKitIds(rows, FIELDS, products([...KIT.map((x, i) => [100 + i, x, 7]), [999, 'Online Code Card (Theme Deck)', 7]])), { 'tk-xy-n': 6, 'tk-xy-sy': 6 })
  const got = by(rows)
  assert.deepEqual([4, 6].map(i => got[`tk-xy-n-${i}`][0][1]), [106, 111 - 1])
  assert.equal(got['tk-xy-sy-5'][0][1], 109)
})
t('a kit whose products are not in number order, or one card off, stays without ids', () => {
  const shuffled = [...KIT].reverse()
  assert.deepEqual(fillKitIds(kit(), FIELDS, products(shuffled.map((x, i) => [100 + i, x, 7]))), {})
  assert.deepEqual(fillKitIds(kit(), FIELDS, products([...KIT.slice(1), 'Pikachu'].map((x, i) => [100 + i, x, 7]))), {})
})

t('a small Japanese set takes the one expansion that is it, and the card left over', () => {
  const names = ['Chikorita', 'Shroomish', 'Sylveon EX', 'Sylveon EX', 'Diancie', 'Swablu', 'Altaria', 'Fletchling', 'Wally', 'Pikachu', 'Raichu', 'Crown of Flowers']
  const rows = names.map((x, i) => card('CP3', i + 1, x, [], [['n', null]]))
  const noise = Array.from({ length: 40 }, (_, e) => names.slice(0, 11).map((x, i) => [10000 + e * 100 + i, x, 5000 + e])).flat() // common names, everywhere
  const list = products([...noise, ...names.map((x, i) => [200 + i, x === 'Crown of Flowers' ? 'Floral Crown' : `${x} [Hit]`, 4094])])
  assert.equal(fillCardmarketIds(rows, FIELDS, list, { lang: 'ja', enName: r => r[3] }), 12)
  assert.deepEqual(rows.map(r => r[5][0][1]), names.map((_, i) => 200 + i))
})

console.log(`${n} passed`)
