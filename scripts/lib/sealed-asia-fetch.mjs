// The official Japanese and mainland Chinese product pages, read politely and cached (for sealed-asia.mjs).
//
// ja:  https://www.pokemon-card.com/products/resultAPI.php (the JSON behind the official product list)
// zhs: https://www.pokemon.cn/tcg/product/*.html, listed in the site's own post sitemaps
// asia.pokemon-card.com (zht) was under maintenance (HTTP 503) on 2026-12-29: no reader yet.
//
// Cache file: { ja: { at, products: [...] }, zhs: { pages: { url: { at, products: [...] } } } }
// A source that is down keeps what was read before: it is left after MAX_FAILS failures in a row, each run reads at
// most CAPS of each (the rest the next run), and the cache is saved as it fills.
import net from 'node:net'

// the mainland CDN connects slower than Node's 250 ms per address
net.setDefaultAutoSelectFamilyAttemptTimeout?.(5000)
const UA = 'CIAC-Catalog/1.0'
const DAY = 864e5
const JA = 'https://www.pokemon-card.com/products/resultAPI.php'
const CN = 'https://www.pokemon.cn/'
const JA_TYPES = ['expansion', 'construction', 'others']
export const MAX_FAILS = 3
export const CAPS = { promos: 20, boxes: 60, pages: 150 } // products, TCGplayer groups, mainland pages
const SAVE_EVERY = 10

let last = 0
async function politeGet(url) {
  const wait = last + 1100 - Date.now()
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
  last = Date.now()
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.text()
}

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&#039;/g, "'").replace(/&#8220;|&#8221;|&quot;/g, '"')
  .replace(/&#215;|&times;/g, '×').replace(/&#8211;/g, '-').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))

export const textLines = (html) => decode(String(html ?? '').replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
  .replace(/<br\s*\/?>|<\/(p|li|div|h\d|tr|td|ul|ol)>/gi, '\n').replace(/<[^>]+>/g, ''))
  .split('\n').map(l => l.replace(/[\s　]+/g, ' ').trim()).filter(Boolean)

/** one entry of the official Japanese list */
export function jaProduct(p) {
  const d = /(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/.exec(p.releaseDate ?? '')
  return {
    title: String(p.productTitle).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    release: d ? `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}` : null,
    pg: Number(/[?&]pg=(\d+)/.exec(p.link_cardList ?? '')?.[1]) || null,
    page: p.link_detailPage || null,
    lines: textLines(p.description),
  }
}

/** the products of one mainland news page: each 商品名称 starts one, its 商品内容 lines end at the first ※ */
export function cnProducts(html) {
  const lines = textLines(html)
  const end = lines.findIndex(l => l === '最新资讯')
  const body = end > 0 ? lines.slice(0, end) : lines
  const out = []
  let cur = null, listing = false
  for (let i = 0; i < body.length; i++) {
    const l = body[i]
    const named = /^商品名称\s*[：:]?\s*(.*)$/.exec(l)
    if (named) { out.push(cur = { name: named[1] || body[++i] || '', release: null, contents: [] }); listing = false; continue }
    if (!cur) continue
    if (/^发售(时间|日期)/.test(l)) {
      const d = /(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/.exec(`${l} ${body[i + 1] ?? ''}`)
      if (d) cur.release ??= `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}`
    }
    // the first part shares the heading's line: "商品内容1. … 3包"
    const head = /^(?:商品内容|内容物|商品构成|产品内容)\s*[：:]?\s*(.*)$/.exec(l)
    if (head) { listing = true; if (head[1]) cur.contents.push(head[1]); continue }
    // "※" notes sit between the parts; the list ends at the next heading, or where a numbered list stops numbering
    if (listing) {
      if (/^(商品规格|发售(时间|日期)|建议零售价|注意|目录|商品介绍)/.test(l)) listing = false
      else if (/^[※＊*]/.test(l)) continue
      else if (/^\d+\s*[.、．]/.test(cur.contents[0] ?? '') && !/^(\d+\s*[.、．]|[（(全]|普通|隐藏|本商品)/.test(l)) listing = false
      else if (l.length <= 300) cur.contents.push(l)
      else listing = false
    }
  }
  return out.filter(p => p.name)
}

const CARDS = 'https://www.pokemon-card.com/card-search/'

/** the promo cards of one product: its official card list, then each promo's page for the number */
async function jaPromoCards(pg, get) {
  const list = []
  for (let page = 1, max = 1; page <= max; page++) {
    const d = JSON.parse(await get(`${CARDS}resultAPI.php?regulation_sidebar_form=all&pg=${pg}&sm_and_keyword=true&page=${page}`))
    max = d.maxPage
    list.push(...d.cardList)
  }
  const out = []
  for (const c of list) {
    const set = /\/card_images\/large\/([A-Za-z0-9]+-P)\//.exec(c.cardThumbFile)?.[1]
    if (!set) continue
    const html = await get(`${CARDS}details.php/card/${c.cardID}/regu/all`)
    const no = /class="subtext[\s\S]{0,300}?&nbsp;(\d{3})&nbsp;\/&nbsp;/.exec(html)?.[1]
    out.push({ name: c.cardNameViewText, id: no ? `${set}-${no}` : null })
  }
  return out
}

/**
 * Reads items in order, `cap` of them at most, until MAX_FAILS in a row fail. The ones that failed before go last
 * (failed: { key: time }), so a few dead addresses don't stop every run before the rest is read.
 */
async function readEach(items, read, { cap, key, failed, log, save }) {
  const order = [...items].sort((a, b) => (failed[key(a)] ?? 0) - (failed[key(b)] ?? 0))
  let fails = 0, done = 0
  for (const item of order.slice(0, cap)) {
    try {
      await read(item)
      delete failed[key(item)]
      fails = 0
      if (++done % SAVE_EVERY === 0) await save()
    } catch (err) {
      log(`  ${err.message}`)
      failed[key(item)] = Date.now()
      if (++fails >= MAX_FAILS) { log(`  ${MAX_FAILS} failures in a row: the rest next run`); break }
    }
  }
  await save()
  return done
}

/** booster box sizes TCGplayer's Japanese products state, into out.boxes; groups: [{ groupId, code }] */
async function boxSizes(groups, out, { get, log, save }) {
  const due = groups.filter(({ groupId }) => !(out.boxes[groupId] && Date.now() - out.boxes[groupId].at < 90 * DAY))
  await readEach(due, async ({ groupId, code }) => {
    const d = JSON.parse(await get(`https://tcgcsv.com/tcgplayer/85/${groupId}/products`))
    const boxes = []
    for (const p of d.results) {
      if (!/booster box/i.test(p.name) || /case|set of/i.test(p.name)) continue
      const text = p.extendedData.find(e => e.name === 'Description')?.value?.replace(/<[^>]+>/g, '') ?? ''
      const n = /(?:booster box|each box) (?:contains|includes) (\d+) (?:booster )?packs/i.exec(text)?.[1]
      if (n) boxes.push({ name: p.name, packs: Number(n) })
    }
    out.boxes[groupId] = { at: Date.now(), code, boxes }
  }, { cap: CAPS.boxes, key: (g) => g.groupId, failed: out.boxFailed, log, save })
}

/**
 * pairs: the Japanese pairing table (their products' promo cards are read); groups: TCGplayer's Japanese groups;
 * save: called with the cache so far; read: the page reader (tests)
 */
export async function refresh(cache = {}, { log = console.log, pairs = {}, groups = [], save: write, read: get = politeGet } = {}) {
  const out = { ja: cache.ja ?? { at: 0, products: [] }, zhs: cache.zhs ?? { pages: {} },
    boxes: { ...cache.boxes }, boxFailed: { ...cache.boxFailed }, promoFailed: { ...cache.promoFailed } }
  const save = async () => { await write?.(out) }
  // products listed again this run: their promo cards are read again, the old ones kept until that works
  const again = new Set()

  if (Date.now() - out.ja.at > 7 * DAY) {
    try {
      const products = []
      for (const type of JA_TYPES) {
        for (let page = 1, max = 1; page <= max; page++) {
          const d = JSON.parse(await get(`${JA}?productType=${type}&page=${page}`))
          max = d.maxPage
          products.push(...d.products.map(p => ({ type, ...jaProduct(p) })))
        }
      }
      // never poorer: a product the list no longer shows stays
      const key = (p) => `${p.type}|${p.title}|${p.release}`
      const seen = new Set(products.map(key))
      const old = new Map(out.ja.products.map(p => [key(p), p]))
      for (const p of products) {
        const had = old.get(key(p))
        if (had?.promoCards && had.pg === p.pg) { p.promoCards = had.promoCards; again.add(p) }
      }
      out.ja = { at: Date.now(), products: [...products, ...out.ja.products.filter(p => !seen.has(key(p)))] }
      log(`  pokemon-card.com: ${products.length} products`)
      await save()
    } catch (err) { log(`  pokemon-card.com: ${err.message}; kept ${out.ja.products.length}`) }
  }

  // the promo cards of paired products that name one
  const titles = new Set(Object.values(pairs).map(p => `${p.title}|${p.release}`))
  const due = out.ja.products.filter(p => p.pg && (!p.promoCards || again.has(p)) && titles.has(`${p.title}|${p.release}`) && p.lines.some(l => l.includes('プロモカード')))
  // the ones without any first
  due.sort((a, b) => Number(again.has(a)) - Number(again.has(b)))
  await readEach(due, async (p) => {
    const found = await jaPromoCards(p.pg, get)
    if (found.length || !p.promoCards) p.promoCards = found
  }, { cap: CAPS.promos, key: (p) => p.pg, failed: out.promoFailed, log, save })
  await boxSizes(groups, out, { get, log, save })

  try {
    const urls = []
    for (const f of ['post-sitemap.xml', 'post-sitemap2.xml']) {
      urls.push(...[...(await get(CN + f)).matchAll(/<loc>([^<]*\/tcg\/product\/\d+\.html)<\/loc>/g)].map(m => m[1]))
    }
    // found: rechecked after 90 days; none: after 30
    const stale = urls.filter(url => {
      const have = out.zhs.pages[url]
      return !have || Date.now() - have.at >= (have.products.length ? 90 : 30) * DAY
    })
    const read = await readEach(stale, async (url) => {
      const have = out.zhs.pages[url]
      const products = cnProducts(await get(url))
      out.zhs.pages[url] = { at: Date.now(), products: products.length || !have ? products : have.products }
    }, { cap: CAPS.pages, key: (url) => url, failed: (out.zhs.failed ??= {}), log, save })
    log(`  pokemon.cn: ${urls.length} product pages, ${read} read`)
  } catch (err) { log(`  pokemon.cn: ${err.message}; kept`) }
  return out
}
