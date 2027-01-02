// catalog/v2/tcg-sealed.json from tcgplayer-prices.mjs, on a made-up relay with a stubbed tcgcsv (no network):
//   node scripts/test-tcg-sealed.mjs
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const root = await mkdtemp(path.join(tmpdir(), 'tcg-sealed-'))
const put = (file, value) => writeFile(path.join(root, file), typeof value === 'string' ? value : JSON.stringify(value))
let failed = 0
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

try {
  for (const d of ['scripts/lib', 'prices', 'catalog/v2']) await mkdir(path.join(root, d), { recursive: true })
  for (const f of ['tcgplayer-prices.mjs', 'lib/tcgplayer-images.mjs']) await cp(path.join(HERE, f), path.join(root, 'scripts', f))
  await put('prices/tcgplayer-map.json', { at: Date.now(), cards: {} })
  const url = (id) => `https://tcgplayer-cdn.tcgplayer.com/product/${id}_400w.jpg`
  // two Cardmarket products on one TCGplayer box, one unlisted, one paired on PriceCharting only
  await put('catalog/v2/sealed-images.json', { rows: [[11, url(100), 'tcgplayer'], [12, url(100), 'tcgplayer'], [13, url(101), 'tcgplayer'], [14, 'https://x/240.jpg', 'pricecharting'], [15, url(200), 'tcgplayer']] })
  await put('catalog/v2/sealed-sources.json', { tcgplayer: { groups: { 7: { lang: 'en', items: [[100, 'Box'], [101, 'Tin']] }, 8: { lang: 'ja', items: [[200, 'Pack']] } } } })
  const answers = { '/3/7/prices': [{ productId: 100, subTypeName: 'Normal', marketPrice: 160.555, lowPrice: 150 }],
    '/85/8/prices': [{ productId: 200, subTypeName: 'Normal', marketPrice: null, lowPrice: 4.5 }] }
  const run = async (tcgcsv) => {
    await put('stub.mjs', `const a = ${JSON.stringify(tcgcsv)}
globalThis.fetch = async (u) => { const p = String(u).replace('https://tcgcsv.com/tcgplayer', ''); return new Response(JSON.stringify({ results: a[p] ?? [] }), { status: 200 }) }`)
    execFileSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'stub.mjs')).href, path.join(root, 'scripts/tcgplayer-prices.mjs')], { stdio: 'pipe' })
    return JSON.parse(await readFile(path.join(root, 'catalog/v2/tcg-sealed.json'), 'utf8'))
  }
  const first = await run(answers)
  check('rows by Cardmarket id, market and low in USD', first.rows, [[11, 160.56, 150], [12, 160.56, 150], [15, null, 4.5]])
  check('the date is a day', /^\d{4}-\d{2}-\d{2}$/.test(first.date), true)
  check('a smaller run keeps the old file', (await run({ '/85/8/prices': answers['/85/8/prices'] })).rows, first.rows)
  check('a failed run keeps the old file', (await run({})).rows, first.rows)
} finally {
  await rm(root, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
