'use strict';

/**
 * Zatvorenie reťazca profík rebríček: cycle → evaluateBook → serve/browser snapshot → UI polia.
 * Každý test má vlastný krok; spolu sú „end-to-end“ cez vrstvy, nie cez live Helius.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createBrowserDesk } = require('../src/browser-session');
const {
  emptyLedger,
  evaluateBook,
  proTier,
  proVerified,
  rankProWallets,
  runCycle,
  traderLadder,
} = require('../src/paper/cycle');
const { createDesk, createServer } = require('../src/serve');

/** Sviežy čas — bookOf/serve používajú reálny Date.now(), nie fixture NOW. */
const NOW = Math.floor(Date.now() / 1000);
const MINT = 'Mint111111111111111111111111111111111111111';
const OUR = 'So11111111111111111111111111111111111111112';

function proTrades(count = 30, address = 'WalletA', blockTime = NOW) {
  const mints = [
    MINT,
    'MintB111111111111111111111111111111111111',
    'MintC111111111111111111111111111111111111',
  ];
  return Array.from({ length: count }, (_item, index) => {
    const mint = mints[Math.floor(index / 5) % mints.length];
    const isSell = index > 0 && index < count - 1 && index % 5 === 4;
    return {
      signature: `pro-${index}`,
      address,
      side: index === count - 1 ? 'buy' : (isSell ? 'sell' : 'buy'),
      mint,
      blockTime,
      solLamports: isSell ? 2_000_000 : 1_000_000,
      tokenRaw: '1000000',
    };
  });
}

function sprayTrades(count = 20) {
  return Array.from({ length: count }, (_item, index) => ({
    signature: `spray-${index}`,
    address: 'Sprayer',
    side: 'buy',
    mint: `Mint${String(index).padStart(40, '0')}`,
    blockTime: NOW,
    solLamports: 1_000_000,
    tokenRaw: '1000000',
  }));
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve(server.address().port);
    });
  });
}

test('pipeline: proTrades naplní štatistiky, tier pro a verified', () => {
  const { ledger } = runCycle(emptyLedger(), { trades: proTrades(30) }, NOW, OUR);
  const row = ledger.wallets.WalletA;
  assert.equal(row.buys >= 10, true);
  assert.equal(row.sells >= 5, true);
  const ladderRow = { address: 'WalletA', ...row, last: row.last };
  assert.equal(proTier(ladderRow), 'pro');
  assert.equal(proVerified(ladderRow, NOW), true);
});

test('pipeline: ladder, evaluateBook a paper buy sú z jedného runCycle', () => {
  const cycle = runCycle(emptyLedger(), { trades: proTrades(30) }, NOW, OUR);
  const ladder = traderLadder(cycle.ledger, NOW);
  assert.equal(ladder.length, 1);
  assert.equal(ladder[0].tier, 'pro');
  assert.equal(ladder[0].qualified, true);
  const review = evaluateBook(cycle.ledger, NOW);
  assert.equal(review.watching[0].tier, 'pro');
  assert.equal(review.watching[0].qualified, true);
  assert.match(review.watching[0].verdict, /overený profík/);
  assert.equal(cycle.ledger.orders.length, 1);
  assert.equal(cycle.ledger.orders[0].stakeUsd, 100);
});

test('pipeline: junk a spray nie sú v rankProWallets ani v desk book', () => {
  const junk = runCycle(emptyLedger(), {
    trades: Array.from({ length: 30 }, (_i, index) => ({
      signature: `j-${index}`,
      address: 'JunkOnly',
      side: 'buy',
      mint: MINT,
      blockTime: NOW,
      solLamports: 1_000_000,
      tokenRaw: '1000000',
    })),
  }, NOW, OUR);
  assert.equal(rankProWallets(junk.ledger.wallets).some((row) => row.address === 'JunkOnly'), false);
  assert.equal(traderLadder(junk.ledger, NOW).length, 0);

  const spray = runCycle(emptyLedger(), { trades: sprayTrades(20) }, NOW, OUR);
  assert.equal(proTier({ address: 'Sprayer', ...spray.ledger.wallets.Sprayer, last: spray.ledger.wallets.Sprayer.last }), 'junk');
});

test('pipeline: lokálny createDesk snapshot neskracuje tier ani qualified', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-pro-'));
  const paperPath = path.join(directory, 'paper.json');
  const cycle = runCycle(emptyLedger(), { trades: proTrades(30) }, NOW, OUR);
  fs.writeFileSync(paperPath, JSON.stringify(cycle.ledger));
  const desk = createDesk({
    env: {},
    paperPath,
    secretPath: path.join(directory, 'rpc.json'),
  });
  const row = desk.snapshot().book.review.watching[0];
  assert.equal(row.tier, 'pro');
  assert.equal(row.qualified, true);
  assert.equal(typeof row.buys, 'number');
  assert.equal(typeof row.sells, 'number');
  const ladder = desk.snapshot().book.ladder[0];
  assert.equal(ladder.tier, 'pro');
  assert.equal(ladder.qualified, true);
});

test('pipeline: browser desk z rovnakej knihy vracia rovnaké polia', () => {
  const memory = new Map();
  const storage = {
    getItem: (key) => memory.get(key) || null,
    setItem: (key, value) => memory.set(key, value),
  };
  const cycle = runCycle(emptyLedger(), { trades: proTrades(30) }, NOW, OUR);
  memory.set('elite-desk-book', JSON.stringify(cycle.ledger));
  const desk = createBrowserDesk({ auto: false, storage, now: () => NOW * 1000 });
  desk.connectWallet({ address: OUR });
  const row = desk.snapshot().book.review.watching[0];
  assert.equal(row.tier, 'pro');
  assert.equal(row.qualified, true);
});

test('pipeline: GET /api/status neskracuje profík metadata', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-pro-api-'));
  const paperPath = path.join(directory, 'paper.json');
  const cycle = runCycle(emptyLedger(), { trades: proTrades(30) }, NOW, OUR);
  fs.writeFileSync(paperPath, JSON.stringify(cycle.ledger));
  const desk = createDesk({
    env: {},
    paperPath,
    secretPath: path.join(directory, 'rpc.json'),
  });
  const server = createServer(desk);
  const port = await listen(server);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/status`);
    const body = await response.json();
    assert.equal(response.status, 200);
    const row = body.book.review.watching[0];
    assert.equal(row.tier, 'pro');
    assert.equal(row.qualified, true);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});