// Japanese sets TCGdex does not list at all (M7 Aura Seeker on 2026-12-09, and every deck, box, starter set and promo group
// TCGplayer has had since 1996). The relay's Japanese set list comes only from TCGdex, so without this they are missing.
// Owner (2026-12-09): "Add them as sets too": every TCGplayer Japanese group becomes a set, the decks under their own heading.
//
// A group is a new set only when TCGdex has no set for it (the first rule that hits says covered):
//   1 known     its group is already one an empty TCGdex set is filled from (ja-empty-sets.mjs)
//   2 code      its code (the prefix before the colon, or tcgcsv's abbreviation) is a TCGdex set id or abbreviation
//   3 name      its English title is a TCGdex set's English or own name
//   4 cards     a TCGdex set of the same release day has the same Pokémon on the same numbers (BW1 Black Collection is
//               TCGdex's BW1a, so no code or name agrees; the cards do). Needs the group's products.
// A group with no numbered card (a sealed-only listing) is not a set.
//
// Ids: M7-like expansions keep their code (so when TCGdex lists the set later, its row wins and this one is dropped, with
// the same card ids); everything else is `tcgp<groupId>`, which never collides and never changes.
// What the sources answered is cached in catalog/v2/ja-new-sets.json; the products and Limitless pages are written into
// ja-empty-sets.json's cache too, so fillEmptySets builds the cards without asking again.
import { readFile, writeFile } from 'node:fs/promises'
import { get, parseTcgplayer, parseLimitless, TCGCSV, LIMITLESS } from './ja-empty-sets.mjs'

const DAY = 864e5
const FRESH_NEW = 45 * DAY // a set younger than this is asked again every day (its secret rares arrive late)
const OLD_AGE = 30 * DAY
const SIMPLE = (s) => String(s ?? '').toLowerCase().replace(/\+/g, 'p').replace(/[^a-z0-9]+/g, '')
const TITLE = (s) => String(s ?? '').toLowerCase().replace(/^[^:]*:\s*/, '').replace(/pok[eé]mon/g, 'pokemon').replace(/[^a-z0-9]+/g, '')

export const DECK_SERIE = ['DECK', 'Decks, boxes and kits']
export const PROMO_SERIE = ['PROMO', 'Promos']

/** "M7: Aura Seeker" → "M7"; no prefix → null */
export const groupCode = (g) => /^([A-Za-z0-9+.-]+):\s/.exec(g.name ?? '')?.[1] ?? null
/** "M7: Aura Seeker" → "Aura Seeker" */
export const groupTitle = (g) => String(g.name ?? '').replace(/^[A-Za-z0-9+.-]+:\s*/, '').trim()

const SET_CODE = /^(M|SV|S|SM|XY|BW|DP|Pt|PCG|ADV|L)\d+[a-zA-Z]*$/i
const DECKISH = /\b(decks?|starter|box|boxes|kit|set|sets|combo|gift|collection sheet|battle|pack)\b/i
/** 'expansion' | 'promo' | 'deck': by its code and name (an expansion is a booster set with its own code) */
export function kindOf(g) {
  const code = groupCode(g)
  if (/promo/i.test(g.name) || /-P$/i.test(code ?? '')) return 'promo'
  if (code && SET_CODE.test(code) && !DECKISH.test(groupTitle(g))) return 'expansion'
  return 'deck'
}

/** the id a new set gets (see the header) */
export const setIdOf = (g, kind) => (kind === 'expansion' && groupCode(g) && /^[A-Za-z0-9]+$/.test(groupCode(g)) ? groupCode(g) : `tcgp${g.groupId}`)

/** the printed total: the commonest number after the slash among the cards */
function printedTotal(tcg) {
  const n = new Map()
  for (const t of tcg) if (t.of) n.set(t.of, (n.get(t.of) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

const dayDiff = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY

/**
 * Does a TCGdex set of the same release day (within 2) hold this group's cards? The Pokémon agree number by number
 * (card-data rule 6): at least 3 agree (or half of a small group) and at most 1 in 10 disagree.
 */
export function holdsSameCards(tcg, date, tdexSets, tdexCards, { dexEn, dexJa }) {
  for (const s of tdexSets) {
    if (!s.date || !date || dayDiff(s.date, date) > 2) continue
    const by = new Map((tdexCards.get(s.id) ?? []).map(c => [String(parseInt(c.localId, 10)), c]))
    let agree = 0, disagree = 0
    for (const t of tcg) {
      const c = by.get(t.number); if (!c) continue
      // TCGdex's own Pokédex number first (its Japanese names are sometimes English or garbled: the e-Card sets)
      const a = dexEn(t.name), b = c.dex?.[0] ?? dexJa(c.name)
      if (a != null && b != null) (a === b ? agree++ : disagree++)
    }
    if (agree >= Math.min(3, Math.ceil(tcg.length / 2)) && disagree <= agree / 10) return s.id
    // the same day, 20+ cards and the same count: the same set (a deck reuses a few cards of an expansion, never all)
    if (by.size >= 20 && Math.abs(by.size - tcg.length) <= 1 && disagree <= agree / 10) return s.id
  }
  return null
}

/**
 * The sets to add. Pure: `groups` tcgcsv's group list, `products` Map(groupId → parseTcgplayer result), `tdexSets`
 * [{ id, date, abbr, name, nameEn, serieId, serieName }], `tdexCards` Map(set id → [{ localId, name, dex? }]), `known` Set of
 * group ids already used, `dex` { dexEn, dexJa }.
 * @returns { sets: [{ group, id, kind, title, date, total, official, serie: [id, name], tcg }], covered: Map(groupId → why), need: [groupId] }
 *   `need` are the groups whose products must be fetched before the cards rule can decide.
 */
export function planNewSets({ groups, products, tdexSets, tdexCards, known, dex }) {
  const ids = new Set(), names = new Set()
  for (const s of tdexSets) {
    ids.add(SIMPLE(s.id)); if (s.abbr) ids.add(SIMPLE(s.abbr))
    for (const n of [s.name, s.nameEn]) if (n) names.add(TITLE(n))
  }
  const covered = new Map(), need = [], sets = []
  const taken = new Set()
  for (const g of groups) {
    if (known.has(g.groupId)) { covered.set(g.groupId, 'known'); continue }
    const code = groupCode(g)
    if ((code && ids.has(SIMPLE(code))) || (g.abbreviation && ids.has(SIMPLE(g.abbreviation)) && kindOf(g) === 'expansion')) { covered.set(g.groupId, 'code'); continue }
    if (names.has(TITLE(g.name))) { covered.set(g.groupId, 'name'); continue }
    const tcg = products.get(g.groupId)
    if (!tcg) { need.push(g.groupId); continue }
    if (!tcg.length) { covered.set(g.groupId, 'no cards'); continue }
    const date = String(g.publishedOn ?? '').slice(0, 10) || null
    const same = holdsSameCards(tcg, date, tdexSets, tdexCards, dex)
    if (same) { covered.set(g.groupId, `cards (${same})`); continue }
    const kind = kindOf(g)
    let id = setIdOf(g, kind)
    if (taken.has(SIMPLE(id)) || ids.has(SIMPLE(id))) id = `tcgp${g.groupId}`
    taken.add(SIMPLE(id))
    // an expansion sits in the series of the nearest earlier TCGdex set; decks and promos have headings of their own
    const earlier = tdexSets.filter(s => s.date && date && s.date <= date && s.serieId).sort((a, b) => (a.date < b.date ? 1 : -1))[0]
    const serie = kind === 'expansion' ? [earlier?.serieId ?? DECK_SERIE[0], earlier?.serieName ?? DECK_SERIE[1]] : kind === 'promo' ? PROMO_SERIE : DECK_SERIE
    sets.push({ group: g.groupId, id, kind, title: groupTitle(g) || g.name, code, date, total: tcg.length, official: printedTotal(tcg), serie, tcg })
  }
  return { sets, covered, need }
}

/** the set row (SET_FIELDS order: id lang name serieId serieName releaseDate total official logo symbol abbr pokellector nameEn parent) */
export const setRow = (s) => [s.id, 'ja', s.title, s.serie[0], s.serie[1], s.date, s.total, s.official ?? s.total, null, null, s.kind === 'expansion' ? s.code : null, null, s.title, null]

/** Limitless's set codes (the links of its Japanese card page) */
export function parseLimitlessCodes(html) {
  return new Set([...String(html ?? '').matchAll(/href="\/cards\/jp\/([A-Za-z0-9]+)"/g)].map(m => m[1]))
}

const readJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')) } catch { return null } }

/**
 * Finds the new sets, fetching what is missing (1.2 s apart, cached), and seeds the empty-sets cache so fillEmptySets
 * builds their cards from it. `tdexSets`/`tdexCards` as in planNewSets, `knownGroups` the groups already used.
 * @returns { rows: set rows, ids: Set, retired: Set (ids made last time and not now), made: [{ id, group, kind, title }], asked }
 */
export async function newJapaneseSets({ tdexSets, tdexCards, knownGroups, dex, cacheFile, emptyCacheFile, now = Date.now(), fetchSources = true }) {
  const cache = (await readJson(cacheFile)) ?? {}
  cache.products ??= {}
  let groups = cache.groups?.list ?? []
  if (fetchSources && (!cache.groups || now - cache.groups.at > DAY)) {
    const j = await get(`${TCGCSV}/groups`, true)
    if (j?.results?.length) { groups = j.results; cache.groups = { at: now, list: groups.map(g => ({ groupId: g.groupId, name: g.name, abbreviation: g.abbreviation, publishedOn: g.publishedOn })) } }
  }
  if (!groups.length) return { rows: [], ids: new Set(), retired: new Set(), made: [], asked: 0 }
  const products = new Map()
  const stale = (e, date) => !e || now - e.at > (date && now - Date.parse(date) < FRESH_NEW ? DAY : OLD_AGE) || e.tcg?.some(t => !('of' in t))
  const dateOf = new Map(groups.map(g => [g.groupId, String(g.publishedOn ?? '').slice(0, 10)]))
  for (const [id, e] of Object.entries(cache.products)) products.set(Number(id), e.tcg)
  let plan = planNewSets({ groups, products, tdexSets, tdexCards, known: knownGroups, dex }), asked = 0
  // groups the cheap rules did not settle: fetch their products (once; asked again by age), then decide
  for (const gid of plan.need) {
    if (!fetchSources) continue
    const j = await get(`${TCGCSV}/${gid}/products`, true); asked++
    if (j === undefined) continue // a failed request: ask again next build
    cache.products[gid] = { at: now, tcg: parseTcgplayer(j) }
    products.set(gid, cache.products[gid].tcg)
  }
  plan = planNewSets({ groups, products, tdexSets, tdexCards, known: knownGroups, dex })
  // the sets already made are asked again when stale (recent ones daily)
  const ids = new Set(), rows = [], made = []
  let limCodes = null
  const seeds = {}
  for (const s of plan.sets) {
    let e = cache.products[s.group]
    if (fetchSources && stale(e, s.date)) {
      const j = await get(`${TCGCSV}/${s.group}/products`, true); asked++
      if (j !== undefined) { e = cache.products[s.group] = { at: now, tcg: parseTcgplayer(j) }; s.tcg = e.tcg; s.total = e.tcg.length; s.official = printedTotal(e.tcg) }
    }
    // Japanese names and pictures: Limitless, only for an expansion it lists
    let lim = e?.lim ?? [], limitless = null
    if (s.kind === 'expansion' && s.code) {
      if (fetchSources) {
        limCodes ??= parseLimitlessCodes(await get(`${LIMITLESS}`, false))
        asked++
      }
      limitless = limCodes?.has(s.code) ? s.code : (e?.limitless ?? null)
      if (fetchSources && limitless && (!e?.limAt || now - e.limAt > (s.date && now - Date.parse(s.date) < FRESH_NEW ? DAY : OLD_AGE))) {
        const html = await get(`${LIMITLESS}/${encodeURIComponent(limitless)}?display=list`, false); asked++
        if (html !== undefined) { lim = parseLimitless(html); e.lim = lim; e.limAt = now; e.limitless = limitless }
      }
    }
    if (!s.tcg?.length) continue
    ids.add(s.id); rows.push(setRow(s)); made.push({ id: s.id, group: s.group, kind: s.kind, title: s.title })
    seeds[s.id] = { at: e?.at ?? now, group: s.group, limitless, tcg: s.tcg, lim }
  }
  // seed the empty-sets cache: fillEmptySets finds a fresh entry and builds the cards from it
  const empty = (await readJson(emptyCacheFile)) ?? { sets: {} }
  empty.sets ??= {}
  Object.assign(empty.sets, seeds)
  const retired = new Set((cache.made ?? []).map(m => m.id).filter(id => !ids.has(id)))
  for (const id of retired) delete empty.sets[id]
  cache.made = made
  if (fetchSources) { await writeFile(cacheFile, JSON.stringify(cache)); await writeFile(emptyCacheFile, JSON.stringify(empty)) }
  return { rows, ids, retired, made, asked, covered: plan.covered }
}
