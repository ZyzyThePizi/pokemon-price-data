// The Traditional Chinese ball prints (lib/zht-prints.mjs), no network: `node scripts/test-zht-prints.mjs`
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { applyPrints, baseCode, printsOf, refreshPrints } from './lib/zht-prints.mjs'

const row = (id, set, num, name = 'x', rarity = 'C') => { const r = Array(19).fill(null); r[0] = id; r[1] = set; r[2] = num; r[3] = name; r[4] = rarity; r[11] = `${id}.png`; r[12] = [['n', null]]; return r }
const card = (id, ...finishes) => ({ set: 's', id, variants: [{ role: 'standard', finish: 'non_holo' }, ...finishes.map(finish => ({ role: 'parallel', finish }))] })

assert.deepEqual(['SV2a F', 'SV11BF', 'SV2a', 'SV9aF', 'MF', 'SVF', 'M2a'].map(baseCode), ['SV2a', 'SV11B', 'SV2a', 'SV9a', 'MF', 'SVF', 'M2a'])
assert.deepEqual(printsOf({ cards: [card('001', 'energy_symbol', 'dusk_ball'), card('7', 'master_ball', 'poke_ball'), card('8'), card('9', 'new_thing')] }),
  { '001': ['r:duskball', 'r:energy'], '007': ['r:pokeball'] }) // energy last, no Master Ball, an unknown pattern left out

const rows = [row('zht-M2a-001', 'zht-M2a', '001'), row('zht-M2a-001b', 'zht-M2a', '001'), row('zht-M2a-001c', 'zht-M2a', '001'),
  row('zht-SV2a F-007', 'zht-SV2a F', '007'), row('zht-SV2a F-007b', 'zht-SV2a F', '007'),
  row('zht-SV2a-008', 'zht-SV2a', '008'), row('zht-SV2a-008b', 'zht-SV2a', '008'), row('zht-SV2a-008c', 'zht-SV2a', '008'),
  row('zht-SV3 F-001', 'zht-SV3 F', '001'), row('zht-SV3 F-001b', 'zht-SV3 F', '001', 'x', 'SR')]
const before = structuredClone(rows)
const prints = { M2a: { cards: { '001': ['r:duskball', 'r:energy'] } }, SV2a: { cards: { '007': ['r:pokeball'], '008': ['r:pokeball'] } }, SV3: { cards: { '001': ['r:pokeball'] } } }
assert.deepEqual(applyPrints(rows, prints), { named: 3, left: 2 })
assert.deepEqual(rows.map(r => r[12][0][0]), ['n', 'r:duskball', 'r:energy', 'n', 'r:pokeball', 'n', 'n', 'n', 'n', 'n']) // counts differ, or another rarity: untouched
rows.forEach((r, i) => assert.deepEqual(r.toSpliced(12, 1), before[i].toSpliced(12, 1))) // nothing but the print changes

const cache = { M2a: { at: 0, cards: { '001': ['r:duskball', 'r:energy'] } } }
await refreshPrints(before, cache, async () => undefined, 1e13)
assert.deepEqual(cache.M2a, { at: 0, cards: { '001': ['r:duskball', 'r:energy'] } }) // source down: kept

// the built catalog: how many of each print every set holds
const j = JSON.parse(await readFile(new URL('../catalog/v2/cards-zht.json', import.meta.url), 'utf8'))
const n = {}
for (const r of j.rows) for (const [c] of r[12]) if (c !== 'n') n[`${r[1]} ${c}`] = (n[`${r[1]} ${c}`] ?? 0) + 1
for (const [k, v] of Object.entries({ 'zht-SV2a r:pokeball': 153, 'zht-SV8a r:pokeball': 144, 'zht-SV11B r:pokeball': 80,
  'zht-SV11W r:pokeball': 80, 'zht-M2a r:energy': 118 })) assert.equal(n[k], v, k)
console.log('zht prints: all passed', n)
