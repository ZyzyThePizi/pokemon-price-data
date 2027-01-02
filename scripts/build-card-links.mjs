#!/usr/bin/env node
// Builds "the same card in other languages" and the paintings from CardCorpus's release zip (CC BY 4.0).
//   node scripts/build-card-links.mjs [--dir catalog/v2] [--zip <file> | --from <extracted folder>] [--force]
// Runs after the catalogs and build-card-text.mjs (its pairings in card-text-cache.json come first here).
// Output (catalog/v2):
//   links.json           [cardId, link, art, en]: the group, the painting, the English card to show; groups of 2+ cards
//   links-manifest.json  { version, count, release }
//   art.json             [cardId, paintingId | null, artist | null]: artist only where our catalog has none
//   art-manifest.json    { version, count, release }
// The release zip, not the live API: the links are in 20,000 painting files. Without --zip the latest release is
// downloaded; a zip is only read when SHA256SUMS (beside it) agrees. An unchanged release is skipped, and a run that
// fails or comes out smaller keeps the old files (--force overrides both).
import { readFile, writeFile, readdir, mkdir, mkdtemp, rm, rename } from 'node:fs/promises'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { agrees } from './lib/card-text.mjs'
import { CATALOG, addSources, pairEntries } from './lib/cc-pair.mjs'
import { artRows, linkRows, readPainting, spellings, unionFind } from './lib/card-links.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d }
const DIR = path.resolve(arg('dir', path.join(here, '../catalog/v2')))
const FROM = arg('from', ''), ZIP = arg('zip', '')
const FORCE = process.argv.includes('--force')
const LATEST = 'https://api.github.com/repos/cardcorpus/pokemon-card-dataset/releases/latest'
const UA = 'CIAC-Catalog/1.0 (https://ciac-tcg.com)'

const readJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')) } catch { return null } }
const must = async (f) => JSON.parse(await readFile(f, 'utf8'))
const keep = (why) => { console.warn(`::warning title=card links::${why}: keeping the previous files`); process.exit(0) }
const old = await readJson(path.join(DIR, 'links-manifest.json'))
const unchanged = (release) => !FORCE && old?.release && release.includes(old.release) && existsSync(path.join(DIR, 'links.json')) && existsSync(path.join(DIR, 'art.json')) && existsSync(path.join(DIR, 'art-manifest.json'))
const skip = () => { console.log(`links: release ${old.release} is built already`); process.exit(0) }

async function fetchOk(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(600000), headers: { 'user-agent': UA } })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res
}

async function download(tmp) {
  const latest = await (await fetchOk(LATEST)).json()
  if (unchanged(String(latest.tag_name))) skip()
  for (const name of ['SHA256SUMS', 'cardcorpus-dataset.zip']) {
    const asset = latest.assets?.find(a => a.name === name)
    if (!asset) throw new Error(`the release has no ${name}`)
    await pipeline((await fetchOk(asset.browser_download_url)).body, createWriteStream(path.join(tmp, name)))
  }
  return path.join(tmp, 'cardcorpus-dataset.zip')
}

async function extract(zip, tmp) {
  const sums = await readFile(path.join(path.dirname(zip), 'SHA256SUMS'), 'utf8')
  const hash = createHash('sha256')
  await pipeline(createReadStream(zip), hash)
  const sum = hash.digest('hex')
  if (!sums.split('\n').some(l => l.startsWith(sum))) throw new Error('the zip does not match SHA256SUMS')
  const out = path.join(tmp, 'x')
  await mkdir(out)
  // all of it: unzip's patterns lose whole folders. Linux has unzip; Windows' own tar reads zips (Git's tar does not)
  if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot, 'System32/tar.exe'), ['-xf', zip, '-C', out], { stdio: 'inherit' })
  else execFileSync('unzip', ['-q', zip, '-d', out], { stdio: 'inherit' })
  return out
}

/** `n` at a time */
async function each(list, fn, n = 32) {
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) await fn(list[i++]) }))
}

async function build(root) {
  // the zip holds one folder, named for the release
  const top = existsSync(path.join(root, 'v1')) ? root : path.join(root, (await readdir(root)).find(n => existsSync(path.join(root, n, 'v1'))) ?? '')
  const release = /cardcorpus-dataset-(.+)$/.exec(path.basename(top))?.[1]
  if (!release) throw new Error(`no release folder in ${root}`)
  if (unchanged(release)) return null
  const v1 = path.join(top, 'v1')
  const ids = (await must(path.join(v1, 'ids/tcgdex.json'))).cards, products = (await must(path.join(v1, 'ids/tcgplayer.json'))).cards
  const textCache = (await readJson(path.join(DIR, 'card-text-cache.json')))?.sets ?? {}

  const wanted = new Map(), ours = []
  for (const [lang, catalog] of Object.entries(CATALOG)) {
    const file = await must(path.join(DIR, `cards-${lang}.json`))
    const cards = file.rows.map(r => ({ lang, ...Object.fromEntries(file.fields.map((f, i) => [f, r[i]])) }))
    ours.push(...cards)
    addSources(wanted, { lang, cards, sets: (await must(path.join(v1, `sets/${catalog}.json`))).sets, pointers: ids[lang], products })
  }

  // pair: every card of the source sets our catalogs point into
  const info = new Map() // CardCorpus card → { painting, released, artists, dex }
  const paired = new Map(), cached = new Map() // our card id → CardCorpus card
  const names = new Map() // artist id → the name most of its cards print
  const printed = new Map()
  await each([...wanted], async ([id, w]) => {
    const set = await readJson(path.join(v1, `sets/${id}.json`))
    if (!set) return
    const text = new Map(((await readJson(path.join(v1, `text/${id}.json`)))?.cards ?? []).map(e => [String(e.id), e.text]))
    const entries = (set.cards ?? []).map(c => ({ id: c.id, name: c.name, text: text.get(String(c.id)) ?? { kind: c.cardType, name: c.name } }))
    for (const c of set.cards ?? []) {
      for (const a of c.artists ?? []) { const m = printed.get(a.id) ?? printed.set(a.id, new Map()).get(a.id); m.set(a.name, (m.get(a.name) ?? 0) + 1) }
      info.set(`${id}|${c.id}`, { painting: c.painting?.id ?? null, released: c.released?.date ?? null, artists: (c.artists ?? []).map(a => a.id), dex: (c.species ?? []).map(s => s.id) })
    }
    const fits = (c, e) => { const d = info.get(`${id}|${e.id}`).dex; return agrees(c, e) && !(c.dexIds?.length && d.length && !c.dexIds.some(n => d.includes(n))) }
    for (const [c, e] of pairEntries(w, entries)) if (fits(c, e)) paired.set(c.id, `${id}|${e.id}`)
    // what card-text-cache.json paired when it read this set comes first
    const before = textCache[id]?.cards ?? {}, byEntry = new Map(entries.map(e => [String(e.id), e]))
    const mine = new Map([...[...w.ours.values()].flatMap(o => o.rest), ...[...w.direct.values()].flat()].map(c => [c.id, c]))
    for (const [cardId, n] of Object.entries(before)) { const c = mine.get(cardId), e = byEntry.get(n); if (c && e && fits(c, e)) cached.set(cardId, `${id}|${e.id}`) }
  })
  for (const [id, key] of cached) paired.set(id, key)

  for (const [id, m] of printed) names.set(id, [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0])
  const one = spellings(ours)
  for (const i of info.values()) i.artists = i.artists.map(a => names.get(a))

  const links = { groups: unionFind(), english: new Map() }
  const dir = path.join(v1, 'paintings')
  await each(await readdir(dir), async (f) => readPainting(await must(path.join(dir, f)), links))

  const found = ours.flatMap(c => (paired.has(c.id) ? [{ ...c, key: paired.get(c.id) }] : []))
  for (const lang of Object.keys(CATALOG)) console.log(`links: ${lang}: ${found.filter(c => c.lang === lang).length} of ${ours.filter(c => c.lang === lang).length} cards paired`)
  const out = linkRows(found, links, info)
  console.log(`links: ${out.refused.length} cards refused from their group (other kind or Pokédex numbers), ${out.hp.length} HP differences`)
  for (const [a, b] of out.refused.slice(0, 10)) console.log(`  refused: ${a} (group of ${b})`)
  for (const [a, b, x, y] of out.hp.slice(0, 20)) console.log(`  HP: ${a} ${x}, ${b} ${y}`)
  return { release, links: out.rows, art: artRows(found, info, one) }
}

const write = async (name, data) => {
  const file = path.join(DIR, name)
  await writeFile(`${file}.tmp`, data)
  await rename(`${file}.tmp`, file)
}

const tmp = await mkdtemp(path.join(tmpdir(), 'cc-links-'))
let built
try {
  built = await build(FROM ? path.resolve(FROM) : await extract(ZIP ? path.resolve(ZIP) : await download(tmp), tmp))
} catch (err) {
  await rm(tmp, { recursive: true, force: true })
  keep(err.message)
}
await rm(tmp, { recursive: true, force: true })
if (!built) skip()
const before = { links: (await readJson(path.join(DIR, 'links.json')))?.length ?? 0, art: (await readJson(path.join(DIR, 'art.json')))?.length ?? 0 }
for (const name of ['links', 'art']) {
  if (!built[name].length || (!FORCE && built[name].length < before[name])) keep(`${name}: ${built[name].length} rows, ${before[name]} before`)
}
await write('links.json', JSON.stringify(built.links))
await write('art.json', JSON.stringify(built.art))
for (const name of ['links', 'art']) await write(`${name}-manifest.json`, JSON.stringify({ version: 1, count: built[name].length, release: built.release }, null, 2) + '\n')
console.log(`links: release ${built.release}: ${built.links.length} link rows, ${built.art.length} art rows (${built.art.filter(r => r[2]).length} with a filled artist)`)
