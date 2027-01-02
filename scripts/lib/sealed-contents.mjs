// What is inside each sealed product (scripts/build-sealed-contents.mjs). Pure: no network.
//
// Sources, best first: pkmjson (github.com/ArthurG-data/pkmjson, data CC BY 4.0) joined on the Cardmarket id,
// the fact lines of TCGplayer's product text (tcgcsv "CardText"), then a pack count the product name states.
// pkmjson's errors are mostly missing parts, so a later source fills what is missing. Which card a promo is:
// scripts/lib/sealed-promos.mjs.

const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 }
const NUM = `\\d+|${Object.keys(WORDS).join('|')}`
const num = (s) => (/^\d+$/.test(s) ? Number(s) : WORDS[String(s).toLowerCase()])

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&#x27;|&rsquo;|’/g, "'").replace(/&quot;/g, '"')
  .replace(/&mdash;|&ndash;/g, '-').replace(/&eacute;/g, 'é')

const VERB = 'contains?|includes?|comes? with|features?'
const FOIL_PROMO = /promo|foil card/i

/** The promo a sentence of prose names ("…, a cosmos holofoil promo of Vaporeon."), as a list line; null when none */
function proseLine(text) {
  const who = "([A-Z][\\wé'’&. -]*?)(?=\\s+(?:as|that|to|and (?:a|an|\\d+|one|two|three|four|five))\\b|\\s*[.,;!]|\\s*$)"
  const named = new RegExp(`\\b(?:promotional|promo)(?: \\w+)? card (?:of|featuring) ${who}`).exec(text)
    ?? new RegExp(`\\b(?:holofoil|foil) (?:promo|print) of ${who}`).exec(text)
    ?? /\b((?:XY|SM|BW)\d+ [A-Z][\w']*(?: EX| GX)?) card\b/.exec(text)
    ?? /\b([A-Z][\w']+(?: GX| EX)? - (?:XY|SM|BW)\d+) promo card\b/i.exec(text)
    ?? /\bholofoil promo ([A-Z]\w+)\b/.exec(text)
  if (named) return `1 promo card featuring ${named[1]}`
  const some = new RegExp(`\\b(${NUM})\\s+(?:[\\w-]+\\s+){0,3}promo(?:tional)? cards?\\b`, 'i').exec(text)
  return some && !/oversize|jumbo/i.test(some[0]) ? `${num(some[1])} promo card${num(some[1]) > 1 ? 's' : ''}` : null
}

/** The lines of a CardText that list what is in the box, never its marketing text. */
export function cardFacts(text) {
  const lines = decode(String(text ?? '')).replace(/<br\s*\/?>|<\/(p|li|div|ul)>|<li[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')
    .split(/\n|(?=•)/).map(l => {
      const t = l.replace(/\s+/g, ' ').trim()
      return { bullet: /^[•*·-]/.test(t), text: t.replace(/^[•*·-]\s*/, '') }
    }).reduce((all, l) => {
      // "• 4 Pokémon • TCG: … booster packs": one line broken in two
      const prev = all.at(-1)
      if (prev && /^\d+ Pok[eé]mon$/i.test(prev.text) && /^TCG\b/.test(l.text)) prev.text += ` ${l.text}`
      else all.push(l)
      return all
    }, []).filter(l => l.text && !/^(UPC|SKU)\b|contents vary|cards vary/i.test(l.text))
  let head = -1
  lines.forEach((l, i) => { if (!l.bullet && /(\b(includes|contains)\s*:|product details\s*:?|^(includes|contents)\s*:?)\s*$/i.test(l.text)) head = i })
  // a box without a list says it in a sentence: "comes with 3 booster packs, 1 coin, and a promotional card of Eevee"
  const listed = lines.some(l => l.bullet && new RegExp(`^(${NUM})\\b`, 'i').test(l.text))
  const verb = head >= 0 || listed ? 'contains?|includes?' : VERB
  const sentence = new RegExp(`\\b(${verb})\\b:?\\s*(${NUM})\\b`, 'i')
  const out = []
  lines.forEach((l, i) => {
    const s = sentence.exec(l.text)
    if (s && l.text.length <= 220) out.push(l.text.match(new RegExp(`[^.!?]*\\b(${verb})\\b[^.!?]*`, 'i'))[0].trim())
    else if (l.text.length <= 160 && (head >= 0 ? i > head : l.bullet && new RegExp(`^(${NUM})\\b`, 'i').test(l.text))) out.push(l.text)
  })
  if (!out.some(l => FOIL_PROMO.test(l))) {
    const line = lines.flatMap(l => l.text.split(/(?<=[.!?])\s+/)).map(proseLine).find(Boolean)
    if (line) out.push(line)
  }
  return out.slice(0, 30)
}

export function itemType(name) {
  const n = String(name).toLowerCase()
  if (/\bcode\b|tcg live|tcgo/.test(n)) return 'code'
  if (/sleeves/.test(n)) return 'sleeves'
  if (/marker|damage counters|damage-counter(?! dic)/.test(n)) return 'markers'
  if (/\bdic?e\b/.test(n)) return 'dice'
  if (/\benergy\b/.test(n)) return 'energy'
  if (/\bcoin\b/.test(n)) return 'coin'
  if (/guide|rule ?book|rules|strategy sheet|reference card|checklist/.test(n)) return 'guide'
  if (/\bbox\b/.test(n)) return 'box'
  if (/divider/.test(n)) return 'dividers'
  return 'other'
}

/** a jumbo card: only the card's name, the app says what it is */
function oversize(count, who) {
  const name = who?.replace(/[\s,(]*suitable for display.*$/i, '').replace(/[\s:!.,;]+$/, '')
  return { kind: 'item', count, type: 'oversize', ...(name ? { name } : {}) }
}

const SEALED = /\b(boxes|blisters|bundles|tins|decks|collections|kits)\b/i

/** fact lines → { contents, packs, unparsed } (packs null when the text names none) */
export function parseFacts(lines) {
  const contents = []
  let unparsed = 0, packs = 0, known = false, unknownInner = false
  const container = new RegExp(`\\b(?:${VERB})\\b:?\\s*(${NUM})\\s+(.+)$`, 'i')

  // a case or a display of other products: only that, not the list of what one of them holds
  for (const line of lines ?? []) {
    const m = container.exec(line)
    if (!m || !SEALED.test(m[2]) || /booster packs?\b(?!.*\b(boxes|blisters)\b)/i.test(m[2].split(SEALED)[0])) continue
    const count = num(m[1])
    const per = /\bof (\d+) booster packs/i.exec(m[2])
    const name = m[2].replace(/\s+of \d+ booster packs.*$/i, '').replace(/[.(].*$/, '').trim()
    return { contents: [{ kind: 'sealed', count, name }], packs: per ? count * Number(per[1]) : null, unparsed: 0 }
  }

  const piece = (text) => {
    const m = new RegExp(`^(?:(${NUM})(?![-\\w])\\s*)?(.*)$`, 'i').exec(text.trim().replace(/[.;,]+$/, ''))
    const count = m[1] ? num(m[1]) : 1
    const rest = m[2].trim()
    if (!rest) return
    if (/\bdeck\b/i.test(rest) && /includ/i.test(rest) && /promo/i.test(rest)) {
      contents.push({ kind: 'item', count: 1, type: 'other', name: rest.split(/,? including/i)[0] })
      contents.push({ kind: 'promo', count: Number(/including (\d+)/i.exec(rest)?.[1] ?? 1) })
      return
    }
    if (/booster packs?\b|\bboosters\b/i.test(rest) && !/code|sleeves/i.test(rest)) {
      known = true; packs += count
      const have = contents.find(c => c.kind === 'pack')
      if (have) have.count += count
      else contents.push({ kind: 'pack', count })
      return
    }
    // "1 of 4 promo cards": one of them, nobody can say which
    if (/^of \d+\b.*promo/i.test(rest)) { contents.push({ kind: 'promo', count: 1 }); return }
    if (/promo|^foil [A-Z].* (V|GX|EX|ex)$|(foil|etched|full-art) (\w+ )?cards?\b|holofoil of\b|(oversize|jumbo)d? (\w+ )?card/i.test(rest) && !/code/i.test(rest)) {
      let who = /\b(?:featuring|(?:cards?|promo|holofoil) of|cards?:)(.+)$/i.exec(rest)?.[1]?.replace(/^[\s:]+|[\s:]+$/g, '')
        ?? /^(.+? - (?:XY|SM|BW)\d+) promo card/i.exec(rest)?.[1] ?? /^foil ([A-Z].* (?:V|GX|EX|ex))$/.exec(rest)?.[1]
        ?? /^([A-Z].* (?:V|VMAX|GX|EX|ex)) promo card/.exec(rest)?.[1]
      if (/^the\b/i.test(who ?? '')) who = null
      // a jumbo is a display piece, not a copy of the card
      if (/oversize|jumbo/i.test(rest) && !/\band\b.*(oversize|jumbo)/i.test(rest)) {
        contents.push(oversize(count, who))
        return
      }
      contents.push({ kind: 'promo', count, ...(who ? { name: who } : {}) })
      return
    }
    const type = itemType(rest)
    if (type === 'other' && !/sticker|playmat|binder|poster|pin\b|figure|deck|art card|portfolio|album|magnet/i.test(rest)) { unparsed++; return }
    contents.push({ kind: 'item', count, type, name: rest })
  }

  for (const line of lines ?? []) {
    // "A 23-card Evolution pack, featuring key cards … and including 1 of 4 alternate-art promo cards"
    if (/\b1 of \d+ [\w\s-]*promo/i.test(line) && !/booster pack/i.test(line)) {
      const deck = /^(?:.*?\b(?:includes?|contains?)\s+)?(?:an? |one |1 )?(\d+-card [\w\s-]*?(?:pack|deck))\b/i.exec(line)
      if (deck) contents.push({ kind: 'item', count: 1, type: 'other', name: deck[1] })
      contents.push({ kind: 'promo', count: 1 })
      continue
    }
    // "Each booster contains 10 random cards": about one pack, not the product
    if (/\b(pack|booster)s? (contains?|includes?) \d+ .*cards?\b/i.test(line) && !/\b1 of \d+\b.*promo/i.test(line)) continue
    const m = container.exec(line)
    if (m) {
      // "featuring Leafeon, Glaceon, or Sylveon" is one part
      const parts = `${m[1]} ${m[2]}`.split(new RegExp(`(,\\s*(?:and\\s+)?|\\s+and\\s+(?=(?:${NUM})\\b)|\\s*[—-]?\\s*plus\\s+(?=(?:${NUM})\\b))`, 'i'))
      const joined = [parts[0]]
      for (let i = 1; i < parts.length; i += 2) {
        if (/promo|foil/i.test(joined.at(-1)) && /featuring|cards? of|cards?:/i.test(joined.at(-1)) && /^(or )?[A-Z]/.test(parts[i + 1])) joined.push(joined.pop() + parts[i] + parts[i + 1])
        else joined.push(parts[i + 1])
      }
      for (const p of joined) piece(p)
    } else if (!/(contains?|includes?|features?|comes? with)\s*:?$|^product details/i.test(line)) piece(line)
  }
  // "a promotional XY25 Krookodile EX card as well as …": the sentence as a whole names it
  if (!contents.some(c => c.kind === 'promo')) {
    const line = (lines ?? []).filter(l => !/\b(pack|booster)s? contains? \d+ /i.test(l)).filter(l => FOIL_PROMO.test(l) || /\b(XY|SM|BW)\d+\b/.test(l)).map(proseLine).find(Boolean)
    if (line) piece(line)
  }
  return { contents, packs: known && !unknownInner ? packs : null, unparsed }
}

/** A pack count the name itself states; a Chinese product gets only numbers that are written out. */
export function namePacks(name, { category, lang } = {}) {
  const n = String(name)
  if (/\b(case|empty)\b/i.test(n)) return null
  const stated = /\((\d+)\s+boosters?\)/i.exec(n) ?? /\b(\d+)[- ]pack blister\b(?!s)/i.exec(n)
  if (stated) return Number(stated[1])
  if (lang === 'zhs' || lang === 'zht') return null
  if (/\bbooster bundle\b/i.test(n) && !/\b(set of|display|\d+ booster bundle)\b/i.test(n)) return 6
  if (category === 52 && /\bbooster\b/i.test(n) && !/\b(box|bundle|set|display|collection|boosters|\d+[- ]pack)\b/i.test(n)) return 1
  return null
}

export function chineseLang(name) {
  if (/traditional chinese|\btaiwan\b/i.test(name)) return 'zht'
  if (/simplified chinese|chinese|gem pack|\bCS[MV]?\d|\bCBB\d|\b151C\b|\bCM\w*C:/i.test(name)) return 'zhs'
  return null
}

/**
 * The language of a sealed product, or null: a guess is never English by default (86 Japanese boosters were).
 * claims: the languages whose cards point at its expansion; pair: the TCGplayer product's language; siblings: Map
 * language → how many products of the expansion say so (pkmjson, TCGplayer); near: the language of the expansions
 * numbered around it, when they all agree.
 */
export function sealedLang(name, { claims = [], pair = null, siblings = new Map(), near = null } = {}) {
  const said = chineseLang(name)
  if (said) return said
  if (/\bJP\b|japanese/i.test(name)) return 'ja'
  if (/\bID\/TH\b|indonesian|\bthai\b/i.test(name)) return null
  if (claims.length === 1) return claims[0]
  if (pair) return pair
  if (claims.length) return null
  const total = [...siblings.values()].reduce((a, b) => a + b, 0)
  const [top] = [...siblings].sort((a, b) => b[1] - a[1])
  if (top && top[1] >= total * 0.9) return top[0]
  if (/trick or trade|play! pok[eé]mon prize pack/i.test(name)) return 'en'
  return near === 'ja' ? 'ja' : null // Indonesian and Thai expansions sit between the others
}

const PACK_CATEGORY = /^(sleeved_)?booster_pack$/
const WESTERN = ['en', 'de', 'fr', 'it', 'es']

/** Whether a TCGplayer text can be this product's: the 2012 "Reshiram Box" is not the "Reshiram ex Box" of 2025. */
export function sameEra(idProduct, name, tcgName) {
  // the 2017 Mimikyu Collection is not the Mimikyu Sidekick Collection
  if (/sidekick/i.test(tcgName) !== /sidekick/i.test(name)) return false
  if (idProduct < 690000 && /\bex\b/.test(tcgName) && !/\bex\b/i.test(name)) return false
  if (/\bGX\b/.test(tcgName) && /\bEX\b/.test(name) && !/\bGX\b/.test(name)) return false
  return !(idProduct < 410000 && /\b(V|VMAX|VSTAR)\b/.test(tcgName) && !/\b(V|VMAX|VSTAR)\b/.test(name))
}

/** pkmjson entries by Cardmarket id and by their own id */
export function indexPkmjson(data) {
  const byCm = new Map(), byId = new Map()
  for (const e of Object.values(data ?? {})) {
    byId.set(e.id, e)
    const id = Number(e.identifiers?.cardmarketProductId)
    if (!id) continue
    if (!byCm.has(id)) byCm.set(id, [])
    byCm.get(id).push(e)
  }
  return { byCm, byId }
}

/** an empty or missing (404) product list never replaces a group's cached items */
export const keepCached = (answer, cached) => !answer?.results?.length && !!cached?.items?.length

/** a release whose Cardmarket index is empty or under half the rows the last file took from pkmjson counts as down */
export function pkmjsonThin(byCm, previous) {
  const had = (previous ?? []).filter(e => e.source === 'pkmjson').length
  return !byCm.size || byCm.size < had / 2
}

const isPack = (e, id) => (e ? PACK_CATEGORY.test(e.category) : /booster/i.test(id) && !/box|bundle|case/i.test(id))

/** how many packs a pkmjson product holds, nested boxes counted; null when unknown */
function packsOf(e, byId, depth = 0) {
  if (!e || depth > 3) return null
  if (PACK_CATEGORY.test(e.category)) return 1
  let total = 0
  for (const s of e.contents?.sealed ?? []) {
    const child = byId.get(s.product)
    const n = isPack(child, s.product) ? 1 : packsOf(child, byId, depth + 1)
    if (n === null) return null
    total += n * s.count
  }
  return total || null
}

/** one pkmjson entry → { contents, packs, complete, packsShort } in our ids */
function fromEntry(e, ctx) {
  const { byId, cards, setOk, setId } = ctx
  const ourSet = (s) => (s && setOk(s) ? s : setId)
  const contents = []
  const c = e.contents ?? {}
  if (PACK_CATEGORY.test(e.category) && !c.sealed?.length) {
    contents.push({ kind: 'pack', count: 1, setId: ourSet(c.pool?.[0]?.set ?? e.set) })
  }
  for (const s of c.sealed ?? []) {
    const child = byId.get(s.product)
    const idProduct = Number(child?.identifiers?.cardmarketProductId) || null
    if (isPack(child, s.product)) contents.push({ kind: 'pack', count: s.count, setId: ourSet(child?.set ?? e.set), idProduct })
    else contents.push({ kind: 'sealed', count: s.count, idProduct, name: child?.name ?? s.product })
  }
  for (const p of c.cards ?? []) {
    const card = cards.get(p.tcgdexCardId)
    contents.push({ kind: 'promo', count: p.count, cardId: card ? p.tcgdexCardId : null,
      idProduct: Number(p.cardmarketProductId) || null, ...(card?.name ? { name: card.name } : {}) })
  }
  for (const o of c.other ?? []) contents.push(/\b(oversize|jumbo)d?\b.*\bcard/i.test(o.name) ? oversize(o.count ?? 1, /\b(?:featuring|card of)\s+(.+)$/i.exec(o.name)?.[1])
    : { kind: 'item', count: o.count ?? 1, type: itemType(o.name), name: o.name })
  const packsShort = /not resolved:.*booster/i.test(e.notes ?? '')
  const packs = packsShort ? null : PACK_CATEGORY.test(e.category) && !c.sealed?.length ? 1 : packsOf(e, byId)
  return { contents, packs, complete: e.contentsStatus === 'complete' && contents.length > 0, packsShort }
}

const has = (contents, kind) => contents.some(c => c.kind === kind)

/**
 * product: { idProduct, name, category, lang, setId }
 * ctx: { byCm, byId, cards: Map cardId → { name }, setOk(id), facts: string[] | undefined, promos: promoIndex() | undefined }
 * → the sealed-info entry, or null when nothing is known about what is inside
 */
export function buildEntry(product, ctx) {
  const { idProduct, name, category, lang, setId } = product
  const chinese = lang === 'zhs' || lang === 'zht'
  if (/\bempty\b/i.test(name)) return null
  const stated = namePacks(name, { category, lang })
  let contents = [], packs = null, complete = false, source = null, releaseDate = null

  // pkmjson and TCGplayer have no Chinese products: anything they hold is another language's box
  if (!chinese) {
    const all = ctx.byCm.get(idProduct) ?? []
    const order = lang === 'ja' ? ['ja'] : WESTERN
    const entries = order.map(l => all.find(e => e.language === l)).filter(Boolean)
    releaseDate = entries.map(e => e.releaseDate).find(d => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '')) ?? null
    for (const e of entries) {
      const got = fromEntry(e, { ...ctx, setId })
      if (!got.contents.length) continue
      if (!source) { ({ contents, packs, complete } = got); source = 'pkmjson' }
      else if (packs === null && got.packs !== null) {
        contents = [...got.contents.filter(c => c.kind === 'pack' || c.kind === 'sealed'), ...contents.filter(c => c.kind !== 'pack' && c.kind !== 'sealed')]
        packs = got.packs
      }
    }

    // without a TCGplayer text, the promo lines pkmjson could not resolve
    const notes = ctx.facts ? null : entries.map(e => /not resolved: (.+?)\.?$/i.exec(e.notes ?? '')?.[1]).find(Boolean)
      ?.split(/;\s*/).filter(l => FOIL_PROMO.test(l) && !/booster pack/i.test(l))
    const text = parseFacts(ctx.facts ?? notes)
    // a name pairing can land on the box of another size: what our own name states wins
    if (text.contents.length && !(stated !== null && text.packs !== null && text.packs !== stated)) {
      if (source && packs !== null && text.packs > packs && text.packs % packs === 0 && contents.filter(c => c.kind === 'pack').length === 1 && !has(contents, 'sealed')) {
        // pkmjson read "4 Pokémon • TCG: … booster packs" as one
        contents.find(c => c.kind === 'pack').count = text.packs
        packs = text.packs
      }
      if (!source) {
        contents = text.contents.map(c => (c.kind === 'pack' ? { ...c, setId } : c))
        packs = text.packs
        complete = packs !== null && !text.unparsed
        source = 'text'
      } else if (!complete) {
        if (packs === null && text.packs !== null) {
          const boxes = text.contents.filter(c => c.kind === 'pack' || c.kind === 'sealed').map(c => (c.kind === 'pack' ? { ...c, setId } : c))
          contents = [...boxes, ...contents.filter(c => c.kind !== 'pack' && c.kind !== 'sealed')]
          packs = text.packs
        }
        for (const kind of ['promo', 'item']) if (!has(contents, kind)) contents.push(...text.contents.filter(c => c.kind === kind))
      }
    }
  }

  if (packs === null && stated !== null) {
    contents = [{ kind: 'pack', count: stated, setId }, ...contents.filter(c => c.kind !== 'pack')]
    packs = stated
    if (!source) { source = 'name'; complete = category === 52 && stated === 1 }
  }
  if (!source && !ctx.promos?.override(idProduct)) return null
  if (!chinese && ctx.promos) {
    const fixed = ctx.promos.override(idProduct)
    if (fixed?.packs && packs === null) { packs = fixed.packs; contents = [{ kind: 'pack', count: packs, setId }, ...contents] }
    source ??= 'text'
    contents = withPromos(contents, product, ctx, fixed?.promos)
  }
  return { idProduct, lang, setId, releaseDate, packs, complete, source, contents }
}

/** the promo rows with their cards, in the place the first one had (after the packs when there was none) */
function withPromos(contents, product, { promos, facts }, fixed) {
  const rows = contents.filter(c => c.kind === 'promo')
  const text = (facts ?? []).join(' ')
  let next = fixed
  if (!next) {
    const title = promos.byTitle(product, text)
    // a blister or a sticker box named after its Pokémon holds that card, whatever a sibling's text says
    const named = !title && !rows.length && promos.titled(product)
    if (named) next = [{ kind: 'promo', count: 1, name: named }]
    else if (title && rows.length <= 1) next = !promos.ownCosmos(product) && rows[0]?.cardId === title.cardId ? [promos.linked(rows[0])] : [title]
    else next = rows.flatMap(r => {
      const own = r.cardId && promos.ownCosmos(product) ? promos.resolve({ kind: 'promo', count: r.count, name: r.name }, product, text) : null
      if (own?.every(x => x.cardId)) return own
      return r.cardId ? [promos.linked(r)] : promos.resolve(r, product, text, rows)
    })
    // some of its "ex" cards were never promos: the box holds the sets' own cards, and a promo of that name is another card
    if (next.some(r => !r.cardId && r.name && promos.reprint(r.name))) {
      next = next.map(r => (r.cardId && !rows.some(x => x.cardId === r.cardId) && promos.reprint(r.name, true) && !promos.named(product, r.name) ? { kind: 'promo', count: r.count, name: r.name } : r))
    }
  }
  // the same card named by two lines: the second is the set's own print of it ("1 foil promo card featuring Pikachu" and
  // "1 additional foil card featuring Pikachu, Snorlax, or Blissey"), or a card we don't know
  if (!fixed) next = next.map((r, i) => (r.cardId && !rows.some(x => x.cardId) && next.findIndex(x => x.cardId === r.cardId && x.variant === r.variant) < i ? promos.second(r, product) : r))
  // the stamped copy is the Pokémon Center box's; that box always holds the plain one too
  const stamp = (r) => /\+pokemon-center$/.test(r.variant ?? '')
  if (/elite trainer box/i.test(product.name) && !/pok[eé]mon center/i.test(product.name) && next.some(r => !stamp(r))) next = next.filter(r => !stamp(r))
  if (/pok[eé]mon center.*elite trainer box/i.test(product.name) && next.length === 1 && stamp(next[0]) && next[0].cardId
    && (facts ?? []).filter(l => /promo/i.test(l)).length > 1) next = [...next, promos.plain(next[0])]
  const at = contents.findIndex(c => c.kind === 'promo')
  const rest = contents.filter(c => c.kind !== 'promo')
  const i = at >= 0 ? contents.slice(0, at).filter(c => c.kind !== 'promo').length : rest.filter(c => c.kind === 'pack' || c.kind === 'sealed').length
  return [...rest.slice(0, i), ...next, ...rest.slice(i)]
}

const RANK = { pkmjson: 3, official: 3, text: 2, tcgplayer: 2, name: 1 }
const score = (e) => [e.complete ? 1 : 0, e.packs !== null ? 1 : 0, e.contents.length]

/**
 * A filled entry is never replaced by a poorer one when its source is down; the same source read again replaces it,
 * so a fix gets through. `stale` drops the old entries that are known to be wrong (another language, another box's text).
 * down: the sources not read this time. pkmjson and TCGplayer's text complete each other, so without one of them a
 * known product keeps its old entry whole; without another, the entries made from it do.
 * A product never leaves the file: bare(old) is the row kept for a stale entry nothing replaces (565950 lost its
 * row this way when its expansion turned out to be Japanese, 2026-12-30).
 */
export function merge(previous, next, stale = () => false, down = new Set(), bare = () => null) {
  const partial = down.has('pkmjson') || down.has('text')
  const out = new Map(next.map(e => [e.idProduct, e]))
  for (const old of previous ?? []) {
    if (stale(old)) {
      const kept = !out.has(old.idProduct) && bare(old)
      if (kept) out.set(old.idProduct, kept)
      continue
    }
    const now = out.get(old.idProduct)
    if (!now || partial || down.has(old.source)) { out.set(old.idProduct, old); continue }
    const a = score(old), b = score(now)
    const i = a.findIndex((v, k) => v !== b[k])
    if (!(RANK[old.source] > RANK[now.source] && i >= 0 && a[i] > b[i])) {
      // a date once known is not lost
      if (!now.releaseDate && old.releaseDate) out.set(old.idProduct, { ...now, releaseDate: old.releaseDate })
      continue
    }
    // the promos found today stay, when they are at least as many linked ones
    const linked = (e) => e.contents.filter(c => c.kind === 'promo' && c.cardId).length
    const promos = now.contents.filter(c => c.kind === 'promo')
    const contents = linked(now) && linked(now) >= linked(old)
      ? [...old.contents.filter(c => c.kind !== 'promo'), ...promos].sort((x, y) => (y.kind === 'pack') - (x.kind === 'pack') || (y.kind === 'promo') - (x.kind === 'promo'))
      : old.contents
    out.set(old.idProduct, { ...old, contents, releaseDate: old.releaseDate ?? now.releaseDate })
  }
  return [...out.values()].sort((x, y) => x.idProduct - y.idProduct)
}
