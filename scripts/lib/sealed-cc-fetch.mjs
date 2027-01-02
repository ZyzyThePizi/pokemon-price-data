// The requests behind sealed-cc.mjs, cached in catalog/v2/sealed-cc.json: the distribution list (one request a run),
// the files of the products that need one (again after 30 days) and CardCorpus's ids/tcgdex.json (only when a card it
// has not paired yet turns up, at most weekly). A source that fails leaves the cache as it was.
import { rowNames, findDistribution, indexDistributions } from './sealed-cc.mjs'

const API = 'https://pokemon.cardcorpus.com/v1'
const AGAIN = 30 * 864e5

async function get(path) {
  const res = await fetch(`${API}/${path}`, { headers: { 'user-agent': 'CIAC-Catalog/1.0 (https://ciac-tcg.com)' }, signal: AbortSignal.timeout(90000) })
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res.json()
}

/** only what the matching reads */
const slim = (d) => ({
  variants: (d.variants ?? []).map(c => ({
    set: c.set, id: c.id, name: c.name, ...(c.englishName && c.englishName !== c.name ? { englishName: c.englishName } : {}),
    variant: { id: c.variant?.id, picture: c.variant?.picture?.front ? { front: { image: c.variant.picture.front.image } } : undefined },
    picture: c.picture?.front ? { front: { image: c.picture.front.image } } : undefined,
  })),
})

/** a list much shorter than the cached one is a broken answer, not news: the cached one stays */
const thin = (next, old, share) => !next.length || next.length < share * (old?.length ?? 0)

const openRows = (e) => e.contents.some(c => c.kind === 'promo' && !c.cardId && !c.image && !c.choices && (!rowNames(c.name).length || !/\bpack$/i.test(c.name)))

/**
 * cache: { list?, files?: { id: { at, variants } }, ids?: { "set|id": ourId|null }, idsAt? }
 * entries: sealed-info entries; names: Map idProduct → product name
 */
export async function refreshCc(cache, entries, names, { now = Date.now(), pause = 400, log = console.warn } = {}) {
  const files = { ...(cache.files ?? {}) }, ids = { ...(cache.ids ?? {}) }
  let list = cache.list ?? [], idsAt = cache.idsAt ?? 0
  try {
    const next = (await get('distributions.json')).distributions.map(({ id, name, category, catalogs }) => ({ id, name, category, catalogs }))
    if (thin(next, list, 0.9)) throw new Error(`distributions.json: only ${next.length} of ${list.length}`)
    list = next
  }
  catch (err) { log(`  cardcorpus: ${err.message}; the last list is used`) }
  const by = indexDistributions(list)
  const wanted = new Set()
  for (const e of entries) {
    if (!openRows(e)) continue
    for (const id of findDistribution(by, names.get(e.idProduct) ?? '', e.lang)?.ids ?? []) wanted.add(id)
  }
  let failed = 0
  for (const id of wanted) {
    if (files[id] && now - files[id].at < AGAIN) continue
    try {
      const next = slim(await get(`distributions/${id}.json`))
      if (!thin(next.variants, files[id]?.variants, 0.8)) files[id] = { at: now, ...next }
      else log(`  cardcorpus: distributions/${id}.json: only ${next.variants.length} of ${files[id]?.variants.length ?? 0}; not saved`)
      await new Promise(r => setTimeout(r, pause))
    } catch (err) {
      log(`  cardcorpus: ${err.message}`)
      if (++failed >= 5) break
    }
  }
  const unpaired = Object.values(files).flatMap(f => f.variants).filter(c => /^(english|japanese)\//.test(c.set) && !(`${c.set}|${c.id}` in ids))
  if (unpaired.length && now - idsAt > 7 * 864e5) {
    try {
      const all = (await get('ids/tcgdex.json')).cards
      const back = new Map()
      for (const lang of ['en', 'ja']) for (const [ours, c] of Object.entries(all[lang] ?? {})) back.set(`${c.set}|${c.id}`, ours)
      // an empty pairing list would mark every new card as unknown for good
      if (!back.size) throw new Error('ids/tcgdex.json: empty')
      for (const c of unpaired) ids[`${c.set}|${c.id}`] = back.get(`${c.set}|${c.id}`) ?? null
      idsAt = now
    } catch (err) { log(`  cardcorpus: ${err.message}`) }
  }
  return { list, files, ids, idsAt }
}
