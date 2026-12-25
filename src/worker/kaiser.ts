import {
  type BidEntry,
  type Card,
  type Rank,
  type RoundSummary,
  type SeatIndex,
  type Suit,
  TARGET_SCORE,
  type TeamIndex,
  type TrickCard,
} from '../shared/types';

export const SUITS: Suit[] = ['S', 'H', 'C', 'D'];

export const RANK_POWER: Record<Rank, number> = {
  A: 14,
  K: 13,
  Q: 12,
  J: 11,
  '10': 10,
  '9': 9,
  '8': 8,
  '7': 7,
  '5': 5,
  '3': 3,
};

const SUIT_SORT_ORDER: Record<Suit, number> = {
  S: 0,
  H: 1,
  C: 2,
  D: 3,
};

export function seatToTeam(seat: SeatIndex): TeamIndex {
  return (seat % 2) as TeamIndex;
}

export function nextSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 1) % 4) as SeatIndex;
}

export function partnerSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 2) % 4) as SeatIndex;
}

/**
 * Standard 32-card Kaiser deck:
 * - Spades (S): A, K, Q, J, 10, 9, 8, 3 (3♠ = -3 pts)
 * - Hearts (H): A, K, Q, J, 10, 9, 8, 5 (5♥ = +5 pts)
 * - Clubs  (C): A, K, Q, J, 10, 9, 8, 7
 * - Diamonds(D): A, K, Q, J, 10, 9, 8, 7
 */
export function createDeck(): Card[] {
  const highRanks: Rank[] = ['A', 'K', 'Q', 'J', '10', '9', '8'];
  const lowBySuit: Record<Suit, Rank> = {
    S: '3',
    H: '5',
    C: '7',
    D: '7',
  };
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of [...highRanks, lowBySuit[suit]]) {
      deck.push({ suit, rank, id: `${rank}${suit}` });
    }
  }
  return deck;
}

export function shuffleDeck(deck: Card[]): Card[] {
  const copy = [...deck];
  for (let i = copy.length - 1; i > 0; i--) {
    const randArr = new Uint32Array(1);
    crypto.getRandomValues(randArr);
    const j = randArr[0] % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function sortHand(hand: Card[]): Card[] {
  return [...hand].sort((a, b) => {
    if (a.suit !== b.suit) {
      return SUIT_SORT_ORDER[a.suit] - SUIT_SORT_ORDER[b.suit];
    }
    return RANK_POWER[b.rank] - RANK_POWER[a.rank];
  });
}

export function dealHands(): [Card[], Card[], Card[], Card[]] {
  const deck = shuffleDeck(createDeck());
  return [
    sortHand(deck.slice(0, 8)),
    sortHand(deck.slice(8, 16)),
    sortHand(deck.slice(16, 24)),
    sortHand(deck.slice(24, 32)),
  ];
}

export function bidStrength(amount: number, noTrump: boolean): number {
  return amount * 2 + (noTrump ? 1 : 0);
}

/**
 * Validate whether a bid is legal.
 * - Bids are 1..12.
 * - The first bidder (bidsCount === 0) CANNOT pass.
 * - Subsequent bidders may pass or strictly beat the current highest bid,
 *   EXCEPT the dealer may equal the current highest bid.
 */
export function isBidLegal(params: {
  seat: SeatIndex;
  dealerSeat: SeatIndex;
  bidsCount: number;
  highestBid: { seat: SeatIndex; amount: number; noTrump: boolean } | null;
  pass: boolean;
  amount?: number;
  noTrump?: boolean;
}): { ok: boolean; error?: string } {
  const { seat, dealerSeat, bidsCount, highestBid, pass, amount } = params;
  const isDealer = seat === dealerSeat;
  const isFirstBidder = bidsCount === 0;

  if (pass) {
    if (isFirstBidder) {
      return {
        ok: false,
        error: 'Le premier joueur à parler ne peut pas passer et doit miser entre 1 et 12.',
      };
    }
    if (isDealer && highestBid === null) {
      return {
        ok: false,
        error: 'En tant que donneur, vous devez miser au moins 1 puisque personne n’a misé.',
      };
    }
    return { ok: true };
  }

  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1 || amount > 12) {
    return { ok: false, error: 'La mise doit être entre 1 et 12.' };
  }

  if (!highestBid) {
    return { ok: true };
  }

  if (isDealer) {
    if (amount < highestBid.amount) {
      return {
        ok: false,
        error: 'Le donneur doit au moins égaler la mise actuelle.',
      };
    }
    return { ok: true };
  }

  if (amount <= highestBid.amount) {
    return {
      ok: false,
      error: 'Votre mise doit être supérieure à la mise actuelle.',
    };
  }

  return { ok: true };
}

/**
 * Returns the IDs of cards in `hand` that are legal to play given the current trick.
 * Rule: Must follow lead suit if holding any card of that suit; otherwise any card.
 */
export function getLegalCardIds(hand: Card[], currentTrick: TrickCard[]): string[] {
  if (currentTrick.length === 0) {
    return hand.map((c) => c.id);
  }
  const leadSuit = currentTrick[0].card.suit;
  const matching = hand.filter((c) => c.suit === leadSuit);
  if (matching.length > 0) {
    return matching.map((c) => c.id);
  }
  return hand.map((c) => c.id);
}

/**
 * Determines which seat currently wins the trick (works for 1..4 cards).
 */
export function evaluateTrickWinner(
  trick: TrickCard[],
  trumpSuit: Suit | null
): SeatIndex {
  if (trick.length === 0) {
    throw new Error('Trick is empty');
  }
  const leadSuit = trick[0].card.suit;
  let winning = trick[0];

  for (let i = 1; i < trick.length; i++) {
    const challenger = trick[i];
    const winIsTrump = trumpSuit !== null && winning.card.suit === trumpSuit;
    const chalIsTrump = trumpSuit !== null && challenger.card.suit === trumpSuit;

    if (chalIsTrump && !winIsTrump) {
      winning = challenger;
    } else if (chalIsTrump && winIsTrump) {
      if (RANK_POWER[challenger.card.rank] > RANK_POWER[winning.card.rank]) {
        winning = challenger;
      }
    } else if (!winIsTrump && challenger.card.suit === leadSuit) {
      if (RANK_POWER[challenger.card.rank] > RANK_POWER[winning.card.rank]) {
        winning = challenger;
      }
    }
  }

  return winning.seat;
}

export function computeRoundSummary(params: {
  roundNumber: number;
  dealerSeat: SeatIndex;
  bidderSeat: SeatIndex;
  bidAmount: number;
  bidNoTrump: boolean;
  trumpSuit: Suit | null;
  tricksWon: [number, number];
  fiveHeartsTeam: TeamIndex;
  threeSpadesTeam: TeamIndex;
  previousScores: [number, number];
}): {
  summary: RoundSummary;
  newScores: [number, number];
  winningTeam: TeamIndex | null;
} {
  const {
    roundNumber,
    dealerSeat,
    bidderSeat,
    bidAmount,
    bidNoTrump,
    trumpSuit,
    tricksWon,
    fiveHeartsTeam,
    threeSpadesTeam,
    previousScores,
  } = params;

  const bidderTeam = seatToTeam(bidderSeat);
  const raw0 =
    tricksWon[0] + (fiveHeartsTeam === 0 ? 5 : 0) - (threeSpadesTeam === 0 ? 3 : 0);
  const raw1 =
    tricksWon[1] + (fiveHeartsTeam === 1 ? 5 : 0) - (threeSpadesTeam === 1 ? 3 : 0);

  const rawByTeam: [number, number] = [raw0, raw1];
  const bidSucceeded = rawByTeam[bidderTeam] >= bidAmount;
  const multiplier = bidNoTrump ? 2 : 1;

  const roundPts: [number, number] = [raw0, raw1];
  if (bidSucceeded) {
    roundPts[bidderTeam] = rawByTeam[bidderTeam] * multiplier;
  } else {
    roundPts[bidderTeam] = -bidAmount * multiplier;
  }

  const newScores: [number, number] = [
    previousScores[0] + roundPts[0],
    previousScores[1] + roundPts[1],
  ];

  let winningTeam: TeamIndex | null = null;
  const t0Reached = newScores[0] >= TARGET_SCORE;
  const t1Reached = newScores[1] >= TARGET_SCORE;

  if (t0Reached && t1Reached) {
    if (bidSucceeded) {
      winningTeam = bidderTeam;
    } else if (newScores[0] !== newScores[1]) {
      winningTeam = newScores[0] > newScores[1] ? 0 : 1;
    } else {
      winningTeam = (1 - bidderTeam) as TeamIndex;
    }
  } else if (t0Reached) {
    winningTeam = 0;
  } else if (t1Reached) {
    winningTeam = 1;
  }

  const summary: RoundSummary = {
    roundNumber,
    dealerSeat,
    bidderSeat,
    bidderTeam,
    bidAmount,
    bidNoTrump,
    trumpSuit,
    team0Tricks: tricksWon[0],
    team1Tricks: tricksWon[1],
    team0RawPts: raw0,
    team1RawPts: raw1,
    team0RoundPts: roundPts[0],
    team1RoundPts: roundPts[1],
    team0Total: newScores[0],
    team1Total: newScores[1],
    fiveHeartsTeam,
    threeSpadesTeam,
    bidSucceeded,
  };

  return { summary, newScores, winningTeam };
}

export function formatBidText(bid: BidEntry | { amount: number; noTrump: boolean }): string {
  if ('pass' in bid && bid.pass) return 'Passe';
  return `${bid.amount}`;
}
