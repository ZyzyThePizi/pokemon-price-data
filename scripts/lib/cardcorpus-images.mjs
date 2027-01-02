// Card pictures no other source has, from CardCorpus (pokemon.cardcorpus.com; data CC BY 4.0, credited in the app; the
// pictures are The Pokémon Company's): My First Battle's Potion and Switch, two oversize promos, two Japanese VS
// energies, the Aerodactyl Ruin Wall and the two Alph Lithographs.
// A fixed list, every picture looked at (2026-12-30): our id → [their set file, their card id, its English name]. The
// picture's address is read from the set file, so a better scan of theirs is followed. The two Ruin Walls share name
// and text; v2 is the one whose stone tablet differs from TCGplayer's "Ruin Wall [Kabuto]".
// Their pictures are small AVIFs with `Access-Control-Allow-Origin: *` (as the Simplified-Chinese catalog's).
const IMAGE = 11
const WEEK = 7 * 864e5
const UA = { 'user-agent': 'CIAC-Catalog/1.0 (https://ciac-tcg.com)' }
const API = 'https://pokemon.cardcorpus.com/v1/sets'
const PICTURE = 'https://img.cardcorpus.com/s1/960'

export const CARDCORPUS = {
  en: {
    'mfb-33': ['english/my-first-battle', 'potion', 'Potion'],
    'mfb-34': ['english/my-first-battle', 'switch', 'Switch'],
    'svp-500': ['english/sv-black-star-promos', 'no-500', 'Terapagos & Friends'],
    'mep-Museum': ['english/me-black-star-promos', 'no-500', 'Pikachu at the Museum'],
  },
  ja: {
    'VS1-143': ['japanese/pokemon-vs', 'metal-energy', 'Metal Energy'],
    'VS1-151': ['japanese/pokemon-vs', 'rainbow-energy', 'Rainbow Energy'],
    'neo2-057': ['japanese/crossing-the-ruins-neo-discovery', 'no-000-ruin-wall-v2', 'Ruin Wall'],
    'L1a-071': ['japanese/heartgold-collection', '071', 'Alph Lithograph'],
    'L1b-071': ['japanese/soulsilver-collection', '071', 'Alph Lithograph'],
  },
}

/** One set file's cards, or null (asked again next build). One request a second. */
async function readSet(set) {
  await new Promise(r => setTimeout(r, 1000))
  try {
    const r = await fetch(`${API}/${set}.json`, { headers: UA, signal: AbortSignal.timeout(30000) })
    return r.ok ? (await r.json()).cards ?? null : null
  } catch { return null }
}

/** Fills missing pictures of the listed cards in `rows` in place (ids with or without the catalog's `ja-`). */
export async function fillFromCardcorpus(lang, rows, cache, now = Date.now()) {
  cache.cards ??= {}
  const sets = new Map()
  let filled = 0
  for (const r of rows) {
    // cached under the plain id, which is what the full build's rows have (`ja-` is added after the pictures)
    const key = String(r[0]).replace(/^ja-/, '')
    const want = CARDCORPUS[lang]?.[key]
    if (!want || r[IMAGE]) continue
    const known = cache.cards[key]
    if (known?.url?.startsWith(PICTURE) && !cache.dead?.[known.url]) { r[IMAGE] = known.url; filled++; continue }
    // only our own miss waits a week: another source's says nothing about this one
    if (known && !known.url && known.by === 'cardcorpus' && now - known.at < WEEK) continue
    const [set, id, name] = want
    if (!sets.has(set)) sets.set(set, await readSet(set))
    const cards = sets.get(set)
    if (!cards) continue
    const hash = cards.find(c => c.id === id && c.englishName === name)?.picture?.front?.image
    const url = hash && !cache.dead?.[`${PICTURE}/${hash}.avif`] ? `${PICTURE}/${hash}.avif` : null
    cache.cards[key] = url ? { url, at: now } : { url: null, at: now, by: 'cardcorpus' }
    if (url) { r[IMAGE] = url; filled++ }
  }
  return filled
}
