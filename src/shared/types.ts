export type Suit = 'FR' | 'RU' | 'DE' | 'EN';
export type Rank = '7' | '6' | '5' | '4' | '3' | '2' | '1' | '0';

export interface Card {
  suit: Suit;
  rank: Rank;
  id: string; // e.g., "0FR" (Maréchal +5), "0DE" (Chancelier -3), "7FR"
}

export const BONUS_CARD_ID = '0FR'; // Maréchal (Rouge) = +5 pts
export const PENALTY_CARD_ID = '0DE'; // Chancelier (Brun) = -3 pts

export type SeatIndex = 0 | 1 | 2 | 3;
export type TeamIndex = 0 | 1; // 0 = Sud/Nord (0 & 2), 1 = Ouest/Est (1 & 3)

export type GameStatus = 'waiting' | 'playing' | 'finished';
export type GameMode = 'casual' | 'competitive' | 'practice';
export type CardAppearance =
  | 'classic'
  | 'high-contrast'
  | 'traditional'
  | 'hockey'
  | 'elements'
  | 'pokemon'
  | 'fruits'
  | 'wildlife'
  | 'gems'
  | 'cosmos'
  | 'seasons'
  | 'medieval';

export function normalizeCardAppearance(value: unknown): CardAppearance {
  if (value === 'high-contrast') return 'high-contrast';
  if (value === 'traditional') return 'traditional';
  if (value === 'hockey') return 'hockey';
  if (value === 'elements') return 'elements';
  if (value === 'pokemon') return 'pokemon';
  if (value === 'fruits') return 'fruits';
  if (value === 'wildlife') return 'wildlife';
  if (value === 'gems') return 'gems';
  if (value === 'cosmos') return 'cosmos';
  if (value === 'seasons') return 'seasons';
  if (value === 'medieval') return 'medieval';
  return 'classic';
}

export type RoundPhase =
  | 'bidding'
  | 'playing'
  | 'trick_end'
  | 'claim_end'
  | 'round_end'
  | 'game_over';

export interface ClaimedPileCard {
  card: Card;
  seat: SeatIndex;
  offsetX: number;
  offsetY: number;
  rotation: number;
}

export interface SeatInfo {
  seat: SeatIndex;
  team: TeamIndex;
  occupied: boolean;
  userId: string | null;
  username: string | null;
  isBot: boolean;
  botLevel: string | null;
  modelId: string | null;
  elo: number | null;
  connected: boolean;
  ready: boolean;
  partyId: string | null;
}

export interface EloChangeInfo {
  seat: SeatIndex;
  entityType: 'user' | 'ai';
  entityId: string;
  entityName: string;
  eloBefore: number;
  eloAfter: number;
  delta: number;
}

export interface QuestUnlockInfo {
  seat: SeatIndex;
  entityType: 'user' | 'ai';
  entityId: string;
  questId: string;
  title: string;
  description: string;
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
  isClaimAll?: boolean;
  claimedTricksCount?: number;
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
  fiveHeartsTeam: TeamIndex; // Team that captured +5 card (0FR)
  threeSpadesTeam: TeamIndex; // Team that captured -3 card (0DE)
  bidSucceeded: boolean;
}

export interface PublicGameState {
  gameId: string;
  code: string;
  mode: GameMode;
  status: GameStatus;
  hostUserId: string;
  hostDisconnectedSince?: number | null;
  isPrivate: boolean;
  appearance: CardAppearance;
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
  forfeitTeam: TeamIndex | null;
  eloChanges: EloChangeInfo[];
  newlyUnlockedQuests?: QuestUnlockInfo[];
  readyForNextRoundSeats: SeatIndex[];
  // Viewer-specific
  mySeat: SeatIndex | null;
  isSpectator: boolean;
  myHand: Card[];
  legalCardIds: string[];
  canClaimAll: boolean;
  claimedBySeat: SeatIndex | null;
  claimedPile: ClaimedPileCard[];
  handCounts: [number, number, number, number];
  lastActionText: string | null;
}

export interface UserProfile {
  id: string;
  username: string;
  elo: number;
  rankedPlayed: number;
  rankedWon: number;
  rankedLost: number;
  gamesPlayed: number;
  gamesWon: number;
  gamesLost: number;
  totalPoints: number;
  bidsWon: number;
  bidsMade: number;
  appearance: CardAppearance;
  preselectCard: boolean;
  createdAt: number;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  type: 'user' | 'ai';
  description?: string;
  elo: number;
  rankedPlayed: number;
  rankedWon: number;
  rankedLost: number;
}

export interface StandoutPlayer {
  id: string;
  name: string;
  elo: number;
  recentPlayed: number;
  recentWon: number;
  recentLost: number;
  recentEloDelta: number;
}

export interface GlobalStats {
  totalUsers: number;
  newUsers30d: number;
  gamesTotal: number;
  games12m: number;
  games30d: number;
  games24h: number;
  standoutWindowDays: number;
  standoutPlayers: StandoutPlayer[];
}

export interface ProfileEloPoint {
  gameId: string;
  gameCode: string;
  eloBefore: number;
  eloAfter: number;
  delta: number;
  createdAt: number;
  won: boolean;
}

export interface ProfileRecentGame {
  gameId: string;
  code: string;
  won: boolean;
  myTeamScore: number;
  oppTeamScore: number;
  delta: number;
  eloAfter: number;
  finishedAt: number;
  partnerName: string;
  opponentNames: string[];
  hasReplay?: boolean;
}

export interface CompetitorProfile {
  id: string;
  type: 'user' | 'ai';
  name: string;
  description?: string;
  elo: number;
  peakElo: number;
  lowElo: number;
  rank: number | null;
  rankedPlayed: number;
  rankedWon: number;
  rankedLost: number;
  bidsWon?: number;
  bidsMade?: number;
  avgBid: number | null;
  currentStreak: { type: 'win' | 'loss'; count: number } | null;
  questsCompleted: number;
  questsTotal: number;
  createdAt: number;
  eloHistory: ProfileEloPoint[];
  recentGames: ProfileRecentGame[];
}

export interface QuestProgressItem {
  id: string;
  unlocked: boolean;
  unlockedAt: number | null;
  currentValue: number | null;
  targetValue: number | null;
  globalUnlockPct: number;
  globalUnlockCount: number;
}

export interface QuestsPageData {
  entityType: 'user' | 'ai';
  entityId: string;
  entityName: string;
  elo: number;
  completedCount: number;
  totalCount: number;
  totalEntities: number;
  quests: QuestProgressItem[];
}

export interface QuestLeaderboardEntry {
  id: string;
  type: 'user' | 'ai';
  name: string;
  elo: number;
  completedCount: number;
  totalCount: number;
  completionPct: number;
  lastUnlockedAt: number | null;
}

export interface AIModelSummary {
  id: string;
  name: string;
  elo: number;
}

export interface PartyMemberInfo {
  userId: string;
  username: string;
  elo: number;
  isHost: boolean;
  connected?: boolean;
}

export type MatchmakerServerMessage =
  | {
      type: 'queue';
      waitingCount: number;
      elapsedSeconds: number;
      maxWaitSeconds: number;
      yourElo: number;
      partyCode?: string;
      partyMembers?: PartyMemberInfo[];
    }
  | {
      type: 'party';
      partyCode: string;
      members: PartyMemberInfo[];
      isHost: boolean;
      searching: boolean;
      elapsedSeconds?: number;
      searchingCount?: number;
      notice?: string;
    }
  | { type: 'matched'; code: string }
  | { type: 'error'; message: string };

export type MatchmakerClientMessage =
  | { type: 'cancel' }
  | { type: 'start_party_queue' }
  | { type: 'cancel_party_queue' }
  | { type: 'leave_party' }
  | { type: 'refresh_party_code' }
  | { type: 'ping' };

export interface GameListItem {
  id: string;
  code: string;
  mode: GameMode;
  status: GameStatus;
  isPrivate: boolean;
  hostUsername: string;
  team0Score: number;
  team1Score: number;
  roundsPlayed: number;
  winningTeam: TeamIndex | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  hasReplay?: boolean;
  players: Array<{
    seat: SeatIndex;
    username: string;
    isBot: boolean;
    botLevel: string | null;
    team: TeamIndex;
  }>;
}

export interface ReplayBidEvent {
  seat: SeatIndex;
  pass: boolean;
  amount: number;
  noTrump: boolean;
  autoPlayed?: boolean;
}

export type ReplayPlayEvent =
  | {
      kind: 'card';
      seat: SeatIndex;
      card: Card;
      autoPlayed?: boolean;
    }
  | {
      kind: 'claim_all';
      seat: SeatIndex;
      claimedPile: ClaimedPileCard[];
      remainingTricks: number;
    };

export interface ReplayRoundRecord {
  roundNumber: number;
  dealerSeat: SeatIndex;
  initialHands: [Card[], Card[], Card[], Card[]];
  bids: ReplayBidEvent[];
  highestBid: {
    seat: SeatIndex;
    amount: number;
    noTrump: boolean;
  } | null;
  trumpSuit: Suit | null;
  plays: ReplayPlayEvent[];
  summary: RoundSummary | null;
}

export interface GameReplayData {
  version: 1;
  gameId: string;
  code: string;
  mode: GameMode;
  appearance: CardAppearance;
  seats: [SeatInfo, SeatInfo, SeatInfo, SeatInfo];
  rounds: ReplayRoundRecord[];
  winningTeam: TeamIndex | null;
  forfeitTeam: TeamIndex | null;
  finalScores: [number, number];
  eloChanges: EloChangeInfo[];
  startedAt: number | null;
  finishedAt: number | null;
  reconstructed?: boolean;
}

export type MatchHistorySort =
  | 'date_desc'
  | 'date_asc'
  | 'margin_desc'
  | 'margin_asc'
  | 'rounds_asc'
  | 'rounds_desc'
  | 'score_desc';

export type MatchHistoryComposition = 'all' | 'with_humans' | 'humans_only' | 'ai_only';
export type MatchHistoryPeriod = 'all' | '24h' | '7d' | '30d' | '365d';
export type MatchHistoryForfeitFilter = 'all' | 'exclude' | 'only';
export type MatchHistoryResultFilter = 'all' | 'win' | 'loss';

export interface MatchHistoryPlayer {
  seat: SeatIndex;
  team: TeamIndex;
  username: string;
  isBot: boolean;
  entityType: 'user' | 'ai' | null;
  entityId: string | null;
  eloBefore: number | null;
  eloAfter: number | null;
  delta: number | null;
}

export interface MatchHistoryItem {
  id: string;
  code: string;
  mode: GameMode;
  appearance: CardAppearance;
  winningTeam: TeamIndex | null;
  forfeitTeam: TeamIndex | null;
  team0Score: number;
  team1Score: number;
  margin: number;
  roundsPlayed: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  players: MatchHistoryPlayer[];
}

export interface MatchHistorySummary {
  totalMatches: number;
  avgRounds: number | null;
  avgMargin: number | null;
  maxMargin: number | null;
  forfeitCount: number;
  avgDurationMs: number | null;
  playerWins: number | null;
  playerLosses: number | null;
  playerNetElo: number | null;
}

export interface MatchHistoryCompetitorOption {
  id: string;
  type: 'user' | 'ai';
  name: string;
}

export interface MatchHistoryResponse {
  games: MatchHistoryItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: MatchHistorySummary;
  competitors: MatchHistoryCompetitorOption[];
}

export interface MatchHistoryQuery {
  page?: number;
  pageSize?: number;
  q?: string;
  playerType?: 'user' | 'ai';
  playerId?: string;
  result?: MatchHistoryResultFilter;
  composition?: MatchHistoryComposition;
  period?: MatchHistoryPeriod;
  forfeit?: MatchHistoryForfeitFilter;
  minMargin?: number;
  maxMargin?: number;
  sort?: MatchHistorySort;
}

// Client -> Server WebSocket actions
export type ClientMessage =
  | { type: 'choose_seat'; seat: SeatIndex }
  | { type: 'leave_seat' }
  | { type: 'add_bot'; seat: SeatIndex; modelId: string }
  | { type: 'remove_bot'; seat: SeatIndex }
  | { type: 'toggle_ready' }
  | { type: 'set_privacy'; isPrivate: boolean }
  | { type: 'kick_player'; seat: SeatIndex }
  | { type: 'claim_host' }
  | { type: 'leave_lobby' }
  | { type: 'start_game' }
  | { type: 'bid'; pass: boolean; amount?: number; noTrump?: boolean }
  | { type: 'play_card'; cardId: string }
  | { type: 'claim_all' }
  | { type: 'ready_next_round' }
  | { type: 'cancel_practice' }
  | { type: 'send_emoji'; emoji: string }
  | { type: 'ping' };

// Server -> Client WebSocket messages
export type ServerMessage =
  | { type: 'state'; state: PublicGameState }
  | { type: 'kicked'; message: string; partyCode?: string | null }
  | { type: 'practice_cancelled'; message: string }
  | { type: 'emoji'; id: string; seat: SeatIndex; username: string; emoji: string; sentAt: number }
  | { type: 'error'; message: string }
  | { type: 'pong'; serverNow: number };

export const GAME_EMOJIS: Array<{ emoji: string; label: string }> = [
  { emoji: '😊', label: 'Sourire' },
  { emoji: '😂', label: 'Rire' },
  { emoji: '🥳', label: 'Célébration' },
  { emoji: '😮', label: 'Surpris' },
  { emoji: '😠', label: 'Fâché' },
  { emoji: '😢', label: 'Triste' },
  { emoji: '🙄', label: 'Lever les yeux au ciel' },
  { emoji: '🤔', label: 'Intrigué' },
];

export const TARGET_SCORE = 40;
export const TURN_TIMEOUT_MS = 60_000;
export const COMPETITIVE_TURN_TIMEOUT_MS = 600_000; // 10 minutes
export const SOLO_HUMAN_TURN_TIMEOUT_MS = 7_200_000; // 120 minutes
export const ROUND_END_TIMEOUT_MS = 30_000;

export const SUIT_NAMES_FR: Record<Suit, string> = {
  FR: 'Rouge',
  RU: 'Vert',
  DE: 'Brun',
  EN: 'Bleu',
};

export const LEADER_NAMES_FR: Record<Suit, string> = {
  FR: 'Maréchal',
  RU: 'Tsar',
  DE: 'Chancelier',
  EN: 'Roi',
};

export const HOCKEY_TEAM_NAMES_FR: Record<Suit, string> = {
  FR: 'Canadiens',
  RU: 'Sénateurs',
  DE: 'Bruins',
  EN: 'Maple Leafs',
};

export const SUIT_COLORS: Record<Suit, { main: string; dark: string; soft: string }> = {
  FR: { main: '#b91c1c', dark: '#7f1d1d', soft: '#fef2f2' },
  RU: { main: '#15803d', dark: '#14532d', soft: '#f0fdf4' },
  DE: { main: '#7c4a21', dark: '#4a280e', soft: '#fdf6ef' },
  EN: { main: '#1d4ed8', dark: '#1e3a8a', soft: '#eff6ff' },
};

export const SEAT_LABELS_FR: Record<SeatIndex, string> = {
  0: 'Sud (Équipe A)',
  1: 'Ouest (Équipe B)',
  2: 'Nord (Équipe A)',
  3: 'Est (Équipe B)',
};

export const ELEMENTS_SUIT_NAMES_FR: Record<Suit, string> = {
  FR: 'Sang',
  RU: 'Nature',
  DE: 'Pollution',
  EN: 'Ciel',
};

export const POKEMON_SUIT_NAMES_FR: Record<Suit, string> = {
  FR: 'Feu',
  RU: 'Plante',
  DE: 'Combat',
  EN: 'Eau',
};

export const POKEMON_LEADER_NAMES_FR: Record<Suit, string> = {
  FR: 'Dracaufeu',
  RU: 'Florizarre',
  DE: 'Ossatueur',
  EN: 'Tortank',
};

export const TRADITIONAL_SUIT_NAMES_FR: Record<Suit, string> = {
  FR: 'Cœur',
  RU: 'Trèfle',
  DE: 'Pique',
  EN: 'Carreau',
};

export const FRUITS_SUIT_NAMES_FR: Record<Suit, string> = {
  FR: 'Pomme',
  RU: 'Kiwi',
  DE: 'Noix de coco',
  EN: 'Bleuet',
};

export const WILDLIFE_SUIT_NAMES_FR: Record<Suit, string> = {
  FR: 'Cardinal',
  RU: 'Grenouille',
  DE: 'Ours',
  EN: 'Geai bleu',
};

export const GEMS_SUIT_NAMES_FR: Record<Suit, string> = {
  FR: 'Rubis',
  RU: 'Émeraude',
  DE: 'Ambre',
  EN: 'Saphir',
};

export const COSMOS_SUIT_NAMES_FR: Record<Suit, string> = {
  FR: 'Mars',
  RU: 'Comète',
  DE: 'Astéroïde',
  EN: 'Neptune',
};

export const SEASONS_SUIT_NAMES_FR: Record<Suit, string> = {
  FR: 'Érable',
  RU: 'Fougère',
  DE: 'Pomme de pin',
  EN: 'Flocon',
};

export const MEDIEVAL_SUIT_NAMES_FR: Record<Suit, string> = {
  FR: 'Dragon',
  RU: 'Potion',
  DE: 'Coffre',
  EN: 'Cristal',
};

const ILLUSTRATED_SUIT_NAMES: Partial<Record<CardAppearance, Record<Suit, string>>> = {
  fruits: FRUITS_SUIT_NAMES_FR,
  wildlife: WILDLIFE_SUIT_NAMES_FR,
  gems: GEMS_SUIT_NAMES_FR,
  cosmos: COSMOS_SUIT_NAMES_FR,
  seasons: SEASONS_SUIT_NAMES_FR,
  medieval: MEDIEVAL_SUIT_NAMES_FR,
};

export function formatCardLabelFr(card: Card, appearance: CardAppearance = 'classic'): string {
  const customSuitNames = ILLUSTRATED_SUIT_NAMES[appearance];
  if (customSuitNames) {
    if (card.rank === '0') {
      return `${customSuitNames[card.suit]} (${SUIT_NAMES_FR[card.suit]})`;
    }
    return `${card.rank} ${customSuitNames[card.suit]}`;
  }
  if (appearance === 'traditional') {
    if (card.rank === '0') {
      return `As de ${TRADITIONAL_SUIT_NAMES_FR[card.suit]} (${SUIT_NAMES_FR[card.suit]})`;
    }
    return `${card.rank} de ${TRADITIONAL_SUIT_NAMES_FR[card.suit]}`;
  }
  if (appearance === 'hockey') {
    if (card.rank === '0') {
      return `${HOCKEY_TEAM_NAMES_FR[card.suit]} (${SUIT_NAMES_FR[card.suit]})`;
    }
    return `${card.rank} ${HOCKEY_TEAM_NAMES_FR[card.suit]}`;
  }
  if (appearance === 'elements') {
    if (card.rank === '0') {
      return `${ELEMENTS_SUIT_NAMES_FR[card.suit]} (${SUIT_NAMES_FR[card.suit]})`;
    }
    return `${card.rank} ${ELEMENTS_SUIT_NAMES_FR[card.suit]}`;
  }
  if (appearance === 'pokemon') {
    if (card.rank === '0') {
      return `${POKEMON_LEADER_NAMES_FR[card.suit]} (${POKEMON_SUIT_NAMES_FR[card.suit]})`;
    }
    return `${card.rank} ${POKEMON_SUIT_NAMES_FR[card.suit]}`;
  }
  if (card.rank === '0') {
    return `${LEADER_NAMES_FR[card.suit]} (${SUIT_NAMES_FR[card.suit]})`;
  }
  return `${card.rank} ${SUIT_NAMES_FR[card.suit]}`;
}
