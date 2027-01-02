// The promo cards of a sealed product, from CardCorpus's distributions (pokemon.cardcorpus.com/v1/distributions/, data
// CC BY 4.0, already credited in the app): each names a product (or a wave of tins or blisters) and the exact prints
// given out with it. Pure: the requests are in sealed-cc-fetch.mjs. Only rows without a picture are filled; a row
// that has its card is never touched.
import { nameKey } from './cm-match.mjs'

export const CC_CATALOG = { en: 'english', ja: 'japanese', zhs: 'zh-hans', zht: 'zh-hant' }
const PRODUCT = /^(product_promotion|retailer_promotion|campaign)$/
const COUNT_WORD = { 1: 'single', 2: 'two', 3: 'three', 4: 'four' }
const DROP = new Set(['pokemon', 'tcg', 'the', 'a', 'an', 'and', 'products'])

/** A product's or distribution's name as a set of words, so word order and punctuation don't matter. */
export function titleKey(name) {
  return String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\bM(?=[A-Z][a-z])/g, 'Mega ').toLowerCase()
    .replace(/\((us|eu|eng)[^)]*\)|\b(us|eu) version\b|\(\d+ boosters?\)/g, ' ').replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/).filter(w => w && !DROP.has(w)).sort().join(' ')
}

/**
 * The names a product's distribution may go by, best first. `wave`: the distribution covers a wave (blisters of a
 * set, a tin series), so only the card the row or the title names is this product's.
 */
export function productKeys(name) {
  const s = String(name).replace(/\s+/g, ' ').trim()
  const out = [{ key: titleKey(s), wave: false }]
  const plain = s.replace(/\s*[[(][^\])]*[\])]\s*$/, '')
  if (plain !== s) out.push({ key: titleKey(plain), wave: false })
  const colon = plain.indexOf(':')
  const head = colon > 0 ? plain.slice(0, colon).trim() : null
  // a Stadium holds two of the set's Build & Battle boxes
  const stadium = /^(.*?):?\s*Build (?:&|and) Battle Stadium/i.exec(plain)
  if (stadium) out.push({ key: titleKey(`${stadium[1]} Build & Battle Box`), wave: true })
  const blister = /(\d+)[- ]Pack.*Blister|(Premium Checklane|Checklane|Mini-Pack|Spooky|Stage \d)[^:]*Blister/i.exec(plain)
  if (head && blister) {
    const kind = blister[2] ?? `${COUNT_WORD[blister[1]] ?? blister[1]} Pack`
    out.push({ key: titleKey(`${head} ${kind} Blister`), wave: true })
  }
  if (head && /\btins?\b/i.test(head)) out.push({ key: titleKey(head), wave: true }, { key: titleKey(head.replace(/\btin\b/i, 'Tins')), wave: true })
  // "Collection" or "Box" left off or added: "Pokémon Day 2026"
  const short = plain.replace(/\s+(collection|box)$/i, '')
  if (short !== plain) out.push({ key: titleKey(short), wave: false })
  return out
}

/** list: distributions.json's rows → Map titleKey → ids */
export function indexDistributions(list) {
  const by = new Map()
  for (const d of list ?? []) {
    if (!PRODUCT.test(d.category)) continue
    const k = titleKey(d.name)
    by.set(k, [...(by.get(k) ?? []), d])
  }
  return by
}

const GENERIC = new Set(['collection', 'box', 'special', 'set'])
const loose = (key) => key.split(' ').filter(w => !GENERIC.has(w)).join(' ')

/** every distribution of a set's blisters, and those naming the title's Pokémon ("Gigalith & Sharpedo Single Pack
 *  Blister"): the card's name then tells which print */
function blisterWaves(by, name, catalog) {
  const m = /^([^:]+):.*Blister/i.exec(name)
  if (!m) return []
  const set = titleKey(m[1]).split(' ')
  const card = titleCard(name), pokemon = card ? titleKey(card).split(' ') : null
  return [...by].filter(([k]) => {
    const words = new Set(k.split(' '))
    return words.has('blister') && (set.every(w => words.has(w)) || !!pokemon?.every(w => words.has(w)))
  }).flatMap(([, list]) => list).filter(d => d.catalogs?.includes(catalog))
}

/** the distributions of a product in its language: { ids, wave }, or null when none fits or several different ones do */
export function findDistribution(by, name, lang) {
  const catalog = CC_CATALOG[lang]
  const inLang = (list) => (list ?? []).filter(d => d.catalogs?.includes(catalog))
  for (const { key, wave } of productKeys(name)) {
    const hits = inLang(by.get(key))
    if (hits.length === 1 && !(wave && /blister/i.test(name))) return { ids: [hits[0].id], wave }
    if (hits.length > 1) return null
    if (hits.length) break
  }
  const waves = blisterWaves(by, name, catalog)
  if (waves.length) return { ids: waves.map(d => d.id).sort().slice(0, 12), wave: true }
  const want = loose(titleKey(name))
  if (want.split(' ').length < 2) return null
  const near = [...by].filter(([k]) => loose(k) === want).flatMap(([, list]) => inLang(list))
  return near.length === 1 ? { ids: [near[0].id], wave: false } : null
}

/** The names a promo row speaks of: "Pikachu with a Pokémon Day stamp" → Pikachu; "A or B" → both. */
export function rowNames(name) {
  const s = String(name ?? '').replace(/\s+with (a|an|the) .*(stamp|cent(er|re)).*$/i, '').replace(/\s+(plus|from)\b.*$/i, '').replace(/^either\s+/i, '').trim()
  return s ? s.split(/\s*[,;]\s*(?:or\s+)?|\s+or\s+/i).map(x => x.trim()).filter(Boolean) : []
}

const key = (s) => nameKey(s).replace(/^shiny/, '').replace(/^mega/, 'm')
const sameName = (card, name) => [card.englishName, card.name].some(n => n && key(n) === key(name))

/** The distribution's prints in the product's language, one entry per card: the standard print before a jumbo or a stamp. */
export function ccCards(distribution, lang) {
  const catalog = `${CC_CATALOG[lang]}/`
  const byCard = new Map()
  for (const c of distribution?.variants ?? []) {
    if (!c.set?.startsWith(catalog)) continue
    const variant = c.variant?.id ?? ''
    if (/jumbo|oversize/.test(variant)) continue
    const id = `${c.set}|${c.id}`
    if (!byCard.has(id)) byCard.set(id, [])
    byCard.get(id).push({
      set: c.set, id: c.id, name: c.englishName ?? c.name, printed: c.name, variant,
      image: c.variant?.picture?.front?.image ?? c.picture?.front?.image ?? null,
    })
  }
  return [...byCard.values()].map(prints => ({ ...prints[0], englishName: prints[0].name, name: prints[0].printed, prints }))
}

/** The card a product is named after: "Paldea Partners Tins: Skeledirge ex Tin (US Version)" → "Skeledirge ex". */
export function titleCard(name) {
  const s = String(name).replace(/\s*[[(][^\])]*(version|booster)[^\])]*[\])]/gi, '').replace(/\s+(us|eu) version$/i, '').trim()
  const tail = s.includes(':') ? s.slice(s.indexOf(':') + 1).trim() : s
  const m = /^(.+?)\s+(?:\d+[- ]Pack (?:\w+ )?Blister|(?:Premium |Premium Checklane |Checklane )Blister|(?:(?:Special|Premium|Deluxe|Pin|Figure|Illustration)\s+)*(?:Collection|Tin|Box|Showcase|Case File))$/i.exec(tail)
    ?? /^\d+[- ]Pack (?:\w+ )?Blister \((.+)\)$/i.exec(tail)
  return m?.[1] ?? null
}

/** which print of a card a box holds: the Pokémon Center box its stamped one, every other the unstamped where listed */
function pickPrint(card, productName) {
  const pc = /pok[eé]mon cent(er|re)/i.test(productName)
  const of = (re) => card.prints.find(p => re.test(p.variant))
  return (pc ? of(/pokemon-center/) : null) ?? card.prints.find(p => !/stamp|pokemon-center|staff|winner/.test(p.variant)) ?? card.prints[0]
}

/** our variant code for CardCorpus's ('cosmos-holo-pokemon-day-2026-stamp' → 'h+pokemon-day'), when the card has it */
export function variantCode(ccVariant, variants) {
  const codes = (variants ?? []).map(v => v[0])
  const stamp = [[/pokemon-center/, /\+pokemon-center$/], [/pokemon-day/, /\+pokemon-day$/], [/prerelease|set-logo|set-stamp/, /\+set-logo$/]]
    .find(([re]) => re.test(ccVariant ?? ''))
  if (stamp) return codes.find(c => stamp[1].test(c)) ?? null
  if (/cosmos/.test(ccVariant ?? '')) return codes.find(c => c === 'h:cosmos') ?? null
  return null
}

/**
 * The entry with its open promo rows filled. ours(ccCard) → { cardId, variants } | null.
 * A named row takes the one card of that name; unnamed rows take the box's cards only when the box's own
 * distribution (not a wave) lists exactly as many cards as the rows still ask for.
 */
export function fillPromos(entry, productName, distribution, { wave = false, ours = () => null, picture = (id) => id } = {}) {
  const cards = ccCards(distribution, entry.lang)
  if (!cards.length) return entry
  const open = (r) => r.kind === 'promo' && !r.cardId && !r.image && !r.choices && !/\bpack$/i.test(r.name ?? '')
  const rows = entry.contents
  if (!rows.some(open)) return entry
  const used = new Set()
  for (const r of rows) if (r.kind === 'promo' && r.cardId) {
    const c = cards.find(c => ours(c)?.cardId === r.cardId)
    if (c) used.add(c)
  }
  const made = (card, count) => {
    const print = pickPrint(card, productName)
    const own = ours(card)
    const code = own && variantCode(print.variant, own.variants)
    // a stamp our card's own picture doesn't show keeps CardCorpus's picture of that print
    const stamped = /stamp|prerelease/.test(print.variant) && print.image
    const idProduct = own && code ? own.variants.find(v => v[0] === code)?.[1] ?? null : null
    return {
      kind: 'promo', count, name: card.englishName,
      ...(own ? { cardId: own.cardId } : {}), ...(code ? { variant: code } : {}), ...(idProduct ? { idProduct } : {}),
      ...((!own || stamped) && print.image ? { image: picture(print.image) } : {}),
    }
  }
  const next = new Map()
  const free = (name) => cards.filter(c => !used.has(c) && sameName(c, name))
  const title = titleCard(productName)
  const choose = (r, list) => {
    const choices = list.map(c => made(c, r.count))
    if (choices.every(c => c.cardId)) next.set(r, [{ ...r, choices: choices.map(c => ({ cardId: c.cardId, ...(c.idProduct ? { idProduct: c.idProduct } : {}), name: c.name })) }])
  }
  for (const r of rows.filter(open)) {
    const names = rowNames(r.name)
    let hits = names.map(free).filter(h => h.length)
    // the row's words find nothing ("Exeggutor" of the "Alolan Exeggutor" blister, or no name): the title's card
    const titled = !hits.length && title && rows.filter(open).length === 1 ? free(title) : []
    if (titled.length) hits = [titled]
    if (hits.length === 1) {
      const [h] = hits
      // the reprint and the promo of one name are listed apart: only a sure one, unless as many rows ask for the name
      const same = rows.filter(x => open(x) && x.name === r.name && !next.has(x))
      if (h.length === 1 || h.length === same.length) { next.set(r, [made(h[0], r.count)]); used.add(h[0]) }
    } else if (hits.length > 1 && /\bor\b/i.test(r.name) && hits.every(h => h.length === 1)) choose(r, hits.map(h => h[0]))
  }
  const unnamed = rows.filter(r => open(r) && !next.has(r) && !rowNames(r.name).length)
  const left = cards.filter(c => !used.has(c))
  // a Build & Battle box holds one of its four stamped promos, at random
  const stamped = left.filter(c => c.prints.some(p => /stamp|prerelease/.test(p.variant)))
  if (/build (&|and) battle (box|stadium)/i.test(productName) && unnamed.length && stamped.length === 4) for (const r of unnamed) choose(r, stamped)
  else {
    // the rows nothing named: all of them or none, and only from the box's own list
    const asked = unnamed.reduce((n, r) => n + r.count, 0)
    if (!wave && unnamed.length && left.length === asked && !rows.some(r => open(r) && rowNames(r.name).length && !next.has(r))) {
      let at = 0
      for (const r of unnamed) next.set(r, left.slice(at, at += r.count).map(c => made(c, 1)))
    }
  }
  if (!next.size) return entry
  return { ...entry, contents: rows.flatMap(r => next.get(r) ?? [r]) }
}

const isPromo = (r) => r.kind === 'promo'
const unfilled = (r) => isPromo(r) && !r.cardId && !r.image && !r.choices && !/\bpack$/i.test(r.name ?? '')
const total = (rows) => rows.reduce((n, r) => n + r.count, 0)
const shown = (r) => r.cardId ?? r.image ?? JSON.stringify(r.choices)
// open, a picture only, its card
const worth = (r) => (unfilled(r) ? 0 : r.cardId || r.choices ? 2 : 1)
// a Japanese name has nothing nameKey keeps: compared as written
const word = (s) => key(s).replace(/^(ex|gx|v)?$/, '') || String(s)

/**
 * The last file's filled promo rows stay where this run has them open again, or with a picture only where they had
 * their card (a source gone thin, a distribution renamed, a photo not read): a rebuild never makes a product poorer.
 */
export function keepFilled(entries, previous) {
  const before = new Map((previous ?? []).map(e => [e.idProduct, e]))
  return entries.map(e => {
    const old = before.get(e.idProduct)
    if (!old || old.lang !== e.lang) return e
    const rows = e.contents, was = old.contents
    // another number of promos is another content, not the same rows gone empty
    if (total(was.filter(isPromo)) !== total(rows.filter(isPromo))) return e
    const now = new Set(rows.filter(r => isPromo(r) && !unfilled(r)).map(shown))
    const pool = was.filter(r => isPromo(r) && worth(r) && !/\bpack$/i.test(r.name ?? '') && !now.has(shown(r)))
    if (!pool.length) return e
    const open = rows.filter(r => isPromo(r) && unfilled(r)).length
    const names = (r) => [r.name, ...(r.choices ?? []).map(c => c.name)].filter(Boolean).map(word)
    const next = new Map()
    const take = (row, found) => {
      next.set(row, found)
      for (const r of found) pool.splice(pool.indexOf(r), 1)
    }
    // by name first, so a row's place only decides where no name does
    for (const row of rows.filter(r => isPromo(r) && worth(r) < 2)) {
      const said = (unfilled(row) ? rowNames(row.name) : [row.name]).map(word)
      if (!said.length) continue
      // a picture only gives way to the card of that very name
      const fits = (r) => worth(r) > worth(row)
        && said.some(n => names(r).some(x => x === n || (unfilled(row) && (x.includes(n) || n.includes(x)))))
      const found = []
      let left = row.count
      for (const r of pool) if (r.count <= left && fits(r)) { found.push(r); left -= r.count }
      if (!left) take(row, found)
    }
    rows.forEach((row, i) => {
      if (next.has(row) || !isPromo(row) || !unfilled(row)) return
      const there = rows.length === was.length && pool.includes(was[i]) && was[i].count === row.count ? was[i] : null
      // the only open row and the only filled one: the title's card, whatever the row calls it
      const last = open === 1 && pool.length === 1 && pool[0].count === row.count ? pool[0] : null
      if (there ?? last) return take(row, [there ?? last])
      if (rowNames(row.name).length) return
      // an unnamed row of two may have been filled as two rows of one
      const found = []
      let left = row.count
      for (const r of pool) if (r.count <= left) { found.push(r); left -= r.count }
      if (!left) take(row, found)
    })
    return next.size ? { ...e, contents: rows.flatMap(r => next.get(r) ?? [r]) } : e
  })
}

const PICTURE = (id) => `https://img.cardcorpus.com/s1/960/${id}.avif`

/**
 * Every entry's open promo rows filled from the cache (sealed-cc-fetch.mjs).
 * cards: { en, ja, zhs: Map id → { variants, image? } } — a card CardCorpus names is ours by its id pairing (en, ja),
 * or for Chinese by the picture our card was built from.
 */
export function withCc(entries, cache, names, cards) {
  const by = indexDistributions(cache?.list)
  const byPicture = new Map([...(cards.zhs ?? [])].flatMap(([id, c]) => {
    const image = /\/([0-9a-f]{32})\.avif/.exec(c.image ?? '')?.[1]
    return image ? [[image, id]] : []
  }))
  return entries.map(e => {
    const name = names.get(e.idProduct) ?? ''
    const found = findDistribution(by, name, e.lang)
    if (!found) return e
    const variants = found.ids.flatMap(id => cache.files?.[id]?.variants ?? [])
    const ours = (card) => {
      const id = e.lang === 'zhs'
        ? card.prints.map(p => byPicture.get(p.image)).find(Boolean)
        : cache.ids?.[`${card.set}|${card.id}`]
      const own = id && cards[e.lang]?.get(id)
      return own ? { cardId: id, variants: own.variants } : null
    }
    return fillPromos(e, name, { variants }, { wave: found.wave, ours, picture: PICTURE })
  })
}
