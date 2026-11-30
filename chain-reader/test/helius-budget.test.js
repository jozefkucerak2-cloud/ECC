'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { parseHeliusKey } = require('../src/helius-key');
const {
  MONTHLY_CREDITS,
  USABLE_MONTHLY_CREDITS,
  pollCreditsPerRound,
  paceMsBetweenPolls,
  maxPollsPerKeyPerMonth,
} = require('../src/helius-budget');
const { paceMs } = require('../src/browser-session');

test('helius budget: one million credits with five percent reserve', () => {
  assert.equal(MONTHLY_CREDITS, 1_000_000);
  assert.equal(USABLE_MONTHLY_CREDITS, 950_000);
  assert.equal(pollCreditsPerRound(30), 31);
  assert.equal(maxPollsPerKeyPerMonth(30), 30_645);
});

test('helius budget: pacing matches browser desk', () => {
  assert.equal(paceMsBetweenPolls(1, 30), paceMs(1));
  assert.equal(paceMsBetweenPolls(3, 30), paceMs(3));
});

test('helius key: wss url is accepted and RPC stays https', () => {
  const key = 'abcdefgh-ijkl-mnop-qrst-uvwxyz12ab';
  assert.equal(
    parseHeliusKey(`wss://mainnet.helius-rpc.com/?api-key=${key}`),
    key,
  );
  assert.equal(
    parseHeliusKey(`https://mainnet.helius-rpc.com/?api-key=${key}`),
    key,
  );
});

test('helius keys from env accept full rpc url', () => {
  const { loadHeliusKeys } = require('../src/helius');
  const key = 'helius-key-aaaa';
  const keys = loadHeliusKeys({
    HELIUS_API_KEY_1: `wss://mainnet.helius-rpc.com/?api-key=${key}`,
  });
  assert.deepEqual(keys, [key]);
});