// The pictures of the boosters inside a sealed product (build-sealed-contents.mjs and build-sealed-images.mjs).
// Pure: no network. A pack row gets `images`, one entry a booster drawn (at most nine), when the set's loose booster
// on Cardmarket won't do: a set found by its code, or a box whose set nobody states. There a booster is the art of a
// set its photo shows (sealed-art.mjs) or its text names, else null: a plain booster. Never a guess.
import { nameKey } from './cm-match.mjs'
import { groupSetName } from './sealed-match.mjs'

const PLAIN = (name) => / Booster$/.test(name) && !/jumbo|promo|sleeved|mcdonald|sampling|fun pack|demo/i.test(name)

/** "S4: Amazing Volt Tackle" → s4; "Pokemon Chinese CSV8C" → csv8c */
const codeOf = (groupName) => /^([A-Za-z0-9.+ -]{1,8}):/.exec(groupName)?.[1]?.trim().toLowerCase()
  ?? /^Pokemon (?:Japanese|Chinese) ([A-Za-z]{1,4}\d[\w.]*)$/.exec(groupName)?.[1]?.toLowerCase() ?? null

/** the booster pack a source lists for one set: the plain one, before an edition or a variant */
function packOf(items) {
  const packs = items.filter(([name]) => /booster pack\b|^booster pack$/i.test(name) && !/box|case|jumbo|sleeved|promo|art bundle|code|display|set of|\bbundle\b/i.test(name))
  return packs.sort((a, b) => a[0].length - b[0].length)[0]?.[1] ?? null
}

/** a TCGplayer English group's set name: "XY - Flashfire" → Flashfire, "SM Base Set" → SM */
export const enSetKey = (group) => nameKey(groupSetName(group).replace(/(?<=\S) Base Set$/i, ''))

/** what TCGplayer and PriceCharting show of a set's booster, by the set's code (Asian sets) or its name (English) */
export function sourcePacks(cache) {
  const out = new Map() // `${lang}|${key}` → picture
  const put = (k, url) => { if (url && !out.has(k)) out.set(k, url) }
  for (const g of Object.values(cache?.tcgplayer?.groups ?? {})) {
    const url = packOf(g.items.map(([id, name]) => [name, `https://tcgplayer-cdn.tcgplayer.com/product/${id}_400w.jpg`]))
    const code = codeOf(g.name)
    if (g.lang === 'ja') { if (code) put(`ja|${code}`, url) }
    else put(`en|${enSetKey(g.name)}`, url)
  }
  for (const c of Object.values(cache?.pricecharting?.consoles ?? {})) {
    const lang = /^Pokemon Chinese/.test(c.name) ? 'zhs' : /^Pokemon Japanese/.test(c.name) ? 'ja' : null
    const code = lang && codeOf(c.name)
    if (code) put(`${lang}|${code}`, packOf(c.items.map(([name, img]) => [name, `${img}/240.jpg`])))
  }
  return out
}

/**
 * sets: [{ id, lang, name, serie, release }]; cards: { en, ja, zhs: Map id → { setId, variants } };
 * products: [{ idProduct, name, category, expansion }]; images: Map idProduct → url
 * → { sets: Map `lang|setId` → { id, name, release, serie, art, booster, cm } }
 */
export function packIndex({ sets, cards, products, images, cache }) {
  const expansionOf = new Map(products.map(p => [p.idProduct, p.expansion]))
  const boosters = new Map()
  for (const p of products) if (p.category === 52 && PLAIN(p.name)) boosters.set(p.expansion, [...(boosters.get(p.expansion) ?? []), p])
  const fromSources = sourcePacks(cache)
  const out = new Map()
  for (const [lang, map] of Object.entries(cards)) {
    const count = new Map() // setId → expansion → cards
    for (const c of map.values()) for (const v of c.variants ?? []) {
      const exp = v[1] && expansionOf.get(v[1])
      if (!exp) continue
      const m = count.get(c.setId) ?? count.set(c.setId, new Map()).get(c.setId)
      m.set(exp, (m.get(exp) ?? 0) + 1)
    }
    for (const s of sets.filter(s => s.lang === lang)) {
      const exp = [...(count.get(s.id) ?? [])].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]
      const loose = (boosters.get(exp) ?? []).sort((a, b) => a.name.length - b.name.length || a.idProduct - b.idProduct)
      const own = loose.map(p => images.get(p.idProduct)).find(Boolean)
      const art = own ?? (lang === 'en' ? fromSources.get(`en|${nameKey(s.name)}`)
        : fromSources.get(`${lang}|${String(s.id).replace(/^zhs-/, '').toLowerCase()}`)) ?? null
      out.set(`${lang}|${s.id}`, { id: s.id, name: s.name, release: s.release, serie: s.serie, art, listed: !!own, booster: loose[0]?.idProduct ?? null })
    }
  }
  return out
}

/** loose boosters of a set that no name pairing gave a picture: [idProduct, url] for sealed-images.json */
export function boosterRows(index, images) {
  return [...index.values()].filter(s => s.art && !s.listed && s.booster && !images.has(s.booster)).map(s => [s.booster, s.art])
}

const inText = (name) => String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim()

/** The English sets a product's pack lines name ("two from Platinum", "2 Flashfire & 2 XY"), each as often as said. */
export function namedSets(lines, sets) {
  const names = sets.map(s => ({ s, key: inText(s.name) })).filter(x => x.key.length >= 2).sort((a, b) => b.key.length - a.key.length)
  const out = []
  for (const line of lines ?? []) {
    if (!/booster|\bpacks?\b/i.test(line) || /code card|sleeve|promo card pack/i.test(line)) continue
    let text = ` ${inText(line.replace(/pok[eé]mon tcg:?|trading card game:?/gi, ' '))} `
    for (const { s, key } of names) {
      for (let at = text.indexOf(` ${key} `); at >= 0; at = text.indexOf(` ${key} `)) {
        const said = /\b(\d+|one|two|three|four|five|six|eight|ten)\s+(?:from\s+)?(?:(?:the|x y|sm|xy)\s+)?$/.exec(text.slice(0, at + 1))?.[1]
        const n = Number(said) || { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10 }[said] || 1
        out.push({ set: s, count: n })
        text = `${text.slice(0, at)} | ${text.slice(at + key.length + 2)}`
      }
    }
  }
  return out
}

/**
 * The entry's pack rows with their pictures. facts: the product's TCGplayer text lines (English only); seen: the sets
 * whose boosters its photo shows. A row whose set Cardmarket already shows is left as it is.
 */
export function fillPacks(entry, { index, facts, seen }) {
  if (!entry.contents.some(c => c.kind === 'pack')) return entry
  const sets = [...index.entries()].filter(([k]) => k.startsWith(`${entry.lang}|`)).map(([, s]) => s)
  // the box's photo leads (owner, 2026-12-30: "match the box"); the text fills in when it names every set the photo
  // shows, or the photo shows none (a batch can hold other packs than the text says)
  const named = entry.lang === 'en' ? namedSets(facts, sets) : []
  const agrees = (seen ?? []).every(id => named.some(x => x.set.id === id))
  const known = (named.length && agrees
    ? named.flatMap(({ set, count }) => Array(Math.min(count, 9)).fill(set.art))
    : (seen ?? []).map(id => index.get(`${entry.lang}|${id}`)?.art)).filter(Boolean)
  return { ...entry, contents: entry.contents.map(c => {
    if (c.kind !== 'pack') return c
    const { images, ...row } = c
    const setId = row.setId ?? entry.setId
    const n = Math.min(row.count, 9)
    if (setId) {
      const own = sets.find(s => s.id === setId)
      return own?.art && !own.listed ? { ...row, images: Array(n).fill(own.art) } : row
    }
    const shown = known.splice(0, n)
    return { ...row, images: [...shown, ...Array(n - shown.length).fill(null)] }
  }) }
}
