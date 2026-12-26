import type { Card, Suit } from '../../shared/types';
import { isBidLegal } from '../kaiser';
import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

const SUITS: Suit[] = ['FR', 'RU', 'DE', 'EN'];
const SUIT_IDX: Record<Suit, number> = { FR: 0, RU: 1, DE: 2, EN: 3 };
const BONUS_CODE = 0; // 0FR (+5)
const PENALTY_CODE = 16; // 0DE (-3)

// Fast deterministic-seeding PRNG (xorshift32)
let rngState = 0x9e3779b9;
function nextRand(): number {
  let x = rngState;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  rngState = x >>> 0;
  return rngState;
}

function seedRng(seed: number): void {
  rngState = (seed ^ 0x6d2b79f5) >>> 0 || 1;
}

function encodeCard(c: Card): number {
  return SUIT_IDX[c.suit] * 8 + Number(c.rank);
}

function decodeCardId(code: number): string {
  const suit = SUITS[code >> 3];
  const rank = code & 7;
  return `${rank}${suit}`;
}

function trickWinner4(
  s0: number,
  c0: number,
  s1: number,
  c1: number,
  s2: number,
  c2: number,
  s3: number,
  c3: number,
  trumpIdx: number
): number {
  const leadSuit = c0 >> 3;
  const power = (c: number): number => {
    const suit = c >> 3;
    const rank = c & 7;
    if (suit === trumpIdx) return 100 + rank;
    if (suit === leadSuit) return 10 + rank;
    return -1;
  };
  let bestSeat = s0;
  let bestP = power(c0);
  const p1 = power(c1);
  if (p1 > bestP) {
    bestP = p1;
    bestSeat = s1;
  }
  const p2 = power(c2);
  if (p2 > bestP) {
    bestP = p2;
    bestSeat = s2;
  }
  const p3 = power(c3);
  if (p3 > bestP) {
    bestSeat = s3;
  }
  return bestSeat;
}

function legalIndices(hand: number[], leadSuit: number): number[] {
  if (leadSuit < 0) return hand.map((_, i) => i);
  const follow: number[] = [];
  for (let i = 0; i < hand.length; i++) {
    if (hand[i] >> 3 === leadSuit) follow.push(i);
  }
  return follow.length > 0 ? follow : hand.map((_, i) => i);
}

// Fast smart rollout policy for PIMC simulations
function rolloutPick(
  hand: number[],
  seat: number,
  trickSeats: number[],
  trickCards: number[],
  trumpIdx: number
): number {
  const leadSuit = trickCards.length > 0 ? trickCards[0] >> 3 : -1;
  const legals = legalIndices(hand, leadSuit);
  if (legals.length === 1) return legals[0];

  // Leading
  if (trickCards.length === 0) {
    let bestI = legals[0];
    let bestScore = -1e9;
    for (const i of legals) {
      const c = hand[i];
      const rank = c & 7;
      const suit = c >> 3;
      let sc = rank;
      if (c === BONUS_CODE) sc -= 20;
      if (c === PENALTY_CODE) sc -= 12;
      if (suit === trumpIdx) sc += rank >= 6 ? 4 : -3;
      else if (rank === 7) sc += 5;
      if (sc > bestScore) {
        bestScore = sc;
        bestI = i;
      }
    }
    return bestI;
  }

  // Following / discarding
  const myTeam = seat & 1;
  const partner = (seat + 2) & 3;
  const isLast = trickCards.length === 3;
  const hasBonus = trickCards.includes(BONUS_CODE);
  const hasPenalty = trickCards.includes(PENALTY_CODE);

  // Determine current winner
  let curWinSeat = trickSeats[0];
  let curBestP = (trickCards[0] >> 3 === trumpIdx ? 100 : 10) + (trickCards[0] & 7);
  for (let k = 1; k < trickCards.length; k++) {
    const c = trickCards[k];
    const s = c >> 3;
    const p = s === trumpIdx ? 100 + (c & 7) : s === leadSuit ? 10 + (c & 7) : -1;
    if (p > curBestP) {
      curBestP = p;
      curWinSeat = trickSeats[k];
    }
  }
  const partnerWinning = curWinSeat === partner;

  let bestI = legals[0];
  let bestScore = -1e9;
  for (const i of legals) {
    const c = hand[i];
    const s = c >> 3;
    const rank = c & 7;
    const p = s === trumpIdx ? 100 + rank : s === leadSuit ? 10 + rank : -1;
    const iWin = p > curBestP;
    const trickPts = 1 + (hasBonus || c === BONUS_CODE ? 5 : 0) + (hasPenalty || c === PENALTY_CODE ? -3 : 0);

    let sc = 0;
    if (partnerWinning && (isLast || curBestP >= 17)) {
      if (iWin) sc -= 8;
      else {
        sc += 8;
        if (c === BONUS_CODE && !hasPenalty) sc += 25;
        if (c === PENALTY_CODE) sc -= 20;
      }
    } else if (iWin) {
      sc += trickPts * 3.5;
      if (s === trumpIdx) sc -= 1.5;
    } else {
      sc -= trickPts * (partnerWinning ? -1.5 : 3.0);
      if (c === BONUS_CODE) sc -= 30;
      if (c === PENALTY_CODE && !partnerWinning) sc += 16;
    }
    sc -= rank * 0.4 + (s === trumpIdx ? 1.8 : 0);
    if (sc > bestScore) {
      bestScore = sc;
      bestI = i;
    }
  }
  return bestI;
}

function roundUtility(
  myTeam: number,
  bidderTeam: number,
  bidAmount: number,
  team0Raw: number,
  team1Raw: number,
  scores: [number, number],
  targetScore: number
): number {
  const t0Pts = bidderTeam === 0 ? (team0Raw >= bidAmount ? team0Raw : -bidAmount) : team0Raw;
  const t1Pts = bidderTeam === 1 ? (team1Raw >= bidAmount ? team1Raw : -bidAmount) : team1Raw;
  const myPts = myTeam === 0 ? t0Pts : t1Pts;
  const oppPts = myTeam === 0 ? t1Pts : t0Pts;
  const myNew = scores[myTeam] + myPts;
  const oppNew = scores[1 - myTeam] + oppPts;

  let util = myPts - oppPts;
  if (myNew >= targetScore && myNew >= oppNew) util += 28;
  else if (oppNew >= targetScore && oppNew > myNew) util -= 28;
  return util;
}

function simulateRestOfRound(
  hands: number[][],
  leadSeat: number,
  initSeats: number[],
  initCards: number[],
  trumpIdx: number,
  tricksWon0: number,
  tricksWon1: number,
  bonusTeam: number,
  penaltyTeam: number
): [number, number] {
  let t0 = tricksWon0;
  let t1 = tricksWon1;
  let bTeam = bonusTeam;
  let pTeam = penaltyTeam;
  let curLead = leadSeat;

  // Finish current partial trick if any
  if (initCards.length > 0) {
    const seats = [...initSeats];
    const cards = [...initCards];
    while (cards.length < 4) {
      const s = (seats[seats.length - 1] + 1) & 3;
      const idx = rolloutPick(hands[s], s, seats, cards, trumpIdx);
      const card = hands[s].splice(idx, 1)[0];
      seats.push(s);
      cards.push(card);
    }
    const w = trickWinner4(
      seats[0],
      cards[0],
      seats[1],
      cards[1],
      seats[2],
      cards[2],
      seats[3],
      cards[3],
      trumpIdx
    );
    const wTeam = w & 1;
    if (wTeam === 0) t0++;
    else t1++;
    if (cards.includes(BONUS_CODE)) bTeam = wTeam;
    if (cards.includes(PENALTY_CODE)) pTeam = wTeam;
    curLead = w;
  }

  // Play remaining full tricks
  while (hands[curLead].length > 0) {
    const seats: number[] = [];
    const cards: number[] = [];
    for (let k = 0; k < 4; k++) {
      const s = (curLead + k) & 3;
      const idx = rolloutPick(hands[s], s, seats, cards, trumpIdx);
      const card = hands[s].splice(idx, 1)[0];
      seats.push(s);
      cards.push(card);
    }
    const w = trickWinner4(
      seats[0],
      cards[0],
      seats[1],
      cards[1],
      seats[2],
      cards[2],
      seats[3],
      cards[3],
      trumpIdx
    );
    const wTeam = w & 1;
    if (wTeam === 0) t0++;
    else t1++;
    if (cards.includes(BONUS_CODE)) bTeam = wTeam;
    if (cards.includes(PENALTY_CODE)) pTeam = wTeam;
    curLead = w;
  }

  const raw0 = t0 + (bTeam === 0 ? 5 : 0) + (pTeam === 0 ? -3 : 0);
  const raw1 = t1 + (bTeam === 1 ? 5 : 0) + (pTeam === 1 ? -3 : 0);
  return [raw0, raw1];
}

function sampleHands(
  mySeat: number,
  myCards: number[],
  unseenPool: number[],
  neededCounts: number[],
  voidMasks: number[]
): number[][] {
  const pool = [...unseenPool];
  // Try a few times to satisfy void constraints cleanly
  for (let attempt = 0; attempt < 6; attempt++) {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = nextRand() % (i + 1);
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }

    const hands: number[][] = [[], [], [], []];
    hands[mySeat] = [...myCards];
    const remaining: number[] = [];

    for (const c of pool) {
      const suitBit = 1 << (c >> 3);
      let placed = false;
      // Assign to a seat that still needs cards and is not void in this suit
      const start = nextRand() & 3;
      for (let k = 0; k < 4; k++) {
        const s = (start + k) & 3;
        if (s === mySeat) continue;
        if (hands[s].length < neededCounts[s] && (voidMasks[s] & suitBit) === 0) {
          hands[s].push(c);
          placed = true;
          break;
        }
      }
      if (!placed) remaining.push(c);
    }

    if (remaining.length === 0) return hands;
    if (attempt === 5) {
      for (const c of remaining) {
        for (let s = 0; s < 4; s++) {
          if (s !== mySeat && hands[s].length < neededCounts[s]) {
            hands[s].push(c);
            break;
          }
        }
      }
      return hands;
    }
  }
  return [[], [], [], []];
}

function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const myTeam = ctx.seat & 1;
  const myCards = ctx.hand.map(encodeCard);
  const mySet = new Set(myCards);
  const unseen: number[] = [];
  for (let c = 0; c < 32; c++) {
    if (!mySet.has(c)) unseen.push(c);
  }

  seedRng(ctx.roundNumber * 997 + ctx.seat * 131 + myCards.reduce((a, b) => a + b * 17, 0));

  // Pick our best trump suit by simulating 24 random deals per suit
  const SIMS = 24;
  const sampleDeals: number[][][] = [];
  const counts = [8, 8, 8, 8];
  const zeroVoids = [0, 0, 0, 0];
  for (let i = 0; i < SIMS; i++) {
    sampleDeals.push(sampleHands(ctx.seat, myCards, unseen, counts, zeroVoids));
  }

  let bestTrump = 0;
  let bestAvgRaw = -Infinity;
  const rawResultsBySuit: Array<Array<[number, number]>> = [[], [], [], []];

  for (let t = 0; t < 4; t++) {
    let sumRaw = 0;
    for (let i = 0; i < SIMS; i++) {
      const h = sampleDeals[i].map((arr) => [...arr]);
      const res = simulateRestOfRound(h, ctx.seat, [], [], t, 0, 0, -1, -1);
      rawResultsBySuit[t].push(res);
      sumRaw += myTeam === 0 ? res[0] : res[1];
    }
    const avg = sumRaw / SIMS;
    if (avg > bestAvgRaw) {
      bestAvgRaw = avg;
      bestTrump = t;
    }
  }

  // Estimate pass utility (assuming current highest bidder or next opponent wins with ~6-7)
  const holderTeam = ctx.highestBid ? ctx.highestBid.seat & 1 : 1 - myTeam;
  const holderBid = ctx.highestBid ? ctx.highestBid.amount : 6;
  const passSamples = rawResultsBySuit[bestTrump];
  let evPass = 0;
  for (const [r0, r1] of passSamples) {
    evPass += roundUtility(myTeam, holderTeam, holderBid, r0, r1, ctx.scores, ctx.targetScore);
  }
  evPass /= SIMS;

  const mustBid = ctx.bids.length === 0;
  const minLegal = ctx.highestBid ? ctx.highestBid.amount + 1 : 1;
  let bestBid = -1;
  let bestEv = -Infinity;

  for (let amount = minLegal; amount <= 11; amount++) {
    let ev = 0;
    for (const [r0, r1] of rawResultsBySuit[bestTrump]) {
      ev += roundUtility(myTeam, myTeam, amount, r0, r1, ctx.scores, ctx.targetScore);
    }
    ev /= SIMS;
    if (ev > bestEv) {
      bestEv = ev;
      bestBid = amount;
    }
  }

  const margin = ctx.highestBid && (ctx.highestBid.seat & 1) === myTeam ? 1.5 : 0.35;
  if (bestBid >= minLegal && (mustBid || bestEv > evPass + margin)) {
    const check = isBidLegal({
      seat: ctx.seat,
      dealerSeat: ctx.dealerSeat,
      bidsCount: ctx.bids.length,
      highestBid: ctx.highestBid,
      pass: false,
      amount: bestBid,
    });
    if (check.ok) return { pass: false, amount: bestBid };
  }

  if (mustBid) {
    return { pass: false, amount: Math.max(1, Math.min(6, Math.round(bestAvgRaw))) };
  }
  return { pass: true };
}

function decideCard(ctx: ModelCardContext): string {
  const legal = ctx.hand.filter((c) => ctx.legalCardIds.includes(c.id));
  if (legal.length <= 1) return legal[0]?.id ?? ctx.legalCardIds[0];

  const myTeam = ctx.seat & 1;
  const bidderTeam = ctx.bidderSeat & 1;
  const myCards = ctx.hand.map(encodeCard);
  const legalCodes = legal.map(encodeCard);

  // Track seen cards, hand sizes, and revealed voids
  const seen = new Set<number>();
  const voidMasks = [0, 0, 0, 0];
  const playedBySeat = [0, 0, 0, 0];

  for (const t of ctx.tricksHistory) {
    if (t.cards.length === 0) continue;
    const leadS = SUIT_IDX[t.cards[0].card.suit];
    for (const tc of t.cards) {
      const code = encodeCard(tc.card);
      seen.add(code);
      playedBySeat[tc.seat]++;
      if (code >> 3 !== leadS) voidMasks[tc.seat] |= 1 << leadS;
    }
  }
  if (ctx.currentTrick.length > 0) {
    const leadS = SUIT_IDX[ctx.currentTrick[0].card.suit];
    for (const tc of ctx.currentTrick) {
      const code = encodeCard(tc.card);
      seen.add(code);
      playedBySeat[tc.seat]++;
      if (code >> 3 !== leadS) voidMasks[tc.seat] |= 1 << leadS;
    }
  }

  const mySet = new Set(myCards);
  const unseen: number[] = [];
  for (let c = 0; c < 32; c++) {
    if (!seen.has(c) && !mySet.has(c)) unseen.push(c);
  }
  const neededCounts = playedBySeat.map((p) => Math.max(0, 8 - p));
  neededCounts[ctx.seat] = myCards.length;

  seedRng(
    ctx.roundNumber * 1009 +
      ctx.trickNumber * 97 +
      ctx.seat * 31 +
      seen.size * 13 +
      myCards.reduce((a, b) => a + b, 0)
  );

  // Adaptive number of PIMC samples so total work stays fast (~3-8 ms)
  const samplesPerCard = Math.max(18, Math.min(55, Math.floor(260 / legalCodes.length)));
  const initSeats = ctx.currentTrick.map((tc) => tc.seat);
  const initCards = ctx.currentTrick.map((tc) => encodeCard(tc.card));
  const bonusTeam = ctx.capturedBonusTeam ?? -1;
  const penaltyTeam = ctx.capturedPenaltyTeam ?? -1;

  // Pre-sample deals once so all candidate moves are evaluated on the exact same deals (variance reduction!)
  const deals: number[][][] = [];
  for (let i = 0; i < samplesPerCard; i++) {
    deals.push(sampleHands(ctx.seat, myCards, unseen, neededCounts, voidMasks));
  }

  let bestCode = legalCodes[0];
  let bestAvg = -Infinity;

  for (const cand of legalCodes) {
    const trumpIdx = ctx.trumpSuit ? SUIT_IDX[ctx.trumpSuit] : cand >> 3;
    let totalUtil = 0;

    for (let i = 0; i < samplesPerCard; i++) {
      const hands = deals[i].map((arr) => [...arr]);
      const idx = hands[ctx.seat].indexOf(cand);
      if (idx >= 0) hands[ctx.seat].splice(idx, 1);

      const [r0, r1] = simulateRestOfRound(
        hands,
        ctx.seat,
        [...initSeats, ctx.seat],
        [...initCards, cand],
        trumpIdx,
        ctx.tricksWon[0],
        ctx.tricksWon[1],
        bonusTeam,
        penaltyTeam
      );
      totalUtil += roundUtility(
        myTeam,
        bidderTeam,
        ctx.bidAmount,
        r0,
        r1,
        ctx.scores,
        ctx.targetScore
      );
    }

    const avg = totalUtil / samplesPerCard;
    if (avg > bestAvg) {
      bestAvg = avg;
      bestCode = cand;
    }
  }

  return decodeCardId(bestCode);
}

export const harryBot: AIModel = {
  id: 'heuristic-harry',
  name: 'Harry',
  authorModel: 'heuristic-pimc',
  description: 'IA très forte : simulations Monte-Carlo (PIMC) et inférence des coupes',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default harryBot;
