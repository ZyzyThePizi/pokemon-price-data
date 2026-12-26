// The ball and mirror prints of the Traditional Chinese catalog (2026-12-23).
// The official list gives each parallel print its own page under the plain card's number (SV2a: 210 cards + 153 Poké Ball
// prints = 363), so our catalog already holds them as `zht-SV2a-001b`, with their own picture, but called them plain ('n').
// CardCorpus (zh-hant set files, CC BY 4.0, already credited in the app) names each number's patterns. The two lists are
// independent and must agree number by number; where they don't, a print stays as it was. No card is added or removed.
const FINISH = { poke_ball: 'r:pokeball', love_ball: 'r:loveball', friend_ball: 'r:friendball', quick_ball: 'r:quickball',
  dusk_ball: 'r:duskball', team_rocket_logo_mirror_holo: 'r:team-rocket', energy_symbol: 'r:energy', mirror_holo: 'r:mirror' }
// Not here: CardCorpus's `master_ball` (18 of SV2a's cards, with the plain card's picture). The official list and product
// page know only the Poké Ball pattern, so a Master Ball is not taken from it.
const IGNORED = new Set(['master_ball'])

export const API = 'https://pokemon.cardcorpus.com/v1/sets'
/** 'SV2a F' and 'SV11BF' are the site's second listing of SV2a and SV11B */
export const baseCode = (code) => String(code).replace(/(?: F|(?<=\d[a-zA-Z])F)$/, '')
const pad = (n) => (/^\d+$/.test(n) ? String(n).padStart(3, '0') : String(n))

/** a CardCorpus set file → { number: [print codes] }, balls before the energy pattern (the official order of the pages) */
export function printsOf(file) {
  const out = {}
  for (const c of file?.cards ?? []) {
    const par = (c.variants ?? []).filter(v => v.role === 'parallel' && !IGNORED.has(v.finish))
    if (!par.length) continue
    if (par.some(v => !FINISH[v.finish])) { console.warn(`::warning title=zht unknown finish::${c.set} ${c.id}: ${par.map(v => v.finish).join(', ')}`); continue }
    out[pad(c.id)] = [...new Set(par.map(v => FINISH[v.finish]))].sort((a, b) => (a === 'r:energy') - (b === 'r:energy'))
  }
  return out
}

/** the official doubles by set code: { SV2a: Map(number → [rows b, c…]) }. A double has the plain card's name and rarity. */
export function doublesOf(cards) {
  const plain = new Map(), sets = new Map()
  for (const r of cards) if (r[0] === `${r[1]}-${r[2]}`) plain.set(r[0], r)
  for (const r of cards) {
    const p = plain.get(`${r[1]}-${r[2]}`)
    if (!p || p === r || p[3] !== r[3] || p[4] !== r[4]) continue
    const code = r[1].slice('zht-'.length)
    if (!sets.has(code)) sets.set(code, new Map())
    const nums = sets.get(code); nums.set(r[2], [...(nums.get(r[2]) ?? []), r])
  }
  return sets
}

/** Names the doubles' prints in place; `prints` = the cache, { base code: { at, cards: printsOf() } }. → { named, left } */
export function applyPrints(cards, prints) {
  let named = 0, left = 0
  for (const [code, nums] of doublesOf(cards)) {
    const of = prints[baseCode(code)]?.cards
    for (const [num, rows] of nums) {
      const codes = of?.[num]
      // one double = one pattern; two = a ball (or Rocket) page followed by the energy page, as M2a's 118 pictures show
      const sure = codes?.length === rows.length && (codes.length === 1 || (codes.length === 2 && codes[1] === 'r:energy'))
      if (!sure) { left += rows.length; continue }
      rows.forEach((r, i) => { r[12] = [[codes[i], null]]; named++ })
    }
  }
  return { named, left }
}

/** Reads the set files the doubles need into `cache` (kept 30 days; a failed read keeps what we had).
 *  `getJson(url)` → parsed JSON, or null/undefined on failure. */
export async function refreshPrints(cards, cache, getJson, now = Date.now()) {
  const want = [...new Set([...doublesOf(cards).keys()].map(baseCode))].filter(c => !(now - cache[c]?.at < 30 * 864e5))
  if (!want.length) return
  const list = await getJson(`${API}/zh-hant.json`)
  if (!list?.sets?.length) { console.warn('zht: CardCorpus set list unread: the prints stay as cached'); return }
  for (const code of want) {
    const slug = list.sets.find(s => s.code === code)?.id.split('/')[1]
    const file = slug ? await getJson(`${API}/zh-hant/${slug}.json`) : null
    if (!file?.cards?.length) continue
    const cards2 = printsOf(file)
    // a source that lost patterns never empties ours
    cache[code] = { at: now, cards: { ...cache[code]?.cards, ...cards2 } }
  }
}
