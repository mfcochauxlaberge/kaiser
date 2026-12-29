import { DurableObject } from 'cloudflare:workers';
import {
  BONUS_CARD_ID,
  type BidEntry,
  type Card,
  type CardAppearance,
  type ClaimedPileCard,
  type ClientMessage,
  COMPETITIVE_TURN_TIMEOUT_MS,
  SOLO_HUMAN_TURN_TIMEOUT_MS,
  type CompletedTrick,
  type EloChangeInfo,
  formatCardLabelFr,
  GAME_EMOJIS,
  type GameMode,
  type GameReplayData,
  type GameStatus,
  normalizeCardAppearance,
  PENALTY_CARD_ID,
  type PublicGameState,
  type QuestUnlockInfo,
  type ReplayPlayEvent,
  type ReplayRoundRecord,
  ROUND_END_TIMEOUT_MS,
  type RoundPhase,
  type RoundSummary,
  type SeatIndex,
  type SeatInfo,
  type ServerMessage,
  type SpectatorInfo,
  type Suit,
  SUIT_NAMES_FR,
  TARGET_SCORE,
  TURN_TIMEOUT_MS,
  type TeamIndex,
  type TrickCard,
} from '../shared/types';
import { computeTeamEloUpdates, DEFAULT_ELO, type EloSeatInput } from './elo';
import type { Env } from './env';
import {
  computeRoundSummary,
  dealHands,
  evaluateTrickWinner,
  formatBidText,
  getLegalCardIds,
  isBidLegal,
  nextSeat,
  seatToTeam,
  sortHand,
} from './kaiser';
import {
  AI_MODELS,
  getAIModel,
  safeChooseModelBid,
  safeChooseModelCard,
  syncAIModelsToD1,
} from './models';
import {
  evaluateAndUnlockQuestsForFinishedGame,
  type FinishedGameQuestSeat,
  type RoundQuestMeta,
} from './quests';

interface SocketMeta {
  userId: string;
  username: string;
}

interface InternalRoomState {
  initialized: boolean;
  gameId: string;
  code: string;
  mode: GameMode;
  status: GameStatus;
  isPrivate: boolean;
  appearance: CardAppearance;
  hostUserId: string;
  hostUsername: string;
  hostDisconnectedSince?: number | null;
  seats: [SeatInfo, SeatInfo, SeatInfo, SeatInfo];
  roundNumber: number;
  phase: RoundPhase | null;
  dealerSeat: SeatIndex;
  turnSeat: SeatIndex | null;
  turnDeadline: number | null;
  hands: [Card[], Card[], Card[], Card[]];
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
  playedCards: Card[];
  trickNumber: number;
  tricksWon: [number, number];
  capturedFiveHeartsTeam: TeamIndex | null;
  capturedThreeSpadesTeam: TeamIndex | null;
  scores: [number, number];
  roundsHistory: RoundSummary[];
  winningTeam: TeamIndex | null;
  forfeitTeam: TeamIndex | null;
  eloChanges: EloChangeInfo[];
  newlyUnlockedQuests?: QuestUnlockInfo[];
  readyForNextRoundSeats: SeatIndex[];
  lastActionText: string | null;
  claimedBySeat: SeatIndex | null;
  claimedPile: ClaimedPileCard[];
  pendingAlarmKind:
    | 'bot_turn'
    | 'auto_last_card'
    | 'human_timeout'
    | 'trick_end'
    | 'claim_end'
    | 'round_end'
    | 'lobby_empty_cleanup'
    | 'host_disconnect_grace'
    | null;
  pendingAlarmAt: number | null;
  userBidStats: Record<string, { bidsWon: number; bidsMade: number }>;
  premadeTeams?: [boolean, boolean];
  anonymizePlayers?: boolean;
  replayRounds?: ReplayRoundRecord[];
  startedAt?: number | null;
  finishedAt?: number | null;
  roundQuestMeta?: RoundQuestMeta[];
}

function createEmptySeats(): [SeatInfo, SeatInfo, SeatInfo, SeatInfo] {
  return [0, 1, 2, 3].map((i) => ({
    seat: i as SeatIndex,
    team: seatToTeam(i as SeatIndex),
    occupied: false,
    userId: null,
    username: null,
    isBot: false,
    botLevel: null,
    modelId: null,
    elo: null,
    connected: false,
    ready: false,
    partyId: null,
  })) as [SeatInfo, SeatInfo, SeatInfo, SeatInfo];
}

export class GameRoom extends DurableObject<Env> {
  private room: InternalRoomState | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private async loadRoom(): Promise<InternalRoomState | null> {
    if (this.room) return this.room;
    const stored = await this.ctx.storage.get<InternalRoomState>('room');
    if (stored) {
      if (!Array.isArray(stored.tricksHistory)) stored.tricksHistory = [];
      if (!stored.mode) stored.mode = 'competitive';
      if (stored.isPrivate === undefined) stored.isPrivate = true;
      if (!stored.appearance) stored.appearance = 'classic';
      if (stored.anonymizePlayers === undefined) {
        stored.anonymizePlayers = stored.mode === 'competitive';
      }
      if (stored.forfeitTeam === undefined) stored.forfeitTeam = null;
      if (!Array.isArray(stored.eloChanges)) stored.eloChanges = [];
      if (!Array.isArray(stored.readyForNextRoundSeats)) stored.readyForNextRoundSeats = [];
      if (stored.claimedBySeat === undefined) stored.claimedBySeat = null;
      if (!Array.isArray(stored.claimedPile)) stored.claimedPile = [];
      for (const s of stored.seats) {
        if (s.modelId === undefined) s.modelId = null;
        if (s.elo === undefined) s.elo = null;
        if (s.ready === undefined) s.ready = s.isBot;
        if (s.partyId === undefined) s.partyId = null;
      }
      this.room = stored;
    }
    return this.room;
  }

  private async saveRoom(): Promise<void> {
    if (!this.room) return;
    await this.ctx.storage.put('room', this.room);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/init' && request.method === 'POST') {
      const body = (await request.json()) as {
        gameId: string;
        code: string;
        hostUserId: string;
        hostUsername: string;
        hostElo?: number;
        appearance?: CardAppearance;
        partner?: {
          userId: string;
          username: string;
          elo: number;
          partyId: string;
        };
      };
      const seats = createEmptySeats();
      const partyId = body.partner?.partyId ?? null;
      seats[0] = {
        seat: 0,
        team: 0,
        occupied: true,
        userId: body.hostUserId,
        username: body.hostUsername,
        isBot: false,
        botLevel: null,
        modelId: null,
        elo: body.hostElo ?? DEFAULT_ELO,
        connected: false,
        ready: false,
        partyId,
      };
      if (body.partner) {
        seats[2] = {
          seat: 2,
          team: 0,
          occupied: true,
          userId: body.partner.userId,
          username: body.partner.username,
          isBot: false,
          botLevel: null,
          modelId: null,
          elo: body.partner.elo ?? DEFAULT_ELO,
          connected: false,
          ready: false,
          partyId,
        };
      }
      this.room = {
        initialized: true,
        gameId: body.gameId,
        code: body.code,
        mode: 'competitive',
        isPrivate: true,
        appearance: normalizeCardAppearance(body.appearance),
        anonymizePlayers: false,
        status: 'waiting',
        hostUserId: body.hostUserId,
        hostUsername: body.hostUsername,
        seats,
        roundNumber: 0,
        phase: null,
        dealerSeat: 0,
        turnSeat: null,
        turnDeadline: null,
        hands: [[], [], [], []],
        bids: [],
        highestBid: null,
        trumpSuit: null,
        noTrump: false,
        currentTrick: [],
        lastTrick: null,
        tricksHistory: [],
        playedCards: [],
        trickNumber: 0,
        tricksWon: [0, 0],
        capturedFiveHeartsTeam: null,
        capturedThreeSpadesTeam: null,
        scores: [0, 0],
        roundsHistory: [],
        winningTeam: null,
        forfeitTeam: null,
        eloChanges: [],
        readyForNextRoundSeats: [],
        lastActionText: `${body.hostUsername} a créé la partie.`,
        claimedBySeat: null,
        claimedPile: [],
        pendingAlarmKind: null,
        pendingAlarmAt: null,
        userBidStats: {},
      };
      await this.saveRoom();
      await this.syncPlayersToD1();
      return Response.json({ ok: true });
    }

    if (url.pathname === '/init-competitive' && request.method === 'POST') {
      const body = (await request.json()) as {
        gameId: string;
        code: string;
        mode?: GameMode;
        hostUserId: string;
        hostUsername: string;
        appearance?: CardAppearance;
        premadeTeams?: [boolean, boolean];
        seats: Array<{
          seat: SeatIndex;
          userId: string | null;
          username: string;
          isBot: boolean;
          modelId: string | null;
          elo: number;
        }>;
      };

      const seats = createEmptySeats();
      for (const s of body.seats) {
        seats[s.seat] = {
          seat: s.seat,
          team: seatToTeam(s.seat),
          occupied: true,
          userId: s.userId,
          username: s.username,
          isBot: s.isBot,
          botLevel: null,
          modelId: s.modelId,
          elo: s.elo,
          connected: s.isBot,
          ready: true,
          partyId: null,
        };
      }

      const roomMode: GameMode = body.mode === 'practice' ? 'practice' : 'competitive';
      this.room = {
        initialized: true,
        gameId: body.gameId,
        code: body.code,
        mode: roomMode,
        isPrivate: true,
        appearance: normalizeCardAppearance(body.appearance),
        anonymizePlayers: false,
        premadeTeams: body.premadeTeams ?? [false, false],
        status: 'waiting',
        hostUserId: body.hostUserId,
        hostUsername: body.hostUsername,
        seats,
        roundNumber: 0,
        phase: null,
        dealerSeat: 0,
        turnSeat: null,
        turnDeadline: null,
        hands: [[], [], [], []],
        bids: [],
        highestBid: null,
        trumpSuit: null,
        noTrump: false,
        currentTrick: [],
        lastTrick: null,
        tricksHistory: [],
        playedCards: [],
        trickNumber: 0,
        tricksWon: [0, 0],
        capturedFiveHeartsTeam: null,
        capturedThreeSpadesTeam: null,
        scores: [0, 0],
        roundsHistory: [],
        winningTeam: null,
        forfeitTeam: null,
        eloChanges: [],
        readyForNextRoundSeats: [],
        lastActionText:
          roomMode === 'practice'
            ? 'Mode pratique (sans Elo) — bonne pratique !'
            : 'Partie compétitive trouvée — bonne chance !',
        claimedBySeat: null,
        claimedPile: [],
        pendingAlarmKind: null,
        pendingAlarmAt: null,
        userBidStats: {},
      };
      await this.startGame();
      return Response.json({ ok: true });
    }

    if (url.pathname === '/assign-waiting' && request.method === 'POST') {
      const room = await this.loadRoom();
      if (!room || !room.initialized || room.status !== 'waiting') {
        return Response.json({ ok: false, error: 'Salon non disponible.' }, { status: 409 });
      }
      const body = (await request.json()) as {
        partyId: string | null;
        allowPrivate?: boolean;
        players: Array<{ userId: string; username: string; elo: number }>;
      };
      if (room.isPrivate && !body.allowPrivate) {
        return Response.json({ ok: false, error: 'Ce salon est privé.' }, { status: 403 });
      }
      // Never drop public matchmaking players into an empty salon during its 5-min grace window
      if (!body.allowPrivate && this.getConnectedHumanUsers().length === 0) {
        return Response.json({ ok: false, error: 'Salon temporairement vide.' }, { status: 409 });
      }
      const players = body.players ?? [];
      if (players.length === 0 || players.length > 2) {
        return Response.json({ ok: false, error: 'Nombre de joueurs invalide.' }, { status: 400 });
      }

      // Remove any existing seats held by these players first (idempotent)
      const incomingIds = new Set(players.map((p) => p.userId));
      const existingSeats = room.seats.filter((s) => s.userId && incomingIds.has(s.userId));
      if (existingSeats.length === players.length) {
        return Response.json({ ok: true });
      }

      if (players.length === 1) {
        const empty = room.seats.find((s) => !s.occupied);
        if (!empty) {
          return Response.json({ ok: false, error: 'Salon complet.' }, { status: 409 });
        }
        const p = players[0];
        room.seats[empty.seat] = {
          seat: empty.seat,
          team: seatToTeam(empty.seat),
          occupied: true,
          userId: p.userId,
          username: p.username,
          isBot: false,
          botLevel: null,
          modelId: null,
          elo: p.elo ?? DEFAULT_ELO,
          connected: false,
          ready: false,
          partyId: null,
        };
        room.lastActionText = `${p.username} a rejoint le salon.`;
      } else {
        // Duo: needs 2 empty seats on the same team ([0, 2] or [1, 3])
        const teamPairs: Array<[SeatIndex, SeatIndex]> = [
          [0, 2],
          [1, 3],
        ];
        let chosenPair: [SeatIndex, SeatIndex] | null = null;
        for (const pair of teamPairs) {
          const sA = room.seats[pair[0]];
          const sB = room.seats[pair[1]];
          const aFree = !sA.occupied || (sA.userId !== null && incomingIds.has(sA.userId));
          const bFree = !sB.occupied || (sB.userId !== null && incomingIds.has(sB.userId));
          if (aFree && bFree) {
            chosenPair = pair;
            break;
          }
        }
        if (!chosenPair) {
          return Response.json(
            { ok: false, error: "Pas assez de places libres dans la même équipe pour votre duo." },
            { status: 409 }
          );
        }
        for (const s of room.seats) {
          if (s.userId && incomingIds.has(s.userId)) {
            room.seats[s.seat] = createEmptySeats()[s.seat];
          }
        }
        const pid = body.partyId ?? `duo-${Date.now()}`;
        players.forEach((p, idx) => {
          const targetSeat = chosenPair![idx];
          room.seats[targetSeat] = {
            seat: targetSeat,
            team: seatToTeam(targetSeat),
            occupied: true,
            userId: p.userId,
            username: p.username,
            isBot: false,
            botLevel: null,
            modelId: null,
            elo: p.elo ?? DEFAULT_ELO,
            connected: false,
            ready: false,
            partyId: pid,
          };
        });
        room.lastActionText = `${players[0].username} & ${players[1].username} ont rejoint le salon en équipe.`;
      }

      await this.saveRoom();
      await this.syncPlayersToD1();
      this.broadcastState();
      return Response.json({ ok: true });
    }

    if (url.pathname === '/replay' && request.method === 'GET') {
      const room = await this.loadRoom();
      if (!room || !room.initialized) {
        return Response.json({ error: 'Partie introuvable.' }, { status: 404 });
      }
      if (room.status !== 'finished') {
        return Response.json({ error: "Cette partie n'est pas encore terminée." }, { status: 400 });
      }
      return Response.json({ replay: this.buildReplayData() });
    }

    if (url.pathname === '/cleanup' && request.method === 'DELETE') {
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(1000, 'Partie expirée pour inactivité');
        } catch {
          // ignore
        }
      }
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.room = null;
      return Response.json({ ok: true });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const room = await this.loadRoom();
      if (!room || !room.initialized) {
        return new Response('Partie introuvable', { status: 404 });
      }
      const userId = request.headers.get('X-User-Id');
      const username = request.headers.get('X-Username');
      if (!userId || !username) {
        return new Response('Authentification requise', { status: 401 });
      }
      // Practice games are strictly private to their seated human participants (no guests/spectators)
      if (room.mode === 'practice') {
        const isParticipant = room.seats.some((s) => !s.isBot && s.userId === userId);
        if (!isParticipant) {
          return new Response('Partie pratique privée : accès refusé.', { status: 403 });
        }
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      this.ctx.acceptWebSocket(server);
      const meta: SocketMeta = { userId, username };
      server.serializeAttachment(meta);

      this.refreshConnectionFlags();
      if (room.status === 'waiting') {
        // Cancel empty-lobby cleanup timer as soon as any human connects
        if (room.pendingAlarmKind === 'lobby_empty_cleanup') {
          room.pendingAlarmKind = null;
          room.pendingAlarmAt = null;
          await this.ctx.storage.deleteAlarm();
        }
        // Host returned: clear disconnect timestamp and grace alarm
        if (userId === room.hostUserId && room.hostDisconnectedSince) {
          room.hostDisconnectedSince = null;
          if (room.pendingAlarmKind === 'host_disconnect_grace') {
            room.pendingAlarmKind = null;
            room.pendingAlarmAt = null;
            await this.ctx.storage.deleteAlarm();
          }
        }
      }
      await this.saveRoom();
      this.broadcastState();

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const room = await this.loadRoom();
    if (!room) return;
    const meta = ws.deserializeAttachment() as SocketMeta | null;
    if (!meta) return;

    let msg: ClientMessage;
    try {
      const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      this.sendError(ws, 'Message invalide.');
      return;
    }

    if (msg.type === 'ping') {
      const pong: ServerMessage = { type: 'pong', serverNow: Date.now() };
      ws.send(JSON.stringify(pong));
      return;
    }

    if (msg.type === 'cancel_practice') {
      if (room.mode !== 'practice') {
        this.sendError(ws, 'Seule une partie pratique peut être annulée.');
        return;
      }
      const isParticipant = room.seats.some((s) => !s.isBot && s.userId === meta.userId);
      if (!isParticipant) return;

      const cancelMsg: ServerMessage = {
        type: 'practice_cancelled',
        message: `${meta.username} a annulé la partie pratique.`,
      };
      const serialized = JSON.stringify(cancelMsg);
      for (const clientWs of this.ctx.getWebSockets()) {
        try {
          clientWs.send(serialized);
          clientWs.close(4403, 'Partie pratique annulée');
        } catch {
          // ignore
        }
      }
      await this.deleteWaitingRoom();
      return;
    }

    if (msg.type === 'send_emoji') {
      const allowed = GAME_EMOJIS.some((e) => e.emoji === msg.emoji);
      if (!allowed) return;
      const mySeatInfo = room.seats.find((s) => !s.isBot && s.userId === meta.userId);
      if (!mySeatInfo) return;
      const payload: ServerMessage = {
        type: 'emoji',
        id: crypto.randomUUID(),
        seat: mySeatInfo.seat,
        username: meta.username,
        emoji: msg.emoji,
        sentAt: Date.now(),
      };
      const serialized = JSON.stringify(payload);
      for (const clientWs of this.ctx.getWebSockets()) {
        try {
          clientWs.send(serialized);
        } catch {
          // ignore closed socket
        }
      }
      return;
    }

    try {
      await this.handleClientMessage(ws, meta, msg);
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Erreur interne.';
      this.sendError(ws, text);
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const room = await this.loadRoom();
    if (!room) return;
    const meta = ws.deserializeAttachment() as SocketMeta | null;
    try {
      ws.close();
    } catch {
      // ignore
    }
    this.refreshConnectionFlags();

    if (room.status === 'waiting' && meta) {
      await this.handleWaitingLobbyPresenceChange(meta.userId, false);
      return;
    }

    await this.saveRoom();
    this.broadcastState();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    const room = await this.loadRoom();
    if (!room) return;

    const kind = room.pendingAlarmKind;
    room.pendingAlarmKind = null;
    room.pendingAlarmAt = null;

    if (kind === 'lobby_empty_cleanup') {
      if (room.status === 'waiting') {
        this.refreshConnectionFlags();
        const connectedHumans = this.getConnectedHumanUsers();
        if (connectedHumans.length === 0) {
          await this.deleteWaitingRoom();
        }
      }
      return;
    }

    if (kind === 'host_disconnect_grace') {
      if (room.status === 'waiting') {
        this.refreshConnectionFlags();
        await this.saveRoom();
        this.broadcastState();
      }
      return;
    }

    if (room.status !== 'playing') return;

    if (kind === 'trick_end') {
      await this.finishTrickPause();
      return;
    }

    if (kind === 'claim_end') {
      await this.finishClaimPause();
      return;
    }

    if (kind === 'round_end') {
      await this.startNextRound();
      return;
    }

    if (kind === 'auto_last_card') {
      const seat = room.turnSeat;
      if (seat === null || room.phase !== 'playing') return;
      const hand = room.hands[seat];
      if (hand.length === 1) {
        await this.applyPlayCard(seat, hand[0].id, false);
      }
      return;
    }

    if (kind === 'bot_turn' || kind === 'human_timeout') {
      const seat = room.turnSeat;
      if (seat === null) return;
      const seatInfo = room.seats[seat];
      const isTimeout = kind === 'human_timeout';

      // After 60s of inactivity, the inactive player's team forfeits!
      if (isTimeout) {
        await this.applyForfeit(seat);
        return;
      }

      // AI Model from models/ folder
      const effectiveModelId = seatInfo.modelId ?? AI_MODELS[0].id;
      if (room.phase === 'bidding') {
        const decision = safeChooseModelBid(effectiveModelId, {
          seat,
          dealerSeat: room.dealerSeat,
          bids: room.bids,
          highestBid: room.highestBid,
          hand: room.hands[seat],
          scores: room.scores,
          roundNumber: room.roundNumber,
          targetScore: TARGET_SCORE,
        });
        await this.applyBid(seat, decision.pass, decision.amount, false, false);
      } else if (room.phase === 'playing') {
        if (this.canSeatClaimAll(seat)) {
          await this.applyClaimAll(seat);
          return;
        }
        const legalCardIds = getLegalCardIds(room.hands[seat], room.currentTrick);
        const cardId = safeChooseModelCard(effectiveModelId, {
          seat,
          dealerSeat: room.dealerSeat,
          bidderSeat: room.highestBid ? room.highestBid.seat : room.dealerSeat,
          bidAmount: room.highestBid ? room.highestBid.amount : 1,
          hand: room.hands[seat],
          legalCardIds,
          trumpSuit: room.trumpSuit,
          currentTrick: room.currentTrick,
          trickNumber: room.trickNumber,
          tricksWon: room.tricksWon,
          tricksHistory: room.tricksHistory,
          playedCards: room.playedCards,
          scores: room.scores,
          roundNumber: room.roundNumber,
          targetScore: TARGET_SCORE,
          capturedBonusTeam: room.capturedFiveHeartsTeam,
          capturedPenaltyTeam: room.capturedThreeSpadesTeam,
        });
        await this.applyPlayCard(seat, cardId, false);
      }
      return;
    }
  }

  private async handleClientMessage(
    ws: WebSocket,
    meta: SocketMeta,
    msg: ClientMessage
  ): Promise<void> {
    const room = this.room!;

    if (room.status === 'waiting') {
      if (msg.type === 'choose_seat') {
        if (![0, 1, 2, 3].includes(msg.seat)) {
          this.sendError(ws, 'Siège invalide.');
          return;
        }
        const target = room.seats[msg.seat];
        if (target.occupied && target.userId !== meta.userId) {
          this.sendError(ws, 'Ce siège est déjà occupé.');
          return;
        }
        const prevSeat = room.seats.find((s) => !s.isBot && s.userId === meta.userId);
        const prevReady = prevSeat?.ready ?? false;
        const prevPartyId = prevSeat?.partyId ?? null;
        for (const s of room.seats) {
          if (s.userId === meta.userId) {
            s.occupied = false;
            s.userId = null;
            s.username = null;
            s.isBot = false;
            s.botLevel = null;
            s.modelId = null;
            s.elo = null;
            s.connected = false;
            s.ready = false;
            s.partyId = null;
          }
        }
        const userRow = (await this.env.DB.prepare('SELECT elo FROM users WHERE id = ?')
          .bind(meta.userId)
          .first()) as { elo?: number } | null;
        room.seats[msg.seat] = {
          seat: msg.seat,
          team: seatToTeam(msg.seat),
          occupied: true,
          userId: meta.userId,
          username: meta.username,
          isBot: false,
          botLevel: null,
          modelId: null,
          elo: Number(userRow?.elo ?? DEFAULT_ELO),
          connected: true,
          ready: prevReady,
          partyId: prevPartyId,
        };
        room.lastActionText = `${meta.username} s'est assis au siège ${msg.seat + 1}.`;
        await this.saveRoom();
        await this.syncPlayersToD1();
        if (await this.tryAutoStartIfAllReady()) return;
        this.broadcastState();
        return;
      }

      if (msg.type === 'leave_seat') {
        for (const s of room.seats) {
          if (s.userId === meta.userId) {
            s.occupied = false;
            s.userId = null;
            s.username = null;
            s.isBot = false;
            s.botLevel = null;
            s.modelId = null;
            s.elo = null;
            s.connected = false;
            s.ready = false;
            s.partyId = null;
            room.lastActionText = `${meta.username} a quitté son siège.`;
          }
        }
        await this.saveRoom();
        await this.syncPlayersToD1();
        this.broadcastState();
        if (!room.isPrivate) await this.notifyMatchmakerPublicRoom();
        return;
      }

      if (msg.type === 'toggle_ready') {
        const mySeatInfo = room.seats.find((s) => !s.isBot && s.userId === meta.userId);
        if (!mySeatInfo) {
          this.sendError(ws, "Choisissez d'abord un siège pour vous marquer prêt.");
          return;
        }
        mySeatInfo.ready = !mySeatInfo.ready;
        room.lastActionText = mySeatInfo.ready
          ? `${meta.username} est prêt.`
          : `${meta.username} n'est plus prêt.`;
        await this.saveRoom();
        if (await this.tryAutoStartIfAllReady()) return;
        this.broadcastState();
        return;
      }

      if (msg.type === 'set_privacy') {
        if (meta.userId !== room.hostUserId) {
          this.sendError(ws, 'Seul le créateur peut modifier la confidentialité du salon.');
          return;
        }
        room.isPrivate = Boolean(msg.isPrivate);
        room.lastActionText = room.isPrivate
          ? 'Le salon est maintenant privé (code requis).'
          : 'Le salon est maintenant public (ouvert à la recherche).';
        await this.env.DB.prepare('UPDATE games SET is_private = ? WHERE id = ?')
          .bind(room.isPrivate ? 1 : 0, room.gameId)
          .run();
        await this.saveRoom();
        this.broadcastState();
        if (!room.isPrivate) {
          await this.notifyMatchmakerPublicRoom();
        }
        return;
      }

      if (msg.type === 'kick_player') {
        if (meta.userId !== room.hostUserId) {
          this.sendError(ws, 'Seul le créateur peut renvoyer un joueur.');
          return;
        }
        if (![0, 1, 2, 3].includes(msg.seat)) {
          this.sendError(ws, 'Siège invalide.');
          return;
        }
        const target = room.seats[msg.seat];
        if (!target.occupied || target.isBot || !target.userId) {
          this.sendError(ws, 'Aucun joueur humain sur ce siège.');
          return;
        }
        if (target.userId === meta.userId) {
          this.sendError(ws, 'Vous ne pouvez pas vous renvoyer vous-même.');
          return;
        }

        // If target is part of a duo (partyId), kick both members of the duo together!
        const kickedSeats = target.partyId
          ? room.seats.filter((s) => s.occupied && !s.isBot && s.partyId === target.partyId)
          : [target];
        const kickedIds = new Set(kickedSeats.map((s) => s.userId!).filter(Boolean));
        const kickedNames = kickedSeats.map((s) => s.username ?? 'Joueur');
        const kickedPartyCode = target.partyId;

        for (const ks of kickedSeats) {
          room.seats[ks.seat] = createEmptySeats()[ks.seat];
        }

        const kickMessage =
          kickedSeats.length > 1
            ? `Votre équipe a été renvoyée du salon par ${room.hostUsername}.`
            : `Vous avez été renvoyé du salon par ${room.hostUsername}.`;

        for (const clientWs of this.ctx.getWebSockets()) {
          const cMeta = clientWs.deserializeAttachment() as SocketMeta | null;
          if (cMeta && kickedIds.has(cMeta.userId)) {
            try {
              clientWs.send(
                JSON.stringify({
                  type: 'kicked',
                  message: kickMessage,
                  partyCode: kickedPartyCode,
                } satisfies ServerMessage)
              );
              clientWs.close(4403, 'Renvoyé par le créateur');
            } catch {
              // ignore
            }
          }
        }

        room.lastActionText =
          kickedNames.length > 1
            ? `${kickedNames.join(' & ')} ont été renvoyés du salon.`
            : `${kickedNames[0]} a été renvoyé du salon.`;
        await this.saveRoom();
        await this.syncPlayersToD1();
        this.broadcastState();
        if (!room.isPrivate) await this.notifyMatchmakerPublicRoom();
        return;
      }

      if (msg.type === 'claim_host') {
        if (meta.userId === room.hostUserId) return;
        const connectedHumans = this.getConnectedHumanUsers();
        const hostStillConnected = connectedHumans.some((h) => h.userId === room.hostUserId);
        if (hostStillConnected) {
          this.sendError(ws, "L'hôte du salon est toujours connecté.");
          return;
        }
        const elapsed =
          room.hostDisconnectedSince != null ? Date.now() - room.hostDisconnectedSince : 0;
        if (elapsed < 30_000) {
          const waitSec = Math.ceil((30_000 - elapsed) / 1000);
          this.sendError(
            ws,
            `Patientez encore ${waitSec} s avant de pouvoir reprendre le rôle d'hôte.`
          );
          return;
        }

        room.hostUserId = meta.userId;
        room.hostUsername = meta.username;
        room.hostDisconnectedSince = null;
        if (room.pendingAlarmKind === 'host_disconnect_grace') {
          room.pendingAlarmKind = null;
          room.pendingAlarmAt = null;
          await this.ctx.storage.deleteAlarm();
        }
        room.lastActionText = `${meta.username} est maintenant le créateur du salon.`;
        await this.env.DB.prepare('UPDATE games SET host_user_id = ? WHERE id = ?')
          .bind(meta.userId, room.gameId)
          .run();
        await this.saveRoom();
        this.broadcastState();
        return;
      }

      if (msg.type === 'leave_lobby') {
        for (const s of room.seats) {
          if (!s.isBot && s.userId === meta.userId) {
            room.seats[s.seat] = createEmptySeats()[s.seat];
          }
        }
        try {
          ws.close(1000, 'Quitté le salon');
        } catch {
          // ignore
        }
        this.refreshConnectionFlags();
        await this.handleWaitingLobbyPresenceChange(meta.userId, true);
        return;
      }

      if (msg.type === 'add_bot') {
        if (meta.userId !== room.hostUserId) {
          this.sendError(ws, 'Seul le créateur du salon peut gérer les IA.');
          return;
        }
        if (![0, 1, 2, 3].includes(msg.seat)) {
          this.sendError(ws, 'Siège invalide.');
          return;
        }
        const model = getAIModel(msg.modelId);
        if (!model) {
          this.sendError(ws, 'Modèle IA invalide.');
          return;
        }
        const target = room.seats[msg.seat];
        if (target.occupied && !target.isBot) {
          this.sendError(ws, 'Un joueur humain occupe déjà ce siège.');
          return;
        }
        const alreadySeated = room.seats.some(
          (s) => s.seat !== msg.seat && s.occupied && s.modelId === model.id
        );
        if (alreadySeated) {
          this.sendError(ws, `${model.name} est déjà assis à cette table.`);
          return;
        }
        await syncAIModelsToD1(this.env);
        const modelRow = (await this.env.DB.prepare('SELECT elo FROM ai_models WHERE id = ?')
          .bind(model.id)
          .first()) as { elo?: number } | null;
        const modelElo = Number(modelRow?.elo ?? DEFAULT_ELO);

        room.seats[msg.seat] = {
          seat: msg.seat,
          team: seatToTeam(msg.seat),
          occupied: true,
          userId: null,
          username: model.name,
          isBot: true,
          botLevel: null,
          modelId: model.id,
          elo: modelElo,
          connected: true,
          ready: true,
          partyId: null,
        };
        room.lastActionText = `${model.name} (${modelElo} Elo) ajouté au siège ${msg.seat + 1}.`;
        await this.saveRoom();
        await this.syncPlayersToD1();
        if (await this.tryAutoStartIfAllReady()) return;
        this.broadcastState();
        return;
      }

      if (msg.type === 'remove_bot') {
        if (meta.userId !== room.hostUserId) {
          this.sendError(ws, 'Seul le créateur du salon peut gérer les IA.');
          return;
        }
        if (![0, 1, 2, 3].includes(msg.seat)) {
          this.sendError(ws, 'Siège invalide.');
          return;
        }
        const target = room.seats[msg.seat];
        if (!target.isBot) {
          this.sendError(ws, 'Ce siège ne contient pas de bot.');
          return;
        }
        const oldName = target.username;
        room.seats[msg.seat] = createEmptySeats()[msg.seat];
        room.lastActionText = `${oldName} retiré du salon.`;
        await this.saveRoom();
        await this.syncPlayersToD1();
        this.broadcastState();
        if (!room.isPrivate) await this.notifyMatchmakerPublicRoom();
        return;
      }

      if (msg.type === 'start_game') {
        const allOccupied = room.seats.every((s) => s.occupied);
        if (!allOccupied) {
          this.sendError(ws, 'Les 4 sièges doivent être occupés pour démarrer la partie.');
          return;
        }
        const isHostOrSeated =
          meta.userId === room.hostUserId || room.seats.some((s) => s.userId === meta.userId);
        if (!isHostOrSeated) {
          this.sendError(ws, 'Seul un joueur assis ou l’hôte peut démarrer la partie.');
          return;
        }
        await this.startGame();
        return;
      }

      this.sendError(ws, 'La partie n’a pas encore commencé.');
      return;
    }

    const mySeatInfo = room.seats.find((s) => !s.isBot && s.userId === meta.userId);
    if (!mySeatInfo) {
      this.sendError(ws, 'Vous êtes spectateur — vous ne pouvez pas jouer dans cette partie.');
      return;
    }

    if (room.status !== 'playing') {
      this.sendError(ws, 'La partie est terminée.');
      return;
    }

    const mySeat = mySeatInfo.seat;

    if (msg.type === 'ready_next_round') {
      if (room.phase !== 'round_end') {
        return;
      }
      if (!room.readyForNextRoundSeats.includes(mySeat)) {
        room.readyForNextRoundSeats.push(mySeat);
      }
      const humanSeats = room.seats.filter((s) => !s.isBot && s.occupied).map((s) => s.seat);
      const allHumansReady = humanSeats.every((s) => room.readyForNextRoundSeats.includes(s));
      if (allHumansReady) {
        room.pendingAlarmKind = null;
        room.pendingAlarmAt = null;
        await this.startNextRound();
      } else {
        await this.saveRoom();
        this.broadcastState();
      }
      return;
    }

    if (msg.type === 'claim_all') {
      if (!this.canSeatClaimAll(mySeat)) {
        this.sendError(ws, 'Impossible de tout manger pour le moment.');
        return;
      }
      await this.applyClaimAll(mySeat);
      return;
    }

    if (room.turnSeat !== mySeat) {
      this.sendError(ws, 'Ce n’est pas votre tour.');
      return;
    }

    if (msg.type === 'bid') {
      if (room.phase !== 'bidding') {
        this.sendError(ws, 'Ce n’est pas la phase des enchères.');
        return;
      }
      const check = isBidLegal({
        seat: mySeat,
        dealerSeat: room.dealerSeat,
        bidsCount: room.bids.length,
        highestBid: room.highestBid,
        pass: msg.pass,
        amount: msg.amount,
        noTrump: false,
      });
      if (!check.ok) {
        this.sendError(ws, check.error ?? 'Mise invalide.');
        return;
      }
      await this.applyBid(mySeat, msg.pass, msg.amount, false, false);
      return;
    }

    if (msg.type === 'play_card') {
      if (room.phase !== 'playing') {
        this.sendError(ws, 'Ce n’est pas le moment de jouer une carte.');
        return;
      }
      if (this.canSeatClaimAll(mySeat)) {
        this.sendError(ws, 'Vous avez tous les atouts restants : appuyez sur « Tout manger » !');
        return;
      }
      const legalIds = getLegalCardIds(room.hands[mySeat], room.currentTrick);
      if (!legalIds.includes(msg.cardId)) {
        this.sendError(ws, 'Carte interdite ! Vous devez fournir la couleur demandée.');
        return;
      }
      await this.applyPlayCard(mySeat, msg.cardId, false);
      return;
    }
  }

  private async startGame(): Promise<void> {
    const room = this.room!;
    room.status = 'playing';
    room.scores = [0, 0];
    room.roundsHistory = [];
    room.tricksHistory = [];
    room.replayRounds = [];
    room.roundQuestMeta = [];
    room.winningTeam = null;
    room.roundNumber = 0;
    room.dealerSeat = 3; // Round 1 dealer rotates to seat 0

    const now = Date.now();
    room.startedAt = now;
    room.finishedAt = null;
    await this.env.DB.prepare(
      "UPDATE games SET status = 'playing', started_at = ?, last_activity_at = ? WHERE id = ?"
    )
      .bind(now, now, room.gameId)
      .run();
    await this.syncPlayersToD1();

    await this.startNextRound();
  }

  private async startNextRound(): Promise<void> {
    const room = this.room!;
    room.roundNumber += 1;
    room.dealerSeat = nextSeat(room.dealerSeat);
    room.hands = dealHands();
    room.bids = [];
    room.highestBid = null;
    room.trumpSuit = null;
    room.noTrump = false;
    room.currentTrick = [];
    room.lastTrick = null;
    room.claimedBySeat = null;
    room.claimedPile = [];
    room.playedCards = [];
    room.trickNumber = 1;
    room.tricksWon = [0, 0];
    room.capturedFiveHeartsTeam = null;
    room.capturedThreeSpadesTeam = null;
    room.readyForNextRoundSeats = [];
    room.phase = 'bidding';
    room.turnSeat = nextSeat(room.dealerSeat);
    room.lastActionText = `Ronde ${room.roundNumber} — Enchères ouvertes !`;

    if (!Array.isArray(room.replayRounds)) room.replayRounds = [];
    room.replayRounds.push({
      roundNumber: room.roundNumber,
      dealerSeat: room.dealerSeat,
      initialHands: [
        sortHand(room.hands[0]),
        sortHand(room.hands[1]),
        sortHand(room.hands[2]),
        sortHand(room.hands[3]),
      ],
      bids: [],
      highestBid: null,
      trumpSuit: null,
      plays: [],
      summary: null,
    });

    if (!Array.isArray(room.roundQuestMeta)) room.roundQuestMeta = [];
    room.roundQuestMeta.push({
      roundNumber: room.roundNumber,
      initialHands: [
        [...room.hands[0]],
        [...room.hands[1]],
        [...room.hands[2]],
        [...room.hands[3]],
      ],
      claimedBySeat: null,
    });

    await this.scheduleTurnAlarm();
    await this.saveRoom();
    this.broadcastState();
  }

  private async applyBid(
    seat: SeatIndex,
    pass: boolean,
    amount?: number,
    noTrump = false,
    autoPlayed = false
  ): Promise<void> {
    const room = this.room!;
    const playerName = room.seats[seat].username ?? `Siège ${seat + 1}`;
    const entry: BidEntry = {
      seat,
      pass,
      amount: pass ? 0 : (amount ?? 1),
      noTrump: pass ? false : Boolean(noTrump),
    };
    room.bids.push(entry);

    const curReplayRound = room.replayRounds?.[room.replayRounds.length - 1];
    if (curReplayRound && curReplayRound.roundNumber === room.roundNumber) {
      curReplayRound.bids.push({
        seat: entry.seat,
        pass: entry.pass,
        amount: entry.amount,
        noTrump: entry.noTrump,
        ...(autoPlayed ? { autoPlayed: true } : {}),
      });
    }

    if (!pass) {
      room.highestBid = {
        seat,
        amount: entry.amount,
        noTrump: entry.noTrump,
      };
    }

    const prefix = autoPlayed ? '⏱️ Auto — ' : '';
    room.lastActionText = `${prefix}${playerName} : ${formatBidText(entry)}`;

    if (room.bids.length < 4) {
      room.turnSeat = nextSeat(seat);
      await this.scheduleTurnAlarm();
      await this.saveRoom();
      this.broadcastState();
      return;
    }

    // All 4 players have bid -> highest bidder immediately starts playing!
    // Trump is defined by the first card played.
    const winner = room.highestBid ?? { seat: nextSeat(room.dealerSeat), amount: 1, noTrump: false };
    room.highestBid = { seat: winner.seat, amount: winner.amount, noTrump: false };
    if (curReplayRound && curReplayRound.roundNumber === room.roundNumber) {
      curReplayRound.highestBid = { ...room.highestBid };
    }
    const winnerName = room.seats[winner.seat].username ?? `Siège ${winner.seat + 1}`;

    room.noTrump = false;
    room.trumpSuit = null;
    room.phase = 'playing';
    room.turnSeat = winner.seat;
    room.lastActionText = `${winnerName} remporte la mise à ${winner.amount} — sa 1re carte définit l'atout !`;

    await this.scheduleTurnAlarm();
    await this.saveRoom();
    await this.touchGameActivity();
    this.broadcastState();
  }

  private async applyPlayCard(
    seat: SeatIndex,
    cardId: string,
    autoPlayed = false
  ): Promise<void> {
    const room = this.room!;
    const hand = room.hands[seat];
    const idx = hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return;

    const [card] = hand.splice(idx, 1);

    // First card played in trick #1 defines trump suit (unless No Trump)
    let definedTrump = false;
    if (room.trickNumber === 1 && room.currentTrick.length === 0 && !room.noTrump && room.trumpSuit === null) {
      room.trumpSuit = card.suit;
      definedTrump = true;
    }

    room.currentTrick.push({ seat, card });
    room.playedCards.push(card);

    const curReplayRound = room.replayRounds?.[room.replayRounds.length - 1];
    if (curReplayRound && curReplayRound.roundNumber === room.roundNumber) {
      if (definedTrump) {
        curReplayRound.trumpSuit = card.suit;
      }
      curReplayRound.plays.push({
        kind: 'card',
        seat,
        card,
        ...(autoPlayed ? { autoPlayed: true } : {}),
      });
    }

    const playerName = room.seats[seat].username ?? `Siège ${seat + 1}`;
    const prefix = autoPlayed ? '⏱️ Auto — ' : '';
    const cardLabel = formatCardLabelFr(card);
    if (definedTrump) {
      room.lastActionText = `${prefix}${playerName} joue ${cardLabel} — L'atout est ${SUIT_NAMES_FR[card.suit]} !`;
    } else {
      room.lastActionText = `${prefix}${playerName} joue ${cardLabel}`;
    }

    if (room.currentTrick.length < 4) {
      room.turnSeat = nextSeat(seat);
      await this.scheduleTurnAlarm();
      await this.saveRoom();
      await this.touchGameActivity();
      this.broadcastState();
      return;
    }

    // Trick complete!
    const winnerSeat = evaluateTrickWinner(room.currentTrick, room.trumpSuit);
    const winnerTeam = seatToTeam(winnerSeat);
    const winnerName = room.seats[winnerSeat].username ?? `Siège ${winnerSeat + 1}`;

    room.tricksWon[winnerTeam] += 1;
    if (room.currentTrick.some((t) => t.card.id === BONUS_CARD_ID)) {
      room.capturedFiveHeartsTeam = winnerTeam;
    }
    if (room.currentTrick.some((t) => t.card.id === PENALTY_CARD_ID)) {
      room.capturedThreeSpadesTeam = winnerTeam;
    }

    room.lastTrick = {
      cards: [...room.currentTrick],
      winnerSeat,
    };

    room.tricksHistory.push({
      roundNumber: room.roundNumber,
      trickNumber: room.trickNumber,
      cards: [...room.currentTrick],
      winnerSeat,
      winnerName,
      winnerTeam,
    });

    room.phase = 'trick_end';
    room.turnSeat = null;
    room.turnDeadline = null;
    room.lastActionText = `${winnerName} remporte la levée #${room.trickNumber} !`;

    const pauseAt = Date.now() + 1900;
    room.pendingAlarmKind = 'trick_end';
    room.pendingAlarmAt = pauseAt;
    await this.ctx.storage.setAlarm(pauseAt);
    await this.saveRoom();
    this.broadcastState();
  }

  private canSeatClaimAll(seat: SeatIndex): boolean {
    const room = this.room;
    if (!room || room.status !== 'playing' || room.phase !== 'playing') return false;
    if (!room.trumpSuit) return false;
    const myHand = room.hands[seat];
    if (myHand.length < 2) return false;
    if (!myHand.every((c) => c.suit === room.trumpSuit)) return false;

    // No other player may have any trump left in hand
    for (let s = 0; s < 4; s++) {
      if (s === seat) continue;
      if (room.hands[s].some((c) => c.suit === room.trumpSuit)) return false;
    }

    // Check current trick:
    // - If empty, seat is guaranteed to win all remaining tricks regardless of whose turn it is
    // - If seat hasn't played yet in current trick, no trump may already be in the current trick
    // - If seat already played in current trick, seat must currently be winning it with a trump
    if (room.currentTrick.length > 0) {
      const seatPlayedInTrick = room.currentTrick.some((tc) => tc.seat === seat);
      if (seatPlayedInTrick) {
        const winner = evaluateTrickWinner(room.currentTrick, room.trumpSuit);
        const winningCard = room.currentTrick.find((tc) => tc.seat === winner)?.card;
        if (winner !== seat || winningCard?.suit !== room.trumpSuit) return false;
      } else {
        if (room.currentTrick.some((tc) => tc.card.suit === room.trumpSuit)) return false;
      }
    }

    return true;
  }

  private async applyClaimAll(seat: SeatIndex): Promise<void> {
    const room = this.room!;
    const claimTeam = seatToTeam(seat);
    const claimerName = room.seats[seat].username ?? `Siège ${seat + 1}`;
    const remainingTricks = Math.max(0, 8 - (room.tricksWon[0] + room.tricksWon[1]));

    room.tricksWon[claimTeam] += remainingTricks;

    // Gather all remaining cards grouped by each player's seat so each hand stays clustered together
    const allRemaining: Array<{ card: Card; seat: SeatIndex }> = [];
    for (let s = 0; s < 4; s++) {
      for (const tc of room.currentTrick) {
        if (tc.seat === s) {
          allRemaining.push({ card: tc.card, seat: s as SeatIndex });
        }
      }
      for (const c of room.hands[s]) {
        allRemaining.push({ card: c, seat: s as SeatIndex });
      }
    }

    for (const item of allRemaining) {
      room.playedCards.push(item.card);
      if (item.card.id === BONUS_CARD_ID) {
        room.capturedFiveHeartsTeam = claimTeam;
      }
      if (item.card.id === PENALTY_CARD_ID) {
        room.capturedThreeSpadesTeam = claimTeam;
      }
    }

    // Subtle chaotic jitter per card (each hand will be clustered cleanly near its player's side)
    const rand = new Uint32Array(allRemaining.length * 3);
    crypto.getRandomValues(rand);

    room.claimedBySeat = seat;
    const curQuestMeta = room.roundQuestMeta?.[room.roundQuestMeta.length - 1];
    if (curQuestMeta && curQuestMeta.roundNumber === room.roundNumber) {
      curQuestMeta.claimedBySeat = seat;
    }
    room.claimedPile = allRemaining.map((item, idx) => {
      const base = idx * 3;
      const offsetX = (rand[base] % 15) - 7; // -7..+7 px subtle jitter
      const offsetY = (rand[base + 1] % 15) - 7; // -7..+7 px subtle jitter
      const rotation = (rand[base + 2] % 29) - 14; // -14..+14 deg subtle tilt
      return {
        card: item.card,
        seat: item.seat,
        offsetX,
        offsetY,
        rotation,
      };
    });

    room.tricksHistory.push({
      roundNumber: room.roundNumber,
      trickNumber: room.trickNumber,
      cards: allRemaining.map((item) => ({ seat: item.seat, card: item.card })),
      winnerSeat: seat,
      winnerName: claimerName,
      winnerTeam: claimTeam,
      isClaimAll: true,
      claimedTricksCount: remainingTricks,
    });

    const curReplayRound = room.replayRounds?.[room.replayRounds.length - 1];
    if (curReplayRound && curReplayRound.roundNumber === room.roundNumber) {
      curReplayRound.plays.push({
        kind: 'claim_all',
        seat,
        claimedPile: [...room.claimedPile],
        remainingTricks,
      });
    }

    room.currentTrick = [];
    room.lastTrick = null;
    room.hands = [[], [], [], []];
    room.trickNumber = 8;
    room.phase = 'claim_end';
    room.turnSeat = null;
    room.turnDeadline = null;
    room.lastActionText = `${claimerName} mange tout ! (+${remainingTricks} levées)`;

    const pauseAt = Date.now() + 3000;
    room.pendingAlarmKind = 'claim_end';
    room.pendingAlarmAt = pauseAt;
    await this.ctx.storage.setAlarm(pauseAt);
    await this.saveRoom();
    await this.touchGameActivity();
    this.broadcastState();
  }

  private async finishClaimPause(): Promise<void> {
    const room = this.room!;
    room.claimedBySeat = null;
    room.claimedPile = [];
    await this.finishRound();
  }

  private async finishTrickPause(): Promise<void> {
    const room = this.room!;
    const winnerSeat = room.lastTrick?.winnerSeat ?? 0;
    room.currentTrick = [];

    if (room.trickNumber < 8) {
      room.trickNumber += 1;
      room.phase = 'playing';
      room.turnSeat = winnerSeat;
      await this.scheduleTurnAlarm();
      await this.saveRoom();
      this.broadcastState();
      return;
    }

    await this.finishRound();
  }

  private async finishRound(): Promise<void> {
    const room = this.room!;
    // Round finished!
    const highest = room.highestBid ?? { seat: room.dealerSeat, amount: 1, noTrump: false };
    const { summary, newScores, winningTeam } = computeRoundSummary({
      roundNumber: room.roundNumber,
      dealerSeat: room.dealerSeat,
      bidderSeat: highest.seat,
      bidAmount: highest.amount,
      bidNoTrump: highest.noTrump,
      trumpSuit: room.trumpSuit,
      tricksWon: room.tricksWon,
      fiveHeartsTeam: room.capturedFiveHeartsTeam ?? 0,
      threeSpadesTeam: room.capturedThreeSpadesTeam ?? 0,
      previousScores: room.scores,
    });

    room.scores = newScores;
    room.roundsHistory.push(summary);

    const curReplayRound = room.replayRounds?.[room.replayRounds.length - 1];
    if (curReplayRound && curReplayRound.roundNumber === room.roundNumber) {
      curReplayRound.summary = summary;
    }

    const bidderInfo = room.seats[highest.seat];
    if (!bidderInfo.isBot && bidderInfo.userId) {
      const cur = room.userBidStats[bidderInfo.userId] ?? { bidsWon: 0, bidsMade: 0 };
      cur.bidsWon += 1;
      if (summary.bidSucceeded) cur.bidsMade += 1;
      room.userBidStats[bidderInfo.userId] = cur;
    }

    await this.persistRoundToD1(summary);

    if (winningTeam !== null) {
      room.winningTeam = winningTeam;
      room.forfeitTeam = null;
      room.status = 'finished';
      room.phase = 'game_over';
      room.turnSeat = null;
      room.turnDeadline = null;
      room.pendingAlarmKind = null;
      room.pendingAlarmAt = null;
      room.lastActionText = `Partie terminée ! L'Équipe ${winningTeam === 0 ? 'A (Nord/Sud)' : 'B (Est/Ouest)'} gagne ${newScores[0]} à ${newScores[1]} !`;

      await this.persistGameFinishToD1(winningTeam, null);
      await this.saveRoom();
      this.broadcastState();
      return;
    }

    room.phase = 'round_end';
    room.turnSeat = null;
    // Bots are automatically ready; humans click "Manche suivante" or wait up to 30s (no forfeit)
    room.readyForNextRoundSeats = room.seats.filter((s) => s.isBot).map((s) => s.seat);
    const bidderName = bidderInfo.username ?? `Siège ${highest.seat + 1}`;
    room.lastActionText = summary.bidSucceeded
      ? `${bidderName} réussit sa mise (${highest.amount}) !`
      : `${bidderName} rate sa mise (${highest.amount}) !`;

    const hasHumans = room.seats.some((s) => !s.isBot && s.occupied);
    const waitMs = hasHumans ? ROUND_END_TIMEOUT_MS : 3400;
    const nextRoundAt = Date.now() + waitMs;
    room.turnDeadline = nextRoundAt;
    room.pendingAlarmKind = 'round_end';
    room.pendingAlarmAt = nextRoundAt;
    await this.ctx.storage.setAlarm(nextRoundAt);
    await this.saveRoom();
    this.broadcastState();
  }

  private getTurnTimeoutMs(): number {
    const room = this.room!;
    if (room.mode !== 'competitive') return TURN_TIMEOUT_MS;
    const humanCount = room.seats.filter((s) => s.occupied && !s.isBot).length;
    return humanCount === 1 ? SOLO_HUMAN_TURN_TIMEOUT_MS : COMPETITIVE_TURN_TIMEOUT_MS;
  }

  private async applyForfeit(inactiveSeat: SeatIndex): Promise<void> {
    const room = this.room!;
    const forfeitTeam = seatToTeam(inactiveSeat);
    const winningTeam = (1 - forfeitTeam) as TeamIndex;
    const playerName = room.seats[inactiveSeat].username ?? `Siège ${inactiveSeat + 1}`;
    const timeoutSec = Math.round(this.getTurnTimeoutMs() / 1000);
    const timeoutLabel =
      timeoutSec >= 60 && timeoutSec % 60 === 0
        ? `${timeoutSec / 60} minutes`
        : `${timeoutSec} secondes`;

    room.forfeitTeam = forfeitTeam;
    room.winningTeam = winningTeam;
    room.status = 'finished';
    room.phase = 'game_over';
    room.turnSeat = null;
    room.turnDeadline = null;
    room.pendingAlarmKind = null;
    room.pendingAlarmAt = null;
    room.lastActionText = `⏱️ Forfait ! ${playerName} n'a pas joué en ${timeoutLabel} — l'Équipe ${winningTeam === 0 ? 'A (Nord/Sud)' : 'B (Est/Ouest)'} gagne !`;

    await this.persistGameFinishToD1(winningTeam, forfeitTeam);
    await this.saveRoom();
    this.broadcastState();
  }

  private async scheduleTurnAlarm(): Promise<void> {
    const room = this.room!;
    if (room.turnSeat === null) return;
    const seatInfo = room.seats[room.turnSeat];
    const now = Date.now();
    const timeoutMs = this.getTurnTimeoutMs();

    const isLastTrick =
      room.phase === 'playing' &&
      room.trickNumber === 8 &&
      room.hands[room.turnSeat].length === 1;

    if (isLastTrick) {
      const delay = 350;
      room.turnDeadline = null;
      room.pendingAlarmKind = 'auto_last_card';
      room.pendingAlarmAt = now + delay;
      await this.ctx.storage.setAlarm(now + delay);
      return;
    }

    if (seatInfo.isBot) {
      const delay = 850;
      room.turnDeadline = now + timeoutMs;
      room.pendingAlarmKind = 'bot_turn';
      room.pendingAlarmAt = now + delay;
      await this.ctx.storage.setAlarm(now + delay);
    } else {
      const deadline = now + timeoutMs;
      room.turnDeadline = deadline;
      room.pendingAlarmKind = 'human_timeout';
      room.pendingAlarmAt = deadline;
      await this.ctx.storage.setAlarm(deadline);
    }
  }

  private refreshConnectionFlags(): void {
    const room = this.room;
    if (!room) return;
    const connectedUserIds = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as SocketMeta | null;
      if (meta) connectedUserIds.add(meta.userId);
    }
    for (const s of room.seats) {
      if (s.isBot) {
        s.connected = true;
      } else if (s.userId) {
        s.connected = connectedUserIds.has(s.userId);
      } else {
        s.connected = false;
      }
    }
  }

  private getSpectators(): SpectatorInfo[] {
    const room = this.room;
    if (!room) return [];
    const seatedUserIds = new Set(
      room.seats.filter((s) => !s.isBot && s.userId).map((s) => s.userId!)
    );
    const map = new Map<string, SpectatorInfo>();
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as SocketMeta | null;
      if (meta && !seatedUserIds.has(meta.userId)) {
        map.set(meta.userId, { userId: meta.userId, username: meta.username });
      }
    }
    return Array.from(map.values());
  }

  private buildPublicStateForUser(userId: string): PublicGameState {
    const room = this.room!;
    const mySeatObj = room.seats.find((s) => !s.isBot && s.userId === userId) ?? null;
    const mySeat = mySeatObj ? mySeatObj.seat : null;
    const isSpectator = mySeat === null;
    const myHand = mySeat !== null ? room.hands[mySeat] : [];

    const canClaimAll = mySeat !== null && this.canSeatClaimAll(mySeat);
    let legalCardIds: string[] = [];
    if (
      mySeat !== null &&
      !canClaimAll &&
      room.status === 'playing' &&
      room.phase === 'playing' &&
      room.turnSeat === mySeat
    ) {
      legalCardIds = getLegalCardIds(myHand, room.currentTrick);
    }

    return {
      gameId: room.gameId,
      code: room.code,
      mode: room.mode ?? 'competitive',
      status: room.status,
      hostUserId: room.hostUserId,
      hostDisconnectedSince: room.hostDisconnectedSince ?? null,
      isPrivate: room.isPrivate ?? true,
      appearance: room.appearance ?? 'classic',
      targetScore: TARGET_SCORE,
      seats: room.seats,
      spectators: this.getSpectators(),
      roundNumber: room.roundNumber,
      phase: room.phase,
      dealerSeat: room.dealerSeat,
      turnSeat: room.turnSeat,
      turnDeadline: room.turnDeadline,
      serverNow: Date.now(),
      bids: room.bids,
      highestBid: room.highestBid,
      trumpSuit: room.trumpSuit,
      noTrump: room.noTrump,
      currentTrick: room.currentTrick,
      lastTrick: room.lastTrick,
      tricksHistory: room.tricksHistory ?? [],
      leadSuit: room.currentTrick.length > 0 ? room.currentTrick[0].card.suit : null,
      trickNumber: room.trickNumber,
      tricksWon: room.tricksWon,
      capturedFiveHeartsTeam: room.capturedFiveHeartsTeam,
      capturedThreeSpadesTeam: room.capturedThreeSpadesTeam,
      scores: room.scores,
      roundsHistory: room.roundsHistory,
      winningTeam: room.winningTeam,
      forfeitTeam: room.forfeitTeam ?? null,
      eloChanges: room.eloChanges ?? [],
      newlyUnlockedQuests: room.newlyUnlockedQuests ?? [],
      readyForNextRoundSeats: room.readyForNextRoundSeats ?? [],
      mySeat,
      isSpectator,
      myHand,
      legalCardIds,
      canClaimAll,
      claimedBySeat: room.claimedBySeat ?? null,
      claimedPile: room.claimedPile ?? [],
      handCounts: [
        room.hands[0].length,
        room.hands[1].length,
        room.hands[2].length,
        room.hands[3].length,
      ],
      lastActionText: room.lastActionText,
    };
  }

  private broadcastState(): void {
    if (!this.room) return;
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as SocketMeta | null;
      if (!meta) continue;
      const payload: ServerMessage = {
        type: 'state',
        state: this.buildPublicStateForUser(meta.userId),
      };
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // socket closed
      }
    }
  }

  private sendError(ws: WebSocket, message: string): void {
    const payload: ServerMessage = { type: 'error', message };
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore
    }
  }

  private async tryAutoStartIfAllReady(): Promise<boolean> {
    const room = this.room;
    if (!room || room.status !== 'waiting') return false;
    if (room.seats.every((s) => s.occupied && s.ready)) {
      await this.startGame();
      return true;
    }
    return false;
  }

  private getConnectedHumanUsers(): Array<{ userId: string; username: string }> {
    const map = new Map<string, string>();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const m = ws.deserializeAttachment() as SocketMeta | null;
      if (m && m.userId) map.set(m.userId, m.username);
    }
    return Array.from(map.entries()).map(([userId, username]) => ({ userId, username }));
  }

  private async handleWaitingLobbyPresenceChange(
    departedUserId: string,
    explicitLeave: boolean
  ): Promise<void> {
    const room = this.room;
    if (!room || room.status !== 'waiting') return;

    const connectedHumans = this.getConnectedHumanUsers();
    const stillConnected = connectedHumans.some((h) => h.userId === departedUserId);
    if (stillConnected) {
      await this.saveRoom();
      this.broadcastState();
      return;
    }

    // If no humans remain connected in the waiting room:
    // Keep the salon alive for 5 minutes before deleting it so brief disconnects/refreshes never lose the code!
    if (connectedHumans.length === 0) {
      if (departedUserId === room.hostUserId && !explicitLeave && !room.hostDisconnectedSince) {
        room.hostDisconnectedSince = Date.now();
      }
      const cleanupAt = Date.now() + 5 * 60 * 1000;
      room.pendingAlarmKind = 'lobby_empty_cleanup';
      room.pendingAlarmAt = cleanupAt;
      await this.ctx.storage.setAlarm(cleanupAt);
      await this.saveRoom();
      await this.syncPlayersToD1();
      return;
    }

    // Host handling when other humans are still connected:
    if (departedUserId === room.hostUserId) {
      if (explicitLeave) {
        // Voluntary leave: transfer host immediately to another connected human
        const rand = new Uint32Array(1);
        crypto.getRandomValues(rand);
        const nextHost = connectedHumans[rand[0] % connectedHumans.length];
        room.hostUserId = nextHost.userId;
        room.hostUsername = nextHost.username;
        room.hostDisconnectedSince = null;
        room.lastActionText = `${nextHost.username} est maintenant le créateur du salon.`;
        await this.env.DB.prepare('UPDATE games SET host_user_id = ? WHERE id = ?')
          .bind(nextHost.userId, room.gameId)
          .run();
      } else {
        // Disconnection / inactivity: keep the host in place, but allow others to claim host after 30s
        const now = Date.now();
        if (!room.hostDisconnectedSince) {
          room.hostDisconnectedSince = now;
        }
        const graceAt = room.hostDisconnectedSince + 30_000;
        room.pendingAlarmKind = 'host_disconnect_grace';
        room.pendingAlarmAt = graceAt;
        await this.ctx.storage.setAlarm(graceAt);
      }
    }

    await this.saveRoom();
    await this.syncPlayersToD1();
    this.broadcastState();
    if (explicitLeave && !room.isPrivate) {
      await this.notifyMatchmakerPublicRoom();
    }
  }

  private async deleteWaitingRoom(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const gameId = room.gameId;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.room = null;
    await this.env.DB.prepare('DELETE FROM games WHERE id = ?').bind(gameId).run();
  }

  private async notifyMatchmakerPublicRoom(): Promise<void> {
    try {
      const mmId = this.env.MATCHMAKER.idFromName('global');
      const mmStub = this.env.MATCHMAKER.get(mmId);
      await mmStub.fetch('https://matchmaker.internal/notify-public-room', { method: 'POST' });
    } catch {
      // ignore
    }
  }

  private async touchGameActivity(): Promise<void> {
    if (!this.room) return;
    await this.env.DB.prepare('UPDATE games SET last_activity_at = ? WHERE id = ?')
      .bind(Date.now(), this.room.gameId)
      .run();
  }

  private async syncPlayersToD1(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const stmts: D1PreparedStatement[] = [
      this.env.DB.prepare('DELETE FROM game_players WHERE game_id = ?').bind(room.gameId),
      this.env.DB.prepare('UPDATE games SET last_activity_at = ? WHERE id = ?').bind(
        Date.now(),
        room.gameId
      ),
    ];
    for (const s of room.seats) {
      if (s.occupied && s.username) {
        stmts.push(
          this.env.DB.prepare(
            `INSERT INTO game_players (game_id, seat, user_id, username, is_bot, bot_level, model_id, team)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            room.gameId,
            s.seat,
            s.userId,
            s.username,
            s.isBot ? 1 : 0,
            s.botLevel,
            s.modelId ?? null,
            s.team
          )
        );
      }
    }
    await this.env.DB.batch(stmts);
  }

  private async persistRoundToD1(summary: RoundSummary): Promise<void> {
    const room = this.room!;
    if (room.mode === 'practice') return;
    const now = Date.now();
    await this.env.DB.batch([
      this.env.DB.prepare(
        `INSERT INTO game_rounds (
          game_id, round_number, dealer_seat, bidder_seat, bid_amount, bid_no_trump,
          trump_suit, team0_tricks, team1_tricks, team0_round_pts, team1_round_pts,
          team0_total, team1_total, five_hearts_team, three_spades_team, bid_succeeded, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        room.gameId,
        summary.roundNumber,
        summary.dealerSeat,
        summary.bidderSeat,
        summary.bidAmount,
        summary.bidNoTrump ? 1 : 0,
        summary.trumpSuit,
        summary.team0Tricks,
        summary.team1Tricks,
        summary.team0RoundPts,
        summary.team1RoundPts,
        summary.team0Total,
        summary.team1Total,
        summary.fiveHeartsTeam,
        summary.threeSpadesTeam,
        summary.bidSucceeded ? 1 : 0,
        now
      ),
      this.env.DB.prepare(
        `UPDATE games SET team0_score = ?, team1_score = ?, rounds_played = ?, last_activity_at = ? WHERE id = ?`
      ).bind(summary.team0Total, summary.team1Total, summary.roundNumber, now, room.gameId),
    ]);
  }

  private buildReplayData(): GameReplayData {
    const room = this.room!;
    let rounds: ReplayRoundRecord[];
    let reconstructed = false;

    if (Array.isArray(room.replayRounds) && room.replayRounds.length > 0) {
      rounds = room.replayRounds;
    } else {
      reconstructed = true;
      rounds = room.roundsHistory.map((summary) => {
        const roundTricks = room.tricksHistory
          .filter((t) => t.roundNumber === summary.roundNumber)
          .sort((a, b) => a.trickNumber - b.trickNumber);
        const seatCards: [Card[], Card[], Card[], Card[]] = [[], [], [], []];
        const plays: ReplayPlayEvent[] = [];

        for (const trick of roundTricks) {
          for (const tc of trick.cards) {
            seatCards[tc.seat].push(tc.card);
          }
          if (trick.isClaimAll) {
            const claimedPile: ClaimedPileCard[] = trick.cards.map((tc, idx) => ({
              card: tc.card,
              seat: tc.seat,
              offsetX: ((idx * 5) % 13) - 6,
              offsetY: ((idx * 7) % 13) - 6,
              rotation: ((idx * 11) % 25) - 12,
            }));
            plays.push({
              kind: 'claim_all',
              seat: trick.winnerSeat,
              claimedPile,
              remainingTricks: trick.claimedTricksCount ?? Math.max(1, Math.floor(trick.cards.length / 4)),
            });
          } else {
            for (const tc of trick.cards) {
              plays.push({
                kind: 'card',
                seat: tc.seat,
                card: tc.card,
              });
            }
          }
        }

        return {
          roundNumber: summary.roundNumber,
          dealerSeat: summary.dealerSeat,
          initialHands: [
            sortHand(seatCards[0]),
            sortHand(seatCards[1]),
            sortHand(seatCards[2]),
            sortHand(seatCards[3]),
          ],
          bids: [
            {
              seat: summary.bidderSeat,
              pass: false,
              amount: summary.bidAmount,
              noTrump: summary.bidNoTrump,
            },
          ],
          highestBid: {
            seat: summary.bidderSeat,
            amount: summary.bidAmount,
            noTrump: summary.bidNoTrump,
          },
          trumpSuit: summary.trumpSuit,
          plays,
          summary,
        };
      });
    }

    return {
      version: 1,
      gameId: room.gameId,
      code: room.code,
      mode: room.mode,
      appearance: room.appearance,
      seats: room.seats.map((s) => ({ ...s })) as [SeatInfo, SeatInfo, SeatInfo, SeatInfo],
      rounds,
      winningTeam: room.winningTeam,
      forfeitTeam: room.forfeitTeam,
      finalScores: [room.scores[0], room.scores[1]],
      eloChanges: [...room.eloChanges],
      startedAt: room.startedAt ?? null,
      finishedAt: room.finishedAt ?? null,
      ...(reconstructed ? { reconstructed: true } : {}),
    };
  }

  private async persistGameFinishToD1(
    winningTeam: TeamIndex,
    forfeitTeam: TeamIndex | null
  ): Promise<void> {
    const room = this.room!;
    const now = Date.now();
    room.finishedAt = now;

    // Practice mode: never affects Elo, user stats, AI stats, or community history (still save replay_json)
    if (room.mode === 'practice') {
      const replayJson = JSON.stringify(this.buildReplayData());
      await this.env.DB.prepare(
        `UPDATE games
         SET status = 'finished', winning_team = ?, forfeit_team = ?, team0_score = ?, team1_score = ?,
             rounds_played = ?, finished_at = ?, replay_json = ?
         WHERE id = ?`
      )
        .bind(
          winningTeam,
          forfeitTeam,
          room.scores[0],
          room.scores[1],
          room.roundNumber,
          now,
          replayJson,
          room.gameId
        )
        .run();
      return;
    }

    const stmts: D1PreparedStatement[] = [
      this.env.DB.prepare(
        `UPDATE games
         SET status = 'finished', winning_team = ?, forfeit_team = ?, team0_score = ?, team1_score = ?,
             rounds_played = ?, finished_at = ?
         WHERE id = ?`
      ).bind(
        winningTeam,
        forfeitTeam,
        room.scores[0],
        room.scores[1],
        room.roundNumber,
        now,
        room.gameId
      ),
    ];

    for (const s of room.seats) {
      if (!s.isBot && s.userId) {
        const won = s.team === winningTeam ? 1 : 0;
        const lost = won ? 0 : 1;
        const teamScore = room.scores[s.team];
        const bidStats = room.userBidStats[s.userId] ?? { bidsWon: 0, bidsMade: 0 };
        stmts.push(
          this.env.DB.prepare(
            `UPDATE users
             SET games_played = games_played + 1,
                 games_won = games_won + ?,
                 games_lost = games_lost + ?,
                 total_points = total_points + ?,
                 bids_won = bids_won + ?,
                 bids_made = bids_made + ?
             WHERE id = ?`
          ).bind(won, lost, teamScore, bidStats.bidsWon, bidStats.bidsMade, s.userId)
        );
      }
    }

    // Competitive Elo updates for both humans and AI models
    if (room.mode === 'competitive') {
      await syncAIModelsToD1(this.env);

      // Load fresh Elo values from D1
      const eloInputs: EloSeatInput[] = [];
      for (const s of room.seats) {
        if (!s.isBot && s.userId) {
          const row = (await this.env.DB.prepare('SELECT elo FROM users WHERE id = ?')
            .bind(s.userId)
            .first()) as { elo?: number } | null;
          eloInputs.push({
            seat: s.seat,
            team: s.team,
            entityType: 'user',
            entityId: s.userId,
            entityName: s.username ?? 'Joueur',
            elo: Number(row?.elo ?? s.elo ?? DEFAULT_ELO),
          });
        } else if (s.modelId) {
          const row = (await this.env.DB.prepare('SELECT elo, name FROM ai_models WHERE id = ?')
            .bind(s.modelId)
            .first()) as { elo?: number; name?: string } | null;
          eloInputs.push({
            seat: s.seat,
            team: s.team,
            entityType: 'ai',
            entityId: s.modelId,
            entityName: s.username ?? row?.name ?? s.modelId,
            elo: Number(row?.elo ?? s.elo ?? DEFAULT_ELO),
          });
        }
      }

      if (eloInputs.length === 4) {
        const { seatResults, entityUpdates } = computeTeamEloUpdates(eloInputs, winningTeam);

        room.eloChanges = seatResults.map((r) => ({
          seat: r.seat,
          entityType: r.entityType,
          entityId: r.entityId,
          entityName: r.entityName,
          eloBefore: r.eloBefore,
          eloAfter: r.eloAfter,
          delta: r.delta,
        }));

        for (const r of seatResults) {
          room.seats[r.seat].elo = r.eloAfter;
        }

        for (const r of seatResults) {
          stmts.push(
            this.env.DB.prepare(
              `INSERT INTO elo_history (game_id, entity_type, entity_id, entity_name, seat, elo_before, elo_after, delta, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              room.gameId,
              r.entityType,
              r.entityId,
              r.entityName,
              r.seat,
              r.eloBefore,
              r.eloAfter,
              r.delta,
              now
            )
          );
        }

        for (const u of entityUpdates) {
          const wonInc = u.won ? 1 : 0;
          const lostInc = u.won ? 0 : 1;
          if (u.entityType === 'user') {
            stmts.push(
              this.env.DB.prepare(
                `UPDATE users
                 SET elo = ?, ranked_played = ranked_played + 1, ranked_won = ranked_won + ?, ranked_lost = ranked_lost + ?
                 WHERE id = ?`
              ).bind(u.eloAfter, wonInc, lostInc, u.entityId)
            );
          } else {
            stmts.push(
              this.env.DB.prepare(
                `UPDATE ai_models
                 SET elo = ?, games_played = games_played + 1, games_won = games_won + ?, games_lost = games_lost + ?
                 WHERE id = ?`
              ).bind(u.eloAfter, wonInc, lostInc, u.entityId)
            );
          }
        }
      }
    }

    await this.env.DB.batch(stmts);

    // Save complete replay_json (now including final eloChanges!)
    try {
      const replayJson = JSON.stringify(this.buildReplayData());
      await this.env.DB.prepare('UPDATE games SET replay_json = ? WHERE id = ?')
        .bind(replayJson, room.gameId)
        .run();
    } catch (err) {
      console.error('Failed to persist replay_json:', err);
    }

    // Evaluate & unlock quests for all 4 players in competitive games (practice ignored)
    if (room.mode === 'competitive') {
      const questSeats: FinishedGameQuestSeat[] = [];
      for (const s of room.seats) {
        const change = room.eloChanges.find((c) => c.seat === s.seat);
        if (!s.isBot && s.userId) {
          questSeats.push({
            seat: s.seat,
            team: s.team,
            entityType: 'user',
            entityId: s.userId,
            eloBefore: change?.eloBefore ?? s.elo ?? DEFAULT_ELO,
            eloAfter: change?.eloAfter ?? s.elo ?? DEFAULT_ELO,
          });
        } else if (s.modelId) {
          questSeats.push({
            seat: s.seat,
            team: s.team,
            entityType: 'ai',
            entityId: s.modelId,
            eloBefore: change?.eloBefore ?? s.elo ?? DEFAULT_ELO,
            eloAfter: change?.eloAfter ?? s.elo ?? DEFAULT_ELO,
          });
        }
      }
      try {
        room.newlyUnlockedQuests = await evaluateAndUnlockQuestsForFinishedGame(this.env, {
          gameId: room.gameId,
          winningTeam,
          forfeitTeam,
          scores: room.scores,
          roundsHistory: room.roundsHistory,
          roundQuestMeta: room.roundQuestMeta ?? [],
          seats: questSeats,
          now,
        });
      } catch {
        room.newlyUnlockedQuests = [];
      }
    }
  }
}
