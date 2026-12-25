export type Suit = 'S' | 'H' | 'C' | 'D';
export type Rank = 'A' | 'K' | 'Q' | 'J' | '10' | '9' | '8' | '7' | '5' | '3';

export interface Card {
  suit: Suit;
  rank: Rank;
  id: string; // e.g., "5H", "3S", "AS"
}

export type BotLevel = 'bad' | 'good' | 'very_good';
export type SeatIndex = 0 | 1 | 2 | 3;
export type TeamIndex = 0 | 1; // 0 = Sud/Nord (0 & 2), 1 = Ouest/Est (1 & 3)

export type GameStatus = 'waiting' | 'playing' | 'finished';

export type RoundPhase =
  | 'bidding'
  | 'playing'
  | 'trick_end'
  | 'round_end'
  | 'game_over';

export interface SeatInfo {
  seat: SeatIndex;
  team: TeamIndex;
  occupied: boolean;
  userId: string | null;
  username: string | null;
  isBot: boolean;
  botLevel: BotLevel | null;
  connected: boolean;
}

export interface SpectatorInfo {
  userId: string;
  username: string;
}

export interface BidEntry {
  seat: SeatIndex;
  pass: boolean;
  amount: number; // 1..12 if !pass
  noTrump: boolean;
}

export interface TrickCard {
  seat: SeatIndex;
  card: Card;
}

export interface CompletedTrick {
  roundNumber: number;
  trickNumber: number;
  cards: TrickCard[];
  winnerSeat: SeatIndex;
  winnerName: string;
  winnerTeam: TeamIndex;
}

export interface RoundSummary {
  roundNumber: number;
  dealerSeat: SeatIndex;
  bidderSeat: SeatIndex;
  bidderTeam: TeamIndex;
  bidAmount: number;
  bidNoTrump: boolean;
  trumpSuit: Suit | null;
  team0Tricks: number;
  team1Tricks: number;
  team0RawPts: number;
  team1RawPts: number;
  team0RoundPts: number;
  team1RoundPts: number;
  team0Total: number;
  team1Total: number;
  fiveHeartsTeam: TeamIndex;
  threeSpadesTeam: TeamIndex;
  bidSucceeded: boolean;
}

export interface PublicGameState {
  gameId: string;
  code: string;
  status: GameStatus;
  hostUserId: string;
  targetScore: number; // 40
  seats: [SeatInfo, SeatInfo, SeatInfo, SeatInfo];
  spectators: SpectatorInfo[];
  roundNumber: number;
  phase: RoundPhase | null;
  dealerSeat: SeatIndex;
  turnSeat: SeatIndex | null;
  turnDeadline: number | null; // epoch ms (60s timer)
  serverNow: number; // epoch ms for clock skew correction
  bids: BidEntry[];
  highestBid: {
    seat: SeatIndex;
    amount: number;
    noTrump: boolean;
  } | null;
  trumpSuit: Suit | null;
  noTrump: boolean;
  currentTrick: TrickCard[];
  lastTrick: {
    cards: TrickCard[];
    winnerSeat: SeatIndex;
  } | null;
  tricksHistory: CompletedTrick[];
  leadSuit: Suit | null;
  trickNumber: number; // 1..8
  tricksWon: [number, number]; // [team0, team1]
  capturedFiveHeartsTeam: TeamIndex | null;
  capturedThreeSpadesTeam: TeamIndex | null;
  scores: [number, number]; // [team0, team1]
  roundsHistory: RoundSummary[];
  winningTeam: TeamIndex | null;
  // Viewer-specific
  mySeat: SeatIndex | null;
  isSpectator: boolean;
  myHand: Card[];
  legalCardIds: string[];
  handCounts: [number, number, number, number];
  lastActionText: string | null;
}

export interface UserProfile {
  id: string;
  username: string;
  gamesPlayed: number;
  gamesWon: number;
  gamesLost: number;
  totalPoints: number;
  bidsWon: number;
  bidsMade: number;
  createdAt: number;
}

export interface GameListItem {
  id: string;
  code: string;
  status: GameStatus;
  hostUsername: string;
  team0Score: number;
  team1Score: number;
  roundsPlayed: number;
  winningTeam: TeamIndex | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  players: Array<{
    seat: SeatIndex;
    username: string;
    isBot: boolean;
    botLevel: BotLevel | null;
    team: TeamIndex;
  }>;
}

// Client -> Server WebSocket actions
export type ClientMessage =
  | { type: 'choose_seat'; seat: SeatIndex }
  | { type: 'leave_seat' }
  | { type: 'add_bot'; seat: SeatIndex; level: BotLevel }
  | { type: 'remove_bot'; seat: SeatIndex }
  | { type: 'start_game' }
  | { type: 'bid'; pass: boolean; amount?: number; noTrump?: boolean }
  | { type: 'play_card'; cardId: string }
  | { type: 'ping' };

// Server -> Client WebSocket messages
export type ServerMessage =
  | { type: 'state'; state: PublicGameState }
  | { type: 'error'; message: string }
  | { type: 'pong'; serverNow: number };

export const TARGET_SCORE = 40;
export const TURN_TIMEOUT_MS = 60_000;

export const SUIT_NAMES_FR: Record<Suit, string> = {
  S: 'Pique',
  H: 'Cœur',
  C: 'Trèfle',
  D: 'Carreau',
};

export const SUIT_SYMBOLS: Record<Suit, string> = {
  S: '♠',
  H: '♥',
  C: '♣',
  D: '♦',
};

export const BOT_LEVEL_LABELS_FR: Record<BotLevel, string> = {
  bad: 'Mauvais',
  good: 'Bon',
  very_good: 'Très bon',
};

export const SEAT_LABELS_FR: Record<SeatIndex, string> = {
  0: 'Sud (Équipe A)',
  1: 'Ouest (Équipe B)',
  2: 'Nord (Équipe A)',
  3: 'Est (Équipe B)',
};
