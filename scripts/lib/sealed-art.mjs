// The promo cards neither pkmjson nor CardCorpus names: the box's own photo shows them. This picks the candidates of
// each open row and reads the answers (scripts/sealed_art.py measures; scripts/match-sealed-art.mjs runs it).
// A found row gets the card's picture only, never its link or price: a photo tells the art, not which print it is.
// Pure: no network.
import { nameKey } from './cm-match.mjs'
import { findDistribution, indexDistributions, rowNames, titleCard } from './sealed-cc.mjs'
import { enSetKey, fillPacks } from './pack-art.mjs'

/** an answer counts when enough of the art is found, and no other picture comes near it */
export const sure = ({ score, other }) => score >= 10 && score >= 2.5 * other
const AGAIN = 60 * 864e5
// anniversary and Classic reprints carry their own stamp: the same art's plain card is shown instead
const REPRINT = /^(30th-c|cel25c|clb)-/
const MOST = 160

const key = (s) => nameKey(String(s ?? '')).replace(/^shiny/, '').replace(/^mega/, 'm')
export const openRow = (c) => c.kind === 'promo' && !c.cardId && !c.image && !c.choices && !(/\bpack$/i.test(c.name ?? ''))
export const rowKey = (entry, row, i) => `${entry.idProduct}|${row.name ?? `#${i}`}`

const cardUrl = (image) => !image ? null : /^https?:/.test(image) ? image : `https://assets.tcgdex.net/${image}/high.webp`
/** the product photo large enough to find a card in */
export const boxUrl = (url) => url
  .replace(/^https:\/\/tcgplayer-cdn\.tcgplayer\.com\/product\/(\d+)_400w\.jpg$/, 'https://product-images.tcgplayer.com/fit-in/1000x1000/$1.jpg')
  .replace(/(images\.pricecharting\.com\/.*)\/240\.jpg$/, '$1/1600.jpg')

/** the words a title may name a card by: "Alolan Persian Spooky Blister" → "Alolan Persian" */
const titleNames = (name) => [titleCard(name), /\(([^)]+)\)\s*$/.exec(name)?.[1], /:\s*(.+?)\s+(?:GX|ex|V)?\s*(?:Deck|Tin)\b/.exec(name)?.[1]].filter(Boolean)

/**
 * entries: sealed-info; names, images: Map idProduct → name, photo; cards: { en, ja, zhs: Map id → { name, nameEn,
 * image } }; cc: sealed-cc.json; cache: sealed-art.json → [{ key, box, cands: [{ id, url }] }] still to measure
 */
export function artJobs(entries, { names, images, cards, cc, cache = {}, now = Date.now() }) {
  const by = indexDistributions(cc?.list)
  const named = {}
  for (const [lang, map] of Object.entries(cards)) {
    const index = named[lang] = new Map()
    for (const [id, c] of map) for (const n of new Set([c.name, c.nameEn].filter(Boolean).map(key))) {
      if (!index.has(n)) index.set(n, [])
      index.get(n).push(id)
    }
  }
  const jobs = []
  for (const e of entries) {
    const photo = images.get(e.idProduct)
    const own = cards[e.lang]
    if (!photo || !own) continue
    const name = names.get(e.idProduct) ?? ''
    const found = findDistribution(by, name, e.lang)
    // what CardCorpus says went with the box (or its wave), as our ids
    const given = (found?.ids ?? []).flatMap(id => cc.files?.[id]?.variants ?? [])
      .map(c => cc.ids?.[`${c.set}|${c.id}`]).filter(id => own.has(id))
    e.contents.forEach((row, i) => {
      if (!openRow(row)) return
      const k = rowKey(e, row, i)
      const old = cache[k]
      if (old && (old.cardId || now - old.at < AGAIN)) return
      const said = rowNames(row.name)
      const wanted = [...said, ...(said.length ? [] : titleNames(name))]
      let ids = wanted.flatMap(n => named[e.lang].get(key(n)) ?? [])
      // a row whose words match no card ("Exeggutor" in the Alolan Exeggutor blister): the title's card
      if (!ids.length) ids = titleNames(name).flatMap(n => named[e.lang].get(key(n)) ?? [])
      if (!said.length || !ids.length) ids = [...ids, ...given]
      const cands = [...new Set(ids)].map(id => ({ id, url: cardUrl(own.get(id)?.image) })).filter(c => c.url).slice(-MOST)
      if (cands.length) jobs.push({ key: k, box: boxUrl(photo), cands })
    })
  }
  return jobs
}

/** the measured answers into the cache; a job with no sure answer is remembered and asked again later */
export function artCache(cache, jobs, answers, now = Date.now()) {
  const out = { ...cache }
  for (const j of jobs) {
    const a = answers[j.key]
    if (!a) continue // the box's photo could not be read: asked again next time
    const card = [a.best, ...(a.same ?? [])].find(id => !REPRINT.test(id)) ?? a.best
    out[j.key] = sure(a) ? { cardId: card, score: a.score, other: a.other, at: now } : { at: now }
  }
  return out
}

/** the cache's pictures on their rows */
export function applyArt(entries, cache, cards) {
  return entries.map(e => {
    let changed = false
    const contents = e.contents.map((row, i) => {
      if (!openRow(row)) return row
      const card = cards[e.lang]?.get(cache?.[rowKey(e, row, i)]?.cardId)
      if (!card?.image) return row
      changed = true
      return { ...row, image: card.image, name: card.nameEn ?? card.name }
    })
    return changed ? { ...e, contents } : e
  })
}

/** English booster pictures to look for in a box: sets: [{ id, name }]; cache: sealed-sources.json → [{ set, url }] */
export function packRefs(sets, cache) {
  const ids = new Map(sets.map(s => [nameKey(s.name), s.id]))
  return Object.values(cache?.tcgplayer?.groups ?? {}).filter(g => g.lang === 'en').flatMap(g => {
    const set = ids.get(enSetKey(g.name))
    if (!set) return []
    return g.items.filter(([, n]) => /booster pack|sleeved booster|art bundle/i.test(n) && !/box|case|code|jumbo|blister|display|promo/i.test(n))
      .map(([id]) => ({ set, url: `https://product-images.tcgplayer.com/fit-in/800x800/${id}.jpg` }))
  })
}

/** the boxes whose boosters nothing states (a row with images, one of them null) and whose photo wasn't read yet */
export function packJobs(entries, { images, cache = {}, now = Date.now() }) {
  return entries.flatMap(e => {
    const key = `${e.idProduct}|packs`, old = cache[key], photo = images.get(e.idProduct)
    if (e.lang !== 'en' || !photo || !e.contents.some(c => c.kind === 'pack' && !c.setId && !e.setId)) return []
    if (old && (seenSets(old).length || now - old.at < AGAIN)) return []
    return [{ key, box: boxUrl(photo) }]
  })
}

/** what the photos showed into the cache: every booster measured, with its score */
export function packCache(cache, jobs, answers, now = Date.now()) {
  const out = { ...cache }
  for (const j of jobs) if (answers[j.key]) out[j.key] = { seen: answers[j.key].map(a => [a.set, a.score]), at: now }
  return out
}

// judged by eye on 120 boxes (2026-12-30): under 24 some "boosters" were noise (Legendary Treasures in a tin with no
// pack in sight), from 24 up they held; a second copy of a set already sure may be weaker
const SURE = 24, MORE = 17

/**
 * The entries after a run of photo reads: every found card on its row, and the boosters of the boxes read just now
 * (read: Set of idProduct) drawn again with what the build had too: the TCGplayer text lines.
 * sources: sealed-sources.json; images: Map idProduct → url
 */
export function refill(entries, { index, cache, cards, read, sources, images }) {
  const facts = new Map(Object.values(sources?.tcgplayer?.groups ?? {}).flatMap(g => g.items.map(([id, , f]) => [id, f])))
  const factsOf = (idProduct) => facts.get(Number(/tcgplayer.*product\/(\d+)_/.exec(images.get(idProduct))?.[1]))
  return applyArt(entries, cache, cards).map(e => (read.has(e.idProduct)
    ? fillPacks(e, { index, facts: factsOf(e.idProduct), seen: seenSets(cache[`${e.idProduct}|packs`]) }) : e))
}

/** one set id a booster the box shows for certain, the surest first */
export function seenSets(entry) {
  const seen = [...(entry?.seen ?? [])].sort((a, b) => b[1] - a[1])
  const sure = new Set(seen.filter(([, score]) => score >= SURE).map(([set]) => set))
  return seen.filter(([set, score]) => sure.has(set) && score >= MORE).map(([set]) => set)
}
