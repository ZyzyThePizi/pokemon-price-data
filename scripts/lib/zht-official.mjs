// Traditional-Chinese Pokémon cards (Taiwan and Hong Kong share one official list) from the official site
// https://asia.pokemon-card.com/tw/card-search/ . Checked 2026-12-10: HTTP 200, no bot challenge, no robots.txt rules.
//
// What the site gives (docs/references/chinese-cards-data-2026-12-09.md, docs/dev/chinese-plan.md):
//   search page   every expansion code with its name (137 on 2026-12-10), newest first
//   list page     `list/?pageNo=N&expansionCodes=CODE[&rarity[]=ID]` : 20 detail ids a page, "/ 共 N 頁"
//   detail page   name, stage, HP, type, number "001/098", regulation mark, illustrator, Pokédex number, the set's
//                 symbol, the picture `card-img/tw<id, 8 digits>.png`. No rarity (the rarity filter on the list gives it).
// Pure parsers here (tested without the network); the crawl and the cache are in build-zht-catalog.mjs.

export const ASIA = 'https://asia.pokemon-card.com/tw'
export const UA = 'CIAC-Catalog/2.0.0 (+https://github.com/ZyzyThePizi/pokemon-price-data)'

/** the site's rarity filter: value → the mark printed on the card */
export const RARITY_IDS = { 1: 'C', 2: 'U', 3: 'R', 4: 'RR', 5: 'RRR', 6: 'PR', 7: 'TR', 8: 'SR', 9: 'HR', 10: 'UR', 11: '—', 12: 'K',
  13: 'A', 14: 'AR', 15: 'SAR', 16: 'S', 17: 'SSR', 18: 'ACE', 19: 'BWR', 20: 'MUR', 21: 'MA', 22: 'FUR' }

const text = (s) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

/** search page → [{ code, name }] in the site's order (newest first) */
export function parseExpansions(html) {
  const out = []
  for (const m of String(html).matchAll(/<input[^>]*class="expansionCode"[^>]*value="([^"]+)"[^>]*>\s*<label[^>]*>([^<]*)<\/label>/g)) out.push({ code: m[1], name: text(m[2]) })
  return out
}

/** list page → { ids: [detail ids], pages } */
export function parseList(html) {
  const ids = [...new Set([...String(html).matchAll(/href="\/tw\/card-search\/detail\/(\d+)\/"/g)].map(m => Number(m[1])))]
  const pages = Number(/共\s*(\d+)\s*頁/.exec(html)?.[1]) || (ids.length ? 1 : 0)
  return { ids, pages }
}

const ENERGY_WORD = { Grass: 'Grass', Fire: 'Fire', Water: 'Water', Lightning: 'Lightning', Psychic: 'Psychic', Fighting: 'Fighting', Darkness: 'Darkness',
  Metal: 'Metal', Fairy: 'Fairy', Dragon: 'Dragon', Colorless: 'Colorless' }

/** detail page → the card's fields, or null when it is not a card page */
export function parseDetail(html, id) {
  const h = String(html)
  const head = /<h1 class="pageHeader cardDetail">([\s\S]*?)<\/h1>/.exec(h)?.[1]
  if (!head) return null
  const stage = text(/<span class="evolveMarker">([\s\S]*?)<\/span>/.exec(head)?.[1]) || null
  const name = text(head.replace(/<span class="evolveMarker">[\s\S]*?<\/span>/, ''))
  const num = /<span class="collectorNumber">\s*([^<]*?)\s*<\/span>/.exec(h)?.[1]?.trim() ?? ''
  const nm = /^(?:[A-Za-z]\s+)?([0-9A-Za-z]+)\s*\/\s*([0-9A-Za-z-]+)$/.exec(num)
  const set = /card-img\/mark\/twhk_exp_([^.]+)\.png/.exec(h)?.[1] ?? null
  const main = /<p class="mainInfomation">([\s\S]*?)<\/p>/.exec(h)?.[1] ?? ''
  const hp = Number(/class="number">\s*(\d+)\s*</.exec(main)?.[1]) || null
  const type = ENERGY_WORD[/various_images\/energy\/(\w+)\.png/.exec(main)?.[1]] ?? null
  const header = text(/<div class="skillInformation">\s*<h3 class="commonHeader">([\s\S]*?)<\/h3>/.exec(h)?.[1]) || null
  const pokemon = hp != null || !!stage
  const category = pokemon ? 'Pokemon' : /能量/.test(header ?? name) ? 'Energy' : 'Trainer'
  const trainerKind = !pokemon ? header : null
  const dex = Number(/<h3>No\.(\d+)\s/.exec(h)?.[1]) || null
  const illus = text(/<div class="illustrator">[\s\S]*?<a [^>]*>([^<]*)<\/a>/.exec(h)?.[1]) || null
  const mark = text(/<span class="alpha">([\s\S]*?)<\/span>/.exec(h)?.[1]) || null
  const attacks = [...h.matchAll(/<span class="skillName">([^<]*)<\/span>/g)].map(m => text(m[1])).filter(Boolean)
  const flavor = text(/<p class="discription">([\s\S]*?)<\/p>/.exec(h)?.[1]).replace(/ /g, '') || null // the page breaks its lines, Chinese has no spaces
  // (the newest sets' pages carry no set symbol: the caller knows the set from the list it read)
  if (!name || !nm) return null
  return { id: Number(id), name, stage, number: nm[1], total: nm[2], set, hp, type, category, trainerKind, dex, illustrator: illus, mark, attacks, flavor,
    image: `${ASIA}/card-img/tw${String(id).padStart(8, '0')}.png` }
}

/** a Traditional stage word → the catalog's stage names (TCGdex's) */
export const STAGE = { '基礎': 'Basic', '1階進化': 'Stage1', '2階進化': 'Stage2' }
/** the set's heading, from its code (the site's codes follow the Japanese ones from M1 on); promos keep their own */
export function serieOf(code) {
  if (/-P$/i.test(code)) return ['PROMO', 'Promos']
  if (/^M/i.test(code)) return ['M', 'Mega Evolution']
  if (/^sv/i.test(code)) return ['SV', 'Scarlet & Violet']
  if (/^SM/i.test(code)) return ['SM', 'Sun & Moon']
  if (/^A[CS]/i.test(code)) return ['SM', 'Sun & Moon']
  if (/^S/i.test(code)) return ['S', 'Sword & Shield']
  return ['OTHER', 'Other']
}

// ---- release dates (product pages, 2026-12-10) -----------------------------------------------------------------
// The product list (/products/) names every product and links its page; a page that still has a sale date says
// "發售日： 12月4日（五）" (no year for current sets, "2022月3月11日" with one on a few). Pages of the 2019-2021 sets keep no
// date at all, only the month their pictures were uploaded (…/assets_c/2019/12/…): the month, not the day.
const WEEK = '日一二三四五六'
const NAME_KEY = (s) => String(s).replace(/[\s「」『』 ・]/g, '')
export const productKey = NAME_KEY
/** [{ name, url }] from the products page; a set is found by its name */
export function parseProducts(html) {
  return [...html.matchAll(/<li id="product-ID-\d+" class="products-item">[\s\S]*?href="([^"]+)"[\s\S]*?<div class="name">([^<]*)<\/div>/g)]
    .map(m => ({ name: m[2], url: new URL(m[1], `${ASIA}/products/`).href }))
}
/** the first sale date on a product page: { y, m, d, w } (y, w may be null) or null */
export function parseSaleDate(html) {
  const txt = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  const m = /(?:發售日|發行日|發售)[:：\s]*(?:(\d{4})\s*[年月]\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(?:[（(]([日一二三四五六])[）)])?/.exec(txt)
  return m ? { y: m[1] ? +m[1] : null, m: +m[2], d: +m[3], w: m[4] ?? null } : null
}
/** the earliest "YYYY-MM" a page's pictures were uploaded in, or null */
export function parseUploadMonth(html) {
  const ms = [...html.matchAll(/(?:assets_c|uploads(?:\/sites\/\d+)?)\/(20\d\d)\/(\d\d)\//g)].map(m => `${m[1]}-${m[2]}`).sort()
  return ms[0] ?? null
}
/** a sale date to 'YYYY-MM-DD': with a year as is, otherwise the year (within 2 of `near`, 'YYYY-MM-DD') whose weekday fits and is closest */
export function resolveSaleDate(d, near) {
  const pad = (n) => String(n).padStart(2, '0')
  if (d.y) return `${d.y}-${pad(d.m)}-${pad(d.d)}`
  const at = Date.parse(`${near}T00:00:00Z`); const y0 = +near.slice(0, 4)
  let best = null
  for (let y = y0 - 2; y <= y0 + 2; y++) {
    const t = Date.UTC(y, d.m - 1, d.d); const dt = new Date(t)
    if (dt.getUTCDate() !== d.d || (d.w && WEEK[dt.getUTCDay()] !== d.w)) continue
    if (!best || Math.abs(t - at) < best.diff) best = { diff: t - at < 0 ? at - t : t - at, t }
  }
  return best ? new Date(best.t).toISOString().slice(0, 10) : null
}
