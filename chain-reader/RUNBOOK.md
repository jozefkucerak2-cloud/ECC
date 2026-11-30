# GROK ELITE — prevádzkový audit (paper)

Tento dokument rozlišuje, čo je **reálne** (reťaz Solana + Helius), čo je **paper** (simulácia v knihe) a čo **ešte neexistuje**.

## CEO — čo produkt dnes robí

| Vrstva | Stav |
|--------|------|
| Čítanie reťaze | **Reálne** — `getSignaturesForAddress`, `getTransaction`, program pump `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` |
| Obchody na sieť | **Vypnuté** — RPC allowlist nepustí `sendTransaction` |
| Paper kniha | **Reálna logika** — agenti, risk, stop, rebríček 30 vzoriek, limit 50 USD / pozícia |
| USD na ploche | **Notačné** — z pomeru SOL/token v transakcii, nie z peňaženky ani z oracle |
| Live trading | **Neimplementované** |
| Telegram / hlásenie | **Len text** — žiadny bot ani kanál |

## CTO — dva režimy behu

### A) Hostená karta (`elite-desk`, statické súbory)

- Beží **motor v prehliadači** (`desk/engine.js`).
- Potrebuje **aspoň jeden Helius kľúč** a **verejnú adresu** v tom istom okne.
- Karta musí **zostať otvorená** — po zatvorení slučka končí.
- Kľúč je v **localStorage** tejto karty (riziko pri zdieľanom počítači).
- `/api/*` na hoste **nie je** — to je v poriadku, UI padne na browser engine.

### B) Lokálny proces (odporúčané na noc)

```bash
cd chain-reader
npm start
```

- Otvor `http://127.0.0.1:8787` (nie len `127.0.0.1` ak používaš Phantom — radšej `http://localhost:8787`).
- Kľúče a kniha v `chain-reader/data/` (`rpc-session.json`, `paper-ledger.json`).
- Lepší pacing kreditov Helius ako v čisto prehliadačovom režime.

## Risk governor — limity (reálne v kóde)

- 50 USD na paper nákup (`LIMITS.paperUsd`)
- max 3 otvorené pozície
- max 10 nákupov / deň (stop sa nepočíta do denného stropu)
- stop 15 % pod vstupom
- nový nákup až pri ≥ 30 čistých obchodoch jednej sledovanej peňaženke
- udalosť staršia ako 60 s sa zamietne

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
npm run check    # znovu zostaví engine.js + 79 testov
npm test         # len testy
```

Žiadny test v CI ECC root nie je automaticky viazaný — spúšťaj `chain-reader/npm test` pred publikovaním.