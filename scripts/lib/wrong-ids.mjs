// Cardmarket ids TCGdex gives to the wrong card (English). TCGdex links by number, and some of its lists were
// shifted or copied: EX Team Magma vs Team Aqua 1-89 carry ids 200 too low, which are EX Sandstorm's products; a
// trainer kit's second deck has the first deck's ids (Lucario -> Manaphy's, Gyarados -> Raichu's, Excadrill ->
// Zoroark's, Alolan Raichu -> Lycanroc's); and where a set has several cards of one name (the e-Card holos H01-H32,
// HGSS Primes, Neo Genesis' Feraligatr) two cards share one product or have each other's.
//
// A link is wrong when the product isn't the card (another name, or the same name without one attack in common)
// AND it is exactly another card of the catalog (of the same set, when only the attacks differ: TCGdex's own attack
// text has mistakes too). A name we can't place ("Delicious Onigiri" for Tasty Rice Ball) proves nothing: that link
// stays. A wrong link is replaced by the product with the card's own name and attacks in the set's expansion, when
// there is one per card, or the one at its place in the expansion's number order; else it goes, because no price
// beats a wrong price. Every printing that shared the wrong id moves with it (reverse holo, 1st Edition). Repaired
// ids are written like TCGdex's own, without a mark. Checked against the numbers in Cardmarket's product URLs:
// docs/dev/relay.md "Cardmarket ids" in the app's repo.
//
// Below: trainer kits TCGdex has no ids for at all (fillKitIds).
import { norm, pairProducts, cardTier } from './cm-match.mjs'

const ENERGY = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', C: 'Colorless', Y: 'Fairy' }
// a bracket that belongs to the name: "Gengar [GL] Lv.65 [Confuse Ray | …]", "Alakazam [4]", "Ho-Oh LEGEND [Top]"
const HALF = /^(top|bottom|left|right)$/i
const TAG = /^(g|gl|fb|c|4|m|f|special|[a-z!?])$/i
// Cardmarket writes a rule mark or a set code as if it were an attack ("Bulbasaur [Leech Seed | MEP]")
const NOT_A_MOVE = /^(prism|top|bottom|xy|sm|sv|mep|151|intro pack|ss|e card)$/
// Arceus' products name their type first: "Arceus Lv.100 [Water | Fastwave]"
const TYPE = new Set(Object.values(ENERGY).map(x => x.toLowerCase()))
const TRAIT = /^\s*([αωθδΔΩ]\s|\{?title\}?:?$)/i

/** a name as one word: no level, "E4" for Cardmarket's [4], ★ for a Gold Star */
export const cardName = (s) => norm(String(s ?? '')
  .replace(/\[([A-Z])\](?=.*\bEnergy\b)/g, (m, x) => ENERGY[x] ?? m)
  .replace(/^Basic (?=\w+ Energy$)/, '').replace(/\bProf\. /g, 'Professor ')
  .replace(/\[4\]/g, 'E4').replace(/♀/g, ' F').replace(/♂/g, ' M').replace(/☆|\bGold Star\b/gi, '★')
  .replace(/\bLv\.?\s*\d+\b/gi, '').replace(/\bDelta Species\b/gi, '')).replace(/\s+/g, '')
const moveKey = (s) => norm(s).replace(/\s+/g, '')

/** "Absol [G] Lv.59 [Feint Attack | Doom News]" → { name: 'absolg', moves: ['feintattack', 'doomnews'], half } */
export function readProduct(name) {
  let rest = String(name), moves = [], half = null
  const m = rest.match(/^(.+?)\s*\[([^[\]]*)\]\s*$/)
  if (m && HALF.test(m[2])) { half = m[2].toLowerCase(); rest = m[1] }
  else if (m && !TAG.test(m[2])) { half = /\|\s*(top|bottom)\s*$/i.exec(m[2])?.[1].toLowerCase() ?? null; moves = m[2].split('|').map(norm).filter(x => x && !NOT_A_MOVE.test(x)).map(moveKey); rest = m[1] }
  return { name: cardName(rest), moves, half }
}

/** edit distance of two short words, up to `max` */
function near(a, b, max) {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > max) return false
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length] <= max
}
const sameMove = (a, b) => near(a, b, a.length >= 7 && b.length >= 7 ? 2 : 0)
const alike = (a, b) => a === b || a.includes(b) || b.includes(a) || (Math.min(a.length, b.length) >= 8 && near(a, b, 2))
/** how well a product is a card: 2 the same name and every attack, 1 plausible, 0 not this card */
export function fit(card, p) {
  const name = card.name === p.name
  if (!card.moves.length || !p.moves.length) return name ? (card.moves.length === p.moves.length ? 2 : 1) : alike(card.name, p.name) ? 1 : 0
  let moves = p.moves.filter(x => !TYPE.has(x) || card.moves.includes(x))
  if (!moves.length) moves = p.moves
  const shared = moves.filter(x => card.moves.some(y => sameMove(x, y))).length
  if (name && shared === moves.length && shared >= card.moves.length - card.traits) return 2
  if (!shared) return 0
  return alike(card.name, p.name) || shared === moves.length ? 1 : 0
}

const PLAIN = /^[nhrxp]$/
const EDITION = /^[nhr]\+(1st[- ]edition|shadowless)$/i
const byNumber = (a, b) => parseInt(a, 10) - parseInt(b, 10) || String(a).localeCompare(String(b))

function reader(fields, products) {
  const F = Object.fromEntries(fields.map((k, i) => [k, i]))
  const P = Object.fromEntries(products.fields.map((k, i) => [k, i]))
  const list = []
  for (const r of products.rows) if (r[P.idCategory] === 51) list.push({ id: r[P.idProduct], exp: r[P.idExpansion], title: r[P.name], ...readProduct(String(r[P.name]).replace(/ #\d+$/, '')) })
  const card = (r) => {
    const abilities = r[F.abilities] ?? []
    return { name: cardName(r[F.name]), moves: [...abilities, ...(r[F.attacks] ?? [])].map(moveKey).filter(Boolean), traits: abilities.filter(a => TRAIT.test(a)).length }
  }
  return { F, list, card }
}

// a holo of the e-Card subsets (H11 Houndoom) and its plain twin (15) have the same attacks: the holo is the dear one
const tierOf = (rarity, localId) => (/^H\d+$/.test(localId) ? 2 : cardTier(rarity, localId))

const deck = (setId, ids) => Object.fromEntries(ids.map((id, i) => [`${setId}-${i + 1}`, id]))
/**
 * Ids no rule above can tell: several cards of one name and attacks whose products are not in number order, or a
 * set's prints the wrong way round. Read off the numbers in Cardmarket's product URLs ("Totodile-V1-TK4blue-1",
 * "Lillipup-TK51E", "Hau-V3-TK10A19", "Milotic-Lv49-V1-SV70", "Oshawott-V1" like its set's other normal prints)
 * in ciac-api's saved listings, 2026-12-30.
 * card id → the id of its plain printings, or one per variant code
 */
export const KNOWN_IDS = {
  ...deck('tk-hs-g', [279155, 279130, 279148, 279142, 279144, 279145, 279147, 279146, 279126, 279136, 279135, 279137, 279138, 279139, 279134,
    279133, 279128, 279127, 279129, 279132, 279131, 279140, 279141, 279151, 279150, 279152, 279153, 279154, 279149, 279143]),
  ...deck('tk-bw-e', [280123, 280098, 280116, 280110, 280112, 280113, 280115, 280114, 280094, 280104, 280103, 280105, 280106, 280107, 280102,
    280101, 280096, 280095, 280097, 280100, 280099, 280108, 280109, 280119, 280118, 280120, 280121, 280122, 280117, 280111]),
  'tk-sm-r-19': 297282, 'tk-sm-r-21': 297288, 'tk-sm-r-23': 297283, 'tk-sm-r-25': 297289,
  '2021swsh-21': { n: 538978, h: 538983 },
  'pl3-70': { n: 278761, r: 278761 }, // 882910 is V2-SV000, the pre-release print
}

/**
 * Repairs English rows in place.
 * @param opts { price(idProduct) a recent price: pairs a card and its rarer twin (pairProducts),
 *               other(cardId) the card's price elsewhere (TCGplayer), for swapTwins }
 * @returns { sets: { setId: { fixed, dropped } }, dropped: ['id name -> product name'], unsure: [same],
 *            swapped: { setId: pairs } }
 *   (links, not printings; unsure: the product looks wrong but is no card we know, so the link stayed)
 */
export function fixWrongIds(rows, fields, products, { price = null, other = null } = {}) {
  const { F, list, card } = reader(fields, products)
  const byId = new Map(list.map(p => [p.id, p]))
  const byExp = new Map()
  for (const p of list) { if (!byExp.has(p.exp)) byExp.set(p.exp, []); byExp.get(p.exp).push(p) }
  const cards = new Map(rows.map(r => [r, card(r)]))
  // the known ids first, so the rules below see them as taken; never onto a product that isn't the card
  for (const [r, c] of cards) {
    const known = KNOWN_IDS[r[F.id]]
    if (!known) continue
    for (const v of r[F.variants]) {
      const id = PLAIN.test(v[0]) ? known[v[0]] ?? (typeof known === 'number' ? known : null) : null
      const p = id && byId.get(id)
      if (p && fit(c, p)) { v[1] = id; v.length = 2 }
    }
  }
  const named = new Map() // name -> its rows
  for (const [r, c] of cards) { if (!named.has(c.name)) named.set(c.name, []); named.get(c.name).push(r) }
  /** is the product exactly another card (of this set)? */
  const owned = (p, not, setId = null) => (named.get(p.name) ?? []).some(r => r !== not && (!setId || r[F.setId] === setId) && fit(cards.get(r), p) === 2)
  const own = (v) => v[1] && v[2] !== 'm' // a match is made afresh after this (cm-match.mjs)
  const isMain = (v) => PLAIN.test(v[0]) || EDITION.test(v[0])
  const mainId = (r) => r[F.variants].find(v => own(v) && PLAIN.test(v[0]))?.[1] ?? null
  const keyOf = (r) => { const c = cards.get(r); return c.name + '|' + [...c.moves].sort().join('|') }

  const bySet = new Map()
  for (const r of rows) { if (!bySet.has(r[F.setId])) bySet.set(r[F.setId], []); bySet.get(r[F.setId]).push(r) }
  const wrong = [] // { r, id, p }
  const unsure = []
  const holders = new Map() // product -> the right cards that have it
  const claim = (id, r) => { if (!holders.has(id)) holders.set(id, new Set()); holders.get(id).add(r) }
  const homes = new Map()
  for (const [setId, cs] of bySet) {
    // the set's expansion: of those its ids point at, the one that holds most of its cards
    const exps = new Set(cs.map(r => byId.get(mainId(r))?.exp).filter(Boolean))
    const holds = (e) => cs.filter(r => byExp.get(e).some(p => fit(cards.get(r), p) === 2)).length
    const home = exps.size > 1 ? [...exps].map(e => [e, holds(e)]).sort((a, b) => b[1] - a[1])[0][0] : [...exps][0]
    homes.set(setId, home)
    for (const r of cs) {
      const c = cards.get(r)
      for (const id of new Set(r[F.variants].filter(own).map(v => v[1]))) {
        const p = byId.get(id)
        if (!p) continue
        const f = fit(c, p)
        const main = r[F.variants].some(v => v[1] === id && isMain(v))
        const better = () => (byExp.get(main ? home : p.exp) ?? []).some(q => fit(c, q) === 2)
        let bad
        if (f === 2) bad = false
        // plausible, but exactly another card (one of this set, while its own product exists, when only attacks differ)
        else if (f === 1) bad = c.name === p.name ? owned(p, r, setId) && better() : owned(p, r) && (byExp.get(main ? home : p.exp) ?? []).some(q => q.name === c.name && fit(c, q))
        else if (c.name === p.name) bad = owned(p, r, setId) || better()
        else bad = owned(p, r) || (main && p.exp !== home && better())
        if (bad) wrong.push({ r, id, p, main })
        else { claim(id, r); if (!f) unsure.push(`${r[F.id]} ${r[F.name]} -> ${p.title}`) }
      }
    }
  }

  const sets = {}, dropped = [], touched = new Set()
  const count = (w, what) => { const s = sets[w.r[F.setId]] ??= { fixed: 0, dropped: 0 }; s[what]++ }
  const give = (w, id) => {
    touched.add(w.r)
    for (const v of w.r[F.variants]) if (v[1] === w.id && v[2] !== 'm') v[1] = id
    if (id) { count(w, 'fixed'); claim(id, w.r) } else { count(w, 'dropped'); dropped.push(`${w.r[F.id]} ${w.r[F.name]} -> ${w.p.title}`) }
  }
  for (const [setId, cs] of bySet) {
    const home = homes.get(setId)
    // several cards of one name and attacks, two on one product: all of them are paired anew
    const same = new Map()
    for (const r of cs) same.set(keyOf(r), [...(same.get(keyOf(r)) ?? []), r])
    const mine = wrong.filter(w => w.r[F.setId] === setId)
    for (const rs of same.values()) {
      // a promo or a second entry for a number ("74a") says nothing about which of two prints it is
      if (rs.length < 2 || rs.some(r => tierOf(r[F.rarity], r[F.localId]) == null)) continue
      const kept = rs.filter(r => mainId(r) && !mine.some(w => w.r === r && w.main))
      const shared = kept.some(r => kept.some(o => o !== r && mainId(o) === mainId(r)))
      if (kept.length && (shared || cards.get(rs[0]).moves.length && kept.length < rs.length && rs.some(r => mine.some(w => w.r === r && w.main)))) {
        for (const r of kept) { const id = mainId(r), p = byId.get(id); if (p?.exp === home) { holders.get(id)?.delete(r); mine.push({ r, id, p, main: true, was: true }) } }
      }
    }
    if (!mine.length) continue
    const groups = new Map()
    for (const w of mine) {
      const key = `${w.main ? home : w.p.exp}|${w.main ? '' : w.r[F.id]}|${keyOf(w.r)}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(w)
    }
    const later = []
    const free = (w) => {
      const c = cards.get(w.r)
      const open = (byExp.get(w.main ? home : w.p.exp) ?? []).filter(p => p.name === c.name && ![...(holders.get(p.id) ?? [])].some(r => r !== w.r))
      const exact = open.filter(p => fit(c, p) === 2 || (p.half && fit(c, p))) // a LEGEND's two halves
      // Cardmarket leaves some abilities out ("Ampharos [Lightning Crush]"): then the one no other card fits
      return exact.length ? exact : open.filter(p => fit(c, p) === 1 && !owned(p, w.r))
    }
    for (const ws of groups.values()) {
      // the same card without any id (Gyarados 20 beside 30) takes its share
      const bare = ws[0].main ? cs.filter(r => !r[F.variants].some(own) && keyOf(r) === keyOf(ws[0].r)) : []
      const all = [...ws.map(w => w.r), ...bare]
      let ps = free(ws[0]).filter(p => ws[0].main || !holders.get(p.id)?.size)
      // one of them is already another printing's of the card (Snivy's holo)
      if (ps.length > all.length) ps = ps.filter(p => !holders.get(p.id)?.size)
      // "Darkness Energy [Special]" on both Darkness Energies: only a neighbour's id can tell them apart
      const loose = !cards.get(ws[0].r).moves.length && ws.some(w => w.was) && ws.every(w => fit(cards.get(w.r), w.p) < 2)
      if (loose || ps.length !== all.length) { later.push(...ws); continue }
      all.sort((a, b) => byNumber(a[F.localId], b[F.localId]))
      const paired = pairProducts(all, ps, { tier: r => tierOf(r[F.rarity], r[F.localId]), price })
      for (const w of ws) {
        const id = paired[all.indexOf(w.r)].id
        if (id === w.id) claim(id, w.r)
        else give(w, id)
      }
    }
    // more products than cards (a later reprint): the one whose id sits at the card's number, counted from a neighbour
    const place = (w) => {
      const n = Number(w.r[F.localId])
      if (!w.main || !Number.isFinite(n)) return null
      const at = (p) => cs.filter(r => { const d = n - Number(r[F.localId]); const id = mainId(r); return d && Math.abs(d) <= 3 && holders.get(id)?.has(r) && p.id === id + d }).length
      const ps = free(w).map(p => [p.id, at(p)]).filter(x => x[1]).sort((a, b) => b[1] - a[1])
      return ps.length && ps[0][1] > (ps[1]?.[1] ?? 0) ? ps[0][0] : null
    }
    for (let again = true; again;) {
      again = false
      for (const w of [...later]) {
        const id = place(w)
        if (!id) continue
        if (id === w.id) claim(id, w.r); else give(w, id)
        later.splice(later.indexOf(w), 1)
        again = true
      }
    }
    for (const w of later) { if (w.was) claim(w.id, w.r); else give(w, null) }
  }
  const swapped = swapTwins([...bySet.values()], touched, { F, keyOf, own, price, other })
  return { sets, dropped, unsure, swapped }
}

/**
 * A subset card and its plain twin (Aquapolis H10 and 12 Exeggutor, Call of Legends SL1 and 2 Deoxys) have one name
 * and the same attacks, so neither link looks wrong, yet TCGdex has whole sets of them the wrong way round: the
 * plain Exeggutor had the holo's 141 EUR and the holo the plain one's 4 EUR. A set's pairs are swapped when
 * TCGplayer's prices say the opposite of Cardmarket's in 4 of 5 of them (5 pairs at least); one pair alone is
 * noise. The pairs above (`touched`) are already right.
 */
function swapTwins(sets, touched, { F, keyOf, own, price, other }) {
  const swapped = {}
  if (!price || !other) return swapped
  const main = (r) => r[F.variants].find(v => own(v) && PLAIN.test(v[0]))?.[1] ?? null
  for (const cs of sets) {
    const groups = new Map()
    for (const r of cs) if (main(r)) groups.set(keyOf(r), [...(groups.get(keyOf(r)) ?? []), r])
    const pairs = []
    for (const rs of groups.values()) {
      const sub = rs.filter(r => /^[A-Z]+\d+$/.test(r[F.localId])), plain = rs.filter(r => /^\d+$/.test(r[F.localId]))
      if (rs.length === 2 && sub.length === 1 && plain.length === 1 && main(sub[0]) !== main(plain[0]) && !rs.some(r => touched.has(r))) pairs.push([sub[0], plain[0]])
    }
    let same = 0, opposite = 0
    for (const [a, b] of pairs) {
      const x = [price(main(a)), price(main(b)), other(a[F.id]), other(b[F.id])]
      if (x.some(v => !(v > 0))) continue
      if ((x[0] > x[1]) === (x[2] > x[3])) same++; else opposite++
    }
    if (opposite < 5 || opposite < (same + opposite) * 0.8) continue
    for (const [a, b] of pairs) {
      const x = main(a), y = main(b)
      for (const [r, from, to] of [[a, x, y], [b, y, x]]) for (const v of r[F.variants]) if (own(v) && v[1] === from) v[1] = to
    }
    swapped[cs[0][F.setId]] = pairs.length
  }
  return swapped
}

/**
 * Trainer kits TCGdex lists without ids (XY). Cardmarket files both decks of a kit under one expansion. It is a
 * kit's when it holds exactly the decks' cards: the same names, each as often. Its products are then in number
 * order, the decks side by side (Spoink N1, Fletchling S1, Gourgeist N2, Fairy Energy S2…), which the names
 * only one deck has must show; names in both decks (Potion, Switch) are paired by that order.
 * @param release setId → date (a kit's decks came out on one day)
 * @returns { setId: cards filled }
 */
export function fillKitIds(rows, fields, products, release = () => null) {
  const { F, list, card } = reader(fields, products)
  const kits = new Map()
  for (const r of rows) {
    const m = /^(tk-[a-z]+)-/.exec(r[F.setId])
    if (!m) continue
    const key = `${m[1]} ${release(r[F.setId])}`
    if (!kits.has(key)) kits.set(key, [])
    kits.get(key).push(r)
  }
  const byExp = new Map()
  for (const p of list) if (!/^Online Code Card/i.test(p.title)) { if (!byExp.has(p.exp)) byExp.set(p.exp, []); byExp.get(p.exp).push(p) }
  const count = (xs, name) => { const m = new Map(); for (const x of xs) { const n = name(x); if (!m.has(n)) m.set(n, []); m.get(n).push(x) } return m }
  const filled = {}
  for (const all of kits.values()) {
    if (all.some(r => r[F.variants].some(v => v[1] && v[2] !== 'm'))) continue // TCGdex knows it
    // two kits can share a day (Bisharp/Wigglytuff…): every pair of decks is tried
    const decks = [...new Set(all.map(r => r[F.setId]))]
    for (let i = 0; i < decks.length; i++) for (let j = i + 1; j < decks.length; j++) {
      const cs = all.filter(r => r[F.setId] === decks[i] || r[F.setId] === decks[j])
      const names = count(cs, r => card(r).name)
      const hits = [...byExp].filter(([, ps]) => ps.length === cs.length)
        .map(([, ps]) => count(ps, p => p.name))
        .filter(m => m.size === names.size && [...names].every(([n, rs]) => m.get(n)?.length === rs.length))
      if (hits.length !== 1) continue
      const ids = (n) => [...hits[0].get(n)].sort((a, b) => a.id - b.id)
      for (const rs of names.values()) rs.sort((a, b) => byNumber(a[F.localId], b[F.localId]))
      // the names only one deck has, by product id: their numbers must never step back by more than one
      const order = [...names].filter(([, rs]) => new Set(rs.map(r => r[F.setId])).size === 1)
        .flatMap(([n, rs]) => ids(n).map((p, k) => [parseInt(rs[k][F.localId], 10), p.id])).sort((a, b) => a[1] - b[1])
      if (order.length < 5 || order.some(([n], k) => k && n < order[k - 1][0] - 1)) continue
      for (const [n, rs] of names) {
        const ps = ids(n)
        // one number in both decks: which is which can't be told
        if (rs.some((r, k) => k && r[F.localId] === rs[k - 1][F.localId])) continue
        rs.forEach((r, k) => {
          for (const v of r[F.variants]) if (PLAIN.test(v[0])) { v[1] = ps[k].id; v.length = 2 }
          filled[r[F.setId]] = (filled[r[F.setId]] ?? 0) + 1
        })
      }
    }
  }
  return filled
}
