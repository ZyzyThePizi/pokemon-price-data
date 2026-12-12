// Run: node scripts/test-set-logos.mjs
// Every hand-picked MIRROR logo belongs to a real set row, has its copy in catalog/set-logos/ and shows in sets.json.
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { MIRROR } from './lib/set-logos.mjs'

let bad = 0
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) bad++ }
const sets = JSON.parse(await readFile(new URL('../catalog/v2/sets.json', import.meta.url), 'utf8'))
const rows = new Map(sets.rows.map(r => [r[0], r]))
for (const [id, url] of Object.entries(MIRROR)) {
  const r = rows.get(id)
  ok(!!r, `${id}: a set row exists`)
  if (!r) continue
  ok(/^https:\/\//.test(url), `${id}: the source is https`)
  ok(existsSync(new URL(`../catalog/set-logos/${id}.png`, import.meta.url)), `${id}: the copy is in catalog/set-logos/`)
  ok(String(r[8] || '').endsWith(`/set-logos/${id}.png`), `${id}: sets.json carries the copy's URL`)
}
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
