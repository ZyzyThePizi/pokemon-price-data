#!/usr/bin/env node
// Builds the Traditional-Chinese catalog (zht) from the official Taiwan/Hong Kong card search.
//   node scripts/build-zht-catalog.mjs [--budget 3000] [--only CODE[,CODE]] [--workers 3] [--dir catalog/v2] [--prints-only]
// --prints-only: no crawl; names the ball prints of the cards-zht.json already there (lib/zht-prints.mjs)
// Output (catalog/v2): sets-zht.json, cards-zht.json (columnar like cards-ja.json), moved-zht.json (card and set ids that
// went, with the id that replaced each: owned copies follow it) and their entries in manifest.json;
// cache: zht-cache.json (every list answer and every parsed card page, so a day with nothing new makes ~140 requests:
// the search page and each set's first list page, to see whether the set grew).
// Politeness: a named User-Agent, ~3 requests a second in all, at most `--budget` requests a run (newest sets first,
// so a first fill takes several runs, a new set is whole in one). A set joins the output when all its cards are known.
// Ids: set `zht-<CODE>`, card `zht-<CODE>-<number>`. See docs/dev/chinese-plan.md, relay.md "Traditional Chinese".
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fillNamesEn, fixDexFromNames } from './lib/zht-name-en.mjs'
import { applyPrints, refreshPrints } from './lib/zht-prints.mjs'
import { fillRows, mergeRenamed, moveOf, padNum, refreshMissing } from './lib/zht-fill.mjs'
import { ASIA, UA, RARITY_IDS, STAGE, parseExpansions, parseList, parseDetail, serieOf, parseProducts, parseSaleDate, parseUploadMonth, resolveSaleDate, productKey } from './lib/zht-official.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d }
const DIR = path.resolve(arg('dir', path.join(here, '../catalog/v2')))
const BUDGET = Number(arg('budget', 900))
const WORKERS = Number(arg('workers', 1))
const ONLY = arg('only', '') ? new Set(arg('only').split(',')) : null
const GAP = 1200 // ms between two requests, all workers together: under 1 a second. At ~3 a second CloudFront answered 403 after ~370 requests (2026-12-10)
const DAY = 864e5

const readJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')) } catch { return null } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
let next = 0, used = 0, forbidden = 0, blocked = false
async function get(url) {
  if (blocked) return undefined
  for (let attempt = 1; attempt <= 3; attempt++) {
    const at = Math.max(Date.now(), next); next = at + GAP
    if (at > Date.now()) await sleep(at - Date.now())
    used++
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'user-agent': UA } })
      if (res.status === 404) return null
      if (res.status === 403) {
        // a rate block, not a wall to get round: wait, and after three in a row end the run (the cache keeps what we have)
        if (++forbidden >= 3) { blocked = true; console.warn('  zht: HTTP 403 three times: stopping, the next run continues'); return undefined }
        await sleep(60000); continue
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      forbidden = 0
      return await res.text()
    } catch (err) {
      if (attempt === 3) { console.warn(`  zht: ${url}: ${err.message}`); return undefined }
      await sleep(1500 * attempt)
    }
  }
}
const left = () => (blocked ? 0 : BUDGET - used)
/** runs fn over items with WORKERS at a time, stopping when the budget is spent */
async function pool(items, fn) {
  let i = 0
  await Promise.all(Array.from({ length: WORKERS }, async () => { while (i < items.length && left() > 0) await fn(items[i++]) }))
}

// CardCorpus (another host than the official site): its own pace, 1 request per 1.2 s
async function getPrintsJson(url) {
  await sleep(1200)
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000), headers: { 'user-agent': UA } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } catch (err) { console.warn(`  zht: ${url}: ${err.message}`) }
}
/** the ball, energy and mirror prints of the official doubles, from the cache or CardCorpus */
async function namePrints(cards) {
  cache.prints ??= {}
  await refreshPrints(cards, cache.prints, getPrintsJson)
  const { named, left: plain } = applyPrints(cards, cache.prints)
  console.log(`zht: ${named} ball and mirror prints named, ${plain} doubles left plain`)
}

const cache = (await readJson(path.join(DIR, 'zht-cache.json'))) ?? { sets: {}, cards: {} }
cache.sets ??= {}; cache.cards ??= {}; cache.rar ??= {}; cache.rarProg ??= {}
const now = Date.now()

if (process.argv.includes('--prints-only')) {
  const old = await readJson(path.join(DIR, 'cards-zht.json')), manifest = await readJson(path.join(DIR, 'manifest.json'))
  if (!old || !manifest?.files['cards-zht']) { console.error('zht: no cards-zht.json to name prints in'); process.exit(1) }
  await namePrints(old.rows)
  const json = JSON.stringify(old), hash = createHash('sha1').update(json).digest('hex')
  await writeFile(path.join(DIR, 'zht-cache.json'), JSON.stringify(cache))
  if (hash !== manifest.files['cards-zht'].sha1) {
    manifest.files['cards-zht'].sha1 = hash; manifest.generatedAt = new Date().toISOString()
    await writeFile(path.join(DIR, 'cards-zht.json'), json)
    await writeFile(path.join(DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  }
  process.exit(0)
}

// 1 the sets
const searchHtml = await get(`${ASIA}/card-search/`)
const expansions = searchHtml ? parseExpansions(searchHtml) : []
if (!expansions.length) console.warn('zht: the search page listed no expansions; keeping the cache as it is')
for (const e of expansions) { const s = (cache.sets[e.code] ??= { ids: [], listAt: 0 }); s.name = e.name || s.name; s.order = expansions.indexOf(e) }

// one set, one code: a code the search page doesn't list joins the listed set holding its pages (lib/zht-fill.mjs). The ids
// that go are kept in the cache for good, because a phone may come back with a copy under an old id at any time
cache.renamed ??= {}
const renamed = mergeRenamed(cache, new Set(expansions.map(e => e.code)))
for (const [from, to] of Object.entries(renamed)) console.log(`zht: ${from} is the site's ${to}: one set`)

// 2 each set's card ids (list pages), then its rarities (the list filtered by each rarity)
const todo = expansions.filter(e => !ONLY || ONLY.has(e.code))
const listSet = async (code) => {
  const s = cache.sets[code]
  const base = `${ASIA}/card-search/list/?expansionCodes=${encodeURIComponent(code)}`
  const first = await get(`${base}&pageNo=1`)
  if (first == null) return
  const p1 = parseList(first); const ids = new Set(p1.ids)
  for (let p = 2; p <= p1.pages; p++) { const h = await get(`${base}&pageNo=${p}`); if (h == null) return; for (const id of parseList(h).ids) ids.add(id) }
  s.ids = [...new Set([...s.ids, ...ids])].sort((a, b) => a - b); s.listAt = now
}
// the rarity of every card: one pass per rarity over the whole list (~750 pages for 14,600 cards, resumable: `rarProg`),
// then, for cards of sets listed later, the set's own list per rarity (22 requests a new set)
async function rarityGlobal() {
  for (const [rid, label] of Object.entries(RARITY_IDS)) {
    if (cache.rarProg[rid]?.done || left() <= 0) continue
    const prog = (cache.rarProg[rid] ??= { next: 1 })
    const url = `${ASIA}/card-search/list/?rarity%5B%5D=${rid}`
    const first = await get(`${url}&pageNo=${prog.next}`)
    if (first == null) { if (first === null) prog.done = true; continue }
    let p = parseList(first); for (const id of p.ids) cache.rar[id] = label; prog.next++
    while (prog.next <= p.pages && left() > 0) {
      const h = await get(`${url}&pageNo=${prog.next}`); if (!h) break
      for (const id of parseList(h).ids) cache.rar[id] = label; prog.next++
    }
    if (prog.next > p.pages) prog.done = true
  }
}
async function raritySet(code) {
  const s = cache.sets[code]; const base = `${ASIA}/card-search/list/?expansionCodes=${encodeURIComponent(code)}`
  for (const [rid, label] of Object.entries(RARITY_IDS)) {
    if (left() <= 0) return
    const first = await get(`${base}&rarity%5B%5D=${rid}&pageNo=1`)
    if (!first) { if (first === undefined) return; continue }
    const p = parseList(first); for (const id of p.ids) cache.rar[id] = label
    for (let n = 2; n <= p.pages; n++) { const h = await get(`${base}&rarity%5B%5D=${rid}&pageNo=${n}`); if (!h) return; for (const id of parseList(h).ids) cache.rar[id] = label }
  }
  s.rarAt = now
}
// the newest sets first; a set is listed again when its list is older than a week (a new product grows) or never seen
// (a set is listed when never seen; the newest eight again after a week, because a product grows for a while; older ones are final)
const NEWEST = 8
await pool(todo.filter(e => !cache.sets[e.code].listAt || !cache.sets[e.code].ids.length || (cache.sets[e.code].order < NEWEST && now - cache.sets[e.code].listAt > 7 * DAY)), async (e) => { await listSet(e.code) })
const globalDone = Object.keys(RARITY_IDS).every(r => cache.rarProg[r]?.done)
if (!globalDone) await rarityGlobal()
else await pool(todo.filter(e => cache.sets[e.code].ids.some(id => !cache.rar[id])), async (e) => { await raritySet(e.code) })

// 3 the card pages still missing
const missing = []
for (const e of todo) for (const id of cache.sets[e.code].ids) { const c = cache.cards[id]; if (!c || (c.bad && now - c.bad > DAY)) missing.push(id) }
let got = 0
await pool(missing, async (id) => {
  const h = await get(`${ASIA}/card-search/detail/${id}/`)
  if (h == null) { cache.cards[id] = { gone: true }; return }
  if (h === undefined) return
  const d = parseDetail(h, id)
  cache.cards[id] = d ?? { bad: now }; got++ // a page we could not parse is read again after a day
})
console.log(`zht: ${expansions.length} sets, ${used} requests, ${got} card pages read, ${missing.length - got} still missing`)
await writeFile(path.join(DIR, 'zht-cache.json'), JSON.stringify(cache))

// 3b set marks: the official site has no mark file for most sets (CloudFront answers 403/404 "access denied"), so the
// symbol is kept only for a mark that really loads (checked ~1 a second, kept 30 days, a dead one rechecked after 30:
// 5 of 142 loaded on 2026-12-10); the app draws a logo for a set without one (SetLogo.tsx)
cache.marks ??= {}
const markUrl = (code) => `${ASIA}/card-img/mark/twhk_exp_${code}.png`
for (const code of Object.keys(cache.sets)) {
  const m = cache.marks[code]
  if (m && now - m.at < 30 * DAY) continue
  if (blocked || !cache.sets[code].ids?.length) continue
  await sleep(GAP)
  try {
    const res = await fetch(markUrl(code), { signal: AbortSignal.timeout(20000), headers: { 'user-agent': UA } })
    cache.marks[code] = { ok: res.ok && (res.headers.get('content-type') || '').startsWith('image/'), at: now }
  } catch { /* unreachable now: ask again next run */ }
}
await writeFile(path.join(DIR, 'zht-cache.json'), JSON.stringify(cache))

const ja = await readJson(path.join(DIR, 'sets.json'))
const jaDate = new Map()
if (ja) { const ix = Object.fromEntries(ja.fields.map((f, i) => [f, i])); for (const r of ja.rows) if (r[ix.lang] === 'ja') jaDate.set(String(r[ix.id]).toLowerCase(), r[ix.releaseDate]) }
// 3c release dates from the official product pages (name match on the set's name; a page with a sale date gives the day,
// an old one the month its pictures were uploaded; the rest keep the Japanese same-code date). Kept: a day for good, a month
// or nothing rechecked after 30 days. Each reads ≤1 page per product, ~115 requests the first time, then only new sets.
cache.dates ??= {}
if (!blocked) {
  const prodHtml = await get(`${ASIA}/products/`)
  const products = prodHtml ? parseProducts(prodHtml) : []
  const pageDates = new Map()
  const pageOf = async (url) => {
    if (!pageDates.has(url)) { const h = await get(url); pageDates.set(url, h ? { sale: parseSaleDate(h), month: parseUploadMonth(h) } : null) }
    return pageDates.get(url)
  }
  const jaFor = (code) => jaDate.get(code.toLowerCase()) ?? null
  for (const [code, s] of Object.entries(cache.sets)) {
    const old = cache.dates[code]
    if (old?.kind === 'day' || (old && now - old.at < 30 * DAY) || !s.name || blocked || left() < 5) continue
    let mine = products.filter(p => productKey(p.name) === productKey(s.name))
    // "高級擴充包「X」" on the search page, "擴充包「X」" on the product list: fall back to the bracketed title alone
    const core = /[「『]([^」』]{3,})[」』]/.exec(s.name)?.[1]
    if (!mine.length && core) mine = products.filter(p => productKey(p.name).includes(productKey(core)))
    let best = null
    for (const p of mine) {
      const pg = await pageOf(p.url); if (!pg) continue
      const near = jaFor(code) ?? old?.date ?? '2022-01-01'
      const day = pg.sale && resolveSaleDate(pg.sale, near)
      if (day && (!best || (best.kind !== 'day' || day < best.date))) best = { kind: 'day', date: day }
      else if (!best && pg.month) best = { kind: 'month', date: `${pg.month}-15` }
    }
    cache.dates[code] = { ...(best ?? { kind: null, date: null }), at: now }
  }
}
await writeFile(path.join(DIR, 'zht-cache.json'), JSON.stringify(cache))

// 4 the output: sets whose cards are all known
const prevCards = await readJson(path.join(DIR, 'cards-zht.json'))
const sets = [], cards = []
const done = Object.entries(cache.sets).filter(([, s]) => s.ids?.length && s.ids.every(id => cache.cards[id] && (cache.cards[id].name || cache.cards[id].gone)))
// sets by the newest card id (ids only grow), dated from the Japanese set of the same code where there is one,
// otherwise from the nearest older dated set (an approximation, kept until the official date is read)
const byAge = done.map(([code, s]) => ({ code, s, first: Math.min(...s.ids) })).sort((a, b) => a.first - b.first)
let lastDate = null
for (const { code, s } of byAge) { const d = jaDate.get(code.toLowerCase()) ?? null; const real = cache.dates?.[code]?.date; s.date = real ?? d ?? lastDate; if (real || d) lastDate = real ?? d }
for (const { code, s } of byAge) {
  const real = s.ids.map(id => cache.cards[id]).filter(c => c?.name)
  if (!real.length) continue
  const tot = new Map(); for (const c of real) if (/^\d+$/.test(c.total)) tot.set(c.total, (tot.get(c.total) ?? 0) + 1)
  const official = Number([...tot].sort((a, b) => b[1] - a[1])[0]?.[0]) || real.length
  const [serieId, serieName] = serieOf(code)
  sets.push([`zht-${code}`, 'zht', s.name, serieId, serieName, s.date, real.length, official, null, cache.marks[code]?.ok ? markUrl(code) : null, code, null, null, null])
  const taken = new Set()
  for (const c of real) {
    const local = /^\d+$/.test(c.number) ? c.number.padStart(3, '0') : c.number
    let id = `zht-${code}-${local}`; for (let k = 98; taken.has(id); k++) id = `zht-${code}-${local}${String.fromCharCode(k)}`
    taken.add(id)
    const pokemon = c.category === 'Pokemon'
    cards.push([id, `zht-${code}`, local, c.name, cache.rar[c.id] ?? null, c.category, c.illustrator, pokemon && c.dex ? [c.dex] : null, pokemon && c.type ? [c.type] : null,
      pokemon ? c.hp : null, pokemon ? (STAGE[c.stage] ?? c.stage) : null, c.image, [['n', null]], [], [], c.mark, null, null, null])
  }
}
// newest set first, like the other catalogs' set lists
sets.sort((a, b) => (a[5] < b[5] ? 1 : a[5] > b[5] ? -1 : 0))
const SET_FIELDS = ['id', 'lang', 'name', 'serieId', 'serieName', 'releaseDate', 'total', 'official', 'logo', 'symbol', 'abbr', 'pokellector', 'nameEn', 'parent']
const CARD_FIELDS = ['id', 'setId', 'localId', 'name', 'rarity', 'category', 'illustrator', 'dexIds', 'types', 'hp', 'stage', 'image', 'variants', 'attacks', 'abilities', 'regulationMark', 'suffix', 'forms', 'nameEn']
// English names (lib/zht-name-en.mjs): the Japanese twin, then the table, then the Pokédex
{
  const ja = await readJson(path.join(DIR, 'cards-ja.json'))
  const dexJ = await readJson(path.join(DIR, '../pokedex-v2.json'))
  const table = (await readJson(new URL('./lib/zht-names-en.json', import.meta.url))) ?? {}
  if (ja && dexJ) {
    const di = Object.fromEntries(dexJ.fields.map((f, i) => [f, i]))
    const species = new Map(dexJ.rows.filter(r => r[di.id] === r[di.dex]).map(r => [r[di.dex], r[di.name]]))
    const { by, gaps, trustedSets } = fillNamesEn(cards, CARD_FIELDS, ja, table, species)
    console.log(`zht: English names: ${by.twin} from the Japanese twin (${trustedSets} sets numbered alike), ${by.voted} by vote, ${by.table} from the table, ${by.dex} from the Pokédex; ${[...gaps.values()].reduce((a, b) => a + b, 0)} cards (${gaps.size} names) have none`)
    const fixed = fixDexFromNames(cards, CARD_FIELDS, species)
    if (fixed.length) console.log(`zht: ${fixed.length} Pokédex numbers corrected from the English name (the official page shifts some)`)
    if (gaps.size) console.log('  zht: no English name for: ' + [...gaps.keys()].slice(0, 40).join(' | '))
  } else console.warn('zht: cards-ja.json or pokedex-v2.json missing: no English names this run')
}
await namePrints(cards)
// 5 the secret rares the official list leaves out (lib/zht-fill.mjs), after the names: they borrow them
{
  cache.fill ??= {}
  const have = new Map(sets.map(s => [s[10], new Set()]))
  for (const c of cards) have.get(c[1].slice('zht-'.length)).add(padNum(c[2]))
  await refreshMissing(have, cache.fill, getPrintsJson)
  const ja = await readJson(path.join(DIR, 'cards-ja.json'))
  if (ja) {
    const { rows, stat } = fillRows(cards, CARD_FIELDS, ja, cache.fill)
    const more = new Map()
    for (const r of rows) more.set(r[1], [...(more.get(r[1]) ?? []), r])
    const at = new Map(); cards.forEach((c, i) => at.set(c[1], i)) // each set's last row
    for (const [setId, i] of [...at].sort((a, b) => b[1] - a[1])) if (more.has(setId)) cards.splice(i + 1, 0, ...more.get(setId))
    for (const s of sets) s[6] += more.get(s[0])?.length ?? 0
    console.log(`zht: ${stat.added} cards the official list lacks, from CardCorpus (${stat.twin} with the Japanese card of the same number, ${stat.twinDiffers.length} where it differs, ${stat.latin.length} without a Chinese name, ${stat.noPicture.length} more left out, no picture yet)`)
    if (stat.noPicture.length) console.log('  zht: no picture yet for: ' + stat.noPicture.join(', '))
    if (stat.latin.length) console.log('  zht: no Chinese name for: ' + stat.latin.slice(0, 40).join(' | '))
  }
}
// 6 the ids that went, each with its replacement
{
  const ids = new Set(cards.map(c => c[0]))
  for (const [from, to] of Object.entries(renamed)) {
    const old = (prevCards?.rows ?? []).filter(r => r[1] === `zht-${from}`).map(r => r[0])
    const moves = old.map(id => [id, moveOf(id, from, to, i => ids.has(i))])
    for (const [id, next] of moves) if (!next) console.warn(`::warning title=zht card without a new id::${id}`)
    cache.renamed[from] = { to, cards: Object.fromEntries(moves.filter(m => m[1])) }
  }
}
await writeFile(path.join(DIR, 'zht-cache.json'), JSON.stringify(cache))
const movedJson = JSON.stringify({ sets: Object.fromEntries(Object.entries(cache.renamed).map(([from, m]) => [`zht-${from}`, `zht-${m.to}`])),
  cards: Object.assign({}, ...Object.values(cache.renamed).map(m => m.cards)) })
const setsJson = JSON.stringify({ fields: SET_FIELDS, rows: sets }), cardsJson = JSON.stringify({ fields: CARD_FIELDS, rows: cards })
const sha1 = (s) => createHash('sha1').update(s).digest('hex')
const manifest = await readJson(path.join(DIR, 'manifest.json'))
if (manifest) {
  await writeFile(path.join(DIR, 'sets-zht.json'), setsJson); await writeFile(path.join(DIR, 'cards-zht.json'), cardsJson)
  await writeFile(path.join(DIR, 'moved-zht.json'), movedJson)
  const entries = () => JSON.stringify([manifest.files['sets-zht'], manifest.files['cards-zht'], manifest.files['moved-zht']])
  const before = entries()
  manifest.files['sets-zht'] = { file: 'sets-zht.json', sets: sets.length, sha1: sha1(setsJson) }
  manifest.files['cards-zht'] = { file: 'cards-zht.json', cards: cards.length, sha1: sha1(cardsJson) }
  manifest.files['moved-zht'] = { file: 'moved-zht.json', sha1: sha1(movedJson) }
  // a changed hash is a new generatedAt: the apps and the API re-import on that stamp
  if (before !== entries()) manifest.generatedAt = new Date().toISOString()
  await writeFile(path.join(DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
}
console.log(`zht: ${sets.length} sets, ${cards.length} cards written`)
