#!/usr/bin/env node
// One-off seed of catalog/v2/zht-cache.json from type-null/PTCG-database (MIT; its Traditional-Chinese data_tc is a crawl of the
// same official Taiwan/Hong Kong card search, up to 2026-09-29): 14,583 cards, so a first build does not read 14,000 detail pages.
//   git clone --depth 1 --filter=blob:none --sparse https://github.com/type-null/PTCG-database.git x && (cd x && git sparse-checkout set data_tc)
//   node scripts/seed-zht-from-ptcg-database.mjs x/data_tc [catalog/v2]
// Only fills what the cache lacks; build-zht-catalog.mjs then lists each set on the official site (new cards, the rarity) and reads
// the pages of every card the seed lacks (the sets after September 2026).
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ASIA } from './lib/zht-official.mjs'

const [src, dirArg] = process.argv.slice(2)
if (!src) { console.error('usage: node scripts/seed-zht-from-ptcg-database.mjs <data_tc dir> [catalog/v2]'); process.exit(2) }
const DIR = path.resolve(dirArg ?? 'catalog/v2')
let cache = { sets: {}, cards: {} }
try { cache = JSON.parse(await readFile(path.join(DIR, 'zht-cache.json'), 'utf8')) } catch { /* first seed */ }
cache.sets ??= {}; cache.cards ??= {}; cache.rar ??= {}; cache.rarProg ??= {}
const CAT = (t) => (t === 'Pokémon' ? 'Pokemon' : /能量/.test(t) ? 'Energy' : 'Trainer')
const SEEDED_AT = Date.parse('2026-09-29') // the dataset's last crawl: the sets it holds are as final as they were then
let added = 0
for (const d of await readdir(src)) {
  for (const f of await readdir(path.join(src, d))) {
    const j = JSON.parse(await readFile(path.join(src, d, f), 'utf8'))
    const id = Number(/detail\/(\d+)/.exec(j.url ?? '')?.[1]); const code = j.set_name
    if (!id || !code || !j.name) continue
    const s = (cache.sets[code] ??= { ids: [], listAt: SEEDED_AT, name: j.set_full_name })
    s.name ||= j.set_full_name
    if (!s.ids.includes(id)) s.ids.push(id)
    if (cache.cards[id]?.name) continue
    const cat = CAT(j.card_type)
    cache.cards[id] = { id, name: j.name, stage: j.stage ?? null, number: String(j.number), total: String(j.set_total ?? ''), set: code,
      hp: Number(j.hp) || null, type: cat === 'Pokemon' ? (j.types_en?.[0] ?? j.types?.[0] ?? null) : null, category: cat, trainerKind: cat === 'Pokemon' ? null : j.card_type,
      dex: Number(j.pokedex_number) || null, illustrator: j.author?.[0] ?? null, mark: j.regulation || null, attacks: [],
      image: `${ASIA}/card-img/tw${String(id).padStart(8, '0')}.png` }
    added++
  }
}
for (const s of Object.values(cache.sets)) s.ids.sort((a, b) => a - b)
await writeFile(path.join(DIR, 'zht-cache.json'), JSON.stringify(cache))
console.log(`seeded ${added} cards, ${Object.keys(cache.sets).length} sets`)
