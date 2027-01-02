// Ways a card showed no picture or another card's (the RGB Mew, 2026-12-24; TCGdex without a large file and the
// CardCorpus list, 2026-12-30), no network:
// `node scripts/test-image-fallbacks.mjs`
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { CLEAN, fillImages, useCleanScans } from './lib/image-fallbacks.mjs'

const row = (id, setId, localId, category, image) => {
  const r = Array(19).fill(null)
  r[0] = id; r[1] = setId; r[2] = localId; r[3] = 'Mew'; r[5] = category; r[7] = [151]; r[11] = image
  return r
}
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': body === undefined ? 'image/png' : 'application/json' } })
let down = false
const asked = []
globalThis.fetch = async (u) => {
  u = String(u); asked.push(u)
  if (u.startsWith('https://assets.tcgdex.net/')) {
    if (down) throw new Error('offline')
    return reply(u.includes('/30th/R/') || u.endsWith('/sv03.5/163/high.webp') ? 404 : 200)
  }
  if (u.startsWith('https://pokemon.cardcorpus.com/')) {
    if (down) return reply(500)
    const card = (id, englishName, image) => ({ id, englishName, picture: { front: { image } } })
    return reply(200, { cards: u.includes('pokemon-vs') ? [card('metal-energy', 'Metal Energy', 'aaa'), card('rainbow-energy', 'Another Card', 'bbb')]
      : [card('no-000-ruin-wall-v1', 'Ruin Wall', 'kabuto'), card('no-000-ruin-wall-v2', 'Ruin Wall', 'aero')] })
  }
  if (u.startsWith('https://api.pokemontcg.io/')) return down ? reply(500) : reply(200, { data: [{ number: 'R', images: { small: 'https://images.scrydex.com/pokemon/me55-R/small' } }] })
  if (u.endsWith('/groups')) return reply(200, { results: [{ groupId: 1, abbreviation: 'M6a', name: 'M6a' }] })
  if (u.endsWith('/1/products')) return reply(200, { results: [{ productId: 717600, name: 'Mew - R/RGB', imageCount: 1, extendedData: [{ name: 'Number', value: 'R/RGB' }] }] })
  if (u.startsWith('https://tcgplayer-cdn.')) return new Response(null, { status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': '80000' } })
  if (/\/tpc\/(VS1|neo2)\//i.test(u)) return reply(404)
  return reply(200) // Limitless has a file for the letter: the Fire Energy
}

const dir = await mkdtemp(path.join(tmpdir(), 'ciac-img-'))
const file = path.join(dir, 'cache.json')
const scrydex = 'https://images.scrydex.com/pokemon/me55-R/small'
try {
  // English: TCGdex lists a picture it has no file for
  const en = () => [row('30th-R', '30th', 'R', 'Pokemon', 'en/me/30th/R'), row('30th-001', '30th', '001', 'Pokemon', 'en/me/30th/001')]
  let cards = en(); await fillImages('en', cards, file)
  assert.deepEqual(cards.map(r => r[11]), [scrydex, 'en/me/30th/001'])
  down = true; cards = en(); await fillImages('en', cards, file) // the rebuild with everything down keeps the find
  assert.deepEqual(cards.map(r => r[11]), [scrydex, 'en/me/30th/001']); down = false

  // Japanese: a Limitless letter guess is an Energy card, in the built row and in the cache
  const bad = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/M6a/M6a_R_R_JP_LG.png'
  const good = 'https://tcgplayer-cdn.tcgplayer.com/product/717600_400w.jpg'
  await writeFile(file, JSON.stringify({ sets: { 'ja:M6a': { source: 'limitless:M6a', num: 'int', at: Date.now() } },
    cards: { 'M6a-R': { url: bad, at: 1 } }, tcgplayer: { 'ja:M6a': { at: Date.now() } } }))
  const ja = [row('M6a-R', 'M6a', 'R', 'Pokemon', bad)]
  await fillImages('ja', ja, file)
  assert.equal(ja[0][11], good)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).cards['M6a-R'].url, good)
  const again = [row('M6a-R', 'M6a', 'R', 'Pokemon', null)]; asked.length = 0 // a full rebuild starts without it
  await fillImages('ja', again, file)
  assert.equal(again[0][11], good)
  assert.ok(!asked.includes(bad))
  // TCGdex with a small file but no large one: pokemontcg.io's; with both, TCGdex's stays
  const big = () => [row('sv03.5-163', 'sv03.5', '163', 'Trainer', 'en/sv/sv03.5/163'), row('ex14-97', 'ex14', '97', 'Pokemon', 'en/ex/ex14/97')]
  const leftovers = 'https://images.pokemontcg.io/sv3pt5/163.png'
  let rows = big(); await fillImages('en', rows, file)
  assert.deepEqual(rows.map(r => r[11]), [leftovers, 'en/ex/ex14/97'])
  down = true; rows = big(); await fillImages('en', rows, file)
  assert.deepEqual(rows.map(r => r[11]), [leftovers, 'en/ex/ex14/97']); down = false

  // CardCorpus's list: ids with or without ja-, the listed version of two, never a card whose name differs
  const listed = () => [row('VS1-143', 'VS1', '143', 'Energy', null), row('VS1-151', 'VS1', '151', 'Energy', null), row('ja-neo2-057', 'neo2', '057', 'Trainer', null)]
  const cc = (h) => `https://img.cardcorpus.com/s1/960/${h}.avif`
  rows = listed(); await fillImages('ja', rows, file)
  assert.deepEqual(rows.map(r => r[11]), [cc('aaa'), null, cc('aero')])
  down = true; rows = listed(); await fillImages('ja', rows, file) // the find is kept with the source down
  assert.deepEqual(rows.map(r => r[11]), [cc('aaa'), null, cc('aero')]); down = false
  down = true; rows = [row('neo2-057', 'neo2', '057', 'Trainer', null)]; await fillImages('ja', rows, file) // the full build's plain id
  assert.equal(rows[0][11], cc('aero')); down = false
  // the clean scans: over TCGplayer's banded picture, never over another source's, and only for the listed cards
  const banded = 'https://tcgplayer-cdn.tcgplayer.com/product/613696_400w.jpg'
  const clean = (id) => `https://zyzythepizi.github.io/pokemon-price-data/catalog/card-images/${id}.webp`
  const jumbo = [row('tcgp24142-001', 'tcgp24142', '001', 'Pokemon', banded), row('ja-tcgp24142-002', 'tcgp24142', '002', 'Pokemon', null),
    row('tcgp24142-001', 'tcgp24142', '001', 'Pokemon', 'https://example.test/scan.png'), row('tcgp1-001', 'tcgp1', '001', 'Pokemon', banded)]
  useCleanScans(jumbo)
  assert.deepEqual(jumbo.map(r => r[11]), [clean('tcgp24142-001'), clean('tcgp24142-002'), 'https://example.test/scan.png', banded])
  for (const id of CLEAN) await readFile(new URL(`../catalog/card-images/${id}.webp`, import.meta.url)) // the copies are here
  console.log('image fallbacks: ok')
} finally { await rm(dir, { recursive: true, force: true }) }
