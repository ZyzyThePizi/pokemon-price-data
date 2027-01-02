#!/usr/bin/env node
// One-off fill of what CardCorpus's text files lack (above all the Japanese and Traditional Chinese flavour texts, and cards
// without any text) from type-null/PTCG-database (MIT; a crawl of the official Japanese and Taiwanese card searches, to 2026-09-29).
//   git clone --depth 1 --filter=blob:none --sparse https://github.com/type-null/PTCG-database.git x && (cd x && git sparse-checkout set data_jp data_tc)
//   node scripts/seed-card-text.mjs x [catalog/v2]        then: node scripts/build-card-text.mjs --seed card-text-seed.json
// Writes the seed ({ ja: { card id: row }, zht: … }, rows as in lib/card-text.mjs) into the current folder; it is not published:
// the text files keep what it gave. The build takes a whole row only for a card CardCorpus has no text for, else the empty fields. Pairing: Traditional by the official
// page number (it is in our picture's URL), Japanese by set and number in a set proven to be numbered alike.
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { agrees, codesOf, pairByNumber, textRow } from './lib/card-text.mjs'

const [src, dirArg] = process.argv.slice(2)
if (!src) { console.error('usage: node scripts/seed-card-text.mjs <PTCG-database> [catalog/v2]'); process.exit(2) }
const DIR = path.resolve(dirArg ?? 'catalog/v2')
const read = async (f) => JSON.parse(await readFile(f, 'utf8'))

const TYPE = { Electric: 'Lightning', Steel: 'Metal', Dark: 'Darkness', '妖': 'Fairy', '無': 'Colorless', '＋': '+' }
const NONE = /^(Void|0コスト)$/ // a free attack
const type = (t) => TYPE[t] ?? t
const costOf = (l) => (l ?? []).flatMap(c => String(c).replace(/\s+/g, '').replace('0コスト', '').split(/(?<=[妖無])|(?=[+＋])/)).filter(c => c && !NONE.test(c)).map(type)
// the crawl writes an energy symbol as its English word in Japanese text, and the site as 【火】 in Traditional; both become {Fire}
const ICON = { 草: 'Grass', 火: 'Fire', 水: 'Water', 雷: 'Lightning', 超: 'Psychic', 鬥: 'Fighting', 惡: 'Darkness', 鋼: 'Metal', 妖: 'Fairy', 龍: 'Dragon', 無: 'Colorless' }
const symbols = (s) => (s ?? '').replace(/(?<![A-Za-z{])(Grass|Fire|Water|Electric|Psychic|Fighting|Dark|Steel|Fairy|Dragon|Colorless)(?![A-Za-z}])/g, (_, t) => `{${type(t)}}`)
  .replace(/【([草火水雷超鬥惡鋼妖龍無])】/g, (_, t) => `{${ICON[t]}}`)
const damage = (d) => (d == null ? '' : typeof d === 'object' ? `${d.amount ?? ''}${d.suffix ?? ''}` : String(d))
const pairs = (w) => (w?.type ?? []).map(t => ({ type: type(t), value: w.value ?? '' }))
const plainName = (n) => String(n ?? '').replace(/^\[(VSTAR力量|特性)\]\s*/, '')
const power = (label, p) => (p ? [{ label, name: plainName(p.name), text: symbols(p.effect) }] : [])

/** one of the crawl's cards → a CardCorpus-like text entry */
function entry(j, ja) {
  const v = j.vstar_power, words = ja ? ['特性', 'ポケパワー', 'ポケボディー', '古代能力', 'VSTARパワー'] : ['特性', '寶可力量', '寶可體質', '古代能力', 'VSTAR力量']
  const attack = (a) => ({ cost: costOf(a.cost), name: plainName(a.name), damage: damage(a.damage), text: symbols(a.effect) })
  const pokemon = j.card_type === 'Pokémon'
  return { id: j.number, name: j.name, text: { name: j.name, kind: pokemon ? 'pokemon' : /エネルギー|能量/.test(j.card_type) ? 'energy' : 'trainer', hp: Number(j.hp) || null, types: (j.types ?? []).map(type),
    abilities: [...(j.abilities ?? []).flatMap(a => power(words[0], a)), ...power(words[1], j.poke_power), ...power(words[2], j.poke_body), ...power(words[3], j.ancient_trait),
      ...(v && v.type !== 'Attack' ? power(words[4], v) : [])],
    attacks: [...(j.attacks ?? []), ...(v?.type === 'Attack' ? [v] : [])].map(attack),
    effect: j.effect ? [symbols(j.effect)] : [], rules: j.rule_box ? [symbols(j.rule_box)] : [], weakness: pairs(j.weakness), resistance: pairs(j.resistance),
    retreat: j.retreat, flavor: j.flavor_text, evolvesFrom: Array.isArray(j.evolve_from) ? j.evolve_from[0] : j.evolve_from, subtype: null } }
}
const cardsOf = async (lang) => { const f = await read(path.join(DIR, `cards-${lang}.json`)); return f.rows.map(r => Object.fromEntries(f.fields.map((k, i) => [k, r[i]]))) }
const out = { ja: {}, zht: {} }

{
  const byPage = new Map()
  for (const d of await readdir(path.join(src, 'data_tc'))) for (const f of await readdir(path.join(src, 'data_tc', d))) {
    const j = await read(path.join(src, 'data_tc', d, f)); byPage.set(Number(/detail\/(\d+)/.exec(j.url ?? '')?.[1]), entry(j, false))
  }
  for (const c of await cardsOf('zht')) {
    const e = byPage.get(Number(/\/tw0*(\d+)\.png/.exec(c.image ?? '')?.[1])), row = e && agrees(c, e) && textRow(e.text)
    if (row) out.zht[c.id] = row
  }
}
{
  const byCode = new Map()
  for (const d of await readdir(path.join(src, 'data_jp'))) for (const f of await readdir(path.join(src, 'data_jp', d))) {
    const j = await read(path.join(src, 'data_jp', d, f)); if (j.number) byCode.set(d.toLowerCase(), [...(byCode.get(d.toLowerCase()) ?? []), entry(j, true)])
  }
  const bySet = new Map(); for (const c of await cardsOf('ja')) bySet.set(c.setId, [...(bySet.get(c.setId) ?? []), c])
  for (const [setId, cards] of bySet) for (const code of codesOf(setId)) {
    for (const [id, e] of pairByNumber(cards, byCode.get(code) ?? [])) { const row = textRow(e.text); if (row) out.ja[id] ??= row }
  }
}
await writeFile('card-text-seed.json', JSON.stringify(out))
console.log(`seed: ${Object.keys(out.ja).length} Japanese and ${Object.keys(out.zht).length} Traditional cards`)
