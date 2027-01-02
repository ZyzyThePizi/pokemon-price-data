// The printed text of every card (attacks with cost, damage and effect; abilities; trainer text; rule boxes; weakness,
// resistance, retreat; flavour text; evolves-from) for the four catalogs, from CardCorpus's text files
// (pokemon.cardcorpus.com/v1/text/<set>.json, CC BY 4.0, already credited in the app). Pure functions: the requests, the
// cache and the files are in build-card-text.mjs. Tests: test-card-text.mjs.
//
// A card is paired only when sure (card-data rule 6), in this order:
//  1. its own id: CardCorpus's ids/tcgdex.json (en, ja), else its TCGplayer picture's product in ids/tcgplayer.json (ja);
//     the Chinese catalogs by set code and number (zhs is built from the same source, zht has the same codes);
//  2. set and number, in a set proven to be numbered alike: at least 90% of 5 or more Pokémon with that number have the
//     same HP and type in both (where we have no HP, the same printed name). A Trainer or Energy there must be the same kind, and the same name when ours is Japanese.
//  3. a secret rare the source has no text for: its own set's card of the same name, HP and type (sameSetTwins).
// Either way a Pokémon whose HP both sides know and disagree on gets no text.

export const TEXT_FIELDS = ['id', 'attacks', 'abilities', 'effect', 'rules', 'flavor', 'evolvesFrom', 'weaknesses', 'resistances', 'retreat', 'subtype']

/** Energy types as letters (the app spells them out again: src/db/ops/cardText.ts, change both together); + is the printed plus of a GX/TAG TEAM cost */
export const LETTER = { Grass: 'G', Fire: 'R', Water: 'W', Lightning: 'L', Psychic: 'P', Fighting: 'F', Darkness: 'D', Metal: 'M', Fairy: 'Y', Dragon: 'N', Colorless: 'C', '+': '+', Plus: '+', '[plus]': '+' }
const unknown = new Set()
const letter = (t) => { if (!LETTER[t] && !unknown.has(t)) { unknown.add(t); console.warn(`::warning title=card text::unknown energy type ${t}`) } return LETTER[t] ?? '' }
const str = (s) => { const t = String(s ?? '').replace(/[​‌﻿]/g, '').trim(); return t || null }
/** '30＋' and '－30' as '30+' and '-30' */
const wide = (s) => str(String(s ?? '').normalize('NFKC'))
/** a GX attack's name ends in GX on every card; the source leaves it out of most Asian names and keeps it as the label */
const gx = (a) => (a.label === 'GX' && a.name && !/GX$/.test(a.name) ? `${a.name}GX` : str(a.name))
const list = (a) => (a.length ? a : null)

/** One CardCorpus `text` object → a row without its id (TEXT_FIELDS from `attacks` on), or null when it says nothing. */
export function textRow(t) {
  const abilities = (t.abilities ?? []).map(a => [str(a.label), str(a.name), str(a.text)])
  // the source repeats some Simplified cards' ability text as their first attack's effect: not that attack's text
  const said = new Set(abilities.map(a => a[2]).filter(Boolean))
  const attacks = (t.attacks ?? []).map(a => { const e = str(a.text); return [gx(a), (a.cost ?? []).map(letter).join(''), wide(a.damage), e && said.has(e) ? null : e] })
  const wr = (l) => list((l ?? []).map(w => [letter(w.type), wide(w.value)]))
  const row = [list(attacks), list(abilities), str((t.effect ?? []).join('\n')), list((t.rules ?? []).map(r => str(typeof r === 'string' ? r : r.text)).filter(Boolean)),
    str(t.flavor), str(t.evolvesFrom), wr(t.weakness), wr(t.resistance), t.kind === 'pokemon' ? t.retreat ?? null : null, str(t.subtype)]
  return row.slice(0, 9).some(v => v != null) ? row : null
}

/** CardCorpus loses some costs whole (Traditional Fairy attacks come as []): an empty cost takes `other`'s for that attack,
 *  found by name, else by place and damage. */
const fillCosts = (attacks, other) => attacks.map((a, i) => {
  if (a[1]) return a
  const b = other.find(o => o[0] === a[0]) ?? (other.length === attacks.length && other[i][2] === a[2] ? other[i] : null)
  return b?.[1] ? [a[0], b[1], a[2], a[3]] : a
})

/** `row` with its empty fields and attack costs taken from `other` (either may be missing): the source's words first, never poorer. */
export const fillRow = (row, other) => (!row ? other : !other ? row : row.map((v, i) => (i === 0 && Array.isArray(v) && Array.isArray(other[0]) ? fillCosts(v, other[0]) : v ?? other[i] ?? null)))

/** Which of our Pokémon share their printed attacks: the same Pokémon, HP and type (null: cannot be told) */
export const printKey = (c) => (c.category === 'Pokemon' && c.dexIds?.length && c.hp ? `${c.dexIds.join(',')}|${c.hp}|${c.types?.[0]}` : null)
/** A row's attacks as cost and damage, in any order: what no language changes. The sign after a number is left out (the
 *  source drops some ×). */
export const attackSign = (row) => (row[0] ?? []).map(a => `${[...a[1]].sort().join('')}:${String(a[2] ?? '').replace(/[^0-9]/g, '')}`).sort().join(' ')

const col = (f) => TEXT_FIELDS.indexOf(f) - 1
/** `row` with these fields replaced ({ attacks: …, effect: null }); null when nothing is left of it (subtype alone). */
export function setFields(row, fields) {
  const out = row ? [...row] : Array(TEXT_FIELDS.length - 1).fill(null)
  for (const [f, v] of Object.entries(fields)) out[col(f)] = v
  return out.slice(0, 9).some(v => v != null) ? out : null
}

/**
 * The source has wrong text on some cards (another print's, or another card's), and no text beats wrong text. `prints` =
 * the attackSigns of the other languages' cards with this card's printKey (undefined: none). → the row as it is; without
 * its Trainer text when that only repeats a Pokémon's rule box; or with only its flavour text (null without one) when the
 * Pokémon carries a Trainer's text or its attacks fit none of the other prints.
 */
export function checkPrint(card, row, prints) {
  if (card.category !== 'Pokemon') return row
  const effect = row[col('effect')]
  const boxed = effect != null && row[col('attacks')] && row[col('rules')]?.includes(effect)
  const wrong = (effect != null && !boxed) || (row[col('attacks')] && prints && !prints.has(attackSign(row)))
  if (wrong) return row[col('flavor')] == null ? null : setFields(null, { flavor: row[col('flavor')] })
  return boxed ? setFields(row, { effect: null }) : row
}

const KIND = { Pokemon: 'pokemon', Trainer: 'trainer', Energy: 'energy' }
/** a number without its leading zeros and case: '001' = '1' */
export const num = (n) => String(n ?? '').toLowerCase().replace(/^0+(?=.)/, '')
const nameKey = (n) => String(n ?? '').normalize('NFKC').replace(/\s/g, '').toLowerCase()
const JAPANESE = /[぀-ヿ一-鿿]/

/** Our card and a CardCorpus text entry: can they be the same card? HP and kind, as far as both are known. */
export function agrees(card, entry) {
  const t = entry.text
  if (KIND[card.category] && t.kind && KIND[card.category] !== t.kind) return false
  return !(card.hp && t.hp && Number(card.hp) !== Number(t.hp))
}

/** Is this set of ours numbered like that text file? (rule 2 above) */
export function sameNumbers(cards, entries) {
  const by = new Map(entries.map(e => [num(e.id), e]))
  let n = 0, ok = 0
  for (const c of cards) {
    const e = by.get(num(c.localId))
    if (c.category !== 'Pokemon' || !e?.text.hp || !(c.hp || JAPANESE.test(c.name))) continue
    n++
    if ((c.hp ? Number(c.hp) === Number(e.text.hp) : nameKey(c.name) === nameKey(e.text.name || e.name)) && (!c.types?.length || !e.text.types?.length || c.types[0] === e.text.types[0])) ok++
  }
  return n >= 5 && ok / n >= 0.9
}

/** Pairs one set's cards with one text file by number, when the two are numbered alike → Map(card id → entry). */
export function pairByNumber(cards, entries) {
  const out = new Map()
  if (!sameNumbers(cards, entries)) return out
  const by = new Map(entries.map(e => [num(e.id), e]))
  for (const c of cards) {
    const e = by.get(num(c.localId))
    if (!e || !agrees(c, e)) continue
    if ((c.category !== 'Pokemon' || !c.hp) && JAPANESE.test(c.name) && nameKey(c.name) !== nameKey(e.text.name || e.name)) continue
    out.set(c.id, e)
  }
  return out
}

const play = (row) => JSON.stringify([row[0], row[1], row[2], row[6], row[7], row[8]])
/**
 * Texts for a set's secret rares (numbered above `official`, the printed total) that have none, from the set's plain card: the
 * same name, kind, HP and type. Below the total two cards of one name are often two different cards, so those stay out; every such card with a text must say the same. Its flavour text stays out (a secret rare prints none).
 * `text` = Map(card id → row); → Map(card id → row).
 */
export function sameSetTwins(cards, text, official) {
  if (!official) return new Map()
  const key = (c) => [c.category, nameKey(c.name), c.hp, c.types?.[0]].join('|')
  const known = new Map(), out = new Map()
  for (const c of cards) if (text.has(c.id)) known.set(key(c), [...(known.get(key(c)) ?? []), text.get(c.id)])
  for (const c of cards) {
    const rows = !text.has(c.id) && /^\d+$/.test(c.localId) && Number(c.localId) > official && c.category !== 'Energy' && (c.category === 'Trainer' || c.hp) ? known.get(key(c)) : null
    if (!rows || rows.some(r => play(r) !== play(rows[0]))) continue
    out.set(c.id, rows[0].map((v, i) => (TEXT_FIELDS[i + 1] === 'flavor' ? null : v)))
  }
  return out
}

/** The CardCorpus set codes that may hold a set of ours: its own code, without the second listing's F (zht), a pair's
 *  half without its a/b (XY1a → XY1), and TCGdex's "SM1p" for SM1+. */
export function codesOf(setId) {
  const id = String(setId).replace(/^(zht|zhs|ja)-/, '')
  const plus = id.replace(/p$/i, '+')
  return [...new Set([id, id.replace(/(?: F|(?<=\d[a-zA-Z])F)$/, ''), plus, id.replace(/(?<=\d)[ab]$/, '')].map(s => s.toLowerCase()))]
}
