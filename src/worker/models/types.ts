import type {
  BidEntry,
  Card,
  CompletedTrick,
  SeatIndex,
  Suit,
  TeamIndex,
  TrickCard,
} from '../../shared/types';

export interface ModelBidContext {
  seat: SeatIndex;
  dealerSeat: SeatIndex;
  bids: BidEntry[];
  highestBid: { seat: SeatIndex; amount: number; noTrump: boolean } | null;
  hand: Card[];
  scores: [number, number];
  roundNumber: number;
  targetScore: number;
}

export interface ModelCardContext {
  seat: SeatIndex;
  dealerSeat: SeatIndex;
  bidderSeat: SeatIndex;
  bidAmount: number;
  hand: Card[];
  legalCardIds: string[];
  trumpSuit: Suit | null;
  currentTrick: TrickCard[];
  trickNumber: number;
  tricksWon: [number, number];
  tricksHistory: CompletedTrick[];
  playedCards: Card[];
  scores: [number, number];
  roundNumber: number;
  targetScore: number;
  capturedBonusTeam: TeamIndex | null;
  capturedPenaltyTeam: TeamIndex | null;
}

export interface ModelBidDecision {
  pass: boolean;
  amount?: number;
}

export interface AIModel {
  id: string;
  name: string;
  authorModel: string; // Original LLM that authored this bot (not displayed in UI)
  description: string;
  chooseBid(ctx: ModelBidContext): ModelBidDecision;
  chooseCard(ctx: ModelCardContext): string;
}
