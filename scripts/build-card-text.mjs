#!/usr/bin/env node
// Builds the card text files of the four catalogs (en, ja, zhs, zht) from CardCorpus's printed text (CC BY 4.0).
//   node scripts/build-card-text.mjs [--dir catalog/v2] [--budget 150] [--from <folder>] [--seed <file>] [--force]
// Runs after the catalogs. Output (catalog/v2): text-<lang>.json ({ fields, rows }, scripts/lib/card-text.mjs) and
// text.json, their own manifest ({ files: { en: { file, cards, of, sha1 } } }): new text never makes the apps read the
// whole catalog again. Cache: card-text-cache.json (each source set's ETag and when it was asked).
// Politeness: a named User-Agent, 1 request per 1.2 s, at most --budget text files a run, in this order: sets never read,
// sets of the last 120 days (daily), sets with a card still without text (weekly), then the longest unread (after 60 days).
// The first fill is ~1,050 files (21 minutes: --budget 2000).
// A card keeps the text it had, field by field, when the source loses it or fails; --force forgets the previous files.
// Text goes away again when its source entry is refused (HP or kind), or the card pairs with another one (the cache keeps
// which entry gave each card its text; seed text has none and stays).
// Wrong text: card-text-fixes.json (hand-verified on the printed card: ranges to withhold, rows to put right), then, for
// Traditional Pokémon, checkPrint against the en, ja and zhs prints.
// --seed: what the source lacks, from another one (seed-card-text.mjs), needed once: the files keep it from then on.
// Traditional flavour texts of new cards come from the official pages build-zht-catalog.mjs reads (zht-cache.json).
// --from: a folder of files read before (<catalog>__<set>.json, cc_<list>.json), no requests.
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TEXT_FIELDS, agrees, attackSign, checkPrint, fillRow, num, printKey, sameSetTwins, setFields, textRow } from './lib/card-text.mjs'
import { CATALOG, addSources, pairEntries } from './lib/cc-pair.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d }
const DIR = path.resolve(arg('dir', path.join(here, '../catalog/v2')))
const FROM = arg('from', '')
const BUDGET = Number(arg('budget', 150))
const SEED = arg('seed', '')
const FORCE = process.argv.includes('--force')
const API = 'https://pokemon.cardcorpus.com/v1'
const UA = 'CIAC-Catalog/1.0 (https://ciac-tcg.com)'
const GAP = 1200, DAY = 864e5

const readJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')) } catch { return null } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
let last = 0
/** → { json, etag } | { same } (304) | { none } (404) | null (failed) */
async function get(name, etag) {
  if (FROM) {
    const json = await readJson(path.join(FROM, name.startsWith('text/') ? name.slice(5).replace('/', '__') : `../cc_${path.basename(name)}`) + '.json')
    return json ? { json, etag: null } : null
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    const wait = last + GAP - Date.now(); if (wait > 0) await sleep(wait)
    last = Date.now()
    try {
      const res = await fetch(`${API}/${name}.json`, { signal: AbortSignal.timeout(60000), headers: { 'user-agent': UA, ...(etag ? { 'if-none-match': etag } : {}) } })
      if (res.status === 304) return { same: true }
      if (res.status === 404) return { none: true }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return { json: await res.json(), etag: res.headers.get('etag') }
    } catch (err) {
      if (attempt === 3) { console.warn(`  text: ${name}: ${err.message}`); return null }
      await sleep(1500 * attempt)
    }
  }
}

const cache = (!FORCE && await readJson(path.join(DIR, 'card-text-cache.json'))) || { sets: {} }
const ids = (await get('ids/tcgdex'))?.json?.cards, products = (await get('ids/tcgplayer'))?.json?.cards
if (!ids?.en || !ids.ja || !products) { console.warn('text: no id lists (source down?): keeping the previous files'); process.exit(0) }

const now = Date.now()
const official = new Map() // our set id → its printed total
for (const f of ['sets', 'sets-zhs', 'sets-zht']) { const s = await readJson(path.join(DIR, `${f}.json`)); for (const r of s?.rows ?? []) official.set(r[s.fields.indexOf('id')], r[s.fields.indexOf('official')]) }
const wanted = new Map() // source set id → { released, direct: Map(their card number → [our cards]), ours: Map(our set id → cards) }
const langs = {}
for (const [lang, catalog] of Object.entries(CATALOG)) {
  const file = await readJson(path.join(DIR, `cards-${lang}.json`))
  const sets = (await get(`sets/${catalog}`))?.json?.sets
  if (!file || !sets) { console.warn(`text: ${lang}: no ${file ? 'set list' : 'catalog'}, skipped`); continue }
  const prev = FORCE ? null : await readJson(path.join(DIR, `text-${lang}.json`))
  const L = langs[lang] = { cards: file.rows.map(r => Object.fromEntries(file.fields.map((f, i) => [f, r[i]]))), refused: 0,
    text: new Map((prev?.rows ?? []).map(r => [r[0], r.slice(1)])), bySet: null }
  L.bySet = addSources(wanted, { lang, cards: L.cards, sets, pointers: ids[lang], products })
}

const paired = new Map() // our card id → "source set#number" of the entry its text came from
for (const [id, s] of Object.entries(cache.sets)) for (const [card, n] of Object.entries(s.cards ?? {})) paired.set(card, `${id}#${n}`)

// which text files to read this run
const lacks = (id, w) => [...w.langs].some(l => [...w.direct.values()].flat().concat([...w.ours.values()].flatMap(o => o.rest)).some(c => langs[l].cards.length && !langs[l].text.has(c.id)))
const rank = (id, w) => {
  const c = cache.sets[id]
  if (!c || FROM) return 0
  const age = now - c.at
  if ((!w.released || now - Date.parse(w.released) < 120 * DAY) && age > 0.8 * DAY) return 1
  if (age > 7 * DAY && lacks(id, w)) return 2
  return age > 60 * DAY ? 3 : 9
}
const due = [...wanted].map(([id, w]) => ({ id, w, r: rank(id, w) })).filter(x => x.r < 9)
  .sort((a, b) => a.r - b.r || (cache.sets[a.id]?.at ?? 0) - (cache.sets[b.id]?.at ?? 0) || String(b.w.released ?? '').localeCompare(String(a.w.released ?? '')))
let read = 0, same = 0, failed = 0
for (const { id, w, r } of FROM ? due : due.slice(0, BUDGET)) {
  // a set with a card still without text is read whole: a 304 could not give a card added to our side since
  const got = await get(`text/${id}`, r === 2 || lacks(id, w) ? null : cache.sets[id]?.etag)
  if (!got) { failed++; continue }
  if (got.same) { cache.sets[id].at = now; same++; continue }
  const before = cache.sets[id]?.cards ?? {}, from = {}
  cache.sets[id] = { at: now, etag: got.etag ?? null, cards: from }
  const entries = (got.json?.cards ?? []).filter(e => e.text)
  read++
  const lang = [...w.langs].find(l => CATALOG[l] === id.split('/')[0])
  const drop = (cardId) => { langs[lang].text.delete(cardId); paired.delete(cardId) }
  const put = (c, e) => {
    const key = `${id}#${e.id}`
    if (!agrees(c, e)) { langs[lang].refused++; if (paired.get(c.id) === key) drop(c.id); return }
    const row = textRow(e.text)
    if (paired.has(c.id) && paired.get(c.id) !== key) drop(c.id)
    if (!row) return
    langs[lang].text.set(c.id, fillRow(row, langs[lang].text.get(c.id)))
    paired.set(c.id, key); from[c.id] = String(e.id)
  }
  for (const [c, e] of pairEntries(w, entries)) put(c, e)
  // a card this file gave its text to and no longer pairs with: that text goes, unless the file just lost the entry
  for (const [cardId, n] of Object.entries(before)) {
    if (from[cardId] || paired.get(cardId) !== `${id}#${n}`) continue
    if (entries.some(e => String(e.id) === n && textRow(e.text))) drop(cardId)
    else from[cardId] = n
  }
}
console.log(`text: ${wanted.size} source sets, ${due.length} due, ${read} read, ${same} unchanged, ${failed} failed${!FROM && due.length > BUDGET ? `, ${due.length - BUDGET} left for the next run` : ''}`)

const FLAVOR = TEXT_FIELDS.indexOf('flavor') - 1
const seed = SEED ? await readJson(SEED) : null
if (SEED && !seed) { console.error(`text: no seed at ${SEED}`); process.exit(1) }
const pages = langs.zht ? (await readJson(path.join(DIR, 'zht-cache.json')))?.cards ?? {} : {}
for (const [lang, L] of Object.entries(langs)) {
  let whole = 0, part = 0
  for (const c of L.cards) {
    const old = L.text.get(c.id)
    let row = fillRow(old, seed?.[lang]?.[c.id])
    const flavor = lang === 'zht' ? pages[Number(/\/tw0*(\d+)\.png/.exec(c.image ?? '')?.[1])]?.flavor : null
    if (flavor && !row?.[FLAVOR]) { row = row ? [...row] : Array(TEXT_FIELDS.length - 1).fill(null); row[FLAVOR] = flavor }
    if (!row || JSON.stringify(row) === JSON.stringify(old)) continue
    L.text.set(c.id, row); if (old) part++; else whole++
  }
  let twins = 0
  for (const [setId, cards] of L.bySet) for (const [id, row] of sameSetTwins(cards, L.text, official.get(setId))) { L.text.set(id, row); twins++ }
  if (twins) console.log(`text: ${lang}: ${twins} secret rares take the text of their set's same card`)
  if (whole || part) console.log(`text: ${lang}: ${whole} cards' whole text and ${part} cards' missing fields from the seed or the official pages`)
}

// hand-verified corrections, then the check of Traditional Pokémon against the other languages' prints
const fixes = (await readJson(path.join(here, 'card-text-fixes.json'))) ?? { withhold: [], rows: {} }
const fixed = new Set()
for (const [lang, L] of Object.entries(langs)) {
  const put = (id, row) => { if (row) L.text.set(id, row); else L.text.delete(id) }
  for (const c of L.cards) for (const h of fixes.withhold) {
    if (c.setId === h.set && Number(c.localId) >= h.from && Number(c.localId) <= h.to && L.text.has(c.id)) put(c.id, setFields(L.text.get(c.id), Object.fromEntries(h.fields.map(f => [f, null]))))
  }
  for (const [id, fields] of Object.entries(fixes.rows[lang] ?? {})) if (L.cards.some(c => c.id === id)) { put(id, setFields(L.text.get(id), fields)); fixed.add(id) }
}
if (langs.zht && !(langs.en && langs.ja && langs.zhs)) { console.warn('text: zht: the other languages are not all here to check it against: keeping the previous file'); delete langs.zht }
if (langs.zht) {
  const prints = new Map()
  for (const lang of ['en', 'ja', 'zhs']) for (const c of langs[lang].cards) {
    const key = printKey(c), row = langs[lang].text.get(c.id)
    if (key && row?.[0]) prints.set(key, (prints.get(key) ?? new Set()).add(attackSign(row)))
  }
  let held = 0, trimmed = 0
  for (const c of langs.zht.cards) {
    const row = langs.zht.text.get(c.id)
    if (!row || fixed.has(c.id)) continue
    const out = checkPrint(c, row, prints.get(printKey(c)))
    if (out === row) continue
    if (out?.[TEXT_FIELDS.indexOf('weaknesses') - 1]) trimmed++
    else { held++; paired.delete(c.id) }
    if (out) langs.zht.text.set(c.id, out); else langs.zht.text.delete(c.id)
  }
  console.log(`text: zht: ${held} cards' text withheld as wrong, ${trimmed} rule boxes repeated as Trainer text removed`)
}

const manifest = (await readJson(path.join(DIR, 'text.json'))) ?? { version: 1, source: 'CardCorpus (cardcorpus.com, CC BY 4.0)', files: {} }
let changed = false
for (const [lang, L] of Object.entries(langs)) {
  const rows = L.cards.filter(c => L.text.has(c.id)).map(c => [c.id, ...L.text.get(c.id)])
  const json = JSON.stringify({ fields: TEXT_FIELDS, rows })
  const entry = { file: `text-${lang}.json`, cards: rows.length, of: L.cards.length, sha1: createHash('sha1').update(json).digest('hex') }
  console.log(`text: ${lang}: ${rows.length} of ${L.cards.length} cards have their text${L.refused ? `, ${L.refused} pairs refused (HP or kind differs)` : ''}`)
  if (JSON.stringify(manifest.files[lang]) === JSON.stringify(entry)) continue
  manifest.files[lang] = entry; changed = true
  await writeFile(path.join(DIR, entry.file), json)
}
if (changed) { manifest.generatedAt = new Date().toISOString(); await writeFile(path.join(DIR, 'text.json'), JSON.stringify(manifest, null, 2) + '\n') }
await writeFile(path.join(DIR, 'card-text-cache.json'), JSON.stringify(cache))
