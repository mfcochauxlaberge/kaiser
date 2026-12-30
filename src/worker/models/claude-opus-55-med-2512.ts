/**
 * claude-opus-55-med-2512
 *
 * Kaiser AI based on Perfect-Information Monte Carlo (PIMC / determinization):
 *  - Card play: sample many deals of the hidden cards consistent with everything visible
 *    (cards played, hand sizes, suit voids revealed when a player failed to follow suit),
 *    then for every legal card simulate the rest of the round with a fast expert policy
 *    for all 4 seats and keep the card with the best average outcome.
 *  - Bidding: simulate complete rounds on random deals (me declaring vs. the current
 *    highest bidder declaring), compute the expected score differential of each legal
 *    bid vs. passing, with a little pre-emption when opponents still have to speak.
 *  - Utility is game-aware: round score differential + a large swing when the round
 *    ends the game (target score) in our favour or against us.
 *
 * Cards are encoded as integers 0..31: code = suitIndex * 8 + rank (rank 0..7).
 */
import type { Card, Suit } from '../../shared/types';
import { isBidLegal } from '../kaiser';
import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

const SUITS: Suit[] = ['FR', 'RU', 'DE', 'EN'];
const SUIT_IDX: Record<Suit, number> = { FR: 0, RU: 1, DE: 2, EN: 3 };
const BONUS = 0; // 0FR — Maréchal, +5
const PENALTY = 16; // 0DE — Chancelier, -3
const GAME_SWING = 30;

// CPU budgets (number of simulated card plays per decision). Kept modest so a decision
// stays within a few milliseconds of Worker CPU time.
const CARD_PLAY_BUDGET = 10000;
const BID_SIMS = 60;

const suitOf = (c: number): number => c >> 3;
const rankOf = (c: number): number => c & 7;
const bit = (c: number): number => 1 << c;

function cardToCode(card: Card): number {
  return SUIT_IDX[card.suit] * 8 + Number(card.rank);
}
function idToCode(id: string): number {
  return SUIT_IDX[id.slice(1) as Suit] * 8 + Number(id[0]);
}
function codeToId(c: number): string {
  return `${rankOf(c)}${SUITS[suitOf(c)]}`;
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

function shuffleInPlace(arr: number[], rng: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
}

// ---------------------------------------------------------------------------
// Simulator
// ---------------------------------------------------------------------------

interface Sim {
  hands: number[][];
  trump: number; // -1 = not yet defined (first card of the round defines it)
  played: number; // bitmask of every card played this round (incl. current trick)
  trick: number[];
  trickSeats: number[];
  leader: number;
  tricksDone: number;
  won: number[]; // tricks per team
  bonusTeam: number;
  penaltyTeam: number;
}

function beats(c: number, w: number, trump: number): boolean {
  const cs = suitOf(c);
  const ws = suitOf(w);
  if (cs === trump && ws !== trump) return true;
  return cs === ws && rankOf(c) > rankOf(w);
}

function winningIndex(cards: number[], trump: number): number {
  let best = 0;
  for (let i = 1; i < cards.length; i++) {
    if (beats(cards[i], cards[best], trump)) best = i;
  }
  return best;
}

function playCard(sim: Sim, seat: number, c: number): void {
  const hand = sim.hands[seat];
  const i = hand.indexOf(c);
  if (i >= 0) {
    hand[i] = hand[hand.length - 1];
    hand.pop();
  }
  if (sim.trick.length === 0 && sim.trump < 0 && sim.tricksDone === 0) {
    sim.trump = suitOf(c);
  }
  sim.trick.push(c);
  sim.trickSeats.push(seat);
  sim.played |= bit(c);

  if (sim.trick.length === 4) {
    const w = sim.trickSeats[winningIndex(sim.trick, sim.trump)];
    const team = w & 1;
    sim.won[team]++;
    for (const x of sim.trick) {
      if (x === BONUS) sim.bonusTeam = team;
      else if (x === PENALTY) sim.penaltyTeam = team;
    }
    sim.leader = w;
    sim.trick = [];
    sim.trickSeats = [];
    sim.tricksDone++;
  }
}

/** True if no unseen card of the same suit can beat `c`. */
function isBoss(c: number, known: number): boolean {
  const base = c & ~7;
  for (let r = rankOf(c) + 1; r < 8; r++) {
    if (!(known & bit(base + r))) return false;
  }
  return true;
}

function cost(c: number, trump: number): number {
  return rankOf(c) + (suitOf(c) === trump ? 9 : 0) + (c === BONUS || c === PENALTY ? 20 : 0);
}

function cheapest(cards: number[], trump: number): number {
  let best = cards[0];
  let bestCost = cost(best, trump);
  for (let i = 1; i < cards.length; i++) {
    const k = cost(cards[i], trump);
    if (k < bestCost) {
      bestCost = k;
      best = cards[i];
    }
  }
  return best;
}

function highestRank(cards: number[]): number {
  let best = cards[0];
  for (let i = 1; i < cards.length; i++) {
    if (rankOf(cards[i]) > rankOf(best)) best = cards[i];
  }
  return best;
}

function leadPolicy(hand: number[], trump: number, known: number, declaring: boolean): number {
  // First card of the round: it defines trump. Pick the strongest suit, lead its top card.
  if (trump < 0) {
    let bestSuit = -1;
    let bestScore = -Infinity;
    for (let s = 0; s < 4; s++) {
      let len = 0;
      let strength = 0;
      for (const c of hand) {
        if (suitOf(c) !== s) continue;
        len++;
        const r = rankOf(c);
        strength += r >= 6 ? r * 0.9 : r * 0.35;
      }
      if (len === 0) continue;
      const score = len * 2.4 + strength;
      if (score > bestScore) {
        bestScore = score;
        bestSuit = s;
      }
    }
    let best = -1;
    for (const c of hand) {
      if (suitOf(c) === bestSuit && (best < 0 || rankOf(c) > rankOf(best))) best = c;
    }
    return best;
  }

  let trumpOut = 0;
  for (let r = 0; r < 8; r++) if (!(known & bit(trump * 8 + r))) trumpOut++;

  let topTrump = -1;
  for (const c of hand) {
    if (suitOf(c) === trump && (topTrump < 0 || rankOf(c) > rankOf(topTrump))) topTrump = c;
  }

  // Declaring side: draw opponents' trumps with a sure winner.
  if (declaring && trumpOut > 0 && topTrump >= 0 && isBoss(topTrump, known)) return topTrump;

  // Cash a sure side-suit winner.
  let bestBoss = -1;
  let bestBossScore = 0;
  for (const c of hand) {
    const s = suitOf(c);
    if (s === trump || rankOf(c) === 0 || !isBoss(c, known)) continue;
    let out = 0;
    for (let r = 0; r < 8; r++) if (!(known & bit(s * 8 + r))) out++;
    let score = out > 0 ? 10 + out : trumpOut === 0 ? 5 : -1;
    if (trumpOut > 0 && out < 2) score -= 4;
    if (s === 0 && !(known & bit(BONUS))) score += 3; // fish for the Maréchal
    if (score > bestBossScore) {
      bestBossScore = score;
      bestBoss = c;
    }
  }
  if (bestBoss >= 0) return bestBoss;

  // All remaining trumps are ours: a trump lead is a sure trick.
  if (trumpOut === 0 && topTrump >= 0) return topTrump;

  // Otherwise lead low from a long side suit, never the Maréchal.
  const lens = [0, 0, 0, 0];
  for (const c of hand) lens[suitOf(c)]++;
  let best = hand[0];
  let bestCost = Infinity;
  for (const c of hand) {
    const s = suitOf(c);
    const k =
      rankOf(c) +
      (s === trump ? 12 : 0) +
      (c === BONUS ? 40 : c === PENALTY ? 6 : 0) -
      lens[s] * 0.8;
    if (k < bestCost) {
      bestCost = k;
      best = c;
    }
  }
  return best;
}

/** Fast expert policy used for every seat during simulations (sees only its own hand). */
function policy(sim: Sim, seat: number, declTeam: number): number {
  const hand = sim.hands[seat];
  if (hand.length === 1) return hand[0];
  const trump = sim.trump;
  const trick = sim.trick;
  const myTeam = seat & 1;

  let own = 0;
  for (const c of hand) own |= bit(c);
  const known = sim.played | own;

  if (trick.length === 0) return leadPolicy(hand, trump, known, myTeam === declTeam);

  const lead = suitOf(trick[0]);
  let legal: number[] = [];
  for (const c of hand) if (suitOf(c) === lead) legal.push(c);
  if (legal.length === 0) legal = hand;
  if (legal.length === 1) return legal[0];

  const wi = winningIndex(trick, trump);
  const winCard = trick[wi];
  const partnerWinning = (sim.trickSeats[wi] & 1) === myTeam;
  const last = trick.length === 3;
  let hasBonus = false;
  let hasPen = false;
  for (const x of trick) {
    if (x === BONUS) hasBonus = true;
    else if (x === PENALTY) hasPen = true;
  }

  const winners: number[] = [];
  const losers: number[] = [];
  for (const c of legal) (beats(c, winCard, trump) ? winners : losers).push(c);

  if (partnerWinning) {
    const safe = last || isBoss(winCard, known);
    if (safe) {
      if (legal.includes(BONUS)) return BONUS; // feed the +5 to partner
      return cheapest(legal, trump);
    }
    if (hasBonus || trick.length === 1) {
      const sure = winners.filter((c) => c !== PENALTY && isBoss(c, known));
      if (sure.length) return cheapest(sure, trump);
    }
    return cheapest(legal, trump);
  }

  // Opponent currently winning.
  if (hasPen && !hasBonus) {
    // Let them keep the -3, shed a high card.
    const ok = losers.filter((c) => c !== BONUS);
    if (ok.length) return highestRank(ok);
    if (losers.length) return losers[0];
    return cheapest(winners, trump);
  }

  const good = winners.filter((c) => c !== PENALTY);
  if (good.length) {
    if (last) return cheapest(good, trump);
    const sure = good.filter((c) => isBoss(c, known));
    if (hasBonus) return sure.length ? cheapest(sure, trump) : highestRank(good);
    const ruffing = suitOf(good[0]) === trump && lead !== trump;
    if (trick.length === 1) {
      if (sure.length) return cheapest(sure, trump);
      if (ruffing) return cheapest(good, trump);
      if (losers.length) {
        const l = cheapest(losers, trump);
        if (l !== BONUS) return l;
      }
      return cheapest(good, trump);
    }
    if (sure.length) return cheapest(sure, trump);
    return ruffing ? cheapest(good, trump) : highestRank(good);
  }

  if (legal.includes(PENALTY)) return PENALTY; // dump -3 on the opponents
  return cheapest(legal, trump);
}

function runPlayout(sim: Sim, declTeam: number): void {
  while (sim.tricksDone < 8) {
    const seat = (sim.leader + sim.trick.length) % 4;
    if (sim.hands[seat].length === 0) break; // safety
    playCard(sim, seat, policy(sim, seat, declTeam));
  }
}

function utility(
  myTeam: number,
  bidderTeam: number,
  bid: number,
  sim: Sim,
  scores: [number, number],
  target: number
): number {
  const raw = [
    sim.won[0] + (sim.bonusTeam === 0 ? 5 : 0) - (sim.penaltyTeam === 0 ? 3 : 0),
    sim.won[1] + (sim.bonusTeam === 1 ? 5 : 0) - (sim.penaltyTeam === 1 ? 3 : 0),
  ];
  const succeeded = raw[bidderTeam] >= bid;
  const pts = [raw[0], raw[1]];
  if (!succeeded) pts[bidderTeam] = -bid;
  const n0 = scores[0] + pts[0];
  const n1 = scores[1] + pts[1];
  let winner = -1;
  if (n0 >= target && n1 >= target) {
    winner = succeeded ? bidderTeam : n0 !== n1 ? (n0 > n1 ? 0 : 1) : 1 - bidderTeam;
  } else if (n0 >= target) winner = 0;
  else if (n1 >= target) winner = 1;

  let u = pts[myTeam] - pts[1 - myTeam];
  if (winner === myTeam) u += GAME_SWING;
  else if (winner === 1 - myTeam) u -= GAME_SWING;
  return u;
}

// ---------------------------------------------------------------------------
// Hidden-hand sampling
// ---------------------------------------------------------------------------

function sampleWorld(
  rng: () => number,
  unknown: number[],
  need: number[],
  voids: number[],
  me: number,
  myHand: number[]
): number[][] {
  const cards = unknown.slice();
  for (let attempt = 0; attempt < 40; attempt++) {
    const respectVoids = attempt < 30;
    shuffleInPlace(cards, rng);
    // Place the most constrained suits first.
    const elig = [0, 0, 0, 0];
    for (let s = 0; s < 4; s++) {
      for (let p = 0; p < 4; p++) {
        if (p !== me && need[p] > 0 && (!respectVoids || !(voids[p] & (1 << s)))) elig[s]++;
      }
    }
    const ordered = cards.slice().sort((a, b) => elig[suitOf(a)] - elig[suitOf(b)]);
    const cap = need.slice();
    const hands: number[][] = [[], [], [], []];
    let ok = true;
    const cands: number[] = [];
    for (const c of ordered) {
      cands.length = 0;
      const s = suitOf(c);
      for (let p = 0; p < 4; p++) {
        if (p === me || cap[p] <= 0) continue;
        if (respectVoids && voids[p] & (1 << s)) continue;
        cands.push(p);
      }
      if (cands.length === 0) {
        ok = false;
        break;
      }
      const p = cands[Math.floor(rng() * cands.length)];
      hands[p].push(c);
      cap[p]--;
    }
    if (ok) {
      hands[me] = myHand.slice();
      return hands;
    }
  }
  // Last resort: deal blindly.
  const hands: number[][] = [[], [], [], []];
  let idx = 0;
  for (let p = 0; p < 4; p++) {
    if (p === me) continue;
    for (let k = 0; k < need[p] && idx < cards.length; k++) hands[p].push(cards[idx++]);
  }
  hands[me] = myHand.slice();
  return hands;
}

// ---------------------------------------------------------------------------
// Card play
// ---------------------------------------------------------------------------

export function decideCard(ctx: ModelCardContext): string {
  const legalIds = ctx.legalCardIds;
  if (legalIds.length <= 1) return legalIds[0];

  const rng = makeRng();
  const me = ctx.seat as number;
  const myTeam = me & 1;
  const declTeam = (ctx.bidderSeat as number) & 1;
  const myHand = ctx.hand.map(cardToCode);

  let ownMask = 0;
  for (const c of myHand) ownMask |= bit(c);
  let playedMask = 0;
  for (const c of ctx.playedCards) playedMask |= bit(cardToCode(c));

  const unknown: number[] = [];
  for (let c = 0; c < 32; c++) {
    if (!(playedMask & bit(c)) && !(ownMask & bit(c))) unknown.push(c);
  }

  // Hand sizes & revealed voids from this round's tricks.
  const playedCount = [0, 0, 0, 0];
  const voids = [0, 0, 0, 0];
  const tricks = ctx.tricksHistory
    .filter((t) => t.roundNumber === ctx.roundNumber)
    .map((t) => t.cards);
  tricks.push(ctx.currentTrick);
  for (const tr of tricks) {
    if (!tr.length) continue;
    const ls = SUIT_IDX[tr[0].card.suit];
    for (const tc of tr) {
      playedCount[tc.seat]++;
      if (SUIT_IDX[tc.card.suit] !== ls) voids[tc.seat] |= 1 << ls;
    }
  }
  const need = [0, 1, 2, 3].map((p) => (p === me ? 0 : Math.max(0, 8 - playedCount[p])));
  let diff = unknown.length - need.reduce((a, b) => a + b, 0);
  for (let p = 0; diff !== 0 && p < 12; p++) {
    const q = p % 4;
    if (q === me) continue;
    if (diff > 0) {
      need[q]++;
      diff--;
    } else if (need[q] > 0) {
      need[q]--;
      diff++;
    }
  }

  const moves = legalIds.map(idToCode);
  const baseTrick = ctx.currentTrick.map((t) => cardToCode(t.card));
  const baseSeats = ctx.currentTrick.map((t) => t.seat as number);
  const leader = baseSeats.length ? baseSeats[0] : me;
  const trump0 = ctx.trumpSuit ? SUIT_IDX[ctx.trumpSuit] : -1;
  const tricksDone0 = Math.max(0, ctx.trickNumber - 1);
  const bonus0 = ctx.capturedBonusTeam ?? -1;
  const pen0 = ctx.capturedPenaltyTeam ?? -1;

  const makeSim = (hands: number[][]): Sim => ({
    hands,
    trump: trump0,
    played: playedMask,
    trick: baseTrick.slice(),
    trickSeats: baseSeats.slice(),
    leader,
    tricksDone: tricksDone0,
    won: [ctx.tricksWon[0], ctx.tricksWon[1]],
    bonusTeam: bonus0,
    penaltyTeam: pen0,
  });

  // Heuristic choice used as a tie-breaker.
  const hHands: number[][] = [[], [], [], []];
  hHands[me] = myHand.slice();
  const heuristic = policy(makeSim(hHands), me, declTeam);

  const remainingPlays = Math.max(1, unknown.length + myHand.length);
  const samples = Math.max(
    10,
    Math.min(150, Math.floor(CARD_PLAY_BUDGET / (moves.length * remainingPlays)))
  );

  const totals = new Array<number>(moves.length).fill(0);
  for (let s = 0; s < samples; s++) {
    const world = sampleWorld(rng, unknown, need, voids, me, myHand);
    for (let m = 0; m < moves.length; m++) {
      const sim = makeSim(world.map((h) => h.slice()));
      playCard(sim, me, moves[m]);
      runPlayout(sim, declTeam);
      totals[m] += utility(myTeam, declTeam, ctx.bidAmount, sim, ctx.scores, ctx.targetScore);
    }
  }

  let best = 0;
  let bestVal = -Infinity;
  for (let m = 0; m < moves.length; m++) {
    const v = totals[m] / samples + (moves[m] === heuristic ? 0.05 : 0);
    if (v > bestVal) {
      bestVal = v;
      best = m;
    }
  }
  return codeToId(moves[best]);
}

// ---------------------------------------------------------------------------
// Bidding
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

  const rng = makeRng();
  const myHand = ctx.hand.map(cardToCode);
  let ownMask = 0;
  for (const c of myHand) ownMask |= bit(c);
  const unknown: number[] = [];
  for (let c = 0; c < 32; c++) if (!(ownMask & bit(c))) unknown.push(c);

  const holder = ctx.highestBid ? (ctx.highestBid.seat as number) : -1;
  const holderBid = ctx.highestBid ? ctx.highestBid.amount : 0;
  const evalPass = canPass && holder >= 0;

  const mineSims: Sim[] = [];
  const passSims: Sim[] = [];
  const deck = unknown.slice();
  for (let s = 0; s < BID_SIMS; s++) {
    shuffleInPlace(deck, rng);
    const hands: number[][] = [[], [], [], []];
    let idx = 0;
    for (let p = 0; p < 4; p++) {
      if (p === me) continue;
      for (let k = 0; k < 8; k++) hands[p].push(deck[idx++]);
    }
    hands[me] = myHand.slice();

    const run = (declarer: number): Sim => {
      const sim: Sim = {
        hands: hands.map((h) => h.slice()),
        trump: -1,
        played: 0,
        trick: [],
        trickSeats: [],
        leader: declarer,
        tricksDone: 0,
        won: [0, 0],
        bonusTeam: -1,
        penaltyTeam: -1,
      };
      runPlayout(sim, declarer & 1);
      return sim;
    };

    mineSims.push(run(me));
    if (evalPass) passSims.push(run(holder));
  }

  const rawFor = (sim: Sim, team: number): number =>
    sim.won[team] + (sim.bonusTeam === team ? 5 : 0) - (sim.penaltyTeam === team ? 3 : 0);

  const evBid = (b: number): number => {
    let t = 0;
    for (const sim of mineSims) t += utility(myTeam, myTeam, b, sim, ctx.scores, ctx.targetScore);
    return t / mineSims.length;
  };
  const pSuccess = (b: number): number => {
    let n = 0;
    for (const sim of mineSims) if (rawFor(sim, myTeam) >= b) n++;
    return n / mineSims.length;
  };

  // Cheapest legal bid maximizes EV; climb higher only to pre-empt opponents still to speak.
  const minBid = legalBids[0];
  const evMin = evBid(minBid);
  let chosen = minBid;
  const remainingSpeakers = 3 - ctx.bids.length;
  if (remainingSpeakers >= 1) {
    for (const b of legalBids) {
      if (b <= minBid) continue;
      if (pSuccess(b) >= 0.62 && evBid(b) >= evMin - 0.75) chosen = b;
      else break;
    }
  }

  if (!canPass) return { pass: false, amount: chosen };

  const evChosen = evBid(chosen);
  if (!evalPass) {
    return evChosen > 0 ? { pass: false, amount: chosen } : { pass: true };
  }

  const holderTeam = holder & 1;
  let evPass = 0;
  for (const sim of passSims) {
    evPass += utility(myTeam, holderTeam, holderBid, sim, ctx.scores, ctx.targetScore);
  }
  evPass /= passSims.length;

  // Partner's real hand is likely stronger than a random one: demand a clear edge to overcall.
  const margin = holderTeam === myTeam ? 1.0 : 0.25;
  return evChosen > evPass + margin ? { pass: false, amount: chosen } : { pass: true };
}

export const claudeOpus55Med2512: AIModel = {
  id: 'claude-opus-55-med-2512',
  name: 'Albert',
  authorModel: 'claude-opus-55-med-2512',
  description:
    'IA Monte Carlo (échantillonnage des mains cachées + simulations) avec enchères par espérance de gain',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default claudeOpus55Med2512;
