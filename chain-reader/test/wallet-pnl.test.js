'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { emptyLedger, rankProWallets, runCycle, walletsFromTrades } = require('../src/paper/cycle');

const NOW = Math.floor(Date.now() / 1000);
const MINT = 'Mint111111111111111111111111111111111111111';

test('wallet PnL ranks a 1000% round above a flat trader', () => {
  const whale = [
    { signature: 'w-b1', address: 'Whale', side: 'buy', mint: MINT, blockTime: NOW, solLamports: 1_000_000, tokenRaw: '1000000' },
    { signature: 'w-s1', address: 'Whale', side: 'sell', mint: MINT, blockTime: NOW, solLamports: 11_000_000, tokenRaw: '1000000' },
    { signature: 'w-b2', address: 'Whale', side: 'buy', mint: MINT, blockTime: NOW, solLamports: 1_000_000, tokenRaw: '1000000' },
    { signature: 'w-s2', address: 'Whale', side: 'sell', mint: MINT, blockTime: NOW, solLamports: 11_000_000, tokenRaw: '1000000' },
    { signature: 'w-b3', address: 'Whale', side: 'buy', mint: MINT, blockTime: NOW, solLamports: 1_000_000, tokenRaw: '1000000' },
    { signature: 'w-s3', address: 'Whale', side: 'sell', mint: MINT, blockTime: NOW, solLamports: 11_000_000, tokenRaw: '1000000' },
  ];
  const flat = Array.from({ length: 30 }, (_x, index) => ({
    signature: `f-${index}`,
    address: 'Flat',
    side: index % 2 ? 'sell' : 'buy',
    mint: MINT,
    blockTime: NOW,
    solLamports: 1_000_000,
    tokenRaw: '1000000',
  }));
  const wallets = walletsFromTrades(whale.concat(flat));
  const whaleRow = wallets.Whale;
  assert.equal(whaleRow.closedPairs, 3);
  assert.equal(whaleRow.peakRoundBps, 100_000);
  const ranked = rankProWallets(wallets);
  const whaleRank = ranked.find((row) => row.address === 'Whale');
  const flatRank = ranked.find((row) => row.address === 'Flat');
  assert.ok(whaleRank);
  assert.ok(flatRank);
  assert.ok((whaleRank.avgRoundBps || 0) > (flatRank.avgRoundBps || 0));
  assert.equal(whaleRank.peakRoundBps, 100_000);
});

test('pipeline cycle keeps wallet PnL on ledger row', () => {
  const { ledger } = runCycle(emptyLedger(), {
    trades: Array.from({ length: 30 }, (_x, index) => {
      const mint = MINT;
      const isSell = index > 0 && index % 5 === 4;
      return {
        signature: `pnl-${index}`,
        address: 'WalletA',
        side: index === 29 ? 'buy' : (index > 0 && index < 29 && index % 5 === 4 ? 'sell' : 'buy'),
        mint,
        blockTime: NOW,
        solLamports: isSell ? 2_000_000 : 1_000_000,
        tokenRaw: '1000000',
      };
    }),
  }, NOW, 'So11111111111111111111111111111111111111112');
  const row = ledger.wallets.WalletA;
  assert.ok((row.closedPairs || 0) >= 3);
  assert.ok((row.avgRoundBps || 0) > 0);
});