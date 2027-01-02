// Cardmarket products for the Simplified Chinese cards CardCorpus lists none for, from Cardmarket's public product
// list (productCatalog/products_singles_6.json: name and expansion, no number, no language).
// The expansion of a set is read off its sealed products ("CBB7C: Gem Pack Vol. 7 Booster", "… Simplified Chinese
// …"; checked 2026-12-14). No Simplified expansion there for CS4DaC, CS2DaC, CSVSC (only Japanese ones).
// Inside an expansion a card and a product are paired by English name; several of one name go in card-number order
// against product-id order, only when there are exactly as many free products as cards. On the 10,073 prints
// CardCorpus had paired itself this rule gave the same product for 99.4%.
export const EXPANSIONS = {
  6168: ['CSVL1C'], 6328: ['SV-P'], 6329: ['S-P'], 6330: ['SM-P'], 6514: ['30th-P'],
  6925: ['CBB7C'], 6928: ['CSV10.5C'], 6929: ['CSV10.6C'],
  6335: ['CSVH1C', 'CSVH1aC', 'CSVH1pC'], 6334: ['CSVH2C', 'CSVH2aC', 'CSVH2pC'], 6309: ['CSVH3C', 'CSVH3aC', 'CSVH3pC'],
  6543: ['CSVH4C', 'CSVH4aC', 'CSVH4eC', 'CSVH4pC'], 6634: ['CSVH5C', 'CSVH5aC', 'CSVH5eC', 'CSVH5pC'],
  6922: ['CSVH6C', 'CSVH6aC', 'CSVH6eC', 'CSVH6pC'],
  6311: ['CSVE1C', 'CSVE1pC'], 6310: ['CSVE2C', 'CSVE2pC'], 6442: ['CSVM1aC', 'CSVM1bC', 'CSVM1cC'], 6635: ['CSVM2aC'],
  6549: [...'abcdefghijklmnopq'].map(x => `CSMP${x}C`),
}

/** "Pikachu ex [Thunder Shock]" → "pikachuex" */
export const normName = (s) => String(s ?? '').replace(/\[.*$/, '').replace(/\(.*?\)/g, '').replace(/♀/g, 'F').replace(/♂/g, 'M')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Card rows as cards-zhs.json has them: [1] set id, [2] number, [12] prints as [code, product], [18] English name. */
export const hasProduct = (row) => row[12].some(v => v[1])

/** The product goes to the card's plain prints (normal and reverse share it), else to its one stamped or special print. */
function give(row, product) {
  const plain = row[12].some(v => !/[:+]/.test(v[0]))
  row[12] = row[12].map(([code, p], i) => [code, (plain ? !/[:+]/.test(code) : i === 0) ? product : p])
}

/** Fills rows with no product at all (in place) and returns how many. `products`: [{ idProduct, name, idExpansion }]. */
export function pairByName(rows, products) {
  const taken = new Set(rows.flatMap(r => r[12].map(v => v[1])).filter(Boolean))
  const free = new Map() // expansion → name → product ids, oldest first
  for (const p of [...products].sort((a, b) => a.idProduct - b.idProduct)) {
    if (!EXPANSIONS[p.idExpansion] || taken.has(p.idProduct)) continue
    const names = free.get(p.idExpansion) ?? free.set(p.idExpansion, new Map()).get(p.idExpansion)
    const k = normName(p.name)
    names.set(k, [...(names.get(k) ?? []), p.idProduct])
  }
  let paired = 0
  for (const [expansion, codes] of Object.entries(EXPANSIONS)) {
    const names = free.get(Number(expansion))
    if (!names) continue
    const order = new Map(codes.map((c, i) => [`zhs-${c}`, i]))
    const cards = rows.filter(r => order.has(r[1]) && !hasProduct(r))
      .sort((a, b) => order.get(a[1]) - order.get(b[1]) || String(a[2]).localeCompare(String(b[2]), 'en', { numeric: true }))
    const groups = new Map()
    for (const r of cards) { const k = normName(r[18]); if (k) groups.set(k, [...(groups.get(k) ?? []), r]) }
    for (const [k, group] of groups) {
      const ids = names.get(k)
      if (ids?.length !== group.length) continue
      group.forEach((r, i) => give(r, ids[i]))
      paired += group.length
    }
  }
  return paired
}

// A product's Cardmarket URL ends in set code + card number ("Venusaur-ex-V1-CSVL1C001"): that beats the name order
// and the source's own link. zhs-slugs.json (product id → URL slug) is a snapshot of the Cardmarket listings the
// app's server holds (2026-12-23); a product it lacks changes nothing.
const flat = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '')

/** The code + number forms a Cardmarket URL may use for one card. */
function urlKeys(code, number) {
  const c = flat(code), n = flat(number), keys = [c + n]
  if (/-P$/.test(code)) keys.push(c.slice(0, -1) + 'PCS' + n) // SV-P 001 → SV-PCS001
  const deck = code.match(/^(CSV[MH]\d|CSMP)([a-z])C$/) // CSVM1aC → CSVM1Ca, CSMPiC → CSMPCi
  if (deck) keys.push(flat(deck[1] + 'C' + deck[2]) + n)
  return keys
}

/** Moves a card to the one product with its name and its number in the URL. Changes rows in place; returns
 *  { moved, filled, dropped }. `slugs`: { idProduct: "Name-V1-CODE001" }. */
export function pairByNumber(rows, slugs) {
  const index = new Map() // name + code + number → product ids
  for (const [id, slug] of Object.entries(slugs)) {
    const words = slug.split('-')
    for (let i = 1; i < words.length; i++) { // the name ends somewhere before the code ("…-SV-PCS001", "…-30th-P001")
      const k = normName(words.slice(0, i).filter(w => !/^V\d+$/.test(w)).join(' ')) + '|' + flat(words.slice(i).join(''))
      const version = words.find(w => /^V\d+$/.test(w))
      // Gem Packs print one URL number for seven cards, the version telling them apart: -V3-CBB7C01 is card 0103
      for (const key of /\|CBB\d+C\d\d$/.test(k) && version ? [k + version.slice(1).padStart(2, '0')] : [k]) {
        index.set(key, new Set([...(index.get(key) ?? []), Number(id)]))
      }
    }
  }
  const count = { moved: 0, filled: 0, dropped: 0 }, claimed = new Set(), wrong = []
  for (const [expansion, codes] of Object.entries(EXPANSIONS)) {
    for (const r of rows) {
      const code = codes.find(c => r[1] === `zhs-${c}`)
      const name = code && normName(r[18])
      if (!name) continue
      const ids = [...new Set(urlKeys(code, r[2]).flatMap(k => [...(index.get(`${name}|${k}`) ?? [])]))]
      if (!ids.length) { wrong.push(r); continue }
      const main = (r[12].find(v => !/[:+]/.test(v[0])) ?? r[12][0])?.[1] ?? null
      if (ids.includes(main)) { claimed.add(main); continue }
      if (ids.length > 1) continue // several versions: which print is which isn't in the URL
      if (main == null) { if (hasProduct(r)) continue; give(r, ids[0]); count.filled++ }
      else { r[12] = r[12].map(([c, p]) => [c, p === main ? ids[0] : p]); count.moved++ }
      claimed.add(ids[0])
    }
  }
  // a card with no URL of its own number may not keep a product that now belongs to another card
  for (const r of wrong) {
    if (!r[12].some(v => claimed.has(v[1]))) continue
    r[12] = r[12].map(([c, p]) => [c, claimed.has(p) ? null : p]); count.dropped++
  }
  return count
}
