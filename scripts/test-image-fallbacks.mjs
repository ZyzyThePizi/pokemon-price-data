// Two ways a card showed no picture or another card's (the RGB Mew, 2026-12-24), no network:
// `node scripts/test-image-fallbacks.mjs`
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fillImages } from './lib/image-fallbacks.mjs'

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
    return reply(u.includes('/30th/R/') ? 404 : 200)
  }
  if (u.startsWith('https://api.pokemontcg.io/')) return down ? reply(500) : reply(200, { data: [{ number: 'R', images: { small: 'https://images.scrydex.com/pokemon/me55-R/small' } }] })
  if (u.endsWith('/groups')) return reply(200, { results: [{ groupId: 1, abbreviation: 'M6a', name: 'M6a' }] })
  if (u.endsWith('/1/products')) return reply(200, { results: [{ productId: 717600, name: 'Mew - R/RGB', imageCount: 1, extendedData: [{ name: 'Number', value: 'R/RGB' }] }] })
  if (u.startsWith('https://tcgplayer-cdn.')) return new Response(null, { status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': '80000' } })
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
  console.log('image fallbacks: ok')
} finally { await rm(dir, { recursive: true, force: true }) }
