// Chinese names for the Simplified Chinese cards CardCorpus lists only in English (594 of 13,485 on 2026-12-28, mostly
// gift boxes and promos). Three steps, and a name the source gives in Chinese is never touched:
//   1. PRINTED below: read off the card's own picture, for names no other card of the catalog carries;
//   2. the one Chinese name every other card of that English name and kind has (two different names = no guess);
//   3. else the Chinese name the card had in the previous catalog.

/** English name → the name printed on the Simplified Chinese card (read off CardCorpus's pictures, 2026-12-28). */
export const PRINTED = {
  'Breloom V': '斗笠菇V', // S-P 091
  'Dark Sylveon V': '邪恶仙子伊布V', // S-P 205
  'Dodrio V': '嘟嘟利V', // S-P 100
  'Eiscue V': '冰砌鹅V', // S-P 004
  N: 'N', // 30thC 153: the card itself says "N"
  'Paradise Resort': '乐园度假地', // SV-P, both prints
  'Pikachu V-UNION': '皮卡丘V-UNION', // S-P 109-112
  'Pinsir-GX': '凯罗斯GX', // CSMPaC 006
  'Professor Laventon': '拉苯博士', // S-P 156
  'Victory Decoration': '胜利勋章', // SM-P
  'Victory Symbol': '胜利之印', // SV-P
}

const HAN = /\p{Script=Han}/u
const NAME = 3, CATEGORY = 5, NAME_EN = 18 // columns of cards-zhs.json
const key = (r) => `${r[CATEGORY]}|${r[NAME_EN]}`

/** Fills the names in place. `before`: the previous catalog's rows. Returns { filled, left: English names still without one }. */
export function fillNames(rows, before = []) {
  const known = new Map() // kind + English name → its Chinese names
  for (const r of rows) if (r[NAME_EN] && HAN.test(r[NAME] ?? '')) known.set(key(r), (known.get(key(r)) ?? new Set()).add(r[NAME]))
  const old = new Map(before.filter(r => HAN.test(r[NAME] ?? '')).map(r => [r[0], r]))
  let filled = 0
  const left = []
  for (const r of rows) {
    if (HAN.test(r[NAME] ?? '') || !r[NAME_EN]) continue
    const names = known.get(key(r)), was = old.get(r[0])
    const name = (Object.hasOwn(PRINTED, r[NAME_EN]) ? PRINTED[r[NAME_EN]] : null)
      ?? (names?.size === 1 ? [...names][0] : null) ?? (was?.[NAME_EN] === r[NAME_EN] ? was[NAME] : null)
    if (!name) { left.push(r[NAME_EN]); continue }
    if (r[NAME] !== name) { r[NAME] = name; filled++ }
  }
  return { filled, left: [...new Set(left)] }
}
