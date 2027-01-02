// A stamp every card of a set carries is the set's own mark, not a print of its own: 30th Celebration's
// "30th-anniversary" logo, the McDonald's sets' McDonald's stamp. TCGdex lists it as a second printing
// (n and n+30th-anniversary) with the same Cardmarket product, so the app showed the whole set twice: as its
// cards and again as special prints (2026-10-24). Such stamped entries are dropped.
// Kept: editions ("1st Edition" is on every card of the old sets too, and is a printing of its own; except in
// the sets printed only in 1st Edition, below), and a
// stamp whose entries have another product or none (EX Delta Species' set logo, the player-rewards energies).
import { norm, nameKey, parseProduct } from './cm-match.mjs'

const VARIANTS = 12

// Sets printed only in 1st Edition, where TCGdex still lists an unlimited printing next to each 1st Edition
// one. There the 1st Edition entry is the card itself: it is dropped and the plain entry stands for it (it has
// the Cardmarket product; the app moves copies saved on the stamp to it, foldDroppedStamps). Sources, checked
// 2026-10-28: Japanese Pokémon Card ★VS, "only printed 1st edition" (elitefourum.com/t/vs-unlimited/10592,
// /t/pryces-lapras-vs-set-unlimited/16959); the one unlimited VS card, Pryce's Lapras, came in Information
// Pack Vol. 3, a promo outside the set.
// The LEGEND and XY ones (no cards in TCGdex yet, 2026-10-28: listed so they come out right when they arrive) are
// where TCGplayer's printings (tcgcsv.com prices, subTypeName) show 1st Edition on 54–100% of the cards and
// unlimited on 0–20%, against 44–89% in the sets that had both runs (XY1, XY5–7, ADV, PCG1–9), and the
// collectors' lists agree (elitefourum.com/t/japanese-xy-unlimited-cards/15689, /t/japanese-1st-edition-and-
// unlimited-sets/16856): XY2–4 and XY8–11 1st only, Double Crisis, PokéKyun and the 20th Anniversary pack 1st only,
// L1 1st only (L2/L3 unlimited "very hard to find", 3% on TCGplayer).
const FIRST_EDITION_ONLY = new Set(['VS1', 'L1a', 'L1b', 'L2', 'L3', 'XY2', 'XY3', 'XY4', 'CP1', 'CP2', 'CP3',
  'XY8a', 'XY8b', 'XY9', 'XY10', 'XY11a', 'XY11b', 'CP5', 'CP6'])
const EDITION = /^1st[- ]edition$/i

export function dropSetMarks(cards) {
  const bySet = new Map()
  for (const r of cards) { if (!bySet.has(r[1])) bySet.set(r[1], []); bySet.get(r[1]).push(r) }
  const dropped = {}
  for (const [setId, rows] of bySet) {
    if (!FIRST_EDITION_ONLY.has(String(setId).replace(/^ja-/, ''))) continue
    let n = 0
    for (const r of rows) {
      const out = []
      for (const v of r[VARIANTS]) {
        const [base, stamp] = v[0].split('+')
        if (!stamp || !EDITION.test(stamp)) { out.push(v); continue }
        n++
        const plain = r[VARIANTS].find(p => p[0] === base)
        if (!plain) out.push([base, v[1]]) // only the edition listed: it becomes the plain entry
        else if (plain[1] == null && v[1] != null) plain[1] = v[1]
      }
      r[VARIANTS] = out
    }
    if (n) dropped[`${setId} +1st-edition (1st Edition only)`] = n
  }
  for (const [setId, rows] of bySet) {
    const count = new Map()
    for (const r of rows) for (const stamp of new Set(r[VARIANTS].filter(v => v[0].includes('+')).map(v => v[0].split('+')[1])))
      count.set(stamp, (count.get(stamp) ?? 0) + 1)
    for (const [stamp, n] of count) {
      if (n < rows.length * 0.9 || /edition|shadowless/i.test(stamp)) continue
      // every entry with this stamp has its plain printing's product
      const entries = rows.flatMap(r => r[VARIANTS].filter(v => v[0].split('+')[1] === stamp).map(v => [r, v]))
      const same = entries.every(([r, v]) => v[1] != null && r[VARIANTS].some(p => p[0] === v[0].split('+')[0] && p[1] === v[1]))
      if (!same) continue
      for (const r of rows) r[VARIANTS] = r[VARIANTS].filter(v => v[0].split('+')[1] !== stamp)
      dropped[`${setId} +${stamp}`] = entries.length
    }
  }
  return dropped
}

// TCGdex gives some Gym 1st Edition prints another card's Cardmarket product: in Gym Heroes and Gym Challenge
// "Erika's Gloom" has the Erika trainer's, and a number's second card (#100 Erika, #27 Lt. Surge's Electabuzz)
// has the first one's. A product two cards of a set claim stays with the card whose name (and attacks) it has,
// the lowest number first; each other card gets the unclaimed product of its own name and attacks, or none
// when that isn't one product per card. Only the Gym sets: elsewhere the unlimited print has the same id.
const GYM = /^gym[12]$/
const PLAIN_EDITION = /^[nh]\+1st[- ]edition$/i

/** @returns how many 1st Edition entries changed, by set */
export function fixEditionIds(cards, fields, products) {
  const F = Object.fromEntries(fields.map((k, i) => [k, i]))
  const P = Object.fromEntries(products.fields.map((k, i) => [k, i]))
  const byId = new Map(products.rows.map(r => [r[P.idProduct], { id: r[P.idProduct], exp: r[P.idExpansion], ...parseProduct(r[P.name]) }]))
  const moves = (r) => [...(r[F.abilities] ?? []), ...(r[F.attacks] ?? [])].map(norm).join('|')
  const fits = (r, p) => p.base === nameKey(r[F.name]) && (!p.moves.length || p.moves.join('|') === moves(r))
  const bySet = new Map()
  for (const r of cards) if (GYM.test(r[F.setId])) { if (!bySet.has(r[F.setId])) bySet.set(r[F.setId], []); bySet.get(r[F.setId]).push(r) }
  const fixed = {}
  for (const [setId, rows] of bySet) {
    rows.sort((a, b) => parseInt(a[F.localId], 10) - parseInt(b[F.localId], 10))
    const claims = new Map() // idProduct → the cards that have it, by number
    for (const r of rows) for (const id of new Set(r[F.variants].map(v => v[1]).filter(Boolean))) claims.set(id, [...(claims.get(id) ?? []), r])
    const wrong = []
    for (const [id, rs] of claims) {
      const p = byId.get(id)
      if (rs.length < 2 || !p) continue
      const owner = rs.find(r => fits(r, p))
      if (!owner) continue
      for (const r of rs) if (r !== owner) for (const v of r[F.variants]) if (v[1] === id && PLAIN_EDITION.test(v[0])) wrong.push([r, v, p.exp])
    }
    const groups = new Map()
    for (const w of wrong) {
      const key = w[2] + '|' + nameKey(w[0][F.name]) + '|' + moves(w[0])
      groups.set(key, [...(groups.get(key) ?? []), w])
    }
    for (const group of groups.values()) {
      const [r, , exp] = group[0]
      const free = [...byId.values()].filter(p => p.exp === exp && !claims.has(p.id) && fits(r, p)).sort((a, b) => a.id - b.id)
      group.sort((a, b) => parseInt(a[0][F.localId], 10) - parseInt(b[0][F.localId], 10))
      group.forEach(([, v], i) => { v[1] = free.length === group.length ? free[i].id : null })
    }
    if (wrong.length) fixed[setId] = wrong.length
  }
  return fixed
}
