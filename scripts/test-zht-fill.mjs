// The two repairs of the Traditional Chinese list (lib/zht-fill.mjs), no network: `node scripts/test-zht-fill.mjs`
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fillRows, mergeRenamed, missingOf, moveOf, refreshMissing } from './lib/zht-fill.mjs'

// one set, one code
const sets = () => ({ sets: { SV3: { ids: [1, 2, 3] }, 'SV3 F': { ids: [1, 2, 3, 9] }, SVF: { ids: [20, 21] }, OLD: { ids: [30, 31] } } })
const c = sets()
assert.deepEqual(mergeRenamed(c, new Set(['SV3', 'SVF'])), { 'SV3 F': 'SV3' })
assert.deepEqual(Object.keys(c.sets), ['SV3', 'SVF', 'OLD']) // a set the site dropped without a twin stays
const d = sets(); assert.deepEqual(mergeRenamed(d, new Set()), {}); assert.equal(Object.keys(d.sets).length, 4) // search page down
const has = (id) => ['zht-SV3-125', 'zht-SV2a-001', 'zht-SV2a-001b'].includes(id)
assert.equal(moveOf('zht-SV2a F-001b', 'SV2a F', 'SV2a', has), 'zht-SV2a-001b')
assert.equal(moveOf('zht-SV3 F-125b', 'SV3 F', 'SV3', has), 'zht-SV3-125') // the page the site replaced
assert.equal(moveOf('zht-SV3 F-999', 'SV3 F', 'SV3', has), null)

// the cards the official list lacks
const cc = (id, name, extra = {}) => ({ id, name, englishName: name, cardType: 'pokemon', species: [{ id: 826 }], rarity: 'Super Rare (SR)', picture: { front: { image: `p${id}` } }, ...extra })
const file = { cards: [cc('001', 'x'), cc('101', 'Orbeetle V'), cc('102', 'Slaking V'), cc('103', 'Grass Energy', { cardType: 'energy', species: [] }), cc('104', 'Orbeetle V', { picture: null }),
  cc('105', 'Naganadel -GX'), cc('gra', 'Grass Energy')] }
const missing = missingOf(file, new Set(['001']))
assert.deepEqual(missing.map(m => m.n), ['101', '102', '103', '104', '105'])
const fields = ['id', 'setId', 'localId', 'name', 'rarity', 'category', 'illustrator', 'dexIds', 'types', 'hp', 'stage', 'image', 'variants', 'attacks', 'abilities', 'regulationMark', 'suffix', 'forms', 'nameEn']
const row = (o) => fields.map(f => o[f] ?? null)
const ours = [row({ id: 'zht-S4-007', setId: 'zht-S4', localId: '007', name: '以歐路普V', category: 'Pokemon', nameEn: 'Orbeetle V', hp: 180 }), row({ id: 'zht-X-001', setId: 'zht-X', name: '請假王', nameEn: 'Slaking' }),
  row({ id: 'zht-X-002', setId: 'zht-X', name: '四顎針龍GX', nameEn: 'Naganadel GX' })]
const ja = { fields, rows: [row({ id: 'S4-101', category: 'Pokemon', dexIds: [826], hp: 180, types: ['Grass'], stage: 'Basic', nameEn: 'Orbeetle V' }), row({ id: 'S4-102', category: 'Pokemon', dexIds: [1], hp: 999 })] }
const { rows, stat } = fillRows(ours, fields, ja, { S4: { cards: missing }, GONE: { cards: missing } })
const o = (r) => Object.fromEntries(fields.map((f, i) => [f, r[i]]))
assert.deepEqual(rows.map(r => [o(r).id, o(r).name, o(r).nameEn, o(r).hp]), [['zht-S4-101', '以歐路普V', 'Orbeetle V', 180], ['zht-S4-102', '請假王V', 'Slaking V', null], ['zht-S4-103', '基本草能量', 'Grass Energy', null], ['zht-S4-105', '四顎針龍GX', 'Naganadel GX', null]])
assert.equal(o(rows[0]).rarity, 'SR'); assert.equal(o(rows[0]).image, 'https://img.cardcorpus.com/s1/960/p101.avif'); assert.deepEqual(o(rows[0]).types, ['Grass'])
assert.deepEqual([stat.noPicture, stat.twinDiffers], [['zht-S4-104'], ['zht-S4-102']]) // no picture: left out; another Pokémon in Japan: not borrowed from
assert.equal(fillRows([...ours, ...rows], fields, ja, { S4: { cards: missing } }).rows.length, 0) // the official row wins

const cache = {}, asked = []
const api = async (u) => { asked.push(u); return u.endsWith('zh-hant.json') ? { sets: [{ id: 'zh-hant/a', code: 'S4', cardCount: 6 }, { id: 'zh-hant/p', code: 'S-P', cardCount: 99 }, { id: 'zh-hant/f', code: 'S5', cardCount: 1 }] } : file }
const have = new Map([['S4', new Set(['001'])], ['S-P', new Set()], ['S5', new Set(['001'])]])
await refreshMissing(have, cache, api, 1e13); await refreshMissing(have, cache, api, 1e13)
assert.deepEqual([Object.keys(cache), asked.length], [['S4'], 3]) // not the promos, not a full set, not twice
await refreshMissing(have, cache, async () => undefined, 2e13); assert.equal(cache.S4.cards.length, 5) // source down: kept

// the built catalog: each picture on one card, every id that went has its replacement
const read = async (f) => JSON.parse(await readFile(new URL(`../catalog/v2/${f}`, import.meta.url), 'utf8'))
const cards = (await read('cards-zht.json')).rows, zsets = (await read('sets-zht.json')).rows, moved = await read('moved-zht.json')
const ids = new Set(cards.map(r => r[0]))
assert.equal(ids.size, cards.length); assert.equal(new Set(cards.map(r => r[11])).size, cards.length, 'one picture on two cards')
for (const [from, to] of Object.entries(moved.cards)) assert.ok(!ids.has(from) && ids.has(to), from)
for (const s of zsets) assert.equal(cards.filter(r => r[1] === s[0]).length, s[6], `${s[0]} total`)
for (const [s, n] of Object.entries({ S4: 121, S8b: 285, S4a: 323, S9: 126 })) assert.ok(cards.filter(r => r[1] === `zht-${s}`).length >= n, s)
console.log('zht fill: all passed')
