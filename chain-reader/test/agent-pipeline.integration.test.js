'use strict';

/**
 * Kompletný reťazec: čítač → PnL → rebríček → skeptik → risk → paper → desk API.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createBrowserDesk } = require('../src/browser-session');
const {
  LIMITS,
  emptyLedger,
  focusAddress,
  proVerified,
  runCycle,
  traderLadder,
  walletHistoryTarget,
} = require('../src/paper/cycle');
const { createDesk, createServer } = require('../src/serve');

const NOW = Math.floor(Date.now() / 1000);
const MINT = 'Mint111111111111111111111111111111111111111';
const OUR = 'So11111111111111111111111111111111111111112';

function proTrades(count, blockTime = NOW) {
  return Array.from({ length: count }, (_x, index) => {
    const mints = [MINT, 'MintB111111111111111111111111111111111111', 'MintC111111111111111111111111111111111111'];
    const mint = mints[Math.floor(index / 5) % mints.length];
    const isSell = index > 0 && index < count - 1 && index % 5 === 4;
    return {
      signature: `int-${count}-${index}`,
      address: 'WalletA',
      side: index === count - 1 ? 'buy' : (isSell ? 'sell' : 'buy'),
      mint,
      blockTime,
      solLamports: isSell ? 2_000_000 : 1_000_000,
      tokenRaw: '1000000',
    };
  });
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

test('integration: po 30 swapoch ešte dopĺňame históriu do 90', () => {
  const ledger = runCycle(emptyLedger(), { trades: proTrades(30) }, NOW, OUR).ledger;
  const row = ledger.wallets.WalletA;
  const focus = focusAddress(ledger, NOW);
  assert.equal(row.classified, 30);
  assert.equal(walletHistoryTarget(row), LIMITS.pnlHistoryMinClassified);
  assert.equal(focus.address, 'WalletA');
  assert.equal(focus.tip, false);
  assert.ok(focus.before != null || row.cursor != null || row.seen.length > 0);
});

test('integration: po 90 swapoch čítač profíka na PnL už nemusí hlbšie', () => {
  const ledger = runCycle(emptyLedger(), { trades: proTrades(90) }, NOW, OUR).ledger;
  assert.equal(ledger.wallets.WalletA.classified, 90);
  const focus = focusAddress(ledger, NOW);
  assert.equal(focus, null);
});

test('integration: slabý PnL nedostane paper kopíru', () => {
  const flat = Array.from({ length: 35 }, (_x, index) => ({
    signature: `flat-${index}`,
    address: 'FlatPro',
    side: index % 2 ? 'sell' : 'buy',
    mint: MINT,
    blockTime: NOW,
    solLamports: 1_000_000,
    tokenRaw: '1000000',
  }));
  flat.push({
    signature: 'flat-last-buy',
    address: 'FlatPro',
    side: 'buy',
    mint: MINT,
    blockTime: NOW,
    solLamports: 1_000_000,
    tokenRaw: '1000000',
  });
  const result = runCycle(emptyLedger(), { trades: flat }, NOW, OUR);
  assert.equal(result.ledger.orders.length, 0);
  assert.match(result.events.find((e) => e.role === 'skeptic').note, /PnL|profík/);
});

test('integration: silný PnL prejde celým agent pipeline do paper order', () => {
  const result = runCycle(emptyLedger(), { trades: proTrades(30) }, NOW, OUR);
  const row = { address: 'WalletA', ...result.ledger.wallets.WalletA };
  assert.equal(proVerified(row, NOW), true);
  assert.equal(result.ledger.orders.length, 1);
  assert.equal(result.ledger.orders[0].stakeUsd, LIMITS.paperStakeUsd);
  const ladder = traderLadder(result.ledger, NOW);
  assert.equal(ladder[0].qualified, true);
  assert.ok((ladder[0].peakRoundBps || 0) >= LIMITS.minPeakRoundBpsForCopy);
});

test('integration: desk book + limits + API status držia PnL prahy', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'elite-agent-int-'));
  const cycle = runCycle(emptyLedger(), { trades: proTrades(30) }, NOW, OUR);
  fs.writeFileSync(path.join(directory, 'paper.json'), JSON.stringify(cycle.ledger));
  const desk = createDesk({
    env: {},
    paperPath: path.join(directory, 'paper.json'),
    secretPath: path.join(directory, 'rpc.json'),
  });
  const snap = desk.snapshot();
  assert.equal(snap.limits.pnlHistoryMinClassified, 90);
  assert.equal(snap.limits.minPeakRoundBpsForCopy, 3000);
  assert.equal(snap.book.ladder[0].qualified, true);
  const server = createServer(desk);
  const port = await listen(server);
  try {
    const body = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
    assert.equal(body.limits.pnlHistoryMinClassified, 90);
    assert.ok(body.book.ladder[0].pnlPct >= 5);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('integration: browser engine snapshot zdieľa rovnaké limity a rebríček', () => {
  const memory = new Map();
  const storage = {
    getItem: (key) => memory.get(key) || null,
    setItem: (key, value) => memory.set(key, value),
  };
  const cycle = runCycle(emptyLedger(), { trades: proTrades(30) }, NOW, OUR);
  memory.set('elite-desk-book', JSON.stringify(cycle.ledger));
  const desk = createBrowserDesk({ auto: false, storage, now: () => NOW * 1000 });
  const snap = desk.snapshot();
  assert.equal(snap.limits.pnlHistoryMinClassified, 90);
  const row = snap.book.ladder[0] || snap.book.review.watching[0];
  assert.ok(row);
  assert.equal(row.qualified, true);
  assert.ok(snap.limits.minAvgRoundBpsForCopy === 500);
});