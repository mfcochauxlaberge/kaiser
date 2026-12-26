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

function suitScore(hand: Card[], suit: Suit): number {
  const cards = hand.filter((c) => c.suit === suit);
  let score = cards.length * 0.9;
  for (const c of cards) {
    if (c.rank === '7') score += 1.6;
    else if (c.rank === '6') score += 1.1;
    else if (c.rank === '5') score += 0.6;
    else if (c.rank === '4') score += 0.3;
  }
  return score;
}

function bestTrumpSuit(hand: Card[]): Suit {
  let best: Suit = 'FR';
  let bestVal = -1;
  for (const s of SUITS) {
    const val = suitScore(hand, s);
    if (val > bestVal) {
      bestVal = val;
      best = s;
    }
  }
  return best;
}

function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const trump = bestTrumpSuit(ctx.hand);
  const trumps = ctx.hand.filter((c) => c.suit === trump);
  const offSevens = ctx.hand.filter((c) => c.suit !== trump && c.rank === '7').length;
  const offSixes = ctx.hand.filter((c) => c.suit !== trump && c.rank === '6').length;
  const hasBonus = ctx.hand.some((c) => c.id === BONUS_CARD_ID);
  const hasPenalty = ctx.hand.some((c) => c.id === PENALTY_CARD_ID);

  // Conservative, sensible trick + bonus estimate
  let est = 2.5;
  est += trumps.length * 0.75;
  for (const c of trumps) {
    if (c.rank === '7') est += 0.85;
    else if (c.rank === '6') est += 0.55;
    else if (c.rank === '5') est += 0.3;
  }
  est += offSevens * 0.7 + offSixes * 0.25;
  if (hasBonus && (trump === 'FR' || trumps.length >= 3)) est += 1.0;
  if (hasPenalty && trump !== 'DE') est -= 0.5;

  const maxBid = Math.max(1, Math.min(9, Math.floor(est)));
  const minLegal = ctx.highestBid ? ctx.highestBid.amount + 1 : 5;
  const mustBid = ctx.bids.length === 0;

  // Don't outbid partner unless we have a genuinely stronger hand
  if (
    ctx.highestBid &&
    seatToTeam(ctx.highestBid.seat) === seatToTeam(ctx.seat) &&
    maxBid < ctx.highestBid.amount + 2
  ) {
    if (!mustBid) return { pass: true };
  }

  if (maxBid >= minLegal) {
    // Bid modestly (just enough to take the lead, or 5-6 to open)
    const target = ctx.highestBid ? minLegal : Math.min(maxBid, 6);
    const check = isBidLegal({
      seat: ctx.seat,
      dealerSeat: ctx.dealerSeat,
      bidsCount: ctx.bids.length,
      highestBid: ctx.highestBid,
      pass: false,
      amount: target,
    });
    if (check.ok) {
      return { pass: false, amount: target };
    }
  }

  if (mustBid) {
    const safeOpen = Math.max(1, Math.min(5, maxBid));
    return { pass: false, amount: safeOpen };
  }

  return { pass: true };
}

function cardDangerRank(card: Card, trumpSuit: Suit | null): number {
  let val = RANK_POWER[card.rank];
  if (card.suit === trumpSuit) val += 10;
  if (card.id === BONUS_CARD_ID) val += 50; // Never casually throw away +5
  return val;
}

function decideCard(ctx: ModelCardContext): string {
  const legal = ctx.hand.filter((c) => ctx.legalCardIds.includes(c.id));
  if (legal.length <= 1) return legal[0]?.id ?? ctx.legalCardIds[0];

  const myTeam = seatToTeam(ctx.seat);
  const partner = partnerSeat(ctx.seat);
  const isFirstTrickLead = ctx.trickNumber === 1 && ctx.currentTrick.length === 0;

  // 1. Leading trick 1 (sets trump): pick a solid card from best suit, never 0FR/0DE
  if (isFirstTrickLead) {
    const trump = bestTrumpSuit(legal);
    const inTrump = legal.filter((c) => c.suit === trump);
    const nonSpecial = inTrump.filter((c) => c.id !== BONUS_CARD_ID && c.id !== PENALTY_CARD_ID);
    const pool = nonSpecial.length > 0 ? nonSpecial : inTrump.length > 0 ? inTrump : legal;
    // Lead a strong trump (7 or 6) if we have one, else medium
    const sorted = [...pool].sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
    return sorted[0].id;
  }

  // 2. Leading a normal trick
  if (ctx.currentTrick.length === 0) {
    const safe = legal.filter((c) => c.id !== BONUS_CARD_ID && c.id !== PENALTY_CARD_ID);
    const pool = safe.length > 0 ? safe : legal;

    // Prefer leading a 7 (winner) if we have one
    const sevens = pool.filter((c) => c.rank === '7');
    if (sevens.length > 0) {
      // Prefer non-trump 7 first to save trumps
      const offSeven = sevens.find((c) => c.suit !== ctx.trumpSuit);
      return (offSeven ?? sevens[0]).id;
    }

    // Otherwise lead a low/mid non-trump card
    const nonTrump = pool.filter((c) => c.suit !== ctx.trumpSuit);
    const leadPool = nonTrump.length > 0 ? nonTrump : pool;
    leadPool.sort((a, b) => RANK_POWER[a.rank] - RANK_POWER[b.rank]);
    return leadPool[0].id;
  }

  // 3. Following or discarding into an existing trick
  const trickHasBonus = ctx.currentTrick.some((tc) => tc.card.id === BONUS_CARD_ID);
  const trickHasPenalty = ctx.currentTrick.some((tc) => tc.card.id === PENALTY_CARD_ID);
  const isLastToPlay = ctx.currentTrick.length === 3;

  const currentWinnerSeat = evaluateTrickWinner(ctx.currentTrick, ctx.trumpSuit);
  const partnerCurrentlyWinning = currentWinnerSeat === partner;
  const partnerWinningCard = partnerCurrentlyWinning
    ? ctx.currentTrick.find((tc) => tc.seat === partner)?.card
    : null;
  const partnerLikelySafe =
    partnerCurrentlyWinning &&
    (isLastToPlay ||
      (partnerWinningCard !== null &&
        partnerWinningCard !== undefined &&
        (partnerWinningCard.rank === '7' ||
          (ctx.trumpSuit !== null &&
            partnerWinningCard.suit === ctx.trumpSuit &&
            RANK_POWER[partnerWinningCard.rank] >= 5))));

  const wouldWin = (card: Card): boolean => {
    const simulated: TrickCard[] = [...ctx.currentTrick, { seat: ctx.seat, card }];
    return evaluateTrickWinner(simulated, ctx.trumpSuit) === ctx.seat;
  };

  const winningCards = legal.filter(wouldWin);
  const losingCards = legal.filter((c) => !wouldWin(c));

  // If partner is safely winning the trick:
  if (partnerLikelySafe) {
    // Feed +5 Maréchal to partner if we hold it!
    const bonus = losingCards.find((c) => c.id === BONUS_CARD_ID);
    if (bonus && !trickHasPenalty) {
      return bonus.id;
    }
    // Avoid giving partner -3 Chancelier!
    const safeLosing = losingCards.filter(
      (c) => c.id !== PENALTY_CARD_ID && c.id !== BONUS_CARD_ID
    );
    if (safeLosing.length > 0) {
      safeLosing.sort((a, b) => cardDangerRank(a, ctx.trumpSuit) - cardDangerRank(b, ctx.trumpSuit));
      return safeLosing[0].id;
    }
    if (losingCards.length > 0) {
      losingCards.sort(
        (a, b) => cardDangerRank(a, ctx.trumpSuit) - cardDangerRank(b, ctx.trumpSuit)
      );
      return losingCards[0].id;
    }
  }

  // If the trick has -3 Chancelier (and no +5), try to avoid winning it!
  if (trickHasPenalty && !trickHasBonus && losingCards.length > 0) {
    const safeLosing = losingCards.filter((c) => c.id !== BONUS_CARD_ID);
    const pool = safeLosing.length > 0 ? safeLosing : losingCards;
    // Play highest safe losing card to shed danger without winning
    pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
    return pool[0].id;
  }

  // If opponents are currently winning (or partner's lead is weak):
  if (!partnerLikelySafe) {
    // If we hold -3 Chancelier and can dump it onto an opponent-winning trick without winning:
    const penaltyDump = losingCards.find((c) => c.id === PENALTY_CARD_ID);
    if (penaltyDump && seatToTeam(currentWinnerSeat) !== myTeam) {
      return penaltyDump.id;
    }

    // Try to win the trick if we can (avoiding winning with 0DE if possible)
    if (winningCards.length > 0) {
      const goodWins = winningCards.filter((c) => c.id !== PENALTY_CARD_ID);
      const pool = goodWins.length > 0 ? goodWins : winningCards;
      // If +5 is in the trick and we're not last, win with our strongest card; else win cheaply
      if (trickHasBonus && !isLastToPlay) {
        pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
      } else {
        pool.sort((a, b) => cardDangerRank(a, ctx.trumpSuit) - cardDangerRank(b, ctx.trumpSuit));
      }
      return pool[0].id;
    }
  }

  // Cannot win (or chose not to): dump lowest card, NEVER throwing +5 Maréchal to opponents if avoidable
  const fallbackPool = losingCards.length > 0 ? losingCards : legal;
  const noBonus = fallbackPool.filter((c) => c.id !== BONUS_CARD_ID);
  const pool = noBonus.length > 0 ? noBonus : fallbackPool;
  pool.sort((a, b) => cardDangerRank(a, ctx.trumpSuit) - cardDangerRank(b, ctx.trumpSuit));
  return pool[0].id;
}

export const ludoBot: AIModel = {
  id: 'heuristic-ludo',
  name: 'Ludo',
  authorModel: 'heuristic-basic',
  description: 'IA de base raisonnable : jeu simple et sans grosses erreurs',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default ludoBot;
