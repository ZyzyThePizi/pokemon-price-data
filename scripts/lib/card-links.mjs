// "The same card in other languages" and each card's painting, from CardCorpus (CC BY 4.0). Pure functions: the release,
// the files and the guards are in build-card-links.mjs. Tests: test-card-links.mjs.
// A CardCorpus card is named '<set id>|<card id>' here. Our cards: { id, lang, category, dexIds, hp, illustrator }.

export const cardKey = (p) => `${p.set}|${p.id}`
/** whose card a group is judged by, and ties go to the smallest id */
const PRIORITY = { en: 0, ja: 1, zht: 2, zhs: 3 }
const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/** Reads one painting file into `into` = { groups: union-find, english: card → its published English print }.
 *  Joined: each list of `cards` (one card with its reprints, parallels and languages), and every print's own links
 *  (the same card redrawn sits in another painting's list). */
export function readPainting(painting, into) {
  for (const list of painting.cards ?? []) for (const c of list) into.groups.join(cardKey(list[0]), cardKey(c))
  for (const [set, prints] of Object.entries(painting.prints ?? {})) for (const [id, p] of Object.entries(prints)) {
    const key = `${set}|${id}`, l = p.links ?? {}
    for (const to of [...Object.values(l.counterparts ?? {}), ...(l.reprintOf ? [l.reprintOf] : []), ...(l.reprints ?? []), ...(l.parallels ?? [])]) into.groups.join(key, cardKey(to))
    if (l.counterparts?.english) into.english.set(key, cardKey(l.counterparts.english))
  }
}

export function unionFind() {
  const up = new Map()
  const find = (k) => {
    let r = k
    while (up.has(r)) r = up.get(r)
    while (up.has(k) && up.get(k) !== r) { const n = up.get(k); up.set(k, r); k = n }
    return r
  }
  return { find, join: (a, b) => { const x = find(a), y = find(b); if (x !== y) up.set(x, y) } }
}

const apart = (a, b) => a?.length && b?.length && !a.some(d => b.includes(d))
/** Can two of our cards be one card? The same kind, and Pokédex numbers that meet (as far as both sides know). */
export const compatible = (a, b) => !(a.category && b.category && a.category !== b.category) && !apart(a.dexIds, b.dexIds)

/** '1999', '1999-06' or '1999-06-16' → days, or null */
const day = (d) => { const [y, m = 7, dd = 1] = String(d ?? '').split('-').map(Number); return y ? Date.UTC(y, m - 1, dd) / 864e5 : null }
const gap = (a, b) => { const x = day(a), y = day(b); return x == null || y == null ? Infinity : Math.abs(x - y) }

/**
 * `ours` = our paired cards, each with `key` (its CardCorpus card). `info` = Map(key → { painting, released }).
 * → { rows: [id, link, art, en] for the groups of 2+ of our cards, refused: [[id, reference id]], hp: [[id, id, hp, hp]] }
 */
export function linkRows(ours, links, info) {
  const groups = new Map()
  for (const c of ours) { const g = links.groups.find(c.key); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c) }
  const kept = [], refused = [], hp = []
  for (const list of groups.values()) {
    list.sort((a, b) => PRIORITY[a.lang] - PRIORITY[b.lang] || byId(a.id, b.id))
    const [ref, ...others] = list
    const members = [ref]
    for (const c of others) {
      if (!compatible(ref, c)) { refused.push([c.id, ref.id]); continue }
      members.push(c)
      if (ref.hp && c.hp && Number(ref.hp) !== Number(c.hp)) hp.push([ref.id, c.id, ref.hp, c.hp])
    }
    if (members.length > 1) kept.push(members)
  }
  kept.sort((a, b) => byId(a.map(c => c.id).sort(byId)[0], b.map(c => c.id).sort(byId)[0]))
  const rows = []
  kept.forEach((members, i) => {
    const english = members.filter(c => c.lang === 'en') // already by id
    for (const c of members) rows.push([c.id, i + 1, info.get(c.key)?.painting ?? null, c.lang === 'en' ? null : englishPick(c, english, links, info)])
  })
  return { rows: rows.sort((a, b) => byId(a[0], b[0])), refused, hp }
}

/** The English print to show for a card: the published counterpart, else one with the same painting, closest in
 *  release date; null when its group has no English card of ours. */
export function englishPick(card, english, links, info) {
  if (!english.length) return null
  const published = english.find(e => e.key === links.english.get(card.key))
  if (published) return published.id
  const mine = info.get(card.key) ?? {}
  const same = english.filter(e => mine.painting && info.get(e.key)?.painting === mine.painting)
  const far = (e) => gap(mine.released, info.get(e.key)?.released)
  return (same.length ? same : english).reduce((best, e) => (far(e) < far(best) ? e : best)).id
}

const spell = (name) => String(name).normalize('NFKC').toLowerCase().replace(/[\s_.]+/g, ' ').trim()

/** name → the one spelling of it: the one most of our cards already carry, else as given */
export function spellings(ours) {
  const seen = new Map()
  for (const c of ours) if (c.illustrator) {
    const k = spell(c.illustrator), m = seen.get(k) ?? seen.set(k, new Map()).get(k)
    m.set(c.illustrator, (m.get(c.illustrator) ?? 0) + 1)
  }
  const best = new Map([...seen].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1] || byId(a[0], b[0]))[0][0]]))
  return (name) => best.get(spell(name)) ?? name
}

/** [id, painting | null, artist | null] for every paired card with a painting, or with an artist we lack.
 *  `info` = Map(key → { painting, artists: [names] }). */
export function artRows(ours, info, one) {
  const rows = []
  for (const c of ours) {
    const i = info.get(c.key)
    const artist = !c.illustrator && i?.artists?.length ? i.artists.map(one).join(' & ') : null
    if (i?.painting || artist) rows.push([c.id, i.painting ?? null, artist])
  }
  return rows.sort((a, b) => byId(a[0], b[0]))
}
