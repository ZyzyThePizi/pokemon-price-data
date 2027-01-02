// The Traditional-Chinese parsers on saved pages of asia.pokemon-card.com (2026-12-10), no network: `node scripts/test-zht.mjs`
import { readFile } from 'node:fs/promises'
import { parseExpansions, parseList, parseDetail, serieOf, STAGE, parseProducts, parseSaleDate, parseUploadMonth, resolveSaleDate } from './lib/zht-official.mjs'

let failed = 0
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) failed++ }
const fx = (n) => readFile(new URL(`./fixtures/${n}`, import.meta.url), 'utf8')

const ex = parseExpansions(await fx('zht-search.html'))
ok(ex.length === 3 && ex[0].code === 'M7' && ex[0].name === '擴充包「波導探求者」', 'search: the expansion codes with their names')
const list = parseList(await fx('zht-list.html'))
ok(list.ids.join() === '12751,12752,12753' && list.pages === 7, 'list: the detail ids and the page count')
const p = parseDetail(await fx('zht-detail-pokemon.html'), 12751)
ok(p?.name === '榛果球' && p.stage === '基礎' && STAGE[p.stage] === 'Basic' && p.hp === 70 && p.type === 'Grass' && p.category === 'Pokemon', 'Pokémon: name, stage, HP, type')
ok(p?.number === '001' && p.total === '098' && p.set === 'SV10' && p.mark === 'I' && p.dex === 204 && p.illustrator === 'YASHIRO Nanaco', 'Pokémon: number, set, regulation mark, Pokédex number, illustrator')
ok(p?.image === 'https://asia.pokemon-card.com/tw/card-img/tw00012751.png', 'Pokémon: the picture')
ok(p?.flavor === '最喜歡把樹皮疊在身上加厚外殼。就算因此變重也毫不在意。', 'Pokémon: the flavour text')
const t = parseDetail(await fx('zht-detail-trainer.html'), 12840)
ok(t?.name === '火箭隊的接收器' && t.category === 'Trainer' && t.trainerKind === '物品卡' && t.hp === null && t.number === '090' && t.set === 'SV10', 'Trainer: an item, no HP')
ok(parseDetail('<html>nothing</html>', 1) === null, 'a page that is not a card gives null')
ok(serieOf('M7')[0] === 'M' && serieOf('SV10')[0] === 'SV' && serieOf('S12a')[0] === 'S' && serieOf('SV-P')[0] === 'PROMO' && serieOf('AC1a')[0] === 'SM', 'sets: the heading from the code')

// release dates
ok(JSON.stringify(parseSaleDate('<p>建議售價：54元 發售日： 12月4日（五）</p>')) === '{"y":null,"m":12,"d":4,"w":"五"}', 'date: day, month and weekday')
ok(parseSaleDate('<p>發售日： 2022月3月11日（五）</p>')?.y === 2022, 'date: a year written before the month')
ok(parseSaleDate('<p>no date</p>') === null, 'date: none')
ok(resolveSaleDate({ y: null, m: 12, d: 4, w: '五' }, '2026-11-27') === '2026-12-04', 'date: the year whose weekday fits (2026-12-04 is a Friday)')
ok(resolveSaleDate({ y: null, m: 12, d: 4, w: '五' }, '2020-01-01') === '2020-12-04' || resolveSaleDate({ y: null, m: 12, d: 4, w: '五' }, '2020-01-01') === '2021-12-04', 'date: another year with the same weekday')
ok(parseUploadMonth('<img src="/tw/archive/common/assets_c/2019/12/A_1.png"><img src="/tw/wp-content/uploads/sites/2/2020/01/x.png">') === '2019-12', 'date: the earliest upload month')
ok(parseProducts('<li id="product-ID-1" class="products-item"><a href="https://asia.pokemon-card.com/tw/archive/special/card/m7/"></a><div class="name">擴充包「波導探求者」</div></li>')[0]?.url.endsWith('/m7/'), 'products: name and link')
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
