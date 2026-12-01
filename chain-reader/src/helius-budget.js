'use strict';

/** Helius Developer plan — 1M credits / 30d cycle (see helius.dev billing docs). */
const MONTHLY_CREDITS = 1_000_000;
const CREDIT_RESERVE_RATIO = 0.05;
const USABLE_MONTHLY_CREDITS = Math.floor(MONTHLY_CREDITS * (1 - CREDIT_RESERVE_RATIO));
const CYCLE_DAYS = 30;
const MONTH_MS = CYCLE_DAYS * 24 * 60 * 60 * 1000;

const PER_SIGNATURE_ROUND = 1;
const PER_TRANSACTION = 1;

function pollCreditsPerRound(signatureLimit = 30) {
  const limit = Number.isInteger(signatureLimit) && signatureLimit > 0 ? signatureLimit : 30;
  return PER_SIGNATURE_ROUND + limit * PER_TRANSACTION;
}

/** Even spacing so one key survives the month at USABLE_MONTHLY_CREDITS (5 % rezerva). */
function paceMsBetweenPolls(keyCount = 1, signatureLimit = 30) {
  const poll = pollCreditsPerRound(signatureLimit);
  const perKey = Math.ceil((poll * MONTH_MS) / USABLE_MONTHLY_CREDITS);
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
  maxPollsPerKeyPerMonth,
};