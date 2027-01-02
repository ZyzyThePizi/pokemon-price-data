// Pull chances per pack, for catalog/v2/pull-rates.json: rows {setId, lang, rarity, perPack, sample, source, url, checked}.
// English: PullSim's CSV (CC BY 4.0, TCGplayer studies). Japanese: the set pages of pokemon-infomation.com (robots.txt
// bars only /wp-admin/; its notice bars reposting articles and pictures, so only the numbers and a link are kept).
// A figure the source does not state as one number is left out, never guessed. TCGplayer's articles are never fetched.

export const PULLSIM_CSV = 'https://raw.githubusercontent.com/zin294/pullsim-pull-rates/main/data/pull-rates.csv'
export const JA_PAGE = slug => `https://pokemon-infomation.com/${slug}/`

// PullSim set_id → our set id
export const PULLSIM_SET = {
  'ascended-heroes': 'me02.5', 'prismatic-evolutions': 'sv08.5', 'phantasmal-flames': 'me02', 'mega-evolution': 'me01',
  'chaos-rising': 'me04', 'destined-rivals': 'sv10', 'pokemon-151': 'sv03.5', 'crown-zenith': 'swsh12.5',
}

// Our set id → [page slug, packs per box]. Scarlet & Violet and MEGA sets only.
const page = (slug, packs) => [`pull-rates-${slug}`, packs]
export const JA_SETS = {
  SV1S: page('scarletex', 30), SV1V: page('violetex', 30), SV1a: page('tripletbeat', 20), SV2P: page('snowhazard', 30),
  SV2D: page('clayburst', 30), SV2a: page('pokemoncard151', 20), SV3: page('kokuennoshihaisha', 30),
  SV3a: page('ragingsurf', 20), SV4K: page('kodainohoko', 30), SV4M: page('mirainoissen', 30),
  SV4a: page('shinytreasure', 10), SV5K: page('wildforce', 30), SV5M: page('cyberjudge', 30), SV5a: page('crimsonhaze', 20),
  SV6: page('hengennokamen', 30), SV6a: page('nightwanderer', 20), SV7: page('stellamiracle', 30),
  SV7a: page('rakuendoragona', 20), SV8: page('tyodenbraker', 30), SV8a: page('terafesex', 10),
  SV9: page('battlepartner', 30), SV9a: page('neppuuarina', 20), SV10: page('rocketdaneikou', 30),
  M1S: page('megasymphonia', 30), M1L: ['https-pokemon-infomation-com-pull-rates-megabrave', 30], M2: page('infernox', 30),
  M2a: page('megadreamex', 10), M3: page('munikisuzero', 30), M4: page('ninjaspiner', 30), M5: page('abysseye', 30),
}

// Japanese rarity code → the names our cards may use; the first one the set's cards have wins
const JA_RARITY = {
  RR: ['Double rare'], AR: ['Illustration rare'], SR: ['Ultra Rare'], SAR: ['Special illustration rare'],
  MA: ['Mega Attack Rare'], UR: ['Hyper rare', 'Mega Hyper Rare'], MUR: ['Mega Hyper Rare'], ACE: ['ACE SPEC Rare'],
}

const round = n => Math.round(n * 1e6) / 1e6

export function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean)
  const split = l => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)].map(m => m[1].replace(/^"|"$/g, '').replaceAll('""', '"'))
  const head = split(lines.shift())
  return lines.map(l => { const c = split(l); return Object.fromEntries(head.map((h, i) => [h, c[i] ?? ''])) })
}

// rarities: setId → Set of the rarity names on that set's cards
function cardRarity(name, known) {
  const want = name === 'Pokémon V' ? 'holo rare v' : name.toLowerCase()
  return [...(known || [])].find(r => r.toLowerCase() === want)
}

export function pullSimRows(text, rarities = {}) {
  const out = []
  for (const r of parseCsv(text)) {
    const setId = PULLSIM_SET[r.set_id]
    const perPack = Number(r.rate_percent) / 100
    if (!setId || !r.rarity || !(perPack > 0 && perPack <= 1) || !/^https:\/\//.test(r.source_url)) continue
    out.push({
      setId, lang: 'en', rarity: cardRarity(r.rarity, rarities[setId]) || r.rarity, perPack: round(perPack),
      sample: Number(r.sample_size) || null, source: 'PullSim (TCGplayer), CC BY 4.0', url: r.source_url,
      checked: r.source_checked_at,
    })
  }
  return out
}

const cellText = h => h.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/▼/g, '').trim()

// "約40.0％" → 0.4, "1BOXに3枚確定" → 3 (cards per box). A range or "about N cards" → null.
function perBox(s) {
  const t = s.normalize('NFKC').replace(/\s/g, '')
  let m = t.match(/^約?(\d+(?:\.\d+)?)%$/)
  if (m) return Number(m[1]) / 100
  m = t.match(/^1BOXに(\d+)枚(確定)?$/)
  return m ? Number(m[1]) : null
}

// The page's table "rarity | kinds | chance per box", the box sample, and each rarity's cards per box.
export function parseJaPage(html) {
  const body = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '')
  const boxes = body.replace(/<[^>]*>/g, '').normalize('NFKC').match(/調査数\s*:\s*約?([\d,]+)\s*BOX/)
  for (const [table] of body.matchAll(/<table\b[\s\S]*?<\/table>/g)) {
    const rows = [...table.matchAll(/<tr\b[\s\S]*?<\/tr>/g)]
      .map(([tr]) => [...tr.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map(c => cellText(c[1])))
    if (rows[0]?.join('|') !== 'レアリティ|種類|封入確率') continue
    const sum = {}, bad = new Set()
    for (const [label, , chance] of rows.slice(1)) {
      // several rows of one rarity (SR Pokémon, SR Supporter) add up; one unreadable part drops the rarity
      const code = label.normalize('NFKC').match(/^(ACE|MUR|SAR|SR|UR|MA|AR|RR)(?![A-Z])/)?.[1]
      if (!code) continue
      const n = perBox(chance || '')
      if (n === null) bad.add(code)
      else sum[code] = (sum[code] || 0) + n
    }
    for (const c of bad) delete sum[c]
    return { boxes: boxes ? Number(boxes[1].replaceAll(',', '')) : null, perBox: sum }
  }
  return null
}

export function jaRows(setId, html, rarities = {}, checked) {
  const [slug, packs] = JA_SETS[setId]
  const p = parseJaPage(html)
  if (!p) return []
  return Object.entries(p.perBox).map(([code, n]) => ({
    setId, lang: 'ja', rarity: JA_RARITY[code].find(r => rarities[setId]?.has(r)) || JA_RARITY[code].at(-1),
    perPack: round(n / packs), sample: p.boxes ? p.boxes * packs : null, source: 'pokemon-infomation.com',
    url: JA_PAGE(slug), checked,
  })).filter(r => r.perPack > 0 && r.perPack <= 1)
}

const key = r => `${r.lang}|${r.setId}|${r.rarity}`

// A set that got no new rows (source down or layout changed) keeps its old ones; the committed table overrides both.
export function mergeRows(previous, fresh, fixed) {
  const got = new Set(fresh.map(r => `${r.lang}|${r.setId}`))
  const rows = new Map()
  for (const r of [...previous.filter(r => !got.has(`${r.lang}|${r.setId}`)), ...fresh, ...fixed]) rows.set(key(r), r)
  return [...rows.values()].sort((a, b) => key(a).localeCompare(key(b)))
}

export const validRow = r => !!r && typeof r.setId === 'string' && (r.lang === 'en' || r.lang === 'ja') && !!r.rarity &&
  r.perPack > 0 && r.perPack <= 1 && (r.sample === null || r.sample > 0) && !!r.source && /^https:\/\//.test(r.url) &&
  /^\d{4}-\d{2}-\d{2}$/.test(r.checked)
