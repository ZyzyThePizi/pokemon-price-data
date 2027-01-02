// The card text rules (lib/card-text.mjs), no network: `node scripts/test-card-text.mjs`
import { TEXT_FIELDS, agrees, attackSign, checkPrint, codesOf, fillRow, pairByNumber, printKey, sameSetTwins, setFields, textRow } from './lib/card-text.mjs'

let failed = 0
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) failed++ }
const at = (row, f) => row[TEXT_FIELDS.indexOf(f) - 1]
const text = (o) => ({ kind: 'pokemon', stage: 'Basic', evolvesFrom: null, hp: 60, types: ['Grass'], abilities: [], attacks: [], effect: [], rules: [], weakness: [], resistance: [], retreat: 1, flavor: null, subtype: null, ...o })

// zh-hans/sm-chinese-promos 001 and 003, english/base-set 95
const shaymin = textRow(text({ attacks: [{ label: null, cost: ['Colorless'], name: '招手', damage: '', text: '并重洗牌库。' }, { label: null, cost: ['Grass', 'Colorless'], name: '芳香催眠', damage: '30', text: '' }], weakness: [{ type: 'Fire', value: '×2' }] }))
ok(shaymin.length === TEXT_FIELDS.length - 1, 'a row has every field but the id')
ok(JSON.stringify(at(shaymin, 'attacks')) === '[["招手","C",null,"并重洗牌库。"],["芳香催眠","GC","30",null]]', 'attacks: name, cost letters, damage, effect; empty = null')
ok(JSON.stringify(at(shaymin, 'weaknesses')) === '[["R","×2"]]' && at(shaymin, 'resistances') === null && at(shaymin, 'retreat') === 1, 'weakness, resistance, retreat')
const said = '如果自己的场上有{Fairy}宝可梦的话'
const vulpix = textRow(text({ abilities: [{ label: '特性', name: '隐秘近道', text: said }], attacks: [{ cost: ['Colorless'], name: '啃咬', damage: '20', text: said }] }))
ok(at(vulpix, 'abilities')[0][2] === said && at(vulpix, 'attacks')[0][3] === null, "an ability's text repeated as an attack's effect is dropped there")
ok(JSON.stringify(at(textRow(text({ attacks: [{ label: 'GX', cost: ['Fire', '+'], name: '日神爆誕', damage: '30＋', text: '' }] })), 'attacks')) === '[["日神爆誕GX","R+","30+",null]]', 'a GX attack gets its GX, a wide plus is a plus')
const sw = textRow(text({ kind: 'trainer', subtype: 'Trainer', hp: null, types: [], retreat: 0, effect: ['Line 1', 'Line 2'] }))
ok(at(sw, 'effect') === 'Line 1\nLine 2' && at(sw, 'retreat') === null && at(sw, 'subtype') === 'Trainer', 'Trainer: its text, no retreat')
ok(textRow(text({ kind: 'energy', subtype: 'Basic Energy', retreat: 0 })) === null, 'a basic Energy without text has no row')

ok(JSON.stringify(fillRow(['a', null], ['b', 'c'])) === '["a","c"]' && fillRow(undefined, ['b'])[0] === 'b' && fillRow(['a'], undefined)[0] === 'a', 'empty fields are filled, words of the source stay')

const fairy = fillRow([[['掌擊', 'C', '20', null], ['魔法射擊', '', '30', null], ['招手', '', null, null]]], [[['掌擊', 'C', '20', null], ['魔法射擊', 'Y', '30', null], ['招手', '', null, null]]])
ok(fairy[0].map(a => a[1]).join() === 'C,Y,', 'a lost cost is filled attack by attack; a free attack stays free')

const mon = { category: 'Pokemon', dexIds: [1], hp: 60, types: ['Grass'] }
const hit = (cost, damage, o) => setFields(null, { attacks: [['a', cost, damage, null]], flavor: 'f', weaknesses: [['R', '×2']], ...o })
const prints = new Set([attackSign(hit('CG', '30×'))])
const right = hit('GC', '30')
ok(printKey(mon) === '1|60|Grass' && printKey({ category: 'Trainer' }) === null && checkPrint(mon, right, prints) === right, 'attacks as on another print stay (cost order and damage sign aside)')
ok(JSON.stringify(checkPrint(mon, hit('GG', '30'), prints)) === JSON.stringify(setFields(null, { flavor: 'f' })) && checkPrint(mon, hit('GG', '30', { flavor: null }), prints) === null, 'attacks that fit no print: only the flavour text stays')
const lone = hit('GG', '30')
ok(checkPrint(mon, lone, undefined) === lone, 'without another print nothing is judged')
ok(at(checkPrint(mon, hit('CG', '30', { effect: 'other card' }), prints), 'attacks') === null, "a Trainer's text on a Pokémon withholds its attacks")
const boxed = checkPrint(mon, hit('CG', '30', { effect: 'box', rules: ['box'] }), prints)
ok(at(boxed, 'effect') === null && at(boxed, 'attacks') && at(boxed, 'rules')[0] === 'box', 'a rule box repeated as Trainer text is only removed there')

const cards = [1, 2, 3, 4, 5, 6].map(n => ({ id: `X-00${n}`, localId: `00${n}`, name: `P${n}`, category: 'Pokemon', hp: 50 + n * 10, types: ['Fire'] }))
const entries = cards.map((c, i) => ({ id: String(i + 1), name: c.name, text: text({ hp: c.hp, types: ['Fire'] }) }))
ok(pairByNumber(cards, entries).size === 6, 'a set numbered alike pairs by number (001 = 1)')
ok(pairByNumber(cards, entries.map((e, i) => ({ ...e, id: String(6 - i) }))).size === 0, 'a set numbered otherwise pairs nothing')
ok(pairByNumber(cards.slice(0, 4), entries).size === 0, 'fewer than 5 Pokémon prove nothing')
const trainer = { id: 'X-007', localId: '007', name: 'ふしぎなアメ', category: 'Trainer', hp: null }
const candy = (name) => [...entries, { id: '007', name, text: text({ kind: 'trainer', name, hp: null }) }]
ok(pairByNumber([...cards, trainer], candy('ふしぎなアメ')).has('X-007') && !pairByNumber([...cards, trainer], candy('ボスの指令')).has('X-007'), 'a Japanese Trainer needs the same name')
ok(pairByNumber(cards.map(c => ({ ...c, hp: null, name: `ポケ${c.localId}` })), entries.map(e => ({ ...e, text: { ...e.text, name: `ポケ00${e.id}` } }))).size === 6, 'without our HP the printed names prove it')
const pika = (id, hp = 60) => ({ id, localId: id, name: 'ピカチュウ', category: 'Pokemon', hp, types: ['Lightning'] })
const says = (name, flavor = 'words') => textRow(text({ attacks: [{ cost: [], name, damage: '10', text: '' }], flavor }))
const twins = sameSetTwins([pika('1'), pika('101'), pika('102', 70)], new Map([['1', says('A')]]), 100)
ok(twins.size === 1 && at(twins.get('101'), 'attacks')[0][0] === 'A' && at(twins.get('101'), 'flavor') === null, "a secret rare takes its set's same card, without the flavour text")
ok(sameSetTwins([pika('1'), pika('2'), pika('101')], new Map([['1', says('A')], ['2', says('B')]]), 100).size === 0 && sameSetTwins([pika('1'), pika('2')], new Map([['1', says('A')]]), 100).size === 0, 'two different cards of one name give nothing')
ok(!agrees({ category: 'Pokemon', hp: 70 }, { text: { kind: 'pokemon', hp: 60 } }) && !agrees({ category: 'Trainer' }, { text: { kind: 'pokemon' } }), 'another HP or kind is another card')
ok(codesOf('zht-SV2a F').includes('sv2a') && codesOf('XY1a').includes('xy1') && codesOf('SM1p').includes('sm1+'), 'set codes: second listing, a half, a plus set')

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
