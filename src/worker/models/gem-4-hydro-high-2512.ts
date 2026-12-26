import {
  type Card,
  type Rank,
  type SeatIndex,
  type Suit,
  type TeamIndex,
} from '../../shared/types';
import { isBidLegal, RANK_POWER, SUITS } from '../kaiser';
import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

// Card encoding: bit index 0..31 = suitIdx * 8 + rankPower
// suitIdx: 0=FR, 1=RU, 2=DE, 3=EN
// rankPower: 0..7 ('0'..'7')
// Special cards: 0FR = bit 0 (+5 pts), 0DE = bit 16 (-3 pts)
const SUIT_TO_IDX: Record<Suit, number> = { FR: 0, RU: 1, DE: 2, EN: 3 };
const IDX_TO_SUIT: Suit[] = ['FR', 'RU', 'DE', 'EN'];
const BONUS_BIT = 0; // 0FR
const PENALTY_BIT = 16; // 0DE

const RANK_FROM_POWER: Rank[] = ['0', '1', '2', '3', '4', '5', '6', '7'];

function cardToBit(card: Card): number {
  return SUIT_TO_IDX[card.suit] * 8 + RANK_POWER[card.rank];
}

function bitToCardId(bit: number): string {
  const suit = IDX_TO_SUIT[bit >> 3];
  const rank = RANK_FROM_POWER[bit & 7];
  return `${rank}${suit}`;
}

function suitMask(hand: number, suitIdx: number): number {
  return (hand >>> (suitIdx * 8)) & 0xff;
}

function highestBitInByte(byteVal: number): number {
  return 31 - Math.clz32(byteVal);
}

function lowestBitInByte(byteVal: number): number {
  return 31 - Math.clz32(byteVal & -byteVal);
}

function popcount(n: number): number {
  n = n - ((n >>> 1) & 0x55555555);
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function nextRand(state: { seed: number }): number {
  // Fast deterministic xorshift32
  let x = state.seed | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  state.seed = x;
  return (x >>> 0) / 4294967296;
}

function hashSeed(parts: number[]): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < parts.length; i++) {
    h ^= parts[i] | 0;
    h = Math.imul(h, 0x01000193);
  }
  return h === 0 ? 0x12345678 : h;
}

function bitWinsOver(
  challenger: number,
  currentBest: number,
  leadSuitIdx: number,
  trumpIdx: number
): boolean {
  const cSuit = challenger >> 3;
  const bSuit = currentBest >> 3;
  const cRank = challenger & 7;
  const bRank = currentBest & 7;

  if (cSuit === trumpIdx) {
    return bSuit !== trumpIdx || cRank > bRank;
  }
  if (bSuit === trumpIdx) return false;
  if (cSuit === leadSuitIdx && bSuit === leadSuitIdx) {
    return cRank > bRank;
  }
  return false;
}

function legalMask(hand: number, leadSuitIdx: number): number {
  if (leadSuitIdx < 0) return hand;
  const follow = hand & (0xff << (leadSuitIdx * 8));
  return follow !== 0 ? follow : hand;
}

function evaluateRoundUtility(params: {
  myTeam: TeamIndex;
  bidderTeam: TeamIndex;
  bidAmount: number;
  tricks0: number;
  bonusTeam: TeamIndex;
  penaltyTeam: TeamIndex;
  scores: [number, number];
  targetScore: number;
}): number {
  const {
    myTeam,
    bidderTeam,
    bidAmount,
    tricks0,
    bonusTeam,
    penaltyTeam,
    scores,
    targetScore,
  } = params;

  const tricks1 = 8 - tricks0;
  const raw0 = tricks0 + (bonusTeam === 0 ? 5 : 0) - (penaltyTeam === 0 ? 3 : 0);
  const raw1 = tricks1 + (bonusTeam === 1 ? 5 : 0) - (penaltyTeam === 1 ? 3 : 0);
  const raw: [number, number] = [raw0, raw1];

  const bidSucceeded = raw[bidderTeam] >= bidAmount;
  const roundPts: [number, number] = [raw0, raw1];
  roundPts[bidderTeam] = bidSucceeded ? raw[bidderTeam] : -bidAmount;

  const new0 = scores[0] + roundPts[0];
  const new1 = scores[1] + roundPts[1];
  const t0Reached = new0 >= targetScore;
  const t1Reached = new1 >= targetScore;

  let winBonus = 0;
  if (t0Reached || t1Reached) {
    let winner: TeamIndex;
    if (t0Reached && t1Reached) {
      if (bidSucceeded) winner = bidderTeam;
      else if (new0 !== new1) winner = new0 > new1 ? 0 : 1;
      else winner = (1 - bidderTeam) as TeamIndex;
    } else {
      winner = t0Reached ? 0 : 1;
    }
    winBonus = winner === myTeam ? 36 : -36;
  }

  const oppTeam = (1 - myTeam) as TeamIndex;
  const diff = roundPts[myTeam] - roundPts[oppTeam];
  const ownWeight = scores[myTeam] >= targetScore - 12 ? 0.25 : 0.1;
  return winBonus + diff + roundPts[myTeam] * ownWeight;
}

/**
 * Deduplicate strategically identical cards in hand (e.g., 5RU and 4RU when neither
 * is a special card and no unseen/other cards lie strictly between them).
 */
function deduplicateEquivalentLegalBits(
  legalCards: Card[],
  myHandMask: number,
  playedMask: number
): number[] {
  const knownMask = myHandMask | playedMask;
  const sorted = [...legalCards].sort((a, b) => {
    if (a.suit !== b.suit) return SUIT_TO_IDX[a.suit] - SUIT_TO_IDX[b.suit];
    return RANK_POWER[b.rank] - RANK_POWER[a.rank];
  });

  const kept: number[] = [];
  let prevSuit = -1;
  let prevRank = -1;

  for (const c of sorted) {
    const bit = cardToBit(c);
    const sIdx = bit >> 3;
    const r = bit & 7;
    const isSpecial = bit === BONUS_BIT || bit === PENALTY_BIT;

    if (sIdx === prevSuit && !isSpecial && prevRank > r) {
      // Check if every rank strictly between r and prevRank is already known (played or in our hand)
      let allBetweenKnown = true;
      for (let mid = r + 1; mid < prevRank; mid++) {
        if ((knownMask & (1 << (sIdx * 8 + mid))) === 0) {
          allBetweenKnown = false;
          break;
        }
      }
      // Note: also never merge rank '0' with rank '1' if special (already guarded by !isSpecial,
      // and for RU/EN rank 0 vs 1, if neither is special they really are adjacent & identical!).
      if (allBetweenKnown) {
        continue;
      }
    }

    kept.push(bit);
    prevSuit = sIdx;
    prevRank = r;
  }

  return kept;
}

/**
 * Fast tactical rollout choice for a simulated player given full determinized hands.
 */
function chooseRolloutCard(params: {
  seat: SeatIndex;
  hands: [number, number, number, number];
  trumpIdx: number;
  trickPos: number;
  leadSuitIdx: number;
  curBestBit: number;
  curWinnerSeat: SeatIndex;
  trickHasBonus: boolean;
  trickHasPenalty: boolean;
  bidderTeam: TeamIndex;
  playedMask: number;
}): number {
  const {
    seat,
    hands,
    trumpIdx,
    trickPos,
    leadSuitIdx,
    curBestBit,
    curWinnerSeat,
    trickHasBonus,
    trickHasPenalty,
    bidderTeam,
    playedMask,
  } = params;

  const myHand = hands[seat];
  const lMask = legalMask(myHand, leadSuitIdx);
  // Single legal card fast path
  if ((lMask & (lMask - 1)) === 0) {
    return 31 - Math.clz32(lMask);
  }

  const myTeam = (seat & 1) as TeamIndex;
  const pSeat = ((seat + 2) & 3) as SeatIndex;
  const otherCards =
    (hands[0] | hands[1] | hands[2] | hands[3]) & ~myHand;

  const isBossInSuit = (bit: number): boolean => {
    const sIdx = bit >> 3;
    const r = bit & 7;
    const aboveMask = ((0xff << (r + 1)) & 0xff) << (sIdx * 8);
    return (otherCards & aboveMask) === 0;
  };

  if (trickPos === 0) {
    // Leading a trick
    const trumpOther = trumpIdx >= 0 ? suitMask(otherCards, trumpIdx) : 0;
    const myTrumps = trumpIdx >= 0 ? suitMask(myHand, trumpIdx) : 0;

    // 1. Pull trumps if declaring and holding boss trump while opponents hold trumps
    if (trumpIdx >= 0 && myTeam === bidderTeam && myTrumps !== 0 && trumpOther !== 0) {
      const topTrump = trumpIdx * 8 + highestBitInByte(myTrumps);
      if (isBossInSuit(topTrump)) return topTrump;
    }

    // 2. Cash boss off-suit winner (especially FR if bonus still out)
    let bestLead = -1;
    let bestLeadScore = -1e9;
    let m = lMask;
    while (m !== 0) {
      const bit = lowestBitInByte(m);
      m &= m - 1;
      if (bit === BONUS_BIT) {
        if (-150 > bestLeadScore) {
          bestLeadScore = -150;
          bestLead = bit;
        }
        continue;
      }
      if (bit === PENALTY_BIT) {
        if (-60 > bestLeadScore) {
          bestLeadScore = -60;
          bestLead = bit;
        }
        continue;
      }
      const sIdx = bit >> 3;
      const r = bit & 7;
      const isTrump = sIdx === trumpIdx;
      let sc = 0;
      if (!isTrump && isBossInSuit(bit)) {
        sc += 40;
        if (sIdx === 0 && (otherCards & (1 << BONUS_BIT)) !== 0) sc += 15;
        if (sIdx === 2 && (otherCards & (1 << PENALTY_BIT)) !== 0) sc -= 12;
      } else if (isTrump && isBossInSuit(bit)) {
        sc += 28;
      } else {
        sc += (8 - r) * 2.2 - (isTrump ? 12 : 0);
        // Short suit preference for ruffing potential
        const len = popcount(suitMask(myHand, sIdx));
        if (!isTrump && len <= 2 && myTrumps !== 0) sc += 6;
      }
      if (sc > bestLeadScore) {
        bestLeadScore = sc;
        bestLead = bit;
      }
    }
    return bestLead;
  }

  // Following / ruffing / sloughing
  const partnerWinning = curWinnerSeat === pSeat;
  const isLast = trickPos === 3;
  const bonusOut = (playedMask & (1 << BONUS_BIT)) === 0;
  const penaltyOut = (playedMask & (1 << PENALTY_BIT)) === 0;

  // Check if partner's winning card is likely safe when not last
  const partnerSafe =
    partnerWinning &&
    (isLast ||
      isBossInSuit(curBestBit) ||
      ((curBestBit >> 3) === trumpIdx &&
        (suitMask(otherCards, trumpIdx) & ~((1 << ((curBestBit & 7) + 1)) - 1)) === 0));

  let bestBit = -1;
  let bestScore = -1e9;
  let m = lMask;

  while (m !== 0) {
    const bit = lowestBitInByte(m);
    m &= m - 1;

    const sIdx = bit >> 3;
    const r = bit & 7;
    const isTrump = sIdx === trumpIdx;
    const iWin = bitWinsOver(bit, curBestBit, leadSuitIdx, trumpIdx);
    const teamWins = iWin || (partnerWinning && !iWin);
    let sc = 0;

    if (bit === BONUS_BIT) {
      sc = partnerSafe ? 150 : -150;
    } else if (bit === PENALTY_BIT) {
      if (!teamWins) sc = 145;
      else if (partnerWinning && isLast) sc = -120;
      else sc = -80;
    } else if (trickHasPenalty) {
      sc = iWin ? -90 - (isTrump ? 12 : 0) : 50 + r * 3 - (isTrump ? 20 : 0);
    } else if (trickHasBonus) {
      if (partnerSafe) {
        sc = 75 - r * 2 - (isTrump ? 15 : 0);
      } else if (iWin) {
        sc = 115 + (isLast ? (8 - r) * 2 : r * 2) - (isTrump ? 5 : 0);
      } else {
        sc = -r * 2 - (isTrump ? 20 : 0);
      }
    } else if (partnerSafe) {
      sc = 35 - r * 2.5 - (isTrump ? 22 : 0);
    } else if (iWin) {
      sc = isLast ? 48 - r * 2 - (isTrump ? 7 : 0) : 36 + (isBossInSuit(bit) ? 10 : 0) - (isTrump ? 5 : 0);
      // Slight reluctance to lead/win DE if penalty card is still out and we play high DE
      if (sIdx === 2 && penaltyOut && !isLast && r >= 5) sc -= 8;
      if (sIdx === 0 && bonusOut && !isLast && r >= 6) sc += 6;
    } else {
      sc = 10 - r * 2.5 - (isTrump ? 24 : 0);
    }

    if (sc > bestScore) {
      bestScore = sc;
      bestBit = bit;
    }
  }

  return bestBit;
}

/**
 * Exact Alpha-Beta Minimax solver for the endgame (tricks 6, 7, 8: <= 3 cards per seat).
 */
function solveEndgame(params: {
  hands: [number, number, number, number];
  turnSeat: SeatIndex;
  trickPos: number;
  leadSuitIdx: number;
  curBestBit: number;
  curWinnerSeat: SeatIndex;
  trickHasBonus: boolean;
  trickHasPenalty: boolean;
  trickNumber: number;
  tricks0: number;
  bonusTeam: TeamIndex | -1;
  penaltyTeam: TeamIndex | -1;
  trumpIdx: number;
  myTeam: TeamIndex;
  bidderTeam: TeamIndex;
  bidAmount: number;
  scores: [number, number];
  targetScore: number;
  alpha: number;
  beta: number;
}): number {
  const {
    hands,
    turnSeat,
    trickPos,
    leadSuitIdx,
    curBestBit,
    curWinnerSeat,
    trickHasBonus,
    trickHasPenalty,
    trickNumber,
    tricks0,
    bonusTeam,
    penaltyTeam,
    trumpIdx,
    myTeam,
    bidderTeam,
    bidAmount,
    scores,
    targetScore,
  } = params;
  let { alpha, beta } = params;

  if (trickNumber > 8) {
    return evaluateRoundUtility({
      myTeam,
      bidderTeam,
      bidAmount,
      tricks0,
      bonusTeam: (bonusTeam === -1 ? 0 : bonusTeam) as TeamIndex,
      penaltyTeam: (penaltyTeam === -1 ? 0 : penaltyTeam) as TeamIndex,
      scores,
      targetScore,
    });
  }

  const isMax = (turnSeat & 1) === myTeam;
  const hand = hands[turnSeat];
  let lMask = legalMask(hand, leadSuitIdx);

  // Deduplicate adjacent identical ranks in this determinization (excluding special bits)
  const otherMask = hands[0] | hands[1] | hands[2] | hands[3];
  let filtered = 0;
  let m = lMask;
  while (m !== 0) {
    const bit = lowestBitInByte(m);
    m &= m - 1;
    const sIdx = bit >> 3;
    const r = bit & 7;
    if (bit !== BONUS_BIT && bit !== PENALTY_BIT && r > 0) {
      const lowerBit = sIdx * 8 + (r - 1);
      if ((lMask & (1 << lowerBit)) !== 0 && lowerBit !== BONUS_BIT && lowerBit !== PENALTY_BIT) {
        // Adjacent lower card in same hand & neither is special -> only need to search one
        continue;
      }
      // Also check if lower ranks exist in other hands? Actually if `lowerBit` is also in `lMask`,
      // NO card in any other hand can sit strictly between `r` and `r-1`! So they are 100% identical!
    }
    filtered |= 1 << bit;
  }
  if (filtered !== 0) lMask = filtered;

  let bestVal = isMax ? -1e9 : 1e9;
  const nextPos = trickPos + 1;
  const nextSeatIdx = ((turnSeat + 1) & 3) as SeatIndex;

  let iter = lMask;
  while (iter !== 0) {
    // Search higher cards first for better alpha-beta cutoffs
    const bit = 31 - Math.clz32(iter);
    iter &= ~(1 << bit);

    hands[turnSeat] = hand & ~(1 << bit);

    const newLead = trickPos === 0 ? bit >> 3 : leadSuitIdx;
    const wins = trickPos === 0 || bitWinsOver(bit, curBestBit, newLead, trumpIdx);
    const nextBest = wins ? bit : curBestBit;
    const nextWinner = wins ? turnSeat : curWinnerSeat;
    const hasBonus = trickHasBonus || bit === BONUS_BIT;
    const hasPenalty = trickHasPenalty || bit === PENALTY_BIT;

    let val: number;
    if (nextPos === 4) {
      const wTeam = (nextWinner & 1) as TeamIndex;
      val = solveEndgame({
        hands,
        turnSeat: nextWinner,
        trickPos: 0,
        leadSuitIdx: -1,
        curBestBit: 0,
        curWinnerSeat: nextWinner,
        trickHasBonus: false,
        trickHasPenalty: false,
        trickNumber: trickNumber + 1,
        tricks0: tricks0 + (wTeam === 0 ? 1 : 0),
        bonusTeam: hasBonus ? wTeam : bonusTeam,
        penaltyTeam: hasPenalty ? wTeam : penaltyTeam,
        trumpIdx,
        myTeam,
        bidderTeam,
        bidAmount,
        scores,
        targetScore,
        alpha,
        beta,
      });
    } else {
      val = solveEndgame({
        hands,
        turnSeat: nextSeatIdx,
        trickPos: nextPos,
        leadSuitIdx: newLead,
        curBestBit: nextBest,
        curWinnerSeat: nextWinner,
        trickHasBonus: hasBonus,
        trickHasPenalty: hasPenalty,
        trickNumber,
        tricks0,
        bonusTeam,
        penaltyTeam,
        trumpIdx,
        myTeam,
        bidderTeam,
        bidAmount,
        scores,
        targetScore,
        alpha,
        beta,
      });
    }

    hands[turnSeat] = hand;

    if (isMax) {
      if (val > bestVal) bestVal = val;
      if (val > alpha) alpha = val;
      if (alpha >= beta) break;
    } else {
      if (val < bestVal) bestVal = val;
      if (val < beta) beta = val;
      if (alpha >= beta) break;
    }
  }

  void otherMask;
  return bestVal;
}

/**
 * Simulate from a given mid-trick state to the end of the round.
 * Uses fast tactical rollout for tricks 1..5, then switches to exact Alpha-Beta Minimax at trick 6!
 */
function simulateRound(params: {
  hands: [number, number, number, number];
  turnSeat: SeatIndex;
  trickPos: number;
  leadSuitIdx: number;
  curBestBit: number;
  curWinnerSeat: SeatIndex;
  trickHasBonus: boolean;
  trickHasPenalty: boolean;
  trickNumber: number;
  tricks0: number;
  bonusTeam: TeamIndex | -1;
  penaltyTeam: TeamIndex | -1;
  trumpIdx: number;
  myTeam: TeamIndex;
  bidderTeam: TeamIndex;
  bidAmount: number;
  scores: [number, number];
  targetScore: number;
  playedMask: number;
  useEndgameExact: boolean;
}): number {
  const hands: [number, number, number, number] = [
    params.hands[0],
    params.hands[1],
    params.hands[2],
    params.hands[3],
  ];
  let turnSeat = params.turnSeat;
  let trickPos = params.trickPos;
  let leadSuitIdx = params.leadSuitIdx;
  let curBestBit = params.curBestBit;
  let curWinnerSeat = params.curWinnerSeat;
  let trickHasBonus = params.trickHasBonus;
  let trickHasPenalty = params.trickHasPenalty;
  let trickNumber = params.trickNumber;
  let tricks0 = params.tricks0;
  let bonusTeam = params.bonusTeam;
  let penaltyTeam = params.penaltyTeam;
  let playedMask = params.playedMask;

  while (trickNumber <= 8) {
    if (params.useEndgameExact && trickNumber >= 6) {
      return solveEndgame({
        hands,
        turnSeat,
        trickPos,
        leadSuitIdx,
        curBestBit,
        curWinnerSeat,
        trickHasBonus,
        trickHasPenalty,
        trickNumber,
        tricks0,
        bonusTeam,
        penaltyTeam,
        trumpIdx: params.trumpIdx,
        myTeam: params.myTeam,
        bidderTeam: params.bidderTeam,
        bidAmount: params.bidAmount,
        scores: params.scores,
        targetScore: params.targetScore,
        alpha: -1e9,
        beta: 1e9,
      });
    }

    const bit = chooseRolloutCard({
      seat: turnSeat,
      hands,
      trumpIdx: params.trumpIdx,
      trickPos,
      leadSuitIdx,
      curBestBit,
      curWinnerSeat,
      trickHasBonus,
      trickHasPenalty,
      bidderTeam: params.bidderTeam,
      playedMask,
    });

    hands[turnSeat] &= ~(1 << bit);
    playedMask |= 1 << bit;

    if (trickPos === 0) {
      leadSuitIdx = bit >> 3;
      curBestBit = bit;
      curWinnerSeat = turnSeat;
    } else if (bitWinsOver(bit, curBestBit, leadSuitIdx, params.trumpIdx)) {
      curBestBit = bit;
      curWinnerSeat = turnSeat;
    }

    if (bit === BONUS_BIT) trickHasBonus = true;
    if (bit === PENALTY_BIT) trickHasPenalty = true;
    trickPos += 1;

    if (trickPos === 4) {
      const wTeam = (curWinnerSeat & 1) as TeamIndex;
      if (wTeam === 0) tricks0 += 1;
      if (trickHasBonus) bonusTeam = wTeam;
      if (trickHasPenalty) penaltyTeam = wTeam;

      trickNumber += 1;
      turnSeat = curWinnerSeat;
      trickPos = 0;
      leadSuitIdx = -1;
      curBestBit = 0;
      trickHasBonus = false;
      trickHasPenalty = false;
    } else {
      turnSeat = ((turnSeat + 1) & 3) as SeatIndex;
    }
  }

  return evaluateRoundUtility({
    myTeam: params.myTeam,
    bidderTeam: params.bidderTeam,
    bidAmount: params.bidAmount,
    tricks0,
    bonusTeam: (bonusTeam === -1 ? 0 : bonusTeam) as TeamIndex,
    penaltyTeam: (penaltyTeam === -1 ? 0 : penaltyTeam) as TeamIndex,
    scores: params.scores,
    targetScore: params.targetScore,
  });
}

/**
 * Sample a valid 3-opponent deal respecting remaining card counts and exact observed suit voids.
 */
function sampleDeterminization(params: {
  mySeat: SeatIndex;
  myHandMask: number;
  unseenBits: number[];
  otherSeats: [SeatIndex, SeatIndex, SeatIndex];
  needs: [number, number, number];
  voidMasks: [number, number, number, number];
  rng: { seed: number };
}): [number, number, number, number] {
  const { mySeat, myHandMask, unseenBits, otherSeats, needs, voidMasks, rng } = params;
  const n = unseenBits.length;

  for (let attempt = 0; attempt < 6; attempt++) {
    // Shuffle unseen bits
    const shuffled = [...unseenBits];
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(nextRand(rng) * (i + 1));
      const tmp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = tmp;
    }

    // Order most-constrained cards first (fewest allowed seats)
    const buckets: [number[], number[], number[], number[]] = [[], [], [], []];
    for (let i = 0; i < n; i++) {
      const bit = shuffled[i];
      const sBit = 1 << (bit >> 3);
      let allowedCount = 0;
      for (let k = 0; k < 3; k++) {
        if (needs[k] > 0 && (voidMasks[otherSeats[k]] & sBit) === 0) allowedCount++;
      }
      buckets[allowedCount].push(bit);
    }
    const ordered = [...buckets[1], ...buckets[2], ...buckets[3], ...buckets[0]];

    const hands: [number, number, number, number] = [0, 0, 0, 0];
    hands[mySeat] = myHandMask;
    const rem: [number, number, number] = [needs[0], needs[1], needs[2]];
    let failed = false;

    for (let i = 0; i < ordered.length; i++) {
      const bit = ordered[i];
      const sBit = 1 << (bit >> 3);
      let totalWeight = 0;
      const weights = [0, 0, 0];

      for (let k = 0; k < 3; k++) {
        if (rem[k] > 0 && (voidMasks[otherSeats[k]] & sBit) === 0) {
          weights[k] = rem[k];
          totalWeight += rem[k];
        }
      }

      if (totalWeight === 0) {
        failed = true;
        break;
      }

      let pick = nextRand(rng) * totalWeight;
      let chosenK = 0;
      for (let k = 0; k < 3; k++) {
        if (weights[k] === 0) continue;
        pick -= weights[k];
        if (pick <= 0) {
          chosenK = k;
          break;
        }
        chosenK = k;
      }

      hands[otherSeats[chosenK]] |= 1 << bit;
      rem[chosenK] -= 1;
    }

    if (!failed) return hands;
  }

  // Fallback without void constraint if rare corner conflict occurs
  const shuffled = [...unseenBits];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(nextRand(rng) * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  const hands: [number, number, number, number] = [0, 0, 0, 0];
  hands[mySeat] = myHandMask;
  let cursor = 0;
  for (let k = 0; k < 3; k++) {
    for (let c = 0; c < needs[k]; c++) {
      hands[otherSeats[k]] |= 1 << shuffled[cursor++];
    }
  }
  return hands;
}

/**
 * Evaluate our 8-card hand via bitmask simulations across candidate trump suits.
 */
function simulateBidSuitDistribution(params: {
  seat: SeatIndex;
  hand: Card[];
  scores: [number, number];
  targetScore: number;
  roundNumber: number;
}): Map<Suit, { rawMyList: number[]; rawOppList: number[]; meanMy: number; meanOpp: number }> {
  const { seat, hand, scores, targetScore, roundNumber } = params;
  let myMask = 0;
  for (const c of hand) myMask |= 1 << cardToBit(c);

  const unseenBits: number[] = [];
  for (let b = 0; b < 32; b++) {
    if ((myMask & (1 << b)) === 0) unseenBits.push(b);
  }

  const otherSeats: [SeatIndex, SeatIndex, SeatIndex] = [
    ((seat + 1) & 3) as SeatIndex,
    ((seat + 2) & 3) as SeatIndex,
    ((seat + 3) & 3) as SeatIndex,
  ];
  const voidMasks: [number, number, number, number] = [0, 0, 0, 0];
  const rng = { seed: hashSeed([myMask, seat, roundNumber, scores[0], scores[1]]) };

  const heldSuits = SUITS.filter((s) => suitMask(myMask, SUIT_TO_IDX[s]) !== 0);
  const SAMPLES = 18;
  const results = new Map<
    Suit,
    { rawMyList: number[]; rawOppList: number[]; meanMy: number; meanOpp: number }
  >();

  // Pre-sample deals once so all suits are compared on identical deals (variance reduction!)
  const deals: Array<[number, number, number, number]> = [];
  for (let i = 0; i < SAMPLES; i++) {
    deals.push(
      sampleDeterminization({
        mySeat: seat,
        myHandMask: myMask,
        unseenBits,
        otherSeats,
        needs: [8, 8, 8],
        voidMasks,
        rng,
      })
    );
  }

  const myTeam = (seat & 1) as TeamIndex;

  for (const suit of heldSuits) {
    const tIdx = SUIT_TO_IDX[suit];
    const rawMyList: number[] = [];
    const rawOppList: number[] = [];
    let sumMy = 0;
    let sumOpp = 0;

    // Pick a solid opening lead card in that suit (highest non-special if available)
    const sMask = suitMask(myMask, tIdx);
    const nonSpecialMask =
      tIdx === 0 ? sMask & ~1 : tIdx === 2 ? sMask & ~1 : sMask;
    const leadRank = nonSpecialMask !== 0 ? highestBitInByte(nonSpecialMask) : highestBitInByte(sMask);
    const leadBit = tIdx * 8 + leadRank;

    for (let d = 0; d < SAMPLES; d++) {
      const hands: [number, number, number, number] = [
        deals[d][0],
        deals[d][1],
        deals[d][2],
        deals[d][3],
      ];
      hands[seat] &= ~(1 << leadBit);

      // Run fast rollout from trick 1 pos 1 (avoid exact minimax in bidding for ultra-low latency)
      let turnSeat = ((seat + 1) & 3) as SeatIndex;
      let trickPos = 1;
      let leadSuitIdx = tIdx;
      let curBestBit = leadBit;
      let curWinnerSeat = seat;
      let trickHasBonus = leadBit === BONUS_BIT;
      let trickHasPenalty = leadBit === PENALTY_BIT;
      let trickNumber = 1;
      let tricks0 = 0;
      let bonusTeam: TeamIndex = 0;
      let penaltyTeam: TeamIndex = 0;
      let playedMask = 1 << leadBit;

      while (trickNumber <= 8) {
        const bit = chooseRolloutCard({
          seat: turnSeat,
          hands,
          trumpIdx: tIdx,
          trickPos,
          leadSuitIdx,
          curBestBit,
          curWinnerSeat,
          trickHasBonus,
          trickHasPenalty,
          bidderTeam: myTeam,
          playedMask,
        });
        hands[turnSeat] &= ~(1 << bit);
        playedMask |= 1 << bit;

        if (trickPos === 0) {
          leadSuitIdx = bit >> 3;
          curBestBit = bit;
          curWinnerSeat = turnSeat;
        } else if (bitWinsOver(bit, curBestBit, leadSuitIdx, tIdx)) {
          curBestBit = bit;
          curWinnerSeat = turnSeat;
        }
        if (bit === BONUS_BIT) trickHasBonus = true;
        if (bit === PENALTY_BIT) trickHasPenalty = true;
        trickPos += 1;

        if (trickPos === 4) {
          const wTeam = (curWinnerSeat & 1) as TeamIndex;
          if (wTeam === 0) tricks0 += 1;
          if (trickHasBonus) bonusTeam = wTeam;
          if (trickHasPenalty) penaltyTeam = wTeam;
          trickNumber += 1;
          turnSeat = curWinnerSeat;
          trickPos = 0;
          leadSuitIdx = -1;
          curBestBit = 0;
          trickHasBonus = false;
          trickHasPenalty = false;
        } else {
          turnSeat = ((turnSeat + 1) & 3) as SeatIndex;
        }
      }

      const raw0 = tricks0 + (bonusTeam === 0 ? 5 : 0) - (penaltyTeam === 0 ? 3 : 0);
      const raw1 = 8 - tricks0 + (bonusTeam === 1 ? 5 : 0) - (penaltyTeam === 1 ? 3 : 0);
      const rMy = myTeam === 0 ? raw0 : raw1;
      const rOpp = myTeam === 0 ? raw1 : raw0;
      rawMyList.push(rMy);
      rawOppList.push(rOpp);
      sumMy += rMy;
      sumOpp += rOpp;
    }

    results.set(suit, {
      rawMyList,
      rawOppList,
      meanMy: sumMy / SAMPLES,
      meanOpp: sumOpp / SAMPLES,
    });
  }

  void targetScore;
  return results;
}

export function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const { seat, dealerSeat, bids, highestBid, hand, scores, roundNumber, targetScore } = ctx;
  const isFirstBidder = bids.length === 0;
  const isDealer = seat === dealerSeat;
  const myTeam = (seat & 1) as TeamIndex;
  const oppTeam = (1 - myTeam) as TeamIndex;
  const pSeat = ((seat + 2) & 3) as SeatIndex;

  const suitDist = simulateBidSuitDistribution({
    seat,
    hand,
    scores,
    targetScore,
    roundNumber,
  });

  // For each bid k in 1..12, find the best trump suit's expected match utility
  const bestUtilityForBid = (bidAmt: number): number => {
    let best = -1e9;
    for (const data of suitDist.values()) {
      const n = data.rawMyList.length;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const rMy = data.rawMyList[i];
        const rOpp = data.rawOppList[i];
        const made = rMy >= bidAmt;
        const ptsMy = made ? rMy : -bidAmt;
        const newMy = scores[myTeam] + ptsMy;
        const newOpp = scores[oppTeam] + rOpp;
        let winBonus = 0;
        if (newMy >= targetScore || newOpp >= targetScore) {
          let w: TeamIndex;
          if (newMy >= targetScore && newOpp >= targetScore) {
            w = made ? myTeam : newMy !== newOpp ? (newMy > newOpp ? myTeam : oppTeam) : oppTeam;
          } else {
            w = newMy >= targetScore ? myTeam : oppTeam;
          }
          winBonus = w === myTeam ? 26 : -26;
        }
        sum += winBonus + (ptsMy - rOpp);
      }
      const avg = sum / n;
      if (avg > best) best = avg;
    }
    return best;
  };

  // Estimate baseline utility of passing (letting current highest bidder play, or next seat open)
  let passUtility = -0.5;
  if (highestBid) {
    const curBidderTeam = (highestBid.seat & 1) as TeamIndex;
    if (curBidderTeam === myTeam) {
      // Partner currently holds the bid -> passing lets partner set trump and play
      passUtility = highestBid.amount * 0.65;
    } else {
      // Opponent holds the bid -> typically opponent makes ~bid + 0.5 and we get 10 - opp - 1.5
      passUtility = 10 - highestBid.amount - 2.0 - highestBid.amount;
      if (scores[oppTeam] + highestBid.amount >= targetScore) {
        passUtility -= 18;
      }
    }
  }

  // Evaluate all legal bids 1..12
  let bestBid = -1;
  let bestBidUtil = -1e9;

  for (let amt = 1; amt <= 12; amt++) {
    const check = isBidLegal({
      seat,
      dealerSeat,
      bidsCount: bids.length,
      highestBid,
      pass: false,
      amount: amt,
    });
    if (!check.ok) continue;

    let util = bestUtilityForBid(amt);
    // If partner already holds the highest bid, avoid stealing unless significantly stronger!
    if (highestBid && highestBid.seat === pSeat) {
      util -= 2.2;
    }
    // Slight bonus for closing the game cleanly when close to targetScore
    if (scores[myTeam] + amt >= targetScore) {
      util += 1.0;
    }

    if (util > bestBidUtil) {
      bestBidUtil = util;
      bestBid = amt;
    }
  }

  if (isFirstBidder) {
    // First bidder cannot pass: pick optimal bid, nudging toward a safe opening (at least 3-4 if decent)
    return { pass: false, amount: bestBid >= 1 ? bestBid : 1 };
  }

  if (isDealer && highestBid === null) {
    return { pass: false, amount: bestBid >= 1 ? bestBid : 1 };
  }

  // If dealer can match an opponent's bid with a better or equal utility, take it!
  if (bestBid >= 1 && bestBidUtil > passUtility) {
    return { pass: false, amount: bestBid };
  }

  return { pass: true };
}

export function decideCard(ctx: ModelCardContext): string {
  const {
    seat,
    bidderSeat,
    bidAmount,
    hand,
    legalCardIds,
    trumpSuit,
    currentTrick,
    trickNumber,
    tricksWon,
    tricksHistory,
    playedCards,
    scores,
    roundNumber,
    targetScore,
    capturedBonusTeam,
    capturedPenaltyTeam,
  } = ctx;

  if (legalCardIds.length === 1) {
    return legalCardIds[0];
  }

  const legalSet = new Set(legalCardIds);
  const legalCards = hand.filter((c) => legalSet.has(c.id));

  let myHandMask = 0;
  for (const c of hand) myHandMask |= 1 << cardToBit(c);

  let playedMask = 0;
  for (const c of playedCards) playedMask |= 1 << cardToBit(c);

  // Deduplicate strategically identical cards
  const candidateBits = deduplicateEquivalentLegalBits(legalCards, myHandMask, playedMask);
  if (candidateBits.length === 1) {
    return bitToCardId(candidateBits[0]);
  }

  // Infer exact suit voids from completed tricks of the current round AND current trick
  const voidMasks: [number, number, number, number] = [0, 0, 0, 0];
  for (const trick of tricksHistory) {
    if (trick.roundNumber !== roundNumber || trick.cards.length === 0) continue;
    const leadS = SUIT_TO_IDX[trick.cards[0].card.suit];
    for (let i = 1; i < trick.cards.length; i++) {
      const tc = trick.cards[i];
      if (SUIT_TO_IDX[tc.card.suit] !== leadS) {
        voidMasks[tc.seat] |= 1 << leadS;
      }
    }
  }
  if (currentTrick.length > 0) {
    const leadS = SUIT_TO_IDX[currentTrick[0].card.suit];
    for (let i = 1; i < currentTrick.length; i++) {
      const tc = currentTrick[i];
      if (SUIT_TO_IDX[tc.card.suit] !== leadS) {
        voidMasks[tc.seat] |= 1 << leadS;
      }
    }
  }

  // Compute remaining hand sizes for the 3 other seats
  const playedThisTrick = new Set<SeatIndex>(currentTrick.map((t) => t.seat));
  const cardsLeftBase = 8 - trickNumber + 1;
  const otherSeats: [SeatIndex, SeatIndex, SeatIndex] = [
    ((seat + 1) & 3) as SeatIndex,
    ((seat + 2) & 3) as SeatIndex,
    ((seat + 3) & 3) as SeatIndex,
  ];
  const needs: [number, number, number] = [
    cardsLeftBase - (playedThisTrick.has(otherSeats[0]) ? 1 : 0),
    cardsLeftBase - (playedThisTrick.has(otherSeats[1]) ? 1 : 0),
    cardsLeftBase - (playedThisTrick.has(otherSeats[2]) ? 1 : 0),
  ];

  const unseenBits: number[] = [];
  const knownMask = myHandMask | playedMask;
  for (let b = 0; b < 32; b++) {
    if ((knownMask & (1 << b)) === 0) unseenBits.push(b);
  }

  const fixedTrumpIdx = trumpSuit !== null ? SUIT_TO_IDX[trumpSuit] : -1;
  const myTeam = (seat & 1) as TeamIndex;
  const bidderTeam = (bidderSeat & 1) as TeamIndex;

  // Current trick state before our move
  const trickPosBefore = currentTrick.length;
  let leadSuitIdx = -1;
  let curBestBit = 0;
  let curWinnerSeat = seat;
  let trickHasBonus = false;
  let trickHasPenalty = false;

  if (trickPosBefore > 0) {
    leadSuitIdx = SUIT_TO_IDX[currentTrick[0].card.suit];
    curBestBit = cardToBit(currentTrick[0].card);
    curWinnerSeat = currentTrick[0].seat;
    if (curBestBit === BONUS_BIT) trickHasBonus = true;
    if (curBestBit === PENALTY_BIT) trickHasPenalty = true;

    for (let i = 1; i < trickPosBefore; i++) {
      const bit = cardToBit(currentTrick[i].card);
      if (bit === BONUS_BIT) trickHasBonus = true;
      if (bit === PENALTY_BIT) trickHasPenalty = true;
      if (bitWinsOver(bit, curBestBit, leadSuitIdx, fixedTrumpIdx)) {
        curBestBit = bit;
        curWinnerSeat = currentTrick[i].seat;
      }
    }
  }

  const rng = { seed: hashSeed([myHandMask, playedMask, seat, trickNumber, roundNumber]) };

  // Choose sample count cleanly within Cloudflare CPU limits (< 3ms total)
  const numSamples = trickNumber >= 6 ? 16 : trickNumber >= 4 ? 22 : 20;
  const deals: Array<[number, number, number, number]> = [];
  for (let i = 0; i < numSamples; i++) {
    deals.push(
      sampleDeterminization({
        mySeat: seat,
        myHandMask,
        unseenBits,
        otherSeats,
        needs,
        voidMasks,
        rng,
      })
    );
  }

  let bestBit = candidateBits[0];
  let bestAvgScore = -1e9;

  for (const candBit of candidateBits) {
    const simTrumpIdx =
      fixedTrumpIdx >= 0
        ? fixedTrumpIdx
        : trickNumber === 1 && trickPosBefore === 0
          ? candBit >> 3
          : -1;

    let totalScore = 0;

    for (let d = 0; d < numSamples; d++) {
      const hands: [number, number, number, number] = [
        deals[d][0],
        deals[d][1],
        deals[d][2],
        deals[d][3],
      ];

      // Apply candidate move
      hands[seat] &= ~(1 << candBit);
      const nextPlayedMask = playedMask | (1 << candBit);
      const newLead = trickPosBefore === 0 ? candBit >> 3 : leadSuitIdx;
      const wins =
        trickPosBefore === 0 || bitWinsOver(candBit, curBestBit, newLead, simTrumpIdx);
      const nextBest = wins ? candBit : curBestBit;
      const nextWinner = wins ? seat : curWinnerSeat;
      const hasBonus = trickHasBonus || candBit === BONUS_BIT;
      const hasPenalty = trickHasPenalty || candBit === PENALTY_BIT;

      let val: number;
      if (trickPosBefore + 1 === 4) {
        const wTeam = (nextWinner & 1) as TeamIndex;
        val = simulateRound({
          hands,
          turnSeat: nextWinner,
          trickPos: 0,
          leadSuitIdx: -1,
          curBestBit: 0,
          curWinnerSeat: nextWinner,
          trickHasBonus: false,
          trickHasPenalty: false,
          trickNumber: trickNumber + 1,
          tricks0: tricksWon[0] + (wTeam === 0 ? 1 : 0),
          bonusTeam: hasBonus ? wTeam : (capturedBonusTeam ?? -1),
          penaltyTeam: hasPenalty ? wTeam : (capturedPenaltyTeam ?? -1),
          trumpIdx: simTrumpIdx,
          myTeam,
          bidderTeam,
          bidAmount,
          scores,
          targetScore,
          playedMask: nextPlayedMask,
          useEndgameExact: true,
        });
      } else {
        val = simulateRound({
          hands,
          turnSeat: ((seat + 1) & 3) as SeatIndex,
          trickPos: trickPosBefore + 1,
          leadSuitIdx: newLead,
          curBestBit: nextBest,
          curWinnerSeat: nextWinner,
          trickHasBonus: hasBonus,
          trickHasPenalty: hasPenalty,
          trickNumber,
          tricks0: tricksWon[0],
          bonusTeam: capturedBonusTeam ?? -1,
          penaltyTeam: capturedPenaltyTeam ?? -1,
          trumpIdx: simTrumpIdx,
          myTeam,
          bidderTeam,
          bidAmount,
          scores,
          targetScore,
          playedMask: nextPlayedMask,
          useEndgameExact: true,
        });
      }

      totalScore += val;
    }

    const avg = totalScore / numSamples;
    if (avg > bestAvgScore) {
      bestAvgScore = avg;
      bestBit = candBit;
    }
  }

  return bitToCardId(bestBit);
}

export const gem4HydroHigh2512: AIModel = {
  id: 'gem-4-hydro-high-2512',
  name: 'Hydro',
  authorModel: 'gem-4-hydro-high-2512',
  description:
    'IA Kaiser haute performance (inférence des coupes, PIMC bitmask + solveur exact Alpha-Beta en fin de manche)',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default gem4HydroHigh2512;
