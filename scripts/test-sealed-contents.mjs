// Tests of scripts/lib/sealed-contents.mjs: node scripts/test-sealed-contents.mjs
// The rows are the cross-checked ones (pkmjson against pokemon.com and Bulbapedia, 2026-12-28).
import assert from 'node:assert/strict'
import { buildEntry, cardFacts, chineseLang, indexPkmjson, keepCached, merge, namePacks, parseFacts, pkmjsonThin, sameEra, sealedLang } from './lib/sealed-contents.mjs'
import { CHOICES, OVERRIDES, promoIndex, splitNames, titleName, withChoices } from './lib/sealed-promos.mjs'

const entry = (id, cm, category, extra = {}) => ({ id, language: 'en', category, set: 'sv08', releaseDate: '2024-11-08',
  identifiers: { cardmarketProductId: cm }, contentsStatus: 'complete', contents: { sealed: [], cards: [], other: [] }, ...extra })

const data = [
  entry('sv08-booster:en', 784941, 'booster_pack'),
  entry('sv08-etb:en', 784963, 'elite_trainer_box', { contents: {
    sealed: [{ product: 'sv08-booster:en', count: 9 }],
    cards: [{ tcgdexCardId: 'svp-159', cardmarketProductId: 796935, count: 1, role: 'promo' }],
    other: [{ name: 'Card sleeves', count: 65 }, { name: 'Basic Energy cards', count: 45 }, { name: 'Damage-counter dice', count: 6 }] } }),
  entry('sv08-booster-box:en', 784949, 'booster_box', { contents: { sealed: [{ product: 'sv08-booster:en', count: 36 }], cards: [], other: [] } }),
  entry('sv01-etb:en', 692101, 'elite_trainer_box', { set: 'sv01', releaseDate: null, contentsStatus: 'partial',
    notes: 'Generated. Not resolved: 9 Pokémon TCG: Scarlet & Violet booster packs.',
    contents: { sealed: [], cards: [{ tcgdexCardId: 'svp-014', cardmarketProductId: 692235, count: 1 }], other: [] } }),
]
const ctx = { ...indexPkmjson(data), cards: new Map([['svp-159', { name: 'Magneton' }], ['svp-014', { name: 'Koraidon' }]]), setOk: (s) => /^sv/.test(s) }
const build = (idProduct, name, category = 1016, extra = {}, facts) =>
  buildEntry({ idProduct, name, category, lang: 'en', setId: 'sv08', ...extra }, { ...ctx, facts })

const etbText = 'A Growing Storm of Stellar Strength!<br>\r\nPikachu ex lights up the shoreline!<br><br>\r\nThe Surging Sparks Elite Trainer Box includes:<br>\r\n• 9 Pokémon TCG: Scarlet & Violet—Surging Sparks booster packs<br>\r\n• 1 full-art foil promo card featuring Magneton<br>\r\n• 65 card sleeves<br>\r\n• 45 Pokémon TCG Energy cards<br>\r\n• A player’s guide to the expansion<br>\r\n• 6 damage-counter dice<br>\r\n• 1 competition-legal coin-flip die<br>\r\n• 2 plastic condition markers<br>\r\n• A collector’s box to hold everything, with 4 dividers<br>\r\n• A code card for Pokémon Trading Card Game Live<br>'

{ // Surging Sparks ETB: 9 packs, svp-159, 65 sleeves, 45 energy, 6 dice
  const e = build(784963, 'Surging Sparks Elite Trainer Box')
  assert.equal(e.packs, 9); assert.equal(e.complete, true); assert.equal(e.source, 'pkmjson'); assert.equal(e.releaseDate, '2024-11-08')
  assert.deepEqual(e.contents[0], { kind: 'pack', count: 9, setId: 'sv08', idProduct: 784941 })
  assert.deepEqual(e.contents[1], { kind: 'promo', count: 1, cardId: 'svp-159', idProduct: 796935, name: 'Magneton' })
  assert.deepEqual(e.contents.filter(c => c.kind === 'item').map(c => [c.type, c.count]), [['sleeves', 65], ['energy', 45], ['dice', 6]])
}
assert.equal(build(784949, 'Surging Sparks Booster Box', 53).packs, 36)
{ // Scarlet & Violet ETB: pkmjson lacks the packs (pokemon.com: 9), the product text has them
  const e = build(692101, 'Scarlet & Violet Elite Trainer Box [Koraidon]', 1016, { setId: 'sv01' },
    cardFacts('This box includes:<br>• 9 Pokémon TCG: Scarlet & Violet booster packs<br>• 65 card sleeves'))
  assert.equal(e.packs, 9); assert.equal(e.source, 'pkmjson'); assert.equal(e.contents.find(c => c.kind === 'promo').cardId, 'svp-014')
  assert.equal(build(692101, 'Scarlet & Violet Elite Trainer Box [Koraidon]').packs, null)
}
{ // text only
  const facts = cardFacts(etbText)
  assert.ok(!facts.some(l => /Growing Storm|shoreline/.test(l)), 'no marketing text is kept')
  const e = build(1, 'Surging Sparks Elite Trainer Box', 1016, {}, facts)
  assert.equal(e.source, 'text'); assert.equal(e.packs, 9); assert.equal(e.complete, true)
  assert.deepEqual(e.contents.find(c => c.kind === 'promo'), { kind: 'promo', count: 1, name: 'Magneton' })
  assert.deepEqual(e.contents.filter(c => c.kind === 'item').map(c => c.type), ['sleeves', 'energy', 'guide', 'dice', 'dice', 'markers', 'box', 'code'])
}
const text = (s) => parseFacts(cardFacts(s))
// the set's facts in a bundle's description are not its contents
assert.deepEqual(text('• Over 250 cards<br>• 8 ACE SPEC cards<br>Includes:<br>• 6 Surging Sparks booster packs').contents, [{ kind: 'pack', count: 6 }])
assert.equal(text('Each Surging Sparks booster display contains 36 booster packs.<br>• Over 250 cards').packs, 36)
assert.equal(text('Each Surging Sparks half booster box contains 18 booster packs. <em>(Each pack contains 10 random cards)</em>').packs, 18)
assert.equal(text('Each pack contains 10 random cards').packs, null)
assert.deepEqual(text('Each sealed Elite Trainer Box case contains 10 Elite Trainer Boxes.<br>The box includes:<br>• 9 booster packs').contents,
  [{ kind: 'sealed', count: 10, name: 'Elite Trainer Boxes' }])
assert.equal(text('Each sealed booster box case contains 6 booster boxes of 36 booster packs.').packs, 216)
{
  const b = text('Each blister contains 1 Surging Sparks booster pack, a coin, and a promotional card of Wooper.')
  assert.equal(b.packs, 1)
  assert.deepEqual(b.contents.map(c => c.kind), ['pack', 'item', 'promo'])
}
// a "23-card pack" is not 23 promo cards
assert.equal(text('Includes:<br>• A 23-card Evolution pack including 1 of 4 promo cards<br>• 4 booster packs').contents.find(c => c.kind === 'promo').count, 1)

// name rules
assert.equal(namePacks('Surging Sparks Booster Bundle'), 6)
assert.equal(namePacks('Surging Sparks: 3-Pack Blister [Zapdos]'), 3)
assert.equal(namePacks('Stellar Crown Booster Box (18 Boosters)'), 18)
assert.equal(namePacks('Surging Sparks Booster', { category: 52 }), 1)
assert.equal(namePacks('Surging Sparks Booster Box', { category: 53 }), null)
assert.equal(namePacks('Surging Sparks Booster Bundle Case'), null)
// a Chinese product never gets another language's box, even on a matching id or text
assert.equal(chineseLang('CSV1C Booster Box'), 'zhs')
assert.equal(build(784963, 'CSV8C Elite Trainer Box', 1016, { lang: 'zhs' }, cardFacts(etbText)), null)
assert.equal(build(1, 'Gem Pack Booster Bundle', 53, { lang: 'zhs' }), null)
// nothing known, an empty box
assert.equal(build(2, 'Some Collection', 1015), null)
assert.equal(build(784963, 'Empty Surging Sparks Elite Trainer Box'), null)
{ // a filled entry is never replaced by a poorer one
  const full = build(784963, 'Surging Sparks Elite Trainer Box')
  const poor = { ...full, source: 'name', complete: false, contents: [full.contents[0]] }
  assert.equal(merge([full], [poor])[0].source, 'pkmjson')
  assert.equal(merge([poor], [full])[0].source, 'pkmjson')
  assert.equal(merge([full], []).length, 1)
}
// ---- the sentences of a box without a list
{
  const b = text('Each 3 Pack blister comes with 3 Chilling Reign booster packs, 1 coin, and a promotional card of Eevee.')
  assert.equal(b.packs, 3); assert.equal(b.contents.find(c => c.kind === 'promo').name, 'Eevee')
  assert.equal(text('Each tin comes with 3 Pokemon TCG booster packs, a code card for Pokemon TCG Online and a cosmos holofoil promo of Vaporeon.').contents.find(c => c.kind === 'promo').name, 'Vaporeon')
  assert.equal(text('Each Mimikyu Pin Collection comes with a Mimikyu - SM29 Promo card and 3 Pokemon Booster Packs.').contents.find(c => c.kind === 'promo').name, 'Mimikyu - SM29')
  assert.equal(text('Includes:<br>• 1 foil promo card featuring Mega Meganium ex,<br>• 4 Pokémon<br>• TCG: Mega Evolution—Ascended Heroes booster packs').packs, 4)
  assert.equal(text('Each box includes a foil card and oversize card featuring the star Pokémon-EX, plus four Pokémon TCG booster packs.').contents.find(c => c.kind === 'promo').name, undefined)
  assert.deepEqual(text('Includes:<br>• 1 oversize card featuring Vaporeon VMAX, suitable for display').contents, [{ kind: 'item', count: 1, type: 'oversize', name: 'Vaporeon VMAX' }])
  // a jumbo is not a copy of the card, a prerelease pack's promo is one of four
  assert.deepEqual(text('Includes:<br>• 1 oversize foil card featuring Hoopa V').contents, [{ kind: 'item', count: 1, type: 'oversize', name: 'Hoopa V' }])
  assert.deepEqual(text('Includes:<br>• A 23-card Evolution pack featuring key cards from current and prior sets, including 1 of 4 alternate-art promo cards').contents.map(c => c.kind), ['item', 'promo'])
}

// ---- which card a promo is (ids and prints as in catalog/v2/cards-en.json on 2026-12-29)
{
  const card = (id, name, ...variants) => ({ id, setId: id.slice(0, id.lastIndexOf('-')), name, variants })
  const pc = (id, name, a, b) => card(id, name, ['h', a], ['h+pokemon-center', b])
  const cos = (id, name, a) => card(id, name, ['h', a], ['h:cosmos', a])
  const cards = [
    pc('svp-159', 'Magneton', 796935, 799710), card('svp-153', 'Magneton', ['h', 793743], ['h+set-logo', 793743]),
    pc('svp-097', 'Flutter Mane', 750478, 761960), pc('svp-098', 'Iron Thorns', 750482, 761961), pc('mep-070', 'Tyrunt', 879262, 879272),
    cos('svp-170', 'Leafeon', 805367), cos('svp-171', 'Glaceon', 805368), cos('svp-172', 'Sylveon', 805369),
    card('mep-038', 'Charmander', ['h', 875187]), card('mep-046', 'Chikorita', ['h', 886615]),
    card('me02.5-020', 'Charmander', ['n', 869631], ['h:cosmos', 870111]), card('me02.5-123', 'Gastly', ['n', 869734], ['h:cosmos', 870110]),
    card('me02.5-008', 'Chikorita', ['n', 869619], ['h:cosmos', 878074]), card('me02.5-029', 'Tepig', ['n', 869640], ['h:cosmos', 878075]),
    card('me02.5-041', 'Totodile', ['n', 869652], ['h:cosmos', 878076]),
    card('swshp-SWSH118', 'Eevee', ['h', 557975], ['h:cosmos', 557975]), card('swshp-SWSH127', 'Eevee', ['h', 568799], ['h:cosmos', 568799]),
    card('svp-076', 'Sprigatito', ['h', 751801]), card('svp-077', 'Floragato', ['h', 751802]), card('svp-078', 'Meowscarada ex', ['h', 751803]), card('svp-033', 'Meowscarada ex', ['h', 720129]),
    card('svp-081', 'Skeledirge ex', ['h', 751806]), card('svp-161', 'Charizard ex', ['h', 791830]),
    card('swshp-SWSH234', 'Pikachu', ['h', 653698], ['h:cosmos', 653698]), card('swsh10.5-027', 'Pikachu', ['n', 665260], ['h:cosmos', 669496]),
    card('svp-046', 'Bulbasaur', ['h', 720944], ['h:cosmos', 720944]), card('mep-117', 'Kyogre', ['h', null]),
    card('sv03-013', 'Rowlet', ['n', 700001], ['h:cosmos', 789503]), card('smp-SM29', 'Mimikyu', ['n', 296834]), card('swshp-SWSH136', 'Mimikyu', ['h', 576735]),
  ]
  const sets = new Map([['sv08', 'sv', '2024-11-08'], ['sv05', 'sv', '2024-03-22'], ['me02.5', 'me', '2026-01-30'], ['me03', 'me', '2026-03-27'], ['swsh6', 'swsh', '2021-06-18'],
    ['swsh7', 'swsh', '2021-08-27'], ['base3', 'base', '1999-10-10'], ['swsh10.5', 'swsh', '2022-07-01'], ['sv03.5', 'sv', '2023-09-22']].map(([id, serie, release]) => [id, { serie, release }]))
  const products = [{ idProduct: 719691, name: '151 Elite Trainer Box', setId: 'sv03.5' }, { idProduct: 585723, name: 'Chilling Reign: Eevee 3-Pack Blister', setId: 'swsh6' }, { idProduct: 585712, name: 'Evolving Skies: Eevee 1-Pack Blister', setId: 'swsh7' }]
  const promos = promoIndex(cards, sets, products)
  const names = new Map(cards.map(c => [c.id, { name: c.name }]))
  const pkm = (id, cm, list, notes) => entry(id, cm, 'elite_trainer_box', { contents: { sealed: [{ product: 'sv08-booster:en', count: 9 }], cards: list.map(([c, p]) => ({ tcgdexCardId: c, cardmarketProductId: p, count: 1 })), other: [] }, notes })
  const data = [entry('sv08-booster:en', 784941, 'booster_pack'),
    pkm('sv08-pc-etb:en', 784964, [['svp-159', 796935], ['svp-159', 799710]]), pkm('sv05-pc-etb-ww:en', 750413, [['svp-098', 761961], ['svp-098', 750482]]),
    pkm('me02.5-tech-charmander:en', 860565, [['mep-038', 875187]])]
  const c2 = { ...indexPkmjson(data), cards: names, setOk: () => true, promos }
  const rows = (idProduct, name, setId = null, facts) => buildEntry({ idProduct, name, category: 1015, lang: 'en', setId }, { ...c2, facts })?.contents.filter(c => c.kind === 'promo')
    .map(c => [c.count, c.cardId ?? c.name, c.idProduct, c.variant].filter(x => x !== undefined)) ?? null
  const says = (l) => ['3 Pokémon TCG booster packs', l]

  // the stamped print carries its own code and product
  assert.deepEqual(rows(784964, 'Surging Sparks Pokémon Center Elite Trainer Box', 'sv08'), [[1, 'svp-159', 796935], [1, 'svp-159', 799710, 'h+pokemon-center']])
  // an override beats pkmjson's sibling mix-up, a text that names the wrong card, and silence
  assert.deepEqual(rows(750413, 'Temporal Forces Walking Wake Pokémon Center Elite Trainer Box', 'sv05'), [[1, 'svp-097', 750478], [1, 'svp-097', 761960, 'h+pokemon-center']])
  assert.deepEqual(rows(750410, 'Temporal Forces Iron Leaves Elite Trainer Box', 'sv05', says('1 full-art foil promo card featuring Iron Leaves')), [[1, 'svp-098', 750482]])
  assert.deepEqual(rows(865406, 'Perfect Order Elite Trainer Box', 'me03'), [[1, 'mep-070', 879262]])
  // Ascended Heroes: the set's own cosmos holo, not the promo set's card
  assert.deepEqual(rows(860565, 'Ascended Heroes: Charmander Tech Sticker Collection', 'me02.5'), [[1, 'me02.5-020', 870111, 'h:cosmos']])
  assert.deepEqual(rows(860566, 'Ascended Heroes: Gastly Tech Sticker Collection', 'me02.5', says('1 foil promo card featuring Gastly')), [[1, 'me02.5-123', 870110, 'h:cosmos']])
  assert.deepEqual(rows(864106, 'Ascended Heroes: First Partners Deluxe Pin Collection', 'me02.5', says('3 foil promo cards featuring Chikorita, Tepig, and Totodile')),
    [[1, 'me02.5-008', 878074, 'h:cosmos'], [1, 'me02.5-029', 878075, 'h:cosmos'], [1, 'me02.5-041', 878076, 'h:cosmos']])
  // "A, B, or C": the one the title names, by its place in the lists that don't
  assert.deepEqual(rows(798927, 'Prismatic Evolutions: Glaceon Tech Sticker Collection', null, says('1 foil promo card featuring Leafeon, Glaceon, or Sylveon')), [[1, 'svp-171', 805368, 'h:cosmos']])
  assert.deepEqual(rows(745562, 'Paldean Fates: Meowscarada ex Premium Collection', null, ['1 etched foil promo card featuring Shiny Meowscarada ex, Shiny Skeledirge ex, or Shiny Quaquaval ex',
    '1 etched foil promo card featuring Shiny Floragato, Shiny Crocalor, or Shiny Quaxwell', '1 etched foil promo card featuring Shiny Sprigatito, Shiny Fuecoco, or Shiny Quaxly']).map(r => r[1]), ['svp-078', 'svp-077', 'svp-076'])
  assert.deepEqual(rows(1000001, 'Some Collection', null, says('1 foil promo card featuring Leafeon, Glaceon, or Sylveon')), [[1, 'Leafeon, Glaceon, or Sylveon']])
  // blisters of one Pokémon in several sets: in release order; a set of another era gets nothing
  assert.deepEqual(rows(585723, 'Chilling Reign: Eevee 3-Pack Blister', 'swsh6', says('a promotional card of Eevee')).map(r => r[1]), ['swshp-SWSH118'])
  assert.deepEqual(rows(585712, 'Evolving Skies: Eevee 1-Pack Blister', 'swsh7', says('a promotional card of Eevee')).map(r => r[1]), ['swshp-SWSH127'])
  assert.ok(!rows(904320, 'Fossil: Sylveon 1-Pack Blister', 'base3', says('a promotional card of Sylveon')).some(r => r[1] === 'svp-172'))
  // a set's cosmos holo made with the box; a number in the text; a box of the sets' own ex cards
  assert.deepEqual(rows(789508, 'Decidueye ex Box', null, says('1 foil promo card featuring Rowlet')), [[1, 'sv03-013', 789503, 'h:cosmos']])
  assert.deepEqual(rows(560416, 'Mimikyu Pin Collection', null, ['a Mimikyu - SM29 Promo card']).map(r => r[1]), ['smp-SM29'])
  assert.deepEqual(rows(774322, 'Tera Brawlers Premium Collection', null, says('2 foil promo cards featuring Charizard ex and Greedent ex')).map(r => r[1]), ['Charizard ex', 'Greedent ex'])
  // the same Pokémon named twice: the second is the set's own cosmos holo; none known, no link
  assert.deepEqual(rows(653742, 'Pokémon GO: Pikachu Tin', 'swsh10.5', ['1 foil promo card featuring Pikachu', '1 additional foil card featuring Pikachu, Snorlax, or Blissey']),
    [[1, 'swshp-SWSH234', 653698, 'h:cosmos'], [1, 'swsh10.5-027', 669496, 'h:cosmos']])
  // a new box of an old set does not take the old promos
  assert.deepEqual(rows(807118, '151: Blooming Waters Premium Collection', 'sv03.5', says('1 promo card featuring Bulbasaur')), [[1, 'Bulbasaur']])
  // a stamped print the catalog lacks is named, never a second copy of the plain card
  assert.deepEqual(rows(903954, 'Delta Reign Pokémon Center Elite Trainer Box', 'me06'), [[1, 'mep-117', null], [1, 'Kyogre (Pokémon Center)']])
  assert.deepEqual(splitNames('Meowscarada, Skeledirge, and Quaquaval'), ['Meowscarada', 'Skeledirge', 'Quaquaval'])
  assert.equal(titleName('Paldea Partners Tins: Meowscarada ex Tin (US Version)'), 'Meowscarada ex')
  assert.equal(titleName('Hoopa V Box'), 'Hoopa V')
  for (const [id, o] of OVERRIDES) assert.ok(id > 0 && o.promos.length)
}

assert.deepEqual(buildEntry({ idProduct: 5, name: 'Hatterene V Collection', category: 1015, lang: 'en', setId: null }, { ...ctx, ...indexPkmjson([entry('x:en', 5, 'collection_box',
  { contents: { sealed: [], cards: [], other: [{ name: 'Oversize foil card featuring Hatterene V', count: 1 }] } })]) }).contents, [{ kind: 'item', count: 1, type: 'oversize', name: 'Hatterene V' }])

// ---- language: never English without a reason
assert.equal(sealedLang('Shocking Volt Tackle Booster', { claims: ['ja'] }), 'ja')
assert.equal(sealedLang('V Starter Decks: Venusaur V Starter Deck', { claims: ['ja'], pair: 'en' }), 'ja')
assert.equal(sealedLang('Void Blast Booster', {}), null)
assert.equal(sealedLang('30th Celebration Indonesian & Thai Booster', { near: 'ja' }), null)
assert.equal(sealedLang('Dawn Dash Booster', { near: 'ja' }), 'ja')
assert.equal(sealedLang('Celebi Collector\'s Pin 2-Pack Blister', { siblings: new Map([['en', 484], ['ja', 2]]) }), 'en')
assert.equal(sameEra(287010, 'Reshiram Box', 'Reshiram ex Box'), false)
assert.equal(sealedLang('KFC Taiwan Legends: Arceus', { claims: ['ja'], near: 'ja' }), 'zht')
assert.equal(sameEra(295678, 'Mimikyu Collection', 'Mimikyu Sidekick Collection'), false)
assert.equal(sameEra(833705, 'Reshiram ex Box', 'Reshiram ex Box'), true)

{ // the last file's wrong or unlinked promo never outlives the fixed one
  const base = { idProduct: 1, lang: 'en', setId: null, releaseDate: null, packs: 3, complete: true, source: 'pkmjson' }
  const pack = { kind: 'pack', count: 3 }, wrong = { kind: 'promo', count: 1, cardId: 'mep-038' }, right = { kind: 'promo', count: 1, cardId: 'me02.5-020' }
  assert.equal(merge([{ ...base, contents: [pack, wrong] }], [{ ...base, complete: false, contents: [pack, right] }])[0].contents[1].cardId, 'me02.5-020')
  const down = merge([{ ...base, contents: [pack, wrong, { kind: 'item', count: 1, name: 'x' }] }], [{ ...base, source: 'text', complete: false, contents: [pack, right] }])[0]
  assert.equal(down.source, 'pkmjson'); assert.deepEqual(down.contents.filter(c => c.kind === 'promo'), [right])
  assert.equal(merge([{ ...base, contents: [pack] }], [], () => true).length, 0)
  // a source that is down: known products keep their entry whole, new ones come in
  const poorer = { ...base, packs: null, complete: false, contents: [right] }, dated = { ...base, releaseDate: '2026-01-30', contents: [pack, right] }
  for (const d of ['pkmjson', 'text']) assert.deepEqual(merge([dated], [poorer, { ...base, idProduct: 2, contents: [pack] }], () => false, new Set([d])), [dated, { ...base, idProduct: 2, contents: [pack] }])
  const official = { ...dated, lang: 'ja', source: 'official' }
  assert.deepEqual(merge([official], [{ ...official, source: 'name', contents: [pack, pack, pack] }], () => false, new Set(['official'])), [official])
  assert.equal(merge([official], [{ ...official, contents: [pack] }])[0].contents.length, 1)
}
{ // a 404 or empty group answer keeps the cached items
  const cached = { items: [[1, 'Booster Box']] }
  assert.ok(keepCached(null, cached)); assert.ok(keepCached({ results: [] }, cached))
  assert.ok(!keepCached({ results: [{}] }, cached)); assert.ok(!keepCached(null, undefined)); assert.ok(!keepCached({ results: [] }, { items: [] }))
}
{ // a pkmjson release that parses but lost its ids counts as down; a date once known stays
  const previous = Array.from({ length: 10 }, () => ({ source: 'pkmjson' }))
  assert.ok(pkmjsonThin(new Map(), [])); assert.ok(pkmjsonThin(new Map([[1, []]]), previous))
  assert.ok(!pkmjsonThin(ctx.byCm, [])); assert.ok(!pkmjsonThin(new Map([1, 2, 3, 4, 5, 6].map(i => [i, []])), previous))
  const old = { idProduct: 1, lang: 'en', releaseDate: '2024-11-08', packs: 1, complete: false, source: 'text', contents: [] }
  assert.equal(merge([old], [{ ...old, releaseDate: null, complete: true, source: 'pkmjson' }])[0].releaseDate, '2024-11-08')
  assert.equal(merge([old], [{ ...old, releaseDate: '2025-01-01' }])[0].releaseDate, '2025-01-01')
}
{ // boxes checked by hand: both 151 UPC promos, Mega Powers' four alternate arts
  assert.deepEqual(OVERRIDES.get(719698).promos, [['svp-053'], ['svp-052']])
  assert.deepEqual(OVERRIDES.get(296836).promos.map(p => p[0]), ['xy3-55a', 'xy4-24a', 'g1-28a', 'xy10-54a'])
}
{ // a box with one random promo of four: the row keeps its name and gets the choices
  const box = { idProduct: 564170, contents: [{ kind: 'pack', count: 8 }, { kind: 'promo', count: 1, name: 'Promo card pack' }] }
  const cards = new Map(CHOICES.get(564170).map(([id], i) => [id, { name: `VMAX ${i}`, nameEn: null }]))
  const [out] = withChoices([box], cards)
  assert.equal(out.contents[1].name, 'Promo card pack')
  assert.deepEqual(out.contents[1].choices[0], { cardId: 'tcgp23841-001', idProduct: 564177, name: 'VMAX 0' })
  assert.equal(out.contents[1].choices.length, 4)
  cards.delete(CHOICES.get(564170)[3][0])
  assert.equal(withChoices([box], cards)[0], box, 'a missing card leaves the row as it was')
}
console.log('sealed contents: all tests passed')
