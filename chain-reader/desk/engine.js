"use strict";
var EliteEngine = (() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __commonJS = (cb, mod) => function __require() {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  };

  // src/config.js
  var require_config = __commonJS({
    "src/config.js"(exports, module) {
      "use strict";
      var PUMP_PROGRAM_ID = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
      var DEFAULTS = Object.freeze({
        rpcUrl: "https://api.mainnet-beta.solana.com",
        timeoutMs: 1e4,
        maxRetries: 2,
        retryBaseMs: 400,
        signatureLimit: 30,
        minCleanSample: 30,
        programId: PUMP_PROGRAM_ID
      });
      function readNumber(raw, fallback, name) {
        if (raw === void 0 || raw === "") {
          return fallback;
        }
        const value = Number(raw);
        if (!Number.isInteger(value)) {
          throw new ConfigError(`${name} must be an integer`);
        }
        return value;
      }
      function loadConfig(env = process.env) {
        const config = {
          rpcUrl: env.ELITE_SOLANA_RPC_URL || DEFAULTS.rpcUrl,
          timeoutMs: readNumber(env.ELITE_RPC_TIMEOUT_MS, DEFAULTS.timeoutMs, "ELITE_RPC_TIMEOUT_MS"),
          maxRetries: readNumber(env.ELITE_RPC_MAX_RETRIES, DEFAULTS.maxRetries, "ELITE_RPC_MAX_RETRIES"),
          retryBaseMs: readNumber(env.ELITE_RPC_RETRY_BASE_MS, DEFAULTS.retryBaseMs, "ELITE_RPC_RETRY_BASE_MS"),
          signatureLimit: readNumber(env.ELITE_SIGNATURE_LIMIT, DEFAULTS.signatureLimit, "ELITE_SIGNATURE_LIMIT"),
          minCleanSample: readNumber(env.ELITE_MIN_CLEAN_SAMPLE, DEFAULTS.minCleanSample, "ELITE_MIN_CLEAN_SAMPLE"),
          programId: env.ELITE_PROGRAM_ID || DEFAULTS.programId
        };
        validateConfig(config);
        return Object.freeze(config);
      }
      function validateConfig(config) {
        let url;
        try {
          url = new URL(config.rpcUrl);
        } catch {
          throw new ConfigError("rpcUrl must be an http(s) URL");
        }
        if (url.protocol !== "https:" && url.protocol !== "http:") {
          throw new ConfigError("rpcUrl must be an http(s) URL");
        }
        if (config.timeoutMs < 1 || config.timeoutMs > 6e4) {
          throw new ConfigError("timeoutMs must be from 1 to 60000");
        }
        if (config.maxRetries < 0 || config.maxRetries > 5) {
          throw new ConfigError("maxRetries must be from 0 to 5");
        }
        if (config.retryBaseMs < 0 || config.retryBaseMs > 1e4) {
          throw new ConfigError("retryBaseMs must be from 0 to 10000");
        }
        if (config.signatureLimit < 1 || config.signatureLimit > 100) {
          throw new ConfigError("signatureLimit must be from 1 to 100");
        }
        if (config.minCleanSample < 1) {
          throw new ConfigError("minCleanSample must be at least 1");
        }
        if (config.minCleanSample > config.signatureLimit) {
          throw new ConfigError("minCleanSample cannot exceed signatureLimit");
        }
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(config.programId)) {
          throw new ConfigError("programId must be a base58 address");
        }
      }
      var ConfigError = class extends Error {
        constructor(message) {
          super(message);
          this.name = "ConfigError";
          this.category = "alert";
        }
      };
      module.exports = {
        DEFAULTS,
        PUMP_PROGRAM_ID,
        loadConfig,
        validateConfig,
        ConfigError
      };
    }
  });

  // src/rpc.js
  var require_rpc = __commonJS({
    "src/rpc.js"(exports, module) {
      "use strict";
      var ALLOWED_METHODS = /* @__PURE__ */ new Set([
        "getHealth",
        "getSlot",
        "getSignaturesForAddress",
        "getTransaction"
      ]);
      var RpcError = class extends Error {
        constructor(message, category, details = {}) {
          super(message);
          this.name = "RpcError";
          this.category = category;
          this.details = details;
        }
      };
      function createRpcClient(config, fetchImpl = globalThis.fetch) {
        if (typeof fetchImpl !== "function") {
          throw new RpcError("fetch is not available", "alert");
        }
        return {
          async call(method, params = []) {
            if (!ALLOWED_METHODS.has(method)) {
              throw new RpcError(`method ${method} is not allowed`, "alert", { method });
            }
            return callWithRetry(config, fetchImpl, method, params);
          }
        };
      }
      async function callWithRetry(config, fetchImpl, method, params) {
        let attempt = 0;
        let lastError;
        while (attempt <= config.maxRetries) {
          try {
            return await callOnce(config, fetchImpl, method, params);
          } catch (error) {
            lastError = error;
            if (!(error instanceof RpcError) || error.category !== "retry" || attempt === config.maxRetries) {
              throw error;
            }
            const delay = config.retryBaseMs * 2 ** attempt;
            await sleep(delay);
            attempt += 1;
          }
        }
        throw lastError;
      }
      async function callOnce(config, fetchImpl, method, params) {
        let response;
        try {
          response = await fetchImpl(config.rpcUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            signal: AbortSignal.timeout(config.timeoutMs)
          });
        } catch (error) {
          throw new RpcError(`rpc transport failed: ${redact(error.message)}`, "retry", { method });
        }
        if (response.status === 429 || response.status >= 500) {
          throw new RpcError(`rpc http ${response.status}`, "retry", { method, status: response.status });
        }
        if (!response.ok) {
          throw new RpcError(`rpc http ${response.status}`, "alert", { method, status: response.status });
        }
        let body;
        try {
          body = await response.json();
        } catch {
          throw new RpcError("rpc response was not json", "alert", { method });
        }
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new RpcError("rpc response was not an object", "alert", { method });
        }
        if (body.error) {
          const code = body.error.code;
          const category = code === 429 ? "retry" : "alert";
          throw new RpcError(redact(body.error.message || "rpc error"), category, { method, code });
        }
        if (!Object.prototype.hasOwnProperty.call(body, "result")) {
          throw new RpcError("rpc response missing result", "alert", { method });
        }
        return body.result;
      }
      function redact(value) {
        return String(value).replace(/api-key=[^&\s'"]+/gi, "api-key=redacted");
      }
      function sleep(ms) {
        if (ms <= 0) {
          return Promise.resolve();
        }
        return new Promise((resolve) => {
          setTimeout(resolve, ms);
        });
      }
      module.exports = {
        ALLOWED_METHODS,
        RpcError,
        createRpcClient,
        redact
      };
    }
  });

  // src/classify.js
  var require_classify = __commonJS({
    "src/classify.js"(exports, module) {
      "use strict";
      function classifyTrade(tx, payer) {
        const blockTime = Number.isInteger(tx && tx.blockTime) ? tx.blockTime : null;
        const meta = tx && tx.meta;
        if (!meta) {
          return { side: "unknown", mint: null, blockTime };
        }
        const index = accountIndex(tx, payer);
        if (index < 0 || !Array.isArray(meta.preBalances) || !Array.isArray(meta.postBalances)) {
          return { side: "unknown", mint: null, blockTime };
        }
        const solDelta = meta.postBalances[index] - meta.preBalances[index];
        const token = tokenDeltaForOwner(meta, payer);
        if (!token) {
          return { side: "unknown", mint: null, blockTime, solLamports: null, tokenRaw: null };
        }
        const fee = index === 0 && Number.isInteger(meta.fee) ? meta.fee : 0;
        const solLamports = solDelta < 0 ? Math.max(0, -solDelta - fee) : solDelta + fee;
        const tokenRaw = (token.delta < 0n ? -token.delta : token.delta).toString();
        if (solDelta < 0 && token.delta > 0n) {
          return { side: "buy", mint: token.mint, blockTime, solLamports, tokenRaw };
        }
        if (solDelta > 0 && token.delta < 0n) {
          return { side: "sell", mint: token.mint, blockTime, solLamports, tokenRaw };
        }
        return { side: "unknown", mint: token.mint, blockTime, solLamports, tokenRaw };
      }
      function accountIndex(tx, payer) {
        const keys = tx && tx.transaction && tx.transaction.message && tx.transaction.message.accountKeys;
        if (!Array.isArray(keys)) {
          return -1;
        }
        return keys.findIndex((key) => key === payer || key && key.pubkey === payer);
      }
      function tokenDeltaForOwner(meta, owner) {
        const totals = /* @__PURE__ */ new Map();
        addTokenSide(totals, meta.preTokenBalances, owner, "pre");
        addTokenSide(totals, meta.postTokenBalances, owner, "post");
        let best = null;
        for (const [mint, row] of totals) {
          const delta = row.post - row.pre;
          if (delta === 0n) {
            continue;
          }
          const size = delta < 0n ? -delta : delta;
          if (!best || size > best.size) {
            best = { mint, delta, size };
          }
        }
        return best;
      }
      function addTokenSide(totals, entries, owner, side) {
        if (!Array.isArray(entries)) {
          return;
        }
        for (const entry of entries) {
          if (!entry || entry.owner !== owner || typeof entry.mint !== "string") {
            continue;
          }
          const amount = rawAmount(entry);
          if (amount === null) {
            continue;
          }
          const row = totals.get(entry.mint) || { pre: 0n, post: 0n };
          row[side] += amount;
          totals.set(entry.mint, row);
        }
      }
      function rawAmount(entry) {
        const amount = entry.uiTokenAmount && entry.uiTokenAmount.amount;
        if (typeof amount !== "string" || !/^\d+$/.test(amount)) {
          return null;
        }
        return BigInt(amount);
      }
      module.exports = { classifyTrade };
    }
  });

  // src/discover.js
  var require_discover = __commonJS({
    "src/discover.js"(exports, module) {
      "use strict";
      var { createRpcClient } = require_rpc();
      var { classifyTrade } = require_classify();
      async function discoverRecentWallets(config, options = {}) {
        const client = options.client || createRpcClient(config, options.fetch);
        const limit = options.limit || config.signatureLimit;
        const address = options.address || config.programId;
        const seen = new Set(Array.isArray(options.seen) ? options.seen : []);
        const budget = Number.isInteger(options.budget) ? options.budget : 1 + limit;
        const counts = /* @__PURE__ */ new Map();
        const trades = [];
        const examined = [];
        let skipped = 0;
        let fetched = 0;
        let calls = 0;
        let before = options.before || null;
        let cursor = null;
        let resumeBefore = null;
        let historyDone = false;
        for (let page = 0; page < 4 && calls < budget; page += 1) {
          const params = { limit };
          if (before) {
            params.before = before;
          }
          const signatures = await client.call("getSignaturesForAddress", [address, params]);
          calls += 1;
          if (!Array.isArray(signatures)) {
            throw Object.assign(new Error("signature list was not an array"), { category: "alert" });
          }
          fetched += signatures.length;
          if (signatures.length === 0) {
            historyDone = true;
            break;
          }
          cursor = signatures[signatures.length - 1].signature;
          let read = 0;
          let finishedPage = true;
          for (const row of signatures) {
            if (calls >= budget) {
              finishedPage = false;
              break;
            }
            if (!row || typeof row.signature !== "string") {
              skipped += 1;
              continue;
            }
            if (row.err || seen.has(row.signature)) {
              skipped += 1;
              resumeBefore = row.signature;
              continue;
            }
            const tx = await client.call("getTransaction", [
              row.signature,
              { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }
            ]);
            calls += 1;
            read += 1;
            seen.add(row.signature);
            examined.push(row.signature);
            resumeBefore = row.signature;
            const payer = feePayer(tx);
            if (!payer) {
              skipped += 1;
              continue;
            }
            counts.set(payer, (counts.get(payer) || 0) + 1);
            const trade = classifyTrade(tx, payer);
            trades.push({
              signature: row.signature,
              address: payer,
              side: trade.side,
              mint: trade.mint,
              blockTime: trade.blockTime,
              solLamports: trade.solLamports,
              tokenRaw: trade.tokenRaw
            });
          }
          if (!finishedPage) {
            break;
          }
          if (signatures.length < limit) {
            historyDone = true;
            break;
          }
          if (options.tipOnly || read > 0 || !resumeBefore || resumeBefore === before) {
            break;
          }
          before = resumeBefore;
        }
        const wallets = [...counts.entries()].map(([wallet, txCount]) => ({ address: wallet, txCount })).sort((a, b) => b.txCount - a.txCount || a.address.localeCompare(b.address));
        return {
          source: "solana-rpc",
          programId: config.programId,
          address,
          fetchedSignatures: fetched,
          skipped,
          calls,
          examined,
          sample: fetched >= config.minCleanSample ? "ok" : "insufficient",
          startedBefore: options.before || null,
          resumeBefore,
          historyDone,
          nextCursor: cursor,
          wallets,
          trades
        };
      }
      function feePayer(tx) {
        const keys = tx && tx.transaction && tx.transaction.message && tx.transaction.message.accountKeys;
        if (!Array.isArray(keys) || keys.length === 0) {
          return null;
        }
        const first = keys[0];
        if (typeof first === "string") {
          return first;
        }
        if (first && first.signer === true && typeof first.pubkey === "string") {
          return first.pubkey;
        }
        return null;
      }
      module.exports = {
        discoverRecentWallets,
        feePayer
      };
    }
  });

  // src/helius-key.js
  var require_helius_key = __commonJS({
    "src/helius-key.js"(exports, module) {
      "use strict";
      var RPC_KEY = /^[A-Za-z0-9_-]{8,64}$/;
      var HELIUS_HOSTS = /* @__PURE__ */ new Set(["mainnet.helius-rpc.com", "beta.helius-rpc.com"]);
      function parseHeliusKey(value) {
        let text = String(value || "").trim();
        if (text.startsWith('"') && text.endsWith('"') || text.startsWith("'") && text.endsWith("'")) {
          text = text.slice(1, -1).trim();
        }
        text = text.replace(/\s+/g, "");
        if (!text) {
          return "";
        }
        if (text.includes("://") || text.startsWith("//")) {
          return keyFromUrl(text);
        }
        const embedded = text.match(/(?:api-key=)([A-Za-z0-9_-]{8,64})/i);
        if (embedded) {
          return embedded[1];
        }
        if (!RPC_KEY.test(text)) {
          throw badKey();
        }
        return text;
      }
      function keyFromUrl(text) {
        let url;
        try {
          url = new URL(text);
        } catch {
          throw badKey();
        }
        const okProtocol = url.protocol === "https:" || url.protocol === "http:" || url.protocol === "wss:" || url.protocol === "ws:";
        if (!okProtocol || !HELIUS_HOSTS.has(url.hostname)) {
          throw badKey();
        }
        const key = url.searchParams.get("api-key") || "";
        if (!RPC_KEY.test(key)) {
          throw badKey();
        }
        return key;
      }
      function badKey() {
        const error = new Error("K\u013E\xFA\u010D m\xE1 zl\xFD tvar. S\xFAkromn\xFD k\u013E\xFA\u010D pe\u0148a\u017Eenky sa neprij\xEDma.");
        error.statusCode = 400;
        return error;
      }
      module.exports = {
        HELIUS_HOSTS,
        RPC_KEY,
        parseHeliusKey
      };
    }
  });

  // src/helius-budget.js
  var require_helius_budget = __commonJS({
    "src/helius-budget.js"(exports, module) {
      "use strict";
      var MONTHLY_CREDITS = 1e6;
      var CREDIT_RESERVE_RATIO = 0.05;
      var USABLE_MONTHLY_CREDITS = Math.floor(MONTHLY_CREDITS * (1 - CREDIT_RESERVE_RATIO));
      var CYCLE_DAYS = 30;
      var MONTH_MS = CYCLE_DAYS * 24 * 60 * 60 * 1e3;
      var PER_SIGNATURE_ROUND = 1;
      var PER_TRANSACTION = 1;
      function pollCreditsPerRound(signatureLimit = 30) {
        const limit = Number.isInteger(signatureLimit) && signatureLimit > 0 ? signatureLimit : 30;
        return PER_SIGNATURE_ROUND + limit * PER_TRANSACTION;
      }
      function paceMsBetweenPolls(keyCount = 1, signatureLimit = 30) {
        const poll = pollCreditsPerRound(signatureLimit);
        const perKey = Math.ceil(poll * MONTH_MS / USABLE_MONTHLY_CREDITS);
        return Math.ceil(perKey / Math.max(1, keyCount));
      }
      function maxPollsPerKeyPerMonth(signatureLimit = 30) {
        return Math.floor(USABLE_MONTHLY_CREDITS / pollCreditsPerRound(signatureLimit));
      }
      module.exports = {
        MONTHLY_CREDITS,
        CREDIT_RESERVE_RATIO,
        USABLE_MONTHLY_CREDITS,
        CYCLE_DAYS,
        MONTH_MS,
        pollCreditsPerRound,
        paceMsBetweenPolls,
        maxPollsPerKeyPerMonth
      };
    }
  });

  // src/paper/cycle.js
  var require_cycle = __commonJS({
    "src/paper/cycle.js"(exports, module) {
      "use strict";
      var { pollCreditsPerRound } = require_helius_budget();
      var LIMITS = Object.freeze({
        maxOpenPositions: 5,
        maxOrdersPerDay: 15,
        minTraderSamples: 30,
        maxEventAgeSec: 60,
        paperUnits: 1,
        /** Celkový simulovaný kapitál knihy (nie zostatok peňaženky na reťazi). */
        paperBankUsd: 500,
        /** Veľkosť jednej paper kopíry overeného profíka. */
        paperStakeUsd: 100,
        /** @deprecated alias stake — ostáva kvôli starým snapshotom */
        paperUsd: 100,
        stopBps: 1500,
        seenCap: 120,
        proMinBuys: 10,
        proMinSells: 5,
        proMaxUniqueMints: 12,
        proMinMintFocus: 2,
        junkMinBuysNoSell: 8,
        junkMintSprayRatio: 0.7,
        /** Min. uzavretých buy→sell párov na reťazi pred dôveryhodným PnL v rebríčku. */
        minWalletClosedPairs: 3,
        /** Koľko čistých swapov na peňaženku ešte čítač doťahuje kvôli PnL (staršie stránky). */
        pnlHistoryMinClassified: 90,
        /** Kopíra len ak priemer uzavretých kôl ≥ 5 % (500 bps). */
        minAvgRoundBpsForCopy: 500,
        /** Kopíra len ak aspoň jedno uzavreté kolo ≥ 30 % (3000 bps). */
        minPeakRoundBpsForCopy: 3e3
      });
      var PUBLIC_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
      function emptyLedger() {
        return {
          version: 2,
          mode: "paper",
          halted: false,
          wallets: {},
          orders: [],
          positions: [],
          credits: { cycleStartedAt: 0, used: [0, 0, 0] },
          programSeen: [],
          notice: "Bez nov\xE9ho paper z\xE1pisu. Telef\xF3n nie je zapojen\xFD."
        };
      }
      function loadLedger(raw) {
        const source = raw && typeof raw === "object" ? raw : emptyLedger();
        const wallets = source.wallets && typeof source.wallets === "object" && !Array.isArray(source.wallets) ? normalizeWallets(source.wallets) : walletsFromTrades(source.trades);
        return {
          version: 2,
          mode: "paper",
          halted: Boolean(source.halted),
          wallets,
          orders: Array.isArray(source.orders) ? source.orders.map((order) => ({ ...order })) : [],
          positions: Array.isArray(source.positions) ? source.positions.map((position) => ({ ...position })) : [],
          credits: normalizeCredits(source.credits),
          programSeen: normalizeSignatures(source.programSeen),
          notice: typeof source.notice === "string" ? source.notice : emptyLedger().notice
        };
      }
      function normalizeSignatures(list) {
        return Array.isArray(list) ? list.filter((item) => typeof item === "string").slice(0, LIMITS.seenCap) : [];
      }
      function normalizeCredits(credits) {
        const used = [0, 1, 2].map((index) => {
          const value = credits && Array.isArray(credits.used) ? Number(credits.used[index]) : 0;
          return Number.isFinite(value) && value > 0 ? value : 0;
        });
        const started = credits && Number.isFinite(Number(credits.cycleStartedAt)) ? Number(credits.cycleStartedAt) : 0;
        return { cycleStartedAt: started > 0 ? started : 0, used };
      }
      function rollCredits(credits, nowMs, monthMs) {
        const current = normalizeCredits(credits);
        if (!current.cycleStartedAt) {
          return { cycleStartedAt: nowMs, used: current.used };
        }
        if (nowMs - current.cycleStartedAt >= monthMs) {
          return { cycleStartedAt: nowMs, used: [0, 0, 0] };
        }
        return current;
      }
      function haltLedger(raw) {
        return { ...loadLedger(raw), halted: true };
      }
      function releaseLedger(raw) {
        return { ...loadLedger(raw), halted: false, mode: "paper" };
      }
      function traderLadder(ledger, nowSeconds) {
        const now = Number.isInteger(nowSeconds) ? nowSeconds : null;
        return rankProWallets(loadLedger(ledger).wallets).filter((row) => proTier(row) !== "junk").slice(0, 8).map((row, index) => {
          const age = now == null || !row.last ? null : tradeAge(row.last, now);
          const fresh = age != null && Number.isFinite(age) && age >= 0 && age <= LIMITS.maxEventAgeSec;
          const qualified = proVerified(row, nowSeconds);
          return {
            rank: index + 1,
            address: row.address,
            classified: row.classified,
            need: LIMITS.minTraderSamples,
            historyTarget: walletHistoryTarget(row),
            historyProgress: row.classified,
            buys: row.buys || 0,
            sells: row.sells || 0,
            uniqueMints: uniqueMintCount(row.mints),
            closedPairs: row.closedPairs || 0,
            avgRoundBps: row.avgRoundBps,
            peakRoundBps: row.peakRoundBps,
            pnlPct: bpsToPct(row.avgRoundBps),
            peakPnlPct: bpsToPct(row.peakRoundBps),
            tier: proTier(row),
            proScore: proScore(row),
            side: row.last ? row.last.side : null,
            mint: row.last ? row.last.mint : null,
            lastSignature: row.last ? row.last.signature : null,
            ageSec: age != null && Number.isFinite(age) ? age : null,
            qualified,
            stakeUsd: LIMITS.paperStakeUsd,
            reason: ladderReason(row, fresh, nowSeconds)
          };
        });
      }
      function ladderReason(row, fresh, nowSeconds) {
        const tier = proTier(row);
        if (proVerified(row, nowSeconds)) {
          const pct = bpsToPct(row.avgRoundBps);
          const peak = bpsToPct(row.peakRoundBps);
          const pnl = pct == null ? "" : ` \xB7 PnL priemer ${pct >= 0 ? "+" : ""}${pct} %`;
          const best = peak == null ? "" : ` \xB7 max kolo ${peak >= 0 ? "+" : ""}${peak} %`;
          return `overen\xFD prof\xEDk${pnl}${best} \xB7 paper ${LIMITS.paperStakeUsd} USD`;
        }
        if (row.classified < walletHistoryTarget(row)) {
          return `dop\u013A\u0148ame PnL hist\xF3riu ${row.classified}/${walletHistoryTarget(row)}`;
        }
        if (row.classified >= LIMITS.minTraderSamples) {
          if (tier === "rising") {
            return fresh ? "stabilizuje sa, \u010Dak\xE1 na fin\xE1lne overenie" : "m\xE1 30, \u010Dak\xE1 na \u010Derstv\xFD sign\xE1l";
          }
          const avg = bpsToPct(row.avgRoundBps);
          const peak = bpsToPct(row.peakRoundBps);
          if (avg != null && peak != null && (row.avgRoundBps < LIMITS.minAvgRoundBpsForCopy || (row.peakRoundBps || 0) < LIMITS.minPeakRoundBpsForCopy)) {
            return `PnL pod prahom kop\xEDry (priemer ${avg} %, max ${peak} %)`;
          }
          return "30 vzoriek, ale nie je stabiln\xFD prof\xEDk";
        }
        if (row.exhausted) {
          return "hist\xF3ria vy\u010Derpan\xE1 pred 30";
        }
        if (tier === "rising") {
          return "s\u013Eubn\xFD prof\xEDk, agenti dopl\u0148uj\xFA d\xE1ta";
        }
        return "agenti zbieraj\xFA vzorku";
      }
      function walletHistoryTarget(row) {
        const classified = row && row.classified ? row.classified : 0;
        if (classified >= LIMITS.minTraderSamples) {
          return LIMITS.pnlHistoryMinClassified;
        }
        return LIMITS.minTraderSamples;
      }
      function focusAddress(raw, nowSeconds) {
        const ledger = loadLedger(raw);
        const rows = rankWallets(ledger.wallets);
        const filling = rows.filter((row) => row.classified < walletHistoryTarget(row) && !row.exhausted && proTier(row) !== "junk");
        if (filling.length > 0) {
          return { address: filling[0].address, seen: skipSet(filling[0]), before: filling[0].cursor, tip: false };
        }
        const now = Number.isInteger(nowSeconds) ? nowSeconds : 0;
        const stale = rows.filter((row) => row.classified >= LIMITS.minTraderSamples && tradeAge(row.last, now) > LIMITS.maxEventAgeSec);
        if (stale.length > 0) {
          return { address: stale[0].address, seen: skipSet(stale[0]), before: null, tip: true };
        }
        return null;
      }
      function readTarget(raw, nowSeconds, account, programId) {
        if (!PUBLIC_ADDRESS.test(String(account || ""))) {
          return null;
        }
        const ledger = loadLedger(raw);
        if (ledger.halted) {
          return null;
        }
        const focus = focusAddress(ledger, nowSeconds);
        if (focus) {
          return focus;
        }
        if (typeof programId !== "string" || programId.length === 0) {
          return null;
        }
        return {
          address: programId,
          seen: ledger.programSeen.slice(),
          before: null,
          tip: true
        };
      }
      function tradesNotYetSeen(ledger, trades) {
        const known = /* @__PURE__ */ new Set();
        for (const row of Object.values(ledger.wallets || {})) {
          if (row && Array.isArray(row.seen)) {
            for (const signature of row.seen) {
              if (typeof signature === "string") {
                known.add(signature);
              }
            }
          }
        }
        return (Array.isArray(trades) ? trades : []).filter((trade) => trade && typeof trade.signature === "string" && !known.has(trade.signature));
      }
      function runCycle(rawLedger, observation, nowSeconds, account) {
        let ledger = loadLedger(rawLedger);
        const incoming = Array.isArray(observation && observation.trades) ? observation.trades : [];
        const fresh = tradesNotYetSeen(ledger, incoming);
        const wallets = incoming.reduce((next, trade) => absorb(next, trade), ledger.wallets);
        ledger = {
          ...ledger,
          wallets: markExamined(wallets, observation),
          programSeen: rememberProgram(ledger.programSeen, observation)
        };
        const best = copyCandidate(ledger.wallets, nowSeconds, ledger);
        const analyst = propose(best, nowSeconds);
        const skeptic = review(best, nowSeconds);
        const copy = skeptic.veto ? null : analyst.order;
        const stopped = applyStops(ledger, fresh, nowSeconds);
        ledger = stopped.ledger;
        const mirrored = applyMirrorExits(ledger, fresh, nowSeconds, account);
        ledger = mirrored.ledger;
        const risk = govern(copy, ledger, nowSeconds, account);
        const executed = apply(risk, ledger, nowSeconds, account);
        ledger = { ...executed.ledger, notice: noticeFor(stopped, mirrored, executed) };
        const judgement = evaluateBook(ledger, nowSeconds);
        const pollCredits = pollCreditsPerRound(LIMITS.minTraderSamples);
        const events = [
          {
            role: "reader",
            note: `${incoming.filter((trade) => trade && (trade.side === "buy" || trade.side === "sell")).length} \u010Dist\xFDch swapov \xB7 ~${pollCredits} Helius kr toto kolo`
          },
          { role: "analyst", note: analyst.note },
          { role: "skeptic", note: skeptic.note },
          { role: "ceo", note: skeptic.veto ? "veto plat\xED, limity sa nemenia" : "n\xE1vrh ide \u010Falej bez zmeny limitov" },
          { role: "risk", note: risk.note },
          { role: "executor", note: executed.note },
          { role: "evaluator", note: judgement.verdict },
          { role: "notifier", note: ledger.notice }
        ];
        const decision = stopped.closed ? "paper stop zatvoril poz\xEDciu v knihe" : mirrored.closed ? "prof\xEDk predal \u2014 paper mirror zatvoril poz\xEDciu" : ledger.halted && !risk.approved ? risk.note : skeptic.veto ? skeptic.note : executed.note;
        return { ledger, events, decision };
      }
      function walletsFromTrades(trades) {
        return (Array.isArray(trades) ? trades : []).reduce((wallets, trade) => absorb(wallets, trade), {});
      }
      function normalizeWallets(source) {
        return Object.entries(source).reduce((wallets, [address, row]) => {
          if (!row || typeof row !== "object") {
            return wallets;
          }
          const seen = Array.isArray(row.seen) ? row.seen.filter((item) => typeof item === "string").slice(0, LIMITS.seenCap) : [];
          const skip = Array.isArray(row.skip) ? row.skip.filter((item) => typeof item === "string").slice(0, LIMITS.seenCap) : [];
          const classified = Number.isInteger(row.classified) ? row.classified : seen.length;
          const mints = row.mints && typeof row.mints === "object" && !Array.isArray(row.mints) ? { ...row.mints } : {};
          const buys = Number.isInteger(row.buys) ? row.buys : 0;
          const sells = Number.isInteger(row.sells) ? row.sells : 0;
          const openLots = row.openLots && typeof row.openLots === "object" && !Array.isArray(row.openLots) ? cloneOpenLots(row.openLots) : {};
          const closedPairs = Number.isInteger(row.closedPairs) ? row.closedPairs : 0;
          const realizedBps = Number.isFinite(row.realizedBps) ? row.realizedBps : 0;
          const wins = Number.isInteger(row.wins) ? row.wins : 0;
          const peakRoundBps = Number.isFinite(row.peakRoundBps) ? row.peakRoundBps : null;
          const avgRoundBps = closedPairs > 0 ? Math.round(realizedBps / closedPairs) : Number.isFinite(row.avgRoundBps) ? row.avgRoundBps : null;
          return {
            ...wallets,
            [address]: {
              classified,
              seen,
              skip,
              mints,
              buys,
              sells,
              openLots,
              closedPairs,
              realizedBps,
              wins,
              peakRoundBps,
              avgRoundBps,
              cursor: typeof row.cursor === "string" && row.cursor ? row.cursor : null,
              exhausted: Boolean(row.exhausted),
              last: row.last && typeof row.last === "object" ? { ...row.last } : null
            }
          };
        }, {});
      }
      function absorb(wallets, trade) {
        if (!trade || typeof trade.address !== "string" || typeof trade.signature !== "string") {
          return wallets;
        }
        if (trade.side !== "buy" && trade.side !== "sell") {
          return wallets;
        }
        const prior = wallets[trade.address] || blankWallet();
        if (prior.seen.includes(trade.signature)) {
          return wallets;
        }
        const seen = rememberSignature(prior.seen, trade.signature);
        const last = !prior.last || (trade.blockTime || 0) >= (prior.last.blockTime || 0) ? compactTrade(trade) : prior.last;
        const mints = { ...prior.mints || {} };
        if (typeof trade.mint === "string" && trade.mint) {
          mints[trade.mint] = (mints[trade.mint] || 0) + 1;
        }
        const pnl = applyWalletRoundPnl(prior, trade);
        return {
          ...wallets,
          [trade.address]: {
            classified: prior.classified + 1,
            buys: (prior.buys || 0) + (trade.side === "buy" ? 1 : 0),
            sells: (prior.sells || 0) + (trade.side === "sell" ? 1 : 0),
            mints,
            seen,
            skip: prior.skip,
            cursor: prior.cursor,
            exhausted: prior.exhausted,
            last,
            ...pnl
          }
        };
      }
      function blankWallet() {
        return {
          classified: 0,
          buys: 0,
          sells: 0,
          mints: {},
          openLots: {},
          closedPairs: 0,
          realizedBps: 0,
          wins: 0,
          peakRoundBps: null,
          avgRoundBps: null,
          seen: [],
          skip: [],
          cursor: null,
          exhausted: false,
          last: null
        };
      }
      function cloneOpenLots(source) {
        return Object.entries(source).reduce((lots, [mint, stack]) => {
          if (!Array.isArray(stack)) {
            return lots;
          }
          lots[mint] = stack.map((lot) => ({ ...lot }));
          return lots;
        }, {});
      }
      function applyWalletRoundPnl(prior, trade) {
        const openLots = cloneOpenLots(prior.openLots || {});
        let closedPairs = prior.closedPairs || 0;
        let realizedBps = prior.realizedBps || 0;
        let wins = prior.wins || 0;
        let peakRoundBps = prior.peakRoundBps;
        const price = priceOf(trade);
        if (price == null || typeof trade.mint !== "string" || !trade.mint) {
          return { openLots, closedPairs, realizedBps, wins, peakRoundBps, avgRoundBps: avgBps(closedPairs, realizedBps) };
        }
        if (trade.side === "buy") {
          const stack = Array.isArray(openLots[trade.mint]) ? openLots[trade.mint].slice() : [];
          stack.push({ price, blockTime: trade.blockTime });
          openLots[trade.mint] = stack;
        }
        if (trade.side === "sell") {
          const stack = Array.isArray(openLots[trade.mint]) ? openLots[trade.mint].slice() : [];
          if (stack.length > 0) {
            const entry = stack.shift();
            openLots[trade.mint] = stack;
            const bps = resultBps(entry.price, price);
            if (bps != null) {
              closedPairs += 1;
              realizedBps += bps;
              if (bps > 0) {
                wins += 1;
              }
              if (peakRoundBps == null || bps > peakRoundBps) {
                peakRoundBps = bps;
              }
            }
          }
        }
        return {
          openLots,
          closedPairs,
          realizedBps,
          wins,
          peakRoundBps,
          avgRoundBps: avgBps(closedPairs, realizedBps)
        };
      }
      function avgBps(closedPairs, realizedBps) {
        return closedPairs > 0 ? Math.round(realizedBps / closedPairs) : null;
      }
      function bpsToPct(bps) {
        if (!Number.isFinite(bps)) {
          return null;
        }
        return Math.round(bps / 100 * 10) / 10;
      }
      function markExamined(wallets, observation) {
        if (!observation || typeof observation.address !== "string" || observation.address === observation.programId) {
          return wallets;
        }
        const examined = Array.isArray(observation.examined) ? observation.examined.filter((item) => typeof item === "string") : [];
        const prior = wallets[observation.address] || blankWallet();
        const walkingOlder = typeof observation.startedBefore === "string" && observation.startedBefore.length > 0;
        const resume = typeof observation.resumeBefore === "string" && observation.resumeBefore ? observation.resumeBefore : examined.length > 0 ? examined[examined.length - 1] : null;
        const cursor = resume && (!prior.cursor || walkingOlder) ? resume : prior.cursor;
        return {
          ...wallets,
          [observation.address]: {
            ...prior,
            skip: walkingOlder ? prior.skip : rememberTip(prior.skip, examined),
            cursor,
            exhausted: prior.exhausted || observation.historyDone === true
          }
        };
      }
      function rememberProgram(programSeen, observation) {
        if (!observation || typeof observation.address !== "string" || observation.address !== observation.programId) {
          return Array.isArray(programSeen) ? programSeen : [];
        }
        const examined = Array.isArray(observation.examined) ? observation.examined.filter((item) => typeof item === "string") : [];
        return rememberTip(programSeen, examined);
      }
      function rememberTip(skip, examined) {
        const prior = Array.isArray(skip) ? skip : [];
        const known = new Set(prior);
        const fresh = [];
        for (const signature of examined) {
          if (!known.has(signature)) {
            known.add(signature);
            fresh.push(signature);
          }
        }
        return fresh.concat(prior).slice(0, LIMITS.seenCap);
      }
      function skipSet(row) {
        const skip = Array.isArray(row.skip) ? row.skip : [];
        const seen = Array.isArray(row.seen) ? row.seen : [];
        const known = /* @__PURE__ */ new Set();
        const merged = [];
        for (const signature of skip.concat(seen)) {
          if (typeof signature === "string" && !known.has(signature)) {
            known.add(signature);
            merged.push(signature);
          }
        }
        return merged;
      }
      function rememberSignature(seen, signature) {
        if (seen.length >= LIMITS.seenCap) {
          return seen.slice(seen.length - LIMITS.seenCap + 1).concat(signature);
        }
        return seen.concat(signature);
      }
      function compactTrade(trade) {
        return {
          signature: trade.signature,
          address: trade.address,
          side: trade.side,
          mint: trade.mint,
          blockTime: trade.blockTime,
          solLamports: Number.isFinite(trade.solLamports) ? trade.solLamports : null,
          tokenRaw: typeof trade.tokenRaw === "string" ? trade.tokenRaw : null
        };
      }
      function rankWallets(wallets) {
        return walletRows(wallets).sort((a, b) => b.classified - a.classified || a.address.localeCompare(b.address));
      }
      function rankProWallets(wallets) {
        return walletRows(wallets).filter((row) => proTier(row) !== "junk").sort((a, b) => proScore(b) - proScore(a) || (b.avgRoundBps || 0) - (a.avgRoundBps || 0) || (b.peakRoundBps || 0) - (a.peakRoundBps || 0) || b.classified - a.classified || a.address.localeCompare(b.address));
      }
      function walletRows(wallets) {
        return Object.entries(wallets).map(([address, row]) => ({
          address,
          classified: row.classified,
          buys: row.buys || 0,
          sells: row.sells || 0,
          mints: row.mints || {},
          closedPairs: row.closedPairs || 0,
          realizedBps: row.realizedBps || 0,
          wins: row.wins || 0,
          avgRoundBps: row.avgRoundBps,
          peakRoundBps: row.peakRoundBps,
          seen: row.seen,
          skip: row.skip || [],
          cursor: row.cursor || null,
          exhausted: Boolean(row.exhausted),
          last: row.last
        }));
      }
      function uniqueMintCount(mints) {
        return Object.keys(mints || {}).length;
      }
      function proTier(row) {
        const classified = row.classified || 0;
        if (classified === 0) {
          return "empty";
        }
        const buys = row.buys || 0;
        const sells = row.sells || 0;
        const unique = uniqueMintCount(row.mints);
        if (classified >= LIMITS.junkMinBuysNoSell && sells === 0) {
          return "junk";
        }
        if (classified >= 15 && unique > 0 && unique >= Math.ceil(classified * LIMITS.junkMintSprayRatio)) {
          return "junk";
        }
        if (classified >= LIMITS.minTraderSamples && buys >= LIMITS.proMinBuys && sells >= LIMITS.proMinSells && unique > 0 && unique <= LIMITS.proMaxUniqueMints && classified / unique >= LIMITS.proMinMintFocus) {
          return "pro";
        }
        if (sells > 0 && unique > 0 && unique <= Math.max(LIMITS.proMaxUniqueMints, Math.ceil(classified * 0.5))) {
          return "rising";
        }
        return "watch";
      }
      function proScore(row) {
        const classified = row.classified || 0;
        const unique = uniqueMintCount(row.mints);
        const focus = unique > 0 ? classified / unique : 0;
        const balance = Math.min(row.buys || 0, row.sells || 0) / Math.max(row.buys || 0, row.sells || 1, 1);
        const tierBoost = proTier(row) === "pro" ? 1e3 : proTier(row) === "rising" ? 200 : 0;
        const closed = row.closedPairs || 0;
        const avgBps2 = Number.isFinite(row.avgRoundBps) ? row.avgRoundBps : 0;
        const peakBps = Number.isFinite(row.peakRoundBps) ? row.peakRoundBps : 0;
        const pnlBoost = closed >= LIMITS.minWalletClosedPairs ? avgBps2 * 3 + peakBps * 0.25 : avgBps2 * 0.5;
        return tierBoost + pnlBoost + classified * 5 + focus * 4 + balance * 12;
      }
      function proVerified(row, nowSeconds) {
        if (!row || proTier(row) !== "pro") {
          return false;
        }
        const age = tradeAge(row.last, nowSeconds);
        const fresh = Number.isFinite(age) && age >= 0 && age <= LIMITS.maxEventAgeSec;
        const closed = row.closedPairs || 0;
        const avgBps2 = Number.isFinite(row.avgRoundBps) ? row.avgRoundBps : null;
        const peakBps = Number.isFinite(row.peakRoundBps) ? row.peakRoundBps : null;
        return row.classified >= LIMITS.minTraderSamples && fresh && Boolean(row.last && row.last.mint) && closed >= LIMITS.minWalletClosedPairs && avgBps2 != null && avgBps2 >= LIMITS.minAvgRoundBpsForCopy && peakBps != null && peakBps >= LIMITS.minPeakRoundBpsForCopy;
      }
      function pickCopySource(wallets, nowSeconds, ledger) {
        const openSources = openSourcesFrom(ledger);
        for (const row of rankProWallets(wallets)) {
          if (openSources.has(row.address)) {
            continue;
          }
          if (proVerified(row, nowSeconds)) {
            return row;
          }
        }
        return null;
      }
      function openSourcesFrom(ledger) {
        return new Set(
          (ledger && Array.isArray(ledger.positions) ? ledger.positions : []).map((position) => position.source)
        );
      }
      function copyCandidate(wallets, nowSeconds, ledger) {
        const openSources = openSourcesFrom(ledger);
        const verified = pickCopySource(wallets, nowSeconds, ledger);
        if (verified) {
          return verified;
        }
        const junkRow = walletRows(wallets).find((row) => row.classified >= LIMITS.minTraderSamples && proTier(row) === "junk");
        if (junkRow) {
          return junkRow;
        }
        const rising = rankProWallets(wallets).find((row) => row.classified >= LIMITS.minTraderSamples && !openSources.has(row.address));
        if (rising) {
          return rising;
        }
        const ranked = rankWallets(wallets).find((row) => !openSources.has(row.address));
        return ranked || null;
      }
      function propose(best, nowSeconds) {
        if (!best || best.classified < LIMITS.minTraderSamples || !best.last || !best.last.mint) {
          return { order: null, note: "menej ako 30 \u010Dist\xFDch obchodov jedn\xE9ho obchodn\xEDka" };
        }
        if (!proVerified(best, nowSeconds)) {
          if (proTier(best) === "junk") {
            return { order: null, note: "sma\u017Eka nie je v rebr\xED\u010Dku, kop\xEDruje sa len overen\xFD prof\xEDk" };
          }
          return { order: null, note: "30 vzoriek, ale bez overenia stability \u2014 len prof\xEDci id\xFA do paper kop\xEDry" };
        }
        const last = best.last;
        if (last.side !== "buy") {
          return {
            order: null,
            note: "vstup len pri buy prof\xEDka \u2014 predaj sleduje mirror z jeho sell na re\u0165azi"
          };
        }
        const entryPrice = priceOf(last);
        const stopPrice = entryPrice == null ? null : entryPrice * (1e4 - LIMITS.stopBps) / 1e4;
        return {
          order: {
            source: last.address,
            mint: last.mint,
            side: last.side,
            signature: last.signature,
            blockTime: last.blockTime,
            units: LIMITS.paperUnits,
            stakeUsd: LIMITS.paperStakeUsd,
            entryPrice,
            stopPrice
          },
          note: `${last.side} po ${best.classified} \u010Dist\xFDch obchodoch`
        };
      }
      function review(best, nowSeconds) {
        if (!best || best.classified < LIMITS.minTraderSamples) {
          return { veto: true, note: "veto: vzorka pod 30" };
        }
        const last = best.last;
        if (!last || last.side !== "buy" && last.side !== "sell" || !last.mint) {
          return { veto: true, note: "veto: smer nie je jasn\xFD" };
        }
        if (tradeAge(last, nowSeconds) > LIMITS.maxEventAgeSec) {
          return { veto: true, note: "veto: udalos\u0165 je star\u0161ia ako 60 s" };
        }
        if (!proVerified(best, nowSeconds)) {
          const peak = bpsToPct(best.peakRoundBps);
          const avg = bpsToPct(best.avgRoundBps);
          if ((best.peakRoundBps || 0) < LIMITS.minPeakRoundBpsForCopy || (best.avgRoundBps || 0) < LIMITS.minAvgRoundBpsForCopy) {
            return {
              veto: true,
              note: `veto: PnL pod prahom (priemer ${avg == null ? "\u2014" : avg} %, max ${peak == null ? "\u2014" : peak} %, treba ${LIMITS.minAvgRoundBpsForCopy / 100}/${LIMITS.minPeakRoundBpsForCopy / 100} %)`
            };
          }
          return { veto: true, note: "veto: nie je overen\xFD stabiln\xFD prof\xEDk" };
        }
        if (Number.isInteger(last.blockTime) && Number.isInteger(nowSeconds) && nowSeconds < last.blockTime) {
          return { veto: true, note: "veto: \u010Das udalosti je v bud\xFAcnosti" };
        }
        return { veto: false, note: "bez veta" };
      }
      function tradeAge(last, nowSeconds) {
        if (!last || !Number.isInteger(last.blockTime) || !Number.isInteger(nowSeconds)) {
          return Number.POSITIVE_INFINITY;
        }
        return nowSeconds - last.blockTime;
      }
      function govern(order, ledger, nowSeconds, account) {
        if (ledger.halted) {
          return { approved: false, order: null, note: "kill dr\u017E\xED poz\xEDcie" };
        }
        if (!order) {
          return { approved: false, order: null, note: "bez pr\xEDkazu" };
        }
        if (!PUBLIC_ADDRESS.test(String(account || ""))) {
          return { approved: false, order: null, note: "pripoj verejn\xFA adresu" };
        }
        const id = orderId(account, order);
        if (ledger.orders.some((item) => item.id === id)) {
          return { approved: false, order: null, note: "pr\xEDkaz u\u017E je zaznamenan\xFD" };
        }
        if (order.side === "sell" && !matchingPosition(ledger.positions, account, order)) {
          return { approved: false, order: null, note: "bez otvorenej poz\xEDcie" };
        }
        if (order.side === "buy" && ledger.positions.length >= LIMITS.maxOpenPositions) {
          return { approved: false, order: null, note: `${LIMITS.maxOpenPositions} paper poz\xEDci\xED je pln\xFDch` };
        }
        if (order.side === "buy" && paperFreeUsd(ledger) < stakeOf(order, null)) {
          return { approved: false, order: null, note: `vo\u013En\xE9 peniaze nesta\u010Dia na ${LIMITS.paperStakeUsd} USD` };
        }
        const today = ordersOnDay(ledger.orders, utcDay(nowSeconds));
        if (today >= LIMITS.maxOrdersPerDay) {
          return { approved: false, order: null, note: `denn\xFD strop ${LIMITS.maxOrdersPerDay} paper pr\xEDkazov` };
        }
        return { approved: true, order: { ...order, id, account }, note: "paper pr\xEDkaz povolen\xFD" };
      }
      function apply(risk, ledger, nowSeconds) {
        if (!risk.approved || !risk.order) {
          return { ledger, note: risk.note, opened: false };
        }
        const order = { ...risk.order, recordedAt: nowSeconds, mode: "paper" };
        const orders = ledger.orders.concat(order);
        let positions = ledger.positions;
        if (order.side === "buy") {
          positions = positions.concat({
            id: order.id,
            account: order.account,
            source: order.source,
            mint: order.mint,
            units: order.units,
            entryPrice: order.entryPrice,
            stopPrice: order.stopPrice,
            stakeUsd: order.stakeUsd,
            openedAt: nowSeconds,
            entryBlockTime: Number.isInteger(order.blockTime) ? order.blockTime : nowSeconds
          });
        }
        if (order.side === "sell") {
          const index = positions.findIndex((position) => matchingPosition([position], order.account, order));
          if (index >= 0) {
            positions = positions.slice(0, index).concat(positions.slice(index + 1));
          }
        }
        return {
          ledger: { ...ledger, mode: "paper", orders, positions },
          note: `paper ${order.side} zaznamenan\xFD`,
          opened: order.side === "buy"
        };
      }
      function applyMirrorExits(ledger, trades, nowSeconds, account) {
        if (!PUBLIC_ADDRESS.test(String(account || ""))) {
          return { ledger, closed: false };
        }
        let positions = ledger.positions;
        let orders = ledger.orders;
        let closed = false;
        const seenSigs = new Set(orders.map((order) => order.signature).filter(Boolean));
        for (const trade of trades) {
          if (trade.side !== "sell" || typeof trade.mint !== "string" || !trade.mint || typeof trade.address !== "string") {
            continue;
          }
          if (typeof trade.signature === "string" && seenSigs.has(trade.signature)) {
            continue;
          }
          const price = priceOf(trade);
          if (price == null || !Number.isInteger(trade.blockTime)) {
            continue;
          }
          const hitting = positions.filter((position) => position.account === account && position.source === trade.address && position.mint === trade.mint && entryTime(position) != null && trade.blockTime >= entryTime(position));
          if (hitting.length === 0) {
            continue;
          }
          closed = true;
          const ids = new Set(hitting.map((position) => position.id));
          positions = positions.filter((position) => !ids.has(position.id));
          for (const position of hitting) {
            orders = orders.concat({
              id: `mirror:${position.id}:${trade.signature}`,
              account,
              source: trade.address,
              mint: trade.mint,
              side: "sell",
              signature: trade.signature,
              blockTime: trade.blockTime,
              entryPrice: position.entryPrice,
              exitPrice: price,
              units: position.units,
              stakeUsd: position.stakeUsd,
              recordedAt: nowSeconds,
              mode: "paper"
            });
          }
          if (typeof trade.signature === "string") {
            seenSigs.add(trade.signature);
          }
        }
        return { ledger: { ...ledger, positions, orders }, closed };
      }
      function applyStops(ledger, trades, nowSeconds) {
        let positions = ledger.positions;
        let orders = ledger.orders;
        let closed = false;
        for (const trade of trades) {
          const price = priceOf(trade);
          if (price == null || typeof trade.mint !== "string") {
            continue;
          }
          if (trade.side !== "buy" && trade.side !== "sell") {
            continue;
          }
          if (!Number.isInteger(trade.blockTime)) {
            continue;
          }
          const hitting = positions.filter((position) => {
            const entry = entryTime(position);
            return position.mint === trade.mint && position.stopPrice != null && price <= position.stopPrice && entry != null && trade.blockTime >= entry;
          });
          if (hitting.length === 0) {
            continue;
          }
          closed = true;
          const ids = new Set(hitting.map((position) => position.id));
          positions = positions.filter((position) => !ids.has(position.id));
          orders = orders.concat(hitting.map((position) => ({
            id: `stop:${position.id}:${trade.signature}`,
            account: position.account,
            source: position.source,
            mint: position.mint,
            side: "stop",
            signature: trade.signature,
            entryPrice: position.entryPrice,
            exitPrice: price,
            units: position.units,
            recordedAt: nowSeconds,
            mode: "paper"
          })));
        }
        return { ledger: { ...ledger, positions, orders }, closed };
      }
      function entryTime(position) {
        if (Number.isInteger(position.entryBlockTime)) {
          return position.entryBlockTime;
        }
        return Number.isInteger(position.openedAt) ? position.openedAt : null;
      }
      function noticeFor(stopped, mirrored, executed) {
        if (stopped.closed) {
          return "Stop zatvoril paper poz\xEDciu v knihe (cena z re\u0165aze). Na sie\u0165 ni\u010D ne\u0161lo. Telef\xF3n nie je zapojen\xFD.";
        }
        if (mirrored.closed) {
          return "Prof\xEDk predal \u2014 paper mirror zatvoril poz\xEDciu tou istou cenou z tx. Na sie\u0165 ni\u010D ne\u0161lo.";
        }
        if (executed.opened) {
          return `Paper buy ${LIMITS.paperStakeUsd} USD pri vstupnej cene z tx prof\xEDka. Stop ${LIMITS.stopBps / 100} % pod vstupom. Na sie\u0165 ni\u010D ne\u0161lo.`;
        }
        return "Bez nov\xE9ho paper z\xE1pisu. Telef\xF3n nie je zapojen\xFD.";
      }
      function matchingPosition(positions, account, order) {
        return positions.some((position) => position.account === account && position.source === order.source && position.mint === order.mint);
      }
      function orderId(account, order) {
        return `${account}:${order.source}:${order.mint}:${order.side}:${order.signature}`;
      }
      function priceOf(trade) {
        const sol = Number(trade && trade.solLamports);
        const tokens = Number(trade && trade.tokenRaw);
        if (!Number.isFinite(sol) || !Number.isFinite(tokens) || sol <= 0 || tokens <= 0) {
          return null;
        }
        return sol / tokens;
      }
      function summarizePaper(ledger) {
        const source = ledger && typeof ledger === "object" ? ledger : {};
        const orders = Array.isArray(source.orders) ? source.orders : [];
        const open = /* @__PURE__ */ new Map();
        const rounds = [];
        for (const order of orders) {
          if (!order || typeof order !== "object") {
            continue;
          }
          if (order.side === "buy" && order.id) {
            open.set(order.id, order);
            continue;
          }
          if (order.side === "sell") {
            const entry2 = [...open.values()].find((item) => item.account === order.account && item.source === order.source && item.mint === order.mint);
            if (entry2) {
              open.delete(entry2.id);
            }
            const exitPrice2 = finite(order.exitPrice) ?? finite(order.entryPrice);
            rounds.push(closedRound(entry2, order, "sell", exitPrice2));
            continue;
          }
          if (order.side !== "stop" || typeof order.id !== "string" || !order.id.startsWith("stop:")) {
            continue;
          }
          const positionId = order.id.slice("stop:".length, order.id.lastIndexOf(":"));
          const entry = open.get(positionId) || null;
          if (entry) {
            open.delete(positionId);
          }
          const exitPrice = finite(order.exitPrice) ?? finite(entry && entry.stopPrice);
          rounds.push(closedRound(entry, order, "stop", exitPrice));
        }
        for (const position of Array.isArray(source.positions) ? source.positions : []) {
          const stakeUsd = stakeOf(position, null);
          rounds.push({
            id: position.id || "",
            mint: position.mint || "",
            source: position.source || "",
            account: position.account || "",
            entryPrice: finite(position.entryPrice),
            exitPrice: null,
            resultBps: null,
            stakeUsd,
            resultUsd: null,
            state: "otvoren\xFD",
            at: Number.isInteger(position.openedAt) ? position.openedAt : null
          });
        }
        const scored = rounds.filter((round) => round.state !== "otvoren\xFD" && round.resultBps != null);
        const closedRows = rounds.filter((round) => round.state !== "otvoren\xFD");
        return {
          realizedBps: scored.reduce((sum, round) => sum + round.resultBps, 0),
          realizedUsd: Math.round(scored.reduce((sum, round) => sum + round.resultUsd, 0) * 100) / 100,
          profitUsd: money(scored.reduce((sum, round) => sum + (round.resultUsd > 0 ? round.resultUsd : 0), 0)),
          lossUsd: money(scored.reduce((sum, round) => sum + (round.resultUsd < 0 ? round.resultUsd : 0), 0)),
          stakeUsd: LIMITS.paperStakeUsd,
          closed: scored.length,
          wins: scored.filter((round) => round.resultBps > 0).length,
          losses: scored.filter((round) => round.resultBps < 0).length,
          open: Array.isArray(source.positions) ? source.positions.length : 0,
          rounds: closedRows.slice(-12).reverse()
        };
      }
      function closedRound(entry, order, state, exitPrice) {
        const entryPrice = finite(entry && entry.entryPrice) ?? finite(order.entryPrice);
        const result = resultBps(entryPrice, exitPrice);
        const stakeUsd = stakeOf(entry, order);
        return {
          id: order.id || "",
          mint: entry && entry.mint || order.mint || "",
          source: entry && entry.source || order.source || "",
          account: entry && entry.account || order.account || "",
          entryPrice,
          exitPrice,
          resultBps: result,
          stakeUsd,
          resultUsd: result == null ? null : Math.round(result / 1e4 * stakeUsd * 100) / 100,
          state,
          at: Number.isInteger(order.recordedAt) ? order.recordedAt : null
        };
      }
      function paperFreeUsd(ledger) {
        const summary = summarizePaper(ledger);
        const locked = (Array.isArray(ledger.positions) ? ledger.positions : []).reduce((sum, position) => sum + stakeOf(position, null), 0);
        return money(LIMITS.paperBankUsd + summary.realizedUsd - locked);
      }
      function stakeOf(entry, order) {
        const stake = finite(entry && entry.stakeUsd) ?? finite(order && order.stakeUsd) ?? LIMITS.paperStakeUsd;
        return stake > 0 ? stake : LIMITS.paperStakeUsd;
      }
      function finite(value) {
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
      }
      function resultBps(entry, exit) {
        if (entry == null || exit == null || entry <= 0) {
          return null;
        }
        return Math.round((exit - entry) / entry * 1e4);
      }
      function evaluateBook(raw, nowSeconds) {
        const ledger = loadLedger(raw);
        const summary = summarizePaper(ledger);
        const watching = traderLadder(ledger, nowSeconds).map((row) => ({
          ...row,
          verdict: watchVerdict(row)
        }));
        const trades = summary.rounds.map((round) => ({
          id: round.id,
          side: round.state === "otvoren\xFD" ? "buy" : round.state,
          source: round.source,
          mint: round.mint,
          account: round.account,
          stakeUsd: round.stakeUsd,
          entryPrice: round.entryPrice,
          exitPrice: round.exitPrice,
          resultBps: round.resultBps,
          resultUsd: round.resultUsd,
          state: round.state,
          verdict: tradeVerdict(round.state, round.resultUsd)
        }));
        const profitUsd = summary.profitUsd;
        const lossUsd = summary.lossUsd;
        const lockedUsd = money(ledger.positions.reduce((sum, position) => sum + stakeOf(position, null), 0));
        const equityUsd = money(LIMITS.paperBankUsd + summary.realizedUsd);
        const freeUsd = money(equityUsd - lockedUsd);
        return {
          watching,
          trades,
          profitUsd,
          lossUsd,
          netUsd: summary.realizedUsd,
          bankUsd: LIMITS.paperBankUsd,
          equityUsd,
          lockedUsd,
          freeUsd,
          wins: summary.wins,
          losses: summary.losses,
          open: summary.open,
          verdict: deskVerdict(watching, summary, profitUsd, lossUsd)
        };
      }
      function watchVerdict(row) {
        if (row.qualified) {
          return `overen\xFD prof\xEDk, \u010Fal\u0161\xED m\xF4\u017Ee navrhn\xFA\u0165 ${LIMITS.paperStakeUsd} USD`;
        }
        if (row.tier === "pro" && row.classified >= LIMITS.minTraderSamples) {
          return "prof\xEDk m\xE1 30, \u010Fal\u0161\xED \u010Dak\xE1 na \u010Derstv\xFD sign\xE1l";
        }
        if (row.tier === "rising") {
          return "s\u013Eubn\xFD prof\xEDk, \u010Fal\u0161\xED dop\u013A\u0148a vzorku";
        }
        if (row.reason === "hist\xF3ria vy\u010Derpan\xE1 pred 30") {
          return "hist\xF3ria nesta\u010Dila, \u010Fal\u0161\xED ho nekop\xEDruje";
        }
        return "sledujeme len \u010Dist\xFDch, junk je mimo rebr\xED\u010Dka";
      }
      function tradeVerdict(state, resultUsd) {
        if (state === "otvoren\xFD") {
          return "otvoren\xFD, \u010Fal\u0161\xED vyhodnot\xED po uzavret\xED";
        }
        if (resultUsd == null) {
          return "bez ceny, \u010Fal\u0161\xED \u010Dak\xE1 na cenu";
        }
        if (resultUsd > 0) {
          return "zisk, \u010Fal\u0161\xED ho dr\u017E\xED v sledovan\xED";
        }
        if (resultUsd < 0) {
          return "strata, \u010Fal\u0161\xED berie stop ako platn\xFD";
        }
        return "nula, \u010Fal\u0161\xED ho nech\xE1va v rebr\xED\u010Dku";
      }
      function deskVerdict(watched, summary, profitUsd, lossUsd) {
        if (watched.length === 0 && summary.closed === 0 && summary.open === 0) {
          return "Rebr\xED\u010Dek prof\xEDkov je pr\xE1zdny. Junk a sma\u017Eky sa neukazuj\xFA. \u010Eal\u0161\xED \u010Dak\xE1 na stabiln\xE9 d\xE1ta.";
        }
        const lead = watched[0] ? ` Vedie ${watched[0].tier || "watch"} ${watched[0].classified}/${watched[0].need}, ${watched[0].sells || 0} predajov, ${watched[0].uniqueMints || 0} mintov.` : "";
        return `Sledujeme ${walletCountLabel(watched.length)} overen\xFDch alebo s\u013Eubn\xFDch prof\xEDkov.${lead} Zisk ${plainUsd(profitUsd)} USD, strata ${plainUsd(Math.abs(lossUsd))} USD, \u010Dist\xFD ${plainUsd(summary.realizedUsd)} USD. Paper kop\xEDruje len overen\xE9ho prof\xEDka.`;
      }
      function walletCountLabel(count) {
        if (count === 1) {
          return "1 pe\u0148a\u017Eenku";
        }
        if (count >= 2 && count <= 4) {
          return `${count} pe\u0148a\u017Eenky`;
        }
        return `${count} pe\u0148a\u017Eeniek`;
      }
      function money(value) {
        return Math.round(value * 100) / 100;
      }
      function plainUsd(value) {
        const number = Number.isFinite(value) ? value : 0;
        return Number.isInteger(number) ? String(number) : String(Math.round(number * 100) / 100);
      }
      function ordersOnDay(orders, day) {
        return (Array.isArray(orders) ? orders : []).filter((item) => item && item.side !== "stop" && utcDay(item.recordedAt) === day).length;
      }
      function utcDay(seconds) {
        if (!Number.isInteger(seconds)) {
          return "";
        }
        return new Date(seconds * 1e3).toISOString().slice(0, 10);
      }
      module.exports = {
        LIMITS,
        emptyLedger,
        loadLedger,
        rollCredits,
        haltLedger,
        releaseLedger,
        traderLadder,
        rankProWallets,
        proTier,
        proVerified,
        walletHistoryTarget,
        focusAddress,
        readTarget,
        ordersOnDay,
        summarizePaper,
        evaluateBook,
        runCycle,
        walletsFromTrades
      };
    }
  });

  // src/agent-brief.js
  var require_agent_brief = __commonJS({
    "src/agent-brief.js"(exports, module) {
      "use strict";
      var {
        MONTHLY_CREDITS,
        USABLE_MONTHLY_CREDITS,
        CREDIT_RESERVE_RATIO,
        pollCreditsPerRound,
        paceMsBetweenPolls,
        maxPollsPerKeyPerMonth
      } = require_helius_budget();
      var { LIMITS } = require_cycle();
      var SIGNATURE_LIMIT = LIMITS.minTraderSamples;
      var POLL_CREDITS = pollCreditsPerRound(SIGNATURE_LIMIT);
      var PACE_MS_ONE_KEY = paceMsBetweenPolls(1, SIGNATURE_LIMIT);
      var MAX_POLLS_MONTH = maxPollsPerKeyPerMonth(SIGNATURE_LIMIT);
      var HELIUS_BRIEF = Object.freeze({
        monthlyCredits: MONTHLY_CREDITS,
        usableCredits: USABLE_MONTHLY_CREDITS,
        reserveRatio: CREDIT_RESERVE_RATIO,
        creditsPerPoll: POLL_CREDITS,
        pollRpcBreakdown: "1\xD7 getSignaturesForAddress + 30\xD7 getTransaction (1 kredit/volanie)",
        paceSecSingleKey: Math.round(PACE_MS_ONE_KEY / 1e3),
        paceSecTripleKey: Math.round(paceMsBetweenPolls(3, SIGNATURE_LIMIT) / 1e3),
        maxPollsPerKeyPerMonth: MAX_POLLS_MONTH
      });
      function deskRoles() {
        const h = HELIUS_BRIEF;
        const p = LIMITS;
        const creditLine = `${h.usableCredits.toLocaleString("sk-SK")} pou\u017Eite\u013En\xFDch kr/mes (rezerva ${Math.round(h.reserveRatio * 100)} %) \xB7 ${h.creditsPerPoll} kr/kolo \xB7 ~${h.paceSecSingleKey} s pacing (1 k\u013E\xFA\u010D)`;
        return Object.freeze([
          {
            id: "reader",
            name: "\u010C\xEDta\u010D",
            detail: `Helius: ${creditLine}. ${h.pollRpcBreakdown}. V\u017Edy re\xE1lne swapy z mainnet, nie simulovan\xE9 kurzy.`
          },
          {
            id: "analyst",
            name: "Analytik",
            detail: `PnL pe\u0148a\u017Eeniek FIFO (cie\u013E ${p.pnlHistoryMinClassified} swapov). Kop\xEDra len prof\xEDka \u2265${p.minAvgRoundBpsForCopy / 100} % priemer / \u2265${p.minPeakRoundBpsForCopy / 100} % max kolo.`
          },
          {
            id: "skeptic",
            name: "Skeptik",
            detail: `Veto: junk, vzorka <${p.minTraderSamples}, sign\xE1l >${p.maxEventAgeSec} s, PnL pod prahom. Knows budget: ${h.creditsPerPoll} kr/kolo.`
          },
          {
            id: "ceo",
            name: "CEO",
            detail: `Limity fond ${p.paperBankUsd} USD, stake ${p.paperStakeUsd} USD, ${h.maxPollsPerKeyPerMonth} max k\xF4l/mes/k\u013E\xFA\u010D \u2014 nemen\xED sa po\u010Das behu.`
          },
          {
            id: "risk",
            name: "Risk governor",
            detail: `${p.paperBankUsd} USD paper, ${p.paperStakeUsd} USD/kop\xEDra, max ${p.maxOpenPositions} poz\xEDci\xED, ${p.maxOrdersPerDay}/de\u0148, stop ${p.stopBps / 100} %. Vo\u013En\xFD kapit\xE1l pred nov\xFDm buy.`
          },
          {
            id: "executor",
            name: "Executor",
            detail: "Paper buy pri buy sign\xE1le prof\xEDka (cena z tx, stake 100 USD). Paper sell ke\u010F prof\xEDk pred\xE1 (mirror) alebo stop z re\xE1lnej ceny. Na sie\u0165 ni\u010D nejde."
          },
          {
            id: "evaluator",
            name: "Vyhodnotenie",
            detail: "\u010Cist\xFD PnL na\u0161ej knihy vs kapit\xE1l 500 USD \u2014 vstup/v\xFDstup z re\xE1lnych cien v swapoch, nie burza."
          },
          {
            id: "notifier",
            name: "Hl\xE1senie",
            detail: "Stav na desk; kredity Helius v hlavi\u010Dke metrics."
          },
          {
            id: "wallet",
            name: "Phantom",
            detail: "Len verejn\xE1 adresa pre paper knihu. Podpis a live send vypnut\xE9."
          }
        ]);
      }
      module.exports = {
        HELIUS_BRIEF,
        POLL_CREDITS,
        deskRoles
      };
    }
  });

  // src/browser-session.js
  var require_browser_session = __commonJS({
    "src/browser-session.js"(exports, module) {
      "use strict";
      var { PUMP_PROGRAM_ID } = require_config();
      var { discoverRecentWallets } = require_discover();
      var { parseHeliusKey, RPC_KEY } = require_helius_key();
      var { LIMITS, emptyLedger, evaluateBook, haltLedger, loadLedger, ordersOnDay, readTarget, releaseLedger, rollCredits, runCycle, summarizePaper, traderLadder } = require_cycle();
      var {
        USABLE_MONTHLY_CREDITS,
        MONTH_MS,
        pollCreditsPerRound,
        paceMsBetweenPolls,
        maxPollsPerKeyPerMonth,
        MONTHLY_CREDITS
      } = require_helius_budget();
      var POLL_CREDITS = pollCreditsPerRound(LIMITS.minTraderSamples);
      var USABLE_CREDITS = USABLE_MONTHLY_CREDITS;
      var PUBLIC_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
      var PROJECT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      var BOOK_KEY = "elite-desk-book";
      var SECRET_KEY = "elite-desk-secrets";
      var { deskRoles } = require_agent_brief();
      var ROLES = deskRoles();
      function createBrowserDesk(options = {}) {
        const fetchImpl = options.fetch || globalThis.fetch;
        const storage = options.storage || null;
        const onUpdate = options.onUpdate || (() => {
        });
        const auto = options.auto !== false;
        const usable = options.usableCredits ?? USABLE_CREDITS;
        const now = options.now || Date.now;
        const secrets = loadSecrets(storage);
        let keys = secrets.keys;
        let projects = secrets.projects;
        let wallet = secrets.wallet;
        let ledger = loadStored(storage);
        let running = false;
        let timer = null;
        let cursor = 0;
        let generation = 0;
        let last = null;
        let decision = ledger.halted ? "kill dr\u017E\xED poz\xEDcie" : "bez pr\xEDkazu";
        let error = null;
        let used = ledger.credits.used.slice();
        function snapshot() {
          return {
            mode: "paper",
            localLoop: true,
            running,
            keys: keys.map(Boolean),
            projectIds: projects.map(Boolean),
            wallet,
            endpoint: "mainnet.helius-rpc.com",
            last,
            decision,
            halted: ledger.halted,
            error,
            notice: ledger.notice,
            credits: creditRows(),
            limits: LIMITS,
            config: {
              ok: true,
              signatureLimit: LIMITS.minTraderSamples,
              minCleanSample: LIMITS.minTraderSamples,
              programId: PUMP_PROGRAM_ID,
              heliusMonthlyCredits: MONTHLY_CREDITS,
              heliusUsableCredits: USABLE_CREDITS,
              pollCredits: POLL_CREDITS,
              paceMsSingleKey: paceMs(1),
              maxPollsPerKeyPerMonth: maxPollsPerKeyPerMonth(LIMITS.minTraderSamples)
            },
            book: bookOf(ledger),
            roles: ROLES.map((role) => ({
              ...role,
              state: roleState(role.id, running, ledger.halted, wallet),
              detail: roleDetail(role)
            }))
          };
        }
        function connectRpc(body) {
          if (running) {
            error = "Najprv pauza, potom v\xFDmena RPC.";
            throw fail(error, 409);
          }
          const source = body && typeof body === "object" ? body : {};
          const incoming = [1, 2, 3].map((index) => parseHeliusKey(source[`key${index}`]));
          const nextProjects = [1, 2, 3].map((index) => String(source[`project${index}`] || "").trim());
          for (const project of nextProjects) {
            if (project && !PROJECT_UUID.test(project)) {
              error = "ID projektu m\xE1 by\u0165 UUID.";
              throw fail(error, 400);
            }
          }
          keys = incoming.map((key, index) => key || keys[index] || "");
          projects = nextProjects.map((project, index) => project || projects[index] || "");
          if (!keys.some(Boolean)) {
            error = "Ch\xFDba aspo\u0148 jeden Helius k\u013E\xFA\u010D.";
            throw fail(error, 400);
          }
          error = null;
          saveSecrets(storage, { keys, projects, wallet });
          return snapshot();
        }
        function connectWallet(body) {
          if (body && body.disconnect) {
            wallet = null;
          } else {
            const address = readPublicAddress(body && body.address);
            if (!address) {
              error = "Povolen\xE1 je len verejn\xE1 adresa. S\xFAkromn\xFD k\u013E\xFA\u010D sa neprij\xEDma.";
              throw fail(error, 400);
            }
            wallet = address;
          }
          error = null;
          saveSecrets(storage, { keys, projects, wallet });
          return snapshot();
        }
        function roleDetail(role) {
          if (role.id === "wallet" && wallet) {
            return `${shortId(wallet)} \xB7 verejn\xE1 adresa, s\xFAkromn\xFD k\u013E\xFA\u010D sa neuklad\xE1`;
          }
          if (role.id === "notifier") {
            return ledger.notice;
          }
          return role.detail;
        }
        function creditRows() {
          return [0, 1, 2].map((index) => ({
            slot: index + 1,
            present: Boolean(keys[index]),
            remaining: keys[index] ? Math.max(0, usable - used[index]) : null
          }));
        }
        function remember(slot, calls) {
          const next = used.slice();
          next[slot] += calls;
          used = next;
          ledger = {
            ...ledger,
            credits: { ...ledger.credits, used: next }
          };
          store(storage, ledger);
        }
        async function tick(token = generation) {
          if (token !== generation) {
            return null;
          }
          ledger = { ...ledger, credits: rollCredits(ledger.credits, now(), MONTH_MS) };
          used = ledger.credits.used.slice();
          const tried = /* @__PURE__ */ new Set();
          let limited = false;
          while (tried.size < 3) {
            if (token !== generation) {
              return null;
            }
            const slot = pickSlot(tried);
            if (slot < 0) {
              break;
            }
            tried.add(slot);
            let calls = 0;
            try {
              const target = readTarget(ledger, Math.floor(now() / 1e3), wallet, PUMP_PROGRAM_ID);
              if (!target) {
                decision = ledger.halted ? "kill dr\u017E\xED poz\xEDcie" : "pripoj verejn\xFA adresu";
                error = null;
                store(storage, ledger);
                return snapshot();
              }
              const result = await discoverRecentWallets({
                rpcUrl: `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(keys[slot])}`,
                timeoutMs: 2e4,
                maxRetries: 0,
                retryBaseMs: 0,
                signatureLimit: 30,
                minCleanSample: 30,
                programId: PUMP_PROGRAM_ID
              }, {
                fetch: async (url, init) => {
                  calls += 1;
                  const response = await fetchImpl(url, init);
                  if (response && response.status === 429) {
                    const error2 = new Error("rpc http 429");
                    error2.statusCode = 429;
                    throw error2;
                  }
                  return response;
                },
                limit: 30,
                budget: POLL_CREDITS,
                address: target.address,
                seen: target.seen,
                before: target.before || void 0,
                tipOnly: target.tip === true
              });
              remember(slot, calls);
              if (token !== generation) {
                return null;
              }
              const cycle = runCycle(ledger, result, Math.floor(now() / 1e3), wallet);
              ledger = { ...cycle.ledger, credits: ledger.credits };
              decision = cycle.decision;
              last = {
                sample: result.sample,
                walletCount: Array.isArray(result.wallets) ? result.wallets.length : 0,
                fetchedSignatures: result.fetchedSignatures,
                creditsRemaining: usable - used[slot],
                focus: target.address === PUMP_PROGRAM_ID ? "program" : "pe\u0148a\u017Eenka"
              };
              error = null;
              store(storage, ledger);
              return snapshot();
            } catch (caught) {
              remember(slot, calls || 1);
              if (token !== generation) {
                return null;
              }
              if (caught && (caught.statusCode === 429 || String(caught.message || "").includes("429"))) {
                limited = true;
                continue;
              }
              throw caught;
            }
          }
          if (token !== generation) {
            return null;
          }
          if (!keys.some(Boolean)) {
            running = false;
            error = "Ch\xFDba aspo\u0148 jeden Helius k\u013E\xFA\u010D.";
          } else if (readySlots(/* @__PURE__ */ new Set()).length === 0) {
            running = false;
            error = "Mesa\u010Dn\xFD strop k\u013E\xFA\u010Dov je pln\xFD.";
          } else if (limited) {
            error = "Helius obmedzil tempo. \u010Eal\u0161\xED k\u013E\xFA\u010D pr\xEDde v \u010Fal\u0161om kole.";
          }
          store(storage, ledger);
          return snapshot();
        }
        function readySlots(skip) {
          return keys.map((key, index) => key && !skip.has(index) && used[index] + POLL_CREDITS <= usable ? index : -1).filter((index) => index >= 0);
        }
        function pickSlot(skip = /* @__PURE__ */ new Set()) {
          const ready = readySlots(skip);
          if (ready.length === 0) {
            return -1;
          }
          const slot = ready[cursor % ready.length];
          cursor += 1;
          return slot;
        }
        function start() {
          if (running) {
            return snapshot();
          }
          if (!keys.some(Boolean)) {
            error = "RPC nie je pripojen\xE9. Vlo\u017E Helius k\u013E\xFA\u010D v kroku 1.";
            throw fail(error, 409);
          }
          generation += 1;
          running = true;
          error = null;
          if (auto) {
            schedule(0, generation);
          }
          return snapshot();
        }
        function schedule(delay, token) {
          if (timer) {
            clearTimeout(timer);
          }
          timer = setTimeout(async () => {
            if (token !== generation || !running) {
              return;
            }
            try {
              const next = await tick(token);
              if (next && token === generation) {
                onUpdate(next);
              }
            } catch (caught) {
              if (token !== generation) {
                return;
              }
              running = false;
              error = publicRpcError(caught);
              onUpdate(snapshot());
              return;
            }
            if (token === generation && running) {
              schedule(paceMs(Math.max(1, readySlots(/* @__PURE__ */ new Set()).length)), token);
            }
          }, delay);
        }
        function halt() {
          generation += 1;
          running = false;
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          if (error === "Najprv pauza, potom v\xFDmena RPC.") {
            error = null;
          }
          return snapshot();
        }
        function kill() {
          halt();
          ledger = haltLedger(ledger);
          decision = "kill dr\u017E\xED poz\xEDcie";
          store(storage, ledger);
          return snapshot();
        }
        function release() {
          ledger = releaseLedger(ledger);
          decision = "kill uvo\u013Enen\xFD, poz\xEDcie ost\xE1vaj\xFA";
          store(storage, ledger);
          return snapshot();
        }
        async function handle(path, body) {
          if (path === "/api/rpc") return connectRpc(body);
          if (path === "/api/wallet") return connectWallet(body);
          if (path === "/api/start") return start();
          if (path === "/api/stop") return halt();
          if (path === "/api/kill") return kill();
          if (path === "/api/release") return release();
          throw fail("nezn\xE1ma po\u017Eiadavka", 404);
        }
        return { snapshot, connectRpc, connectWallet, tick, start, halt, kill, release, handle };
      }
      function secretsForProcess(stored, server) {
        const serverKeys = server && Array.isArray(server.keys) ? server.keys : [];
        if (serverKeys.some(Boolean) || !stored || typeof stored !== "object") {
          return null;
        }
        const keys = [0, 1, 2].map((index) => {
          const value = Array.isArray(stored.keys) ? String(stored.keys[index] || "") : "";
          return RPC_KEY.test(value) ? value : "";
        });
        if (!keys.some(Boolean)) {
          return null;
        }
        const projects = [0, 1, 2].map((index) => {
          const value = Array.isArray(stored.projects) ? String(stored.projects[index] || "") : "";
          return PROJECT_UUID.test(value) ? value : "";
        });
        const wallet = readPublicAddress(stored.wallet);
        return {
          key1: keys[0],
          key2: keys[1],
          key3: keys[2],
          project1: projects[0],
          project2: projects[1],
          project3: projects[2],
          wallet: wallet || null
        };
      }
      function tabHoldsDesk(snapshot) {
        if (!snapshot) {
          return false;
        }
        if (snapshot.running || snapshot.halted) {
          return true;
        }
        const book = snapshot.book || {};
        return (book.openPositions || 0) + (book.ordersTotal || 0) + (book.trades || 0) > 0;
      }
      function paceMs(keyCount) {
        return paceMsBetweenPolls(keyCount, LIMITS.minTraderSamples);
      }
      function readPublicAddress(value) {
        const text = String(value || "").replace(/\s+/g, "");
        return PUBLIC_ADDRESS.test(text) ? text : "";
      }
      function loadSecrets(storage) {
        const empty = { keys: ["", "", ""], projects: ["", "", ""], wallet: null };
        if (!storage) {
          return empty;
        }
        try {
          const raw = JSON.parse(storage.getItem(SECRET_KEY) || "null");
          if (!raw || typeof raw !== "object") {
            return empty;
          }
          const keys = [0, 1, 2].map((index) => {
            const value = Array.isArray(raw.keys) ? String(raw.keys[index] || "") : "";
            return RPC_KEY.test(value) ? value : "";
          });
          const projects = [0, 1, 2].map((index) => {
            const value = Array.isArray(raw.projects) ? String(raw.projects[index] || "") : "";
            return PROJECT_UUID.test(value) ? value : "";
          });
          const wallet = readPublicAddress(raw.wallet);
          return { keys, projects, wallet: wallet || null };
        } catch {
          return empty;
        }
      }
      function saveSecrets(storage, secrets) {
        if (!storage) {
          return;
        }
        storage.setItem(SECRET_KEY, JSON.stringify({
          keys: secrets.keys,
          projects: secrets.projects,
          wallet: secrets.wallet
        }));
      }
      function loadStored(storage) {
        if (!storage) {
          return emptyLedger();
        }
        try {
          return loadLedger(JSON.parse(storage.getItem(BOOK_KEY) || "null"));
        } catch {
          return emptyLedger();
        }
      }
      function store(storage, ledger) {
        if (!storage) {
          return;
        }
        const copy = {
          version: 1,
          mode: "paper",
          halted: ledger.halted,
          wallets: ledger.wallets,
          orders: ledger.orders,
          positions: ledger.positions,
          credits: ledger.credits,
          programSeen: ledger.programSeen,
          notice: ledger.notice
        };
        storage.setItem(BOOK_KEY, JSON.stringify(copy));
      }
      function bookOf(ledger) {
        const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
        return {
          halted: ledger.halted,
          openPositions: ledger.positions.length,
          ordersToday: ordersOnDay(ledger.orders, day),
          ordersTotal: ledger.orders.length,
          trades: Object.values(ledger.wallets).reduce((sum, row) => sum + row.classified, 0),
          positions: ledger.positions.slice(-5).map((position) => ({
            wallet: shortId(position.account || position.wallet),
            account: shortId(position.account),
            source: shortId(position.source),
            mint: shortId(position.mint),
            units: position.units,
            stakeUsd: position.stakeUsd == null ? LIMITS.paperStakeUsd : position.stakeUsd,
            stop: position.stopPrice == null ? null : position.stopPrice
          })),
          recentOrders: ledger.orders.slice(-5).map((order) => ({
            side: order.side,
            wallet: shortId(order.account || order.wallet),
            source: shortId(order.source),
            mint: shortId(order.mint)
          })),
          ladder: traderLadder(ledger, Math.floor(Date.now() / 1e3)).map((row) => ({
            address: shortId(row.address),
            classified: row.classified,
            need: row.need,
            side: row.side,
            mint: shortId(row.mint),
            rank: row.rank,
            ageSec: row.ageSec,
            tier: row.tier,
            buys: row.buys,
            sells: row.sells,
            uniqueMints: row.uniqueMints,
            qualified: row.qualified,
            stakeUsd: row.stakeUsd,
            reason: row.reason,
            lastSignature: shortId(row.lastSignature),
            closedPairs: row.closedPairs,
            pnlPct: row.pnlPct,
            peakPnlPct: row.peakPnlPct
          })),
          summary: summarizePaper(ledger),
          review: publicReview(evaluateBook(ledger, Math.floor(Date.now() / 1e3)))
        };
      }
      function publicReview(review) {
        return {
          verdict: review.verdict,
          profitUsd: review.profitUsd,
          lossUsd: review.lossUsd,
          netUsd: review.netUsd,
          wins: review.wins,
          losses: review.losses,
          open: review.open,
          bankUsd: review.bankUsd,
          equityUsd: review.equityUsd,
          lockedUsd: review.lockedUsd,
          freeUsd: review.freeUsd,
          watching: review.watching.map((row) => ({
            rank: row.rank,
            address: shortId(row.address),
            classified: row.classified,
            need: row.need,
            side: row.side,
            mint: shortId(row.mint),
            lastSignature: shortId(row.lastSignature),
            stakeUsd: row.stakeUsd,
            tier: row.tier,
            buys: row.buys,
            sells: row.sells,
            uniqueMints: row.uniqueMints,
            qualified: row.qualified,
            closedPairs: row.closedPairs,
            pnlPct: row.pnlPct,
            peakPnlPct: row.peakPnlPct,
            verdict: row.verdict
          })),
          trades: review.trades.map((trade) => ({
            side: trade.side,
            state: trade.state,
            source: shortId(trade.source),
            mint: shortId(trade.mint),
            stakeUsd: trade.stakeUsd,
            entryPrice: trade.entryPrice,
            exitPrice: trade.exitPrice,
            resultBps: trade.resultBps,
            resultUsd: trade.resultUsd,
            verdict: trade.verdict
          }))
        };
      }
      function roleState(id, running, halted, wallet) {
        if (id === "wallet") {
          return wallet ? "pripojen\xE1" : "nepripojen\xE1";
        }
        if (halted && id === "executor") {
          return "dr\u017E\xED poz\xEDcie";
        }
        return running ? "be\u017E\xED" : "pripraven\xFD";
      }
      function shortId(value) {
        const text = String(value || "");
        if (text.length <= 12) {
          return text;
        }
        return `${text.slice(0, 4)}\u2026${text.slice(-4)}`;
      }
      function redact(value) {
        return String(value).replace(/api-key=[^&\s'"]+/gi, "api-key=redacted");
      }
      function publicRpcError(caught) {
        const message = redact(caught && caught.message ? caught.message : "");
        if (message.includes("401") || message.includes("403")) {
          return "Helius k\u013E\xFA\u010D bol odmietnut\xFD.";
        }
        return message || "\u010D\xEDtanie zlyhalo";
      }
      function fail(message, statusCode) {
        const error = new Error(message);
        error.statusCode = statusCode;
        return error;
      }
      module.exports = {
        createBrowserDesk,
        paceMs,
        secretsForProcess,
        tabHoldsDesk
      };
    }
  });

  // scripts/engine-entry.js
  var require_engine_entry = __commonJS({
    "scripts/engine-entry.js"(exports, module) {
      var { createBrowserDesk, paceMs, secretsForProcess, tabHoldsDesk } = require_browser_session();
      module.exports = {
        createBrowserDesk,
        paceMs,
        secretsForProcess,
        tabHoldsDesk
      };
    }
  });
  return require_engine_entry();
})();
