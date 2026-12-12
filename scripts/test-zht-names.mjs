// English names for Traditional cards (lib/zht-name-en.mjs), no network: `node scripts/test-zht-names.mjs`
import { fillNamesEn, fixDexFromNames, fromDex } from './lib/zht-name-en.mjs'

let failed = 0
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) failed++ }

const F = ['id', 'setId', 'localId', 'name', 'category', 'dexIds', 'nameEn']
const JF = ['id', 'setId', 'localId', 'name', 'category', 'dexIds', 'nameEn']
const species = new Map([[1, 'Bulbasaur'], [2, 'Ivysaur'], [3, 'Venusaur'], [4, 'Charmander'], [5, 'Charmeleon'], [6, 'Charizard'], [7, 'Squirtle'], [29, 'Nidoran♀'], [32, 'Nidoran♂'], [122, 'Mr. Mime']])
// a Japanese set X1 whose 6 Pokémon agree with the Taiwan set X1, and one X2 numbered differently
const ja = { fields: JF, rows: [
  ...[1, 2, 3, 4, 5, 6].map((d, i) => [`X1-00${i + 1}`, 'X1', `00${i + 1}`, 'ja', 'Pokemon', [d], species.get(d)]),
  ['X1-007', 'X1', '007', 'ja', 'Trainer', null, 'Great Ball'],
  ['X2-001', 'X2', '001', 'ja', 'Trainer', null, 'Wrong Twin'],
  ...[1, 2, 3, 4, 5, 6].map((d, i) => [`X2-01${i}`, 'X2', `01${i}`, 'ja', 'Pokemon', [d + 1], 'Other']),
] }
const cards = [
  ...[1, 2, 3, 4, 5, 6].map((d, i) => [`zht-X1-00${i + 1}`, 'zht-X1', `00${i + 1}`, `名${d}`, 'Pokemon', [d], null]),
  ['zht-X1-007', 'zht-X1', '007', '高級球', 'Trainer', null, null],
  ['zht-X3-001', 'zht-X3', '001', '高級球', 'Trainer', null, null], // a set with no twin: the name's vote
  ['zht-X2-001', 'zht-X2', '001', '怪訪客', 'Trainer', null, null], // a set numbered differently: its twin is not trusted
  ['zht-X3-002', 'zht-X3', '002', '妙蛙種子V', 'Pokemon', [1], null], // the Pokédex fallback
  ['zht-X3-003', 'zht-X3', '003', '怪名字', 'Trainer', null, null], // nothing fits: a gap
  ...[1, 2, 3, 4, 5, 6].map((d, i) => [`zht-X2-01${i}`, 'zht-X2', `01${i}`, `別${d}`, 'Pokemon', [d], null]),
]
const r = fillNamesEn(cards, F, ja, { 怪訪客: 'Odd Visitor' }, species)
const en = (id) => cards.find(c => c[0] === id)[6]
ok(en('zht-X1-003') === 'Venusaur', 'twin: a trusted set takes the Japanese twin\'s English name')
ok(en('zht-X1-007') === 'Great Ball' && en('zht-X3-001') === 'Great Ball', 'twin and vote: a Trainer in a set without a twin gets the name its trusted twins agree on')
ok(en('zht-X2-001') === 'Odd Visitor', 'a set numbered differently: the wrong twin ("Wrong Twin") is not used, the table is')
ok(en('zht-X3-002') === 'Bulbasaur V', 'Pokédex: species + suffix')
ok(en('zht-X3-003') === null && r.gaps.has('怪名字'), 'nothing fits: null and listed as a gap')
ok(r.trustedSets === 1, 'one set of three is numbered like Japan')

ok(fromDex('<火箭隊的>尼多蘭', [29], species) === "Team Rocket's Nidoran♀", 'fromDex: a Team Rocket owner')
ok(fromDex('阿羅拉 小拳石', [1], species) === 'Alolan Bulbasaur', 'fromDex: a region word')
ok(fromDex('超級妙蛙花ex', [3], species) === 'Mega Venusaur ex', 'fromDex: Mega and ex')
ok(fromDex('臺北的皮卡丘', [25], species) === null, 'fromDex: a Trainer word in the name is not guessed')
ok(fromDex('妙蛙種子V', [1, 2], species) === null && fromDex('A&B GX', [1], species) === null, 'fromDex: two Pokémon is not guessed')

// the official page's shifted Pokédex number
const sh = [['a', 's', '1', 'x', 'Pokemon', [3], 'Bulbasaur'], ['b', 's', '2', 'x', 'Pokemon', [1], 'Bulbasaur ex'], ['c', 's', '3', 'x', 'Pokemon', [5], 'Super Rod'], ['d', 's', '4', 'x', 'Pokemon', null, 'Charmander & Squirtle GX']]
const ch = fixDexFromNames(sh, F, species)
ok(ch.length === 1 && ch[0].id === 'a' && sh[0][5][0] === 1, 'dex: a number that disagrees with the English name is corrected')
ok(sh[1][5][0] === 1 && sh[2][5][0] === 5 && sh[3][5] === null, 'dex: agreeing numbers, names with no species and tag teams stay')

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
