# pokemon-price-data

A free daily mirror of [Cardmarket](https://www.cardmarket.com/)'s public
Pokémon price guide, republished so a browser can actually fetch it.

## Why this exists

Cardmarket publishes a
[daily price guide and product catalogue](https://news.cardmarket.com/en/Magic/were-making-the-price-guide-and-product-catalogue-available-for-download)
as public JSON files. They're real and free, but served without CORS or
gzip headers, so a web app can't `fetch()` them directly — only a native app
or a server-side relay can. This repo is that relay: a scheduled
[GitHub Actions](.github/workflows/price-guide.yml) job downloads the source
files once a day, slims them, and commits the result here. GitHub Pages
(and `raw.githubusercontent.com`) serve everything in this repo with
`Access-Control-Allow-Origin: *` and gzip, so any browser can read it for
free — the same pattern as Simon Willison's
["git scraping"](https://simonwillison.net/tags/git-scraping/).

This is one piece of a larger project: see that app's `ROADMAP.md`
(section 2.3) for the full design this repo fits into.

## What's here

| Path | Contents |
|---|---|
| `prices/latest.json` | Every tracked product's current price fields — the file most consumers want |
| `prices/products.json` | Product index: id → name, expansion, category (rebuilt only when the catalogue changes) |
| `prices/YYYY/MM/DD.json` | Full snapshot for one day, same shape as `latest.json`. Kept for 14 days, then pruned — see history shards below |
| `history/<idProduct % 1000>.json` | Per-product daily history, sharded so a client only downloads shards for the ~handful of products it actually tracks, not one huge file per day |
| `prices/manifest.json` | Source ETags, row counts, last run time — used by the fetch script to skip unchanged sources, also useful for consumers to check freshness |
| `catalog/pokellector_en.json`, `catalog/pokellector_jp.json` | Every set and card of the English / Japanese Pokéllector catalog, for apps that need a full set list (Cardmarket's own catalogue only lists products). Refreshed weekly |
| `catalog/pokedex.json` | National Pokédex species and forms, with PokeAPI sprite URLs |
| `catalog/manifest.json` | Set/card counts and the last update time per catalog file |

All price files are **all-languages, all-conditions** — Cardmarket's price
guide doesn't break prices down by language. Anything built on this data
must never label or total these numbers as a specific language's price;
exact-language prices need a real per-listing scrape (see the app's own
`server/scraper/` for that side of it).

### `prices/latest.json` / `prices/YYYY/MM/DD.json`

```json
{
  "generatedAt": "2026-09-16T20:26:00.000Z",
  "sourceCreatedAt": "2026-09-16T02:45:15+0200",
  "fields": ["idProduct", "low", "trend", "avg1", "avg7", "avg30", "lowHolo", "trendHolo", "avg30Holo"],
  "count": 79070,
  "rows": [[271439, 130, 304.25, null, null, null, null, 3.93, null], ...]
}
```

Rows are arrays, not objects, to keep the file small — match each row
against `fields` by index. `low`/`trend`/`avg1`/`avg7`/`avg30` are the
regular (non-holo) print; the `*Holo` fields are the holo/reverse-holo
print of the same product, when Cardmarket has one. `null` means Cardmarket
had no data for that field that day (usually too few recent listings).

### `prices/tcgplayer.json` (and `prices/tcgplayer-map.json`)

TCGplayer's daily market and lowest prices per catalog card and print, in **US dollars**, from
[tcgcsv.com](https://tcgcsv.com) (TCGplayer's own data, mirrored daily). Keyed by the catalog v2 card id, not by a
Cardmarket product. `sub`: `n` normal, `h` holofoil, `r` reverse holofoil, `1n`/`1h` 1st Edition, else TCGplayer's
own print name. Built by `scripts/tcgplayer-prices.mjs` in the daily job; the card → TCGplayer product map is
rebuilt weekly. `check` compares the market price with the Cardmarket trend over cards that have both.

```json
{ "generatedAt": "…", "currency": "USD", "fields": ["id", "sub", "market", "low"], "rows": [["base1-4", "h", 954.65, 465], ...] }
```

### `prices/products.json`

```json
{ "fields": ["idProduct", "name", "idExpansion", "idCategory"], "rows": [[273532, "Weedle [Multiply]", 1585, 51], ...] }
```

### `history/<shard>.json`

```json
{ "271439": [["2026-09-16", 130, 304.25, null, null, null, null, 3.93, null], ...], "271440": [...] }
```

Object keyed by `idProduct` (as a string); each value is an array of rows
using `manifest.json`'s `historyFields` order (same as above, with `date`
in place of `idProduct`, and no per-day file needed). `idProduct % 1000`
picks the shard — e.g. product 271439 is in `history/439.json`.

### `catalog/pokellector_<en|jp>.json`

```json
{
  "source": "pokellector_en",
  "imageBase": "https://den-cards.pokellector.com/",
  "symbolBase": "https://den-media.pokellector.com/logos/",
  "setFields": ["slug", "seriesName", "setName", "setCode", "symbolUrl", "sortOrder", "totalCards", "lastScrapedAt"],
  "cardFields": ["number", "name", "imageUrl", "cmProductId"],
  "sets": [["Pitch-Black-Expansion", "Mega Evolution Series", "Pitch Black", "PBL", "PBL-Symbol.png", 1, 84, "2026-09-27T…"], ...],
  "cards": { "Pitch-Black-Expansion": [["1", "Tropius", "432/Tropius.PBL.1.61759.png", null], ...] }
}
```

`sortOrder` is newest-first. `imageUrl` / `symbolUrl` are relative to
`imageBase` / `symbolBase` unless they're full URLs. Images are Pokéllector's
own (linked, not copied here). `cmProductId` is Cardmarket's product id when
it's known (it matches `idProduct` in the price files), else `null`. A set's
cards are keyed by its slug, and `(slug, number)` identifies a card.

### `catalog/pokedex.json`

`{ "fields": ["dexNumber", "region", "speciesName", "speciesSlug", "formName", "formKind", "isBaseForm", "type1", "type1Color", "type2", "type2Color", "iconUrl"], "rows": [...] }`.
One row per species or form; forms share their species' `dexNumber` and icon.

## Using it

```js
const res = await fetch('https://<user>.github.io/pokemon-price-data/prices/latest.json')
const { fields, rows } = await res.json()
const idx = Object.fromEntries(fields.map((f, i) => [f, i]))
const row = rows.find(r => r[idx.idProduct] === 271439)
console.log(row[idx.trend]) // 304.25
```

Or read history for one product without downloading every day:

```js
const shard = 271439 % 1000
const res = await fetch(`https://<user>.github.io/pokemon-price-data/history/${shard}.json`)
const series = (await res.json())['271439']
```

`raw.githubusercontent.com/<user>/pokemon-price-data/main/...` works the
same way and needs no Pages setup, if that's simpler for a given consumer.

## Running it yourself

```
node scripts/fetch-price-guide.mjs
node scripts/fetch-catalog.mjs          # add --force to re-scrape every set
```

No dependencies beyond Node 20+ (uses the built-in `fetch`). Safe to
re-run: an unchanged source (checked by ETag) is a no-op, and re-running on
a day already written just overwrites that day's files with themselves.

## Known limits

- **Daily, not live.** For a price right now, a real scrape is still
  necessary — this only ever reflects Cardmarket's last daily guide run.
- **Repo growth.** Each day's run adds roughly 3-4 MB across the history
  shards (measured 2026-09-16: ~8 MB uncompressed spread across all 1000
  shard files) — dated snapshots are pruned after 14 days, and the
  workflow resets `main` to a single orphan commit after every run, so
  `.git` history doesn't grow either. The working tree (what actually
  gets served) is the only thing that grows over time, at roughly the
  shard rate above — still worth watching over a long enough timescale,
  but not the runaway-history problem this would otherwise be.
- **The catalog is weekly and incremental.** Only new sets and sets
  unchecked for 7 days are re-scraped (politely, 400 ms apart). A set or
  card Pokéllector stops listing is kept rather than deleted. The catalog
  workflow shares the price job's concurrency group, because the price job
  force-pushes a squashed snapshot and the two must never overlap.
- If Cardmarket moves or changes these files, the workflow run fails
  loudly (an Actions failure, emailed to whoever owns this repo) instead of
  silently serving stale data as current.

## License

The code in this repo (the fetch script, the workflow) is [MIT](LICENSE).
That covers this repo's own code, not any rights to Cardmarket's
underlying data — the published `prices/` and `history/` files are derived
from Cardmarket's own [public price guide](https://news.cardmarket.com/en/Magic/were-making-the-price-guide-and-product-catalogue-available-for-download),
and any use of that data is still subject to Cardmarket's own terms. The
`catalog/` files list set and card facts (names, numbers) gathered from
Pokéllector and link to its images. They're provided for the companion
app's offline catalog, and the images stay on Pokéllector's servers.

## CIAC catalog v2 (`catalog/v2/`)

Built weekly by `scripts/build-ciac-catalog.mjs` from [TCGdex](https://tcgdex.dev) (MIT): every English and
Japanese card with rarity, illustrator, Pokédex numbers, attacks and the **Cardmarket idProduct of each printing
variant** (`n` normal, `r` reverse, `h` holo, `f` 1st edition, `p` W promo, `x` unknown), so a card's daily price
can be joined from `prices/latest.json`. Columnar JSON: `{ fields, rows }`. Images: `imageBase + image + '/low.webp'`
(or `/high.webp`). `sets.json` also maps each set to its Pokéllector slug where one matches. Used by
[CIAC](https://zyzythepizi.github.io/ciac/).

**Sets TCGdex does not list** (English: McDonald's 2026, the TCG Classic decks) are built from TCGplayer's groups
(`scripts/lib/en-new-sets.mjs`, cache `en-new-sets.json`); when TCGdex adds one, our ids stay. The daily catalog job
ends with `scripts/check-new-sets.mjs`, which writes `missing-sets.json` and fails the run when a released set is
missing from the catalog or the scanner (a set that must stay out goes into its `ACCEPTED` list).

**Set logos** (`sets.json` `logo`): TCGdex's, else pokemontcg.io's, else Pokéllector's, else a copy kept here in
`catalog/set-logos/` of a Serebii or WikiDex logo (a hand-checked list in `scripts/lib/set-logos.mjs`). What each
source answered is cached in `set-logos.json`.

**Sealed product pictures** (`sealed-images.json`, `{ generatedAt, fields: [idProduct, image, source], rows }`):
built weekly by `scripts/build-sealed-images.mjs`. Each Cardmarket sealed product (`prices/products.json`, every
category but singles) is paired by name (`scripts/lib/sealed-match.mjs`: the kind of product and every number must
agree) with the same product on TCGplayer (via [tcgcsv.com](https://tcgcsv.com)), else on PriceCharting. About 2,200
of 5,100 have one; coins, most Chinese releases and sampling packs have no source. `sealed-sources.json` caches what
each source listed.
