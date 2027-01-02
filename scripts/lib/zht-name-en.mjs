// An English name for every Traditional-Chinese card (cards-zht.json "nameEn"), so the app shows "Charizard ex" under
// (or instead of) 噴火龍ex and the Pokédex never shows Chinese (owner, 2026-12-10). In order, the first that fits:
//  1. The Japanese card of the same set code and number (Taiwan's sets mirror Japan's: zht-S8-001 = S8-001), but only in a set
//     whose numbering is the same as Japan's: at least 90% of its Pokémon cards (5 or more) carry the same Pokédex number as the
//     Japanese twin. A Pokémon twin must also agree on the Pokédex number, a Trainer/Energy twin on the category.
//  2. The name the trusted twins of the same Chinese name agree on (two in three at least): a reprint in a set without a twin.
//  3. The table zht-names-en.json: Chinese name → English name, made once from the Simplified catalog (the same card's
//     CardCorpus English name, matched through a Traditional→Simplified character conversion, ambiguous names left out), plus
//     names found by hand (Japan-only cards, Taiwan-only wording). A name that is not there is a gap: the build prints them.
//  4. A Pokémon card with one Pokédex number and a plain name ("<region> <name><suffix>"): the species' English name from the
//     Pokédex, with the suffix and the region word.
// Never a wrong name for a right gap: a card nothing fits keeps null, and the build lists it.
const SUFFIXES = [['VMAX', ' VMAX'], ['VSTAR', ' VSTAR'], ['V-UNION', ' V-UNION'], ['GX', ' GX'], ['EX', ' EX'], ['ex', ' ex'], ['V', ' V'], ['◇', ' ◇']]
const REGIONS = [['阿羅拉', 'Alolan '], ['伽勒爾', 'Galarian '], ['洗翠', 'Hisuian '], ['帕底亞', 'Paldean '], ['超級', 'Mega ']]
// "<Hop's>…" owners that appear in Taiwan's names
const OWNERS = { 赫普: "Hop's", 火箭隊: "Team Rocket's", 大吾: "Steven's", 瑪俐: "Marnie's" }
// zero-width marks and the form note after a line break ("無極汰那VMAX\n[無極巨化]") are not part of a name
const clean = (n) => String(n ?? '').replace(/[​-‏⁠﻿]/g, '').replace(/\s*\n[\s\S]*$/, '').trim()

/** "<Team Rocket's>" + a plain Chinese name with one Pokédex number → "Team Rocket's Nidoran♂ ex", else null */
export function fromDex(name, dexIds, speciesEn) {
  if (!Array.isArray(dexIds) || dexIds.length !== 1) return null
  const base = speciesEn.get(dexIds[0]); if (!base) return null
  let n = clean(name), owner = '', region = ''
  const o = /^<(.+?)的>/.exec(n)
  if (o) { if (!OWNERS[o[1]]) return null; owner = `${OWNERS[o[1]]} `; n = n.slice(o[0].length) }
  for (const [zh, en] of REGIONS) if (n.startsWith(zh)) { region = en; n = n.slice(zh.length).trim(); break }
  let suffix = ''
  for (const [zh, en] of SUFFIXES) if (n.endsWith(zh) && n.length > zh.length) { suffix = en; n = n.slice(0, -zh.length); break }
  // what is left must be a species name only: no owner, no pair, no word of a Trainer
  if (!n || /[的&＆<>「」\s]/.test(n)) return null
  return `${owner}${region}${base}${suffix}`
}

/**
 * Fills `nameEn` of Traditional cards. `cards` are rows in `fields` order (mutated); `ja` is cards-ja.json ({fields, rows});
 * `table` maps a Chinese name to English; `speciesEn` is Map(dex → English species). Returns the counts and the gaps.
 */
export function fillNamesEn(cards, fields, ja, table, speciesEn) {
  const x = Object.fromEntries(fields.map((f, i) => [f, i]))
  const j = Object.fromEntries(ja.fields.map((f, i) => [f, i]))
  const twinOf = new Map(ja.rows.map(r => [String(r[j.id]).toLowerCase(), r]))
  const twin = (r) => { const m = /^zht-(.+?)-(\w+)$/.exec(r[x.id]); return m ? twinOf.get(`${m[1]}-${m[2]}`.toLowerCase()) : undefined }
  const sameDex = (a, b) => { const p = (a ?? []).join(), q = (b ?? []).join(); return !p || !q || p === q }
  // 1 which sets are numbered like their Japanese set
  const stat = new Map()
  for (const r of cards) {
    if (r[x.category] !== 'Pokemon' || !r[x.dexIds]) continue
    const c = twin(r); if (!c || !c[j.dexIds]) continue
    const s = stat.get(r[x.setId]) ?? { n: 0, ok: 0 }; s.n++; if (sameDex(r[x.dexIds], c[j.dexIds])) s.ok++; stat.set(r[x.setId], s)
  }
  const trusted = (setId) => { const s = stat.get(setId); return !!s && s.n >= 5 && s.ok / s.n >= 0.9 }
  const direct = (r) => {
    if (!trusted(r[x.setId])) return null
    const c = twin(r)
    if (!c || !c[j.nameEn] || c[j.category] !== r[x.category] || (r[x.category] === 'Pokemon' && !sameDex(r[x.dexIds], c[j.dexIds]))) return null
    return c[j.nameEn]
  }
  // 2 the name every trusted twin of one Chinese name agrees on
  const votes = new Map()
  for (const r of cards) {
    const e = direct(r); if (!e) continue
    const m = votes.get(r[x.name]) ?? new Map(); m.set(e, (m.get(e) ?? 0) + 1); votes.set(r[x.name], m)
  }
  const voted = new Map()
  for (const [n, m] of votes) { const a = [...m].sort((p, q) => q[1] - p[1]); const tot = a.reduce((s, p) => s + p[1], 0); if (a[0][1] * 3 >= tot * 2) voted.set(n, a[0][0]) }
  const by = { twin: 0, voted: 0, table: 0, dex: 0 }, gaps = new Map()
  for (const r of cards) {
    const e = direct(r); let how = 'twin', v = e
    if (!v) { how = 'voted'; v = voted.get(r[x.name]) }
    if (!v) { how = 'table'; v = table[r[x.name]] ?? table[clean(r[x.name])] }
    if (!v && r[x.category] === 'Pokemon') { how = 'dex'; v = fromDex(r[x.name], r[x.dexIds], speciesEn) }
    if (v) { r[x.nameEn] = v; by[how]++ } else { r[x.nameEn] = null; gaps.set(r[x.name], (gaps.get(r[x.name]) ?? 0) + 1) }
  }
  return { by, gaps, trustedSets: [...stat.keys()].filter(trusted).length }
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * The official page's Pokédex number is wrong on some cards (SV6 is shifted by one from card 66: Poochyena says Mightyena).
 * When a card's English name does not hold its Pokédex species, the species the name does hold (the longest) replaces it.
 * Returns [{ id, from, to }] of what changed; tag teams (no dex) and names holding no species stay as they are.
 */
export function fixDexFromNames(cards, fields, speciesEn) {
  const x = Object.fromEntries(fields.map((f, i) => [f, i]))
  const all = [...speciesEn].map(([dex, name]) => [dex, norm(name)]).filter(([, n]) => n.length >= 3).sort((a, b) => b[1].length - a[1].length)
  const changed = []
  for (const r of cards) {
    if (r[x.category] !== 'Pokemon' || !r[x.nameEn] || !Array.isArray(r[x.dexIds]) || r[x.dexIds].length !== 1) continue
    const n = norm(r[x.nameEn]), have = norm(speciesEn.get(r[x.dexIds][0]))
    if (have && n.includes(have)) continue
    const hit = all.find(([, name]) => n.includes(name))
    if (!hit) continue
    changed.push({ id: r[x.id], from: r[x.dexIds][0], to: hit[0] })
    r[x.dexIds] = [hit[0]]
  }
  return changed
}
