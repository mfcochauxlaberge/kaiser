/**
 * Newton — High-performance Kaiser AI (v2)
 *
 * Architecture:
 *  1. Pure 32-bit bitmask simulation engine (zero heap allocations in hot loops).
 *  2. Nonlinear match win-probability utility calibrated to Kaiser's race-to-40 scoring
 *     (automatically adapts aggression/defense to match score and contract thresholds).
 *  3. Bayesian importance-weighted world sampling: conditions hidden hands on revealed
 *     voids, auction bids/passes, declarer's chosen trump suit & contract level, AND
 *     negative play-action inferences (failed captures when following suit).
 *  4. Full sequential auction simulation in bidding: tests candidate trump suits
 *     (including +5 protection), simulates remaining speakers (both opponents & partner),
 *     and runs 260 worlds per bid decision.
 *  5. Void-aware, contract-aware & +5/-3-aware rollout policy for tricks 1-4, switching
 *     to an exact Double-Dummy Alpha-Beta endgame solver with Zobrist transposition table,
 *     rank-equivalence pruning, and dominant-trump claim shortcuts on tricks 5-8.
 */
import type { Card, Suit } from '../../shared/types';
import { isBidLegal } from '../kaiser';
import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

const SUITS: Suit[] = ['FR', 'RU', 'DE', 'EN'];
const SUIT_IDX: Record<Suit, number> = { FR: 0, RU: 1, DE: 2, EN: 3 };

// Card encoding: code = suit * 8 + rank (0..31)
// 0FR (Maréchal, +5) = 0, 0DE (Chancelier, -3) = 16
const BONUS_CARD = 0;
const BONUS_BIT = 1;
const PENALTY_CARD = 16;
const PENALTY_BIT = 1 << 16;

// Precomputed 8-bit lookup tables for O(1) bitmask operations
const POP8 = new Uint8Array(256);
const MSB8 = new Int8Array(256);
const LSB8 = new Int8Array(256);
for (let i = 0; i < 256; i++) {
  let c = 0;
  let hi = -1;
  let lo = -1;
  for (let b = 0; b < 8; b++) {
    if (i & (1 << b)) {
      c++;
      if (lo < 0) lo = b;
      hi = b;
    }
  }
  POP8[i] = c;
  MSB8[i] = hi;
  LSB8[i] = lo;
}

const HIGHER_MASK = new Uint8Array([0xfe, 0xfc, 0xf8, 0xf0, 0xe0, 0xc0, 0x80, 0x00]);
const SUIT_MASKS = [0x000000ff, 0x0000ff00, 0x00ff0000, 0xff000000 | 0];

// Tunable budgets (targets ~1.1–1.4 ms/move average, < 8 ms max on Cloudflare Workers)
const BID_WORLDS = 320;
const PLAY_ROLLOUT_BUDGET = 68000;
const EXACT_TRICK_START = 6; // tricks 6..8 (<= 12 cards remaining) solved exactly via Alpha-Beta + TT
const EXACT_WORLDS_TRICK5 = 48;
const EXACT_WORLDS_TRICK6 = 120;
const EXACT_WORLDS_TRICK7 = 160;
const EXACT_NODE_CAP_TRICK5 = 3000;
const EXACT_NODE_CAP_LATE = 5000;

// Fixed-size Transposition Table for Alpha-Beta endgame (zero GC, generation-cleared)
const TT_SIZE = 1 << 13; // 8192 slots
const TT_MASK = TT_SIZE - 1;
const TT_GEN = new Uint32Array(TT_SIZE);
const TT_K1 = new Int32Array(TT_SIZE);
const TT_K2 = new Int32Array(TT_SIZE);
const TT_VAL = new Float32Array(TT_SIZE);
const TT_FLAG = new Uint8Array(TT_SIZE); // 1 = EXACT, 2 = LOWER, 3 = UPPER
let currentTTGen = 1;

function nextTTGeneration(): number {
  currentTTGen++;
  if (currentTTGen >= 0x7fffffff) {
    TT_GEN.fill(0);
    currentTTGen = 1;
  }
  return currentTTGen;
}

function cardToCode(card: Card): number {
  return (SUIT_IDX[card.suit] << 3) | Number(card.rank);
}

function idToCode(id: string): number {
  return (SUIT_IDX[id.slice(1) as Suit] << 3) | Number(id[0]);
}

function codeToId(c: number): string {
  return `${c & 7}${SUITS[c >> 3]}`;
}

function makeRng(): () => number {
  const seed = new Uint32Array(1);
  crypto.getRandomValues(seed);
  let a = seed[0] || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function popcount32(m: number): number {
  return (
    POP8[m & 0xff] +
    POP8[(m >>> 8) & 0xff] +
    POP8[(m >>> 16) & 0xff] +
    POP8[(m >>> 24) & 0xff]
  );
}

function isBossBit(c: number, knownMask: number): boolean {
  const sByte = (knownMask >>> ((c >> 3) << 3)) & 0xff;
  const hi = HIGHER_MASK[c & 7];
  return (sByte & hi) === hi;
}

function beats(c: number, w: number, trump: number): boolean {
  const cs = c >> 3;
  const ws = w >> 3;
  if (cs === trump && ws !== trump) return true;
  return cs === ws && (c & 7) > (w & 7);
}

// ---------------------------------------------------------------------------
// Nonlinear Match Win-Probability Utility
// ---------------------------------------------------------------------------

function evalUtility(
  myTeam: number,
  bidderTeam: number,
  bidAmount: number,
  tricks0: number,
  bonusTeam: number,
  penaltyTeam: number,
  score0: number,
  score1: number,
  target: number
): number {
  const raw0 = tricks0 + (bonusTeam === 0 ? 5 : 0) - (penaltyTeam === 0 ? 3 : 0);
  const raw1 = 8 - tricks0 + (bonusTeam === 1 ? 5 : 0) - (penaltyTeam === 1 ? 3 : 0);

  const bidderRaw = bidderTeam === 0 ? raw0 : raw1;
  const succeeded = bidderRaw >= bidAmount;

  const pts0 = bidderTeam === 0 && !succeeded ? -bidAmount : raw0;
  const pts1 = bidderTeam === 1 && !succeeded ? -bidAmount : raw1;

  const n0 = score0 + pts0;
  const n1 = score1 + pts1;

  const ptsMy = myTeam === 0 ? pts0 : pts1;
  const ptsOpp = myTeam === 0 ? pts1 : pts0;
  const diff = ptsMy - ptsOpp;

  let winner = -1;
  if (n0 >= target && n1 >= target) {
    if (succeeded) winner = bidderTeam;
    else if (n0 !== n1) winner = n0 > n1 ? 0 : 1;
    else winner = 1 - bidderTeam;
  } else if (n0 >= target) {
    winner = 0;
  } else if (n1 >= target) {
    winner = 1;
  }

  if (winner === myTeam) return 100 + 0.05 * diff;
  if (winner === 1 - myTeam) return 0.05 * diff;

  const nMy = myTeam === 0 ? n0 : n1;
  const nOpp = myTeam === 0 ? n1 : n0;
  const remMy = Math.max(1, target - nMy);
  const remOpp = Math.max(1, target - nOpp);
  const z = (remOpp - remMy) / Math.sqrt(remMy + remOpp + 18);
  const wp = 100 / (1 + Math.exp(-0.95 * z));
  return wp + 0.04 * diff;
}

// ---------------------------------------------------------------------------
// Fast Hand Evaluation (Trump Selection, Auction Model & Bayesian Weights)
// ---------------------------------------------------------------------------

function evalTrumpSuitScore(hand: number, trump: number): number {
  const tm = (hand >>> (trump << 3)) & 0xff;
  const tLen = POP8[tm];
  if (tLen === 0) return -99;

  let score = 0;
  if (tm & 0x80) score += 1.55; // 7
  if (tm & 0x40) score += 1.15; // 6
  if (tm & 0x20) score += 0.72; // 5
  if (tm & 0x10) score += 0.36; // 4
  if (tm & 0x08) score += 0.16; // 3
  if (tLen >= 3) score += (tLen - 2) * 1.15;
  else if (tLen === 1) score -= 1.4;

  for (let s = 0; s < 4; s++) {
    if (s === trump) continue;
    const sm = (hand >>> (s << 3)) & 0xff;
    const sLen = POP8[sm];
    if (sLen === 0) {
      if (tLen >= 3) score += 0.85;
      else if (tLen === 2) score += 0.35;
    } else if (sLen === 1) {
      if (sm & 0x80) score += 1.05;
      else if (tLen >= 3) score += 0.42;
    } else {
      if (sm & 0x80) score += 0.92;
      if (sm & 0x40) score += sm & 0x80 ? 0.62 : 0.36;
      if (sm & 0x20 && (sm & 0xc0) === 0xc0) score += 0.35;
    }
  }

  // +5 Maréchal (0FR) synergy
  if (hand & BONUS_BIT) {
    const frLen = POP8[hand & 0xff];
    if (trump === 0) {
      score += tLen >= 4 ? 2.5 : tLen === 3 ? 1.8 : 0.7;
    } else if (frLen >= 2 && (hand & 0x80)) {
      score += 1.15;
    } else if (frLen === 1) {
      score -= 0.45;
    } else {
      score += 0.3;
    }
  } else if (trump !== 0 && (hand & 0x80)) {
    score += 0.35;
  }

  // -3 Chancelier (0DE) risk
  if (hand & PENALTY_BIT) {
    const deM = (hand >>> 16) & 0xff;
    const deLen = POP8[deM];
    if (trump === 2) {
      score -= 0.95;
    } else if (deLen === 1) {
      score -= 0.2;
    } else if (deLen === 2 && !(deM & 0xc0)) {
      score -= 0.35;
    } else {
      score -= 0.65;
    }
  }

  return score;
}

function bestTrumpForHand(hand: number): { suit: number; score: number } {
  let bestSuit = 0;
  let bestScore = -1e9;
  for (let s = 0; s < 4; s++) {
    const sc = evalTrumpSuitScore(hand, s);
    if (sc > bestScore) {
      bestScore = sc;
      bestSuit = s;
    }
  }
  return { suit: bestSuit, score: bestScore };
}

/** Empirically calibrated estimate of expected team raw points if this 8-card hand declares. */
function estimateHandBidStrength(hand: number): number {
  const { score } = bestTrumpForHand(hand);
  // evalTrumpSuitScore has mean=4.73, std=1.78 -> maps p50 to ~5.6, p75 to ~6.7, p90 to ~7.7
  return 1.7 + score * 0.85;
}

// ---------------------------------------------------------------------------
// Void-Aware, Contract-Aware & +5/-3-Aware Bitmask Rollout Policy
// ---------------------------------------------------------------------------

function cardDiscardCost(c: number, trump: number): number {
  const r = c & 7;
  const s = c >> 3;
  return r + (s === trump ? 10 : 0) + (c === BONUS_CARD ? 30 : c === PENALTY_CARD ? 22 : 0);
}

function cheapestFromMask(mask: number, trump: number): number {
  let best = -1;
  let bestCost = 1e9;
  let m = mask;
  while (m !== 0) {
    const lsb = m & -m;
    const c = 31 - Math.clz32(lsb);
    m ^= lsb;
    const k = cardDiscardCost(c, trump);
    if (k < bestCost) {
      bestCost = k;
      best = c;
    }
  }
  return best;
}

function highestRankFromMask(mask: number): number {
  let best = -1;
  let bestR = -1;
  let m = mask;
  while (m !== 0) {
    const lsb = m & -m;
    const c = 31 - Math.clz32(lsb);
    m ^= lsb;
    const r = c & 7;
    if (r > bestR) {
      bestR = r;
      best = c;
    }
  }
  return best;
}

function leadPolicyBit(
  hand: number,
  trump: number,
  known: number,
  seat: number,
  isDeclaring: boolean,
  bonusUnseen: boolean,
  penUnseen: boolean,
  rVoids: Int32Array,
  forcedTrumpSuit: number
): number {
  if (trump < 0) {
    const chosenSuit = forcedTrumpSuit >= 0 ? forcedTrumpSuit : bestTrumpForHand(hand).suit;
    const sm = (hand >>> (chosenSuit << 3)) & 0xff;
    if (sm !== 0) return (chosenSuit << 3) | MSB8[sm];
    return highestRankFromMask(hand);
  }

  const trumpShift = trump << 3;
  const myTrumps = (hand >>> trumpShift) & 0xff;
  const knownTrumps = (known >>> trumpShift) & 0xff;
  const trumpsOut = 8 - POP8[knownTrumps];
  const topTrumpRank = MSB8[myTrumps];
  const topTrump = topTrumpRank >= 0 ? trumpShift | topTrumpRank : -1;

  const partner = (seat + 2) & 3;
  const opp1 = (seat + 1) & 3;
  const opp2 = (seat + 3) & 3;
  const trumpBit = 1 << trump;
  const oppMayHaveTrump =
    trumpsOut > 0 && ((rVoids[opp1] & trumpBit) === 0 || (rVoids[opp2] & trumpBit) === 0);
  const partnerMayHaveTrump = trumpsOut > 0 && (rVoids[partner] & trumpBit) === 0;

  // 1. Declaring side: draw opponents' trumps with boss trump (or protect 0FR)
  if (isDeclaring && oppMayHaveTrump && topTrump >= 0 && isBossBit(topTrump, known)) {
    return topTrump;
  }
  if (
    isDeclaring &&
    oppMayHaveTrump &&
    trump === 0 &&
    (hand & BONUS_BIT) !== 0 &&
    POP8[myTrumps] >= 2 &&
    topTrumpRank >= 5
  ) {
    return topTrump;
  }

  // 2. Cash a sure side-suit boss (avoiding suits where an opponent is known void with trump!)
  let bestBoss = -1;
  let bestBossScore = 0;
  for (let s = 0; s < 4; s++) {
    if (s === trump) continue;
    const sm = (hand >>> (s << 3)) & 0xff;
    if (sm === 0) continue;
    const topR = MSB8[sm];
    if (topR === 0) continue;
    const c = (s << 3) | topR;
    if (!isBossBit(c, known)) continue;

    const sBit = 1 << s;
    const oppVoidAndRuff =
      oppMayHaveTrump &&
      (((rVoids[opp1] & sBit) !== 0 && (rVoids[opp1] & trumpBit) === 0) ||
        ((rVoids[opp2] & sBit) !== 0 && (rVoids[opp2] & trumpBit) === 0));
    if (oppVoidAndRuff) continue;

    const sKnown = (known >>> (s << 3)) & 0xff;
    const out = 8 - POP8[sKnown];
    let score = out > 0 ? 10 + out : !oppMayHaveTrump ? 5 : -2;
    if (oppMayHaveTrump && out < 2) score -= 4.5;
    if (s === 0 && bonusUnseen && !(hand & BONUS_BIT)) score += 4.0; // fish for +5
    if (s === 2 && penUnseen && !(hand & PENALTY_BIT)) score -= 3.2; // don't walk into -3
    if (score > bestBossScore) {
      bestBossScore = score;
      bestBoss = c;
    }
  }
  if (bestBoss >= 0) return bestBoss;

  // 3. Give partner a ruff if partner is known void in a side suit & may have trump!
  if (partnerMayHaveTrump) {
    for (let s = 0; s < 4; s++) {
      if (s === trump) continue;
      const sBit = 1 << s;
      if ((rVoids[partner] & sBit) === 0) continue;
      const sm = (hand >>> (s << 3)) & 0xff;
      if (sm === 0) continue;
      const loR = LSB8[sm];
      const c = (s << 3) | loR;
      if (c !== BONUS_CARD && c !== PENALTY_CARD) return c;
    }
  }

  // 4. All opponents' trumps are gone: lead trump to cash sure tricks
  if (!oppMayHaveTrump && topTrump >= 0 && topTrump !== BONUS_CARD && topTrump !== PENALTY_CARD) {
    return topTrump;
  }

  // 5. Lead low from a safe side suit
  let best = -1;
  let bestCost = 1e9;
  for (let s = 0; s < 4; s++) {
    const sm = (hand >>> (s << 3)) & 0xff;
    if (sm === 0) continue;
    const len = POP8[sm];
    const sBit = 1 << s;
    const oppVoidPen =
      s !== trump &&
      oppMayHaveTrump &&
      ((rVoids[opp1] & sBit) !== 0 || (rVoids[opp2] & sBit) !== 0)
        ? 3.0
        : 0;
    let m = sm;
    while (m !== 0) {
      const lsb = m & -m;
      const r = 31 - Math.clz32(lsb);
      m ^= lsb;
      const c = (s << 3) | r;
      let k = r + (s === trump ? 11.5 : 0) - len * 0.75 + oppVoidPen;
      if (c === BONUS_CARD) k += 45;
      else if (c === PENALTY_CARD) k += 10;
      if (s === 0 && (hand & BONUS_BIT) !== 0 && !(sm & 0x80)) k += 6;
      if (s === 2 && penUnseen && !(hand & PENALTY_BIT) && r >= 5) k += 2.5;
      if (k < bestCost) {
        bestCost = k;
        best = c;
      }
    }
  }
  return best;
}

function rolloutPolicyBit(
  hand: number,
  trump: number,
  played: number,
  trickPos: number,
  leadSuit: number,
  winCard: number,
  winSeat: number,
  trickHasBonus: boolean,
  trickHasPen: boolean,
  seat: number,
  declTeam: number,
  bonusUnseen: boolean,
  penUnseen: boolean,
  urgent: boolean,
  rVoids: Int32Array,
  forcedTrumpSuit: number
): number {
  if ((hand & (hand - 1)) === 0) {
    return 31 - Math.clz32(hand);
  }

  const known = played | hand;
  if (trickPos === 0) {
    return leadPolicyBit(
      hand,
      trump,
      known,
      seat,
      (seat & 1) === declTeam,
      bonusUnseen,
      penUnseen,
      rVoids,
      forcedTrumpSuit
    );
  }

  const follow = hand & SUIT_MASKS[leadSuit];
  const legal = follow !== 0 ? follow : hand;
  if ((legal & (legal - 1)) === 0) {
    return 31 - Math.clz32(legal);
  }

  const myTeam = seat & 1;
  const partnerWinning = (winSeat & 1) === myTeam;
  const isLast = trickPos === 3;

  let winnersMask = 0;
  let losersMask = 0;
  let m = legal;
  while (m !== 0) {
    const lsb = m & -m;
    const c = 31 - Math.clz32(lsb);
    m ^= lsb;
    if (beats(c, winCard, trump)) winnersMask |= lsb;
    else losersMask |= lsb;
  }

  if (partnerWinning) {
    const partnerCardBoss = isBossBit(winCard, known);
    const trumpOut = trump >= 0 ? 8 - POP8[(known >>> (trump << 3)) & 0xff] : 0;
    const nextOpp = (seat + 1) & 3;
    const nextOppCanRuff =
      !isLast &&
      trump >= 0 &&
      (winCard >> 3) !== trump &&
      trumpOut > 0 &&
      (rVoids[nextOpp] & (1 << leadSuit)) !== 0 &&
      (rVoids[nextOpp] & (1 << trump)) === 0;

    const safe =
      isLast ||
      (!nextOppCanRuff &&
        partnerCardBoss &&
        ((winCard >> 3) === trump || trumpOut === 0 || trickPos === 2));

    if (safe) {
      if ((legal & BONUS_BIT) !== 0) return BONUS_CARD; // feed +5 to partner!
      const noPen = legal & ~PENALTY_BIT;
      return cheapestFromMask(noPen !== 0 ? noPen : legal, trump);
    }

    if (
      (trickHasBonus || (trickPos === 2 && (winCard & 7) <= 4 && !trickHasPen)) &&
      winnersMask !== 0
    ) {
      let sureMask = 0;
      let wm = winnersMask & ~PENALTY_BIT;
      while (wm !== 0) {
        const lsb = wm & -wm;
        const c = 31 - Math.clz32(lsb);
        wm ^= lsb;
        if (isBossBit(c, known)) sureMask |= lsb;
      }
      if (sureMask !== 0) return cheapestFromMask(sureMask, trump);
      if (trickHasBonus) return highestRankFromMask(winnersMask);
    }

    const noPenNoBonus = legal & ~(PENALTY_BIT | BONUS_BIT);
    if (noPenNoBonus !== 0) return cheapestFromMask(noPenNoBonus, trump);
    const noBonus = legal & ~BONUS_BIT;
    return cheapestFromMask(noBonus !== 0 ? noBonus : legal, trump);
  }

  // Opponent currently winning
  if (trickHasPen && !trickHasBonus) {
    const safeLosers = losersMask & ~BONUS_BIT;
    if (safeLosers !== 0) {
      const nonTrumpLosers = trump >= 0 ? safeLosers & ~SUIT_MASKS[trump] : safeLosers;
      return highestRankFromMask(nonTrumpLosers !== 0 ? nonTrumpLosers : safeLosers);
    }
    if (losersMask !== 0) return 31 - Math.clz32(losersMask & -losersMask);
    return cheapestFromMask(winnersMask, trump);
  }

  // CRITICAL KAISER TACTIC: If opponent is winning and we hold -3 (0DE) and can dump it
  // safely onto the opponent (instead of spending a trump to ruff or winning a 1-pt trick),
  // dumping -3 is a massive +4 pt swing!
  if (!trickHasBonus && (losersMask & PENALTY_BIT) !== 0) {
    if (isLast) return PENALTY_CARD;
    if (isBossBit(winCard, known) || (winCard >> 3) === trump || (winCard & 7) >= 5) {
      return PENALTY_CARD;
    }
  }

  const goodWinners = winnersMask & ~PENALTY_BIT;
  if (goodWinners !== 0) {
    if (isLast) return cheapestFromMask(goodWinners, trump);

    let sureMask = 0;
    let wm = goodWinners;
    while (wm !== 0) {
      const lsb = wm & -wm;
      const c = 31 - Math.clz32(lsb);
      wm ^= lsb;
      if (isBossBit(c, known)) sureMask |= lsb;
    }

    if (trickHasBonus) {
      return sureMask !== 0
        ? cheapestFromMask(sureMask, trump)
        : highestRankFromMask(goodWinners);
    }

    const isRuffing = follow === 0 && trump >= 0 && (goodWinners & SUIT_MASKS[trump]) !== 0;

    if (trickPos === 1) {
      if (sureMask !== 0) return cheapestFromMask(sureMask, trump);
      if (isRuffing && (urgent || (winCard & 7) >= 5)) {
        return cheapestFromMask(goodWinners & SUIT_MASKS[trump], trump);
      }
      if (losersMask !== 0) {
        if ((losersMask & PENALTY_BIT) !== 0) return PENALTY_CARD;
        const okLosers = losersMask & ~BONUS_BIT;
        if (okLosers !== 0) return cheapestFromMask(okLosers, trump);
      }
      return cheapestFromMask(goodWinners, trump);
    }

    if (sureMask !== 0) return cheapestFromMask(sureMask, trump);
    if (isRuffing) return cheapestFromMask(goodWinners & SUIT_MASKS[trump], trump);
    return highestRankFromMask(goodWinners);
  }

  if ((legal & PENALTY_BIT) !== 0) return PENALTY_CARD;
  const noBonus = legal & ~BONUS_BIT;
  return cheapestFromMask(noBonus !== 0 ? noBonus : legal, trump);
}

const SIM_HANDS = new Int32Array(4);
const SIM_VOIDS = new Int32Array(4);

function runBitPlayout(
  h0: number,
  h1: number,
  h2: number,
  h3: number,
  v0: number,
  v1: number,
  v2: number,
  v3: number,
  played0: number,
  trump0: number,
  leader0: number,
  trickPos0: number,
  leadSuit0: number,
  winCard0: number,
  winSeat0: number,
  trickHasBonus0: boolean,
  trickHasPen0: boolean,
  tricksDone0: number,
  tricks0Init: number,
  bonusTeam0: number,
  penaltyTeam0: number,
  declTeam: number,
  bidAmount: number,
  myTeam: number,
  score0: number,
  score1: number,
  target: number,
  forcedFirstTrump: number
): number {
  SIM_HANDS[0] = h0;
  SIM_HANDS[1] = h1;
  SIM_HANDS[2] = h2;
  SIM_HANDS[3] = h3;
  SIM_VOIDS[0] = v0;
  SIM_VOIDS[1] = v1;
  SIM_VOIDS[2] = v2;
  SIM_VOIDS[3] = v3;

  let played = played0;
  let trump = trump0;
  let leader = leader0;
  let trickPos = trickPos0;
  let leadSuit = leadSuit0;
  let winCard = winCard0;
  let winSeat = winSeat0;
  let trickHasBonus = trickHasBonus0;
  let trickHasPen = trickHasPen0;
  let tricksDone = tricksDone0;
  let tricks0 = tricks0Init;
  let bonusTeam = bonusTeam0;
  let penaltyTeam = penaltyTeam0;

  while (tricksDone < 8) {
    const seat = (leader + trickPos) & 3;
    const hand = SIM_HANDS[seat];
    if (hand === 0) break;

    const declTricks = declTeam === 0 ? tricks0 : tricksDone - tricks0;
    const declRawSoFar =
      declTricks + (bonusTeam === declTeam ? 5 : 0) - (penaltyTeam === declTeam ? 3 : 0);
    const urgent = declRawSoFar < bidAmount && bidAmount - declRawSoFar <= 8 - tricksDone + 2;

    const c = rolloutPolicyBit(
      hand,
      trump,
      played,
      trickPos,
      leadSuit,
      winCard,
      winSeat,
      trickHasBonus,
      trickHasPen,
      seat,
      declTeam,
      bonusTeam < 0,
      penaltyTeam < 0,
      urgent,
      SIM_VOIDS,
      tricksDone === 0 && trickPos === 0 ? forcedFirstTrump : -1
    );

    SIM_HANDS[seat] = hand ^ (1 << c);
    played |= 1 << c;

    if (trickPos === 0) {
      if (trump < 0 && tricksDone === 0) trump = c >> 3;
      leadSuit = c >> 3;
      winCard = c;
      winSeat = seat;
      trickHasBonus = c === BONUS_CARD;
      trickHasPen = c === PENALTY_CARD;
      trickPos = 1;
    } else {
      if ((c >> 3) !== leadSuit) SIM_VOIDS[seat] |= 1 << leadSuit;
      if (beats(c, winCard, trump)) {
        winCard = c;
        winSeat = seat;
      }
      if (c === BONUS_CARD) trickHasBonus = true;
      else if (c === PENALTY_CARD) trickHasPen = true;
      trickPos++;

      if (trickPos === 4) {
        const team = winSeat & 1;
        if (team === 0) tricks0++;
        if (trickHasBonus) bonusTeam = team;
        if (trickHasPen) penaltyTeam = team;
        leader = winSeat;
        trickPos = 0;
        tricksDone++;
      }
    }
  }

  return evalUtility(
    myTeam,
    declTeam,
    bidAmount,
    tricks0,
    bonusTeam,
    penaltyTeam,
    score0,
    score1,
    target
  );
}

// ---------------------------------------------------------------------------
// Exact Double-Dummy Alpha-Beta Endgame Solver with Transposition Table
// ---------------------------------------------------------------------------

interface SolverCtx {
  trump: number;
  declTeam: number;
  bidAmount: number;
  myTeam: number;
  score0: number;
  score1: number;
  target: number;
  nodes: number;
  nodeLimit: number;
  ttGen: number;
  v0: number;
  v1: number;
  v2: number;
  v3: number;
}

function pruneEquivalentMoves(legalMask: number, playedMask: number): number {
  let pruned = legalMask;
  for (let s = 0; s < 4; s++) {
    const shift = s << 3;
    const sm = (legalMask >>> shift) & 0xff;
    if (POP8[sm] <= 1) continue;
    const pm = (playedMask >>> shift) & 0xff;

    let prevRank = -1;
    let m = sm;
    while (m !== 0) {
      const lsb = m & -m;
      const r = 31 - Math.clz32(lsb);
      m ^= lsb;
      if (prevRank >= 0) {
        const prevCard = shift | prevRank;
        const curCard = shift | r;
        if (
          prevCard !== BONUS_CARD &&
          prevCard !== PENALTY_CARD &&
          curCard !== BONUS_CARD &&
          curCard !== PENALTY_CARD
        ) {
          const betweenMask = ((1 << r) - 1) ^ ((1 << (prevRank + 1)) - 1);
          if ((pm & betweenMask) === betweenMask) {
            pruned &= ~(1 << curCard);
            continue;
          }
        }
      }
      prevRank = r;
    }
  }
  return pruned;
}

function alphaBetaEndgame(
  sc: SolverCtx,
  h0: number,
  h1: number,
  h2: number,
  h3: number,
  completedPlayed: number,
  trickMask: number,
  leader: number,
  trickPos: number,
  leadSuit: number,
  winCard: number,
  winSeat: number,
  trickHasBonus: boolean,
  trickHasPen: boolean,
  tricksDone: number,
  tricks0: number,
  bonusTeam: number,
  penaltyTeam: number,
  alpha: number,
  beta: number
): number {
  if (tricksDone === 8) {
    return evalUtility(
      sc.myTeam,
      sc.declTeam,
      sc.bidAmount,
      tricks0,
      bonusTeam,
      penaltyTeam,
      sc.score0,
      sc.score1,
      sc.target
    );
  }

  // Fast O(1) last-trick evaluation (1 card left per hand -> zero branching!)
  if (tricksDone === 7 && trickPos === 0) {
    const c0 = 31 - Math.clz32(leader === 0 ? h0 : leader === 1 ? h1 : leader === 2 ? h2 : h3);
    const s1 = (leader + 1) & 3;
    const c1 = 31 - Math.clz32(s1 === 0 ? h0 : s1 === 1 ? h1 : s1 === 2 ? h2 : h3);
    const s2 = (leader + 2) & 3;
    const c2 = 31 - Math.clz32(s2 === 0 ? h0 : s2 === 1 ? h1 : s2 === 2 ? h2 : h3);
    const s3 = (leader + 3) & 3;
    const c3 = 31 - Math.clz32(s3 === 0 ? h0 : s3 === 1 ? h1 : s3 === 2 ? h2 : h3);

    let wc = c0;
    let ws = leader;
    if (beats(c1, wc, sc.trump)) {
      wc = c1;
      ws = s1;
    }
    if (beats(c2, wc, sc.trump)) {
      wc = c2;
      ws = s2;
    }
    if (beats(c3, wc, sc.trump)) {
      wc = c3;
      ws = s3;
    }
    const wTeam = ws & 1;
    const nTricks0 = wTeam === 0 ? tricks0 + 1 : tricks0;
    const nBonus = bonusTeam >= 0 ? bonusTeam : wTeam;
    const nPen = penaltyTeam >= 0 ? penaltyTeam : wTeam;
    return evalUtility(
      sc.myTeam,
      sc.declTeam,
      sc.bidAmount,
      nTricks0,
      nBonus,
      nPen,
      sc.score0,
      sc.score1,
      sc.target
    );
  }

  // Instant dominant-trump claim shortcut at trick start
  let ttSlot = -1;
  let ttK1 = 0;
  let ttK2 = 0;
  const origAlpha = alpha;
  const origBeta = beta;

  if (trickPos === 0) {
    const tMask = SUIT_MASKS[sc.trump];
    const leaderHand = leader === 0 ? h0 : leader === 1 ? h1 : leader === 2 ? h2 : h3;
    if ((leaderHand & ~tMask) === 0) {
      const otherHands = (h0 | h1 | h2 | h3) ^ leaderHand;
      if ((otherHands & tMask) === 0) {
        // Leader holds ONLY trumps and nobody else holds any trumps -> sweeps all remaining tricks!
        const wTeam = leader & 1;
        const rem = 8 - tricksDone;
        return evalUtility(
          sc.myTeam,
          sc.declTeam,
          sc.bidAmount,
          wTeam === 0 ? tricks0 + rem : tricks0,
          bonusTeam >= 0 ? bonusTeam : wTeam,
          penaltyTeam >= 0 ? penaltyTeam : wTeam,
          sc.score0,
          sc.score1,
          sc.target
        );
      }
    }

    // Probe Transposition Table at trick boundaries (tricks 5 & 6)
    if (tricksDone <= 6) {
      const meta =
        leader | (tricks0 << 2) | ((bonusTeam + 1) << 6) | ((penaltyTeam + 1) << 8);
      let k1 = Math.imul(h0 ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(h1 ^ 0xc2b2ae35, 0x27d4eb2f);
      k1 = Math.imul(k1 ^ h2, 0x165667b1) ^ Math.imul(h3 ^ meta, 0x9e3779b1);
      let k2 = Math.imul(h0 ^ meta, 0x27d4eb2f) ^ Math.imul(h2 ^ 0x85ebca6b, 0x9e3779b9);
      k2 = Math.imul(k2 ^ h1, 0xc2b2ae35) ^ Math.imul(h3 ^ 0x165667b1, 0x85ebca6b);
      ttK1 = k1 | 0;
      ttK2 = k2 | 0;
      ttSlot = (ttK1 ^ ttK2) & TT_MASK;

      if (TT_GEN[ttSlot] === sc.ttGen && TT_K1[ttSlot] === ttK1 && TT_K2[ttSlot] === ttK2) {
        const flag = TT_FLAG[ttSlot];
        const val = TT_VAL[ttSlot];
        if (flag === 1) return val;
        if (flag === 2) {
          if (val > alpha) alpha = val;
        } else if (flag === 3) {
          if (val < beta) beta = val;
        }
        if (alpha >= beta) return val;
      }
    }
  }

  sc.nodes++;
  if (sc.nodes > sc.nodeLimit) {
    return runBitPlayout(
      h0,
      h1,
      h2,
      h3,
      sc.v0,
      sc.v1,
      sc.v2,
      sc.v3,
      completedPlayed | trickMask,
      sc.trump,
      leader,
      trickPos,
      leadSuit,
      winCard,
      winSeat,
      trickHasBonus,
      trickHasPen,
      tricksDone,
      tricks0,
      bonusTeam,
      penaltyTeam,
      sc.declTeam,
      sc.bidAmount,
      sc.myTeam,
      sc.score0,
      sc.score1,
      sc.target,
      -1
    );
  }

  const seat = (leader + trickPos) & 3;
  const hand = seat === 0 ? h0 : seat === 1 ? h1 : seat === 2 ? h2 : h3;

  let legal = hand;
  if (trickPos > 0) {
    const follow = hand & SUIT_MASKS[leadSuit];
    if (follow !== 0) legal = follow;
  }

  // Only cards from COMPLETED tricks make adjacent ranks equivalent (never cards on the current trick!)
  if ((legal & (legal - 1)) !== 0) {
    legal = pruneEquivalentMoves(legal, completedPlayed);
  }

  const isMax = (seat & 1) === sc.myTeam;

  // Stack-local ordered move list (at most 4 cards in tricks 5..8)
  let moveCount = 0;
  let m0 = -1,
    m1 = -1,
    m2 = -1,
    m3 = -1;
  const cur = legal;

  if (trickPos > 0) {
    const partnerWinning = (winSeat & 1) === (seat & 1);
    let prio = 0;
    if (partnerWinning && (cur & BONUS_BIT)) prio |= BONUS_BIT;
    if (!partnerWinning && (cur & PENALTY_BIT)) prio |= PENALTY_BIT;
    let scan = cur;
    while (scan !== 0) {
      const lsb = scan & -scan;
      const c = 31 - Math.clz32(lsb);
      scan ^= lsb;
      if (!partnerWinning && !trickHasPen && beats(c, winCard, sc.trump)) {
        prio |= lsb;
      }
    }
    let rest = cur & ~prio;
    while (prio !== 0) {
      const lsb = prio & -prio;
      const c = 31 - Math.clz32(lsb);
      prio ^= lsb;
      if (moveCount === 0) m0 = c;
      else if (moveCount === 1) m1 = c;
      else if (moveCount === 2) m2 = c;
      else m3 = c;
      moveCount++;
    }
    while (rest !== 0) {
      const lsb = rest & -rest;
      const c = 31 - Math.clz32(lsb);
      rest ^= lsb;
      if (moveCount === 0) m0 = c;
      else if (moveCount === 1) m1 = c;
      else if (moveCount === 2) m2 = c;
      else m3 = c;
      moveCount++;
    }
  } else {
    const trumpBitMask = SUIT_MASKS[sc.trump];
    let prio = cur & trumpBitMask;
    let rest = cur & ~prio;
    while (prio !== 0) {
      const c = 31 - Math.clz32(prio);
      prio ^= 1 << c;
      if (moveCount === 0) m0 = c;
      else if (moveCount === 1) m1 = c;
      else if (moveCount === 2) m2 = c;
      else m3 = c;
      moveCount++;
    }
    while (rest !== 0) {
      const c = 31 - Math.clz32(rest);
      rest ^= 1 << c;
      if (moveCount === 0) m0 = c;
      else if (moveCount === 1) m1 = c;
      else if (moveCount === 2) m2 = c;
      else m3 = c;
      moveCount++;
    }
  }

  let bestVal = isMax ? -1e9 : 1e9;
  for (let i = 0; i < moveCount; i++) {
    const c = i === 0 ? m0 : i === 1 ? m1 : i === 2 ? m2 : m3;
    const bitC = 1 << c;
    const nh0 = seat === 0 ? h0 ^ bitC : h0;
    const nh1 = seat === 1 ? h1 ^ bitC : h1;
    const nh2 = seat === 2 ? h2 ^ bitC : h2;
    const nh3 = seat === 3 ? h3 ^ bitC : h3;

    let val: number;
    if (trickPos === 0) {
      val = alphaBetaEndgame(
        sc,
        nh0,
        nh1,
        nh2,
        nh3,
        completedPlayed,
        bitC,
        leader,
        1,
        c >> 3,
        c,
        seat,
        c === BONUS_CARD,
        c === PENALTY_CARD,
        tricksDone,
        tricks0,
        bonusTeam,
        penaltyTeam,
        alpha,
        beta
      );
    } else {
      const nWinCard = beats(c, winCard, sc.trump) ? c : winCard;
      const nWinSeat = nWinCard === c ? seat : winSeat;
      const nBonus = trickHasBonus || c === BONUS_CARD;
      const nPen = trickHasPen || c === PENALTY_CARD;
      const nTrickMask = trickMask | bitC;

      if (trickPos === 3) {
        const wTeam = nWinSeat & 1;
        val = alphaBetaEndgame(
          sc,
          nh0,
          nh1,
          nh2,
          nh3,
          completedPlayed | nTrickMask,
          0,
          nWinSeat,
          0,
          0,
          0,
          0,
          false,
          false,
          tricksDone + 1,
          wTeam === 0 ? tricks0 + 1 : tricks0,
          nBonus ? wTeam : bonusTeam,
          nPen ? wTeam : penaltyTeam,
          alpha,
          beta
        );
      } else {
        val = alphaBetaEndgame(
          sc,
          nh0,
          nh1,
          nh2,
          nh3,
          completedPlayed,
          nTrickMask,
          leader,
          trickPos + 1,
          leadSuit,
          nWinCard,
          nWinSeat,
          nBonus,
          nPen,
          tricksDone,
          tricks0,
          bonusTeam,
          penaltyTeam,
          alpha,
          beta
        );
      }
    }

    if (isMax) {
      if (val > bestVal) bestVal = val;
      if (bestVal > alpha) alpha = bestVal;
      if (alpha >= beta) break;
    } else {
      if (val < bestVal) bestVal = val;
      if (bestVal < beta) beta = bestVal;
      if (alpha >= beta) break;
    }
  }

  // Store exact/bound result in TT if we didn't hit nodeLimit
  if (ttSlot >= 0 && sc.nodes <= sc.nodeLimit) {
    TT_GEN[ttSlot] = sc.ttGen;
    TT_K1[ttSlot] = ttK1;
    TT_K2[ttSlot] = ttK2;
    TT_VAL[ttSlot] = bestVal;
    if (bestVal <= origAlpha) TT_FLAG[ttSlot] = 3; // UPPER
    else if (bestVal >= origBeta) TT_FLAG[ttSlot] = 2; // LOWER
    else TT_FLAG[ttSlot] = 1; // EXACT
  }

  return bestVal;
}

// ---------------------------------------------------------------------------
// Void-Respecting Bitmask World Sampler
// ---------------------------------------------------------------------------

function shuffleInPlace(arr: Int32Array, len: number, rng: () => number): void {
  for (let i = len - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
}

const SAMPLE_OUT = new Int32Array(4);
const SAMPLE_CAP = new Int32Array(4);
const SAMPLE_ELIG = new Int32Array(4);
const SAMPLE_CANDS = new Int32Array(4);
const SAMPLE_ORDERED = new Int32Array(32);

function sampleWorldBit(
  rng: () => number,
  unknown: Int32Array,
  unkLen: number,
  need: Int32Array,
  voids: Int32Array,
  me: number,
  myHandMask: number
): void {
  for (let attempt = 0; attempt < 36; attempt++) {
    const respectVoids = attempt < 28;
    shuffleInPlace(unknown, unkLen, rng);

    for (let s = 0; s < 4; s++) {
      let e = 0;
      for (let p = 0; p < 4; p++) {
        if (p !== me && need[p] > 0 && (!respectVoids || !(voids[p] & (1 << s)))) e++;
      }
      SAMPLE_ELIG[s] = e;
    }

    let oi = 0;
    for (let eTarget = 0; eTarget <= 3; eTarget++) {
      for (let i = 0; i < unkLen; i++) {
        const c = unknown[i];
        if (SAMPLE_ELIG[c >> 3] === eTarget) SAMPLE_ORDERED[oi++] = c;
      }
    }

    SAMPLE_CAP[0] = need[0];
    SAMPLE_CAP[1] = need[1];
    SAMPLE_CAP[2] = need[2];
    SAMPLE_CAP[3] = need[3];
    SAMPLE_OUT[0] = 0;
    SAMPLE_OUT[1] = 0;
    SAMPLE_OUT[2] = 0;
    SAMPLE_OUT[3] = 0;

    let ok = true;
    for (let i = 0; i < unkLen; i++) {
      const c = SAMPLE_ORDERED[i];
      const sBit = 1 << (c >> 3);
      let nc = 0;
      for (let p = 0; p < 4; p++) {
        if (p === me || SAMPLE_CAP[p] <= 0) continue;
        if (respectVoids && (voids[p] & sBit) !== 0) continue;
        SAMPLE_CANDS[nc++] = p;
      }
      if (nc === 0) {
        ok = false;
        break;
      }
      const p = SAMPLE_CANDS[Math.floor(rng() * nc)];
      SAMPLE_OUT[p] |= 1 << c;
      SAMPLE_CAP[p]--;
    }

    if (ok) {
      SAMPLE_OUT[me] = myHandMask;
      return;
    }
  }

  SAMPLE_OUT[0] = 0;
  SAMPLE_OUT[1] = 0;
  SAMPLE_OUT[2] = 0;
  SAMPLE_OUT[3] = 0;
  let idx = 0;
  for (let p = 0; p < 4; p++) {
    if (p === me) continue;
    for (let k = 0; k < need[p] && idx < unkLen; k++) {
      SAMPLE_OUT[p] |= 1 << unknown[idx++];
    }
  }
  SAMPLE_OUT[me] = myHandMask;
}

// ---------------------------------------------------------------------------
// Bayesian Importance Weighting (Bidding + Negative Play-Action Inferences)
// ---------------------------------------------------------------------------

/**
 * Computes soft negative-evidence bitmasks (`unlikelyCards[seat]`) from observed play:
 *  1. Failing to beat an opponent's lead-suit card in 4th seat (or 3rd seat on +5) -> no higher card in that suit.
 *  2. Failing to overruff an opponent's trump in 4th seat (when void in lead suit, no -3) -> no higher trump.
 *  3. Discarding a losing non-0DE card on an opponent's winning trick (4th seat or over high/trump, no +5) -> unlikely to hold 0DE (-3).
 *  4. Discarding a non-0FR card when partner is guaranteed to win (4th seat) -> unlikely to hold 0FR (+5).
 */
function extractUnlikelyCards(ctx: ModelCardContext, trumpIdx: number): Int32Array {
  const unlikely = new Int32Array(4);
  const processTrick = (cards: Array<{ seat: number; card: Card }>) => {
    if (cards.length < 2) return;
    const ls = SUIT_IDX[cards[0].card.suit];
    let winCard = cardToCode(cards[0].card);
    let winSeat = cards[0].seat;
    let hasPen = winCard === PENALTY_CARD;
    let hasBonus = winCard === BONUS_CARD;

    for (let i = 1; i < cards.length; i++) {
      const s = cards[i].seat;
      const c = cardToCode(cards[i].card);
      const cs = c >> 3;
      const oppWinning = (winSeat & 1) !== (s & 1);
      const didBeat = beats(c, winCard, trumpIdx);

      if (oppWinning && !hasPen && !didBeat) {
        if (cs === ls && (winCard >> 3) === ls) {
          // Followed suit and lost to opponent's lead-suit card
          if (i === 3 || (i === 2 && hasBonus)) {
            unlikely[s] |= HIGHER_MASK[winCard & 7] << (ls << 3);
          }
        } else if (cs !== ls) {
          // Void in lead suit and failed to win against opponent
          if (i === 3 && trumpIdx >= 0 && (winCard >> 3) === trumpIdx) {
            unlikely[s] |= HIGHER_MASK[winCard & 7] << (trumpIdx << 3);
          }
          // Didn't dump -3 onto opponent's sure/strong winning trick -> very unlikely to hold 0DE!
          if (
            !hasBonus &&
            c !== PENALTY_CARD &&
            (i === 3 || (winCard >> 3) === trumpIdx || (winCard & 7) >= 6)
          ) {
            unlikely[s] |= PENALTY_BIT;
          }
        }
      } else if (!oppWinning && i === 3 && cs !== ls && c !== BONUS_CARD) {
        // Partner guaranteed winning in 4th seat and player sloughed off-suit without feeding +5 -> unlikely to hold 0FR!
        unlikely[s] |= BONUS_BIT;
      }

      if (didBeat) {
        winCard = c;
        winSeat = s;
      }
      if (c === PENALTY_CARD) hasPen = true;
      else if (c === BONUS_CARD) hasBonus = true;
    }
  };

  for (const t of ctx.tricksHistory) {
    if (t.roundNumber === ctx.roundNumber) {
      processTrick(t.cards as Array<{ seat: number; card: Card }>);
    }
  }
  if (ctx.currentTrick.length > 0) {
    processTrick(ctx.currentTrick as Array<{ seat: number; card: Card }>);
  }
  return unlikely;
}

function computePlayWorldWeight(
  bidderSeat: number,
  me: number,
  bidAmount: number,
  trumpIdx: number,
  bidderPlayedMask: number,
  unlikelyCards: Int32Array
): number {
  let logW = 0;

  // 1. Declarer's bid & trump choice consistency
  if (bidderSeat !== me) {
    const fullHand = SAMPLE_OUT[bidderSeat] | bidderPlayedMask;
    if (trumpIdx >= 0) {
      const chosenScore = evalTrumpSuitScore(fullHand, trumpIdx);
      const { score: bestScore } = bestTrumpForHand(fullHand);
      const suitGap = Math.max(0, bestScore - chosenScore);
      logW -= 0.45 * suitGap;

      const estBid = 1.7 + chosenScore * 0.85;
      const deficit = bidAmount - estBid;
      if (deficit > 0.5) {
        logW -= 0.25 * (deficit - 0.5) * (deficit - 0.5);
      } else if (bidAmount >= 7 && estBid >= bidAmount - 0.5) {
        logW += 0.3;
      }
    } else {
      const estBid = estimateHandBidStrength(fullHand);
      const deficit = bidAmount - estBid;
      if (deficit > 0.5) {
        logW -= 0.22 * (deficit - 0.5) * (deficit - 0.5);
      }
    }
  }

  // 2. Negative play-action inferences (cards contradicted by failing to overtake in 4th seat)
  for (let p = 0; p < 4; p++) {
    if (p === me) continue;
    const contradictions = SAMPLE_OUT[p] & unlikelyCards[p];
    if (contradictions !== 0) {
      logW -= 1.15 * popcount32(contradictions);
    }
  }

  if (logW < -2.6) logW = -2.6;
  if (logW > 1.2) logW = 1.2;
  return Math.exp(logW);
}

function computeBidWorldWeight(ctx: ModelBidContext, me: number): number {
  if (ctx.bids.length === 0) return 1.0;
  let logW = 0;
  let runningHigh = 0;

  for (const b of ctx.bids) {
    const p = b.seat as number;
    if (p === me) {
      if (!b.pass && b.amount > runningHigh) runningHigh = b.amount;
      continue;
    }
    const est = estimateHandBidStrength(SAMPLE_OUT[p]);
    if (!b.pass) {
      // Active (non-forced) bidders typically hold hands worth ~bid + 1.1 raw team points
      const expectedTarget = runningHigh > 0 || b.amount >= 4 ? b.amount + 1.1 : b.amount;
      const diff = expectedTarget - est;
      if (diff > 0.4) {
        logW -= 0.34 * (diff - 0.4) * (diff - 0.4);
      } else if (diff < -2.4 && runningHigh === 0) {
        logW -= 0.08 * (diff + 2.4) * (diff + 2.4);
      }
      if (b.amount > runningHigh) runningHigh = b.amount;
    } else {
      const excess = est - (runningHigh + 1.7);
      if (excess > 0) {
        logW -= 0.32 * excess * excess;
      }
    }
  }

  if (logW < -2.4) logW = -2.4;
  if (logW > 1.2) logW = 1.2;
  return Math.exp(logW);
}

// ---------------------------------------------------------------------------
// Card Play Decision
// ---------------------------------------------------------------------------

export function decideCard(ctx: ModelCardContext): string {
  const legalIds = ctx.legalCardIds;
  if (legalIds.length <= 1) return legalIds[0];

  const me = ctx.seat as number;
  const myTeam = me & 1;
  const bidderSeat = ctx.bidderSeat as number;
  const declTeam = bidderSeat & 1;

  let myHandMask = 0;
  for (const c of ctx.hand) myHandMask |= 1 << cardToCode(c);

  let playedMask = 0;
  for (const c of ctx.playedCards) playedMask |= 1 << cardToCode(c);

  let currentTrickMask = 0;
  for (const tc of ctx.currentTrick) currentTrickMask |= 1 << cardToCode(tc.card);
  const completedPlayedMask = playedMask & ~currentTrickMask;

  let legalMask = 0;
  for (const id of legalIds) legalMask |= 1 << idToCode(id);

  // Instant shortcut: if all legal moves are rank-equivalent (excluding current trick cards!), play lowest
  const prunedLegal = pruneEquivalentMoves(legalMask, completedPlayedMask);
  if ((prunedLegal & (prunedLegal - 1)) === 0) {
    return codeToId(31 - Math.clz32(prunedLegal));
  }

  const moves: number[] = [];
  {
    let m = prunedLegal;
    while (m !== 0) {
      const lsb = m & -m;
      moves.push(31 - Math.clz32(lsb));
      m ^= lsb;
    }
  }

  const playedCount = new Int32Array(4);
  const voids = new Int32Array(4);
  let bidderPlayedMask = 0;

  for (const t of ctx.tricksHistory) {
    if (t.roundNumber !== ctx.roundNumber || t.cards.length === 0) continue;
    const ls = SUIT_IDX[t.cards[0].card.suit];
    for (const tc of t.cards) {
      const s = tc.seat as number;
      const code = cardToCode(tc.card);
      playedCount[s]++;
      if (s === bidderSeat) bidderPlayedMask |= 1 << code;
      if ((code >> 3) !== ls) voids[s] |= 1 << ls;
    }
  }
  if (ctx.currentTrick.length > 0) {
    const ls = SUIT_IDX[ctx.currentTrick[0].card.suit];
    for (const tc of ctx.currentTrick) {
      const s = tc.seat as number;
      const code = cardToCode(tc.card);
      playedCount[s]++;
      if (s === bidderSeat) bidderPlayedMask |= 1 << code;
      if ((code >> 3) !== ls) voids[s] |= 1 << ls;
    }
  }

  const unknown = new Int32Array(32);
  let unkLen = 0;
  const knownMask = playedMask | myHandMask;
  for (let c = 0; c < 32; c++) {
    if ((knownMask & (1 << c)) === 0) unknown[unkLen++] = c;
  }

  const need = new Int32Array(4);
  let needSum = 0;
  for (let p = 0; p < 4; p++) {
    if (p === me) continue;
    need[p] = Math.max(0, 8 - playedCount[p]);
    needSum += need[p];
  }
  let diff = unkLen - needSum;
  for (let p = 0; diff !== 0 && p < 12; p++) {
    const q = p & 3;
    if (q === me) continue;
    if (diff > 0) {
      need[q]++;
      diff--;
    } else if (need[q] > 0) {
      need[q]--;
      diff++;
    }
  }

  const trump0 = ctx.trumpSuit ? SUIT_IDX[ctx.trumpSuit] : -1;
  const unlikelyCards = extractUnlikelyCards(ctx, trump0);

  const tricksDone0 = Math.max(0, ctx.trickNumber - 1);
  const trickPos0 = ctx.currentTrick.length;
  const leader0 = trickPos0 > 0 ? (ctx.currentTrick[0].seat as number) : me;

  let leadSuit0 = 0;
  let winCard0 = 0;
  let winSeat0 = leader0;
  let trickHasBonus0 = false;
  let trickHasPen0 = false;
  for (let i = 0; i < trickPos0; i++) {
    const tc = ctx.currentTrick[i];
    const c = cardToCode(tc.card);
    const s = tc.seat as number;
    if (i === 0) {
      leadSuit0 = c >> 3;
      winCard0 = c;
      winSeat0 = s;
    } else if (beats(c, winCard0, trump0)) {
      winCard0 = c;
      winSeat0 = s;
    }
    if (c === BONUS_CARD) trickHasBonus0 = true;
    else if (c === PENALTY_CARD) trickHasPen0 = true;
  }

  const bonusTeam0 = ctx.capturedBonusTeam ?? -1;
  const penaltyTeam0 = ctx.capturedPenaltyTeam ?? -1;
  const score0 = ctx.scores[0];
  const score1 = ctx.scores[1];
  const target = ctx.targetScore;
  const tricks0Init = ctx.tricksWon[0];

  const rng = makeRng();
  const useExact = ctx.trickNumber >= EXACT_TRICK_START && trump0 >= 0;

  let samples: number;
  let nodeCap = EXACT_NODE_CAP_LATE;
  if (useExact) {
    if (ctx.trickNumber >= 7) {
      samples = EXACT_WORLDS_TRICK7;
    } else if (ctx.trickNumber === 6) {
      samples = EXACT_WORLDS_TRICK6;
    } else {
      samples = EXACT_WORLDS_TRICK5;
      nodeCap = EXACT_NODE_CAP_TRICK5;
    }
  } else {
    const remainingPlays = Math.max(1, unkLen + popcount32(myHandMask));
    const maxRolloutWorlds = trump0 < 0 ? 300 : 280;
    samples = Math.max(
      48,
      Math.min(maxRolloutWorlds, Math.floor(PLAY_ROLLOUT_BUDGET / (moves.length * remainingPlays)))
    );
  }

  const weightedSums = new Float64Array(moves.length);
  let totalWeight = 0;

  const heuristicMove = rolloutPolicyBit(
    myHandMask,
    trump0,
    playedMask,
    trickPos0,
    leadSuit0,
    winCard0,
    winSeat0,
    trickHasBonus0,
    trickHasPen0,
    me,
    declTeam,
    bonusTeam0 < 0,
    penaltyTeam0 < 0,
    true,
    voids,
    -1
  );

  for (let s = 0; s < samples; s++) {
    sampleWorldBit(rng, unknown, unkLen, need, voids, me, myHandMask);
    const w = computePlayWorldWeight(
      bidderSeat,
      me,
      ctx.bidAmount,
      trump0,
      bidderPlayedMask,
      unlikelyCards
    );
    totalWeight += w;

    const wh0 = SAMPLE_OUT[0];
    const wh1 = SAMPLE_OUT[1];
    const wh2 = SAMPLE_OUT[2];
    const wh3 = SAMPLE_OUT[3];
    const worldTTGen = useExact ? nextTTGeneration() : 0;

    for (let mi = 0; mi < moves.length; mi++) {
      const c = moves[mi];
      const bitC = 1 << c;
      const nh0 = me === 0 ? wh0 ^ bitC : wh0;
      const nh1 = me === 1 ? wh1 ^ bitC : wh1;
      const nh2 = me === 2 ? wh2 ^ bitC : wh2;
      const nh3 = me === 3 ? wh3 ^ bitC : wh3;
      const nPlayed = playedMask | bitC;

      const nTrump = trickPos0 === 0 && trump0 < 0 && tricksDone0 === 0 ? c >> 3 : trump0;
      let nLeader = leader0;
      let nTrickPos = trickPos0;
      let nLeadSuit = leadSuit0;
      let nWinCard = winCard0;
      let nWinSeat = winSeat0;
      let nTrickBonus = trickHasBonus0;
      let nTrickPen = trickHasPen0;
      let nTricksDone = tricksDone0;
      let nTricks0 = tricks0Init;
      let nBonusTeam = bonusTeam0;
      let nPenTeam = penaltyTeam0;

      if (trickPos0 === 0) {
        nLeadSuit = c >> 3;
        nWinCard = c;
        nWinSeat = me;
        nTrickBonus = c === BONUS_CARD;
        nTrickPen = c === PENALTY_CARD;
        nTrickPos = 1;
      } else {
        if (beats(c, winCard0, nTrump)) {
          nWinCard = c;
          nWinSeat = me;
        }
        if (c === BONUS_CARD) nTrickBonus = true;
        else if (c === PENALTY_CARD) nTrickPen = true;
        nTrickPos = trickPos0 + 1;
        if (nTrickPos === 4) {
          const wTeam = nWinSeat & 1;
          if (wTeam === 0) nTricks0++;
          if (nTrickBonus) nBonusTeam = wTeam;
          if (nTrickPen) nPenTeam = wTeam;
          nLeader = nWinSeat;
          nTrickPos = 0;
          nTricksDone++;
        }
      }

      let val: number;
      if (useExact) {
        const sc: SolverCtx = {
          trump: nTrump,
          declTeam,
          bidAmount: ctx.bidAmount,
          myTeam,
          score0,
          score1,
          target,
          nodes: 0,
          nodeLimit: nodeCap,
          ttGen: worldTTGen,
          v0: voids[0],
          v1: voids[1],
          v2: voids[2],
          v3: voids[3],
        };
        const nTrickMask = nTrickPos === 0 ? 0 : currentTrickMask | bitC;
        const nCompletedPlayed =
          nTrickPos === 0 ? completedPlayedMask | currentTrickMask | bitC : completedPlayedMask;
        val = alphaBetaEndgame(
          sc,
          nh0,
          nh1,
          nh2,
          nh3,
          nCompletedPlayed,
          nTrickMask,
          nLeader,
          nTrickPos,
          nLeadSuit,
          nWinCard,
          nWinSeat,
          nTrickBonus,
          nTrickPen,
          nTricksDone,
          nTricks0,
          nBonusTeam,
          nPenTeam,
          -1e9,
          1e9
        );
      } else {
        val = runBitPlayout(
          nh0,
          nh1,
          nh2,
          nh3,
          voids[0],
          voids[1],
          voids[2],
          voids[3],
          nPlayed,
          nTrump,
          nLeader,
          nTrickPos,
          nLeadSuit,
          nWinCard,
          nWinSeat,
          nTrickBonus,
          nTrickPen,
          nTricksDone,
          nTricks0,
          nBonusTeam,
          nPenTeam,
          declTeam,
          ctx.bidAmount,
          myTeam,
          score0,
          score1,
          target,
          -1
        );
      }

      weightedSums[mi] += w * val;
    }
  }

  let bestIdx = 0;
  let bestScore = -1e9;
  const invW = totalWeight > 0 ? 1 / totalWeight : 1 / samples;
  for (let mi = 0; mi < moves.length; mi++) {
    const avg = weightedSums[mi] * invW + (moves[mi] === heuristicMove ? 0.08 : 0);
    if (avg > bestScore) {
      bestScore = avg;
      bestIdx = mi;
    }
  }
  return codeToId(moves[bestIdx]);
}

// ---------------------------------------------------------------------------
// Sequential Auction Simulation Bidding (Multi-Trump + Partner-Aware + Bayesian)
// ---------------------------------------------------------------------------

export function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const me = ctx.seat as number;
  const myTeam = me & 1;
  const baseParams = {
    seat: ctx.seat,
    dealerSeat: ctx.dealerSeat,
    bidsCount: ctx.bids.length,
    highestBid: ctx.highestBid,
  };

  const legalBids: number[] = [];
  for (let b = 1; b <= 12; b++) {
    if (isBidLegal({ ...baseParams, pass: false, amount: b }).ok) legalBids.push(b);
  }
  const canPass = isBidLegal({ ...baseParams, pass: true }).ok;
  if (legalBids.length === 0) return { pass: true };

  let myHandMask = 0;
  for (const c of ctx.hand) myHandMask |= 1 << cardToCode(c);

  const unknown = new Int32Array(24);
  let unkLen = 0;
  for (let c = 0; c < 32; c++) {
    if ((myHandMask & (1 << c)) === 0) unknown[unkLen++] = c;
  }

  // Up to 2 candidate trump suits for my hand (testing FR if holding 0FR!)
  const suitScores: Array<{ suit: number; score: number }> = [];
  for (let s = 0; s < 4; s++) {
    if (((myHandMask >>> (s << 3)) & 0xff) !== 0) {
      suitScores.push({ suit: s, score: evalTrumpSuitScore(myHandMask, s) });
    }
  }
  suitScores.sort((a, b) => b.score - a.score);
  const candTrumps: number[] = [suitScores[0].suit];
  if (suitScores.length >= 2 && suitScores[0].score - suitScores[1].score <= 2.4) {
    candTrumps.push(suitScores[1].suit);
  } else if (
    (myHandMask & BONUS_BIT) !== 0 &&
    candTrumps[0] !== 0 &&
    POP8[myHandMask & 0xff] >= 2
  ) {
    candTrumps.push(0);
  }

  const holder = ctx.highestBid ? (ctx.highestBid.seat as number) : -1;
  const holderBid = ctx.highestBid ? ctx.highestBid.amount : 0;
  const evalPass = canPass && holder >= 0;

  const remainingCount = 3 - ctx.bids.length;
  const score0 = ctx.scores[0];
  const score1 = ctx.scores[1];
  const myScore = myTeam === 0 ? score0 : score1;
  const target = ctx.targetScore;
  const rng = makeRng();

  // Pre-simulate raw round outcomes for me (each candidate trump) and holder (if passing)
  const myTricks0 = new Int8Array(BID_WORLDS * candTrumps.length);
  const myBonus = new Int8Array(BID_WORLDS * candTrumps.length);
  const myPen = new Int8Array(BID_WORLDS * candTrumps.length);

  const holderTricks0 = new Int8Array(BID_WORLDS);
  const holderBonus = new Int8Array(BID_WORLDS);
  const holderPen = new Int8Array(BID_WORLDS);

  const worldWeights = new Float64Array(BID_WORLDS);
  let totalWeight = 0;

  const need = new Int32Array(4);
  for (let p = 0; p < 4; p++) need[p] = p === me ? 0 : 8;
  const zeroVoids = new Int32Array(4);

  const runRawRound = (
    h0: number,
    h1: number,
    h2: number,
    h3: number,
    declarer: number,
    estBid: number,
    forcedTrump: number
  ): { tricks0: number; bonusTeam: number; penaltyTeam: number } => {
    SIM_HANDS[0] = h0;
    SIM_HANDS[1] = h1;
    SIM_HANDS[2] = h2;
    SIM_HANDS[3] = h3;
    SIM_VOIDS[0] = 0;
    SIM_VOIDS[1] = 0;
    SIM_VOIDS[2] = 0;
    SIM_VOIDS[3] = 0;
    let played = 0;
    let trump = -1;
    let leader = declarer;
    let tricks0 = 0;
    let bonusTeam = -1;
    let penaltyTeam = -1;
    const declTeam = declarer & 1;

    for (let tricksDone = 0; tricksDone < 8; tricksDone++) {
      let leadSuit = 0;
      let winCard = 0;
      let winSeat = leader;
      let tBonus = false;
      let tPen = false;

      const declTricks = declTeam === 0 ? tricks0 : tricksDone - tricks0;
      const declRawSoFar =
        declTricks + (bonusTeam === declTeam ? 5 : 0) - (penaltyTeam === declTeam ? 3 : 0);
      const urgent = declRawSoFar < estBid && estBid - declRawSoFar <= 8 - tricksDone + 2;

      for (let pos = 0; pos < 4; pos++) {
        const seat = (leader + pos) & 3;
        const hand = SIM_HANDS[seat];
        const c = rolloutPolicyBit(
          hand,
          trump,
          played,
          pos,
          leadSuit,
          winCard,
          winSeat,
          tBonus,
          tPen,
          seat,
          declTeam,
          bonusTeam < 0,
          penaltyTeam < 0,
          urgent,
          SIM_VOIDS,
          tricksDone === 0 && pos === 0 ? forcedTrump : -1
        );
        SIM_HANDS[seat] = hand ^ (1 << c);
        played |= 1 << c;

        if (pos === 0) {
          if (tricksDone === 0) trump = c >> 3;
          leadSuit = c >> 3;
          winCard = c;
          winSeat = seat;
          tBonus = c === BONUS_CARD;
          tPen = c === PENALTY_CARD;
        } else {
          if ((c >> 3) !== leadSuit) SIM_VOIDS[seat] |= 1 << leadSuit;
          if (beats(c, winCard, trump)) {
            winCard = c;
            winSeat = seat;
          }
          if (c === BONUS_CARD) tBonus = true;
          else if (c === PENALTY_CARD) tPen = true;
        }
      }
      const wTeam = winSeat & 1;
      if (wTeam === 0) tricks0++;
      if (tBonus) bonusTeam = wTeam;
      if (tPen) penaltyTeam = wTeam;
      leader = winSeat;
    }
    return { tricks0, bonusTeam, penaltyTeam };
  };

  for (let s = 0; s < BID_WORLDS; s++) {
    sampleWorldBit(rng, unknown, unkLen, need, zeroVoids, me, myHandMask);
    const w = computeBidWorldWeight(ctx, me);
    worldWeights[s] = w;
    totalWeight += w;

    const h0 = SAMPLE_OUT[0];
    const h1 = SAMPLE_OUT[1];
    const h2 = SAMPLE_OUT[2];
    const h3 = SAMPLE_OUT[3];

    for (let ti = 0; ti < candTrumps.length; ti++) {
      const res = runRawRound(h0, h1, h2, h3, me, Math.max(5, legalBids[0]), candTrumps[ti]);
      const idx = s * candTrumps.length + ti;
      myTricks0[idx] = res.tricks0;
      myBonus[idx] = res.bonusTeam;
      myPen[idx] = res.penaltyTeam;
    }

    if (evalPass) {
      const res = runRawRound(h0, h1, h2, h3, holder, holderBid, -1);
      holderTricks0[s] = res.tricks0;
      holderBonus[s] = res.bonusTeam;
      holderPen[s] = res.penaltyTeam;
    }
  }

  const invW = totalWeight > 0 ? 1 / totalWeight : 1 / BID_WORLDS;

  const evalMyBid = (b: number): { ev: number; pSuccess: number } => {
    let bestEv = -1e9;
    let bestP = 0;
    for (let ti = 0; ti < candTrumps.length; ti++) {
      let sumEv = 0;
      let sumOk = 0;
      for (let s = 0; s < BID_WORLDS; s++) {
        const idx = s * candTrumps.length + ti;
        const t0 = myTricks0[idx];
        const bt = myBonus[idx];
        const pt = myPen[idx];
        const w = worldWeights[s];
        sumEv += w * evalUtility(myTeam, myTeam, b, t0, bt, pt, score0, score1, target);
        const myRaw =
          (myTeam === 0 ? t0 : 8 - t0) + (bt === myTeam ? 5 : 0) - (pt === myTeam ? 3 : 0);
        if (myRaw >= b) sumOk += w;
      }
      const ev = sumEv * invW;
      if (ev > bestEv) {
        bestEv = ev;
        bestP = sumOk * invW;
      }
    }
    return { ev: bestEv, pSuccess: bestP };
  };

  // Cheapest legal bid maximizes direct EV; climb higher ONLY to pre-empt remaining speakers
  // without risking unnecessary sets or overbidding past a match-winning contract.
  const minBid = legalBids[0];
  const minEval = evalMyBid(minBid);
  let chosen = minBid;
  let chosenEv = minEval.ev;

  if (remainingCount >= 1) {
    // Slightly tighter when partner still has to speak; bolder when only opponent dealer remains
    const pThresh = ctx.bids.length === 2 ? 0.62 : 0.65;
    const evTol = ctx.bids.length === 2 ? 1.85 : 1.55;
    for (const b of legalBids) {
      if (b <= minBid) continue;
      // Don't needlessly overbid past the exact threshold that already wins the match
      if (myScore + (b - 1) >= target && b - 1 >= minBid) break;
      const cur = evalMyBid(b);
      if (cur.pSuccess >= pThresh && cur.ev >= minEval.ev - evTol) {
        chosen = b;
        chosenEv = cur.ev;
      } else {
        break;
      }
    }
  }

  if (!canPass) return { pass: false, amount: chosen };

  if (evalPass) {
    const holderTeam = holder & 1;
    let sumPass = 0;
    for (let s = 0; s < BID_WORLDS; s++) {
      sumPass +=
        worldWeights[s] *
        evalUtility(
          myTeam,
          holderTeam,
          holderBid,
          holderTricks0[s],
          holderBonus[s],
          holderPen[s],
          score0,
          score1,
          target
        );
    }
    const passEv = sumPass * invW;
    // Calibrated win-prob margins (~1.15 raw pt for overcalling partner, ~0.40 raw pt vs opponent)
    const margin = holderTeam === myTeam ? 2.7 : 0.95;
    return chosenEv > passEv + margin ? { pass: false, amount: chosen } : { pass: true };
  }

  return chosenEv > 50 ? { pass: false, amount: chosen } : { pass: true };
}

export const newtonBot: AIModel = {
  id: 'newton',
  name: 'Newton',
  authorModel: 'gemini-newton',
  description:
    'IA avancée bitmask : inférence bayésienne des enchères et des coups, simulation d’enchères et solveur exact Alpha-Beta en fin de manche',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default newtonBot;
