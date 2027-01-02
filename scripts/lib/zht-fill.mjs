// Two repairs of the Traditional Chinese card list (2026-12-24), pure functions (test: scripts/test-zht-fill.mjs).
//
// 1 One set, one code. The first fill came from type-null/PTCG-database, which names a set by the mark in the card's
//   picture path ("SV2a F", "SV11BF", "SVO"); the official search page names seven of them otherwise ("SV2a", "SV11B",
//   "SVOM"). The same detail pages were then listed under both codes: 1,057 cards twice. `mergeRenamed` folds a code the
//   search page does not know into the listed set that holds its pages.
// 2 The secret rares. The official card search lists the Sun & Moon and Sword & Shield sets (AC1a … S12a) only up to about the printed total
//   (S4: 100 cards on 5 pages, no 101/100), though the cards were printed ("s4 F 101/100 SR" on the scan). CardCorpus's
//   zh-hant list (CC BY 4.0, already credited) has them, with a picture of the Chinese card. `missingOf` keeps the numbers a
//   set lacks, `fillRows` turns them into rows. The official row always wins: a number it lists is never taken from here.
import { API } from './zht-prints.mjs'

const PICTURE = 'https://img.cardcorpus.com/s1/960'
const CATEGORY = { pokemon: 'Pokemon', trainer: 'Trainer', energy: 'Energy' }
const CJK = /[㐀-鿿]/
export const padNum = (n) => (/^\d+$/.test(n) ? String(n).padStart(3, '0') : String(n))
const lower = (s) => String(s).toLowerCase()

/** Folds the sets whose code the search page does not list into the listed set holding most of their pages.
 *  Changes `cache.sets`; returns { old code: new code } of this run. Without a search page (`listed` empty) nothing moves. */
export function mergeRenamed(cache, listed) {
  const moved = {}
  if (!listed.size) return moved
  for (const [code, s] of Object.entries(cache.sets)) {
    if (listed.has(code) || !s.ids?.length) continue
    let best = null
    for (const other of listed) {
      const have = new Set(cache.sets[other]?.ids ?? []); if (!have.size) continue
      const same = s.ids.filter(id => have.has(id)).length
      if (same * 2 > s.ids.length && (!best || same > best.same)) best = { other, same }
    }
    if (best) { moved[code] = best.other; delete cache.sets[code] }
  }
  return moved
}

/** Old card id → new card id for a set folded away. The second listing gave every page the same number and letter; an id the
 *  kept set does not have (a page the site replaced shifted the letters) goes to its plain number. */
export function moveOf(id, from, to, has) {
  const next = `zht-${to}${id.slice(`zht-${from}`.length)}`
  if (has(next)) return next
  const plain = next.replace(/[a-z]$/, '')
  return has(plain) ? plain : null
}

/** CardCorpus's English name → the Chinese one: the basic energies, and names read off the card's scan (2026-12-24) that no other
 *  Traditional card in the catalog carries under the same English wording. */
const NAMES = { 'Grass Energy': '基本草能量', 'Fire Energy': '基本火能量', 'Water Energy': '基本水能量', 'Lightning Energy': '基本雷能量',
  'Psychic Energy': '基本超能量', 'Fighting Energy': '基本鬥能量', 'Darkness Energy': '基本惡能量', 'Metal Energy': '基本鋼能量',
  'Rapid Strike Style Mustard': '馬士德 連擊流', 'Sordward & Shielbert': '索德與西爾迪', 'Boost Shake': '搖搖奶昔', 'Cara Liss': '茂詩',
  'Gym Trainer': '道館訓練家', 'Roller Skater': '溜冰手', "Judge's Whistle": '裁判口哨' }
/** The catalog writes "Naganadel GX", CardCorpus "Naganadel-GX" (once "Naganadel -GX"). */
const plainGx = (en) => en && en.replace(/\s*-GX$/, ' GX')
const SUFFIX = /( VMAX| VSTAR| V-UNION| V| GX| ex)$/
const REGION = [['Galarian ', '伽勒爾 '], ['Hisuian ', '洗翠 '], ['Alolan ', '阿羅拉 ']]

/** The numbers only: an energy without a number has another made-up id in each list (GRA, gra, gra-basic-grass-energy). */
const numbered = (c) => /^\d+$/.test(c.id)

/** The cards of a CardCorpus set file whose number `have` (a Set of our local ids) lacks, compact for the cache. */
export function missingOf(file, have) {
  return (file?.cards ?? []).filter(c => numbered(c) && !have.has(padNum(c.id))).map(c => ({
    n: padNum(c.id), name: c.name, en: c.englishName ?? null, rarity: /\(([^)]+)\)\s*$/.exec(c.rarity ?? '')?.[1] ?? null,
    cat: CATEGORY[c.cardType] ?? 'Trainer', by: c.credit ?? c.artists?.[0]?.name ?? null, mark: c.regulationMark ?? null,
    dex: (c.species ?? []).map(s => s.id).filter(Number.isInteger), image: c.picture?.front?.image ?? null,
  }))
}

/** Reads the set files of the sets CardCorpus lists more numbers for than we have into `cache` ({ code: { at, cards } },
 *  kept 30 days; a failed read keeps what we had). `have` = Map(code → Set of local ids). */
export async function refreshMissing(have, cache, getJson, now = Date.now()) {
  const list = await getJson(`${API}/zh-hant.json`)
  if (!list?.sets?.length) { console.warn('zht: CardCorpus set list unread: the filled cards stay as cached'); return }
  const byCode = new Map(list.sets.map(s => [lower(s.code), s]))
  for (const [code, nums] of have) {
    if (/-P$/i.test(code)) continue // promos: numbers repeat and carry no total, and no second list confirms them
    const s = byCode.get(lower(code))
    if (!s || s.cardCount <= nums.size || (now - cache[code]?.at < 30 * 864e5 && cache[code].count === s.cardCount)) continue
    const file = await getJson(`${API}/zh-hant/${s.id.split('/')[1]}.json`)
    if (!file?.cards?.length) continue
    cache[code] = { at: now, count: s.cardCount, cards: missingOf(file, nums) }
  }
}

/**
 * The rows for the cached missing cards. `cards`: our rows so far (with English names), `ja`: cards-ja.json.
 * Name: CardCorpus gives many secret rares in English only, so the Chinese name comes from our own card of the same English
 * name (the same set first, then the name most cards agree on), then by the Japanese twin's English name, then from the
 * species' Chinese name and the suffix. A card without a picture is left out until the source has one: one missing picture would
 * mark the whole set "partial" in the app (no set completion, no set XP). HP, type and stage: the Japanese card of the same code and
 * number when its Pokédex numbers agree, else our same-set card of the same name.
 */
export function fillRows(cards, fields, ja, cache) {
  const x = Object.fromEntries(fields.map((f, i) => [f, i])), j = Object.fromEntries(ja.fields.map((f, i) => [f, i]))
  const twins = new Map(ja.rows.map(r => [lower(r[j.id]), r]))
  const ids = new Set(cards.map(r => r[x.id])), sets = new Set(cards.map(r => r[x.setId]))
  const same = new Map(), all = new Map()
  for (const r of cards) {
    if (!r[x.nameEn] || !CJK.test(r[x.name])) continue
    const en = lower(plainGx(r[x.nameEn])), k = `${r[x.setId]}|${en}`
    if (!same.has(k)) same.set(k, r)
    const v = all.get(en) ?? new Map(); v.set(r[x.name], (v.get(r[x.name]) ?? 0) + 1); all.set(en, v)
  }
  const nameOf = (setId, en) => {
    if (!en) return null
    if (NAMES[en]) return NAMES[en]
    const votes = [...(all.get(lower(en)) ?? [])].sort((a, b) => b[1] - a[1])
    return same.get(`${setId}|${lower(en)}`)?.[x.name] ?? votes[0]?.[0] ?? null
  }
  const speciesName = (en) => {
    const suffix = SUFFIX.exec(en)?.[1]; if (!suffix) return null
    let base = en.slice(0, -suffix.length), region = ''
    for (const [e, zh] of REGION) if (base.startsWith(e)) { region = zh; base = base.slice(e.length) }
    const zh = nameOf(null, base)
    return zh ? `${region}${zh}${suffix.trim()}` : null
  }
  const out = [], stat = { added: 0, twin: 0, twinDiffers: [], latin: [], noPicture: [] }
  for (const [code, { cards: extra }] of Object.entries(cache)) {
    const setId = `zht-${code}`
    if (!sets.has(setId)) continue
    for (const c of extra) {
      const id = `${setId}-${c.n}`
      if (ids.has(id)) continue // the official list has it by now
      if (!c.image) { stat.noPicture.push(id); continue }
      ids.add(id)
      const pokemon = c.cat === 'Pokemon'
      let en = plainGx(c.en ?? (CJK.test(c.name) ? null : c.name))
      const own = en ? same.get(`${setId}|${lower(en)}`) : null
      let t = twins.get(lower(`${code}-${c.n}`))
      if (t && (t[j.category] !== c.cat || (pokemon && c.dex.length && t[j.dexIds]?.length && String(t[j.dexIds]) !== String(c.dex)))) { stat.twinDiffers.push(id); t = null }
      if (t) stat.twin++
      let name = CJK.test(c.name) ? c.name : nameOf(setId, en)
      // the same card under the catalog's own English wording ("Zinnia's Resolution"): that wording leads
      if (!name && t?.[j.nameEn] && (name = nameOf(setId, t[j.nameEn]))) en = t[j.nameEn]
      name ??= (pokemon && speciesName(en)) || c.name
      if (!CJK.test(name)) stat.latin.push(`${id} ${name}`)
      const row = Array(fields.length).fill(null)
      const from = (f) => (pokemon ? t?.[j[f]] ?? own?.[x[f]] ?? null : null)
      Object.entries({ id, setId, localId: c.n, name, rarity: c.rarity, category: c.cat, illustrator: c.by, dexIds: pokemon && c.dex.length ? c.dex : null,
        types: from('types'), hp: from('hp'), stage: from('stage'), image: `${PICTURE}/${c.image}.avif`, variants: [['n', null]], attacks: [], abilities: [],
        regulationMark: c.mark, nameEn: en ?? t?.[j.nameEn] ?? null }).forEach(([f, v]) => { row[x[f]] = v })
      out.push(row); stat.added++
    }
  }
  return { rows: out, stat }
}
