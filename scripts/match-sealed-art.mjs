// Finds in the boxes' own photos the promo cards still without a picture and which boosters a box with unstated sets
// shows, then writes both into sealed-info.json.
// Cache: catalog/v2/sealed-art.json (a found card is kept; a miss is asked again after 60 days). Needs Python with
// opencv-python-headless and numpy; run after build-sealed-contents.mjs.
//
// Run: node scripts/match-sealed-art.mjs [--limit 400]   (of each kind)   Env: PYTHON, ART_CACHE (folder for the downloaded pictures)
import { spawnSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { artCache, artJobs, packCache, packJobs, packRefs, refill, seenSets } from './lib/sealed-art.mjs'
import { packIndex } from './lib/pack-art.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'catalog', 'v2')
const readJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')) } catch { return null } }
const arg = (name, def) => { const i = process.argv.indexOf(name); return i < 0 ? def : Number(process.argv[i + 1]) }

async function table(file) {
  const t = await readJson(path.join(OUT, file))
  const F = Object.fromEntries((t?.fields ?? []).map((k, i) => [k, i]))
  return new Map((t?.rows ?? []).map(r => [r[F.id], { name: r[F.name], nameEn: r[F.nameEn] ?? null, image: r[F.image] }]))
}

const info = path.join(OUT, 'sealed-info.json')
const entries = await readJson(info)
if (!entries) throw new Error('sealed-info.json missing')
const products = await readJson(path.join(ROOT, 'prices', 'products.json'))
const P = Object.fromEntries(products.fields.map((k, i) => [k, i]))
const cards = { en: await table('cards-en.json'), ja: await table('cards-ja.json') }
const images = new Map(((await readJson(path.join(OUT, 'sealed-images.json')))?.rows ?? []).map(r => [r[0], r[1]]))
const sources = await readJson(path.join(OUT, 'sealed-sources.json'))
const cacheFile = path.join(OUT, 'sealed-art.json')
let cache = await readJson(cacheFile) ?? {}
const limit = arg('--limit', 400)

async function measure(input) {
  const jobsFile = path.join(tmpdir(), 'sealed-art-jobs.json'), outFile = path.join(tmpdir(), 'sealed-art-out.json')
  await writeFile(jobsFile, JSON.stringify(input))
  const run = spawnSync(process.env.PYTHON || 'python', [path.join(ROOT, 'scripts', 'sealed_art.py'), jobsFile, outFile,
    process.env.ART_CACHE || path.join(tmpdir(), 'sealed-art-pictures')], { stdio: 'inherit' })
  if (run.status !== 0) throw new Error('sealed_art.py failed')
  return await readJson(outFile) ?? {}
}

// the promo cards
const jobs = artJobs(entries, {
  names: new Map(products.rows.map(r => [r[P.idProduct], r[P.name]])), images, cards,
  cc: await readJson(path.join(OUT, 'sealed-cc.json')), cache,
}).slice(0, limit)
if (jobs.length) {
  cache = artCache(cache, jobs, await measure(jobs))
  await writeFile(cacheFile, JSON.stringify(cache))
}

// the boosters
const S = await readJson(path.join(OUT, 'sets.json'))
const SF = Object.fromEntries(S.fields.map((k, i) => [k, i]))
const enSets = S.rows.filter(r => r[SF.lang] === 'en').map(r => ({ id: r[SF.id], lang: 'en', name: r[SF.name] }))
const boxes = packJobs(entries, { images, cache }).slice(0, limit)
if (boxes.length) {
  cache = packCache(cache, boxes, await measure({ refs: packRefs(enSets, sources), jobs: boxes }))
  await writeFile(cacheFile, JSON.stringify(cache))
}

const C = await readJson(path.join(OUT, 'cards-en.json'))
const CF = Object.fromEntries(C.fields.map((k, i) => [k, i]))
const index = packIndex({
  sets: enSets, cards: { en: new Map(C.rows.map(r => [r[CF.id], { setId: r[CF.setId], variants: r[CF.variants] ?? [] }])) },
  products: products.rows.map(r => ({ idProduct: r[P.idProduct], name: r[P.name], expansion: r[P.idExpansion], category: r[P.idCategory] })),
  images, cache: sources,
})
// only the boxes read just now: the others already have theirs from the build
const read = new Set(boxes.map(j => Number(j.key.split('|')[0])))
const next = refill(entries, { index, cache, cards, read, sources, images })
await writeFile(info, JSON.stringify(next))
console.log(`sealed art: ${jobs.length} promo rows and ${boxes.length} boxes measured, `
  + `${Object.entries(cache).filter(([k, v]) => !k.endsWith('|packs') && v.cardId).length} cards, `
  + `${Object.entries(cache).filter(([k, v]) => k.endsWith('|packs') && seenSets(v).length).length} boxes with boosters known`)
