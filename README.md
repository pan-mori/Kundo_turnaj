# Turnaj KUNDO

Správce turnajů (meč / puklíř). Každý turnaj je **jedna disciplína** a zabírá
celou obrazovku. Data jsou **perzistentní a sdílená** – ukládají se přes `/api`
do databáze, takže zůstanou po F5 i po restartu serveru a vidí je všichni.

## Jak to funguje

- **Frontend** – statické `index.html` + `app.js`. Tři pohledy (hash routing):
  - `#/` – přehled turnajů
  - `#/new` – založení nového turnaje (název + meč/puklíř + 4 bloky skupin,
    každá skupina 3 nebo 4 hráči, předvyplněné podle disciplíny)
  - `#/t/<id>` – jeden turnaj (skupiny, pavouk, žebříček) na celou obrazovku
- **Backend** – jedna serverless funkce `api/index.js` (generické JSON úložiště):
  - `GET /api/tournaments` – seznam
  - `POST /api/tournaments` – založení
  - `GET|PUT|DELETE /api/tournaments/:id` – načtení / uložení / smazání
- **Úložiště** (`lib/store.js`): každý turnaj = vlastní blob `kundo/t/<id>.json`.
  Seznam se odvozuje přímo z těchto blobů (žádný mutable index), takže smazaný
  turnaj zmizí a nový se objeví i přes eventual consistency Vercel Blobu.
  - **produkce (Vercel):** Vercel Blob (OIDC – připojený store `kundo-turnaj-blob`)
  - **lokálně / testy:** soubory `.data/t/*.json` (fallback, když neběžíme na Vercelu)
  - Pozn.: Vercel Blob má po zápisu pár sekund zpoždění, než se změna projeví
    ve čtení – pro tenhle turnajový provoz je to v pořádku.

## Lokální vývoj

```bash
npm install
npm run dev          # http://localhost:3000  (úložiště = local-file)
```

## Testy (Playwright)

```bash
npx playwright test
```

Projde celý tok: založení turnaje → zadání skóre → body a žebříček →
perzistence po reloadu → sdílení mezi dvěma prohlížeči → pavouk a vítěz → smazání.

## Nasazení na Vercel + databáze

Projekt je propojený (`vercel link`) a Blob store `kundo-turnaj-blob` je už
vytvořený a připojený (OIDC – proměnná `BLOB_STORE_ID` ve všech prostředích).
Nasazení:

```bash
vercel deploy            # preview
vercel deploy --prod     # produkce
```

Pozn.: preview nasazení jsou chráněná Vercel Authentication (vyžadují přihlášení,
testuj je přes `vercel curl <url>`). Pokud má být produkční appka veřejná pro
všechny diváky, zkontroluj v projektu **Settings → Deployment Protection**, že
production není chráněná.

Přepojení/jiný store: `vercel storage connect <name>` nebo nový
`vercel storage create <name> --type blob --access public`.

## Mazání turnaje (heslo)

Mazání turnaje je chráněné heslem uloženým v env proměnné `KUNDO_DELETE_PASSWORD`
(heslo není v kódu). Klient se na heslo zeptá a pošle ho v hlavičce
`x-delete-password`; server ho porovná.

- Když heslo **není** nastavené: na Vercelu je mazání **odmítnuto** (produkce
  nejde nikdy smazat bez konfigurace), lokálně je povolené (kvůli vývoji/testům).

Nastavení hesla (hodnota se zadává skrytě):

```bash
vercel env add KUNDO_DELETE_PASSWORD production
# volitelně i pro preview / development:
vercel env add KUNDO_DELETE_PASSWORD preview
vercel env add KUNDO_DELETE_PASSWORD development
vercel deploy --prod      # změna env se projeví až novým nasazením
```
