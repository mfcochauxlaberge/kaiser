import { DurableObject } from 'cloudflare:workers';
import type {
  MatchmakerClientMessage,
  MatchmakerServerMessage,
  SeatIndex,
} from '../shared/types';
import { generateGameCode, randomId } from './auth';
import { DEFAULT_ELO } from './elo';
import type { Env } from './env';
import { AI_MODELS, syncAIModelsToD1 } from './models';

interface QueueSocketMeta {
  userId: string;
  username: string;
  elo: number;
  joinedAt: number;
  matched?: boolean;
}

interface ParticipantSpec {
  userId: string | null;
  username: string;
  isBot: boolean;
  modelId: string | null;
  elo: number;
  ws?: WebSocket;
}

const MAX_WAIT_MS = 10_000;

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const r = new Uint32Array(1);
    crypto.getRandomValues(r);
    const j = r[0] % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class Matchmaker extends DurableObject<Env> {
  private matching = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket upgrade required', { status: 426 });
    }

    const userId = request.headers.get('X-User-Id');
    const username = request.headers.get('X-Username');
    const eloRaw = Number(request.headers.get('X-User-Elo') ?? DEFAULT_ELO);
    const elo = Number.isFinite(eloRaw) ? eloRaw : DEFAULT_ELO;

    if (!userId || !username) {
      return new Response('Authentification requise', { status: 401 });
    }

    // Close any previous duplicate queue socket for the same user
    for (const existingWs of this.ctx.getWebSockets()) {
      const meta = existingWs.deserializeAttachment() as QueueSocketMeta | null;
      if (meta && meta.userId === userId) {
        existingWs.serializeAttachment({ ...meta, matched: true });
        try {
          existingWs.close(1000, 'Nouvelle connexion en file');
        } catch {
          // ignore
        }
      }
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    const meta: QueueSocketMeta = {
      userId,
      username,
      elo,
      joinedAt: Date.now(),
    };
    server.serializeAttachment(meta);

    await this.tryMatchAndBroadcast();

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    try {
      const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
      const msg = JSON.parse(raw) as MatchmakerClientMessage;
      if (msg.type === 'cancel') {
        const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
        if (meta) {
          ws.serializeAttachment({ ...meta, matched: true });
        }
        ws.close(1000, 'Annulé par le joueur');
        await this.tryMatchAndBroadcast(ws);
      }
    } catch {
      // ignore
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
    if (meta && !meta.matched) {
      ws.serializeAttachment({ ...meta, matched: true });
    }
    try {
      ws.close();
    } catch {
      // ignore
    }
    await this.tryMatchAndBroadcast(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    await this.tryMatchAndBroadcast();
  }

  private getWaitingEntries(
    excludeWs?: WebSocket
  ): Array<{ ws: WebSocket; meta: QueueSocketMeta }> {
    const entries: Array<{ ws: WebSocket; meta: QueueSocketMeta }> = [];
    const seenUserIds = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      if (ws.readyState !== WebSocket.OPEN) continue;
      const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
      if (!meta || meta.matched) continue;
      if (seenUserIds.has(meta.userId)) continue;
      seenUserIds.add(meta.userId);
      entries.push({ ws, meta });
    }
    // Sort oldest first
    entries.sort((a, b) => a.meta.joinedAt - b.meta.joinedAt);
    return entries;
  }

  private async tryMatchAndBroadcast(excludeWs?: WebSocket): Promise<void> {
    // Prevent concurrent matching (e.g. alarm + webSocketClose racing during D1/DO awaits)
    if (this.matching) return;
    this.matching = true;

    try {
      let waiting = this.getWaitingEntries(excludeWs);
      const now = Date.now();

      // 1. Try forming full 4-human matches sorted by Elo
      while (waiting.length >= 4) {
        const byElo = [...waiting].sort((a, b) => a.meta.elo - b.meta.elo);
        let bestStart = -1;
        let bestSpread = Infinity;

        for (let i = 0; i <= byElo.length - 4; i++) {
          const group = byElo.slice(i, i + 4);
          const spread = group[3].meta.elo - group[0].meta.elo;
          const maxWaitSec = Math.max(...group.map((g) => (now - g.meta.joinedAt) / 1000));
          // Tolerance starts at 150 Elo and widens by 60 Elo per second waited
          const allowedSpread = 150 + maxWaitSec * 60;
          if (spread <= allowedSpread && spread < bestSpread) {
            bestSpread = spread;
            bestStart = i;
          }
        }

        if (bestStart === -1) break;
        const chosen = byElo.slice(bestStart, bestStart + 4);
        const chosenIds = new Set(chosen.map((c) => c.meta.userId));
        // Mark matched synchronously BEFORE any await so they can NEVER be picked again!
        for (const c of chosen) {
          c.ws.serializeAttachment({ ...c.meta, matched: true });
        }
        waiting = waiting.filter((w) => !chosenIds.has(w.meta.userId));
        await this.launchCompetitiveGame(chosen);
      }

      // 2. If anyone has waited >= 10 seconds, match them with closest waiting humans + AI models!
      while (waiting.length > 0 && now - waiting[0].meta.joinedAt >= MAX_WAIT_MS) {
        const anchor = waiting[0];
        const others = waiting
          .slice(1)
          .sort(
            (a, b) =>
              Math.abs(a.meta.elo - anchor.meta.elo) - Math.abs(b.meta.elo - anchor.meta.elo)
          );
        const chosen = [anchor, ...others.slice(0, 3)];
        const chosenIds = new Set(chosen.map((c) => c.meta.userId));
        // Mark matched synchronously BEFORE any await so they can NEVER be picked again!
        for (const c of chosen) {
          c.ws.serializeAttachment({ ...c.meta, matched: true });
        }
        waiting = waiting.filter((w) => !chosenIds.has(w.meta.userId));
        await this.launchCompetitiveGame(chosen);
      }

      // 3. Broadcast queue status to remaining waiting players & schedule next 1s tick
      if (waiting.length > 0) {
        for (const entry of waiting) {
          const elapsedSeconds = Math.max(0, Math.floor((now - entry.meta.joinedAt) / 1000));
          const msg: MatchmakerServerMessage = {
            type: 'queue',
            waitingCount: waiting.length,
            elapsedSeconds,
            maxWaitSeconds: Math.floor(MAX_WAIT_MS / 1000),
            yourElo: entry.meta.elo,
          };
          try {
            entry.ws.send(JSON.stringify(msg));
          } catch {
            // ignore
          }
        }
        await this.ctx.storage.setAlarm(now + 1000);
      }
    } finally {
      this.matching = false;
    }
  }

  private async launchCompetitiveGame(
    humans: Array<{ ws: WebSocket; meta: QueueSocketMeta }>
  ): Promise<void> {
    await syncAIModelsToD1(this.env);

    const participants: ParticipantSpec[] = humans.map((h) => ({
      userId: h.meta.userId,
      username: h.meta.username,
      isBot: false,
      modelId: null,
      elo: h.meta.elo,
      ws: h.ws,
    }));

    const aiNeeded = 4 - participants.length;
    if (aiNeeded > 0) {
      const avgHumanElo =
        participants.reduce((sum, p) => sum + p.elo, 0) / Math.max(1, participants.length);

      const registeredIds = new Set(AI_MODELS.map((m) => m.id));
      const { results } = await this.env.DB.prepare(
        'SELECT id, name, elo FROM ai_models'
      ).all();

      const eloById = new Map<string, number>();
      for (const r of (results ?? []) as Array<Record<string, unknown>>) {
        eloById.set(String(r.id), Number(r.elo ?? DEFAULT_ELO));
      }

      // Build list of currently registered AI models, shuffle first to break Elo ties randomly,
      // then sort by closeness to avgHumanElo so we pick the closest-caliber distinct models.
      const candidates = shuffle(
        AI_MODELS.filter((m) => registeredIds.has(m.id)).map((m) => ({
          id: m.id,
          name: m.name,
          elo: eloById.get(m.id) ?? DEFAULT_ELO,
        }))
      ).sort(
        (a, b) => Math.abs(a.elo - avgHumanElo) - Math.abs(b.elo - avgHumanElo)
      );

      // Strictly unique: each AI model can be used AT MOST ONCE per competitive match
      const chosenModels = candidates.slice(0, aiNeeded);
      for (const model of chosenModels) {
        participants.push({
          userId: null,
          username: model.name,
          isBot: true,
          modelId: model.id,
          elo: model.elo,
        });
      }
    }

    // Assign seats: if 2 humans + 2 AIs, NEVER put both humans on the same team
    // (Team A = seats 0 & 2, Team B = seats 1 & 3 -> 1 human + 1 AI per team, randomized seats)
    let shuffled: ParticipantSpec[];
    if (humans.length === 2) {
      const shuffledHumans = shuffle(participants.filter((p) => !p.isBot));
      const shuffledAis = shuffle(participants.filter((p) => p.isBot));
      const teamA = shuffle([shuffledHumans[0], shuffledAis[0]]);
      const teamB = shuffle([shuffledHumans[1], shuffledAis[1]]);
      shuffled = [teamA[0], teamB[0], teamA[1], teamB[1]];
    } else {
      // Shuffle participants randomly into seats 0..3
      shuffled = shuffle(participants);
    }

    // Create game in D1
    const gameId = randomId(16);
    let code = generateGameCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const exists = await this.env.DB.prepare('SELECT id FROM games WHERE code = ?')
        .bind(code)
        .first();
      if (!exists) break;
      code = generateGameCode();
    }

    const hostUserId = humans[0].meta.userId;
    const hostUsername = humans[0].meta.username;
    const now = Date.now();

    await this.env.DB.prepare(
      `INSERT INTO games (id, code, mode, status, host_user_id, created_at, started_at, last_activity_at)
       VALUES (?, ?, 'competitive', 'playing', ?, ?, ?, ?)`
    )
      .bind(gameId, code, hostUserId, now, now, now)
      .run();

    // Initialize & auto-start GameRoom in competitive mode
    const doId = this.env.GAME_ROOM.idFromName(code);
    const stub = this.env.GAME_ROOM.get(doId);
    const initRes = await stub.fetch('https://room.internal/init-competitive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gameId,
        code,
        hostUserId,
        hostUsername,
        seats: shuffled.map((p, idx) => ({
          seat: idx as SeatIndex,
          userId: p.userId,
          username: p.username,
          isBot: p.isBot,
          modelId: p.modelId,
          elo: p.elo,
        })),
      }),
    });

    if (!initRes.ok) {
      for (const h of humans) {
        const errMsg: MatchmakerServerMessage = {
          type: 'error',
          message: 'Impossible de démarrer la partie compétitive.',
        };
        try {
          h.ws.send(JSON.stringify(errMsg));
          h.ws.close(1011, 'Init failed');
        } catch {
          // ignore
        }
      }
      return;
    }

    // Notify all matched human clients to redirect to /partie/:code
    const matchedMsg: MatchmakerServerMessage = { type: 'matched', code };
    for (const h of humans) {
      try {
        h.ws.send(JSON.stringify(matchedMsg));
        h.ws.close(1000, 'Match trouvé');
      } catch {
        // ignore
      }
    }
  }
}
