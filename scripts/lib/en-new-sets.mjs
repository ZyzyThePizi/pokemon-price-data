// English sets TCGdex does not list (McDonald's Collection 2026, out 2026-11 and still missing on 2026-12-24; the three
// Pokémon TCG Classic decks of 2023). The relay's English set list came only from TCGdex, so a set TCGdex skips never
// reached the catalog, the app or the scanner. The second list is TCGplayer's groups (tcgcsv.com, category 3), as
// ja-new-sets.mjs does for Japanese; names are checked against Pokéllector's set, which also gives symbol and pictures.
//
// Most English groups TCGdex lacks are no sets: Trick or Trade, Prize Packs, Battle Academy, World Championship decks,
// blister and league promos reprint other sets' cards under their old numbers. So a group is a new set only when
//   - it is released (publishedOn), and no catalog set holds its cards (same names on the same numbers), and
//   - it has its OWN numbering: 8 in 10 of its cards print one total ("001/015") and 8 in 10 of those numbers are there.
// Everything else is listed with its reason in the cache (`groups_seen`), for check-new-sets.mjs.
//
// Ids: as TCGdex would name the set (McDonald's 2026 → 2026me, "ME07: …" → me07), else tcgp<groupId>. When TCGdex adds
// the set under any other id, tcgdexAliases() renames TCGdex's to ours: people own cards under the published ids.
import { readFile, writeFile } from 'node:fs/promises'
import { get } from './ja-empty-sets.mjs'
import { KNOWN_EN_GROUPS } from './tcgplayer-images.mjs'

const TCGCSV = 'https://tcgcsv.com/tcgplayer/3'
const DAY = 864e5
const FRESH = 45 * DAY // a set younger than this is asked again every day
const OLD = 30 * DAY
const OWN = 0.8 // the share that makes "own numbering" and "the same cards"

const simple = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '')
const nameOf = (s) => simple(String(s ?? '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/^basic\s+/i, ''))
const day = (g) => String(g.publishedOn ?? '').slice(0, 10) || null
const numOf = (s) => (/^\d+/.exec(String(s ?? '')) ? String(parseInt(s, 10)) : null)

// One group, several numbered decks: 3 × 001–034. `from` is the deck's first product id, a "(CLC)" tag wins over it;
// `cm` its Cardmarket expansion (the Japanese decks 5527–5529 hold the same card names, so no vote can tell).
export const SPLIT = {
  23323: [
    { id: 'clv', tag: 'CLV', name: 'Pokémon TCG Classic: Venusaur', from: 0, cm: 5530 },
    { id: 'clc', tag: 'CLC', name: 'Pokémon TCG Classic: Charizard', from: 527936, also: [528028], cm: 5531 },
    { id: 'clb', tag: 'CLB', name: 'Pokémon TCG Classic: Blastoise', from: 527985, cm: 5532 },
  ],
}

const TYPES = { grass: 'Grass', fire: 'Fire', water: 'Water', lightning: 'Lightning', psychic: 'Psychic', fighting: 'Fighting',
  dark: 'Darkness', darkness: 'Darkness', metal: 'Metal', fairy: 'Fairy', dragon: 'Dragon', colorless: 'Colorless' }
const STAGES = { basic: 'Basic', stage1: 'Stage1', stage2: 'Stage2', mega: 'MEGA', megaevolution: 'MEGA', break: 'BREAK', vmax: 'VMAX', vstar: 'VSTAR', vunion: 'V-UNION', baby: 'Baby' }
const RARITIES = ['Common', 'Uncommon', 'Rare', 'Holo Rare', 'Ultra Rare', 'Secret Rare', 'Shiny rare', 'Amazing Rare', 'Radiant Rare',
  'Classic Collection', 'Double rare', 'Illustration rare', 'Special illustration rare', 'Hyper rare', 'Shiny Ultra Rare', 'ACE SPEC Rare', 'Mega Hyper Rare', 'Mega Attack Rare']
const RARITY = new Map(RARITIES.map(r => [r.toLowerCase(), r]))
const FINISH = { Normal: 'n', Holofoil: 'h', 'Reverse Holofoil': 'r' }

/** TCGplayer's product list → its numbered cards, one per product */
export function parseProducts(json) {
  const out = []
  for (const p of json?.results ?? []) {
    const e = Object.fromEntries((p.extendedData ?? []).map(x => [x.name, String(x.value)]))
    if (!e.Number) continue // sealed
    const text = Object.entries(e)
    const type = e['Card Type'] ?? e.CardType ?? null
    out.push({
      id: p.productId, number: numOf(e.Number), of: Number(/\/\s*0*(\d+)\s*$/.exec(e.Number)?.[1]) || null,
      name: p.name.replace(/\s+-\s+\S*\d\S*\s*$/, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/\[([^\]]+)\]/, '($1)').trim(),
      tag: /\(([^)]*)\)/.exec(p.name)?.[1] ?? null,
      rarity: e.Rarity ?? null, type, hp: Number(e.HP) || null, stage: e.Stage ?? null, img: p.imageCount > 0,
      attacks: text.filter(([k]) => /^Attack \d/.test(k)).map(([, v]) => v.replace(/^\s*(\[[^\]]*\]\s*)+/, '').split(/<|\r|\n|\s\(\d|\s-\s/)[0].trim()).filter(Boolean),
      abilities: [/Ability\s*(?:<\/strong>)?\s*[—–:-]+\s*([^<\r\n]+)/.exec(e.CardText ?? '')?.[1]?.trim()].filter(Boolean),
    })
  }
  return out
}

/** The total most cards print, when the group is numbered on its own; null for a collection of reprints. */
export function ownTotal(cards) {
  if (cards.length < 5) return null
  const n = new Map()
  for (const c of cards) if (c.of && c.number) n.set(c.of, (n.get(c.of) ?? 0) + 1)
  const [total, hits] = [...n].sort((a, b) => b[1] - a[1])[0] ?? []
  if (!total || hits < cards.length * OWN) return null
  const numbers = new Set(cards.filter(c => c.of === total && Number(c.number) <= total).map(c => c.number))
  return numbers.size >= total * OWN ? total : null
}

/**
 * The catalog set (Map set id → Map number → name) that already holds these cards, or null. Two sets may share them:
 * TCGdex keeps a trainer kit's two decks apart, TCGplayer has one group for both.
 */
export function holder(cards, catalog) {
  const enough = Math.max(3, cards.length * OWN)
  const hits = [...catalog].map(([id, by]) => [id, new Set(cards.filter(c => by.get(c.number) === nameOf(c.name)))]).sort((a, b) => b[1].size - a[1].size)
  if (!hits.length) return null
  const [id, first] = hits[0]
  if (first.size >= enough) return id
  if (first.size < cards.length * 0.35) return null
  const second = hits.slice(1).find(([, h]) => h.size >= cards.length * 0.35 && new Set([...first, ...h]).size >= enough)
  return second ? `${id} + ${second[0]}` : null
}
/** card rows → Map set id → Map number → name, for holder() */
export function cardIndex(rows, skip = new Set()) {
  const out = new Map()
  for (const r of rows) {
    if (skip.has(r[1]) || !numOf(r[2])) continue
    if (!out.has(r[1])) out.set(r[1], new Map())
    out.get(r[1]).set(numOf(r[2]), nameOf(r[3]))
  }
  return out
}

/** Our name and id for a group: { id, name, serie: [id, name] | null } */
export function identify(g, serie) {
  const mcd = /^McDonald's\b.*?\b(20\d\d)\b/i.exec(g.name)
  if (mcd) return { id: `${mcd[1]}${serie?.[0] ?? 'mc'}`, name: `McDonald's Collection ${mcd[1]}`, serie: ['mc', "McDonald's Collection"], pad: 0 }
  const code = /^((?:ME|SV)\d+):\s*(.+)$/i.exec(g.name)
  if (code) return { id: code[1].toLowerCase(), name: code[2].trim(), serie, pad: 3 }
  return { id: `tcgp${g.groupId}`, name: g.name.replace(/^[A-Z0-9.]+:\s*/i, '').trim(), serie, pad: 3 }
}

/** Pokéllector's set with these cards (8 in 10 names agree by number, the same count), or null */
export function pokellectorSet(cards, pk) {
  if (!pk) return null
  for (const s of pk.sets) {
    if (Math.abs((s[6] ?? 0) - cards.length) > 1) continue
    const by = new Map((pk.cards[s[0]] ?? []).map(c => [numOf(c[0]), c]))
    if (cards.filter(c => nameOf(by.get(c.number)?.[1]) === nameOf(c.name)).length < cards.length * OWN) continue
    return { slug: s[0], symbol: s[4] ? pk.symbolBase + s[4] : null, pictures: new Map([...by].filter(([, c]) => c[2]).map(([n, c]) => [n, pk.imageBase + c[2]])) }
  }
  return null
}

/** One card row (CARD_FIELDS order, build-ciac-catalog.mjs) */
function cardRow(set, c, picture) {
  const w = simple(c.type), type = TYPES[w] ?? null
  const category = c.hp ? 'Pokemon' : /energy/.test(w) ? 'Energy' : type ? 'Pokemon' : 'Trainer'
  const pokemon = category === 'Pokemon'
  const localId = c.number.padStart(set.pad, '0')
  const energy = category === 'Energy' ? TYPES[simple(/^(?:Basic )?(\w+) Energy$/.exec(c.name)?.[1])] ?? null : null
  return [`${set.id}-${localId}`, set.id, localId, c.name, RARITY.get(String(c.rarity).toLowerCase()) ?? 'None', category, null, null,
    pokemon && type ? [type] : energy ? [energy] : null, pokemon ? c.hp : null, pokemon ? STAGES[simple(c.stage)] ?? null : null,
    picture ?? (c.img ? `https://tcgplayer-cdn.tcgplayer.com/product/${c.id}_400w.jpg` : null),
    (c.finish?.length ? c.finish : ['n']).map(f => [f, null]), pokemon ? c.attacks : [], pokemon ? c.abilities : [], null, null]
}

const readJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')) } catch { return null } }

/** TCGdex's sets that are ones we published first: Map TCGdex set id → our set. An empty shell is no set (value null: skip it). */
export function tcgdexAliases(details, made) {
  const out = new Map()
  for (const m of made ?? []) for (const d of details) {
    if (out.has(d.id)) continue
    const by = new Map((d.cards ?? []).map(c => [numOf(c.localId), nameOf(c.name)]))
    const same = m.cards.filter(c => by.get(c.number) === nameOf(c.name)).length
    if (same >= m.cards.length * OWN) out.set(d.id, m)
    else if (d.id === m.id && !d.cards?.length) out.set(d.id, null)
  }
  return out
}

/** Our card id for a TCGdex card of an aliased set: the number we published, else TCGdex's own */
export function ownCardId(m, localId) {
  const n = numOf(localId)
  const mine = m.cards.find(c => c.number === n && /^\d+$/.test(String(localId)))
  return `${m.id}-${mine ? n.padStart(m.pad, '0') : localId}`
}

/**
 * The sets to add. `sets` the English set rows so far (TCGdex's), `cards` every catalog card row known (this and the last
 * build), `pk` Pokéllector's English file. A source that does not answer keeps what the cache had.
 * @returns { rows: set rows, cards: card rows, made: [{ id, group, name, date, pad, cm, cards }], asked }
 */
export async function newEnglishSets({ sets, cards, pk, cacheFile, now = Date.now(), fetchJson = (u) => get(u, true) }) {
  const cache = (await readJson(cacheFile)) ?? {}
  cache.groups_seen ??= {}; cache.made ??= []
  const ours = new Set(cache.made.map(m => m.id)), listed = new Set(sets.map(r => r[0]))
  const catalog = cardIndex(cards, new Set([...ours].filter(id => !listed.has(id))))
  let asked = 0
  const groups = (await fetchJson(`${TCGCSV}/groups`))?.results ?? []
  asked++
  const made = new Map(cache.made.map(m => [m.id, m]))
  const names = new Set(sets.filter(r => !ours.has(r[0])).map(r => simple(r[2])))
  for (const g of groups) {
    const date = day(g), seen = cache.groups_seen[g.groupId]
    const title = simple(g.name.replace(/^[A-Z0-9& ]+(:|\s-)\s*/i, ''))
    if (names.has(title) || names.has(simple(g.name))) { cache.groups_seen[g.groupId] = { name: g.name, date, why: 'in TCGdex (name)', at: now }; continue }
    if (KNOWN_EN_GROUPS.has(g.groupId)) { cache.groups_seen[g.groupId] = { name: g.name, date, why: 'in the catalog (mapped by hand)', at: now }; continue }
    const wasNew = seen?.why === 'new set'
    // a coming set is asked again from its release on; a group's date can move
    const due = !seen || seen.date !== date && !(date > new Date(now - 2 * DAY).toISOString().slice(0, 10)) || now - seen.at > (date && Math.abs(now - Date.parse(date)) < FRESH ? DAY / 2 : OLD)
    if (!due) continue
    const j = await fetchJson(`${TCGCSV}/${g.groupId}/products`); asked++
    if (j === undefined) continue // no answer: ask again next build
    const all = parseProducts(j), total = ownTotal(all)
    const mark = (why) => { cache.groups_seen[g.groupId] = { name: g.name, date, why, cards: all.length, at: now } }
    if (!all.length) { mark('no numbered cards'); continue }
    const held = holder(all, catalog)
    if (held) { mark(`in the catalog (${held})`); continue }
    if (!total) { if (!wasNew) mark('no numbering of its own'); continue }
    if (!date || Date.parse(date) > now) { mark('not released'); continue }
    mark('new set')
    const finish = new Map()
    for (const p of (await fetchJson(`${TCGCSV}/${g.groupId}/prices`))?.results ?? []) {
      const f = FINISH[p.subTypeName]
      if (f) finish.set(p.productId, [...new Set([...(finish.get(p.productId) ?? []), f])].sort((a, b) => 'nhr'.indexOf(a) - 'nhr'.indexOf(b)))
    }
    asked++
    const before = sets.filter(r => r[5] && r[5] <= date && !['mc', 'tk', 'PROMO'].includes(r[3])).sort((a, b) => (a[5] < b[5] ? 1 : -1))[0]
    const serie = before ? [before[3], before[4]] : null
    const parts = SPLIT[g.groupId]?.map(s => ({ ...s, serie, pad: 3, abbr: s.tag })) ?? [{ ...identify(g, serie), abbr: g.abbreviation || null }]
    for (const part of parts) {
      const mine = parts.length === 1 ? all : all.filter(c => {
        const byTag = parts.find(p => p.tag === c.tag)
        return (byTag ?? parts.find(p => p.also?.includes(c.id)) ?? [...parts].reverse().find(p => c.id >= p.from)) === part
      })
      const byNumber = new Map()
      for (const c of mine.sort((a, b) => a.id - b.id)) {
        if (!c.number || byNumber.has(c.number)) continue // a later product on a number is another print of the card
        const { tag: _t, ...keep } = c
        const old = made.get(part.id)?.cards.find(x => x.number === c.number)
        byNumber.set(c.number, { ...keep, finish: finish.get(c.id) ?? old?.finish ?? ['n'] })
      }
      let id = part.id
      const clash = made.get(id) ? made.get(id).group !== g.groupId : listed.has(id)
      if (clash) id = `tcgp${g.groupId}`
      made.set(id, { id, group: g.groupId, name: part.name, date, serie: part.serie, abbr: part.abbr, total, pad: part.pad, cm: part.cm ?? null,
        cards: [...byNumber.values()].sort((a, b) => a.number - b.number) })
    }
  }
  if (groups.length) cache.at = now
  cache.made = [...made.values()]
  const rows = [], out = []
  for (const m of cache.made) {
    if (listed.has(m.id)) continue // TCGdex has it by now
    const p = pokellectorSet(m.cards, pk)
    rows.push([m.id, 'en', m.name, m.serie?.[0] ?? null, m.serie?.[1] ?? null, m.date, m.cards.length, m.total, null, p?.symbol ?? null, m.abbr, p?.slug ?? null, null, null])
    for (const c of m.cards) out.push(cardRow(m, c, p?.pictures.get(c.number) ?? null))
  }
  await writeFile(cacheFile, JSON.stringify(cache))
  return { rows, cards: out, made: cache.made, asked }
}

/**
 * Cardmarket ids left open on our sets: TCGplayer misnames some attacks ("Combustion Burning" for Combustion Chain), so the
 * usual name + attacks key misses. In the set's own expansion (known, or where most of its matched cards are) a card takes
 * the one free product of its name, when it is the only such card. Returns how many it filled.
 */
export function matchByName(cards, made, products) {
  const P = Object.fromEntries(products.fields.map((k, i) => [k, i]))
  const base = (s) => nameOf(String(s).replace(/\s*\[.*$/, '').replace(/\s+Lv\.\s*\d+$/i, '').replace(/\s+-\s+.*$/, ''))
  const moves = (s) => (/\[(.*)\]\s*$/.exec(s)?.[1] ?? '').split('|').map(x => x.trim()).filter(Boolean)
  const exp = new Map(products.rows.map(r => [r[P.idProduct], r[P.idExpansion]]))
  let n = 0
  for (const m of made) {
    const mine = cards.filter(r => r[1] === m.id)
    const votes = new Map()
    for (const r of mine) { const e = exp.get(r[12].find(v => v[1])?.[1]); if (e) votes.set(e, (votes.get(e) ?? 0) + 1) }
    const [top, hits] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? []
    const e = m.cm ?? (hits > mine.length / 2 ? top : null)
    if (!e) continue
    const used = new Set(mine.flatMap(r => r[12].map(v => v[1])))
    const free = products.rows.filter(r => r[P.idExpansion] === e && r[P.idCategory] === 51 && !used.has(r[P.idProduct]))
    const open = mine.filter(r => !r[12].some(v => v[1]))
    for (const r of open) {
      const ps = free.filter(p => base(p[P.name]) === nameOf(r[3]))
      if (ps.length !== 1 || open.filter(x => nameOf(x[3]) === nameOf(r[3])).length !== 1) continue
      r[12] = r[12].map(v => (/^[nhr]$/.test(v[0]) ? [v[0], ps[0][P.idProduct], 'm'] : v))
      // Cardmarket writes the moves as printed (read on Chandelure, Lucario and Metagross, 2026-12-24): abilities, then attacks
      const as = moves(ps[0][P.name]), k = r[14]?.length ?? 0
      if (as.length && as.length === k + (r[13]?.length ?? 0)) { r[14] = as.slice(0, k); r[13] = as.slice(k) }
      n++
    }
  }
  return n
}
