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

function trumpPower(hand: Card[], suit: Suit): number {
  const cards = hand.filter((c) => c.suit === suit);
  let score = cards.length * 1.15;
  for (const c of cards) {
    if (c.rank === '7') score += 2.0;
    else if (c.rank === '6') score += 1.35;
    else if (c.rank === '5') score += 0.8;
    else if (c.rank === '4') score += 0.4;
  }
  return score;
}

function bestTrump(hand: Card[]): Suit {
  let best: Suit = 'FR';
  let bestVal = -1;
  for (const s of SUITS) {
    const v = trumpPower(hand, s);
    if (v > bestVal) {
      bestVal = v;
      best = s;
    }
  }
  return best;
}

function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const trump = bestTrump(ctx.hand);
  const trumps = ctx.hand.filter((c) => c.suit === trump);
  const sideSevens = ctx.hand.filter((c) => c.suit !== trump && c.rank === '7').length;
  const sideSixes = ctx.hand.filter((c) => c.suit !== trump && c.rank === '6').length;
  const hasBonus = ctx.hand.some((c) => c.id === BONUS_CARD_ID);
  const hasPenalty = ctx.hand.some((c) => c.id === PENALTY_CARD_ID);

  // Aggressive valuation: Arnold likes taking control of the trump suit
  let est = 3.2 + trumps.length * 0.9 + sideSevens * 0.85 + sideSixes * 0.35;
  for (const c of trumps) {
    if (c.rank === '7') est += 1.05;
    else if (c.rank === '6') est += 0.65;
    else if (c.rank === '5') est += 0.35;
  }
  if (hasBonus && (trump === 'FR' || trumps.length >= 3)) est += 1.4;
  if (hasPenalty && trump !== 'DE') est -= 0.4;

  const maxBid = Math.max(1, Math.min(11, Math.round(est)));
  const mustBid = ctx.bids.length === 0;
  const minLegal = ctx.highestBid ? ctx.highestBid.amount + 1 : 6;

  // Respect partner if partner already has a solid bid
  if (
    ctx.highestBid &&
    seatToTeam(ctx.highestBid.seat) === seatToTeam(ctx.seat) &&
    maxBid < ctx.highestBid.amount + 2
  ) {
    return mustBid ? { pass: false, amount: Math.max(1, Math.min(6, maxBid)) } : { pass: true };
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

  return mustBid ? { pass: false, amount: Math.max(1, Math.min(6, maxBid)) } : { pass: true };
}

function decideCard(ctx: ModelCardContext): string {
  const legal = ctx.hand.filter((c) => ctx.legalCardIds.includes(c.id));
  if (legal.length <= 1) return legal[0]?.id ?? ctx.legalCardIds[0];

  const myTeam = seatToTeam(ctx.seat);
  const declarerTeam = seatToTeam(ctx.bidderSeat);
  const isDeclarerSide = myTeam === declarerTeam;
  const partner = partnerSeat(ctx.seat);

  // Count how many trumps are still unseen outside our hand
  const trumpsPlayed = ctx.trumpSuit
    ? ctx.playedCards.filter((c) => c.suit === ctx.trumpSuit).length +
      ctx.currentTrick.filter((tc) => tc.card.suit === ctx.trumpSuit).length
    : 0;
  const myTrumps = ctx.trumpSuit ? ctx.hand.filter((c) => c.suit === ctx.trumpSuit) : [];
  const otherTrumpsLeft = ctx.trumpSuit ? Math.max(0, 8 - trumpsPlayed - myTrumps.length) : 0;

  // Opening lead of round (sets trump): lead strongest trump
  if (ctx.trickNumber === 1 && ctx.currentTrick.length === 0) {
    const trump = bestTrump(legal);
    const inTrump = legal.filter((c) => c.suit === trump && c.id !== BONUS_CARD_ID && c.id !== PENALTY_CARD_ID);
    const pool = inTrump.length > 0 ? inTrump : legal;
    pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
    return pool[0].id;
  }

  // Leading a trick
  if (ctx.currentTrick.length === 0) {
    const clean = legal.filter((c) => c.id !== BONUS_CARD_ID && c.id !== PENALTY_CARD_ID);
    const pool = clean.length > 0 ? clean : legal;

    // As declarer side, aggressively pull remaining enemy trumps!
    if (isDeclarerSide && ctx.trumpSuit && otherTrumpsLeft > 0) {
      const highTrumps = pool.filter((c) => c.suit === ctx.trumpSuit && RANK_POWER[c.rank] >= 5);
      if (highTrumps.length > 0) {
        highTrumps.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
        return highTrumps[0].id;
      }
    }

    // Otherwise cash high cards (7s, then 6s)
    const highSide = pool.filter((c) => c.suit !== ctx.trumpSuit && RANK_POWER[c.rank] >= 6);
    if (highSide.length > 0) {
      highSide.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
      return highSide[0].id;
    }

    // Play a mid-low non-trump card
    const nonTrump = pool.filter((c) => c.suit !== ctx.trumpSuit);
    const leadPool = nonTrump.length > 0 ? nonTrump : pool;
    leadPool.sort((a, b) => RANK_POWER[a.rank] - RANK_POWER[b.rank]);
    return leadPool[0].id;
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
  const partnerStrong =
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
  const cardCost = (c: Card) =>
    RANK_POWER[c.rank] + (c.suit === ctx.trumpSuit ? 9 : 0) + (c.id === BONUS_CARD_ID ? 60 : 0);

  if (partnerStrong) {
    const bonus = losses.find((c) => c.id === BONUS_CARD_ID);
    if (bonus && !trickHasPenalty) return bonus.id;
    const safeLoss = losses.filter((c) => c.id !== PENALTY_CARD_ID && c.id !== BONUS_CARD_ID);
    if (safeLoss.length > 0) {
      safeLoss.sort((a, b) => cardCost(a) - cardCost(b));
      return safeLoss[0].id;
    }
  }

  if (trickHasPenalty && !trickHasBonus && losses.length > 0) {
    const noBonus = losses.filter((c) => c.id !== BONUS_CARD_ID);
    const pool = noBonus.length > 0 ? noBonus : losses;
    pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
    return pool[0].id;
  }

  if (!partnerStrong) {
    const penDump = losses.find((c) => c.id === PENALTY_CARD_ID);
    if (penDump && seatToTeam(curWinner) !== myTeam) return penDump.id;

    if (wins.length > 0) {
      const goodWins = wins.filter((c) => c.id !== PENALTY_CARD_ID);
      const pool = goodWins.length > 0 ? goodWins : wins;
      if ((trickHasBonus || !isLast) && pool.some((c) => RANK_POWER[c.rank] >= 6)) {
        // Assertive win to lock down the trick
        pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
      } else {
        pool.sort((a, b) => cardCost(a) - cardCost(b));
      }
      return pool[0].id;
    }
  }

  const fb = losses.length > 0 ? losses : legal;
  const noBonus = fb.filter((c) => c.id !== BONUS_CARD_ID);
  const pool = noBonus.length > 0 ? noBonus : fb;
  pool.sort((a, b) => cardCost(a) - cardCost(b));
  return pool[0].id;
}

export const arnoldBot: AIModel = {
  id: 'heuristic-arnold',
  name: 'Arnold',
  authorModel: 'heuristic-medium-plus',
  description: 'IA dynamique et agressive : chasse les atouts et pousse les enchères',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default arnoldBot;
