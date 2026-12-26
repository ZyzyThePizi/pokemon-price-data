// Is a released set missing from the catalog or the scanner? Runs last in the daily catalog job, after the commit, and
// fails it when one is (GitHub mails the owner); what it found is in catalog/v2/missing-sets.json. The McDonald's set of
// 2026-11 was missing for six weeks and nothing said so.
//
//   dates     a TCGplayer expansion, McDonald's set or numbered group whose release day passed and that the catalog lacks
//             (TCGplayer lists sets months ahead: ME07 with 2027-02-06 since November; English and Japanese)
//   listed    one of Pokéllector's newest sets whose cards the catalog lacks (independent of TCGplayer and TCGdex)
//   scanner   a set out for 3 days with pictures the scan index does not hold
// A set gets GRACE days first. A set that must stay out goes into ACCEPTED with its reason.
//
// node scripts/check-new-sets.mjs [--report]     --report: always exit 0
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { cardIndex, holder } from './lib/en-new-sets.mjs'
import { groupCode, groupTitle, kindOf } from './lib/ja-new-sets.mjs'

const DAY = 864e5, GRACE = 3, NEWEST = 12, SCAN_DAYS = 120
const ACCEPTED = {} // 'en:<TCGplayer group id>' / '<en|ja>:<Pokéllector slug>' / 'scan:<lang>:<set id>': why it stays out

const simple = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '')

/** Pure: everything read from disk in, [{ key, kind, name, date?, why }] out (test-en-new-sets.mjs) */
export function missingSets({ sets, cards, enGroups, jaGroups, pokellector, scanned, before = {}, now = Date.now() }) {
  const out = [], F = Object.fromEntries(sets.fields.map((n, i) => [n, i]))
  const late = (d) => d && now - Date.parse(d) > GRACE * DAY
  const names = { en: new Set(), ja: new Set() }, codes = { en: new Set(), ja: new Set() }
  for (const r of sets.rows) {
    for (const n of [r[F.name], r[F.nameEn]]) if (n) names[r[F.lang]]?.add(simple(n))
    for (const c of [r[F.id], r[F.abbr]]) if (c) codes[r[F.lang]]?.add(simple(c))
  }
  const has = (lang, title, code) => names[lang].has(simple(title)) || (code && codes[lang].has(simple(code)))
  // 1. release days (last 400 days: older groups without cards are sealed products and leftovers)
  const recent = (d) => late(d) && now - Date.parse(d) < 400 * DAY
  const future = new Set()
  for (const [id, g] of Object.entries(enGroups)) {
    if (g.date && Date.parse(g.date) > now) { future.add(simple(g.name.replace(/^[^:]*:\s*/, ''))); continue }
    if (!recent(g.date) || /^in /.test(g.why)) continue
    const expansion = /^(ME|SV)\d+:|^McDonald/i.test(g.name)
    const made = enGroups[id].why === 'new set' && sets.rows.some(r => r[F.lang] === 'en' && r[F.releaseDate] === g.date && r[F.id] && g.ids?.includes(r[F.id]))
    if (made || (g.why !== 'new set' && !expansion) || has('en', g.name.replace(/^[^:]*:\s*/, ''))) continue
    out.push({ key: `en:${id}`, kind: 'dates', name: g.name, date: g.date, why: g.why })
  }
  for (const g of jaGroups) {
    const d = String(g.publishedOn ?? '').slice(0, 10)
    if (Date.parse(d) > now) { future.add(simple(groupTitle(g))); continue }
    if (recent(d) && kindOf(g) === 'expansion' && !has('ja', groupTitle(g), groupCode(g))) out.push({ key: `ja:${g.groupId}`, kind: 'dates', name: g.name, date: d, why: 'no cards yet' })
  }
  // 2. Pokéllector's newest sets
  const seen = {}
  for (const [lang, pk] of Object.entries(pokellector)) {
    if (!pk) continue
    const f = Object.fromEntries(pk.setFields.map((n, i) => [n, i])), at = pk.setFields.indexOf('lastScrapedAt')
    const index = cardIndex(cards[lang].rows.map(r => (lang === 'ja' ? Object.assign([...r], { 3: r[18] ?? r[3] }) : r)))
    const newest = Math.max(...pk.sets.map(s => Date.parse(s[at]) || 0))
    for (const s of pk.sets) {
      if (s[f.sortOrder] >= NEWEST || newest - Date.parse(s[at]) > 14 * DAY) continue // old, or withdrawn by Pokéllector
      const list = (pk.cards[s[0]] ?? []).map(c => ({ number: String(parseInt(c[0], 10)), name: c[1] }))
      if (list.length < 5 || future.has(simple(s[f.setName])) || has(lang, s[f.setName].replace(/\s*\((20\d\d)\)/, ' $1'), lang === 'ja' ? s[f.setCode] : null) || holder(list, index)) continue
      const key = `${lang}:${s[0]}`, first = before.seen?.[key] ?? new Date(now).toISOString().slice(0, 10)
      seen[key] = first
      out.push({ key, kind: 'listed', name: s[f.setName], date: first, why: `Pokéllector lists ${list.length} cards`, waiting: !late(first) })
    }
  }
  // 3. the scanner
  for (const r of scanned ? sets.rows : []) {
    const d = r[F.releaseDate]
    if (!late(d) || now - Date.parse(d) > SCAN_DAYS * DAY) continue
    const lang = r[F.lang], mine = cards[lang].rows.filter(c => c[1] === r[F.id] && c[11])
    const lacks = mine.filter(c => !scanned.has(`${lang}:${c[0]}`)).length
    if (lacks) out.push({ key: `scan:${lang}:${r[F.id]}`, kind: 'scanner', name: r[F.name], date: d, why: `${lacks} of ${mine.length} pictured cards are not in the scan index` })
  }
  return { missing: out.filter(m => !ACCEPTED[m.key]), seen }
}

const readJson = async (f, or = null) => { try { return JSON.parse(await readFile(f, 'utf8')) } catch { return or } }

async function main() {
  const V2 = 'catalog/v2', OUT = `${V2}/missing-sets.json`
  const cache = await readJson(`${V2}/en-new-sets.json`, {}), before = await readJson(OUT, {})
  const enGroups = { ...(cache.groups_seen ?? {}) }
  for (const m of cache.made ?? []) if (enGroups[m.group]) enGroups[m.group] = { ...enGroups[m.group], ids: [...(enGroups[m.group].ids ?? []), m.id] }
  const dir = existsSync('scan/v3/ids.json') ? 'scan/v3' : 'scan/v2', ids = await readJson(`${dir}/ids.json`)
  const scanned = ids && new Set(ids.ids.map((id, i) => `${i >= ids.jaFrom ? 'ja' : 'en'}:${id}`))
  for (const ch of ids?.chunks ?? []) ch.ids.forEach((id, i) => scanned.add(`${ch.langs[i] === 'j' ? 'ja' : 'en'}:${id}`))
  const { missing, seen } = missingSets({
    sets: await readJson(`${V2}/sets.json`), cards: { en: await readJson(`${V2}/cards-en.json`), ja: await readJson(`${V2}/cards-ja.json`) },
    enGroups, jaGroups: (await readJson(`${V2}/ja-new-sets.json`))?.groups?.list ?? [],
    pokellector: { en: await readJson('catalog/pokellector_en.json'), ja: await readJson('catalog/pokellector_jp.json') }, scanned, before,
  })
  // a group list that stopped arriving would hide every new set
  if (!(Date.now() - cache.at < 3 * DAY)) missing.push({ key: 'source:tcgcsv', kind: 'source', name: 'TCGplayer group list (tcgcsv.com)', why: 'no answer for 3 days' })
  await writeFile(OUT, JSON.stringify({ missing, seen }, null, 1) + '\n')
  for (const m of missing) console.log(`${m.waiting ? 'waiting' : process.env.GITHUB_ACTIONS ? '::error::missing' : 'MISSING'} ${m.kind}: ${m.name} (${m.key}${m.date ? ', ' + m.date : ''}): ${m.why}`)
  const loud = missing.filter(m => !m.waiting)
  console.log(`${loud.length} released sets missing, ${missing.length - loud.length} waiting`)
  if (loud.length && !process.argv.includes('--report')) process.exit(1)
}
if (process.argv[1]?.endsWith('check-new-sets.mjs')) await main()
