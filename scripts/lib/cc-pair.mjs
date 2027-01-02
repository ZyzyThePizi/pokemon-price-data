// Which CardCorpus set and card is one of ours (card-data rule 6), shared by build-card-text.mjs and build-card-links.mjs.
// Pure functions; the rules themselves are written down in lib/card-text.mjs.
import { codesOf, num, pairByNumber } from './card-text.mjs'

export const CATALOG = { en: 'english', ja: 'japanese', zhs: 'zh-hans', zht: 'zh-hant' }

/**
 * Adds one language's cards to `wanted`: source set id → { released, direct: Map(their card number → [our cards]),
 * raw: Map(our card id → their number as the pointer spells it), ours: Map(our set id → { all, rest }), langs }.
 * `sets` = CardCorpus's set list of the catalog, `pointers` = ids/tcgdex's cards of this language,
 * `products` = ids/tcgplayer's cards. → Map(our set id → its cards)
 */
export function addSources(wanted, { lang, cards, sets, pointers: own_, products }) {
  const catalog = CATALOG[lang]
  const released = new Map(sets.map(s => [s.id, s.released?.date ?? null]))
  const src = (id) => { if (!wanted.has(id)) wanted.set(id, { released: released.get(id) ?? null, direct: new Map(), raw: new Map(), ours: new Map(), langs: new Set() }); const w = wanted.get(id); w.langs.add(lang); return w }
  const byCode = new Map()
  for (const s of sets) { const k = String(s.code || s.id.split('/')[1]).toLowerCase(); byCode.set(k, [...(byCode.get(k) ?? []), s.id]) }
  const pointers = new Map(Object.entries(own_ ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  const bySet = new Map()
  for (const c of cards) bySet.set(c.setId, [...(bySet.get(c.setId) ?? []), c])
  for (const [setId, list] of bySet) {
    const near = new Map() // the source sets its paired cards are in: where the others are looked for by number
    const rest = []
    for (const c of list) {
      const product = /tcgplayer\.com\/product\/(\d+)_/.exec(c.image ?? '')?.[1]
      // the Simplified catalog is built from the same source (build-zhs-catalog.mjs): the same set and number
      const own = lang === 'zhs' ? byCode.get(codesOf(setId)[0]) : null
      const p = own?.length === 1 ? { set: own[0], id: c.localId } : pointers.get(c.id.replace(/^ja-/, '').toLowerCase()) ?? (product && products[product])
      const to = p?.set?.startsWith(`${catalog}/`) ? { set: p.set, id: p.$kind === 'variant' ? p.card : p.id } : null
      if (!to) { rest.push(c); continue }
      const d = src(to.set).direct; d.set(num(to.id), [...(d.get(num(to.id)) ?? []), c]); src(to.set).raw.set(c.id, String(to.id))
      near.set(to.set, (near.get(to.set) ?? 0) + 1)
    }
    if (!rest.length) continue
    for (const id of new Set([...near.keys(), ...codesOf(setId).flatMap(k => byCode.get(k) ?? [])])) src(id).ours.set(setId, { all: list, rest })
  }
  return bySet
}

/** One source set's entries against what `wanted` holds for it → [[our card, entry]], by number first, then by
 *  pointer (a later pair of one card wins). */
export function pairEntries(w, entries) {
  const out = []
  for (const { all, rest } of w.ours.values()) for (const [cardId, e] of pairByNumber(all, entries)) { const c = rest.find(x => x.id === cardId); if (c) out.push([c, e]) }
  // one file can hold '004' and a subset's '4': the pointer's own spelling first
  const spelled = new Set(entries.map(e => String(e.id)))
  for (const e of entries) for (const c of w.direct.get(num(e.id)) ?? []) if (w.raw.get(c.id) === String(e.id) || !spelled.has(w.raw.get(c.id))) out.push([c, e])
  return out
}
