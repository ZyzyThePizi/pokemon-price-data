// Tests for the Simplified-Chinese builder's pure parts: node scripts/test-zhs.mjs
import assert from 'node:assert/strict'
import { convertSet, variantCode, serieOf, PICTURE } from './build-zhs-catalog.mjs'
import { pairByName } from './lib/zhs-pair.mjs'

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
  assert.equal(variantCode({ finish: 'holo', role: 'standard', stamp: 'gem_pack_stamp' }), 'h+gem-pack')
  assert.equal(variantCode({ role: 'standard', stamp: 'gym_stamp' }), 'x+gym')
  assert.equal(variantCode({ finish: 'holo', role: 'special', stamp: 'Staff' }), 'h+staff')
  assert.equal(variantCode({ finish: 'non_holo', stamp: 'pikachu_16_silhouette_stamp' }), 'n+pikachu-silhouette')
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

console.log(`${n} passed`)
