'use strict';

const {
  MONTHLY_CREDITS,
  USABLE_MONTHLY_CREDITS,
  CREDIT_RESERVE_RATIO,
  pollCreditsPerRound,
  paceMsBetweenPolls,
  maxPollsPerKeyPerMonth,
} = require('./helius-budget');
const { LIMITS } = require('./paper/cycle');

const SIGNATURE_LIMIT = LIMITS.minTraderSamples;
const POLL_CREDITS = pollCreditsPerRound(SIGNATURE_LIMIT);
const PACE_MS_ONE_KEY = paceMsBetweenPolls(1, SIGNATURE_LIMIT);
const MAX_POLLS_MONTH = maxPollsPerKeyPerMonth(SIGNATURE_LIMIT);

const HELIUS_BRIEF = Object.freeze({
  monthlyCredits: MONTHLY_CREDITS,
  usableCredits: USABLE_MONTHLY_CREDITS,
  reserveRatio: CREDIT_RESERVE_RATIO,
  creditsPerPoll: POLL_CREDITS,
  pollRpcBreakdown: '1× getSignaturesForAddress + 30× getTransaction (1 kredit/volanie)',
  paceSecSingleKey: Math.round(PACE_MS_ONE_KEY / 1000),
  paceSecTripleKey: Math.round(paceMsBetweenPolls(3, SIGNATURE_LIMIT) / 1000),
  maxPollsPerKeyPerMonth: MAX_POLLS_MONTH,
});

function deskRoles() {
  const h = HELIUS_BRIEF;
  const p = LIMITS;
  const creditLine = `${h.usableCredits.toLocaleString('sk-SK')} použiteľných kr/mes (rezerva ${Math.round(h.reserveRatio * 100)} %) · ${h.creditsPerPoll} kr/kolo · ~${h.paceSecSingleKey} s pacing (1 kľúč)`;
  return Object.freeze([
    {
      id: 'reader',
      name: 'Čítač',
      detail: `Helius: ${creditLine}. ${h.pollRpcBreakdown}. Vždy reálne swapy z mainnet, nie simulované kurzy.`,
    },
    {
      id: 'analyst',
      name: 'Analytik',
      detail: `PnL peňaženiek FIFO (cieľ ${p.pnlHistoryMinClassified} swapov). Kopíra len profíka ≥${p.minAvgRoundBpsForCopy / 100} % priemer / ≥${p.minPeakRoundBpsForCopy / 100} % max kolo.`,
    },
    {
      id: 'skeptic',
      name: 'Skeptik',
      detail: `Veto: junk, vzorka <${p.minTraderSamples}, signál >${p.maxEventAgeSec} s, PnL pod prahom. Knows budget: ${h.creditsPerPoll} kr/kolo.`,
    },
    {
      id: 'ceo',
      name: 'CEO',
      detail: `Limity fond ${p.paperBankUsd} USD, stake ${p.paperStakeUsd} USD, ${h.maxPollsPerKeyPerMonth} max kôl/mes/kľúč — nemení sa počas behu.`,
    },
    {
      id: 'risk',
      name: 'Risk governor',
      detail: `${p.paperBankUsd} USD paper, ${p.paperStakeUsd} USD/kopíra, max ${p.maxOpenPositions} pozícií, ${p.maxOrdersPerDay}/deň, stop ${p.stopBps / 100} %. Voľný kapitál pred novým buy.`,
    },
    {
      id: 'executor',
      name: 'Executor',
      detail: 'Paper buy pri buy signále profíka (cena z tx, stake 100 USD). Paper sell keď profík predá (mirror) alebo stop z reálnej ceny. Na sieť nič nejde.',
    },
    {
      id: 'evaluator',
      name: 'Vyhodnotenie',
      detail: 'Čistý PnL našej knihy vs kapitál 500 USD — vstup/výstup z reálnych cien v swapoch, nie burza.',
    },
    {
      id: 'notifier',
      name: 'Hlásenie',
      detail: 'Stav na desk; kredity Helius v hlavičke metrics.',
    },
    {
      id: 'wallet',
      name: 'Phantom',
      detail: 'Len verejná adresa pre paper knihu. Podpis a live send vypnuté.',
    },
  ]);
}

module.exports = {
  HELIUS_BRIEF,
  POLL_CREDITS,
  deskRoles,
};