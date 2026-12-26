import {
  BONUS_CARD_ID,
  type Card,
  PENALTY_CARD_ID,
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

function suitValue(hand: Card[], suit: Suit): number {
  const cards = hand.filter((c) => c.suit === suit);
  let score = cards.length * 1.05;
  for (const c of cards) {
    if (c.rank === '7') score += 1.5;
    else if (c.rank === '6') score += 1.0;
    else if (c.rank === '5') score += 0.55;
    else if (c.rank === '4') score += 0.25;
  }
  if (suit === 'FR' && cards.some((c) => c.id === BONUS_CARD_ID)) score += 0.8;
  return score;
}

function bestSuit(hand: Card[]): Suit {
  let best: Suit = 'FR';
  let bestScore = -1;
  for (const s of SUITS) {
    const v = suitValue(hand, s);
    if (v > bestScore) {
      bestScore = v;
      best = s;
    }
  }
  return best;
}

function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const trump = bestSuit(ctx.hand);
  const trumps = ctx.hand.filter((c) => c.suit === trump);
  const sideSevens = ctx.hand.filter((c) => c.suit !== trump && c.rank === '7').length;
  const sideSixes = ctx.hand.filter((c) => c.suit !== trump && c.rank === '6').length;
  const hasBonus = ctx.hand.some((c) => c.id === BONUS_CARD_ID);
  const hasPenalty = ctx.hand.some((c) => c.id === PENALTY_CARD_ID);

  // Relaxed, slightly cautious evaluation
  let est = 2.6 + trumps.length * 0.8 + sideSevens * 0.75 + sideSixes * 0.3;
  for (const c of trumps) {
    if (c.rank === '7') est += 0.9;
    else if (c.rank === '6') est += 0.55;
    else if (c.rank === '5') est += 0.3;
  }
  if (hasBonus && trumps.length >= 3) est += 1.1;
  if (hasPenalty && trump !== 'DE') est -= 0.6;

  const maxBid = Math.max(1, Math.min(9, Math.floor(est)));
  const mustBid = ctx.bids.length === 0;
  const minLegal = ctx.highestBid ? ctx.highestBid.amount + 1 : 5;

  // Hippy prefers letting partner keep the bid if partner already bid reasonably
  if (
    ctx.highestBid &&
    seatToTeam(ctx.highestBid.seat) === seatToTeam(ctx.seat) &&
    maxBid < ctx.highestBid.amount + 2
  ) {
    return mustBid ? { pass: false, amount: Math.max(1, Math.min(5, maxBid)) } : { pass: true };
  }

  if (maxBid >= minLegal) {
    const target = ctx.highestBid ? minLegal : Math.min(maxBid, 6);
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
  const partner = partnerSeat(ctx.seat);

  // Opening lead of round (sets trump)
  if (ctx.trickNumber === 1 && ctx.currentTrick.length === 0) {
    const trump = bestSuit(legal);
    const inTrump = legal.filter((c) => c.suit === trump);
    const clean = inTrump.filter((c) => c.id !== BONUS_CARD_ID && c.id !== PENALTY_CARD_ID);
    const pool = clean.length > 0 ? clean : inTrump.length > 0 ? inTrump : legal;
    pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
    return pool[0].id;
  }

  // Leading a trick: prefer long non-trump suit or a 7, save trumps
  if (ctx.currentTrick.length === 0) {
    const clean = legal.filter((c) => c.id !== BONUS_CARD_ID && c.id !== PENALTY_CARD_ID);
    const pool = clean.length > 0 ? clean : legal;
    const offSevens = pool.filter((c) => c.suit !== ctx.trumpSuit && c.rank === '7');
    if (offSevens.length > 0) return offSevens[0].id;

    // Lead from longest non-trump suit
    const nonTrumps = pool.filter((c) => c.suit !== ctx.trumpSuit);
    if (nonTrumps.length > 0) {
      const counts = new Map<Suit, number>();
      for (const c of nonTrumps) counts.set(c.suit, (counts.get(c.suit) ?? 0) + 1);
      nonTrumps.sort((a, b) => {
        const diff = (counts.get(b.suit) ?? 0) - (counts.get(a.suit) ?? 0);
        if (diff !== 0) return diff;
        return RANK_POWER[b.rank] - RANK_POWER[a.rank];
      });
      return nonTrumps[0].id;
    }

    pool.sort((a, b) => RANK_POWER[a.rank] - RANK_POWER[b.rank]);
    return pool[0].id;
  }

  // Following / discarding
  const isLast = ctx.currentTrick.length === 3;
  const trickHasBonus = ctx.currentTrick.some((tc) => tc.card.id === BONUS_CARD_ID);
  const trickHasPenalty = ctx.currentTrick.some((tc) => tc.card.id === PENALTY_CARD_ID);
  const curWinner = evaluateTrickWinner(ctx.currentTrick, ctx.trumpSuit);
  const partnerWinning = curWinner === partner;
  const partnerCard = partnerWinning
    ? ctx.currentTrick.find((tc) => tc.seat === partner)?.card
    : null;
  const partnerSafe =
    partnerWinning &&
    (isLast ||
      (partnerCard !== undefined &&
        partnerCard !== null &&
        (partnerCard.rank === '7' ||
          (ctx.trumpSuit !== null &&
            partnerCard.suit === ctx.trumpSuit &&
            RANK_POWER[partnerCard.rank] >= 5))));

  const wouldWin = (card: Card) =>
    evaluateTrickWinner([...ctx.currentTrick, { seat: ctx.seat, card } as TrickCard], ctx.trumpSuit) ===
    ctx.seat;

  const wins = legal.filter(wouldWin);
  const losses = legal.filter((c) => !wouldWin(c));

  const cost = (c: Card) =>
    RANK_POWER[c.rank] + (c.suit === ctx.trumpSuit ? 10 : 0) + (c.id === BONUS_CARD_ID ? 50 : 0);

  if (partnerSafe) {
    const bonus = losses.find((c) => c.id === BONUS_CARD_ID);
    if (bonus && !trickHasPenalty) return bonus.id;
    const safeLoss = losses.filter((c) => c.id !== PENALTY_CARD_ID && c.id !== BONUS_CARD_ID);
    if (safeLoss.length > 0) {
      safeLoss.sort((a, b) => cost(a) - cost(b));
      return safeLoss[0].id;
    }
  }

  if (trickHasPenalty && !trickHasBonus && losses.length > 0) {
    const noBonus = losses.filter((c) => c.id !== BONUS_CARD_ID);
    const pool = noBonus.length > 0 ? noBonus : losses;
    pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
    return pool[0].id;
  }

  if (!partnerSafe) {
    const penDump = losses.find((c) => c.id === PENALTY_CARD_ID);
    if (penDump && seatToTeam(curWinner) !== myTeam) return penDump.id;

    if (wins.length > 0) {
      const goodWins = wins.filter((c) => c.id !== PENALTY_CARD_ID);
      const pool = goodWins.length > 0 ? goodWins : wins;
      // Conserve trumps unless +5 is at stake or we have non-trump win
      const nonTrumpWins = pool.filter((c) => c.suit !== ctx.trumpSuit);
      if (nonTrumpWins.length > 0 && !trickHasBonus) {
        nonTrumpWins.sort((a, b) => cost(a) - cost(b));
        return nonTrumpWins[0].id;
      }
      if (trickHasBonus && !isLast) {
        pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
      } else {
        pool.sort((a, b) => cost(a) - cost(b));
      }
      return pool[0].id;
    }
  }

  const fb = losses.length > 0 ? losses : legal;
  const noBonus = fb.filter((c) => c.id !== BONUS_CARD_ID);
  const pool = noBonus.length > 0 ? noBonus : fb;
  pool.sort((a, b) => cost(a) - cost(b));
  return pool[0].id;
}

export const hippyBot: AIModel = {
  id: 'heuristic-hippy',
  name: 'Hippy',
  authorModel: 'heuristic-medium',
  description: 'IA moyenne décontractée : prudente aux enchères et économe en atouts',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default hippyBot;
