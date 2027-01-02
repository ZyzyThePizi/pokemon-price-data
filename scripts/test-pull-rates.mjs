// Run: node scripts/test-pull-rates.mjs
// Parsing rules on small fixtures, then the built file and the plan's cross-check figures.
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { jaRows, mergeRows, parseJaPage, pullSimRows, validRow } from './lib/pull-rates.mjs'

let bad = 0
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) bad++ }

const csv = 'set_id,set_name,rarity,rate_percent,confidence_interval_percent,cards_count,sample_size,source_url,source_checked_at\n' +
  'mega-evolution,Mega Evolution,Special Illustration Rare,0.99,0.27,10,5000,https://x.test/a,2026-11-04\n' +
  'mega-evolution,Mega Evolution,Ultra Rare,,,22,5000,https://x.test/a,2026-11-04\n' +
  'unknown-set,Unknown,Ultra Rare,5,,1,10,https://x.test/a,2026-11-04\n'
const en = pullSimRows(csv, { me01: new Set(['Special illustration rare']) })
ok(en.length === 1 && en[0].perPack === 0.0099 && en[0].rarity === 'Special illustration rare' && validRow(en[0]),
  'PullSim: our rarity name; rows without a rate or a known set are left out')

const tr = (...c) => `<tr>${c.map(x => `<td>${x}</td>`).join('')}</tr>`
const html = `<table>${tr('レアリティ', '封入確率')}</table><table>${tr('レアリティ', '種類', '封入確率')}` +
  tr('▼AR(アートレア)', '12種類', '1BOXに3枚確定') + tr('▼SR(グッズ)', '6種類', '1BOXに1枚確定') +
  tr('▼SR(ポケモン)', '12種類', '約80.0％') + tr('▼SAR', '6種類', '約28.0％') + tr('▼MUR', '1種類', '約1.0～2.0%') +
  tr('▼モンスターボールミラー', '153種類', '1BOXに約16枚') + '</table><p>調査数：約1,000BOX</p>'
const p = parseJaPage(html)
ok(p.boxes === 1000 && p.perBox.AR === 3 && Math.abs(p.perBox.SR - 1.8) < 1e-9, 'JA: sample read, SR rows add up')
ok(!('MUR' in p.perBox), 'JA: a range is left out')
const ja = jaRows('M4', html, {}, '2026-12-29')
const sar = ja.find(r => r.rarity === 'Special illustration rare')
ok(sar?.perPack === 0.009333 && sar.sample === 30000 && ja.every(validRow), 'JA: per box divided by packs per box')

const row = (setId, perPack) => ({ setId, lang: 'en', rarity: 'Ultra Rare', perPack })
const m = mergeRows([row('a', 0.1), row('b', 0.2)], [row('a', 0.3)], [row('c', 0.4)])
ok(m.map(r => r.perPack).join() === '0.3,0.2,0.4', 'merge: a set not read keeps its rows, the fixed table is added')

const file = new URL('../catalog/v2/pull-rates.json', import.meta.url)
if (existsSync(file)) {
  const rows = JSON.parse(await readFile(file, 'utf8'))
  ok(Array.isArray(rows) && rows.length && rows.every(validRow), `built file: ${rows.length} valid rows`)
  const sir = id => rows.find(r => r.setId === id && r.lang === 'en' && r.rarity === 'Special illustration rare')?.perPack
  ok(Math.round(1 / sir('me01')) === 101, 'Mega Evolution SIR 1 in 101')
  ok(Math.round(1 / sir('sv10')) === 94, 'Destined Rivals SIR 1 in 94')
  ok(Math.round(1 / sir('sv08')) === 87, 'Surging Sparks SIR 1 in 87')
  const fixed = JSON.parse(await readFile(new URL('../catalog/pull-rates-fixed.json', import.meta.url), 'utf8'))
  ok(fixed.every(validRow) && fixed.every(f => rows.some(r => r.setId === f.setId && r.rarity === f.rarity && r.perPack === f.perPack)), `fixed table: ${fixed.length} rows, all in the built file`)
} else console.log('skip built-file checks: run node scripts/build-pull-rates.mjs first')
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
