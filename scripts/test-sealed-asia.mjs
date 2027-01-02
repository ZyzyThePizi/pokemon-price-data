// Run: node scripts/test-sealed-asia.mjs
import assert from 'node:assert/strict'
import { buildAsia, jaContents, linkPromos, jaSegments, setIndex } from './lib/sealed-asia.mjs'
import { CAPS, cnProducts, jaProduct, MAX_FAILS, refresh } from './lib/sealed-asia-fetch.mjs'

const sets = [
  { id: 'PMCG1', lang: 'ja', name: '拡張パック' }, { id: 'S5R', lang: 'ja', name: '連撃マスター' }, { id: 'S3a', lang: 'ja', name: '伝説の鼓動' },
  { id: 'SM9', lang: 'ja', name: 'タッグボルト' }, { id: 'S6a', lang: 'ja', name: 'イーブイヒーローズ' },
]
const ix = setIndex(sets, 'ja')
const parts = (lines, ctx) => jaContents(lines, { sets: ix, ...ctx })

// a pack count and its set; "拡張パック" alone names no set
let got = parts(['・拡張パック「 連撃マスター」 ×15個パック', 'カードボックス×1個', 'ポケモンコイン×1枚'])
assert.equal(got.packs, 15)
assert.deepEqual(got.contents[0], { kind: 'pack', count: 15, setId: 'S5R' })
assert.equal(got.unparsed, 0)
assert.deepEqual(parts(['・強化拡張パック「伝説の鼓動」 2BOX（40パック）']).contents, [{ kind: 'pack', count: 40, setId: 'S3a' }])

// run-together lines split; a breakdown in brackets is not counted twice
got = parts(['拡張パック「タッグボルト」×20パックカード 180枚（全44種）', 'アクリルダメカン×34個（100ダメカン：3個／10ダメカン：24個）'])
assert.deepEqual(got.contents.map(c => [c.kind, c.count]), [['pack', 20], ['item', 180], ['item', 34]])

// promos by name; a card only when the official card list names exactly one of that name
const cards = new Map([['SV-P-001', { name: 'ピカチュウ', idProduct: 9 }]])
const promoCards = [{ name: 'ピカチュウ', id: 'SV-P-001' }]
got = parts(['プロモカード（キラ）「ニャオハ」「ピカチュウ」…各1枚'], { cards, promoCards })
assert.deepEqual(got.contents, [{ kind: 'promo', count: 1, cardId: null, name: 'ニャオハ' }, { kind: 'promo', count: 1, cardId: 'SV-P-001', name: 'ピカチュウ', idProduct: 9 }])

// one of several random sets: not counted
assert.equal(jaSegments(['ブースターVMAX ×1枚・基本炎エネルギー[キラ] ×3枚']).length, 0)

// energies are no promos; the text's short name finds the card's longer one
assert.deepEqual(parts(['プロモカード「基本悪エネルギー」…各6枚']).contents, [{ kind: 'item', count: 6, type: 'energy', name: 'Energy cards' }])
assert.equal(parts(['プロモカード「オーガポン」…1枚'], { cards: new Map([['SV-P-148', { name: 'オーガポン みどりのめん' }]]), promoCards: [{ name: 'オーガポン みどりのめん', id: 'SV-P-148' }] }).contents[0].cardId, 'SV-P-148')

{ // a named promo → its card: added with the box, else around it, else the era's only one when all are known
  const c = (setId, nameEn, id) => ({ setId, name: nameEn, nameEn, variants: [['n', id]] })
  const pool = new Map([['M-P-001', c('M-P', 'Chikorita', 839193)], ['M-P-104', c('M-P', 'Chikorita', 891802)], ['SV-P-271', c('SV-P', 'Victini', 829091)], ['SV-P-288', c('SV-P', 'Victini', 829092)],
    ['tcgp23876-048', c('tcgp23876', 'Toxtricity V', 463149)], ['SV-P-009', c('SV-P', 'Toxtricity V', 700000)], ['zhs-SV-P-297', c('zhs-SV-P', 'Espeon ex', 889526)], ['zhs-30th-P-028', c('zhs-30th-P', 'Espeon ex', 910355)]])
  const link = (idProduct, releaseDate, names, extra = {}) => linkPromos({ idProduct, lang: 'ja', releaseDate, contents: names.map(name => ({ kind: 'promo', count: 1, name })), ...extra }, pool).contents.map(x => x.cardId ?? null)
  assert.deepEqual(link(917669, '2026-10-16', ['Chikorita']), ['M-P-104'])
  assert.deepEqual(link(823752, '2025-06-06', ['Victini']), [null])
  assert.deepEqual(link(525665, '2020-03-06', ['Toxtricity V']), ['tcgp23876-048'])
  assert.deepEqual(link(525665, '2020-03-06', ['Toxtricity V', 'Nobody']), [null, null])
  assert.deepEqual(link(804836, '2026-06-12', ['Espeon ex'], { lang: 'zhs', name: 'Terastal Festival ex Gift Box' }), ['zhs-SV-P-297'])
  assert.deepEqual(link(905322, '2026-09-16', ['Espeon ex'], { lang: 'zhs', name: '30th Celebration Gift Box' }), ['zhs-30th-P-028'])
}

// the official list and a mainland page
assert.equal(jaProduct({ productTitle: 'A', releaseDate: '2026年 3月13日（金）', link_cardList: '/card-search/index.php?pg=953&x', description: '・コイン…1枚<br>※x' }).release, '2026-03-13')
assert.deepEqual(cnProducts('<p>商品名称：礼盒</p><p>发售时间</p><p>2027年1月15日10时起</p><p>商品内容</p><p>1. 补充包 3包</p><p>※本文</p><p>最新资讯</p><p>商品名称：x</p>'),
  [{ name: '礼盒', release: '2027-01-15', contents: ['1. 补充包 3包'] }])

// entries: official, a box size from TCGplayer, a Chinese booster; never an unpaired guess
const products = [
  { idProduct: 1, name: 'Rapid Strike Premium Trainer Box', category: 1015, lang: 'ja', setId: null },
  { idProduct: 2, name: 'Tag Bolt Booster Box', category: 53, lang: 'ja', setId: 'SM9' },
  { idProduct: 3, name: 'Tag Bolt Booster', category: 52, lang: 'ja', setId: 'SM9' },
  { idProduct: 4, name: 'CSV1C: Eternal Birth Booster', category: 52, lang: 'zhs', setId: 'zhs-CSV1C' },
  { idProduct: 5, name: 'Some Chinese Gift Box', category: 1015, lang: 'zhs', setId: null },
  { idProduct: 6, name: 'Unpaired Japanese Set', category: 1015, lang: 'ja', setId: null },
]
const entries = buildAsia({
  products, sets, cards: { ja: new Map(), zhs: new Map() },
  pairs: { ja: { 1: { title: 'T', release: '2021-01-22' } } },
  sources: {
    ja: { products: [{ title: 'T', release: '2021-01-22', lines: ['拡張パック「 連撃マスター」×15パック'] }] },
    boxes: { 7: { code: 'SM9', boxes: [{ name: 'Tag Bolt Booster Box', packs: 30 }] } },
  },
})
assert.deepEqual(entries.map(e => [e.idProduct, e.packs, e.source]), [[1, 15, 'official'], [2, 30, 'tcgplayer'], [4, 1, 'name']])
assert.equal(entries[1].contents[0].idProduct, 3)
console.log('sealed-asia: ok')

// a mainland list: packs by set, a card named but not linked, odds notes skipped
import { cnContents } from './lib/sealed-asia.mjs'
const zhs = setIndex([{ id: 'zhs-151C', lang: 'zhs', name: '收集啦151' }], 'zhs')
const cn = cnContents(['1. 妙蛙种子闪卡 1张', '全2种，随机获得其中1张。', '2. 收集啦151 旅 补充包（5张） 2包', '3. 宝可梦硬币 1枚'], { sets: zhs, english: () => 'Bulbasaur' })
assert.deepEqual(cn.contents, [{ kind: 'promo', count: 1, name: 'Bulbasaur' }, { kind: 'pack', count: 2, setId: 'zhs-151C' }, { kind: 'item', count: 1, type: 'coin', name: 'Coin' }])
assert.equal(cn.packs, 2)
console.log('sealed-asia zhs: ok')

{ // the weekly refresh keeps the promo cards when card-search fails, and replaces them when it works
  const listed = { productTitle: 'A', releaseDate: '2026年 3月13日', link_cardList: '?pg=953', description: 'プロモカード' }
  const old = () => ({ ja: { at: 0, products: [{ type: 'expansion', ...jaProduct(listed), promoCards: [{ name: 'x', id: 'SV-P-001' }] }] } })
  const site = (cards) => async (url) => {
    if (url.includes('products/resultAPI')) return JSON.stringify({ maxPage: 1, products: url.includes('expansion') ? [listed] : [] })
    if (url.includes('card-search')) return cards(url)
    if (url.includes('sitemap')) return ''
    throw new Error(url)
  }
  const opts = { log: () => {}, pairs: { 1: { title: 'A', release: '2026-03-13' } } }
  let got = await refresh(old(), { ...opts, read: site(() => { throw new Error('down') }) })
  assert.deepEqual(got.ja.products[0].promoCards, [{ name: 'x', id: 'SV-P-001' }])
  got = await refresh(old(), { ...opts, read: site((url) => (url.includes('resultAPI')
    ? JSON.stringify({ maxPage: 1, cardList: [{ cardID: 1, cardNameViewText: 'y', cardThumbFile: '/card_images/large/SV-P/1.jpg' }] })
    : 'class="subtext">&nbsp;002&nbsp;/&nbsp;')) })
  assert.deepEqual(got.ja.products[0].promoCards, [{ name: 'y', id: 'SV-P-002' }])
}
{ // a hanging host is left after a few failures, a run reads only so much, and the cache is saved on the way
  const urls = Array.from({ length: CAPS.pages + 20 }, (_, i) => `https://www.pokemon.cn/tcg/product/${i}.html`)
  let tries = 0, saved = 0
  const site = (page) => async (url) => {
    if (url.includes('post-sitemap.xml')) return urls.map(u => `<loc>${u}</loc>`).join('')
    if (url.includes('sitemap')) return ''
    tries++
    return page(url)
  }
  const opts = { log: () => {}, save: (c) => { saved = Object.keys(c.zhs.pages).length } }
  const fresh = () => ({ ja: { at: Date.now(), products: [] } })
  let got = await refresh(fresh(), { ...opts, read: site(() => { throw new Error('hang') }) })
  assert.equal(tries, MAX_FAILS)
  // the failed ones go last the next run
  tries = 0
  got = await refresh(got, { ...opts, read: site(() => '') })
  assert.equal(tries, CAPS.pages); assert.equal(saved, CAPS.pages); assert.ok(!got.zhs.pages[urls[0]])
  tries = 0
  let midway
  saved = 0
  await refresh(fresh(), { ...opts, read: site((url) => { if (url === urls[15]) midway = saved; if (tries > 25) throw new Error('hang'); return '' }) })
  assert.equal(tries, 25 + MAX_FAILS); assert.equal(midway, 10)
}
console.log('sealed-asia refresh: ok')
