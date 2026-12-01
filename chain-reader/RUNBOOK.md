# GROK ELITE — prevádzkový audit (paper)

Tento dokument rozlišuje, čo je **reálne** (reťaz Solana + Helius), čo je **paper** (simulácia v knihe) a čo **ešte neexistuje**.

## Agenti — čo majú robiť (jediný produktový prúd)

| Agent | Úloha | Zdroj dát |
|-------|--------|-----------|
| **Čítač** | Sťahuje transakcie pump programu / peňaženiek cez Helius | Reálna reťaz |
| **Analytik** | Páruje buy→sell na minte, **PnL %** peňaženky (FIFO), rebríček najlepších | Vypočítané z čistých swapov |
| **Skeptik** | Zamietne junk, slabú vzorku, starý signál, profíka bez kladného PnL | Pravidlá + dáta |
| **CEO** | Nezmení limity, posunie návrh ďalej | — |
| **Risk** | Paper veľkosť, počet pozícií, stop, kill | Konfig `LIMITS` |
| **Executor** | Zapíše paper príkaz (nič na sieť) | Kniga |
| **Vyhodnotenie** | Čistý paper PnL **našej** knihy + kto je v rebríčku | Paper ledger |
| **Hlásenie** | Text na desk (nie Telegram) | — |

**Čo nerobíme:** vymýšľať PnL bez swapov, kopírovať smažky, posielať tx na sieť (zatiaľ).

**Leaderboard:** stabilný profík (30+ vzoriek) + **zoradenie podľa PnL** (priemer a max kolo z buy→sell na minte).

**História PnL:** čítač po dosiahnutí 30 swapov **neskončí** — doťahuje staršie podpisy až k **90** čistým swapom na peňaženku (ak reťaz dovolí).

**Prah kopíry (analytik/skeptik):**

| Prah | Hodnota |
|------|---------|
| Uzavreté páry | ≥ 3 |
| Priemer PnL | ≥ **5 %** |
| Max kolo | ≥ **30 %** |
| Sviežosť signálu | ≤ 60 s |

**Paper / live:** kopíra je **len v knihe**; `sendTransaction` je zablokovaný.

**Paper ako real (bez sieťového sendu):**

| Správanie | Zdroj |
|-----------|--------|
| Vstup buy | Rovnaká **cena SOL/token** ako v tx profíka (okamžite po buy signále ≤60 s) |
| Výstup sell | **Mirror** — keď profík predá rovnaký mint na reťazi |
| Stop | **15 %** pod vstupom, trigger z **reálnej** ceny v ďalších swapoch na tom minte |
| PnL knihy | `(exit−entry)/entry` × stake **100 USD**, fond **500 USD** |

**Helius — všetci agenti (zdieľaný brief v `src/agent-brief.js`):**

| Položka | Hodnota |
|---------|---------|
| Mesačný plán | **1 000 000** kreditov / kľúč |
| Použiteľných (5 % rezerva) | **950 000** |
| Jedno paper kolo | **31** kreditov (1 + 30) |
| Pacing (1 kľúč) | ~**85 s** |
| Max kôl / mesiac / kľúč | ~**30 645** |

## CEO — čo produkt dnes robí

| Vrstva | Stav |
|--------|------|
| Čítanie reťaze | **Reálne** — `getSignaturesForAddress`, `getTransaction`, program pump `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` |
| Obchody na sieť | **Vypnuté** — RPC allowlist nepustí `sendTransaction` |
| Paper kniha | **Reálna logika** — profík rebríček, **500 USD fond**, **100 USD / kopíra**, max **5** pozícií |
| USD na ploche | **Notačné** — z pomeru SOL/token v transakcii, nie z peňaženky ani z oracle |
| Live trading | **Neimplementované** |
| Telegram / hlásenie | **Len text** — žiadny bot ani kanál |

## CTO — dva režimy behu

### A) Hostená apka (Cursor publish, `chain-reader/desk`)

- Kompletný beh v prehliadači: **Helius** (krok 1) → **verejná adresa** (krok 2) → **Spustiť paper** (krok 3).
- Beží **motor v prehliadači** (`desk/engine.js`); Helius RPC má CORS — volania idú priamo z karty.
- Potrebuje **aspoň jeden Helius kľúč** a **verejnú adresu** v tom istom okne.
- Karta musí **zostať otvorená** — po zatvorení slučka končí.
- Kľúč je v **localStorage** tejto karty (riziko pri zdieľanom počítači).
- `/api/*` na hoste **nie je** — to je v poriadku, UI padne na browser engine.

### B) Lokálny proces (odporúčané na noc / mesačný beh)

```bash
cd chain-reader
export HELIUS_API_KEY_1='wss://mainnet.helius-rpc.com/?api-key=Tvoj_UUID_kľúč'
# alebo len samotný UUID kľúč — wss/https URL sa parsuje rovnako
npm start
```

- Otvor `http://127.0.0.1:8787` (nie len `127.0.0.1` ak používaš Phantom — radšej `http://localhost:8787`).
- Kľúče a kniha v `chain-reader/data/` (`rpc-session.json`, `paper-ledger.json`, `helius-usage.json`).
- Lepší pacing kreditov Helius ako v čisto prehliadačovom režime.

#### Mesačný rozpočet Helius (1M kreditov)

| Parameter | Hodnota |
|-----------|---------|
| Plán | 1 000 000 kreditov / 30 dní |
| Rezerva (5 %) | 50 000 — nečerpá sa do poslednej kapacity |
| Použiteľných | **950 000** na kľúč |
| Jedno kolo paper čítania | **31** kreditov (1× podpisy + 30× transakcia) |
| Max. kôl / mesiac / kľúč | ~30 645 |
| Medzera medzi kolami (1 kľúč) | ~**85 s** (rovnomerný pacing) |
| 3 kľúče | ~**28 s** medzi kolami, stále ~950k na slot |

`wss://mainnet.helius-rpc.com/?api-key=…` v UI alebo env je v poriadku — volania idú cez **HTTPS JSON-RPC**, nie WebSocket subscribe.

**Bezpečnosť:** kľúč nikdy necommituj do gitu. Ak unikol do chatu alebo screenshotu, **rotuj** ho v Helius dashboarde.

## Risk governor — limity (reálne v kóde)

- **500 USD** simulovaný fond (`LIMITS.paperBankUsd`) — výška „konta“ v knihe
- **100 USD** na jednu kopíru overeného profíka (`LIMITS.paperStakeUsd`)
- max **5** otvorených pozícií (až **500 USD** v trhu naraz)
- max **15** nákupov / deň (stop sa nepočíta do denného stropu)
- stop 15 % pod vstupom
- nový nákup až pri ≥ 30 čistých obchodoch **a** overení ako stabilný profík (nižšie)
- udalosť staršia ako 60 s sa zamietne
- jeden profík s otvorenou paper pozíciou sa **znova nekopíruje**, kým pozícia nezmizne

## Profík rebríček (dáta, nie hype)

Do rebríčka (`traderLadder`) a do paper kopíry idú len peňaženky, ktoré prejdú **`proVerified`**:

| Pravidlo | Hodnota |
|----------|---------|
| Min. čistých obchodov | 30 |
| Min. nákupov / predajov | 10 / 5 |
| Max. unikátnych mintov (focus) | 12 |
| Min. obchodov na jeden mint (top mint) | 2 |
| Sviežosť posledného obchodu | ≤ 60 s |

**Smažky (`junk`)** — mimo rebríčka a mimo kopíry:

- ≥ 8 nákupov bez jediného predaja, alebo
- „spray“: ≥ 15 klasifikovaných obchodov a viac než 70 % mintov je jednorazových.

Úrovne v UI: `watch` / `rising` / `pro` (do rebríčka len `pro` + `qualified`). Skeptik a risk **neodsúhlasia buy**, ak profík nie je overený.

## Bezpečnosť (pred „produkciou“)

- Helius kľúč v prehliadači = **vystavený** (localStorage + query v URL volaní).
- Pre tím alebo verejný host odporúčaný **proxy backend** (kľúč len na serveri).
- Private key peňaženky sa **neprijíma**; Phantom dáva len verejnú adresu.

## Skutočné spustenie paper (krok za krokom)

1. Vlož Helius mainnet kľúč → **Pripojiť RPC**
2. Vlož **verejnú** adresu (alebo Phantom na `localhost`) → **Uložiť adresu**
3. **Spustiť paper** — začne čítanie reťaze
4. Sleduj **Koho sledujeme** (0→30), **Otvorené / Zatvorené pozície**, **Čistý**
5. Na konci **Pauza** alebo nechaj bežať (lokálny proces / otvorená karta)

## Testy

```bash
cd chain-reader
npm run check    # zostaví engine.js + celá sada testov (94+)
npm test         # len testy
```

### Čo je overené vs čo nie

| Vrstva | Overené testami |
|--------|-----------------|
| `cycle.js` profík/junk, ladder, kopíra, stop | `paper.test.js`, `pro-pipeline.test.js` |
| `serve.js` / `browser-session.js` book + API polia | `pro-pipeline.test.js`, `desk.test.js` |
| Bundled `desk/engine.js` obsahuje profík logiku | `reality.test.js` |
| Helius poll → classify → cycle v prehliadači | **Nie** (potrebuje kľúč + sieť; manuálne alebo mock v `reader.test.js` / `helius.test.js` len čiastočne) |
| Hostený elite-desk.app vs lokálny `npm start` | **Nie** automaticky — po merge spusti lokálny smoke |

Žiadny test v CI ECC root nie je automaticky viazaný — spúšťaj `chain-reader/npm test` pred publikovaním.