'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { HELIUS_BRIEF, POLL_CREDITS, deskRoles } = require('../src/agent-brief');
const { LIMITS } = require('../src/paper/cycle');

test('agents share one Helius budget brief', () => {
  assert.equal(HELIUS_BRIEF.creditsPerPoll, POLL_CREDITS);
  assert.equal(POLL_CREDITS, 31);
  assert.equal(HELIUS_BRIEF.usableCredits, 950_000);
  const roles = deskRoles();
  assert.equal(roles.length, 9);
  const reader = roles.find((role) => role.id === 'reader');
  const executor = roles.find((role) => role.id === 'executor');
  assert.match(reader.detail, /31/);
  assert.match(executor.detail, /mirror/);
  assert.match(executor.detail, /stake 100 USD/);
});