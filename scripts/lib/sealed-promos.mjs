// Which card a sealed product's promo is (scripts/lib/sealed-contents.mjs). Pure: no network.
//
// A name is linked only when one card is left after the rules below; an unsure name stays without a card.
//   1. a promo number in the text ("XY25", "SM Promo 65") names the card
//   2. an Elite Trainer Box of Scarlet & Violet or later: the promo that also exists with the Pokémon Center stamp
//   3. a blister named after its Pokémon ("Evolving Skies: Eevee 1-Pack Blister"): the era's promos of that name
//      are given to the era's sets in release order, only when there are as many of one as of the other
//      (else the one numbered next to that set's other blister promos)
//   4. else the only card of that name made around the product (Cardmarket ids grow with time): a promo, or a set's
//      card whose cosmos holo is a product of its own
// Promos of the prerelease packs (stamped with the set's logo) belong to Build & Battle boxes only.
import { nameKey } from './cm-match.mjs'

/** the promo set of each era, by the catalog's series */
export const PROMO_SET = { np: 'np', ex: 'np', dp: 'dpp', pl: 'dpp', hgss: 'hgssp', bw: 'bwp', xy: 'xyp', sm: 'smp', swsh: 'swshp', sv: 'svp', me: 'mep' }
const BULK = 296000 // Cardmarket gave everything older an id at once: those ids say nothing about time
// promo id - box id, measured on pkmjson's pairs outside the blisters: all between -20 and +22,500; a reprint is older
const TIERS = [[-300, 300], [-600, 25000], [-50000, 50000]]

/** Sets whose Tech Sticker Collections and First Partners pins hold the set's own card as a cosmos holo, checked
 *  (me02.5: TCGplayer and Cardmarket list 020, 123, 008, 029 and 041/217 as cosmos holos of these boxes). */
const OWN_COSMOS = new Set(['me02.5'])
const OWN_COSMOS_NAME = /tech sticker collection|first partners?\b.*\bpin collection/i

/**
 * Promos no text names, or names wrongly. idProduct → { promos: [cardId, print code?], packs? }
 * Checked by hand on 2026-12-29; the URL is where the box and the promo are named together.
 */
const PC = (id, packs) => ({ promos: [[id], [id, 'h+pokemon-center']], ...(packs ? { packs } : {}) })
const one = (id) => ({ promos: [[id]] })
export const OVERRIDES = new Map(Object.entries({
  // Mega Powers Collection's four full-art "yellow A" prints: https://bulbapedia.bulbagarden.net/wiki/M_Lucario-EX (and
  // the M Manectric-EX, Zygarde-EX pages); Jolteon-EX 28a: https://pkmncards.com/card/jolteon-ex-generations-gen-28a/
  296836: { promos: [['xy3-55a'], ['xy4-24a'], ['g1-28a'], ['xy10-54a']] },
  // pkmjson has Mewtwo only; TCGplayer's text and Cardmarket's "151 Ultra-Premium Collection: Mew & Mewtwo Promos" both
  719698: { promos: [['svp-053'], ['svp-052']] }, // https://bulbapedia.bulbagarden.net/wiki/Mew_ex_(SVP_Promo_53)
  523000: one('swshp-SWSH076'), // https://icv2.com/articles/news/view/47900/zacian-v-zamazenta-v-get-gold-card-treatment-pokemon-tcg
  523005: one('swshp-SWSH077'), // same page (the Zamazenta box)
  612035: { promos: [['swshp-SWSH249'], ['swshp-SWSH248']] }, // https://www.pokellector.com/English-Sword-Shield-Promos-Expansion/ ("Found in the Kleavor VSTAR Premium Collection")
  606658: { promos: ['SWSH215', 'SWSH216', 'SWSH217', 'SWSH218'].map(n => [`swshp-${n}`]) }, // same list
  609084: one('swshp-SWSH204'), // same list
  316117: one('smp-SM104'), // https://www.pokellector.com/English-Sun-Moon-Promos-Expansion/Solgaleo-GX-Card-104
  316118: one('smp-SM103'), // https://www.pokellector.com/English-Sun-Moon-Promos-Expansion/Lunala-GX-Card-103
  653700: one('swshp-SWSH229'), // https://www.pokellector.com/English-Sword-Shield-Promos-Expansion/Mewtwo-V-Card-229
  653701: one('swshp-SWSH229'), // same card, https://bulbapedia.bulbagarden.net/wiki/Mewtwo_V_(SWSH_Promo_229)
  715777: PC('svp-044', 11), // https://zulusgames.com/collections/obsidian-flames/products/pokemon-tcg-obsidian-flames-pokemon-center-elite-trainer-box-1
  // pokemon.com names both promos, not the box: https://pokemon.com/us/pokemon-tcg/product-gallery/scarlet-violet-paradox-rift-elite-trainer-box
  728727: one('svp-065'), // the other box of the pair below
  728728: PC('svp-065'),
  728729: PC('svp-066'), // https://bulbapedia.bulbagarden.net/wiki/Iron_Bundle_(SVP_Promo_66)
  728730: one('svp-066'), // same page
  // pokemon.com: https://www.pokemon.com/us/pokemon-tcg/product-gallery/scarlet-violet-temporal-forces-elite-trainer-box
  750410: one('svp-098'),
  750411: PC('svp-098'),
  750412: one('svp-097'), // https://www.target.com/p/-/A-91255507 (Walking Wake box: Flutter Mane)
  750413: PC('svp-097'),
  818586: PC('svp-203'), // https://pokebeach.com/?p=300514
  824089: one('svp-210'), // https://www.gamestop.com/toys-games/trading-cards/products/pokemon-trading-card-game-white-flare-elite-trainer-box/426103.html
  824092: PC('svp-209'), // https://www.phdgames.com/2025/05/08/pokemon-tcg-black-bolt-white-flare/
  824093: PC('svp-210'), // same page
  834823: PC('mep-010'), // https://bulbapedia.bulbagarden.net/wiki/User:Maverick_Nate/Mega_Evolution_Elite_Trainer_Box
  834824: PC('mep-009'), // same page
  834830: one('mep-010'), // same page
  834831: one('mep-009'), // same page
  860574: one('mep-031'), // https://www.miniaturemarket.com/Pokemon-TCG-Ascended-Heroes-Elite-Trainer-Box/PKU10315
  860575: PC('mep-031'), // https://www.ebay.co.uk/itm/168564177732 (the stamped copy), TCGplayer "N's Zekrom - 031 (Pokemon Center Exclusive)"
  865405: PC('mep-070'), // https://www.target.com/p/-/A-95230445
  865406: one('mep-070'), // https://www.gamestop.com/products/438990.html
  866034: { promos: [['svp-072', 'h+set-logo'], ['svp-073', 'h+set-logo']] }, // https://www.cardtrader.com/en/cards/359121 ("Paldean Fates Stamp")
  877293: PC('mep-080', 11), // https://www.dacardworld.com/gaming/pokemon-mega-evolution-chaos-rising-pokemon-center-exclusive-elite-trainer-box
  885542: one('mep-088'), // https://www.pokellector.com/Mega-Evolution-Black-Star-Promos-Expansion/Zarude-Card-88
  885543: PC('mep-088'), // https://www.ebay.co.uk/itm/318672829261
  903954: PC('mep-117'), // https://www.pikawiz.com/guides/pokemon-tcg-delta-reign-products
  903955: one('mep-117'), // https://www.miniaturemarket.com/Pokemon-TCG-Delta-Reign-Elite-Trainer-Box/PKU10438
}).map(([k, v]) => [Number(k), v]))

/**
 * A box with a random promo: idProduct → the cards it can be, [card id, its Cardmarket product]. They go on the
 * box's promo row as `choices`; the row keeps its name, so an older app still shows one card.
 */
export const CHOICES = new Map([
  // Eevee Heroes VMAX Special Set: one of four VMAX promo packs: https://serebii.net/card/vmaxspecialseteeveeheroes
  // and https://www.pokemon-card.com/products/s/s6a.html
  [564170, [['tcgp23841-001', 564177], ['tcgp23841-002', 564178], ['tcgp23841-003', 564179], ['tcgp23841-004', 564180]]],
])

/** cards: Map id → { name, nameEn }. A choice whose card the catalog lacks leaves the row as it was. */
export function withChoices(entries, cards) {
  return entries.map(e => {
    const list = CHOICES.get(e.idProduct)
    const at = e.contents.findIndex(c => c.kind === 'promo' && !c.cardId)
    if (!list || at < 0 || !list.every(([id]) => cards.has(id))) return e
    const choices = list.map(([cardId, idProduct]) => ({ cardId, idProduct, name: cards.get(cardId).nameEn ?? cards.get(cardId).name }))
    return { ...e, contents: e.contents.map((c, i) => (i === at ? { ...c, choices } : c)) }
  })
}

// Pokéllector: a Furious Fists prerelease promo, though its number is a Flashfire blister's
const UNSURE = new Set(['xyp-XY13'])

const key = (s) => nameKey(s).replace(/^shiny/, '')
const RULE = /[\s-](ex|GX|V|VMAX|VSTAR)$/i
const named = (product, name) => new RegExp(`${key(name)}(?!max|star|union)`).test(nameKey(product.name))
/** "Evolving Skies: Eevee 1-Pack Blister", "Dragon Vault: 3-Pack Blister (Latias)" → the Pokémon */
const blisterName = (s) => (/^[^:]+:\s*\d+-Pack Blister\s*[[(]([^\])]+)[\])]/i.exec(s) ?? /^[^:]+:\s*(.+?)\s+\d+-Pack Blister\b/i.exec(s))?.[1] ?? null
const TITLED = /\d+-Pack Blister|Tech Sticker Collection/i
const isEtb = (n) => /elite trainer box/i.test(n)
/** the names a list gives: "A, B, and C" */
export const splitNames = (s) => s.split(/\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or)\s+/i).map(x => x.replace(/^either\s+/i, '').trim()).filter(Boolean)

/** The Pokémon a product is named after: "Ascended Heroes: Gastly Tech Sticker Collection" → "Gastly" */
export function titleName(name) {
  const s = String(name).replace(/\((EU|US)[^)]*\)|\(\d+ boosters?\)/gi, '').trim()
  const bracket = /(?:blister|tin|collection)\s*[[(]([^\])]+)[\])]\s*$/i.exec(s)
  if (bracket) return bracket[1]
  const t = s.includes(':') ? s.slice(s.indexOf(':') + 1).trim() : s
  const m = /^(.+?)\s+(?:\d+-Pack Blister|Tech Sticker Collection|(?:(?:Special|Premium|Deluxe|Pin|Figure|V|ex|Illustration|Challenge|Poke Ball)\s+)*(?:Collection|Tin|Box|Showcase)(?: Box)?)\s*$/i.exec(t)
    ?? /^(?:.*?\bCollection)\s*-?\s+(.+)$/i.exec(t)
  if (!m) return null
  // the "V", "ex", "GX" before "Box" belongs to the Pokémon
  const kind = /\s(V|ex|GX|EX|VMAX|VSTAR)\s+(?:(?:Special|Premium|Illustration|Challenge)\s+)*(?:Collection|Tin|Box|Showcase)/.exec(t)
  return kind && !new RegExp(`\\s${kind[1]}$`).test(m[1]) ? `${m[1]} ${kind[1]}` : m[1]
}

/**
 * cards: [{ id, setId, name, variants: [[code, idProduct]] }] (one language); sets: Map setId → { serie, release }
 * products: [{ idProduct, name, setId }] (that language's sealed products: the blisters' order)
 */
export function promoIndex(cards, sets, products = []) {
  const promoSets = new Set(Object.values(PROMO_SET))
  const dexName = new Set()
  const byId = new Map(), byName = new Map(), cosmos = new Map(), byNumber = new Map()
  const numberOf = (c) => Number(/(\d+)[a-z]?$/.exec(c.id)?.[1] ?? 0)
  const perSet = new Map()
  for (const c of cards) {
    byId.set(c.id, c)
    const k = key(c.name)
    dexName.add(k)
    if (promoSets.has(c.setId)) {
      byName.set(k, [...(byName.get(k) ?? []), c])
      byNumber.set(`${c.setId}|${numberOf(c)}`, c)
      perSet.set(c.setId, [...(perSet.get(c.setId) ?? []), c])
    } else if (c.variants.some(v => v[0] === 'h:cosmos')) cosmos.set(k, [...(cosmos.get(k) ?? []), c])
  }
  const eras = ['np', 'dpp', 'hgssp', 'bwp', 'xyp', 'smp', 'swshp', 'svp', 'mep']
  for (const list of byName.values()) list.sort((a, b) => eras.indexOf(a.setId) - eras.indexOf(b.setId) || numberOf(a) - numberOf(b))
  // when each promo came out, in Cardmarket ids; one without a product takes its neighbour's
  const time = new Map()
  for (const list of perSet.values()) {
    list.sort((a, b) => numberOf(a) - numberOf(b))
    let last = null
    for (const c of list) { last = c.variants[0]?.[1] ?? last; time.set(c.id, last) }
  }
  const has = (c, code) => c.variants.some(v => v[0] === code)
  const prerelease = (c) => { const v = c.variants.find(x => x[0] === 'h+set-logo'); return !!v && (v[1] === c.variants[0][1] || !c.variants[0][1]) }
  const serieOf = (setId) => sets.get(setId)?.serie ?? null

  // rule 3: name → the era's sets that have a blister of it, oldest first
  const blisters = new Map(), since = new Map() // since: the set's first sealed product
  for (const p of products) {
    if (p.setId && p.idProduct >= BULK) since.set(p.setId, Math.min(since.get(p.setId) ?? Infinity, p.idProduct))
    const pokemon = blisterName(p.name), serie = pokemon && serieOf(p.setId)
    if (!serie) continue
    const k = `${serie}|${key(pokemon)}`
    blisters.set(k, (blisters.get(k) ?? new Set()).add(p.setId))
  }
  // the set's blisters whose promo is known: their numbers
  const near = new Map(), taken = new Map()
  const releaseOrder = (a, b) => String(sets.get(a)?.release).localeCompare(String(sets.get(b)?.release))

  /** the print a box holds: the stamped one, else the cosmos holo when that is how the card was made */
  function print(card, { stamped = false, cosmosPrint = false } = {}) {
    const code = stamped === true ? 'h+pokemon-center' : stamped
    const v = code ? card.variants.find(x => x[0] === code)
      : card.variants.find(x => x[0] === 'h:cosmos' && (cosmosPrint || x[1] === card.variants[0][1] || !card.variants[0][1]))
    // the catalog has no such print yet: named, not linked to the plain card
    if (code && !v) return { name: code === 'h+pokemon-center' ? `${card.name} (Pokémon Center)` : card.name }
    const id = v ? v[1] : card.variants.find(x => !/[:+]/.test(x[0]))?.[1] ?? card.variants[0]?.[1]
    return { cardId: card.id, idProduct: id ?? null, name: card.name, ...(v ? { variant: v[0] } : {}) }
  }

  /** the card called `name` that came with this product, or null */
  function find(name, product, text = '', siblings = true) {
    if (!name) return null
    const serie = product.setId ? serieOf(product.setId) : /^BW\b/.test(product.name) || /black (&|and) white/i.test(text) ? 'bw' : /\bXY\b/.test(text) ? 'xy' : /sun (&|and) moon/i.test(text) ? 'sm' : null
    const number = /\b(BW|XY|SM|SWSH)\s*(?:Promo\s*)?(\d{1,3})\b/.exec(name)
    if (number) {
      const c = byNumber.get(`${number[1].toLowerCase()}p|${Number(number[2])}`)
      if (c && key(name).includes(key(c.name))) return { card: c }
    }
    const k = key(name.replace(/\s*\(.*$|\s+-\s+(SM|XY|BW|SWSH)\d+.*$/, ''))
    if (OWN_COSMOS.has(product.setId) && OWN_COSMOS_NAME.test(product.name)) {
      const own = (cosmos.get(k) ?? []).filter(c => c.setId === product.setId)
      if (own.length === 1) return { card: own[0], cosmosPrint: true }
    }
    const build = /build & battle/i.test(product.name)
    const era = serie && PROMO_SET[serie]
    if (serie && !era) return null
    let list = (byName.get(k) ?? []).filter(c => !UNSURE.has(c.id) && prerelease(c) === build && (!era || c.setId === era))
    if (isEtb(product.name)) { const pc = list.filter(c => has(c, 'h+pokemon-center')); if (pc.length) list = pc }
    else list = list.filter(c => !has(c, 'h+pokemon-center'))
    const pokemon = blisterName(product.name)
    if (pokemon && serie && key(pokemon) === k) {
      const cos = list.filter(c => has(c, 'h:cosmos')); if (cos.length) list = cos
      const order = [...(blisters.get(`${serie}|${k}`) ?? [])].sort(releaseOrder)
      const others = siblings ? (near.get(product.setId) ?? []) : []
      // numbers grow from set to set: one far below an older set's is a promo of another box
      const older = siblings ? [...near].filter(([s]) => serieOf(s) === serie && s !== product.setId && releaseOrder(s, product.setId) < 0).map(([, ns]) => Math.min(...ns)) : []
      const stray = (c) => others.filter(n => Math.abs(n - numberOf(c)) > 12).length >= 2 || older.some(n => numberOf(c) < n - 12)
      if (order.length === list.length && order.includes(product.setId)) {
        const c = list[order.indexOf(product.setId)]
        return stray(c) ? null : { card: c }
      }
      const by = siblings ? list.filter(c => (near.get(product.setId) ?? []).some(n => Math.abs(n - numberOf(c)) <= 4)) : []
      if (by.length === 1 && !stray(by[0])) return { card: by[0] }
      if (!list.length) {
        const same = (cosmos.get(k) ?? []).filter(c => serieOf(c.setId) === serie && releaseOrder(c.setId, product.setId) <= 0)
        const own = same.filter(c => c.setId === product.setId)
        const pick = own.length ? own : same
        return pick.length === 1 ? { card: pick[0], cosmosPrint: true } : null
      }
      return null
    }
    const old = product.idProduct < BULK
    const oldEra = (c) => /^(np|dpp|hgssp|bwp|xyp)$/.test(c.setId)
    if (old || (serie && /^(ex|dp|pl|hgss|bw|xy)$/.test(serie))) list = list.filter(oldEra)
    else {
      // a product added to Cardmarket late counts from its set's first one, unless a print was added with it. Since 2023
      // products are added as they come out: a new box of an old set holds new prints, unless it is named after the card
      const first = since.get(product.setId)
      const late = first && (product.idProduct < 690000 || named(product, name)) && product.idProduct - first > 30000 && !list.some(c => c.variants.some(v => Math.abs((v[1] ?? 0) - product.idProduct) <= 300))
      const from0 = late ? first : product.idProduct
      const free = (c) => (taken.get(c.id) ?? product.setId) === product.setId
      const all = [...list.filter(c => !oldEra(c) && time.get(c.id) && free(c)).map(card => ({ card, at: time.get(card.id) })),
        ...(cosmos.get(k) ?? []).flatMap(card => {
          const v = card.variants.find(x => x[0] === 'h:cosmos')
          return v[1] && v[1] !== card.variants[0][1] ? [{ card, at: v[1], cosmosPrint: true }] : []
        })]
      const union = /V-UNION$/i.test(name)
      for (const [from, to] of TIERS) {
        // far away only a card the product is named after
        if (from === -50000 && !named(product, name)) return null
        const hit = all.filter(x => x.at - from0 >= from && x.at - from0 <= to)
        if (union && hit.length === 4) return { cards: hit.map(x => x.card) }
        if (hit.length === 1 && !union) return hit[0].at - from0 <= 30000 ? hit[0] : null
        if (hit.length) return null
      }
      return null
    }
    return list.length === 1 ? { card: list[0] } : null
  }

  for (const p of products) {
    const pokemon = p.setId && blisterName(p.name)
    const got = pokemon && find(pokemon, p, '', false)
    if (got?.card && !got.cosmosPrint) near.set(p.setId, [...(near.get(p.setId) ?? []), numberOf(got.card)])
  }
  for (const p of products) {
    if (!p.setId || !TITLED.test(p.name)) continue
    const got = find(titleName(p.name), p)
    if (got?.card && !got.cosmosPrint) taken.set(got.card.id, p.setId)
  }

  /** which option of "A, B or C" the title names: its index, or -1 */
  function choice(names, product) {
    const title = nameKey(product.name)
    for (const cut of [/$^/, /(ex|gx|v|vmax|vstar)$/, /s$/]) {
      const inTitle = names.filter(n => title.includes(key(n).replace(cut, '')))
      const longest = inTitle.filter(n => !inTitle.some(o => o !== n && key(o).includes(key(n))))
      if (longest.length === 1) return names.indexOf(longest[0])
    }
    return -1
  }
  const cleanName = (s) => s.replace(/^[\s:]+/, '').replace(/\s+with (a|the) pok[eé]mon cent.*$/i, '').replace(/\s+plus\b.*$/i, '')
    .replace(/\s+and 1 jumbo version.*$/i, '').replace(/[\s:!.,;]+$/, '').replace(/^([^(]*)\)$/, '$1').trim()

  /** one "promo" row → the rows it means (rows: the product's other promo rows) */
  function resolve(row, product, text, rows = []) {
    const union = !row.name && row.count === 4 && /\b(\w+ V-UNION)\b/i.exec(product.name)
    if (union) return resolve({ ...row, name: union[1] }, product, text)
    if (!row.name) {
      const t = row.count === 1 && rows.length <= 1 && !/build & battle/i.test(product.name) ? titleName(product.name) : null
      const got = t && find(t, product, text)
      return got?.card ? [{ ...row, ...print(got.card, got) }] : [row]
    }
    const stamped = /pok[eé]mon cent(er|re)/i.test(row.name)
    const name = cleanName(row.name)
    const title = titleName(product.name)
    const link = (n, count) => {
      // "Mewtwo" in the text of the Mewtwo GX Tin
      if (title && !RULE.test(n) && RULE.test(title) && key(title.replace(RULE, '')) === key(n) && /\b(Tin|Case File)\b/i.test(product.name)) n = title
      const got = find(n, product, text)
      if (got?.cards && count % got.cards.length === 0) return got.cards.map(c => ({ kind: 'promo', count: count / got.cards.length, ...print(c) }))
      return got?.card ? [{ kind: 'promo', count, ...print(got.card, { ...got, stamped }) }] : [{ kind: 'promo', count, name: n}]
    }
    const whole = byName.has(key(name)) || !/,|\band\b|\bor\b/i.test(name)
    if (whole) return link(name, row.count)
    const names = splitNames(name)
    if (/\bor\b/i.test(name)) {
      let i = choice(names, product)
      // "Meowscarada, Skeledirge or Quaquaval" and "Floragato, Crocalor or Quaxwell": the same place in both lists
      for (const r of rows) {
        if (i >= 0 || r === row || !/\bor\b/i.test(r.name ?? '')) continue
        const other = splitNames(cleanName(r.name))
        if (other.length === names.length) i = choice(other, product)
      }
      if (row.count !== 1 || i < 0 || /\band\b/i.test(name)) return [{ ...row, name }]
      const [got] = link(names[i], 1)
      return [got.cardId || !names[i].endsWith('s') ? got : link(names[i].slice(0, -1), 1)[0]]
    }
    return row.count === names.length || row.count === 1 ? names.flatMap(n => link(n, 1)) : [{ ...row, name }]
  }

  /** a product named after one Pokémon with one promo: the title is right where a sibling's text was copied */
  function byTitle(product, text) {
    if (!TITLED.test(product.name)) return null
    const got = find(titleName(product.name), product, text)
    return got?.card ? { kind: 'promo', count: 1, ...print(got.card, got) } : null
  }

  /** the Pokémon of a set's blister whose card isn't known: it still holds one ("BREAKpoint: Hydreigon 1-Pack Blister") */
  function titled(product) {
    const n = product.setId && blisterName(product.name)
    return n && dexName.has(key(n)) ? n : null
  }

  /** a row another source linked: its print's code, and the stamped print's own product */
  function linked(row) {
    const c = byId.get(row.cardId)
    if (!c) return row
    const v = c.variants.find(x => x[1] && x[1] === row.idProduct && /\+pokemon-center$/.test(x[0]))
    return v ? { ...row, variant: v[0] } : { ...row, ...print(c), ...(row.idProduct ? { idProduct: row.idProduct } : {}) }
  }

  const override = (idProduct) => {
    const o = OVERRIDES.get(idProduct)
    if (!o || !o.promos.every(([id]) => byId.has(id))) return null
    return { packs: o.packs ?? null, promos: o.promos.map(([id, stamped]) => ({ kind: 'promo', count: 1, ...print(byId.get(id), { stamped }) })) }
  }
  /** a card with a rule box that no promo set has (any: just the rule box) */
  const reprint = (name, any = false) => RULE.test(name) && (any || !byName.has(key(name)))
  /** the set's own cosmos holo of a card the box already holds as a promo, else just its name */
  const second = (row, product) => {
    const own = (cosmos.get(key(row.name)) ?? []).filter(c => c.setId === product.setId && c.id !== row.cardId)
    return { kind: 'promo', count: row.count, ...(own.length === 1 ? print(own[0], { cosmosPrint: true }) : { name: row.name }) }
  }
  /** the unstamped copy of a stamped row */
  const plain = (row) => ({ kind: 'promo', count: 1, ...print(byId.get(row.cardId)) })
  return { plain, second, titled, reprint, named, resolve, byTitle, linked, override, find, has: (id) => byId.has(id), ownCosmos: (p) => OWN_COSMOS.has(p.setId) && OWN_COSMOS_NAME.test(p.name) }
}
