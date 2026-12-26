import { DurableObject } from 'cloudflare:workers';
import type {
  MatchmakerClientMessage,
  MatchmakerServerMessage,
  PartyMemberInfo,
} from '../shared/types';
import { generateGameCode } from './auth';
import { DEFAULT_ELO } from './elo';
import type { Env } from './env';

interface QueueSocketMeta {
  userId: string;
  username: string;
  elo: number;
  partyCode: string;
  isPartyHost: boolean;
  searching: boolean;
  searchingSince: number | null;
  matched?: boolean;
}

interface QueueEntry {
  ws: WebSocket;
  meta: QueueSocketMeta;
}

export class Matchmaker extends DurableObject<Env> {
  private finding = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Internal check: does a party code exist and who is in it?
    const checkMatch = url.pathname.match(/^\/check-party\/([A-Za-z0-9]+)$/);
    if (checkMatch && request.method === 'GET') {
      const code = checkMatch[1].toUpperCase();
      const members = this.getPartyMembers(code);
      return Response.json({
        exists: members.length > 0,
        memberCount: members.length,
        searching: members.some((m) => m.meta.searching),
        members: members.map((m) => ({
          userId: m.meta.userId,
          username: m.meta.username,
          elo: m.meta.elo,
          isHost: m.meta.isPartyHost,
        })),
      });
    }

    // Internal notify: a party host created or joined a salon -> bring partner along!
    if (url.pathname === '/notify-party-matched' && request.method === 'POST') {
      const body = (await request.json()) as { partyCode: string; gameCode: string };
      const code = body.partyCode?.trim().toUpperCase();
      const gameCode = body.gameCode?.trim().toUpperCase();
      if (code && gameCode) {
        const members = this.getPartyMembers(code);
        for (const m of members) {
          m.ws.serializeAttachment({ ...m.meta, matched: true, searching: false });
          this.safeSend(m.ws, { type: 'matched', code: gameCode });
          try {
            m.ws.close(1000, 'Salon rejoint');
          } catch {
            // ignore
          }
        }
      }
      return Response.json({ ok: true });
    }

    // Internal notify: a public salon opened or freed a seat -> immediately try matching waiters!
    if (url.pathname === '/notify-public-room' && request.method === 'POST') {
      await this.tryFindSalons();
      return Response.json({ ok: true });
    }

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

    const partyParam = (url.searchParams.get('party') ?? 'NEW').trim().toUpperCase();
    const createIfMissing = url.searchParams.get('create') === '1';

    // Close any previous duplicate home/party socket for the same user
    const affectedPartyCodes = new Set<string>();
    for (const existingWs of this.ctx.getWebSockets()) {
      const meta = existingWs.deserializeAttachment() as QueueSocketMeta | null;
      if (meta && meta.userId === userId) {
        if (meta.partyCode && !meta.matched) {
          affectedPartyCodes.add(meta.partyCode);
        }
        existingWs.serializeAttachment({ ...meta, matched: true, searching: false });
        try {
          existingWs.close(1000, 'Nouvelle connexion');
        } catch {
          // ignore
        }
      }
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);

    let partyCode: string;
    let isPartyHost = false;

    if (partyParam === 'NEW' || partyParam === '') {
      partyCode = this.generateUniquePartyCode();
      isPartyHost = true;
    } else {
      partyCode = partyParam;
      const existingMembers = this.getPartyMembers(partyCode);
      if (existingMembers.length === 0) {
        if (createIfMissing) {
          isPartyHost = true;
        } else {
          server.serializeAttachment({
            userId,
            username,
            elo,
            partyCode: '',
            isPartyHost: false,
            searching: false,
            searchingSince: null,
            matched: true,
          } satisfies QueueSocketMeta);
          this.safeSend(server, {
            type: 'error',
            message: "Cette équipe n'existe pas ou a été fermée.",
          });
          try {
            server.close(1000, 'Équipe introuvable');
          } catch {
            // ignore
          }
          for (const oldCode of affectedPartyCodes) {
            this.handlePartyMemberLeft(oldCode, username);
          }
          return new Response(null, { status: 101, webSocket: client });
        }
      } else if (existingMembers.length >= 2) {
        server.serializeAttachment({
          userId,
          username,
          elo,
          partyCode: '',
          isPartyHost: false,
          searching: false,
          searchingSince: null,
          matched: true,
        } satisfies QueueSocketMeta);
        this.safeSend(server, {
          type: 'error',
          message: 'Cette équipe est déjà complète (2/2).',
        });
        try {
          server.close(1000, 'Équipe complète');
        } catch {
          // ignore
        }
        for (const oldCode of affectedPartyCodes) {
          this.handlePartyMemberLeft(oldCode, username);
        }
        return new Response(null, { status: 101, webSocket: client });
      } else if (existingMembers.some((m) => m.meta.searching)) {
        server.serializeAttachment({
          userId,
          username,
          elo,
          partyCode: '',
          isPartyHost: false,
          searching: false,
          searchingSince: null,
          matched: true,
        } satisfies QueueSocketMeta);
        this.safeSend(server, {
          type: 'error',
          message: 'Cette équipe est déjà en recherche de salon.',
        });
        try {
          server.close(1000, 'Équipe en recherche');
        } catch {
          // ignore
        }
        for (const oldCode of affectedPartyCodes) {
          this.handlePartyMemberLeft(oldCode, username);
        }
        return new Response(null, { status: 101, webSocket: client });
      } else {
        isPartyHost = false;
      }
    }

    const meta: QueueSocketMeta = {
      userId,
      username,
      elo,
      partyCode,
      isPartyHost,
      searching: false,
      searchingSince: null,
    };
    server.serializeAttachment(meta);

    for (const oldCode of affectedPartyCodes) {
      if (oldCode !== partyCode) {
        this.handlePartyMemberLeft(oldCode, username);
      }
    }

    this.broadcastPartyState(partyCode);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    try {
      const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
      const msg = JSON.parse(raw) as MatchmakerClientMessage;
      const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
      if (!meta || meta.matched) return;

      if (msg.type === 'ping') return;

      if (msg.type === 'cancel') {
        ws.serializeAttachment({ ...meta, matched: true, searching: false });
        try {
          ws.close(1000, 'Fermé');
        } catch {
          // ignore
        }
        if (meta.partyCode) {
          this.handlePartyMemberLeft(meta.partyCode, meta.username, ws);
        }
        return;
      }

      if (msg.type === 'leave_party') {
        const oldCode = meta.partyCode;
        const newCode = this.generateUniquePartyCode();
        ws.serializeAttachment({
          ...meta,
          partyCode: newCode,
          isPartyHost: true,
          searching: false,
          searchingSince: null,
        });
        if (oldCode) {
          this.handlePartyMemberLeft(oldCode, meta.username, ws);
        }
        this.broadcastPartyState(newCode);
        return;
      }

      if (msg.type === 'start_party_queue') {
        if (!meta.partyCode) return;
        const members = this.getPartyMembers(meta.partyCode);
        if (members.length === 0) return;
        if (members.length > 1 && !meta.isPartyHost) {
          this.safeSend(ws, {
            type: 'error',
            message: "Seul le chef d'équipe peut lancer la recherche.",
          });
          return;
        }
        const now = Date.now();
        for (const m of members) {
          m.ws.serializeAttachment({
            ...m.meta,
            searching: true,
            searchingSince: now,
          });
        }
        this.broadcastPartyState(meta.partyCode);
        await this.tryFindSalons();
        return;
      }

      if (msg.type === 'cancel_party_queue') {
        if (!meta.partyCode) return;
        const members = this.getPartyMembers(meta.partyCode);
        for (const m of members) {
          m.ws.serializeAttachment({
            ...m.meta,
            searching: false,
            searchingSince: null,
          });
        }
        this.broadcastPartyState(meta.partyCode, `Recherche annulée par ${meta.username}.`);
      }
    } catch {
      // ignore malformed messages
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
    if (meta && !meta.matched) {
      ws.serializeAttachment({ ...meta, matched: true, searching: false });
      if (meta.partyCode) {
        this.handlePartyMemberLeft(meta.partyCode, meta.username, ws);
      }
    }
    try {
      ws.close();
    } catch {
      // ignore
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    await this.tryFindSalons();
  }

  private safeSend(ws: WebSocket, payload: MatchmakerServerMessage): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore
    }
  }

  private generateUniquePartyCode(): string {
    const activeCodes = new Set(
      this.getActiveSockets()
        .map((e) => e.meta.partyCode)
        .filter((c): c is string => Boolean(c))
    );
    let code = generateGameCode();
    for (let i = 0; i < 10 && activeCodes.has(code); i++) {
      code = generateGameCode();
    }
    return code;
  }

  private getActiveSockets(excludeWs?: WebSocket): QueueEntry[] {
    const entries: QueueEntry[] = [];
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
    return entries;
  }

  private getPartyMembers(partyCode: string, excludeWs?: WebSocket): QueueEntry[] {
    const members = this.getActiveSockets(excludeWs).filter((e) => e.meta.partyCode === partyCode);
    members.sort((a, b) => Number(b.meta.isPartyHost) - Number(a.meta.isPartyHost));
    return members;
  }

  private handlePartyMemberLeft(
    partyCode: string,
    departedUsername: string,
    excludeWs?: WebSocket
  ): void {
    const remaining = this.getPartyMembers(partyCode, excludeWs);
    if (remaining.length === 0) return;

    for (let i = 0; i < remaining.length; i++) {
      const m = remaining[i];
      m.ws.serializeAttachment({
        ...m.meta,
        searching: false,
        searchingSince: null,
        isPartyHost: i === 0,
      });
    }
    this.broadcastPartyState(partyCode, `${departedUsername} a quitté l'équipe.`);
  }

  private broadcastPartyState(partyCode: string, notice?: string, searchingCount?: number): void {
    const members = this.getPartyMembers(partyCode);
    if (members.length === 0) return;

    const memberInfos: PartyMemberInfo[] = members.map((m) => ({
      userId: m.meta.userId,
      username: m.meta.username,
      elo: m.meta.elo,
      isHost: m.meta.isPartyHost,
    }));
    const searching = members.every((m) => m.meta.searching);
    const since = members[0].meta.searchingSince;
    const elapsedSeconds =
      searching && since ? Math.max(0, Math.floor((Date.now() - since) / 1000)) : 0;

    for (const m of members) {
      this.safeSend(m.ws, {
        type: 'party',
        partyCode,
        members: memberInfos,
        isHost: m.meta.isPartyHost,
        searching,
        elapsedSeconds,
        searchingCount,
        notice,
      });
    }
  }

  private async tryFindSalons(): Promise<void> {
    if (this.finding) return;
    this.finding = true;

    try {
      const active = this.getActiveSockets().filter((e) => e.meta.searching && e.meta.partyCode);
      if (active.length === 0) return;

      // Group searching sockets by partyCode
      const byParty = new Map<string, QueueEntry[]>();
      for (const e of active) {
        const list = byParty.get(e.meta.partyCode) ?? [];
        list.push(e);
        byParty.set(e.meta.partyCode, list);
      }

      const searchingParties = Array.from(byParty.entries())
        .map(([partyCode, members]) => ({
          partyCode,
          members,
          since: Math.min(...members.map((m) => m.meta.searchingSince ?? Date.now())),
        }))
        .sort((a, b) => a.since - b.since);

      // Query open public waiting salons from D1
      const { results } = await this.env.DB.prepare(
        `SELECT code FROM games WHERE status = 'waiting' AND is_private = 0 ORDER BY created_at ASC LIMIT 30`
      ).all();
      const publicCodes = ((results ?? []) as Array<Record<string, unknown>>).map((r) =>
        String(r.code)
      );

      const stillSearching: typeof searchingParties = [];

      for (const party of searchingParties) {
        let assignedCode: string | null = null;

        for (const roomCode of publicCodes) {
          const doId = this.env.GAME_ROOM.idFromName(roomCode);
          const stub = this.env.GAME_ROOM.get(doId);
          try {
            const res = await stub.fetch('https://room.internal/assign-waiting', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                partyId: party.members.length === 2 ? party.partyCode : null,
                players: party.members.map((m) => ({
                  userId: m.meta.userId,
                  username: m.meta.username,
                  elo: m.meta.elo,
                })),
              }),
            });
            if (res.ok) {
              assignedCode = roomCode;
              break;
            }
          } catch {
            // ignore room error and try next salon
          }
        }

        if (assignedCode) {
          for (const m of party.members) {
            m.ws.serializeAttachment({ ...m.meta, matched: true, searching: false });
            this.safeSend(m.ws, { type: 'matched', code: assignedCode });
            try {
              m.ws.close(1000, 'Salon trouvé');
            } catch {
              // ignore
            }
          }
        } else {
          stillSearching.push(party);
        }
      }

      // Broadcast updated elapsed search time & keep searching indefinitely every 2s
      if (stillSearching.length > 0) {
        const totalSearchingPlayers = stillSearching.reduce((sum, p) => sum + p.members.length, 0);
        for (const p of stillSearching) {
          this.broadcastPartyState(p.partyCode, undefined, totalSearchingPlayers);
        }
        await this.ctx.storage.setAlarm(Date.now() + 2000);
      }
    } finally {
      this.finding = false;
    }
  }
}
