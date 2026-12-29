import {
  BONUS_CARD_ID,
  type Card,
  type ClaimedPileCard,
  type GameReplayData,
  PENALTY_CARD_ID,
  type Rank,
  type ReplayBidEvent,
  type RoundSummary,
  type SeatIndex,
  type Suit,
  type TeamIndex,
  type TrickCard,
} from './types';

export interface FeedTrickPlay {
  order: number;
  seat: SeatIndex;
  card: Card;
  autoPlayed?: boolean;
  definedTrump: boolean;
  isWinner: boolean;
  isBonus: boolean;
  isPenalty: boolean;
}

export type FeedPlayGroup =
  | {
      kind: 'trick';
      trickNumber: number;
      plays: FeedTrickPlay[];
      winnerSeat: SeatIndex | null;
      winnerTeam: TeamIndex | null;
      capturedBonus: boolean;
      capturedPenalty: boolean;
    }
  | {
      kind: 'claim_all';
      trickNumber: number;
      seat: SeatIndex;
      team: TeamIndex;
      remainingTricks: number;
      claimedPile: ClaimedPileCard[];
      capturedBonus: boolean;
      capturedPenalty: boolean;
    };

export interface FeedRoundSection {
  roundNumber: number;
  dealerSeat: SeatIndex;
  initialHands: [Card[], Card[], Card[], Card[]];
  hasHands: boolean;
  bids: Array<ReplayBidEvent & { isWinningBid: boolean }>;
  highestBid: { seat: SeatIndex; amount: number; noTrump: boolean } | null;
  trumpSuit: Suit | null;
  groups: FeedPlayGroup[];
  summary: RoundSummary | null;
}

export interface ReplayActionFeed {
  rounds: FeedRoundSection[];
  hasCardMoves: boolean;
}

const RANK_POWER: Record<Rank, number> = {
  '7': 7,
  '6': 6,
  '5': 5,
  '4': 4,
  '3': 3,
  '2': 2,
  '1': 1,
  '0': 0,
};

function evaluateTrickWinner(cards: TrickCard[], trumpSuit: Suit | null): SeatIndex {
  if (cards.length === 0) return 0;
  const leadSuit = cards[0].card.suit;
  let best = cards[0];
  for (let i = 1; i < cards.length; i++) {
    const cur = cards[i];
    const bestIsTrump = trumpSuit !== null && best.card.suit === trumpSuit;
    const curIsTrump = trumpSuit !== null && cur.card.suit === trumpSuit;
    if (curIsTrump && !bestIsTrump) {
      best = cur;
    } else if (curIsTrump === bestIsTrump && cur.card.suit === best.card.suit) {
      if (RANK_POWER[cur.card.rank] > RANK_POWER[best.card.rank]) {
        best = cur;
      }
    }
  }
  if (!trumpSuit && best.card.suit !== leadSuit) {
    return cards[0].seat;
  }
  return best.seat;
}

export function buildReplayActionFeed(replay: GameReplayData): ReplayActionFeed {
  let hasCardMoves = false;

  const rounds: FeedRoundSection[] = replay.rounds.map((round) => {
    const bids = round.bids.map((b) => ({
      ...b,
      isWinningBid:
        !b.pass &&
        round.highestBid !== null &&
        round.highestBid.seat === b.seat &&
        round.highestBid.amount === b.amount,
    }));

    const groups: FeedPlayGroup[] = [];
    let trickNumber = 1;
    let trumpSuit: Suit | null = round.plays.length === 0 ? round.trumpSuit : null;
    let pendingTrick: Array<{ seat: SeatIndex; card: Card; autoPlayed?: boolean; definedTrump: boolean }> = [];

    const flushTrick = () => {
      if (pendingTrick.length === 0) return;
      const trickCards: TrickCard[] = pendingTrick.map((p) => ({ seat: p.seat, card: p.card }));
      const isComplete = trickCards.length === 4;
      const winnerSeat = isComplete ? evaluateTrickWinner(trickCards, trumpSuit) : null;
      const winnerTeam = winnerSeat !== null ? ((winnerSeat % 2) as TeamIndex) : null;
      const plays: FeedTrickPlay[] = pendingTrick.map((p, idx) => ({
        order: idx + 1,
        seat: p.seat,
        card: p.card,
        autoPlayed: p.autoPlayed,
        definedTrump: p.definedTrump,
        isWinner: winnerSeat !== null && p.seat === winnerSeat,
        isBonus: p.card.id === BONUS_CARD_ID,
        isPenalty: p.card.id === PENALTY_CARD_ID,
      }));
      groups.push({
        kind: 'trick',
        trickNumber,
        plays,
        winnerSeat,
        winnerTeam,
        capturedBonus: plays.some((p) => p.isBonus),
        capturedPenalty: plays.some((p) => p.isPenalty),
      });
      pendingTrick = [];
      trickNumber += 1;
    };

    for (const play of round.plays) {
      hasCardMoves = true;
      if (play.kind === 'claim_all') {
        flushTrick();
        groups.push({
          kind: 'claim_all',
          trickNumber,
          seat: play.seat,
          team: (play.seat % 2) as TeamIndex,
          remainingTricks: play.remainingTricks,
          claimedPile: play.claimedPile,
          capturedBonus: play.claimedPile.some((c) => c.card.id === BONUS_CARD_ID),
          capturedPenalty: play.claimedPile.some((c) => c.card.id === PENALTY_CARD_ID),
        });
        continue;
      }

      const definedTrump = trickNumber === 1 && pendingTrick.length === 0 && trumpSuit === null;
      if (definedTrump) {
        trumpSuit = play.card.suit;
      }
      pendingTrick.push({
        seat: play.seat,
        card: play.card,
        autoPlayed: play.autoPlayed,
        definedTrump,
      });

      if (pendingTrick.length === 4) {
        flushTrick();
      }
    }

    flushTrick();

    const hasHands = round.initialHands.some((h) => h.length > 0);
    return {
      roundNumber: round.roundNumber,
      dealerSeat: round.dealerSeat,
      initialHands: round.initialHands,
      hasHands,
      bids,
      highestBid: round.highestBid,
      trumpSuit: trumpSuit ?? round.trumpSuit,
      groups,
      summary: round.summary,
    };
  });

  return { rounds, hasCardMoves };
}
