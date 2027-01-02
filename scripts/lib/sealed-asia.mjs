// What is inside Japanese and Chinese sealed products (build-sealed-contents.mjs). Pure: no network.
//
// Sources (read and cached by sealed-asia-fetch.mjs): the official Japanese product list and card pages, the official
// mainland product pages, and the box sizes TCGplayer's Japanese products state. Which Cardmarket product is which
// official one: sealed-asia-pairs.json, checked by hand (no link beats a wrong link). Never another language's contents.

const norm = (s) => String(s ?? '').normalize('NFKC').replace(/[\s「」『』"“”・\-]+/g, '').toLowerCase()

/** longest set name first, so a subset's longer name wins */
export function setIndex(sets, lang) {
  // the first Japanese set is just named "expansion pack", which every product line says
  return sets.filter(s => s.lang === lang && s.name && !/-P$/.test(s.id) && !/^(強化)?拡張パック$/.test(s.name))
    .map(s => ({ id: s.id, key: norm(s.name) })).filter(s => s.key.length >= 2).sort((a, b) => b.key.length - a.key.length)
}
const findSet = (text, index) => index.find(s => norm(text).includes(s.key))?.id ?? null

// read after NFKC: "……" and "／" are dots and a slash by then
const UNIT = '個|枚|パック|冊|シート|セット|つ|種'
const SEP = '×|/|:|・{2,}|\\.{2,}|(?<=カード)\\s'
const COUNT = new RegExp(`(?:${SEP})\\s*(?:各\\s*)?(\\d+)\\s*(${UNIT})`)
const TRAIL = new RegExp(`(?:${SEP}|\\s|・)+$`)

// first match wins
const ITEMS = [
  [/ダメカンケース/, 'box', 'Damage counter case'],
  [/ダメカン|ダメージカウンター|マーカー/, 'markers', 'Damage counters and markers'],
  [/コイン/, 'coin', 'Coin'],
  [/プレイマット/, 'other', 'Playmat'],
  [/デッキシールド|スリーブ/, 'sleeves', 'Card sleeves'],
  [/仕切り/, 'dividers', 'Dividers'],
  [/デッキケース|デッキバンド/, 'box', 'Deck case'],
  [/カードボックス|収納ボックス|おかたづけボックス|缶.*(ボックス|ケース)|ケース型|ペンケース/, 'box', 'Card box'],
  [/ガイド|説明書|BOOK|ブック|対戦表/i, 'guide', 'Guide'],
  [/ファイル|バインダー/, 'other', 'Card file'],
  [/フィギュア/, 'other', 'Figure'],
  [/フレーム|台座|スタンド/, 'other', 'Stand'],
  [/ジャンボカード/, 'oversize', undefined],
  [/サイコロ|ダイス/, 'dice', 'Dice'],
  [/エネルギー/, 'energy', 'Energy cards'],
  [/ステッカー|シール(?!ド)/, 'other', 'Sticker'],
  [/ポスター/, 'other', 'Poster'],
  [/DVD|CD-ROM/, 'other', 'Disc'],
  [/遊びかた|ルールカード/, 'guide', 'Guide'],
  [/缶バッジ|ピンバッジ/, 'other', 'Pin'],
  [/ダメカン収納袋|収納袋/, 'other', 'Pouch'],
]

/** an official Japanese description → one entry per part, "…1個" style; prose and notes are dropped */
export function jaSegments(lines) {
  return lines.map(l => String(l).normalize('NFKC'))
    // "ブースターVMAX ×1枚・基本炎エネルギー ×3枚": one of several random sets, nobody can say which
    .filter(l => !/×\s*1枚\s*・\s*基本/.test(l))
    .flatMap(l => l
      // "(100ダメカン:6個、…)" breaks down a part already counted; "15個パック" is 15 packs
      .replace(/\([^()]*(?:ダメカン|マーカー)[^()]*\)/g, '').replace(/個パック/g, 'パック')
      .replace(new RegExp(`((?:${UNIT})\\)?)\\s*[、,]`, 'g'), '$1\n').replace(/([個枚])・(?=[^・\s])/g, '$1\n').replace(/。/g, '\n')
      // some lines run their parts together: "×20パックカード 180枚"
      .replace(/((?:×|\/)\s*(?:各\s*)?\d+\s*(?:個|枚|パック|冊|シート|セット))(?=[^\s()、,・。.\/\d])/g, '$1\n')
      .split('\n'))
    .map(l => l.replace(/^[・•\-ー\s]+/, '').trim())
    .filter(l => l && !/^[※(]|^内訳/.test(l))
}

/** { contents, packs, unparsed } */
export function jaContents(lines, { sets = [], promoCards = [], cards = new Map(), nested = () => null, english = () => null } = {}) {
  const contents = []
  let unparsed = 0, packs = 0, unsure = false
  const item = (type, name, count) => {
    const have = contents.find(c => c.kind === 'item' && c.type === type && c.name === name)
    if (have) have.count += count
    else contents.push({ kind: 'item', count, type, ...(name ? { name } : {}) })
  }
  const segments = jaSegments(lines)
  segments.forEach((seg) => {
    const promo = /プロモカード|プロモキラ|(プレミアム|スペシャル)キラカード「|オリジナルカード「/.test(seg)
    const m = COUNT.exec(seg)
    // "2BOX(40パック)"
    const boxes = /\d+\s*BOX\s*\((\d+)\s*パック\)/i.exec(seg)
    if (boxes && /拡張パック/.test(seg)) {
      contents.push({ kind: 'pack', count: Number(boxes[1]), setId: findSet(seg, sets) })
      packs += Number(boxes[1])
      return
    }
    if (!m) {
      // a deck named without a count
      const lone = /デッキ\s*\(カード(\d+)枚\)$/.exec(seg)
      if (lone) { item('other', `${lone[1]}-card deck`, 1); return }
      // "拡張パック「X」1パック", or a part we can't count
      if (/(パック|BOX)/.test(seg) && /\d+\s*パック/.test(seg) && findSet(seg, sets) && !/入って|封入/.test(seg)) unsure = true
      return
    }
    const count = Number(m[1]), unit = m[2], what = seg.slice(0, m.index).replace(TRAIL, '').trim()
    if (/プロモカードパック/.test(what)) { contents.push({ kind: 'promo', count, name: 'Promo card pack' }); return }
    if (unit === 'パック') {
      const setId = findSet(what, sets)
      const have = contents.find(c => c.kind === 'pack' && c.setId === setId)
      if (have && setId) have.count += count
      else contents.push({ kind: 'pack', count, setId })
      packs += count
      return
    }
    if (promo) {
      const names = [...what.matchAll(/「([^」]+)」/g)].map(x => x[1])
      if (!names.length) { contents.push({ kind: 'promo', count }); return }
      for (const name of names) {
        if (/^基本.エネルギー/.test(name)) { item('energy', 'Energy cards', count); continue }
        const own = promoCards.filter(c => c.id && cards.has(c.id))
        const exact = own.filter(c => norm(c.name) === norm(name))
        // 「オーガポン」 in the text, "オーガポン みどりのめん" on the card
        const hits = exact.length ? exact : own.filter(c => norm(c.name).startsWith(norm(name)))
        const id = hits.length === 1 ? hits[0].id : null
        contents.push({ kind: 'promo', count, cardId: id, name: id ? cards.get(id).name : english(name) ?? name, ...(id && cards.get(id).idProduct ? { idProduct: cards.get(id).idProduct } : {}) })
      }
      return
    }
    const inner = nested(what.replace(/\s*\(カード\d+枚\)$/, ''))
    if (inner) { contents.push({ kind: 'sealed', count, idProduct: inner.idProduct, name: inner.name }); return }
    const deck = /(\d+)枚(?:の)?(?:デッキ|カードセット)|デッキ\s*\(カード(\d+)枚\)|デッキ(\d+)枚|(ハーフデッキ)|(デッキ)\s*(?:\([^)]*\))?$/.exec(what)
    if (deck && !/ケース|シールド|バンド/.test(what)) {
      const n = deck[1] ?? deck[2] ?? deck[3] ?? (deck[4] ? '30' : /\(カード(\d+)枚/.exec(what)?.[1])
      item('other', n ? `${n}-card deck` : 'Deck', count)
      return
    }
    const known = ITEMS.find(([re]) => re.test(what))
    if (known) { item(known[1], known[2], count); return }
    if (/カード|サイドボード/.test(what)) { item('other', 'Cards', count); return }
    unparsed++
  })
  return { contents, packs: packs && !unsure ? packs : null, unparsed: unparsed + (unsure ? 1 : 0) }
}

const CN_ITEMS = [
  [/伤害指示物收纳盒/, 'box', 'Damage counter case'],
  [/卡组收纳(盒|铁盒)/, 'box', 'Deck case'],
  [/卡垫收纳/, 'box', 'Playmat case'],
  [/骰子/, 'dice', 'Dice'],
  [/硬币收藏册/, 'other', 'Coin album'],
  [/硬币展示框/, 'other', 'Coin display frame'],
  [/硬币/, 'coin', 'Coin'],
  [/标记|指示物/, 'markers', 'Damage counters and markers'],
  [/卡套/, 'sleeves', 'Card sleeves'],
  [/卡册|活页/, 'other', 'Card binder'],
  [/卡垫/, 'other', 'Playmat'],
  [/冰箱贴|磁吸贴/, 'other', 'Magnet'],
  [/卡框|展示框|相框/, 'other', 'Card display frame'],
  [/挂件/, 'other', 'Pendant'],
  [/徽章/, 'other', 'Badge'],
  [/手办/, 'other', 'Figure'],
  [/毛绒/, 'other', 'Plush'],
  [/指南|战略|玩法说明/, 'guide', 'Guide'],
  [/展示套/, 'other', 'Card display sleeve'],
  [/收纳(盒|箱)|精灵球|等级球/, 'box', 'Card box'],
  [/能量卡/, 'energy', 'Energy cards'],
  [/训练家卡/, 'other', 'Trainer cards'],
  [/隔板/, 'dividers', 'Dividers'],
  [/卡牌保护|透明卡膜|硅胶套/, 'other', 'Card protector'],
  [/束带/, 'other', 'Deck band'],
  [/红包|对联|摆件|印章|书签|窗花|小圆镜|收纳包|手提箱|铁盒|收纳罐|圆盘|灯饰/, 'other', 'Accessory'],
]
const CN_COUNT = /(\d+)\s*(张|包|个|套|本|副|枚|只|块|板|根|份|幅|对|盒|册)/g

/** a mainland 商品内容 list → { contents, packs, unparsed } */
export function cnContents(lines, { sets = [], english = () => null } = {}) {
  const contents = []
  let unparsed = 0, packs = 0
  const item = (type, name, count) => {
    const have = contents.find(c => c.kind === 'item' && c.name === name)
    if (have) have.count += count
    else contents.push({ kind: 'item', count, type, name })
  }
  for (const [i, raw] of lines.entries()) {
    // numbering that starts over is the next product's list, its name line missing
    if (i && /^1\s*[.、](?!\d)/.test(raw)) break
    let line = String(raw).normalize('NFKC').replace(/^\d+\s*[.、]\s*/, '').trim()
    const boxed = /(\d+)\s*盒\s*\((\d+)\s*包\)/.exec(line)
    const deck = /卡组(改造包)?\s*\((?:共)?(\d+)张/.exec(line)
    const bare = line.replace(/\([^()]*\)?/g, ' ').replace(/[;。]\s*$/, '').trim()
    // notes about odds, and lists of the versions one can get: no count of their own at the end
    if (!bare || /^[全※(]|^本商品/.test(line) || /^普通|^隐藏|生产比例|等比生产/.test(line) && !/\d+\s*(张|包|个|套|本|枚)$/.test(bare)) continue
    const all = [...bare.matchAll(CN_COUNT)]
    const last = all.at(-1)
    if (!last) {
      // a part named without a count is one of it
      const one = CN_ITEMS.find(([re]) => re.test(bare))
      if (one && bare.length <= 24) item(one[1], one[2], 1)
      else if (!/礼盒|组合$|;$/.test(line)) unparsed++
      continue
    }
    const count = Number(last[1]), what = bare.slice(0, last.index).replace(/(各|随机)\s*$/, '').trim()
    const card = /闪卡|特大卡牌|宝可梦卡$/.test(what)
    if (!card && /专题包|改造包/.test(what)) { contents.push({ kind: 'promo', count: boxed ? Number(boxed[2]) : count, name: /改造包/.test(what) ? 'Deck upgrade pack' : 'Special card pack' }); continue }
    if (!card && /补充包|强化包|宝石包/.test(what) && !/收纳|卡册|徽章/.test(what)) {
      const n = boxed ? Number(boxed[1]) * Number(boxed[2]) : last[2] === '包' ? count : null
      if (!n) { unparsed++; continue }
      const setId = findSet(what.replace(/补充包|强化包|Pokemon|Pokémon/g, ''), sets)
      const have = contents.find(c => c.kind === 'pack' && c.setId === setId)
      if (have && setId) have.count += n
      else contents.push({ kind: 'pack', count: n, setId })
      packs += n
      continue
    }
    if (!card && (deck || /卡组\s*$/.test(what))) { item('other', deck ? `${deck[2]}-card deck` : 'Deck', count); continue }
    if (card) {
      // "X闪卡": a card we can name, but not which print of it
      const who = /^(?:宝可梦)?(.+?)(?:特别插画|特殊工艺)?闪卡$/.exec(what)?.[1]
      const name = who && !/随机|对应|[、&或]|与/.test(line) ? english(who) : null
      contents.push({ kind: 'promo', count, ...(name ? { name } : {}) })
      continue
    }
    const known = CN_ITEMS.find(([re]) => re.test(what))
    if (known) item(known[1], known[2], count)
    // "花疗环环 2张": a card listed by its name
    else if (last[2] === '张' && english(what)) contents.push({ kind: 'promo', count, name: english(what) })
    else unparsed++
  }
  return { contents, packs: packs || null, unparsed }
}

// Japan's promo sets by the date they started (the older ones are TCGplayer groups in our catalog)
const JA_PROMOS = [['2010-12', 'BW-P', 'tcgp24342'], ['2013-11', 'XY-P', 'tcgp23908'], ['2016-11', 'SM-P', 'tcgp23881'], ['2019-11', 'S-P', 'tcgp23876'], ['2023-01', 'SV-P'], ['2025-08', 'M-P']]

/**
 * Promo rows that only have a name → their card. A promo set holds several cards of most names, so: the only one whose
 * Cardmarket product was added with the box (300 ids), else around it (30,000), else the only one of the box's era, and
 * that last only when the catalog has every promo the box names. cards: Map id → { setId, name, nameEn, variants }
 */
export function linkPromos(entry, cards) {
  const month = entry.releaseDate?.slice(0, 7)
  const era = entry.lang === 'ja' ? month && JA_PROMOS.filter(([from]) => from <= month).at(-1)?.slice(1) : null
  const inEra = (setId) => (entry.lang === 'ja' ? !!era?.includes(setId) : /-P$/.test(setId) && /30th/i.test(entry.name ?? '') === /30th/.test(setId))
  const pool = (name) => [...cards].filter(([, c]) => inEra(c.setId) && [c.name, c.nameEn].some(n => n && norm(n) === norm(name))).map(([id, c]) => ({ id, ...c }))
  const open = entry.contents.filter(c => c.kind === 'promo' && !c.cardId && c.name && !/pack$/i.test(c.name))
  const complete = open.every(r => pool(r.name).length)
  return { ...entry, contents: entry.contents.map(r => {
    if (!open.includes(r)) return r
    const all = pool(r.name)
    const at = (c) => c.variants?.find(v => v[1])?.[1]
    const close = (n) => all.filter(c => at(c) && Math.abs(at(c) - entry.idProduct) <= n)
    const tier = [close(300), close(30000), complete ? all : []].find(x => x.length)
    if (tier?.length !== 1) return r
    const [card] = tier, v = card.variants?.find(x => x[1]) ?? card.variants?.[0]
    return { kind: 'promo', count: r.count, cardId: card.id, idProduct: v?.[1] ?? null, name: card.nameEn ?? card.name, ...(/[:+]/.test(v?.[0] ?? '') ? { variant: v[0] } : {}) }
  }) }
}

const boxPacks = (boxes, setId) => {
  const sizes = new Set(Object.values(boxes ?? {})
    .filter(g => setId && g.code?.toLowerCase() === setId.toLowerCase()).flatMap(g => g.boxes).map(b => b.packs))
  return sizes.size === 1 ? [...sizes][0] : null
}

/** the one plain booster of a set among the Cardmarket products, or null */
function boosterOf(products, setId, lang) {
  const hits = products.filter(p => p.lang === lang && p.category === 52 && p.setId === setId && / Booster$/.test(p.name)
    && !/jumbo|promo|sleeved|mcdonald/i.test(p.name))
  return hits.length === 1 ? hits[0].idProduct : null
}

/**
 * products: [{ idProduct, name, category, lang, setId }] (the builder's language and set)
 * sources: sealed-asia-sources.json; pairs: { ja: { idProduct: { title, release } }, zhs: { idProduct: { url, name } } }
 * sets: [{ id, lang, name }]; cards: { ja: Map id → { name, idProduct }, zhs: … }
 * → sealed-info entries, only for products something is known about
 */
export function buildAsia({ products, sources, pairs, sets, cards }) {
  const out = []
  const ja = new Map((sources.ja?.products ?? []).map(p => [`${p.title}|${p.release}`, p]))
  const jaSets = setIndex(sets, 'ja'), cnSets = setIndex(sets, 'zhs')
  // a card name's English, when the cards of that name agree (a few are named after their form)
  const english = Object.fromEntries(['ja', 'zhs'].map(l => {
    const by = new Map()
    for (const c of cards[l]?.values() ?? []) if (c.nameEn) {
      const m = by.get(norm(c.name)) ?? by.set(norm(c.name), new Map()).get(norm(c.name))
      m.set(c.nameEn, (m.get(c.nameEn) ?? 0) + 1)
    }
    return [l, (name) => {
      const all = [...(by.get(norm(name)) ?? [])].sort((a, b) => b[1] - a[1])
      return all.length && all[0][1] >= 0.8 * all.reduce((n, [, x]) => n + x, 0) ? all[0][0] : null
    }]
  }))
  const byId = new Map(products.map(p => [p.idProduct, p]))
  const nestedByTitle = new Map(Object.entries(pairs.ja ?? {}).map(([id, p]) => [norm(p.title.replace(/ポケモンカードゲーム/g, '')), byId.get(Number(id))]).filter(x => x[1]))
  const nested = (what) => {
    const k = norm(what)
    return k.length < 8 ? null : nestedByTitle.get(k) ?? [...nestedByTitle].find(([t]) => t.endsWith(k))?.[1] ?? null
  }
  const entry = (p, releaseDate, packs, complete, source, contents) => ({ idProduct: p.idProduct, lang: p.lang, setId: p.setId ?? null, releaseDate, packs, complete, source, contents })

  for (const p of products) {
    if (p.lang === 'ja') {
      const pair = pairs.ja?.[p.idProduct]
      const official = pair && ja.get(`${pair.title}|${pair.release}`)
      if (official) {
        const got = jaContents(official.lines, { sets: jaSets, promoCards: official.promoCards, cards: cards.ja, nested, english: english.ja })
        if (got.contents.length) {
          for (const c of got.contents) {
            const booster = c.kind === 'pack' && c.setId && boosterOf(products, c.setId, 'ja')
            if (booster) c.idProduct = booster
          }
          out.push(entry(p, official.release, got.packs, !got.unparsed, 'official', got.contents))
          continue
        }
      }
      if (p.category === 53 && / Booster Box$/.test(p.name) && !/limited|case|jumbo|mcdonald|gym promo/i.test(p.name)) {
        const packs = boxPacks(sources.boxes, p.setId)
        if (packs) {
          const booster = boosterOf(products, p.setId, 'ja')
          out.push(entry(p, null, packs, true, 'tcgplayer', [{ kind: 'pack', count: packs, setId: p.setId, ...(booster ? { idProduct: booster } : {}) }]))
        }
      }
    } else if (p.lang === 'zhs' || p.lang === 'zht') {
      const pair = p.lang === 'zhs' ? pairs.zhs?.[p.idProduct] : null
      const official = pair && sources.zhs?.pages?.[pair.url]?.products.find(x => x.name === pair.name)
      if (official) {
        const got = cnContents(official.contents, { sets: cnSets, english: english.zhs })
        if (got.contents.length) {
          out.push(entry(p, official.release, got.packs, !got.unparsed, 'official', got.contents))
          continue
        }
      }
      // a single booster is one pack of its set; everything else only as far as its name writes it out
      if (p.category === 52 && / Booster$/.test(p.name) && p.setId) {
        out.push(entry(p, null, 1, true, 'name', [{ kind: 'pack', count: 1, setId: p.setId }]))
        continue
      }
      const stated = /\b(\d+)-Pack (?:Set|(?:\w+ )?Blister)\b/i.exec(p.name)
      if (stated) out.push(entry(p, null, Number(stated[1]), false, 'name', [{ kind: 'pack', count: Number(stated[1]), setId: p.setId ?? null }]))
    }
  }
  return out
}

/** puts them into the builder's list: ours where it knew nothing inside, or only what the name says */
export function addAsia(entries, asia) {
  const out = new Map(entries.map(e => [e.idProduct, e]))
  for (const e of asia) {
    const old = out.get(e.idProduct)
    if (!old || old.source === 'name' || (old.packs === null && e.packs !== null)) out.set(e.idProduct, { ...e, releaseDate: e.releaseDate ?? old?.releaseDate ?? null })
  }
  return [...out.values()]
}
