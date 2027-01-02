// CIAC catalog v2: every Pokémon TCG card TCGdex knows (English + Japanese),
// with the facts the CIAC app needs and the Pokéllector catalog lacks:
// rarity, illustrator, Pokédex numbers, attacks (for Cardmarket wants
// lists), and above all the Cardmarket idProduct of EACH printing variant
// (normal / reverse / holo / 1st edition, and the special prints: Poké Ball / Master Ball
// patterns, cosmos, stamps), so a card's daily price can be
// joined from prices/latest.json without any scraping.
//
// Output (catalog/v2/):
//   manifest.json            what's here, counts, when
//   sets.json                { fields, rows }   one row per set, both languages
//   cards-en.json            { fields, rows }   one row per English card
//   cards-ja.json            { fields, rows }   one row per Japanese card
//   set-logos.json           what each logo source answered per set (scripts/lib/set-logos.mjs)
//
// Incremental: a card already in the previous output is only fetched again
// when its set is recent (prices/variants still settling) or it has no
// Cardmarket id from TCGdex yet. `--force` refetches everything.
//
// English cards TCGdex has no Cardmarket id for get one matched from
// Cardmarket's product list (scripts/lib/cm-match.mjs), marked [code, id, 'm'].
// `--match-only` redoes just that step on the current output.
//
// Reverse holos TCGdex misses (whole EX sets, Hidden Fates) come from pokemontcg.io, checked against
// Cardmarket's guide, marked [r, id, 'p'] (scripts/lib/reverse-holos.mjs). `--prints-only` redoes that step
// and the set-mark one (scripts/lib/set-marks.mjs) on the current output.
import { createHash } from 'node:crypto'
import { JA_SET_NAMES, JA_TITLE_FIXES } from './lib/ja-set-names.mjs'
import { formIndex, cardForms, guessDexIds } from './lib/card-forms.mjs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fillCardmarketIds, expansionLanguages } from './lib/cm-match.mjs'
import { fixWrongIds, fillKitIds } from './lib/wrong-ids.mjs'
import { fillImages, POKELLECTOR_JA } from './lib/image-fallbacks.mjs'
import { fillReverseHolos } from './lib/reverse-holos.mjs'
import { japaneseEnglishNames } from './lib/ja-english-names.mjs'
import { englishNames } from './lib/ja-name-en.mjs'
import { fillSetLogos } from './lib/set-logos.mjs'
import { dropSetMarks, fixEditionIds } from './lib/set-marks.mjs'
import { subsetParent } from './lib/subsets.mjs'
import { fillEmptySets, TCGPLAYER_GROUP, pokedexByJapaneseName } from './lib/ja-empty-sets.mjs'
import { newJapaneseSets } from './lib/ja-new-sets.mjs'
import { newEnglishSets, tcgdexAliases, ownCardId, matchByName } from './lib/en-new-sets.mjs'
import { pokedexByName } from './lib/tcgplayer-images.mjs'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const OUT = path.join(ROOT, 'catalog', 'v2')
const API = 'https://api.tcgdex.net/v2'
const ASSETS = 'https://assets.tcgdex.net/'
const LANGS = ['en', 'ja']
const SKIP_SERIES = new Set(['tcgp']) // Pokémon TCG Pocket: digital only
// Cards TCGdex files under a language they were never printed in (the real one is in the other language's set).
// Dropped every build; an app that already has the row keeps it (reference.ts only upserts cards).
const NOT_PRINTED = {
  en: new Set(['det1-25']), // Lt. Yoshida: Japanese Detective Pikachu only (SMP2-025, 025/024), no English print or picture
}
const CONCURRENCY = 12
const RECENT_DAYS = 120
const FORCE = process.argv.includes('--force')
const MATCH_ONLY = process.argv.includes('--match-only')
const IMAGES_ONLY = process.argv.includes('--images-only') // fill missing images in the existing files, nothing else
const LOGOS_ONLY = process.argv.includes('--logos-only') // fill missing set logos in the existing sets.json, nothing else
// redo the print fixes on the existing output: set marks and 1st-Edition-only sets (set-marks.mjs), English reverse holos
const PRINTS_ONLY = process.argv.includes('--prints-only')
// fill the Japanese sets TCGdex has no cards for (scripts/lib/ja-empty-sets.mjs) in the existing output, nothing else
const JA_SETS_ONLY = process.argv.includes('--ja-sets-only')
const LIMIT_SETS = Number(process.env.LIMIT_SETS || 0) // for test runs

const SET_FIELDS = ['id', 'lang', 'name', 'serieId', 'serieName', 'releaseDate', 'total', 'official',
  'logo', 'symbol', 'abbr', 'pokellector', 'nameEn', 'parent']
const CARD_FIELDS = ['id', 'setId', 'localId', 'name', 'rarity', 'category', 'illustrator', 'dexIds',
  'types', 'hp', 'stage', 'image', 'variants', 'attacks', 'abilities', 'regulationMark', 'suffix', 'forms', 'nameEn']
const FORMS = CARD_FIELDS.indexOf('forms')
// a Japanese card's English name (scripts/lib/ja-name-en.mjs); null for English cards
const NAME_EN = CARD_FIELDS.indexOf('nameEn')
// Variant codes: n normal, r reverse, h holo, f 1st edition, p W promo stamp, x unknown
const VARIANT_CODE = { normal: 'n', reverse: 'r', holo: 'h', firstEdition: 'f', wPromo: 'p' }

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

async function getJson(url, { allow404 = false } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
      if (res.status === 404 && allow404) return null
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (err) {
      if (attempt >= 5) throw new Error(`${url}: ${err.message}`)
      await sleep(500 * attempt * attempt)
    }
  }
}

async function pool(items, worker, n = CONCURRENCY) {
  const results = new Array(items.length)
  let next = 0, done = 0
  const total = items.length
  await Promise.all(Array.from({ length: Math.min(n, total) }, async () => {
    while (next < total) {
      const i = next++
      results[i] = await worker(items[i], i)
      done++
      if (done % 500 === 0) console.log(`  ${done}/${total}`)
    }
  }))
  return results
}

const stripAssets = (url) => (url && url.startsWith(ASSETS) ? url.slice(ASSETS.length) : url ?? null)
const norm = (s) => String(s ?? '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

async function readJson(file) {
  if (!existsSync(file)) return null
  return JSON.parse(await readFile(file, 'utf8'))
}

// Pokéllector set slug per TCGdex set, so a CIAC import of an old
// CardMarket-tracker backup (which keys cards on Pokéllector slugs) can find
// the same card. English: exact (normalised) name or the official code;
// Japanese: Pokéllector's set code is TCGdex's set id for modern sets.
async function pokellectorIndex(lang) {
  const file = path.join(ROOT, 'catalog', lang === 'en' ? 'pokellector_en.json' : 'pokellector_jp.json')
  const data = await readJson(file)
  if (!data) return { byName: new Map(), byCode: new Map(), bySlug: new Map(), bySetCode: () => null }
  const f = Object.fromEntries(data.setFields.map((n, i) => [n, i]))
  const cf = Object.fromEntries(data.cardFields.map((n, i) => [n, i]))
  const byName = new Map(), byCode = new Map(), bySlug = new Map(), codeSets = new Map()
  const abs = (base, v) => (v ? (/^https?:/.test(v) ? v : base + v) : null)
  // a set Pokéllector renamed or withdrew stays in the file: of two with one name and code only the last one seen counts
  // (its leaked "2027" McDonald's page still reads "McDonald's Collection (2026)", M26, with other cards)
  const seen = (s) => String(s[f.lastScrapedAt] ?? '')
  const last = new Map()
  for (const s of data.sets) { const k = `${s[f.setName]}|${s[f.setCode]}`; if (seen(s) > (last.get(k) ?? '')) last.set(k, seen(s)) }
  for (const s of data.sets) {
    if (s[f.setCode] && Date.parse(last.get(`${s[f.setName]}|${s[f.setCode]}`)) - Date.parse(seen(s)) > 14 * 864e5) continue
    byName.set(norm(s[f.setName]), s[f.slug])
    if (s[f.setCode]) {
      const code = String(s[f.setCode]).toLowerCase()
      byCode.set(code, s[f.slug])
      if (!codeSets.has(code)) codeSets.set(code, [])
      codeSets.get(code).push({ slug: s[f.slug], total: s[f.totalCards] })
    }
    // Pokéllector's images and set symbols, for cards/sets TCGdex has none of
    const cards = new Map()
    for (const c of data.cards[s[f.slug]] ?? []) {
      const n = parseInt(c[cf.number], 10)
      if (Number.isFinite(n) && !cards.has(n)) cards.set(n, abs(data.imageBase, c[cf.imageUrl]))
    }
    bySlug.set(s[f.slug], { name: s[f.setName], symbol: abs(data.symbolBase, s[f.symbolUrl]), cards, total: s[f.totalCards] })
  }
  // Pokéllector gives some pairs one code (S12 = Paradigm Trigger and Lost Abyss,
  // SV4K, the XY halves): a shared code only counts when the card count tells them apart
  const bySetCode = (code, official) => {
    const list = codeSets.get(String(code).toLowerCase()) ?? []
    if (list.length === 1) return list[0].slug
    const hit = list.filter(x => x.total === official)
    return hit.length === 1 ? hit[0].slug : null
  }
  return { byName, byCode, bySlug, bySetCode }
}

// TCGdex reuses a few set ids across languages (the Japanese Neo sets are neo1–neo4,
// like the English ones), and some card ids with them: one would overwrite the
// other in CIAC. The Japanese copy gets "ja-" on its set id and its card ids.
const sha1 = (text) => createHash('sha1').update(text).digest('hex')

function namespaceJa(sets, cards, taken) {
  const moved = new Set()
  for (const r of sets) if (taken.has(r[0])) { moved.add(r[0]); r[0] = 'ja-' + r[0] }
  for (const c of cards) {
    const base = String(c[1]).replace(/^ja-/, '')
    if (!moved.has(base)) continue
    c[1] = 'ja-' + base
    c[0] = 'ja-' + String(c[0]).replace(/^ja-/, '')
  }
}

function cardRow(c, setId, fallbackImage) {
  const variants = []
  // The card as most people own it: standard size, no event/promo stamp.
  // Jumbo and stamped printings are separate Cardmarket products.
  const detailed = c.variants_detailed ?? []
  const plain = detailed.filter(v => (!v.size || v.size === 'standard') && !(v.stamp?.length) && !v.foil && v.subtype !== 'shadowless')
  for (const v of plain.length ? plain : detailed) {
    const id = v.thirdParty?.cardmarket ?? v.pricing?.cardmarket?.idProduct ?? null
    const code = VARIANT_CODE[v.type] ?? 'x'
    if (!variants.some(([k]) => k === code)) variants.push([code, id])
  }
  // Then every special print as its own entry with its own Cardmarket product (priced
  // apart): pattern foils (r:pokeball, r:masterball, h:cosmos…) and stamps (h+staff,
  // n+pokemon-center…). Codes are read by the app's src/lib/variants.ts. Jumbo skipped.
  // Base Set's Shadowless print (TCGdex's subtype; its 1st Edition is shadowless too, so that one stays
  // "+1st-edition") is a printing of its own: +shadowless. Other subtypes (1999-2000 copyright) stay plain.
  for (const v of detailed) {
    if (v.size && v.size !== 'standard') continue
    const shadowless = v.subtype === 'shadowless' && !(v.stamp?.length)
    if (!v.foil && !(v.stamp?.length) && !shadowless) continue
    const stamps = shadowless ? ['shadowless'] : v.stamp ?? []
    const code = (VARIANT_CODE[v.type] ?? v.type ?? 'x') + (v.foil ? ':' + v.foil : '') + (stamps.length ? '+' + stamps.join(',') : '')
    const id = v.thirdParty?.cardmarket ?? v.pricing?.cardmarket?.idProduct ?? null
    if (!variants.some(([k]) => k === code)) variants.push([code, id])
  }
  if (!variants.length && c.pricing?.cardmarket?.idProduct) variants.push(['x', c.pricing.cardmarket.idProduct])
  if (!variants.length && c.variants) {
    for (const [k, on] of Object.entries(c.variants)) if (on && VARIANT_CODE[k]) variants.push([VARIANT_CODE[k], null])
  }
  return [
    c.id, setId, c.localId, c.name, c.rarity ?? null, c.category ?? null, c.illustrator ?? null,
    Array.isArray(c.dexId) && c.dexId.length ? c.dexId : null,
    Array.isArray(c.types) && c.types.length ? c.types : null,
    c.hp ?? null, c.stage ?? null, stripAssets(c.image) ?? fallbackImage ?? null,
    variants,
    (c.attacks ?? []).map(a => a.name).filter(Boolean),
    (c.abilities ?? []).map(a => a.name).filter(Boolean),
    c.regulationMark ?? null, c.suffix ?? null,
  ]
}

// TCGdex sometimes loses data on a refetch: on 2026-10-24 the 30th Celebration sets came back with no
// Cardmarket id, Pokédex number, regulation mark or stamped printing, and 34 cards of mee, mep and 30th
// were deleted (404), and so were the Japanese sets M6a and MF (225 cards). The weekly build wrote that out
// and every price of those sets went. So a refetched card keeps what the previous output had where TCGdex
// now has less, and a card or a set TCGdex no longer lists stays (people own them). --force rebuilds from
// TCGdex alone.
// matched ids ('m') and reverse holos from pokemontcg.io ('p', on the card's own product) are not TCGdex's
const cmIds = (variants) => variants.filter(([, id, how]) => id && how !== 'm' && how !== 'p').length
/** Pokédex numbers from the name for Pokémon cards that have none; returns how many were filled. */
function fillDexIds(cards, lang, byDex) {
  let n = 0
  if (byDex) for (const r of cards) if (!r[7]) { r[7] = guessDexIds({ name: r[3], category: r[5] }, lang, byDex); if (r[7]) n++ }
  return n
}
function keepRicher(row, prev) {
  if (!prev || FORCE) return row
  if (cmIds(prev[12]) > cmIds(row[12])) row[12] = prev[12]
  if (!row[7] && prev[7]) row[7] = prev[7] // dexIds
  if (!row[15] && prev[15]) row[15] = prev[15] // regulationMark
  return row
}

async function buildLang(lang, previousCards, previousSets) {
  console.log(`[${lang}] set list`)
  const brief = await getJson(`${API}/${lang}/sets`)
  let setIds = brief.map(s => s.id)
  if (LIMIT_SETS) setIds = setIds.slice(-LIMIT_SETS)
  const details = (await pool(setIds, (id) => getJson(`${API}/${lang}/sets/${encodeURIComponent(id)}`, { allow404: true }), 8))
    .filter(Boolean)
    .filter(d => !SKIP_SERIES.has(d.serie?.id))
  // English sets we published before TCGdex had them (scripts/lib/en-new-sets.mjs): TCGdex's copy takes over, under our ids
  if (lang === 'en') {
    const alias = tcgdexAliases(details, (await readJson(path.join(OUT, 'en-new-sets.json')))?.made)
    for (let i = details.length - 1; i >= 0; i--) {
      const d = details[i]
      if (!alias.has(d.id)) continue
      const m = alias.get(d.id)
      if (!m) { details.splice(i, 1); continue } // listed, no cards yet
      if (d.id !== m.id) console.log(`[en] TCGdex's ${d.id} is our ${m.id}: our ids stay`)
      d.cards = d.cards.map(c => ({ ...c, src: c.id, id: ownCardId(m, c.localId) }))
      d.id = m.id
    }
  }
  const pk = await pokellectorIndex(lang)

  // keyed by TCGdex's own id (a namespaced Japanese id drops its "ja-", see namespaceJa)
  const prevById = new Map((previousCards ?? []).map(r => [r[0].replace(/^ja-/, ''), r]))
  const now = Date.now()
  const sets = []
  const todo = []
  const keep = []
  const empty = new Set() // Japanese sets TCGdex lists with no cards
  // An official code shared by two TCGdex sets (a main set and its
  // sub-collection) can't pick one Pokéllector set, so it's not used.
  const abbrCount = new Map()
  for (const d of details) {
    const a = d.abbreviation?.official
    if (a) abbrCount.set(a, (abbrCount.get(a) ?? 0) + 1)
  }
  const uniqueAbbr = (d) => (abbrCount.get(d.abbreviation?.official) === 1 ? d.abbreviation.official.toLowerCase() : null)
  const slugOf = new Map(details.map(d => [d.id, pk.byName.get(norm(d.name))
    // Pokéllector names the EX-era sets "EX Team Rocket Returns" (whose code TR is Team Rocket's on Pokéllector)
    ?? (lang === 'en' ? pk.byName.get(norm('ex ' + d.name)) : null)
    ?? (uniqueAbbr(d) ? pk.byCode.get(uniqueAbbr(d)) : null)
    ?? pk.bySetCode(d.id, d.cardCount?.official)
    // a hand-named Japanese set finds its Pokéllector set by that English name
    ?? (lang === 'ja' && JA_SET_NAMES[d.id] ? pk.byName.get(norm(JA_SET_NAMES[d.id])) : null) ?? null]))
  // One Pokéllector set found for two TCGdex sets (norm() drops a Japanese name's kana, so M6a and MF both read
  // "30th celebration"): only the set(s) whose card count is Pokéllector's keep it. MF had borrowed 4 of M6a's
  // pictures by number (2026-11-09: Cresselia showed M6a's Greninja ex, Ultra Ball a Pikachu).
  const claims = new Map()
  for (const d of details) { const s = slugOf.get(d.id); if (s) claims.set(s, [...(claims.get(s) ?? []), d]) }
  for (const [s, ds] of claims) {
    const fit = ds.filter(d => d.cardCount?.official === pk.bySlug.get(s)?.total)
    if (ds.length > 1 && fit.length) for (const d of ds) if (!fit.includes(d)) slugOf.set(d.id, null)
  }
  for (const d of details) {
    // TCGdex lists the Traditional Chinese "CS" sets under Japanese as empty
    // shells (all named Triplet Beat): they are not Japanese sets.
    if (lang === 'ja' && /^CS/i.test(d.id) && !d.cards?.length) continue
    const released = d.releaseDate ? Date.parse(d.releaseDate) : NaN
    const recent = !Number.isFinite(released) || now - released < RECENT_DAYS * 864e5
    const young = !Number.isFinite(released) || now - released < 2 * 365 * 864e5
    const pkSlug = slugOf.get(d.id)
    const pkSet = pkSlug ? pk.bySlug.get(pkSlug) : null
    // Japanese sets get their official English name: Pokéllector's by set code
    // (its code is TCGdex's id), else the hand-made table.
    const pkByCode = lang === 'ja' ? pk.bySlug.get(pk.bySetCode(d.id, d.cardCount?.official)) : null
    const nameEn = lang === 'ja' ? (JA_SET_NAMES[d.id] ?? pkByCode?.name?.replace(/\s*\(Japanese\)$/i, '').replace(/\bPokemon\b/g, 'Pokémon') ?? null) : null
    sets.push([
      d.id, lang, (lang === 'ja' && JA_TITLE_FIXES[d.id]) || d.name, d.serie?.id ?? null, d.serie?.name ?? null, d.releaseDate ?? null,
      d.cardCount?.total ?? null, d.cardCount?.official ?? null,
      // TCGdex's symbol assets don't resolve (400), Pokéllector's do
      stripAssets(d.logo), pkSet?.symbol ?? null, d.abbreviation?.official ?? null, pkSlug, nameEn,
      subsetParent(d.id, lang), // a subset's parent set (scripts/lib/subsets.mjs)
    ])
    // its cards come from TCGplayer and Limitless (scripts/lib/ja-empty-sets.mjs)
    if (lang === 'ja' && !d.cards?.length) empty.add(d.id)
    for (const c of d.cards ?? []) {
      if (NOT_PRINTED[lang]?.has(c.id)) continue
      const prev = prevById.get(c.id)
      const hasCm = prev && prev[12].some(([, id, how]) => id && how !== 'm') // a matched id still asks TCGdex again
      const fallback = pkSet?.cards.get(parseInt(c.localId, 10)) ?? null
      // Base Set cards built before +shadowless existed (2026-10-24) are fetched once more
      const stale = lang === 'en' && d.id === 'base1' && !prev?.[12].some(([k]) => k.endsWith('+shadowless'))
      if (!FORCE && prev && !recent && !stale && (hasCm || !young)) keep.push(prev)
      else todo.push({ id: c.id, src: c.src ?? c.id, setId: d.id, fallback })
    }
  }
  // English sets TCGdex does not list (McDonald's 2026): from TCGplayer's groups (scripts/lib/en-new-sets.mjs)
  let added = []
  if (lang === 'en' && !LIMIT_SETS) {
    const listed = todo.map(t => prevById.get(t.id)).filter(Boolean)
    // TCGdex's names of cards this build has not fetched yet are in the set details
    const brief = details.flatMap(d => (d.cards ?? []).map(c => [c.id, d.id, c.localId, c.name]))
    const n = await newEnglishSets({ sets, cards: [...(previousCards ?? []), ...listed, ...brief], pk: await readJson(path.join(ROOT, 'catalog', 'pokellector_en.json')),
      cacheFile: path.join(OUT, 'en-new-sets.json') })
    added = n.cards.map(r => keepRicher(r, prevById.get(r[0])))
    for (const row of n.rows) {
      const at = sets.findIndex(r => r[5] && row[5] && r[5] > row[5])
      sets.splice(at < 0 ? sets.length : at, 0, row)
    }
    console.log(`[en] ${n.rows.length} sets TCGdex does not list (TCGplayer groups; ${n.asked} requests): ${n.rows.map(r => `${r[0]} ${r[6]}`).join(', ')}`)
  }
  // Japanese sets TCGdex does not list at all (M7, the decks, boxes and promos): from TCGplayer's groups (scripts/lib/ja-new-sets.mjs)
  let retired = new Set()
  if (lang === 'ja' && !LIMIT_SETS) {
    // groups an empty TCGdex set is filled from (not the ones this step seeded itself last time)
    const made = new Set(((await readJson(path.join(OUT, 'ja-new-sets.json')))?.made ?? []).map(m => m.id))
    const known = new Set(Object.values(TCGPLAYER_GROUP))
    for (const [id, e] of Object.entries((await readJson(path.join(OUT, 'ja-empty-sets.json')))?.sets ?? {})) if (e.group && !made.has(id)) known.add(e.group)
    const tdexSets = sets.filter(r => !made.has(r[0])).map(r => ({ id: r[0], date: r[5], abbr: r[10], name: r[2], nameEn: r[12], serieId: r[3], serieName: r[4] }))
    const tdexCards = new Map(details.map(d => [d.id, (d.cards ?? []).map(c => ({ localId: c.localId, name: c.name, dex: prevById.get(c.id)?.[7] ?? null }))]))
    const n = await newJapaneseSets({ tdexSets, tdexCards, knownGroups: known, dex: { dexEn: await pokedexByName(ROOT), dexJa: await pokedexByJapaneseName(ROOT) },
      cacheFile: path.join(OUT, 'ja-new-sets.json'), emptyCacheFile: path.join(OUT, 'ja-empty-sets.json') })
    retired = n.retired
    for (const row of n.rows) {
      const at = sets.findIndex(r => r[5] && row[5] && r[5] > row[5])
      sets.splice(at < 0 ? sets.length : at, 0, row)
      empty.add(row[0])
    }
    console.log(`[ja] ${n.rows.length} sets TCGdex does not list (TCGplayer groups; ${n.asked} requests)${n.retired.size ? ', retired: ' + [...n.retired].join(' ') : ''}`)
  }
  if (!FORCE && !LIMIT_SETS) {
    const listed = new Set(sets.map(r => r[0]))
    for (const p of previousSets ?? []) {
      const id = String(p[0]).replace(/^ja-/, '')
      if (p[1] !== lang || listed.has(id) || retired.has(id)) continue
      // in release order, as TCGdex lists them
      const at = sets.findIndex(r => r[5] && p[5] && r[5] > p[5])
      sets.splice(at < 0 ? sets.length : at, 0, Object.assign([...p], { 0: id }))
      console.log(`[${lang}] set ${id} kept: TCGdex no longer lists it`)
    }
  }
  console.log(`[${lang}] ${sets.length} sets, ${keep.length} cards kept, ${todo.length} to fetch`)
  const fetched = await pool(todo, async ({ id, src, setId, fallback }) => {
    const c = await getJson(`${API}/${lang}/cards/${encodeURIComponent(src)}`, { allow404: true })
    if (c) c.id = id
    return c ? keepRicher(cardRow(c, setId, fallback), prevById.get(id)) : (prevById.get(id) ?? null)
  })
  const cards = [...keep, ...fetched.filter(Boolean), ...added]
  if (!FORCE && !LIMIT_SETS) {
    const have = new Set(cards.map(r => String(r[0]).replace(/^ja-/, '')))
    const setIds = new Set(sets.map(r => r[0]))
    const gone = [...prevById].filter(([id, r]) => !have.has(id) && !NOT_PRINTED[lang]?.has(id) && setIds.has(String(r[1]).replace(/^ja-/, ''))
      && !empty.has(String(r[1]).replace(/^ja-/, ''))) // those sets are filled again below
    // its TCGdex picture went with it (a relative path that now 404s): the fallbacks look for another
    for (const [, r] of gone) { if (r[11] && !/^https?:/.test(r[11])) r[11] = null; cards.push(r) }
    if (gone.length) console.log(`[${lang}] ${gone.length} cards TCGdex no longer lists kept: ${gone.slice(0, 12).map(([id]) => id).join(' ')}${gone.length > 12 ? ' …' : ''}`)
  }
  // Stable order: by set release order, then number
  const setOrder = new Map(sets.map((s, i) => [s[0], i]))
  const order = (r) => setOrder.get(r[1]) ?? setOrder.get(String(r[1]).replace(/^ja-/, ''))
  cards.sort((a, b) => (order(a) - order(b)) ||
    (parseInt(a[2], 10) - parseInt(b[2], 10)) || String(a[2]).localeCompare(String(b[2])))
  return { sets, cards, empty }
}

/** Cardmarket ids from the product list for cards TCGdex has none for (scripts/lib/cm-match.mjs). */
async function matchCardmarket(lang, cards, setRows) {
  const products = await readJson(path.join(ROOT, 'prices', 'products.json'))
  if (!products) { console.log('  no prices/products.json: matching skipped'); return 0 }
  const release = new Map(setRows.map(r => [r[0], r[5]]))
  let price = null
  if (lang === 'en') {
    // pairs a common and its Character Rare by price (cm-match.mjs): the 30-day average, else the trend
    const guide = await readJson(path.join(ROOT, 'prices', 'latest.json'))
    if (guide) {
      const G = Object.fromEntries(guide.fields.map((k, i) => [k, i]))
      const p = new Map(guide.rows.map(g => [g[G.idProduct], g[G.avg30] ?? g[G.trend] ?? g[G.avg7] ?? g[G.low]]))
      price = id => p.get(id) ?? null
    }
    const fixed = fixEditionIds(cards, CARD_FIELDS, products)
    if (Object.keys(fixed).length) console.log(`[en] 1st Edition ids that were another card's product: ${JSON.stringify(fixed)}`)
    // ids TCGdex gave to the wrong card (wrong-ids.mjs), before anything reads a set's expansion off them
    const tcg = await readJson(path.join(ROOT, 'prices', 'tcgplayer.json'))
    const usd = new Map()
    for (const [id, sub, market] of tcg?.rows ?? []) if (market && /^[nh]$/.test(sub) && !usd.has(id)) usd.set(id, market)
    const w = fixWrongIds(cards, CARD_FIELDS, products, { price, other: tcg ? id => usd.get(id) ?? null : null })
    if (Object.keys(w.sets).length) console.log(`[en] ids of another card's product put right: ${JSON.stringify(w.sets)}`)
    if (Object.keys(w.swapped).length) console.log(`[en] subset cards that had their plain twin's product: ${JSON.stringify(w.swapped)}`)
    if (w.dropped.length) console.log(`[en] wrong ids with no product to take their place: ${w.dropped.join('; ')}`)
    if (w.unsure.length) console.log(`[en] ids that look odd, kept: ${w.unsure.join('; ')}`)
    const kits = fillKitIds(cards, CARD_FIELDS, products, id => release.get(id))
    if (Object.keys(kits).length) console.log(`[en] trainer kits paired by name and order: ${JSON.stringify(kits)}`)
  }
  // which Cardmarket expansions are English / Japanese, from TCGdex's own ids in both files
  const rowsByLang = {}
  for (const l of LANGS) rowsByLang[l] = l === lang ? cards : ((await readJson(path.join(OUT, `cards-${l}.json`)))?.rows ?? [])
  const expLang = expansionLanguages(products, rowsByLang, CARD_FIELDS, lang === 'ja' ? 'en' : null)
  const opts = { lang, price, release: id => release.get(id), otherLang: expLang[lang === 'en' ? 'ja' : 'en'] ?? new Set() }
  if (lang === 'ja') {
    const names = await japaneseEnglishNames(ROOT, setRows, cards, POKELLECTOR_JA)
    opts.enName = names.name
    console.log(`[ja] English names: Pokéllector for ${names.sets} sets, TCGplayer for ${names.fromTcgplayer} more cards`)
  }
  let n = fillCardmarketIds(cards, CARD_FIELDS, products, opts)
  if (lang === 'en') n += matchByName(cards, (await readJson(path.join(OUT, 'en-new-sets.json')))?.made ?? [], products)
  console.log(`[${lang}] ${n} Cardmarket ids matched from the product list`)
  if (lang === 'ja') {
    const pname = new Map(products.rows.map(r => [r[0], r[1]]))
    const F = Object.fromEntries(CARD_FIELDS.map((k, i) => [k, i]))
    const en = await englishNames(cards, F, { root: ROOT, productName: id => pname.get(id) ?? null, otherName: opts.enName })
    for (const r of cards) r[NAME_EN] = en.name(r)
    console.log(`[ja] English card names: ${JSON.stringify(en.counts)}`)
  } else for (const r of cards) r[NAME_EN] = null
  return n
}

/** Cards for the Japanese sets TCGdex lists empty (scripts/lib/ja-empty-sets.mjs), added to `cards`. */
async function emptySets(ids, cards) {
  const r = await fillEmptySets([...ids], cards, path.join(OUT, 'ja-empty-sets.json'), { root: ROOT })
  console.log(`[ja] sets TCGdex has no cards for: ${r.cards} cards in ${r.sets} of ${ids.size} sets (TCGplayer; Japanese names from Limitless for ${r.fromLimitless})${r.skipped.length ? ', none for ' + r.skipped.join(' ') : ''}`)
  return r
}

/** The reverse holos TCGdex misses, on the English cards (scripts/lib/reverse-holos.mjs). */
async function reverseHolos(cards, setRows) {
  const release = new Map(setRows.map(r => [r[0], r[5]]))
  const guide = (await readJson(path.join(ROOT, 'prices', 'latest.json')))?.rows ?? null
  const r = await fillReverseHolos(cards, id => release.get(id), path.join(OUT, 'reverse-holos.json'), guide)
  console.log(`[en] reverse holos: ${r.added} added in ${r.sets} sets (pokemontcg.io; Cardmarket lists ${r.cmAgree} of them, not ${r.cmDisagree}); ${r.fetched} sets asked, ${r.left} left for the next build`)
  return r
}

async function main() {
  await mkdir(OUT, { recursive: true })
  if (MATCH_ONLY) {
    const manifest = await readJson(path.join(OUT, 'manifest.json'))
    for (const lang of LANGS) {
      const file = path.join(OUT, `cards-${lang}.json`)
      const data = await readJson(file)
      const setRows = (await readJson(path.join(OUT, 'sets.json'))).rows.filter(r => r[1] === lang)
      const matched = await matchCardmarket(lang, data.rows, setRows)
      data.fields = CARD_FIELDS // nameEn, for files written before it
      const json = JSON.stringify(data)
      await writeFile(file, json)
      const m = manifest.files[`cards-${lang}`]
      m.sha1 = sha1(json)
      m.withCardmarketId = data.rows.filter(r => r[12].some(([, id]) => id)).length
      m.cardmarketMatched = matched
    }
    manifest.generatedAt = new Date().toISOString()
    await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    console.log('done (match only)')
    return
  }
  if (JA_SETS_ONLY) {
    const manifest = await readJson(path.join(OUT, 'manifest.json'))
    const setData = await readJson(path.join(OUT, 'sets.json'))
    const file = path.join(OUT, 'cards-ja.json')
    const data = await readJson(file)
    const setRows = setData.rows.filter(r => r[1] === 'ja')
    const have = new Set(data.rows.map(r => r[1]))
    const plain = (id) => String(id).replace(/^ja-/, '')
    // the sets filled last time are filled again from the cache (and asked again when it is a month old)
    const cache = (await readJson(path.join(OUT, 'ja-empty-sets.json')))?.sets ?? {}
    const ids = new Set(setRows.filter(r => !have.has(r[0]) || cache[plain(r[0])]).map(r => plain(r[0])))
    data.rows = data.rows.filter(r => !ids.has(plain(r[1])))
    const added = []
    await emptySets(ids, added)
    const pokedex = await readJson(path.join(ROOT, 'catalog', 'pokedex-v2.json'))
    const byDex = pokedex ? formIndex(pokedex) : null
    const namespaced = new Map(setRows.map(r => [plain(r[0]), r[0]]))
    for (const r of added) {
      const sid = namespaced.get(r[1]) ?? r[1]
      if (sid !== r[1]) { r[1] = sid; r[0] = 'ja-' + r[0] }
      if (byDex && !r[7]) r[7] = guessDexIds({ name: r[3], category: r[5] }, 'ja', byDex)
      r[FORMS] = byDex ? cardForms({ name: r[3], types: r[8], dexIds: r[7] }, 'ja', byDex) : null
    }
    dropSetMarks(added)
    const order = new Map(setRows.map((r, i) => [r[0], i]))
    data.rows.push(...added)
    data.rows.sort((a, b) => ((order.get(a[1]) ?? 0) - (order.get(b[1]) ?? 0)) ||
      (parseInt(a[2], 10) - parseInt(b[2], 10)) || String(a[2]).localeCompare(String(b[2])))
    const matched = await matchCardmarket('ja', data.rows, setRows)
    const json = JSON.stringify(data)
    await writeFile(file, json)
    const m = manifest.files['cards-ja']
    if (m.sha1 !== sha1(json)) {
      Object.assign(m, { cards: data.rows.length, withCardmarketId: data.rows.filter(r => r[12].some(([, id]) => id)).length, cardmarketMatched: matched, sha1: sha1(json) })
      manifest.generatedAt = new Date().toISOString()
      await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    }
    console.log('done (Japanese empty sets only)')
    return
  }
  if (PRINTS_ONLY) {
    const manifest = await readJson(path.join(OUT, 'manifest.json'))
    const setRows = (await readJson(path.join(OUT, 'sets.json'))).rows
    let changed = false
    for (const lang of LANGS) {
      const file = path.join(OUT, `cards-${lang}.json`)
      const data = await readJson(file)
      const marks = dropSetMarks(data.rows)
      if (Object.keys(marks).length) console.log(`[${lang}] dropped: ${JSON.stringify(marks)}`)
      if (lang === 'en') await reverseHolos(data.rows, setRows.filter(r => r[1] === 'en'))
      const json = JSON.stringify(data)
      if (manifest.files[`cards-${lang}`].sha1 === sha1(json)) continue
      await writeFile(file, json)
      manifest.files[`cards-${lang}`].sha1 = sha1(json)
      changed = true
    }
    if (changed) {
      manifest.generatedAt = new Date().toISOString()
      await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    }
    console.log('done (prints only)')
    return
  }
  if (LOGOS_ONLY) {
    const manifest = await readJson(path.join(OUT, 'manifest.json'))
    const data = await readJson(path.join(OUT, 'sets.json'))
    await fillSetLogos(data.rows, path.join(OUT, 'set-logos.json'))
    const json = JSON.stringify(data)
    await writeFile(path.join(OUT, 'sets.json'), json)
    if (manifest.files.sets.sha1 !== sha1(json)) {
      manifest.files.sets.sha1 = sha1(json)
      manifest.generatedAt = new Date().toISOString()
      await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    }
    console.log('done (logos only)')
    return
  }
  if (IMAGES_ONLY) {
    const manifest = await readJson(path.join(OUT, 'manifest.json'))
    const setRows = (await readJson(path.join(OUT, 'sets.json'))).rows
    const abbr = new Map(setRows.map(r => [String(r[0]).replace(/^ja-/, ''), r[10]]))
    const names = new Map(setRows.map(r => [String(r[0]).replace(/^ja-/, ''), r[2]]))
    for (const lang of LANGS) {
      const file = path.join(OUT, `cards-${lang}.json`)
      const data = await readJson(file)
      // Japanese ids may be namespaced ("ja-neo1"): the sources know the plain id
      const rows = data.rows.map(r => (r[1].startsWith('ja-') ? Object.assign([...r], { 1: r[1].slice(3) }) : r))
      const res = await fillImages(lang, rows, path.join(OUT, 'image-fallbacks.json'), id => abbr.get(id), { setName: id => names.get(id), root: ROOT })
      rows.forEach((r, i) => { data.rows[i][11] = r[11] })
      console.log(`[${lang}] images: ${res.filled} of ${res.missing} missing filled, ${res.left} left, ${res.coverage} have one`)
      const json = JSON.stringify(data)
      await writeFile(file, json)
      manifest.files[`cards-${lang}`].sha1 = sha1(json)
    }
    manifest.generatedAt = new Date().toISOString()
    await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    console.log('done (images only)')
    return
  }
  const prevManifest = await readJson(path.join(OUT, 'manifest.json'))
  const allSets = []
  const manifest = { version: 2, generatedAt: new Date().toISOString(), source: 'TCGdex (tcgdex.dev, MIT)', imageBase: ASSETS, files: {} }
  const enSetIds = new Set()
  const prevSets = (await readJson(path.join(OUT, 'sets.json')))?.rows
  // the Pokémon form each card shows (scripts/build-pokedex.mjs writes the Pokédex first)
  const pokedex = await readJson(path.join(ROOT, 'catalog', 'pokedex-v2.json'))
  const byDex = pokedex ? formIndex(pokedex) : null
  for (const lang of LANGS) {
    const prev = await readJson(path.join(OUT, `cards-${lang}.json`))
    const { sets, cards, empty } = await buildLang(lang, prev?.rows, prevSets)
    if (lang === 'ja') await emptySets(empty, cards)
    const marks = dropSetMarks(cards)
    if (Object.keys(marks).length) console.log(`[${lang}] set-wide marks dropped (not prints of their own): ${JSON.stringify(marks)}`)
    const abbrOf = new Map(sets.map(r => [r[0], r[10]]))
    const nameOf = new Map(sets.map(r => [r[0], r[2]]))
    const img = await fillImages(lang, cards, path.join(OUT, 'image-fallbacks.json'), id => abbrOf.get(id), { setName: id => nameOf.get(id), root: ROOT })
    console.log(`[${lang}] images: ${img.filled} of ${img.missing} missing filled (pokemontcg.io, Limitless, TCGplayer), ${img.left} left, ${img.coverage} have one`)
    if (lang === 'en') for (const r of sets) enSetIds.add(r[0])
    else namespaceJa(sets, cards, enSetIds)
    // a Pokémon card TCGdex lists without its Pokédex number (a brand-new set) gets it from its name
    const guessed = fillDexIds(cards, lang, byDex)
    if (guessed) console.log(`[${lang}] Pokédex numbers read from the name for ${guessed} cards`)
    for (const r of cards) r[FORMS] = byDex ? cardForms({ name: r[3], types: r[8], dexIds: r[7] }, lang, byDex) : null
    allSets.push(...sets)
    const matched = await matchCardmarket(lang, cards, sets)
    if (lang === 'en') await reverseHolos(cards, sets)
    const withCm = cards.filter(r => r[12].some(([, id]) => id)).length
    const cardsJson = JSON.stringify({ fields: CARD_FIELDS, variantCodes: VARIANT_CODE, rows: cards })
    await writeFile(path.join(OUT, `cards-${lang}.json`), cardsJson)
    manifest.files[`cards-${lang}`] = { file: `cards-${lang}.json`, cards: cards.length, withCardmarketId: withCm, cardmarketMatched: matched, sha1: sha1(cardsJson) }
    console.log(`[${lang}] ${cards.length} cards, ${withCm} with a Cardmarket id`)
  }
  // real logos for the sets TCGdex has none for (pokemontcg.io, Pokéllector), checked once and cached
  await fillSetLogos(allSets, path.join(OUT, 'set-logos.json'))
  const setsJson = JSON.stringify({ fields: SET_FIELDS, rows: allSets })
  await writeFile(path.join(OUT, 'sets.json'), setsJson)
  // the hashes make any change a new generatedAt (apps re-import on that), not only a new count
  manifest.files.sets = { file: 'sets.json', sets: allSets.length, sha1: sha1(setsJson) }
  if (prevManifest && JSON.stringify(prevManifest.files) === JSON.stringify(manifest.files)) manifest.generatedAt = prevManifest.generatedAt
  await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  console.log('done')
}

main().catch((err) => { console.error(err); process.exit(1) })
