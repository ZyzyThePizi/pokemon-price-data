// Tests of the pictures of what is inside a sealed product (lib/sealed-cc.mjs, lib/pack-art.mjs, lib/sealed-art.mjs),
// of the language a Cardmarket expansion gets and of the row a rebuild keeps: node scripts/test-sealed-inside.mjs
import assert from 'node:assert/strict'
import { ccCards, fillPromos, findDistribution, indexDistributions, keepFilled, rowNames, titleCard, titleKey, variantCode } from './lib/sealed-cc.mjs'
import { boosterRows, enSetKey, fillPacks, namedSets, packIndex } from './lib/pack-art.mjs'
import { applyArt, artCache, artJobs, boxUrl, packCache, packJobs, refill, seenSets, sure } from './lib/sealed-art.mjs'
import { refreshCc } from './lib/sealed-cc-fetch.mjs'
import { expansionLang } from './lib/sealed-match.mjs'
import { merge } from './lib/sealed-contents.mjs'

const d = (id, name, catalogs = ['english']) => ({ id, name, category: 'product_promotion', catalogs })
const card = (set, id, name, variant = 'holo', image = 'a'.repeat(32)) =>
  ({ set: `english/${set}`, id, name, variant: { id: variant }, picture: { front: { image } } })

{ // names: the product finds its distribution, a wave's included
  const by = indexDistributions([d('day', 'Pokémon Day 2026'), d('tyr', 'Mega Tyranitar-EX Premium Collection'),
    d('tins', 'Island Guardians Tins'), d('dex', 'Dragons Exalted Three Pack Blister'), d('pair', 'Gigalith & Sharpedo Single Pack Blister'),
    d('bnb', 'Temporal Forces Build & Battle Box'), { ...d('e', 'Keldeo Box'), category: 'event' }])
  assert.deepEqual(findDistribution(by, 'Pokémon Day 2026 Collection', 'en'), { ids: ['day'], wave: false })
  assert.deepEqual(findDistribution(by, 'MTyranitar EX Premium Collection', 'en'), { ids: ['tyr'], wave: false })
  assert.deepEqual(findDistribution(by, 'Island Guardians Tins: Tapu Koko GX Tin', 'en'), { ids: ['tins'], wave: true })
  assert.deepEqual(findDistribution(by, 'Dragons Exalted: 3-Pack Blister (Scolipede)', 'en'), { ids: ['dex'], wave: true })
  assert.deepEqual(findDistribution(by, 'Guardians Rising: Gigalith 1-Pack Blister', 'en'), { ids: ['pair'], wave: true })
  assert.deepEqual(findDistribution(by, 'Temporal Forces: Build & Battle Stadium Box', 'en'), { ids: ['bnb'], wave: true })
  assert.equal(findDistribution(by, 'Keldeo Box', 'en'), null, 'an event is no product')
  assert.equal(findDistribution(by, 'Pokémon Day 2026 Collection', 'ja'), null, 'another language')
  assert.equal(titleKey('Vaporeon VMAX Premium Collection US Version'), titleKey('Vaporeon VMAX Premium Collection'))
  assert.equal(titleCard('Paldea Partners Tins: Skeledirge ex Tin (US Version)'), 'Skeledirge ex')
  assert.equal(titleCard('Lost Thunder: Alolan Exeggutor 3-Pack Blister'), 'Alolan Exeggutor')
  assert.deepEqual(rowNames('Pikachu with a Pokémon Day stamp'), ['Pikachu'])
  assert.deepEqual(rowNames('either Single Strike Urshifu V or Rapid Strike Urshifu V'), ['Single Strike Urshifu V', 'Rapid Strike Urshifu V'])
}
{ // Pokémon Day 2026: the stamped Pikachu (sv05-051) with its stamped picture; a jumbo is no card
  const dist = { variants: [card('temporal-forces', '051', 'Pikachu', 'cosmos-holo-pokemon-day-2026-stamp', 'b'.repeat(32)),
    card('temporal-forces', '051', 'Pikachu', 'jumbo'), card('mega-evolution-base-set', '001', 'Bulbasaur')] }
  assert.equal(ccCards(dist, 'en').length, 2)
  const entry = { idProduct: 859327, lang: 'en', contents: [{ kind: 'promo', count: 1, name: 'Pikachu with a Pokémon Day stamp' }, { kind: 'pack', count: 3 }] }
  const variants = [['n', 760681], ['h+pokemon-day', 870424]]
  const out = fillPromos(entry, 'Pokémon Day 2026 Collection', dist, { ours: c => c.id === '051' ? { cardId: 'sv05-051', variants } : null, picture: i => i[0] })
  assert.deepEqual(out.contents[0], { kind: 'promo', count: 1, name: 'Pikachu', cardId: 'sv05-051', variant: 'h+pokemon-day', idProduct: 870424, image: 'b' })
  assert.equal(variantCode('cosmos-holo-pokemon-day-2026-stamp', [['h:cosmos', 1]]), null, 'a stamp is not the cosmos holo')
  const linked = { ...entry, contents: [{ kind: 'promo', count: 1, cardId: 'x', name: 'Pikachu' }] }
  assert.equal(fillPromos(linked, 'p', dist), linked, 'a row with its card is never touched')
  // a card we don't have still gets its picture
  assert.equal(fillPromos(entry, 'p', dist, { picture: () => 'cc' }).contents[0].image, 'cc')
}
{ // a Build & Battle box: one of its four stamped promos, as choices
  const dist = { variants: ['Suicune', 'Raikou', 'Giratina', 'Tapu Lele'].map((n, i) => card('sm-black-star-promos', `sm${i}`, n, 'prerelease')).concat(card('lost-thunder', '78', 'Ampharos', 'non-holo')) }
  const entry = { idProduct: 1, lang: 'en', contents: [{ kind: 'promo', count: 1 }] }
  const out = fillPromos(entry, 'Lost Thunder Build & Battle Box', dist, { ours: c => ({ cardId: `smp-${c.id}`, variants: [] }) })
  assert.equal(out.contents[0].choices.length, 4)
  // unnamed rows of another box take its cards only when the counts agree
  const two = fillPromos(entry, 'Some Box', dist, {})
  assert.equal(two, entry)
}
const sets = [{ id: 'xy1', lang: 'en', name: 'XY', serie: 'xy', release: '2014-02-05' }, { id: 'xy2', lang: 'en', name: 'Flashfire', serie: 'xy', release: '2014-05-07' },
  { id: 'S4', lang: 'ja', name: '仰天のボルテッカー', serie: 'swsh', release: '2020-09-18' }]
const products = [{ idProduct: 300000, name: 'XY Booster', category: 52, expansion: 1 }, { idProduct: 300100, name: 'Flashfire Booster', category: 52, expansion: 2 },
  { idProduct: 494484, name: 'Shocking Volt Tackle Booster', category: 52, expansion: 3 }]
const cards = { en: new Map([['xy1-1', { setId: 'xy1', variants: [['n', 1]] }], ['xy2-1', { setId: 'xy2', variants: [['n', 2]] }]]), ja: new Map([['S4-1', { setId: 'S4', variants: [['n', 3]] }]]) }
const all = [...products, { idProduct: 1, name: 'a', category: 51, expansion: 1 }, { idProduct: 2, name: 'b', category: 51, expansion: 2 }, { idProduct: 3, name: 'c', category: 51, expansion: 3 }]
const images = new Map([[300000, 'xy.jpg'], [300100, 'ff.jpg']])
const cache = { tcgplayer: { groups: { 1: { lang: 'ja', name: 'S4: Amazing Volt Tackle', items: [[7, 'Amazing Volt Tackle Booster Box'], [8, 'Amazing Volt Tackle Booster Pack']] } } } }
{ // pack art: a booster found by the set's code, sets the text names or the photo shows, else plain
  const index = packIndex({ sets, cards, products: all, images, cache })
  assert.deepEqual(boosterRows(index, images), [[494484, 'https://tcgplayer-cdn.tcgplayer.com/product/8_400w.jpg']])
  const en = sets.filter(s => s.lang === 'en').map(s => index.get(`en|${s.id}`))
  assert.deepEqual(namedSets(['4 booster packs (2 Flashfire & 2 XY)'], en).map(x => [x.set.id, x.count]), [['xy2', 2], ['xy1', 2]])
  assert.equal(enSetKey('XY - Flashfire'), 'flashfire')
  assert.equal(enSetKey('XY Base Set'), 'xy')
  assert.equal(enSetKey('Base Set'), 'baseset')
  const box = { idProduct: 300200, lang: 'en', setId: null, releaseDate: null, contents: [{ kind: 'pack', count: 4, setId: null }] }
  const pics = (opts) => fillPacks(box, { index, ...opts }).contents[0].images
  assert.deepEqual(pics({ facts: ['4 booster packs (2 Flashfire & 2 XY)'], seen: ['xy1'] }), ['ff.jpg', 'ff.jpg', 'xy.jpg', 'xy.jpg'])
  assert.deepEqual(pics({ seen: ['xy2'] }), ['ff.jpg', null, null, null], 'one booster seen, the rest plain')
  assert.deepEqual(pics({ facts: ['4 XY booster packs'], seen: ['xy2'] }), ['ff.jpg', null, null, null], 'the photo over a text that differs')
  assert.deepEqual(pics({}), [null, null, null, null], 'nothing says: plain, never a guess')
  const known = fillPacks({ ...box, setId: 'xy1' }, { index })
  assert.equal(known.contents[0].images, undefined, "the set's own booster photo stands")
  const once = fillPacks(box, { index, seen: ['xy2'] })
  assert.deepEqual(fillPacks(once, { index, seen: ['xy2'] }), once, 'a second run changes nothing')
}
{ // a Japanese deck whose cards only have matched ids is Japanese (565950 took the English V Battle Deck's)
  const P = { fields: ['idProduct', 'name', 'idExpansion', 'idCategory'], rows: [[669894, 'Squirtle', 4270, 51], [100, 'x', 1, 51]] }
  const F = ['variants']
  const of = expansionLang(P, { en: [[[['n', 100, 'm']]]], ja: [[[['n', 669894, 'm']]], [[['n', 100, 'm']]]] }, F)
  assert.equal(of(4270), 'ja')
  assert.equal(of(1), 'en', 'matched Japanese ids never take an English expansion')
}
{ // a rebuild never drops a product: what was wrong goes, its row stays
  const old = { idProduct: 1, lang: 'en', source: 'text', contents: [{ kind: 'item' }] }
  const bare = { idProduct: 1, lang: 'ja', source: 'name', contents: [] }
  assert.deepEqual(merge([old], [], () => true, new Set(), () => bare), [bare])
  const now = { ...bare, source: 'official', contents: [{ kind: 'item' }], packs: null, complete: true }
  assert.deepEqual(merge([old], [now], () => true, new Set(), () => bare), [now])
}
{ // the box's photo: candidates by the row's name, a sure answer only
  assert.equal(boxUrl('https://tcgplayer-cdn.tcgplayer.com/product/5_400w.jpg'), 'https://product-images.tcgplayer.com/fit-in/1000x1000/5.jpg')
  assert.ok(sure({ score: 40, other: 3 }) && !sure({ score: 9, other: 2 }) && !sure({ score: 40, other: 30 }))
  const entry = { idProduct: 1, lang: 'en', contents: [{ kind: 'promo', count: 1, name: 'Dragonite' }, { kind: 'promo', count: 1, name: 'Promo card pack' }] }
  const own = new Map([['a', { name: 'Dragonite', image: 'en/a' }], ['b', { name: 'Mew', image: 'en/b' }]])
  const jobs = artJobs([entry], { names: new Map([[1, 'Dragonite Tin']]), images: new Map([[1, 'https://x/y.jpg']]), cards: { en: own } })
  assert.deepEqual(jobs.map(j => [j.key, j.cands.map(c => c.id)]), [['1|Dragonite', ['a']]])
  const found = artCache({}, jobs, { '1|Dragonite': { best: 'a', score: 30, other: 2, same: [] } })
  const row = applyArt([entry], found, { en: own })[0].contents[0]
  assert.deepEqual([row.image, row.cardId], ['en/a', undefined], 'the picture, never a link to one print')
  assert.equal(artCache({}, jobs, { '1|Dragonite': { best: '30th-c-026', score: 30, other: 2, same: ['swsh8-114'] } })['1|Dragonite'].cardId, 'swsh8-114')
  assert.equal(artJobs([entry], { names: new Map(), images: new Map([[1, 'u']]), cards: { en: own }, cache: found }).length, 0)
}
{ // boosters in a box's photo: a set counts only when surely seen once, then its weaker copies too
  const entry = { idProduct: 1, lang: 'en', setId: null, contents: [{ kind: 'pack', count: 3, setId: null }] }
  const jobs = packJobs([entry], { images: new Map([[1, 'u']]) })
  assert.deepEqual(jobs, [{ key: '1|packs', box: 'u' }])
  const cache = packCache({}, jobs, { '1|packs': [{ set: 'me02', score: 109 }, { set: 'me01', score: 76 }, { set: 'me02', score: 18 }, { set: 'bw11', score: 19 }] })
  assert.deepEqual(seenSets(cache['1|packs']), ['me02', 'me01', 'me02'])
  assert.equal(packJobs([entry], { images: new Map([[1, 'u']]), cache }).length, 0)
}
{ // a source gone empty or thin never takes a filled promo row away
  const old = { idProduct: 1, lang: 'en', contents: [{ kind: 'promo', count: 1, name: 'Pikachu', cardId: 'p' }, { kind: 'promo', count: 1, name: 'Mew', image: 'm' }] }
  const open = { ...old, contents: [{ kind: 'promo', count: 1, name: 'Pikachu with a Pokémon Day stamp' }, { kind: 'promo', count: 1 }] }
  assert.deepEqual(keepFilled([open], [old])[0], old)
  const other = { ...old, contents: [{ kind: 'promo', count: 1, name: 'Eevee', cardId: 'e' }, old.contents[1]] }
  assert.deepEqual(keepFilled([other], [old])[0], other, 'a row this run fills stands')

  const art = { ...old, contents: [{ kind: 'promo', count: 1, name: 'Pikachu', image: 'en/p' }, old.contents[1]] }
  assert.deepEqual(keepFilled([art], [old])[0], old, 'a picture alone never replaces the card')
  const ja = { idProduct: 2, lang: 'ja', contents: [{ kind: 'promo', count: 1, name: 'なみのりピカチュウ' }, { kind: 'promo', count: 1, name: 'ヤドランEX' }] }
  const had = { ...ja, contents: [ja.contents[0], { kind: 'promo', count: 1, name: 'Slowbro-EX', image: 's' }] }
  assert.deepEqual(keepFilled([ja], [had])[0], had)
  const list = Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, name: i ? `Box ${i}` : 'Some Box', category: 'campaign', catalogs: ['english'] }))
  const variants = [card('a', '1', 'Mew'), card('a', '2', 'Mewtwo')]
  const cached = { list, files: { d0: { at: 0, variants } }, ids: { 'english/a|1': null, 'english/a|2': null } }
  const real = globalThis.fetch
  const asked = [{ idProduct: 1, lang: 'en', contents: [{ kind: 'promo', count: 1 }] }]
  for (const [answer, thinner] of [[[], []], [list.slice(0, 5), variants.slice(0, 1)]]) {
    globalThis.fetch = async (url) => ({ ok: true, json: async () => (url.endsWith('distributions.json') ? { distributions: answer } : { variants: thinner }) })
    const out = await refreshCc(cached, asked, new Map([[1, 'Some Box']]), { now: 40 * 864e5, pause: 0, log: () => {} })
    assert.deepEqual([out.list.length, out.files.d0.variants.length], [10, 2])
  }
  globalThis.fetch = real
}
{ // a box read again keeps the boosters its text names
  const index = packIndex({ sets, cards, products: all, images, cache })
  const box = { idProduct: 300200, lang: 'en', setId: null, contents: [{ kind: 'pack', count: 2, setId: null, images: ['ff.jpg', 'ff.jpg'] }] }
  const out = refill([box], { index, cache: { '300200|packs': { seen: [] } }, cards: {}, read: new Set([300200]),
    sources: { tcgplayer: { groups: { 1: { items: [[9, 'Box', ['2 Flashfire booster packs']]] } } } },
    images: new Map([[300200, 'https://tcgplayer-cdn.tcgplayer.com/product/9_400w.jpg']]) })
  assert.deepEqual(out[0].contents[0].images, ['ff.jpg', 'ff.jpg'])
}
console.log('sealed inside: all tests passed')
