// The English sets TCGdex does not list, on made-up answers, no network: `node scripts/test-en-new-sets.mjs`
import { mkdtemp, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { newEnglishSets, tcgdexAliases, ownCardId, matchByName, parseProducts, ownTotal, holder, SPLIT } from './lib/en-new-sets.mjs'
import { missingSets } from './check-new-sets.mjs'

let failed = 0
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) failed++ }
const now = Date.parse('2026-12-24'), DAY = 864e5
const NAMES = ['Decidueye', 'Chandelure', 'Palafin', 'Pikachu', 'Mimikyu', 'Lucario']
const product = (id, name, number, extra = {}) => ({ productId: id, name, imageCount: 1,
  extendedData: Object.entries({ Number: number, Rarity: 'Promo', 'Card Type': 'Fire', HP: '150', Stage: 'Stage 2', 'Attack 1': '[2R] Heat Blast (150)\r\n<br>Text', ...extra }).map(([name, value]) => ({ name, value })) })
const mcd = NAMES.map((n, i) => product(100 + i, n, `00${i + 1}/006`))
const groups = [
  { groupId: 1, name: "McDonald's Promos 2026", abbreviation: 'M26', publishedOn: '2026-11-06T00:00:00' },
  { groupId: 2, name: 'Trick or Trade BOOster Bundle 2026', abbreviation: 'TT', publishedOn: '2026-09-01T00:00:00' },
  { groupId: 3, name: 'ME07: Flowing Fists', abbreviation: 'FLO', publishedOn: '2027-02-06T00:00:00' },
  { groupId: 4, name: 'ME06: Delta Reign', abbreviation: 'DLR', publishedOn: '2026-11-06T00:00:00' },
  { groupId: 5, name: 'Renamed Old Set', abbreviation: 'OLD', publishedOn: '2020-01-01T00:00:00' },
]
const answers = {
  groups: { results: groups },
  '1/products': { results: mcd }, '1/prices': { results: mcd.map((p, i) => ({ productId: p.productId, subTypeName: i ? 'Holofoil' : 'Normal' })) },
  '2/products': { results: NAMES.map((n, i) => product(200 + i, n, `0${i + 10}/${150 + i * 7}`)) },
  '3/products': { results: NAMES.map((n, i) => product(300 + i, n + ' ex', `00${i + 1}/006`)) },
  '5/products': { results: ['Abra', 'Ekans', 'Onix', 'Muk', 'Jynx'].map((n, i) => product(500 + i, n, `00${i + 1}/005`)) },
}
let down = false
const asked = []
const fetchJson = async (u) => { const k = u.split('/tcgplayer/3/')[1]; asked.push(k); return down ? undefined : answers[k] ?? null }
const sets = [['me06', 'en', 'Delta Reign', 'me', 'Mega Evolution', '2026-11-05', 141, 103], ['old1', 'en', 'Old Set', 'x', 'X', '2020-01-01', 5, 5]]
const cards = ['Abra', 'Ekans', 'Onix', 'Muk', 'Jynx'].map((n, i) => [`old1-${i + 1}`, 'old1', String(i + 1), n])
const pk = { setFields: ['slug', 'seriesName', 'setName', 'setCode', 'symbolUrl', 'sortOrder', 'totalCards', 'lastScrapedAt'], symbolBase: 's/', imageBase: 'i/',
  sets: [['leak', '', "McDonald's Collection (2026)", 'M26', 'a.png', 0, 6, '2026-11-16'], ['right', '', "McDonald's Collection (2026)", 'M26', 'b.png', 1, 6, '2026-12-20']],
  cards: { leak: ['Bulbasaur', 'Rowlet', 'Sprigatito', 'Torchic', 'Piplup', 'Raichu'].map((n, i) => [String(i + 1), n, 'x.png']), right: NAMES.map((n, i) => [String(i + 1), n, `${n}.png`]) } }
const cacheFile = path.join(await mkdtemp(path.join(os.tmpdir(), 'en-new-')), 'c.json')
const run = (o = {}) => newEnglishSets({ sets, cards, pk, cacheFile, now, fetchJson, ...o })

let r = await run()
ok(r.rows.length === 1 && r.rows[0][0] === '2026me' && r.rows[0][2] === "McDonald's Collection 2026" && r.rows[0][3] === 'mc', 'a numbered group TCGdex lacks is one set, named as TCGdex names McDonald\'s sets')
ok(r.rows[0][11] === 'right' && r.cards[0][11] === 'i/Decidueye.png', 'its Pokéllector set is the one whose names agree, not the leaked one with the same name and code')
ok(r.cards.length === 6 && r.cards[0][0] === '2026me-1' && r.cards[0][12][0][0] === 'n' && r.cards[1][12][0][0] === 'h', 'cards, ids and finishes')
ok(r.cards[1][13][0] === 'Heat Blast' && r.cards[1][9] === 150 && r.cards[1][10] === 'Stage2', 'attack, HP and stage')
const why = async () => Object.fromEntries(Object.entries(JSON.parse(await readFile(cacheFile, 'utf8')).groups_seen).map(([k, v]) => [k, v.why]))
const w = await why()
ok(w[2] === 'no numbering of its own' && w[3] === 'not released' && /name/.test(w[4]) && w[5] === 'in the catalog (old1)', 'reprints, coming sets and sets the catalog holds are not added')
asked.length = 0
await run({ now: now + 3600e3 }); ok(asked.join() === 'groups', 'an hour later only the group list is asked')
down = true
r = await run({ now: now + 2 * DAY }); ok(r.cards.length === 6, 'a source that is down keeps the set')
down = false
r = await run({ now: Date.parse('2027-02-07') }); ok(r.rows.some(x => x[0] === 'me07'), 'a coming set arrives on its release day')

// TCGdex lists it later, under another id
const detail = { id: '2026mev', name: "McDonald's Collection 2026", cards: NAMES.map((name, i) => ({ id: `2026mev-00${i + 1}`, localId: `00${i + 1}`, name })) }
const alias = tcgdexAliases([detail, { id: 'x', cards: [{ localId: '1', name: 'Decidueye' }] }], r.made)
ok(alias.size === 1 && alias.get('2026mev').id === '2026me' && ownCardId(alias.get('2026mev'), '002') === '2026me-2', 'TCGdex\'s later copy takes our set and card ids')
ok(tcgdexAliases([{ id: '2026me', cards: [] }], r.made).get('2026me') === null, 'an empty TCGdex shell does not replace the set')
r = await run({ sets: [...sets, ['2026me', 'en', "McDonald's Collection 2026", 'mc']] }); ok(!r.rows.some(x => x[0] === '2026me'), 'and once listed it is not added twice')

// Cardmarket: a misnamed attack
const row = (id, name, cm) => [id, '2026me', id, name, 0, 0, 0, 0, 0, 0, 0, 0, [['h', cm]], ['Combustion Burning'], []]
const cs = [row('1', 'Decidueye', 11), row('2', 'Palafin', 12), row('3', 'Chandelure', null)]
const products = { fields: ['idProduct', 'name', 'idExpansion', 'idCategory'], rows: [[11, 'Decidueye [A]', 9, 51], [12, 'Palafin [B]', 9, 51], [13, 'Chandelure [Combustion Chain]', 9, 51], [14, 'Chandelure [X]', 8, 51]] }
ok(matchByName(cs, [{ id: '2026me' }], products) === 1 && cs[2][12][0][1] === 13 && cs[2][13][0] === 'Combustion Chain', 'a card left open takes the one product of its name in the set\'s expansion')
const half = (id, names) => [id, new Map(names.map((n, i) => [String(i + 1), n]))]
ok(holder([...'abcdef'].map((n, i) => ({ number: String(i % 3 + 1), name: n })), new Map([half('tk-a', ['a', 'b', 'c']), half('tk-b', ['d', 'e', 'f'])])) === 'tk-a + tk-b', 'a trainer kit TCGdex keeps as two decks is in the catalog')
ok(ownTotal(parseProducts({ results: mcd })) === 6 && SPLIT[23323].length === 3, 'own numbering')

// the alarm
const S = { fields: ['id', 'lang', 'name', 'releaseDate', 'nameEn', 'abbr'], rows: [['me06', 'en', 'Delta Reign', '2026-11-05', null, 'DLR']] }
const none = { en: { rows: [] }, ja: { rows: [] } }
const pic = (id) => [id, 'me06', '1', 'A', 0, 0, 0, 0, 0, 0, 0, 'pic']
const check = (o) => missingSets({ sets: S, cards: none, enGroups: {}, jaGroups: [], pokellector: {}, scanned: new Set(), now, ...o }).missing
ok(check({ enGroups: { 1: { name: 'ME08: Next', date: '2026-12-01', why: 'no numbered cards' }, 2: { name: 'ME07: F', date: '2027-02-06', why: 'no numbered cards' }, 3: { name: 'Prize Pack', date: '2026-12-01', why: 'no numbering of its own' }, 4: { name: 'ME09: G', date: '2026-12-23', why: 'no numbered cards' } } }).map(m => m.key).join() === 'en:1',
  'a set whose release day passed 3 days ago is missing; a coming one, reprints and yesterday\'s are not')
const listed = { ...pk, sets: [pk.sets[1]].map(s => Object.assign([...s], { 2: 'Other Set' })) }
ok(check({ pokellector: { en: listed } })[0].waiting && !check({ pokellector: { en: listed }, before: { seen: { 'en:right': '2026-12-15' } } })[0].waiting, 'a set only Pokéllector has waits 3 days, then is missing')
ok(check({ cards: { ...none, en: { rows: [pic('me06-1'), pic('me06-2')] } }, scanned: new Set(['en:me06-1']) })[0]?.kind === 'scanner', 'a released set the scan index lacks')
console.log(failed ? `${failed} FAILED` : 'all ok'); process.exit(failed ? 1 : 0)
