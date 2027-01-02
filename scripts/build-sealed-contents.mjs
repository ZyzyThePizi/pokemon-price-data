// What is inside each sealed product, for the app's product page.
//
// Output: catalog/v2/sealed-info.json
//   [{ idProduct, lang, setId, releaseDate, packs, complete, source: 'pkmjson'|'official'|'text'|'tcgplayer'|'name',
//      contents: [{ kind: 'pack'|'promo'|'sealed'|'item', count, setId?, cardId?, idProduct?, variant?, name?, type? }] }]
// A promo's `variant` is its print's code in that card's `variants` (cosmos, Pokémon Center stamp), `idProduct` that print's product.
// Japanese and Chinese products: also the official pages (lib/sealed-asia-fetch.mjs, cached in sealed-asia-sources.json).
// Reads: prices/products.json, the catalog's cards and sets, sealed-images.json (the TCGplayer pairs),
// sealed-sources.json (the CardText facts build-sealed-images.mjs keeps: run that first) and pkmjson's
// latest release (data CC BY 4.0, checked against its SHA256SUMS).
//
// Run: node scripts/build-sealed-contents.mjs [--fresh]   (--fresh: don't keep richer entries of the last file)
// Env: SEALED_SOURCES, another sealed-sources.json; SEALED_ASIA_OFFLINE=1, the cached Asian pages only; PKMJSON_FILE, a downloaded AllProducts.json.gz
import { readFile, rename, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import path from 'node:path'
import { expansionLanguages } from './lib/cm-match.mjs'
import { buildEntry, chineseLang, indexPkmjson, merge, pkmjsonThin, sameEra, sealedLang } from './lib/sealed-contents.mjs'
import { promoIndex, withChoices } from './lib/sealed-promos.mjs'
import { addAsia, buildAsia, linkPromos } from './lib/sealed-asia.mjs'
import { refresh } from './lib/sealed-asia-fetch.mjs'
import { keepFilled, withCc } from './lib/sealed-cc.mjs'
import { fillPacks, packIndex } from './lib/pack-art.mjs'
import { applyArt, seenSets } from './lib/sealed-art.mjs'
import { refreshCc } from './lib/sealed-cc-fetch.mjs'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const OUT = path.join(ROOT, 'catalog', 'v2')
const PKMJSON = 'https://github.com/ArthurG-data/pkmjson/releases/latest/download/'
const LANGS = ['en', 'ja', 'zhs', 'zht']
const SKIP = new Set([51, 1017, 1028, 1654]) // singles, coins, lots, full sets

const readJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')) } catch { return null } }

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'ciac-relay' }, signal: AbortSignal.timeout(60000) })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

async function pkmjson() {
  try {
    let gz
    if (process.env.PKMJSON_FILE) gz = await readFile(process.env.PKMJSON_FILE)
    else {
      gz = await get(`${PKMJSON}AllProducts.json.gz`)
      const sums = String(await get(`${PKMJSON}SHA256SUMS`))
      if (!sums.includes(createHash('sha256').update(gz).digest('hex'))) throw new Error('pkmjson: checksum mismatch')
    }
    const { meta, data } = JSON.parse(gunzipSync(gz))
    console.log(`  pkmjson ${meta?.version} (${meta?.date})`)
    return data
  } catch (err) {
    console.warn(`  pkmjson: ${err.message}; the last file's entries are kept`)
    return null
  }
}

/** Simplified Chinese cards by the CardCorpus picture they are built from (cards-zhs.json) */
async function zhsCards() {
  const c = await readJson(path.join(OUT, 'cards-zhs.json'))
  const F = Object.fromEntries((c?.fields ?? []).map((k, i) => [k, i]))
  return new Map((c?.rows ?? []).map(r => [r[F.id], { setId: r[F.setId], variants: r[F.variants] ?? [], name: r[F.name], image: r[F.image] }]))
}

const rowsOf = (table) => {
  const F = Object.fromEntries((table?.fields ?? []).map((k, i) => [k, i]))
  return (table?.rows ?? []).map(r => ({ id: r[F.id], lang: r[F.lang], name: r[F.name], serie: r[F.serieId] ?? r[F.serie], release: r[F.releaseDate] }))
}

async function main() {
  const products = await readJson(path.join(ROOT, 'prices', 'products.json'))
  if (!products) throw new Error('prices/products.json missing')
  const P = Object.fromEntries(products.fields.map((k, i) => [k, i]))
  const expansionOf = new Map(products.rows.map(r => [r[P.idProduct], r[P.idExpansion]]))

  const rows = {}, cards = {}, sets = {}, expSets = {}
  let fields = []
  for (const l of LANGS) {
    const c = await readJson(path.join(OUT, `cards-${l}.json`))
    rows[l] = c?.rows ?? []
    if (l === 'en') fields = c?.fields ?? []
    const F = Object.fromEntries((c?.fields ?? []).map((k, i) => [k, i]))
    cards[l] = new Map(rows[l].map(r => [r[F.id], { setId: r[F.setId], variants: r[F.variants] ?? [], name: r[F.name], nameEn: r[F.nameEn] ?? null, image: r[F.image] ?? null, idProduct: r[F.variants]?.find(v => v[1])?.[1] ?? null }]))
    // the set most of an expansion's singles are in
    const count = expSets[l] = new Map()
    for (const r of rows[l]) for (const v of r[F.variants] ?? []) {
      const exp = v[1] && expansionOf.get(v[1])
      if (!exp) continue
      const m = count.get(exp) ?? count.set(exp, new Map()).get(exp)
      m.set(r[F.setId], (m.get(r[F.setId]) ?? 0) + 1)
    }
    sets[l] = new Set(rows[l].map(r => r[F.setId]))
  }
  // every language's own matches count here: only Japanese cards in an expansion make it Japanese
  const expLang = {}
  for (const l of LANGS) expLang[l] = expansionLanguages(products, { [l]: rows[l] }, fields, l)[l]
  const claimsOf = (exp) => LANGS.filter(l => expLang[l].has(exp))
  const claimed = [...new Set(products.rows.map(r => r[P.idExpansion]))].filter(e => claimsOf(e).length).sort((a, b) => a - b)
  const near = (exp) => {
    const i = claimed.findIndex(e => e > exp)
    const around = i < 0 ? [] : claimed.slice(Math.max(0, i - 2), i + 2).map(e => claimsOf(e).join())
    return around.length === 4 && new Set(around).size === 1 ? around[0] : null
  }

  const cache = await readJson(process.env.SEALED_SOURCES ?? path.join(OUT, 'sealed-sources.json'))
  const factsById = new Map(), tcgLang = new Map(), tcgName = new Map()
  for (const g of Object.values(cache?.tcgplayer?.groups ?? {})) for (const [id, name, facts] of g.items) {
    tcgLang.set(id, g.lang)
    tcgName.set(id, name)
    if (facts) factsById.set(id, facts)
  }
  const tcgOf = new Map(((await readJson(path.join(OUT, 'sealed-images.json')))?.rows ?? [])
    .flatMap(([id, url, source]) => (source === 'tcgplayer' ? [[id, Number(/product\/(\d+)_/.exec(url)?.[1])]] : [])))
  // the sources that gave nothing this time: what they said before stays (merge)
  const down = new Set()
  if (!factsById.size || !tcgOf.size) {
    down.add('text')
    console.warn('  no CardText facts or TCGplayer pairs (run build-sealed-images.mjs first); known products keep their entries')
  }
  const pkm = await pkmjson()
  if (!pkm) down.add('pkmjson')

  const { byCm, byId } = indexPkmjson(pkm)
  const file = path.join(OUT, 'sealed-info.json')
  const last = await readJson(file)
  if (pkm && pkmjsonThin(byCm, last)) {
    down.add('pkmjson')
    console.warn(`  pkmjson: only ${byCm.size} Cardmarket ids; the last file's entries are kept`)
  }
  const pairOf = (id) => tcgLang.get(tcgOf.get(id)) ?? null
  const sealed = products.rows.filter(r => !SKIP.has(r[P.idCategory]) && !/live code/i.test(r[P.name]))
  const siblings = new Map()
  for (const r of sealed) {
    const own = byCm.get(r[P.idProduct])
    const l = chineseLang(r[P.name]) ?? pairOf(r[P.idProduct]) ?? (own ? (own.every(e => e.language === 'ja') ? 'ja' : 'en') : null)
    if (!l) continue
    const m = siblings.get(r[P.idExpansion]) ?? siblings.set(r[P.idExpansion], new Map()).get(r[P.idExpansion])
    m.set(l, (m.get(l) ?? 0) + 1)
  }
  const setOf = (idProduct, exp, lang) => [...(expSets[lang].get(exp) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0]
    ?? (byCm.get(idProduct) ?? []).map(e => e.set).find(s => sets[lang].has(s)) ?? null

  // the promos' cards: English products only (the Japanese and Chinese ones have no text to read)
  const S = await readJson(path.join(OUT, 'sets.json'))
  const SF = Object.fromEntries(S.fields.map((k, i) => [k, i]))
  const setInfo = new Map(S.rows.filter(r => r[SF.lang] === 'en').map(r => [r[SF.id], { serie: r[SF.serieId], release: r[SF.releaseDate] }]))
  const F = Object.fromEntries(fields.map((k, i) => [k, i]))
  const promos = promoIndex(rows.en.map(r => ({ id: r[F.id], setId: r[F.setId], name: r[F.name], variants: r[F.variants] ?? [] })), setInfo,
    sealed.map(r => ({ idProduct: r[P.idProduct], name: r[P.name], setId: setOf(r[P.idProduct], r[P.idExpansion], 'en') })))

  const out = [], asiaProducts = [], total = {}, langs = new Map(), otherBox = new Map()
  const partial = down.size > 0
  for (const r of sealed) {
    const idProduct = r[P.idProduct], name = r[P.name], category = r[P.idCategory], exp = r[P.idExpansion]
    const pair = pairOf(idProduct)
    // with a source down only the cards and the name can tell a language
    const lang = sealedLang(name, partial ? { claims: claimsOf(exp) } : { claims: claimsOf(exp), pair, siblings: siblings.get(exp), near: near(exp) })
    langs.set(idProduct, lang ?? (partial ? null : 'unknown'))
    if (!lang) { total.unknown = (total.unknown ?? 0) + 1; continue }
    total[lang] = (total[lang] ?? 0) + 1
    const setId = setOf(idProduct, exp, lang)
    if (lang !== 'en') asiaProducts.push({ idProduct, name, category, lang, setId })
    const tcg = tcgOf.get(idProduct)
    const sameBox = !tcg || sameEra(idProduct, name, tcgName.get(tcg) ?? '')
    if (!sameBox) otherBox.set(idProduct, tcgName.get(tcg))
    const entry = buildEntry({ idProduct, name, category, lang, setId },
      { byCm, byId, cards: cards[lang], setOk: (s) => sets[lang].has(s), 
        facts: pair === lang && sameBox ? factsById.get(tcg) : undefined, promos: lang === 'en' ? promos : undefined })
    if (entry) out.push(entry)
  }

  if (otherBox.size) console.log(`  paired with another box's text: ${[...otherBox].map(([id, n]) => `${id} (${n})`).join(', ')}`)

  const pairs = JSON.parse(await readFile(new URL('./lib/sealed-asia-pairs.json', import.meta.url), 'utf8'))
  const groups = Object.entries(cache?.tcgplayer?.groups ?? {}).filter(([, g]) => g.lang === 'ja' && g.items.some(([, n]) => /booster box/i.test(n)))
    .map(([id, g]) => ({ groupId: id, code: g.name.split(':')[0] }))
  const asiaFile = path.join(OUT, 'sealed-asia-sources.json')
  const known = await readJson(asiaFile)
  // written whole, then moved over: a run cut off mid-write leaves the last cache
  const save = async (cache) => {
    await writeFile(`${asiaFile}.tmp`, JSON.stringify(cache))
    await rename(`${asiaFile}.tmp`, asiaFile)
  }
  const sources = process.env.SEALED_ASIA_OFFLINE ? known ?? {} : await refresh(known ?? {}, { pairs: pairs.ja, groups, save })
  if (!sources.ja?.products?.length || !Object.keys(sources.zhs?.pages ?? {}).length) down.add('official')
  if (!Object.keys(sources.boxes ?? {}).length) down.add('tcgplayer')
  if (!process.env.SEALED_ASIA_OFFLINE && !(down.has('official') && !known)) await save(sources)
  const zhs = await readJson(path.join(OUT, 'sets-zhs.json'))
  const nameOf = (table) => {
    const Z = Object.fromEntries((table?.fields ?? []).map((k, i) => [k, i]))
    return (table?.rows ?? []).map(r => ({ id: r[Z.id], lang: r[Z.lang], name: r[Z.name] }))
  }
  const productName = new Map(sealed.map(r => [r[P.idProduct], r[P.name]]))
  const all = addAsia(out, buildAsia({ products: asiaProducts, sources, pairs, sets: [...nameOf(S), ...nameOf(zhs)], cards }))
    .map(e => {
      if (e.lang === 'en' || !cards[e.lang]) return e
      const { name, ...entry } = linkPromos({ ...e, name: productName.get(e.idProduct) }, cards[e.lang])
      return entry
    })

  const previous = process.argv.includes('--fresh') ? null : last
  const wrong = (old) => (langs.get(old.idProduct) ?? old.lang) !== old.lang || (old.source === 'text' && otherBox.has(old.idProduct))
  const merged = merge(previous, all, wrong, down,
    // what was wrong goes, the product stays: its new language and nothing it did not say
    (old) => ({ idProduct: old.idProduct, lang: langs.get(old.idProduct) === 'unknown' ? null : langs.get(old.idProduct) ?? old.lang,
      setId: null, releaseDate: old.releaseDate ?? null, packs: null, complete: false, source: 'name', contents: [] }))
  // the promo cards no other source names: CardCorpus lists what each product gave out
  const ccFile = path.join(OUT, 'sealed-cc.json')
  const ccLast = await readJson(ccFile) ?? {}
  const names = new Map(products.rows.map(r => [r[P.idProduct], r[P.name]]))
  const chosen = withChoices(merged, cards.ja)
  const cc = process.env.SEALED_CC_OFFLINE ? ccLast : await refreshCc(ccLast, chosen, names)
  if (!process.env.SEALED_CC_OFFLINE && cc.list.length) await writeFile(ccFile, JSON.stringify(cc))
  const zhsMap = await zhsCards()
  // then what match-sealed-art.mjs found in the boxes' photos before
  const found = applyArt(withCc(chosen, cc, names, { ...cards, zhs: zhsMap }), await readJson(path.join(OUT, 'sealed-art.json')), cards)
  const filled = keepFilled(found, previous?.filter(old => !wrong(old)))

  // the boosters' pictures: by the set's code where Cardmarket's booster has none, else what the text or the time says
  const allCards = { en: cards.en, ja: cards.ja, zhs: zhsMap }
  const index = packIndex({
    sets: [...rowsOf(S), ...rowsOf(await readJson(path.join(OUT, 'sets-zhs.json')))], cards: allCards, cache,
    products: products.rows.map(r => ({ idProduct: r[P.idProduct], name: r[P.name], expansion: r[P.idExpansion], category: r[P.idCategory] })),
    images: new Map(((await readJson(path.join(OUT, 'sealed-images.json')))?.rows ?? []).map(r => [r[0], r[1]])),
  })
  const art = await readJson(path.join(OUT, 'sealed-art.json')) ?? {}
  const entries = filled.map(e => fillPacks(e, { index, facts: factsById.get(tcgOf.get(e.idProduct)), seen: seenSets(art[`${e.idProduct}|packs`]) }))
  await writeFile(file, JSON.stringify(entries))

  if (down.size) console.warn(`  down: ${[...down].join(', ')}`)
  const tally = (key) => entries.reduce((m, e) => (m[e[key]] = (m[e[key]] ?? 0) + 1, m), {})
  console.log(`sealed info: ${entries.length} of ${Object.values(total).reduce((a, b) => a + b, 0)} products, ${entries.filter(e => e.complete).length} complete, ${entries.filter(e => e.packs !== null).length} with a pack count`)
  const rowsOfPromo = entries.flatMap(e => e.contents.filter(c => c.kind === 'promo'))
  console.log(`  promos: ${rowsOfPromo.filter(c => c.cardId).length} of ${rowsOfPromo.length} have their card`)
  console.log('  by source', tally('source'), '\n  by language', tally('lang'), 'of', total)
}

main().catch((err) => { console.error(err); process.exit(1) })
