'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { ALLOWED_METHODS } = require('../src/rpc');
const { loadLedger } = require('../src/paper/cycle');
const { createBrowserDesk } = require('../src/browser-session');

test('reality: paper mode cannot become live in the ledger', () => {
  const ledger = loadLedger({ version: 1, mode: 'live', trades: [], orders: [], positions: [] });
  assert.equal(ledger.mode, 'paper');
});

test('reality: rpc allowlist excludes on-chain sends', () => {
  assert.equal(ALLOWED_METHODS.has('sendTransaction'), false);
});

test('reality: browser desk marks in-tab loop and paper config', () => {
  const desk = createBrowserDesk({ auto: false });
  const snap = desk.snapshot();
  assert.equal(snap.mode, 'paper');
  assert.equal(snap.localLoop, true);
  assert.equal(snap.config.ok, true);
  assert.match(String(snap.config.programId), /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
});

test('reality: bundled engine matches src exports', () => {
  const enginePath = path.join(__dirname, '..', 'desk', 'engine.js');
  const text = fs.readFileSync(enginePath, 'utf8');
  assert.match(text, /createBrowserDesk/);
  assert.match(text, /tabHoldsDesk/);
  assert.match(text, /proVerified/);
  assert.match(text, /junkMinBuysNoSell/);
  assert.match(text, /rankProWallets/);
  assert.equal(text.includes('sendTransaction'), false);
});