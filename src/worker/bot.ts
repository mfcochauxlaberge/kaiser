import {
  type BotLevel,
  type Card,
  type SeatIndex,
  type Suit,
  type TrickCard,
} from '../shared/types';
import {
  bidStrength,
  evaluateTrickWinner,
  getLegalCardIds,
  isBidLegal,
  partnerSeat,
  RANK_POWER,
  SUITS,
} from './kaiser';

export interface BotPlayContext {
  seat: SeatIndex;
  hand: Card[];
  trumpSuit: Suit | null;
  noTrump: boolean;
  trickNumber: number;
  currentTrick: TrickCard[];
  playedCards: Card[];
  bidderSeat: SeatIndex;
}

function randomPick<T>(items: T[]): T {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return items[arr[0] % items.length];
}

function evaluateSuitStrength(hand: Card[], suit: Suit): number {
  const cards = hand.filter((c) => c.suit === suit);
  let score = 0;
  for (const c of cards) {
    if (c.rank === 'A') score += 1.6;
    else if (c.rank === 'K') score += 1.1;
    else if (c.rank === 'Q') score += 0.7;
    else if (c.rank === 'J') score += 0.4;
    else if (c.rank === '10') score += 0.25;
    else score += 0.1;
  }
  if (cards.length >= 4) score += (cards.length - 3) * 0.9;
  if (suit === 'H' && cards.some((c) => c.id === '5H') && cards.length >= 3) {
    score += 1.4;
  }
  return score;
}

function estimateHandPoints(hand: Card[]): {
  bestSuit: Suit;
  bestSuitExpected: number;
  noTrumpExpected: number;
} {
  let bestSuit: Suit = 'S';
  let bestSuitVal = -1;

  for (const suit of SUITS) {
    const val = evaluateSuitStrength(hand, suit);
    if (val > bestSuitVal) {
      bestSuitVal = val;
      bestSuit = suit;
    }
  }

  let expected = 1.8;
  const trumps = hand.filter((c) => c.suit === bestSuit);
  expected += Math.min(4.5, evaluateSuitStrength(hand, bestSuit) * 0.85);

  for (const suit of SUITS) {
    if (suit === bestSuit) continue;
    const sc = hand.filter((c) => c.suit === suit);
    if (sc.some((c) => c.rank === 'A')) expected += 1.1;
    if (sc.some((c) => c.rank === 'K') && sc.length >= 2) expected += 0.55;
    if (sc.length === 0 && trumps.length >= 3) expected += 0.9;
    if (sc.length === 1 && trumps.length >= 3 && sc[0].id !== '5H') expected += 0.45;
  }

  const has5H = hand.some((c) => c.id === '5H');
  if (has5H) {
    const hearts = hand.filter((c) => c.suit === 'H');
    if (bestSuit === 'H' && hearts.length >= 3) expected += 2.2;
    else if (hearts.some((c) => c.rank === 'A')) expected += 1.5;
    else expected += 0.4;
  }

  const has3S = hand.some((c) => c.id === '3S');
  if (has3S) {
    const spades = hand.filter((c) => c.suit === 'S');
    if (spades.length === 1 && bestSuit !== 'S') expected += 0.3;
    else expected -= 0.7;
  }

  let ntExpected = 1.5;
  for (const suit of SUITS) {
    const sc = hand.filter((c) => c.suit === suit);
    if (sc.some((c) => c.rank === 'A')) ntExpected += 1.3;
    if (sc.some((c) => c.rank === 'K') && sc.length >= 2) ntExpected += 0.8;
    if (sc.some((c) => c.rank === 'Q') && sc.length >= 3) ntExpected += 0.4;
  }
  if (has5H && hand.some((c) => c.id === 'AH')) ntExpected += 1.5;

  return {
    bestSuit,
    bestSuitExpected: expected,
    noTrumpExpected: ntExpected,
  };
}

export function chooseBotBid(params: {
  level: BotLevel;
  seat: SeatIndex;
  dealerSeat: SeatIndex;
  bidsCount: number;
  hand: Card[];
  highestBid: { seat: SeatIndex; amount: number; noTrump: boolean } | null;
}): { pass: boolean; amount?: number; noTrump?: boolean } {
  const { level, seat, dealerSeat, bidsCount, hand, highestBid } = params;
  const isDealer = seat === dealerSeat;
  const isFirstBidder = bidsCount === 0;
  const mustBid = isFirstBidder || (isDealer && highestBid === null);

  if (level === 'bad') {
    if (mustBid) {
      const r = new Uint32Array(1);
      crypto.getRandomValues(r);
      const amt = 3 + (r[0] % 4); // 3..6
      return { pass: false, amount: amt, noTrump: false };
    }
    const r = new Uint32Array(1);
    crypto.getRandomValues(r);
    if (r[0] % 100 < 55) {
      return { pass: true };
    }
    const minAmount = highestBid ? (isDealer ? highestBid.amount : highestBid.amount + 1) : 4;
    if (minAmount <= 8) {
      const check = isBidLegal({
        seat,
        dealerSeat,
        bidsCount,
        highestBid,
        pass: false,
        amount: minAmount,
        noTrump: false,
      });
      if (check.ok) return { pass: false, amount: minAmount, noTrump: false };
    }
    return { pass: true };
  }

  const evalRes = estimateHandPoints(hand);
  let targetBid = Math.max(1, Math.min(11, Math.floor(evalRes.bestSuitExpected)));

  if (level === 'very_good') {
    targetBid = Math.max(1, Math.min(11, Math.round(evalRes.bestSuitExpected - 0.2)));
  }

  if (mustBid) {
    const openAmt = Math.max(1, Math.min(9, targetBid));
    return {
      pass: false,
      amount: openAmt,
      noTrump: false,
    };
  }

  // Subsequent bidders find cheapest legal bid <= targetBid
  const candidates: Array<{ amount: number; noTrump: boolean }> = [];
  for (let amt = 1; amt <= targetBid; amt++) {
    candidates.push({ amount: amt, noTrump: false });
  }

  const legal = candidates.filter(
    (c) =>
      isBidLegal({
        seat,
        dealerSeat,
        bidsCount,
        highestBid,
        pass: false,
        amount: c.amount,
        noTrump: c.noTrump,
      }).ok
  );

  if (legal.length === 0) {
    return { pass: true };
  }

  legal.sort((a, b) => bidStrength(a.amount, a.noTrump) - bidStrength(b.amount, b.noTrump));
  return { pass: false, amount: legal[0].amount, noTrump: legal[0].noTrump };
}

export function chooseBotCard(level: BotLevel, ctx: BotPlayContext): Card {
  const { seat, hand, trumpSuit, noTrump, trickNumber, currentTrick, playedCards } = ctx;
  const legalIds = new Set(getLegalCardIds(hand, currentTrick));
  const legalCards = hand.filter((c) => legalIds.has(c.id));

  if (legalCards.length === 1) {
    return legalCards[0];
  }

  if (level === 'bad') {
    return randomPick(legalCards);
  }

  // First card of the round defines trump when !noTrump!
  // Lead a strong card (avoiding 5H/3S) from the bot's best suit to establish trump.
  if (trickNumber === 1 && currentTrick.length === 0 && !noTrump && trumpSuit === null) {
    const bestSuit = estimateHandPoints(hand).bestSuit;
    const suitCards = legalCards.filter((c) => c.suit === bestSuit);
    if (suitCards.length > 0) {
      const safeCards = suitCards.filter((c) => c.id !== '5H' && c.id !== '3S');
      const pool = safeCards.length > 0 ? safeCards : suitCards;
      pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
      return pool[0];
    }
  }

  const pSeat = partnerSeat(seat);
  const trickHas5H = currentTrick.some((t) => t.card.id === '5H');
  const trickHas3S = currentTrick.some((t) => t.card.id === '3S');
  const isLeading = currentTrick.length === 0;
  const isLast = currentTrick.length === 3;

  const playedSet = new Set(playedCards.map((c) => c.id));
  const isBossInSuit = (card: Card): boolean => {
    const suitRanks: Array<Card['rank']> = ['A', 'K', 'Q', 'J', '10', '9', '8'];
    for (const r of suitRanks) {
      if (RANK_POWER[r] <= RANK_POWER[card.rank]) break;
      if (!playedSet.has(`${r}${card.suit}`)) return false;
    }
    return true;
  };

  const scoreCard = (card: Card): number => {
    let score = 0;
    const isTrump = trumpSuit !== null && card.suit === trumpSuit;
    const power = RANK_POWER[card.rank];

    if (isLeading) {
      if (card.id === '5H') return -100;
      if (card.id === '3S') {
        return level === 'very_good' ? -25 : -10;
      }
      if (!isTrump && isBossInSuit(card)) {
        score += 35;
        if (card.suit === 'H' && !playedSet.has('5H') && !hand.some((c) => c.id === '5H')) {
          score += level === 'very_good' ? 15 : 5;
        }
      } else if (isTrump && isBossInSuit(card)) {
        score += level === 'very_good' ? 28 : 18;
      } else {
        score += (15 - power) * 1.2;
        if (isTrump) score -= 8;
      }
      return score;
    }

    const currentWinner = evaluateTrickWinner(currentTrick, trumpSuit);
    const partnerWinning = currentWinner === pSeat;

    const simulatedTrick: TrickCard[] = [...currentTrick, { seat, card }];
    const newWinner = evaluateTrickWinner(simulatedTrick, trumpSuit);
    const iWin = newWinner === seat;
    const teamWins = newWinner === seat || newWinner === pSeat;

    if (card.id === '5H') {
      if (partnerWinning && (isLast || level === 'good')) {
        return 120;
      }
      if (partnerWinning && level === 'very_good') {
        const winCard = currentTrick.find((t) => t.seat === pSeat)!.card;
        if (isBossInSuit(winCard) || (trumpSuit && winCard.suit === trumpSuit)) {
          return 110;
        }
        return -40;
      }
      return -120;
    }

    if (card.id === '3S') {
      if (!teamWins) {
        return 115;
      }
      if (partnerWinning && isLast) {
        return -95;
      }
      return -60;
    }

    if (trickHas3S) {
      if (iWin) {
        score -= 75;
      } else if (!teamWins) {
        score += 45;
      }
      if (!iWin) score += power * 1.5;
      return score;
    }

    if (trickHas5H) {
      if (partnerWinning && isLast) {
        return 50 - power - (isTrump ? 10 : 0);
      }
      if (iWin) {
        return 90 + (isLast ? 15 - power : power * 0.5) - (isTrump ? 3 : 0);
      }
      return -power - (isTrump ? 15 : 0);
    }

    if (partnerWinning) {
      const winCard = currentTrick.find((t) => t.seat === pSeat)!.card;
      const partnerSafe =
        isLast ||
        (level === 'very_good' &&
          (isBossInSuit(winCard) ||
            (trumpSuit !== null && winCard.suit === trumpSuit && RANK_POWER[winCard.rank] >= 12)));

      if (partnerSafe) {
        return 30 - power * 1.5 - (isTrump ? 18 : 0);
      }
    }

    if (iWin) {
      if (isLast) {
        score += 42 - power * 1.2 - (isTrump ? 6 : 0);
      } else {
        score += 34 + (isBossInSuit(card) ? 10 : 0) - (isTrump ? 4 : 0);
      }
    } else {
      score += 10 - power * 1.6 - (isTrump ? 22 : 0);
    }

    return score;
  };

  let bestCard = legalCards[0];
  let bestScore = -Infinity;
  for (const card of legalCards) {
    const s = scoreCard(card);
    if (s > bestScore) {
      bestScore = s;
      bestCard = card;
    }
  }
  return bestCard;
}
