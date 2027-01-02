// Tests for the Simplified-Chinese builder's pure parts: node scripts/test-zhs.mjs
import assert from 'node:assert/strict'
import { convertSet, variantCode, unknownFinishes, serieOf, PICTURE } from './build-zhs-catalog.mjs'
import { fillNames } from './lib/zhs-names.mjs'
import { pairByName, pairByNumber } from './lib/zhs-pair.mjs'

let n = 0
const ok = (name, fn) => { fn(); n++; console.log('ok  ', name) }

ok('print codes from finishes', () => {
  assert.equal(variantCode({ finish: 'non_holo', role: 'standard' }), 'n')
  assert.equal(variantCode({ finish: 'holo', role: 'standard' }), 'h')
  assert.equal(variantCode({ finish: 'reverse_holo', role: 'parallel' }), 'r')
  assert.equal(variantCode({ finish: 'poke_ball', role: 'parallel' }), 'r:pokeball')
  assert.equal(variantCode({ finish: 'master_ball', role: 'parallel' }), 'r:masterball')
  assert.equal(variantCode({ finish: 'holo', role: 'parallel' }), 'h:parallel')
  assert.equal(variantCode({ finish: 'energy_symbol', role: 'standard' }), 'r:energy')
  assert.equal(variantCode({ finish: 'stars', role: 'standard' }), 'r:stars')
  assert.equal(variantCode({ finish: 'rotary', role: 'standard' }), 'r:rotary')
  assert.equal(variantCode({ finish: 'glitter_holo', role: 'standard' }), 'h:glitter')
  assert.equal(variantCode({ finish: 'cracked_ice_holo', role: 'parallel' }), 'h:cracked-ice')
  assert.equal(variantCode({ finish: 'confetti_reverse_holo', role: 'standard' }), 'r:confetti')
  assert.equal(variantCode({ finish: 'vertical_line_holo', role: 'standard' }), 'h:vertical-line')
  assert.equal(variantCode({ finish: 'holo', role: 'standard', stamp: 'gem_pack_stamp' }), 'h+gem-pack')
  assert.equal(variantCode({ role: 'standard', stamp: 'gym_stamp' }), 'x+gym')
  assert.equal(variantCode({ finish: 'holo', role: 'special', stamp: 'Staff' }), 'h+staff')
  assert.equal(variantCode({ finish: 'non_holo', stamp: 'pikachu_16_silhouette_stamp' }), 'n+pikachu-silhouette')
})

ok('unknown finishes are counted', () => {
  const vs = [{ finish: 'holo', role: 'standard' }, { finish: 'gold', role: 'standard' }, { finish: 'gold', role: 'standard' }, { stamp: 'gym_stamp' }]
  assert.deepEqual(unknownFinishes({ cards: [{ variants: vs }, {}] }), { 'gold (standard)': 2, 'no finish (no role)': 1 })
})

ok('series from the era', () => {
  assert.deepEqual(serieOf({ era: { englishName: 'Scarlet & Violet' }, code: 'CSV10C' }), ['SV', 'Scarlet & Violet'])
  assert.deepEqual(serieOf({ type: 'promo', code: 'SM-P', era: { englishName: 'Sun & Moon' } }), ['PROMO', 'Promos'])
  assert.deepEqual(serieOf({ era: { englishName: 'Sword & Shield' }, code: 'CS1' }), ['S', 'Sword & Shield'])
})

ok('a set file becomes a set row and card rows', () => {
  const { row, cards } = convertSet({
    id: 'zh-hans/chasing-glory', name: '共逐荣光', englishName: 'Chasing Glory', code: 'CSV10C', era: { englishName: 'Scarlet & Violet' },
    printedTotal: 222, cardCount: 2, released: { date: '2026-07-16' }, logo: 'aa', symbol: 'bb',
    cards: [
      { id: '001', name: '阿响的凯罗斯', englishName: "Ethan's Pinsir", rarity: 'Uncommon (U)', cardType: 'pokemon', credit: 'GIDORA', species: [{ id: 127 }],
        defaultVariant: 'non-holo', picture: { front: { image: 'p1' } },
        variants: [{ id: 'master-ball', finish: 'master_ball', role: 'parallel' }, { id: 'non-holo', finish: 'non_holo', role: 'standard' }] },
      { id: '287', name: '尖钉能量', cardType: 'energy', rarity: null, defaultVariant: 'holo', picture: { front: { image: 'p2' } }, variants: [{ id: 'holo', finish: 'holo', role: 'standard' }] },
    ],
  })
  assert.equal(row[0], 'zhs-CSV10C'); assert.equal(row[1], 'zhs'); assert.equal(row[7], 222); assert.equal(row[10], 'CSV10C')
  assert.equal(cards[0][0], 'zhs-CSV10C-001'); assert.equal(cards[0][4], 'Uncommon'); assert.deepEqual(cards[0][7], [127])
  assert.equal(cards[0][11], `${PICTURE}/p1.avif`); assert.deepEqual(cards[0][12], [['n', null], ['r:masterball', null]]) // main print first
  assert.equal(cards[1][5], 'Energy'); assert.equal(cards[1][7], null)
})

ok('Cardmarket ids come only from a print own variant entry', () => {
  const mk = { cards: { '001': { cardmarket: [11, 12], variants: { 'non-holo': { cardmarket: { product: 11 } }, 'master-ball': { cardmarket: { product: 12 } } } },
    '002': { cardmarket: [13], variants: { holo: { cardmarket: { product: 13 } } } } } }
  const card = (id, vs) => ({ id, name: 'x', cardType: 'pokemon', defaultVariant: vs[0].id, picture: { front: { image: 'p' } }, variants: vs })
  const { cards } = convertSet({ id: 'zh-hans/s', code: 'S1', era: {}, cardCount: 3, cards: [
    card('001', [{ id: 'non-holo', finish: 'non_holo', role: 'standard' }, { id: 'master-ball', finish: 'master_ball', role: 'parallel' }]),
    card('002', [{ id: 'non-holo', finish: 'non_holo', role: 'standard' }]), // the file has no product for this variant: no guess from the card
    card('003', [{ id: 'holo', finish: 'holo', role: 'standard' }]) ] }, mk)
  assert.deepEqual(cards[0][12], [['n', 11], ['r:masterball', 12]])
  assert.deepEqual(cards[1][12], [['n', null]])
  assert.deepEqual(cards[2][12], [['h', null]])
  assert.deepEqual(convertSet({ id: 'zh-hans/s', code: 'S1', era: {}, cardCount: 1, cards: [card('001', [{ id: 'holo', finish: 'holo' }])] }).cards[0][12], [['h', null]])
})

ok('cards with no product are paired by expansion and name, only when the counts agree', () => {
  const row = (set, num, name, prints) => { const r = Array(19).fill(null); r[1] = set; r[2] = num; r[12] = prints; r[18] = name; return r }
  const rows = [row('zhs-CBB7C', '0102', 'Psyduck', [['r:pokeball', null]]), row('zhs-CBB7C', '0101', 'Psyduck', [['n', null], ['r', null]]),
    row('zhs-CBB7C', '0201', 'Morpeko', [['h', null]]), row('zhs-CBB7C', '0301', 'Eevee', [['n', 5]]), row('zhs-CS4DaC', '001', 'Psyduck', [['n', null]])]
  const p = (idProduct, name, idExpansion = 6925) => ({ idProduct, name, idExpansion })
  assert.equal(pairByName(rows, [p(2, 'Psyduck [Headache]'), p(1, 'Psyduck'), p(3, 'Morpeko'), p(4, 'Morpeko'), p(5, 'Eevee'), p(6, 'Psyduck', 1)]), 2)
  assert.deepEqual(rows[1][12], [['n', 1], ['r', 1]]) // number order against product-id order, reverse shares it
  assert.deepEqual(rows[0][12], [['r:pokeball', 2]])
  assert.deepEqual(rows[2][12], [['h', null]]) // two Morpeko products, one card: no guess
  assert.deepEqual(rows[4][12], [['n', null]]) // a set without an expansion
})

ok('the card number in the product URL beats the linked product', () => {
  const row = (set, num, name, prints) => { const r = Array(19).fill(null); r[1] = set; r[2] = num; r[12] = prints; r[18] = name; return r }
  const rows = [row('zhs-CSVE1C', '001', 'Bulbasaur', [['n', 2], ['r', 2]]), row('zhs-CSVE1C', '002', 'Bulbasaur', [['n', 1]]),
    row('zhs-SV-P', '001', 'Pikachu', [['h', null]]), row('zhs-CSVE1C', '003', 'Bulbasaur', [['n', 1]]), row('zhs-CSVL1C', '001', 'Venusaur ex', [['h', 8]])]
  const slugs = { 1: 'Bulbasaur-CSVE1C001', 2: 'Bulbasaur-CSVE1C002', 3: 'Pikachu-V1-SV-PCS001', 7: 'Venusaur-ex-V1-CSVL1C001', 8: 'Venusaur-ex-V2-CSVL1C001' }
  assert.deepEqual(pairByNumber(rows, slugs), { moved: 2, filled: 1, dropped: 1 })
  assert.deepEqual(rows.map(r => r[12].map(v => v[1])), [[1, 1], [2], [3], [null], [8]])
})

ok('a Gem Pack version in the URL is the end of the card number', () => {
  const row = (num, p) => { const r = Array(19).fill(null); r[1] = 'zhs-CBB7C'; r[2] = num; r[12] = [['n', p]]; r[18] = 'Psyduck'; return r }
  const rows = [row('0101', 2), row('0102', 1)]
  assert.equal(pairByNumber(rows, { 1: 'Psyduck-V1-CBB7C01', 2: 'Psyduck-V2-CBB7C01' }).moved, 2)
  assert.deepEqual(rows.map(r => r[12][0][1]), [1, 2])
})

ok('a card listed only in English gets its Chinese name, only when there is one', () => {
  const row = (id, name, nameEn, kind = 'Pokemon') => { const r = Array(19).fill(null); r[0] = id; r[3] = name; r[5] = kind; r[18] = nameEn; return r }
  const rows = [row('a', '皮卡丘', 'Pikachu'), row('b', 'Pikachu', 'Pikachu'), row('c', '可达鸭', "Misty's Psyduck"), row('d', '小霞的可达鸭', "Misty's Psyduck"),
    row('e', "Misty's Psyduck", "Misty's Psyduck"), row('f', 'Victory Symbol', 'Victory Symbol', 'Trainer'), row('g', 'N', 'N', 'Trainer'), row('h', 'Pikachu', 'Pikachu', 'Trainer'),
    row('i', "Misty's Psyduck", "Misty's Psyduck"), row('j', null, 'Pikachu')]
  assert.deepEqual(fillNames(rows, [row('i', '小霞的可达鸭', "Misty's Psyduck"), row('h', '雷丘', 'Raichu', 'Trainer')]), { filled: 4, left: ["Misty's Psyduck", 'Pikachu'] })
  assert.deepEqual(rows.map(r => r[3]), ['皮卡丘', '皮卡丘', '可达鸭', '小霞的可达鸭', "Misty's Psyduck", '胜利之印', 'N', 'Pikachu', '小霞的可达鸭', '皮卡丘'])
})

console.log(`${n} passed`)
