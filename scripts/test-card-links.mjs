#!/usr/bin/env node
// node scripts/test-card-links.mjs
import assert from 'node:assert/strict'
import { artRows, linkRows, readPainting, spellings, unionFind } from './lib/card-links.mjs'
import { addSources, pairEntries } from './lib/cc-pair.mjs'

const p = (set, id) => ({ set, id })
const links = { groups: unionFind(), english: new Map() }
readPainting({
  cards: [[p('ja', '1'), p('en', '1'), p('en', '2'), p('zht', '1')], [p('en', '9')]],
  prints: {
    ja: { 1: { links: { counterparts: { english: p('en', '2') } } } },
    zht: { 1: {} },
    zhs: { 1: { links: { counterparts: { japanese: p('ja', '1') } } } }, // redrawn: another painting's list
  },
}, links)

const card = (id, lang, key, more) => ({ id, lang, key, category: 'Pokemon', dexIds: [6], hp: 120, illustrator: null, ...more })
const ours = [
  card('en-a', 'en', 'en|1', { illustrator: 'Inose Yukie' }),
  card('en-b', 'en', 'en|2'),
  card('en-c', 'en', 'en|9', { illustrator: 'inose yukie' }),
  card('ja-a', 'ja', 'ja|1', { illustrator: 'Inose Yukie' }),
  card('zht-a', 'zht', 'zht|1', { hp: 90 }),
  card('zhs-a', 'zhs', 'zhs|1', { hp: null, dexIds: [25] }),
]
const info = new Map([
  ['en|1', { painting: 'x', released: '2000-01-01', artists: ['inose yukie'] }],
  ['en|2', { painting: 'x', released: '2016', artists: [] }],
  ['en|9', { painting: 'x', released: '2016', artists: [] }],
  ['ja|1', { painting: 'x', released: '1999-06', artists: [] }],
  ['zht|1', { painting: 'x', released: '2000-02', artists: ['inose yukie', 'Ken'] }],
  ['zhs|1', { painting: null, released: '2022', artists: ['inose yukie'] }],
])

const out = linkRows(ours, links, info)
assert.deepEqual(out.rows, [
  ['en-a', 1, 'x', null],
  ['en-b', 1, 'x', null],
  ['ja-a', 1, 'x', 'en-b'], // the published counterpart, though en-a is closer
  ['zht-a', 1, 'x', 'en-a'], // same painting, closest date
], 'en-c stays apart (its own list); zhs-a refused (Pokédex)')
assert.deepEqual(out.refused, [['zhs-a', 'en-a']])
assert.deepEqual(out.hp, [['en-a', 'zht-a', 120, 90]])
assert.equal(linkRows([ours[0], card('t', 'ja', 'ja|1', { category: 'Trainer', dexIds: [] })], links, info).rows.length, 0, 'another kind: no group')

const one = spellings(ours)
assert.equal(one('inose yukie'), 'Inose Yukie')
assert.deepEqual(artRows(ours, info, one).filter(r => r[0].startsWith('z')), [['zhs-a', null, 'Inose Yukie'], ['zht-a', 'x', 'Inose Yukie & Ken']])
assert.equal(artRows(ours, info, one).find(r => r[0] === 'en-a')[2], null, 'our own artist stays')

const wanted = new Map()
addSources(wanted, { lang: 'en', cards: [{ id: 'base1-4', setId: 'base1', localId: '4' }], sets: [{ id: 'english/base-set', code: 'base1' }], pointers: { 'base1-4': { set: 'english/base-set', id: '004' } }, products: {} })
assert.deepEqual(pairEntries(wanted.get('english/base-set'), [{ id: '004', text: {} }]).map(([c, e]) => [c.id, e.id]), [['base1-4', '004']])

console.log('test-card-links: ok')
