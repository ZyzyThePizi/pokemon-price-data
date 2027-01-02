// The Japanese sets TCGdex does not list, on made-up group lists, no network: `node scripts/test-ja-new-sets.mjs`
// - an M7-like expansion group TCGdex lacks becomes one set (its code as id), a deck group becomes `tcgp<id>` under the Decks heading;
// - a group TCGdex lists (by code, by name, or only by the same cards on the same day: BW1) is not a new set;
// - a group with no numbered card is not a set; two groups with one code never share an id;
// - when TCGdex lists the set later, nothing is added (the same plan, one more TCGdex set).
import { planNewSets, kindOf, groupCode, groupTitle, setIdOf, setRow, parseLimitlessCodes } from './lib/ja-new-sets.mjs'
import { pokedexByName } from './lib/tcgplayer-images.mjs'
import { pokedexByJapaneseName } from './lib/ja-empty-sets.mjs'

let failed = 0
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) failed++ }
const dex = { dexEn: await pokedexByName('.'), dexJa: await pokedexByJapaneseName('.') }
const g = (groupId, name, publishedOn, abbreviation = '') => ({ groupId, name, publishedOn: `${publishedOn}T00:00:00`, abbreviation })
const card = (n, name, of = 78) => ({ number: String(n), of, name, id: n, rarity: null, mirror: false, img: true })
const five = ['Bulbasaur', 'Charmander', 'Squirtle', 'Pikachu', 'Eevee']
const cardsOf = (names, of) => names.map((n, i) => card(i + 1, n, of))
const jaCards = [['フシギダネ', 1], ['ヒトカゲ', 2], ['ゼニガメ', 3], ['ピカチュウ', 4], ['イーブイ', 5]].map(([name, n]) => ({ localId: String(n).padStart(3, '0'), name }))

const groups = [
  g(1, 'M7: Aura Seeker', '2026-11-27', 'm7'),
  g(2, 'MEE: Starter Set ex Eevee ex', '2026-07-31', 'mEE'),
  g(3, 'M5: Known Set', '2026-05-01', 'm5'),
  g(4, 'BW1: Black Collection', '2010-12-17', 'BW1'),
  g(5, 'Sealed Only Pack', '2020-01-01'),
  g(6, 'Mystery of the Fossils', '1997-06-21'),
  g(7, 'sA: Fire Starter Set V', '2019-11-29', 'sA'),
  g(8, 'sA: Water Starter Set V', '2019-11-29', 'sA'),
  g(9, 'S-P: Sword & Shield Promos', '2019-11-01', 'S-P'),
]
const products = new Map([[1, cardsOf(five, 78)], [2, cardsOf(five, 20)], [4, cardsOf(five, 53)], [5, []], [7, cardsOf(five, 20)], [8, cardsOf(five, 20)], [9, cardsOf(five, 100)]])
const tdex = [
  { id: 'M5', date: '2026-05-01', abbr: 'm5', name: 'x', nameEn: 'Known Set', serieId: 'M', serieName: 'MEGA' },
  { id: 'BW1a', date: '2010-12-17', abbr: null, name: 'ブラックコレクション', nameEn: null, serieId: 'BW', serieName: 'BW' },
  { id: 'PMCG3', date: '1997-06-21', abbr: null, name: 'x', nameEn: 'Mystery of the Fossils', serieId: 'PMCG', serieName: 'PMCG' },
  { id: 'M6', date: '2026-04-10', abbr: 'M6', name: 'y', nameEn: 'Storm', serieId: 'M', serieName: 'MEGA' },
]
const tcards = new Map([['BW1a', jaCards]])
const plan = planNewSets({ groups, products, tdexSets: tdex, tdexCards: tcards, known: new Set(), dex })
const byGroup = Object.fromEntries(plan.sets.map(s => [s.group, s]))

ok(groupCode(groups[0]) === 'M7' && groupTitle(groups[0]) === 'Aura Seeker' && groupCode(groups[5]) === null, 'code and title come from the "M7: Aura Seeker" form')
ok(kindOf(groups[0]) === 'expansion' && kindOf(groups[1]) === 'deck' && kindOf(groups[6]) === 'deck' && kindOf(groups[8]) === 'promo', 'kinds: expansion, deck, promo')
ok(byGroup[1]?.id === 'M7' && byGroup[1].serie[0] === 'M' && byGroup[1].total === 5 && byGroup[1].official === 78, 'M7: a set, its code as id, the nearest earlier series, printed total 78')
ok(byGroup[2]?.id === 'tcgp2' && byGroup[2].serie[0] === 'DECK', 'a starter set: tcgp<group>, under the Decks heading')
ok(byGroup[9]?.serie[0] === 'PROMO', 'promos get their own heading')
ok(plan.covered.get(3) === 'code', 'a group whose code is a TCGdex id is not new')
ok(plan.covered.get(6) === 'name', 'a group with a TCGdex set\'s English name is not new')
ok(String(plan.covered.get(4)).startsWith('cards') && !byGroup[4], 'BW1: no code or name agrees, the same Pokémon on the same numbers the same day do')
ok(plan.covered.get(5) === 'no cards' && !byGroup[5], 'a sealed-only group is not a set')
ok(byGroup[7].id !== byGroup[8].id, 'two groups with one code get different ids')
const row = setRow(byGroup[1])
ok(row.length === 14 && row[0] === 'M7' && row[1] === 'ja' && row[2] === 'Aura Seeker' && row[5] === '2026-11-27' && row[7] === 78 && row[10] === 'M7' && row[12] === 'Aura Seeker', 'the set row is in SET_FIELDS order')
const later = planNewSets({ groups, products, tdexSets: [...tdex, { id: 'M7', date: '2026-11-27', abbr: 'M7', name: 'オーラ', nameEn: 'Aura Seeker', serieId: 'M', serieName: 'MEGA' }], tdexCards: tcards, known: new Set(), dex })
ok(!later.sets.some(s => s.group === 1) && later.covered.get(1) === 'code', 'when TCGdex lists M7 later, the group adds nothing')
const need = planNewSets({ groups, products: new Map(), tdexSets: tdex, tdexCards: tcards, known: new Set([2]), dex })
ok(need.need.includes(1) && !need.need.includes(3) && !need.need.includes(2) && !need.need.includes(6), 'only the groups the cheap rules leave open need their products')
ok(setIdOf(g(10, 'M7: A B', '2026-01-01'), 'expansion') === 'M7' && setIdOf(g(11, 'Zzz: A', '2026-01-01'), 'deck') === 'tcgp11', 'ids')
ok(parseLimitlessCodes('<a href="/cards/jp/M7">x</a><a href="/cards/jp/SV9a">y</a><a href="/cards/jp/M7?x">z</a>').size === 2, 'Limitless: set codes from the page')
// the e-Card case: TCGdex's names are English or garbled; its Pokédex numbers and the card count still say it is the same set
const noisy = five.map((_, i) => ({ localId: String(i + 1).padStart(3, '0'), name: 'garbled', dex: [[1, 4, 7, 25, 133][i]] }))
const e1 = planNewSets({ groups: [g(20, 'Base Expansion Pack', '2001-12-01')], products: new Map([[20, cardsOf(five, 128)]]), tdexSets: [{ id: 'E1', date: '2001-12-01', abbr: null, name: 'x', nameEn: null }], tdexCards: new Map([['E1', noisy]]), known: new Set(), dex })
ok(e1.sets.length === 0 && String(e1.covered.get(20)).startsWith('cards'), "TCGdex's own Pokédex numbers settle a set whose names are garbled (E1)")
const many = (n) => Array.from({ length: n }, (_, i) => ({ localId: String(i + 1).padStart(3, '0'), name: 'x' }))
const bigG = Array.from({ length: 30 }, (_, i) => card(i + 1, 'Unknownmon' + i, 30))
const cnt = planNewSets({ groups: [g(21, 'Some Pack', '2002-02-02')], products: new Map([[21, bigG]]), tdexSets: [{ id: 'X1', date: '2002-02-02', abbr: null, name: 'y', nameEn: null }], tdexCards: new Map([['X1', many(30)]]), known: new Set(), dex })
ok(cnt.sets.length === 0, 'the same day and the same 30 cards: the same set')
const deck = planNewSets({ groups: [g(22, 'A Deck', '2002-02-02')], products: new Map([[22, bigG.slice(0, 20)]]), tdexSets: [{ id: 'X1', date: '2002-02-02', abbr: null, name: 'y', nameEn: null }], tdexCards: new Map([['X1', many(120)]]), known: new Set(), dex })
ok(deck.sets.length === 1, 'a 20-card deck on the day of a 120-card expansion stays a set')
process.exit(failed ? 1 : 0)
