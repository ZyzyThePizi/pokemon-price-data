#!/usr/bin/env node
// Builds the Simplified-Chinese catalog (zhs) from CardCorpus (pokemon.cardcorpus.com, static JSON, data CC BY 4.0).
//   node scripts/build-zhs-catalog.mjs [--dir catalog/v2] [--from <folder of set files>]
// Output (catalog/v2): sets-zhs.json, cards-zhs.json (columnar like cards-zht.json) and their entries in manifest.json;
// cache: zhs-cache.json (each set file's ETag), so a day with nothing new makes 2 requests (the set list, which carries
// every set's card count, then only the sets whose count or ETag changed). Sets that answer 304 keep their rows from the
// previous cards-zhs.json.
// Politeness: a named User-Agent with our site, 1 request per 1.2 s, a failed set keeps its previous rows.
// Ids: set `zhs-<CODE>`, card `zhs-<CODE>-<number>` (like zht). Pictures: `https://img.cardcorpus.com/s1/960/<id>.avif`
// (AVIF, 300 px native for plain cards: tiles are built by build-tiles.mjs). Credit: "Card data from CardCorpus
// (cardcorpus.com)", CC BY 4.0, shown in the app. Rights in the pictures stay with The Pokémon Company.
// See CIAC docs/dev/chinese-plan.md, docs/references/chinese-simplified-*-2026-12-10.md, relay.md "Simplified Chinese".
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fillNames } from './lib/zhs-names.mjs'
import { hasProduct, pairByName, pairByNumber } from './lib/zhs-pair.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d }
const DIR = path.resolve(arg('dir', path.join(here, '../catalog/v2')))
const FROM = arg('from', '') // a folder of already downloaded set files (<slug>.json) and sets-zh-hans.json: no requests
const API = 'https://pokemon.cardcorpus.com/v1'
export const PICTURE = 'https://img.cardcorpus.com/s1/960'
const UA = 'CIAC-Catalog/1.0 (https://ciac-tcg.com)'
const GAP = 1200
const SINGLES = 'https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json'
const MK = 'https://pokemon.cardcorpus.com/v1/marketplaces/zh-hans'

const readJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')) } catch { return null } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
let last = 0
async function get(url, etag) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const wait = last + GAP - Date.now(); if (wait > 0) await sleep(wait)
    last = Date.now()
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000), headers: { 'user-agent': UA, ...(etag ? { 'if-none-match': etag } : {}) } })
      if (res.status === 304) return { same: true }
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return { json: await res.json(), etag: res.headers.get('etag') }
    } catch (err) {
      if (attempt === 3) { console.warn(`  zhs: ${url}: ${err.message}`); return undefined }
      await sleep(1500 * attempt)
    }
  }
}

/** CardCorpus's era → our serie (the Traditional catalog's names, serieOf in lib/zht-official.mjs). */
export function serieOf(set) {
  if (set.type === 'promo' || /-P$/i.test(set.code || '')) return ['PROMO', 'Promos']
  const e = set.era?.englishName || ''
  if (/Mega/i.test(e)) return ['M', 'Mega Evolution']
  if (/Scarlet/i.test(e)) return ['SV', 'Scarlet & Violet']
  if (/Sword/i.test(e)) return ['S', 'Sword & Shield']
  if (/Sun/i.test(e)) return ['SM', 'Sun & Moon']
  return ['OTHER', e || 'Other']
}

/** Raise when a set file converts differently (a new code): every set is then read again, not kept by its ETag. */
export const CONVERT = 4 // 4: glitter, cracked ice, confetti and vertical line foils got codes

const FINISH_BASE = { non_holo: 'n', holo: 'h', reverse_holo: 'r', poke_ball: 'r', master_ball: 'r', mirror_holo: 'r', water_web_holo: 'h',
  energy_symbol: 'r', stars: 'r', rotary: 'r', glitter_holo: 'h', cracked_ice_holo: 'h', confetti_reverse_holo: 'r', vertical_line_holo: 'h' }

/** A set file's finishes variantCode doesn't know ('gold (standard)' → variant count). Such a print is saved as a plain
 *  holo or an 'x' print, so the build reports them until the finish gets a code of its own. */
export function unknownFinishes(s) {
  const found = {}
  for (const c of s.cards) for (const v of c.variants ?? []) {
    if (Object.hasOwn(FINISH_BASE, v.finish)) continue
    const key = `${v.finish ?? 'no finish'} (${v.role ?? 'no role'})`
    found[key] = (found[key] ?? 0) + 1
  }
  return found
}

/** One CardCorpus variant → our print code (src/lib/variants.ts). The first listed code is the card's main print. */
export function variantCode(v) {
  const base = FINISH_BASE[v.finish] ?? 'x'
  if (v.stamp) return `${base}+${String(v.stamp).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-stamp$/, '').replace(/-[0-9]+(?=-)/, '')}`
  switch (v.finish) {
    case 'holo': return v.role === 'parallel' ? 'h:parallel' : 'h'
    case 'poke_ball': return 'r:pokeball'
    case 'master_ball': return 'r:masterball'
    // the Gem Packs' other reverse patterns: without a code of their own all four read as a plain "Holo"
    case 'energy_symbol': return 'r:energy'
    case 'stars': return 'r:stars'
    case 'rotary': return 'r:rotary'
    case 'mirror_holo': return 'r:mirror'
    case 'water_web_holo': return 'h:waterweb'
    case 'glitter_holo': return 'h:glitter'
    case 'cracked_ice_holo': return 'h:cracked-ice'
    case 'confetti_reverse_holo': return 'r:confetti'
    case 'vertical_line_holo': return 'h:vertical-line'
    default: return base === 'x' && v.role === 'standard' ? 'h' : base
  }
}

const SET_FIELDS = ['id', 'lang', 'name', 'serieId', 'serieName', 'releaseDate', 'total', 'official', 'logo', 'symbol', 'abbr', 'pokellector', 'nameEn', 'parent']
const CARD_FIELDS = ['id', 'setId', 'localId', 'name', 'rarity', 'category', 'illustrator', 'dexIds', 'types', 'hp', 'stage', 'image', 'variants', 'attacks', 'abilities', 'regulationMark', 'suffix', 'forms', 'nameEn']
const CATEGORY = { pokemon: 'Pokemon', trainer: 'Trainer', energy: 'Energy' }
const rarityOf = (r) => (r ? String(r).replace(/\s*\([^)]*\)\s*$/, '') : null) // 'Double Rare (RR)' → 'Double Rare'

/** A set file → its set row and card rows. */
/** `mk` = CardCorpus's marketplaces/zh-hans/<set>.json (Cardmarket product per card and variant), or null. A print gets its
 *  product only from its own variant entry (never guessed); a card or variant it does not list stays unlinked. */
export function convertSet(s, mk = null) {
  const code = s.code || s.id.split('/')[1]
  const [serieId, serieName] = serieOf(s)
  const setId = `zhs-${code}`
  const row = [setId, 'zhs', s.name, serieId, serieName, s.released?.date ?? null, s.cardCount ?? s.cards.length,
    s.printedTotal ?? s.actualTotal ?? s.cards.length,
    s.logo ? `https://img.cardcorpus.com/s1/480/${s.logo}.avif` : null, s.symbol ? `https://img.cardcorpus.com/s1/240/${s.symbol}.avif` : null,
    code, null, s.englishName ?? null, null]
  const taken = new Set(), cards = []
  for (const c of s.cards) {
    const local = /^\d+$/.test(c.id) ? c.id.padStart(3, '0') : c.id
    let id = `${setId}-${local}`; for (let k = 98; taken.has(id); k++) id = `${setId}-${local}${String.fromCharCode(k)}`
    taken.add(id)
    const pokemon = c.cardType === 'pokemon'
    const dex = pokemon ? (c.species ?? []).map(x => x.id).filter(Number.isInteger) : []
    const codes = []
    const prod = {} // print code → Cardmarket product
    for (const v of c.variants ?? []) {
      const code2 = variantCode(v); if (!codes.includes(code2)) codes.push(code2)
      const p = mk?.cards?.[c.id]?.variants?.[v.id]?.cardmarket?.product
      if (Number.isInteger(p) && prod[code2] == null) prod[code2] = p
    }
    const main = (c.variants ?? []).find(v => v.id === c.defaultVariant)
    if (main) { const m = variantCode(main); const i = codes.indexOf(m); if (i > 0) codes.unshift(...codes.splice(i, 1)) }
    const image = c.picture?.front?.image
    cards.push([id, setId, local, c.name, rarityOf(c.rarity), CATEGORY[c.cardType] ?? 'Trainer', c.credit ?? c.artists?.[0]?.name ?? null,
      dex.length ? dex : null, null, null, null, image ? `${PICTURE}/${image}.avif` : null, codes.map(x => [x, prod[x] ?? null]), [], [], null, null, null, c.englishName ?? null])
  }
  return { row, cards, unknown: unknownFinishes(s) }
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const cache = (await readJson(path.join(DIR, 'zhs-cache.json'))) ?? { sets: {} }
  cache.sets ??= {}
  if (cache.v !== CONVERT) { cache.sets = {}; cache.v = CONVERT }
  const prevSets = await readJson(path.join(DIR, 'sets-zhs.json'))
  const prevCards = await readJson(path.join(DIR, 'cards-zhs.json'))
  const prevRows = new Map() // setId → { row, cards }
  if (prevSets && prevCards) {
    for (const r of prevSets.rows) prevRows.set(r[0], { row: r, cards: [] })
    for (const c of prevCards.rows) prevRows.get(c[1])?.cards.push(c)
  }

  const list = FROM ? await readJson(path.join(FROM, 'sets-zh-hans.json')) : (await get(`${API}/sets/zh-hans.json`))?.json
  if (!list?.sets?.length) { console.warn('zhs: no set list (source down?): keeping the previous files'); process.exit(0) }
  const out = [], failed = []
  let fetched = 0, kept = 0
  for (const meta of list.sets) {
    const slug = meta.id.split('/')[1], setId = `zhs-${meta.code || slug}`, c = cache.sets[slug] ?? {}
    const prev = prevRows.get(setId)
    let conv = null
    // the set's Cardmarket ids; a changed file forces a full read of the set, so every print is paired again.
    // A set with no id yet asks without its ETag: a 304 there would keep it without ids for ever
    const hadIds = !!prev?.cards.some(card => card[12].some(v => v[1]))
    let mk = null, mkChanged = false, mkFailed = false, mkSame = false
    if (FROM) mk = await readJson(path.join(FROM, `mk-${slug}.json`))
    else {
      const r = await get(`${MK}/${slug}.json`, hadIds ? c.mkEtag : undefined)
      if (r?.json) { mk = r.json; mkChanged = hadIds || JSON.stringify(mk).includes('"product"'); c.mkEtag = r.etag }
      else if (r?.same) mkSame = true
      else if (r === undefined) mkFailed = true // source down: a set read now would lose its ids
    }
    // a set read again needs the whole link file: after a 304 it is asked for once more (undefined = the source failed,
    // and the set keeps its old rows). Converting without it dropped every SV-P and 30th promo link (2026-12)
    const links = async () => {
      if (!mkSame) return mk
      const r = await get(`${MK}/${slug}.json`)
      return r === undefined ? undefined : r?.json ?? null
    }
    if (mkFailed && prev) { out.push(prev); kept++; failed.push(slug); continue }
    if (FROM) {
      const j = await readJson(path.join(FROM, `${slug}.json`)); if (j) conv = convertSet(j, mk)
    } else if (prev && c.etag && c.count === meta.cardCount && !mkChanged) {
      // the list says the set has not grown: ask for the file only to see its ETag change (a 304 is cheap)
      const r = await get(`${API}/sets/zh-hans/${slug}.json`, c.etag)
      if (r?.same) { out.push(prev); kept++; continue }
      const m = r?.json ? await links() : undefined
      if (m !== undefined) { conv = convertSet(r.json, m); cache.sets[slug] = { etag: r.etag, count: meta.cardCount, mkEtag: c.mkEtag }; fetched++ }
    } else {
      const r = await get(`${API}/sets/zh-hans/${slug}.json`)
      const m = r?.json ? await links() : undefined
      if (m !== undefined) { conv = convertSet(r.json, m); cache.sets[slug] = { etag: r.etag, count: meta.cardCount, mkEtag: c.mkEtag }; fetched++ }
    }
    if (conv) { out.push(conv); (cache.sets[slug] ??= {}).unknown = conv.unknown }
    else if (prev) { out.push(prev); kept++; failed.push(slug) }
    else failed.push(slug)
  }
  // loud on every run, also for sets kept unread: the cache remembers what each set file held
  const unknown = {}
  for (const [slug, e] of Object.entries(cache.sets)) for (const [finish, count] of Object.entries(e.unknown ?? {})) {
    const u = unknown[finish] ??= { count: 0, sets: [] }; u.count += count; u.sets.push(slug)
  }
  // a finish the source leaves out (mostly promos) is its gap, not a new pattern: noted, so it can't bury a warning
  for (const [finish, u] of Object.entries(unknown)) {
    const line = `${finish}: ${u.count} variants in ${u.sets.length} sets (${u.sets.slice(0, 8).join(', ')})`
    if (finish.startsWith('no finish')) console.log(`zhs: ${line}`)
    else console.warn(`::warning title=zhs unknown finish::${line}; give it a code in variantCode`)
  }
  const sets = out.map(o => o.row), cards = out.flatMap(o => o.cards)
  // newest set first, like the other catalogs' set lists
  sets.sort((a, b) => (a[5] < b[5] ? 1 : a[5] > b[5] ? -1 : 0))
  console.log(`zhs: ${list.sets.length} sets listed, ${fetched} read, ${kept} kept, ${failed.length} failed${failed.length ? ' (' + failed.slice(0, 8).join(', ') + ')' : ''}`)
  if (sets.length < list.sets.length * 0.9) { console.warn('zhs: too few sets read: keeping the previous files'); process.exit(0) }
  // cards CardCorpus lists only in English get their Chinese name (lib/zhs-names.mjs)
  const names = fillNames(cards, prevCards?.rows)
  console.log(`zhs: ${names.filled} names filled, ${names.left.length} English names without a Chinese one${names.left.length ? ` (${names.left.slice(0, 20).join(', ')})` : ''}`)
  // the prints CardCorpus links to nothing: Cardmarket's own product list, by expansion and name (lib/zhs-pair.mjs).
  // When the list can't be read, a card keeps the products it had
  const singles = FROM ? await readJson(path.join(FROM, 'products_singles_6.json')) : (await get(SINGLES))?.json
  if (singles?.products) console.log(`zhs: ${pairByName(cards, singles.products)} cards paired by expansion and name`)
  else {
    const before = new Map((prevCards?.rows ?? []).map(r => [r[0], r]))
    for (const r of cards) { const old = before.get(r[0]); if (!hasProduct(r) && old && hasProduct(old)) r[12] = old[12] }
  }
  const slugs = await readJson(new URL('./lib/zhs-slugs.json', import.meta.url))
  if (slugs) { const c = pairByNumber(cards, slugs); console.log(`zhs: by the number in the URL: ${c.moved} moved, ${c.filled} filled, ${c.dropped} dropped`) }
  console.log(`zhs: ${cards.filter(hasProduct).length} of ${cards.length} cards have a Cardmarket product`)
  const setsJson = JSON.stringify({ fields: SET_FIELDS, rows: sets }), cardsJson = JSON.stringify({ fields: CARD_FIELDS, rows: cards })
  const sha1 = (s) => createHash('sha1').update(s).digest('hex')
  const manifest = await readJson(path.join(DIR, 'manifest.json'))
  if (manifest) {
    await writeFile(path.join(DIR, 'sets-zhs.json'), setsJson); await writeFile(path.join(DIR, 'cards-zhs.json'), cardsJson)
    const before = JSON.stringify([manifest.files['sets-zhs'], manifest.files['cards-zhs']])
    manifest.files['sets-zhs'] = { file: 'sets-zhs.json', sets: sets.length, sha1: sha1(setsJson) }
    manifest.files['cards-zhs'] = { file: 'cards-zhs.json', cards: cards.length, sha1: sha1(cardsJson) }
    if (before !== JSON.stringify([manifest.files['sets-zhs'], manifest.files['cards-zhs']])) manifest.generatedAt = new Date().toISOString()
    await writeFile(path.join(DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    await writeFile(path.join(DIR, 'zhs-cache.json'), JSON.stringify(cache))
  }
  console.log(`zhs: ${sets.length} sets, ${cards.length} cards written`)
}
