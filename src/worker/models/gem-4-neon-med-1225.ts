import {
  BONUS_CARD_ID,
  type Card,
  PENALTY_CARD_ID,
  type Rank,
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

const ALL_RANKS_DESC: Rank[] = ['7', '6', '5', '4', '3', '2', '1', '0'];

function scoreSuitForTrump(hand: Card[], suit: Suit): number {
  const cards = hand.filter((c) => c.suit === suit);
  let score = 0;
  for (const c of cards) {
    if (c.rank === '7') score += 1.8;
    else if (c.rank === '6') score += 1.25;
    else if (c.rank === '5') score += 0.85;
    else if (c.rank === '4') score += 0.5;
    else if (c.rank === '3') score += 0.3;
    else score += 0.12;
  }
  if (cards.length >= 4) score += (cards.length - 3) * 1.05;
  // Protecting Maréchal (+5, 0FR) with Rouge trump is huge
  if (suit === 'FR' && cards.some((c) => c.id === BONUS_CARD_ID) && cards.length >= 3) {
    score += 1.8;
  }
  return score;
}

function evaluateHand(hand: Card[]): { bestSuit: Suit; expectedPoints: number } {
  let bestSuit: Suit = 'FR';
  let bestSuitScore = -1;
  for (const suit of SUITS) {
    const s = scoreSuitForTrump(hand, suit);
    if (s > bestSuitScore) {
      bestSuitScore = s;
      bestSuit = suit;
    }
  }

  const trumps = hand.filter((c) => c.suit === bestSuit);
  let expected = 1.9; // Baseline partner contribution
  expected += Math.min(4.8, bestSuitScore * 0.82);

  for (const suit of SUITS) {
    if (suit === bestSuit) continue;
    const sc = hand.filter((c) => c.suit === suit);
    const has7 = sc.some((c) => c.rank === '7');
    const has6 = sc.some((c) => c.rank === '6');
    if (has7) expected += 1.15;
    if (has6 && sc.length >= 2) expected += 0.6;
    if (sc.length === 0 && trumps.length >= 3) expected += 1.0;
    if (sc.length === 1 && trumps.length >= 3 && sc[0].id !== BONUS_CARD_ID) {
      expected += 0.55;
    }
  }

  // Maréchal (+5) potential
  if (hand.some((c) => c.id === BONUS_CARD_ID)) {
    const fr = hand.filter((c) => c.suit === 'FR');
    if (bestSuit === 'FR' && fr.length >= 3) expected += 2.3;
    else if (fr.some((c) => c.rank === '7')) expected += 1.6;
    else expected += 0.3;
  }

  // Chancelier (-3) risk or dumpability
  if (hand.some((c) => c.id === PENALTY_CARD_ID)) {
    const de = hand.filter((c) => c.suit === 'DE');
    if (de.length === 1 && bestSuit !== 'DE') expected += 0.35;
    else expected -= 0.85;
  }

  return { bestSuit, expectedPoints: expected };
}

/**
 * gem-4-neon-med-1225:
 * Strategic Kaiser AI with card-counting, trump-control, +5 protection, and -3 dumping.
 */
export function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const { seat, dealerSeat, bids, highestBid, hand, scores, targetScore } = ctx;
  const isFirstBidder = bids.length === 0;
  const isDealer = seat === dealerSeat;
  const myTeam = seatToTeam(seat);
  const myScore = scores[myTeam];
  const oppScore = scores[1 - myTeam];

  const { expectedPoints } = evaluateHand(hand);
  // Slight aggressiveness when opponents are close to 40
  const urgencyBonus = oppScore >= targetScore - 8 && myScore < oppScore ? 0.6 : 0;
  const targetBid = Math.max(1, Math.min(11, Math.round(expectedPoints - 0.15 + urgencyBonus)));

  if (isFirstBidder) {
    return { pass: false, amount: Math.max(1, Math.min(9, targetBid)) };
  }

  // If partner already holds the highest bid and we aren't dramatically stronger, pass
  const pSeat = partnerSeat(seat);
  if (highestBid && highestBid.seat === pSeat && targetBid <= highestBid.amount + 1) {
    return { pass: true };
  }

  // Find lowest legal bid <= targetBid
  for (let amt = 1; amt <= targetBid; amt++) {
    const check = isBidLegal({
      seat,
      dealerSeat,
      bidsCount: bids.length,
      highestBid,
      pass: false,
      amount: amt,
    });
    if (check.ok) {
      return { pass: false, amount: amt };
    }
  }

  if (isDealer && highestBid === null) {
    return { pass: false, amount: 1 };
  }
  return { pass: true };
}

export function decideCard(ctx: ModelCardContext): string {
  const {
    seat,
    hand,
    legalCardIds,
    trumpSuit,
    currentTrick,
    trickNumber,
    playedCards,
    bidderSeat,
  } = ctx;

  const legalSet = new Set(legalCardIds);
  const legalCards = hand.filter((c) => legalSet.has(c.id));
  if (legalCards.length <= 1) {
    return legalCards[0]?.id ?? legalCardIds[0];
  }

  // Trick 1 lead defines trump! Lead from our strongest suit with a strong safe card.
  if (trickNumber === 1 && currentTrick.length === 0 && trumpSuit === null) {
    const { bestSuit } = evaluateHand(hand);
    const suitCards = legalCards.filter((c) => c.suit === bestSuit);
    if (suitCards.length > 0) {
      const safe = suitCards.filter(
        (c) => c.id !== BONUS_CARD_ID && c.id !== PENALTY_CARD_ID
      );
      const pool = safe.length > 0 ? safe : suitCards;
      pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
      return pool[0].id;
    }
  }

  const pSeat = partnerSeat(seat);
  const myTeam = seatToTeam(seat);
  const weAreDeclaring = seatToTeam(bidderSeat) === myTeam;
  const isLeading = currentTrick.length === 0;
  const isLast = currentTrick.length === 3;

  const playedIds = new Set(playedCards.map((c) => c.id));
  const myCardIds = new Set(hand.map((c) => c.id));

  // Is `card` guaranteed to beat every remaining card of its suit in other hands?
  const isBossInSuit = (card: Card): boolean => {
    for (const r of ALL_RANKS_DESC) {
      if (RANK_POWER[r] <= RANK_POWER[card.rank]) break;
      const cid = `${r}${card.suit}`;
      if (!playedIds.has(cid) && !myCardIds.has(cid)) return false;
    }
    return true;
  };

  const remainingTrumpsOutside =
    trumpSuit === null
      ? 0
      : ALL_RANKS_DESC.filter((r) => {
          const cid = `${r}${trumpSuit}`;
          return !playedIds.has(cid) && !myCardIds.has(cid);
        }).length;

  const bonusStillOut = !playedIds.has(BONUS_CARD_ID) && !myCardIds.has(BONUS_CARD_ID);
  const penaltyStillOut = !playedIds.has(PENALTY_CARD_ID) && !myCardIds.has(PENALTY_CARD_ID);
  const trickHasBonus = currentTrick.some((t) => t.card.id === BONUS_CARD_ID);
  const trickHasPenalty = currentTrick.some((t) => t.card.id === PENALTY_CARD_ID);

  const scoreMove = (card: Card): number => {
    const isTrump = trumpSuit !== null && card.suit === trumpSuit;
    const power = RANK_POWER[card.rank];
    let score = 0;

    if (isLeading) {
      if (card.id === BONUS_CARD_ID) return -140;
      if (card.id === PENALTY_CARD_ID) return -45;

      // Pull opponent trumps when we declared and have boss trumps
      if (isTrump && weAreDeclaring && remainingTrumpsOutside > 0 && isBossInSuit(card)) {
        score += 38;
      } else if (!isTrump && isBossInSuit(card)) {
        score += 36;
        // Hunting Maréchal (+5) with boss Rouge!
        if (card.suit === 'FR' && bonusStillOut) score += 18;
        // Careful leading high Brun if Chancelier (-3) is still out
        if (card.suit === 'DE' && penaltyStillOut) score -= 14;
      } else {
        // Probe with a safe low non-trump card
        score += (8 - power) * 2.5;
        if (isTrump) score -= 12;
        if (card.suit === 'DE' && penaltyStillOut && power <= 3) score += 8; // flush out -3 safely
      }
      return score;
    }

    const currentWinner = evaluateTrickWinner(currentTrick, trumpSuit);
    const partnerWinning = currentWinner === pSeat;
    const simulated: TrickCard[] = [...currentTrick, { seat, card }];
    const newWinner = evaluateTrickWinner(simulated, trumpSuit);
    const iWin = newWinner === seat;
    const teamWins = newWinner === seat || newWinner === pSeat;

    // Handling Maréchal (+5)
    if (card.id === BONUS_CARD_ID) {
      if (partnerWinning) {
        if (isLast) return 150;
        const winCard = currentTrick.find((t) => t.seat === pSeat)!.card;
        if (isBossInSuit(winCard) || (trumpSuit && winCard.suit === trumpSuit && remainingTrumpsOutside === 0)) {
          return 135;
        }
        return -30;
      }
      return -150;
    }

    // Handling Chancelier (-3)
    if (card.id === PENALTY_CARD_ID) {
      if (!teamWins) return 145; // Dump -3 onto opponents!
      if (partnerWinning && isLast) return -110;
      return -75;
    }

    // Trick already contains Chancelier (-3): strongly avoid winning it
    if (trickHasPenalty) {
      if (iWin) return -95 - (isTrump ? 10 : 0);
      // Dump highest non-boss dangerous card safely while losing
      return 50 + power * 2.5 - (isTrump ? 20 : 0);
    }

    // Trick already contains Maréchal (+5): fight to win it!
    if (trickHasBonus) {
      if (partnerWinning && isLast) {
        return 70 - power * 2 - (isTrump ? 12 : 0);
      }
      if (iWin) {
        return 115 + (isLast ? (8 - power) * 2 : power * 1.5) - (isTrump ? 4 : 0);
      }
      return -power * 2 - (isTrump ? 18 : 0);
    }

    // Partner is currently winning a normal trick
    if (partnerWinning) {
      const winCard = currentTrick.find((t) => t.seat === pSeat)!.card;
      const partnerSafe =
        isLast ||
        isBossInSuit(winCard) ||
        (trumpSuit !== null && winCard.suit === trumpSuit && RANK_POWER[winCard.rank] >= 5);
      if (partnerSafe) {
        return 34 - power * 2.6 - (isTrump ? 22 : 0);
      }
    }

    if (iWin) {
      if (isLast) {
        // Win with the cheapest winning card
        score += 46 - power * 2.2 - (isTrump ? 8 : 0);
      } else {
        score += 36 + (isBossInSuit(card) ? 12 : 0) - (isTrump ? 6 : 0);
      }
    } else {
      // Cannot win -> shed lowest non-trump
      score += 12 - power * 2.5 - (isTrump ? 24 : 0);
    }

    return score;
  };

  let best = legalCards[0];
  let bestScore = -Infinity;
  for (const card of legalCards) {
    const s = scoreMove(card);
    if (s > bestScore) {
      bestScore = s;
      best = card;
    }
  }

  return best.id;
}

export const gem4NeonMed1225: AIModel = {
  id: 'gem-4-neon-med-1225',
  name: 'Néo',
  authorModel: 'gem-4-neon-med-1225',
  description: 'IA compétitive Kaiser (comptage de cartes, contrôle d’atout, gestion +5 / -3)',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default gem4NeonMed1225;
