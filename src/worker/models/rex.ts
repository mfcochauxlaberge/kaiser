import {
  BONUS_CARD_ID,
  type Card,
  PENALTY_CARD_ID,
  type Rank,
  type SeatIndex,
  type Suit,
  type TrickCard,
} from '../../shared/types';
import {
  evaluateTrickWinner,
  isBidLegal,
  partnerSeat,
  RANK_POWER,
  seatToTeam,
  SUITS,
} from '../kaiser';
import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

const RANKS_DESC: Rank[] = ['7', '6', '5', '4', '3', '2', '1', '0'];

function evaluateSuitTrump(hand: Card[], suit: Suit): number {
  const cards = hand.filter((c) => c.suit === suit);
  let score = cards.length * 1.1;
  for (const c of cards) {
    if (c.rank === '7') score += 1.9;
    else if (c.rank === '6') score += 1.3;
    else if (c.rank === '5') score += 0.8;
    else if (c.rank === '4') score += 0.45;
  }
  if (suit === 'FR' && cards.some((c) => c.id === BONUS_CARD_ID)) score += 0.7;
  return score;
}

function bestTrumpSuit(hand: Card[]): Suit {
  let best: Suit = 'FR';
  let bestScore = -1;
  for (const s of SUITS) {
    const v = evaluateSuitTrump(hand, s);
    if (v > bestScore) {
      bestScore = v;
      best = s;
    }
  }
  return best;
}

function inferVoids(ctx: ModelCardContext): Map<SeatIndex, Set<Suit>> {
  const voids = new Map<SeatIndex, Set<Suit>>([
    [0, new Set()],
    [1, new Set()],
    [2, new Set()],
    [3, new Set()],
  ]);
  for (const t of ctx.tricksHistory) {
    if (t.cards.length === 0) continue;
    const lead = t.cards[0].card.suit;
    for (const tc of t.cards) {
      if (tc.card.suit !== lead) voids.get(tc.seat)?.add(lead);
    }
  }
  if (ctx.currentTrick.length > 0) {
    const lead = ctx.currentTrick[0].card.suit;
    for (const tc of ctx.currentTrick) {
      if (tc.card.suit !== lead) voids.get(tc.seat)?.add(lead);
    }
  }
  return voids;
}

function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const myTeam = seatToTeam(ctx.seat);
  const oppTeam = (1 - myTeam) as 0 | 1;
  const trump = bestTrumpSuit(ctx.hand);
  const trumps = ctx.hand.filter((c) => c.suit === trump);
  const hasBonus = ctx.hand.some((c) => c.id === BONUS_CARD_ID);
  const hasPenalty = ctx.hand.some((c) => c.id === PENALTY_CARD_ID);

  // Disciplined trick + special card evaluation
  let est = 2.4 + trumps.length * 0.85;
  for (const c of trumps) {
    if (c.rank === '7') est += 1.0;
    else if (c.rank === '6') est += 0.65;
    else if (c.rank === '5') est += 0.35;
  }

  for (const s of SUITS) {
    if (s === trump) continue;
    const sc = ctx.hand.filter((c) => c.suit === s);
    if (sc.length === 0) est += 0.45; // Void for ruffing!
    if (sc.some((c) => c.rank === '7')) est += 0.8;
    if (sc.some((c) => c.rank === '6') && sc.length >= 2) est += 0.35;
  }

  if (hasBonus) {
    est += trump === 'FR' || trumps.length >= 4 ? 1.5 : 0.6;
  }
  if (hasPenalty) {
    const deCount = ctx.hand.filter((c) => c.suit === 'DE').length;
    est -= deCount <= 2 && trump !== 'DE' ? 0.4 : 0.9;
  }

  // Score pressure: push a bit if opponents are near 40
  if (ctx.scores[oppTeam] >= ctx.targetScore - 8) est += 0.6;
  if (ctx.scores[myTeam] >= ctx.targetScore - 6) est -= 0.4;

  const maxBid = Math.max(1, Math.min(11, Math.floor(est)));
  const mustBid = ctx.bids.length === 0;
  const minLegal = ctx.highestBid ? ctx.highestBid.amount + 1 : 5;

  if (
    ctx.highestBid &&
    seatToTeam(ctx.highestBid.seat) === myTeam &&
    maxBid < ctx.highestBid.amount + 2
  ) {
    return mustBid ? { pass: false, amount: Math.max(1, Math.min(5, maxBid)) } : { pass: true };
  }

  if (maxBid >= minLegal) {
    const target = ctx.highestBid ? minLegal : Math.min(maxBid, 7);
    if (
      isBidLegal({
        seat: ctx.seat,
        dealerSeat: ctx.dealerSeat,
        bidsCount: ctx.bids.length,
        highestBid: ctx.highestBid,
        pass: false,
        amount: target,
      }).ok
    ) {
      return { pass: false, amount: target };
    }
  }

  return mustBid ? { pass: false, amount: Math.max(1, Math.min(5, maxBid)) } : { pass: true };
}

function decideCard(ctx: ModelCardContext): string {
  const legal = ctx.hand.filter((c) => ctx.legalCardIds.includes(c.id));
  if (legal.length <= 1) return legal[0]?.id ?? ctx.legalCardIds[0];

  const myTeam = seatToTeam(ctx.seat);
  const declarerTeam = seatToTeam(ctx.bidderSeat);
  const partner = partnerSeat(ctx.seat);
  const voids = inferVoids(ctx);

  const seen = new Set<string>([
    ...ctx.playedCards.map((c) => c.id),
    ...ctx.currentTrick.map((tc) => tc.card.id),
  ]);
  const myCardIds = new Set(ctx.hand.map((c) => c.id));

  const isMaster = (card: Card): boolean => {
    for (const r of RANKS_DESC) {
      if (RANK_POWER[r] <= RANK_POWER[card.rank]) return true;
      const higherId = `${r}${card.suit}`;
      if (!seen.has(higherId) && !myCardIds.has(higherId)) return false;
    }
    return true;
  };

  const bonusStillOut = !seen.has(BONUS_CARD_ID) && !myCardIds.has(BONUS_CARD_ID);
  const penaltyStillOut = !seen.has(PENALTY_CARD_ID) && !myCardIds.has(PENALTY_CARD_ID);

  // Opening lead of round (sets trump)
  if (ctx.trickNumber === 1 && ctx.currentTrick.length === 0) {
    const trump = bestTrumpSuit(legal);
    const inTrump = legal.filter((c) => c.suit === trump);
    const safe = inTrump.filter((c) => c.id !== BONUS_CARD_ID && c.id !== PENALTY_CARD_ID);
    const pool = safe.length > 0 ? safe : inTrump.length > 0 ? inTrump : legal;
    pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
    return pool[0].id;
  }

  const opponents: SeatIndex[] = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => seatToTeam(s) !== myTeam
  );
  const enemyHasVoidIn = (suit: Suit) => opponents.some((o) => voids.get(o)?.has(suit));
  const enemyAllVoidTrump =
    ctx.trumpSuit !== null && opponents.every((o) => voids.get(o)?.has(ctx.trumpSuit!));

  const trumpsRemainingOutside = ctx.trumpSuit
    ? RANKS_DESC.filter((r) => {
        const id = `${r}${ctx.trumpSuit}`;
        return !seen.has(id) && !myCardIds.has(id);
      }).length
    : 0;

  // Leading a trick
  if (ctx.currentTrick.length === 0) {
    let best = legal[0];
    let bestScore = -Infinity;

    for (const c of legal) {
      let s = 0;
      const isTrump = c.suit === ctx.trumpSuit;
      const master = isMaster(c);

      if (c.id === BONUS_CARD_ID) s -= 25;
      if (c.id === PENALTY_CARD_ID) s -= 15;

      if (master) {
        if (isTrump) {
          s += trumpsRemainingOutside > 0 ? (myTeam === declarerTeam ? 14 : 6) : 3;
        } else {
          // Cash side-suit masters if enemies aren't known void (or have no trumps)
          s += enemyHasVoidIn(c.suit) && !enemyAllVoidTrump ? 2 : 12;
          if (c.suit === 'FR' && bonusStillOut) s += 4; // Hunt +5 Maréchal!
          if (c.suit === 'DE' && penaltyStillOut) s -= 5; // Don't win -3 Chancelier!
        }
      } else {
        if (isTrump) {
          s -= 5;
        } else {
          // Low lead in a safe suit
          s += 5 - RANK_POWER[c.rank] * 0.5;
          if (c.suit === 'DE' && penaltyStillOut) s += 1.5; // Flush out -3 cheaply
          if (c.suit === 'FR' && bonusStillOut) s -= 3;
        }
      }

      if (s > bestScore) {
        bestScore = s;
        best = c;
      }
    }
    return best.id;
  }

  // Following / discarding
  const isLast = ctx.currentTrick.length === 3;
  const trickHasBonus = ctx.currentTrick.some((tc) => tc.card.id === BONUS_CARD_ID);
  const trickHasPenalty = ctx.currentTrick.some((tc) => tc.card.id === PENALTY_CARD_ID);
  const trickPoints = 1 + (trickHasBonus ? 5 : 0) + (trickHasPenalty ? -3 : 0);

  const curWinner = evaluateTrickWinner(ctx.currentTrick, ctx.trumpSuit);
  const partnerWinning = curWinner === partner;
  const curWinCard = ctx.currentTrick.find((tc) => tc.seat === curWinner)!.card;

  const remainingSeats: SeatIndex[] = [];
  const playedSeats = new Set([...ctx.currentTrick.map((tc) => tc.seat), ctx.seat]);
  for (const s of [0, 1, 2, 3] as SeatIndex[]) {
    if (!playedSeats.has(s)) remainingSeats.push(s);
  }
  const enemyBehind = remainingSeats.filter((s) => seatToTeam(s) !== myTeam);
  const leadSuit = ctx.currentTrick[0].card.suit;

  const partnerSafe =
    partnerWinning &&
    (isLast ||
      (isMaster(curWinCard) &&
        (curWinCard.suit === ctx.trumpSuit ||
          enemyAllVoidTrump ||
          enemyBehind.every((e) => !voids.get(e)?.has(leadSuit)))));

  let best = legal[0];
  let bestScore = -Infinity;

  for (const c of legal) {
    const simulated: TrickCard[] = [...ctx.currentTrick, { seat: ctx.seat, card: c }];
    const winner = evaluateTrickWinner(simulated, ctx.trumpSuit);
    const iWin = winner === ctx.seat;
    const teamWins = seatToTeam(winner) === myTeam;
    const isTrump = c.suit === ctx.trumpSuit;
    const master = isMaster(c);

    const cardPts = (c.id === BONUS_CARD_ID ? 5 : 0) + (c.id === PENALTY_CARD_ID ? -3 : 0);
    const totalTrickPts = trickPoints + cardPts;

    let score = 0;

    if (partnerSafe) {
      if (iWin) {
        score -= 10; // Don't overtake safe partner
      } else {
        score += 10;
        if (c.id === BONUS_CARD_ID && !trickHasPenalty) score += 28; // Feed +5 to partner!
        if (c.id === PENALTY_CARD_ID) score -= 22; // Never feed -3 to partner!
      }
    } else if (iWin) {
      // Estimate probability our win holds against enemies behind
      let holdProb = isLast ? 1.0 : master ? 0.85 : 0.45;
      if (!isLast && !isTrump && enemyBehind.some((e) => voids.get(e)?.has(leadSuit)) && !enemyAllVoidTrump) {
        holdProb *= 0.35;
      }
      score += totalTrickPts * 4.5 * holdProb - totalTrickPts * 2.5 * (1 - holdProb);
      if (isTrump && !isMaster(c)) score -= 1.2;
    } else {
      // Not winning
      if (teamWins) {
        score += totalTrickPts * 2.5;
        if (c.id === BONUS_CARD_ID && isLast) score += 25;
        if (c.id === PENALTY_CARD_ID) score -= 20;
      } else {
        score -= totalTrickPts * 4.0;
        if (c.id === BONUS_CARD_ID) score -= 35; // Protect +5!
        if (c.id === PENALTY_CARD_ID) score += 18; // Dump -3 on enemies!
      }
    }

    // Preserve valuable cards (masters, trumps, high ranks)
    score -= RANK_POWER[c.rank] * 0.45;
    if (isTrump) score -= 2.2;
    if (master && !iWin) score -= 3.5;

    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  return best.id;
}

export const rexBot: AIModel = {
  id: 'heuristic-rex',
  name: 'Rex',
  authorModel: 'heuristic-good',
  description: 'IA tacticienne : comptage des cartes maîtresses, coupes et gestion +5/-3',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default rexBot;
