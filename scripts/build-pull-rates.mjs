// Run: node scripts/build-pull-rates.mjs  → catalog/v2/pull-rates.json (sources: scripts/lib/pull-rates.mjs)
import { readFile, writeFile } from 'node:fs/promises'
import { JA_PAGE, JA_SETS, PULLSIM_CSV, jaRows, mergeRows, pullSimRows, validRow } from './lib/pull-rates.mjs'

const UA = 'CIAC-Catalog/2.0 (pull rates)'
const PAUSE_MS = 1200
const root = new URL('../catalog/', import.meta.url)
const OUT = new URL('v2/pull-rates.json', root)
const json = async (url, fallback) => {
  try { return JSON.parse(await readFile(url, 'utf8')) }
  catch (e) { if (fallback && e.code === 'ENOENT') return fallback; throw e }
}
const get = async url => {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

const rarities = {}
for (const lang of ['en', 'ja']) {
  const { fields, rows } = await json(new URL(`v2/cards-${lang}.json`, root))
  const s = fields.indexOf('setId'), r = fields.indexOf('rarity')
  for (const row of rows) (rarities[row[s]] ||= new Set()).add(row[r])
}

const fresh = []
try {
  const rows = pullSimRows(await get(PULLSIM_CSV), rarities)
  if (!rows.length) throw new Error('no rows read')
  fresh.push(...rows)
} catch (e) { console.warn(`WARN PullSim: ${e.message} (old rows kept)`) }

const today = new Date().toISOString().slice(0, 10)
for (const [setId, [slug]] of Object.entries(JA_SETS)) {
  await new Promise(r => setTimeout(r, PAUSE_MS))
  try {
    const rows = jaRows(setId, await get(JA_PAGE(slug)), rarities, today)
    if (!rows.length) throw new Error('no rate table read')
    fresh.push(...rows)
  } catch (e) { console.warn(`WARN ${setId}: ${e.message}`) }
}

const fixed = await json(new URL('pull-rates-fixed.json', root))
const out = mergeRows(await json(OUT, []), fresh, fixed)
const invalid = out.filter(r => !validRow(r))
if (invalid.length || !out.length) throw new Error(`refusing to write: ${out.length} rows, ${invalid.length} invalid ${JSON.stringify(invalid.slice(0, 3))}`)
await writeFile(OUT, `[\n${out.map(r => JSON.stringify(r)).join(',\n')}\n]\n`)
const sets = lang => [...new Set(out.filter(r => r.lang === lang).map(r => r.setId))]
console.log(`pull-rates.json: ${out.length} rows\nen (${sets('en').length}): ${sets('en').join(' ')}\nja (${sets('ja').length}): ${sets('ja').join(' ')}`)
