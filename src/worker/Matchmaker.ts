import { DurableObject } from 'cloudflare:workers';
import type {
  MatchmakerClientMessage,
  MatchmakerServerMessage,
  PartyMemberInfo,
} from '../shared/types';
import { generateGameCode } from './auth';
import { DEFAULT_ELO } from './elo';
import type { Env } from './env';

const PARTY_INACTIVITY_TTL_MS = 30 * 60 * 1000; // 30 minutes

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

interface PersistedPartyMember {
  userId: string;
  username: string;
  elo: number;
  lastSeenAt: number;
}

interface PersistedParty {
  code: string;
  hostUserId: string;
  members: PersistedPartyMember[];
  lastActivityAt: number;
  searching: boolean;
  searchingSince: number | null;
}

export class Matchmaker extends DurableObject<Env> {
  private finding = false;
  private parties: Map<string, PersistedParty> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private async loadParties(): Promise<Map<string, PersistedParty>> {
    if (!this.parties) {
      const stored =
        (await this.ctx.storage.get<Record<string, PersistedParty>>('parties')) ?? {};
      this.parties = new Map(Object.entries(stored));
    }
    this.pruneExpiredParties();
    return this.parties;
  }

  private async saveParties(): Promise<void> {
    if (!this.parties) return;
    const obj: Record<string, PersistedParty> = {};
    for (const [k, v] of this.parties.entries()) {
      obj[k] = v;
    }
    await this.ctx.storage.put('parties', obj);
  }

  private getConnectedUserIds(excludeWs?: WebSocket): Set<string> {
    const connected = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      if (ws.readyState !== WebSocket.OPEN) continue;
      const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
      if (!meta || meta.matched) continue;
      connected.add(meta.userId);
    }
    return connected;
  }

  private pruneExpiredParties(): boolean {
    if (!this.parties) return false;
    const now = Date.now();
    const connected = this.getConnectedUserIds();
    let changed = false;

    for (const [code, party] of this.parties.entries()) {
      const anyConnected = party.members.some((m) => connected.has(m.userId));
      if (anyConnected) {
        party.lastActivityAt = now;
        continue;
      }
      if (now - party.lastActivityAt >= PARTY_INACTIVITY_TTL_MS || party.members.length === 0) {
        this.parties.delete(code);
        changed = true;
      }
    }
    return changed;
  }

  private findPartyByUser(userId: string): PersistedParty | null {
    if (!this.parties) return null;
    for (const party of this.parties.values()) {
      if (party.members.some((m) => m.userId === userId)) {
        return party;
      }
    }
    return null;
  }

  private syncSocketAttachmentsForParty(party: PersistedParty): void {
    const memberIds = new Set(party.members.map((m) => m.userId));
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
      if (!meta || meta.matched) continue;
      if (!memberIds.has(meta.userId)) continue;
      ws.serializeAttachment({
        ...meta,
        partyCode: party.code,
        isPartyHost: meta.userId === party.hostUserId,
        searching: party.searching,
        searchingSince: party.searchingSince,
      });
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const parties = await this.loadParties();

    // Internal check: does a party code exist and who is in it?
    const checkMatch = url.pathname.match(/^\/check-party\/([A-Za-z0-9]+)$/);
    if (checkMatch && request.method === 'GET') {
      const code = checkMatch[1].toUpperCase();
      const party = parties.get(code);
      if (!party || party.members.length === 0) {
        return Response.json({
          exists: false,
          memberCount: 0,
          searching: false,
          members: [],
        });
      }
      const connected = this.getConnectedUserIds();
      return Response.json({
        exists: true,
        memberCount: party.members.length,
        searching: party.searching,
        members: party.members.map((m) => ({
          userId: m.userId,
          username: m.username,
          elo: m.elo,
          isHost: m.userId === party.hostUserId,
          connected: connected.has(m.userId),
        })),
      });
    }

    // Internal notify: a party host created or joined a salon -> bring partner along!
    if (url.pathname === '/notify-party-matched' && request.method === 'POST') {
      const body = (await request.json()) as { partyCode: string; gameCode: string };
      const code = body.partyCode?.trim().toUpperCase();
      const gameCode = body.gameCode?.trim().toUpperCase();
      if (code && gameCode) {
        const party = parties.get(code);
        if (party) {
          party.searching = false;
          party.searchingSince = null;
          party.lastActivityAt = Date.now();
          await this.saveParties();
        }
        const members = this.getPartySockets(code);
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
    const now = Date.now();

    // Close any previous duplicate home/party socket for the same user (without leaving their persisted party!)
    for (const existingWs of this.ctx.getWebSockets()) {
      const meta = existingWs.deserializeAttachment() as QueueSocketMeta | null;
      if (meta && meta.userId === userId) {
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

    const rejectSocket = (message: string, closeReason: string) => {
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
      this.safeSend(server, { type: 'error', message });
      try {
        server.close(1000, closeReason);
      } catch {
        // ignore
      }
      return new Response(null, { status: 101, webSocket: client });
    };

    let targetParty: PersistedParty;

    if (partyParam === 'NEW' || partyParam === '') {
      // Reuse the user's existing active party (within 30 min inactivity TTL) if they have one!
      const existing = this.findPartyByUser(userId);
      if (existing) {
        const me = existing.members.find((m) => m.userId === userId);
        if (me) {
          me.username = username;
          me.elo = elo;
          me.lastSeenAt = now;
        }
        existing.lastActivityAt = now;
        targetParty = existing;
      } else {
        const code = this.generateUniquePartyCode();
        targetParty = {
          code,
          hostUserId: userId,
          members: [{ userId, username, elo, lastSeenAt: now }],
          lastActivityAt: now,
          searching: false,
          searchingSince: null,
        };
        parties.set(code, targetParty);
      }
    } else {
      const requested = parties.get(partyParam);
      if (!requested || requested.members.length === 0) {
        if (createIfMissing) {
          // Remove from any previous solo party if different
          const prev = this.findPartyByUser(userId);
          if (prev && prev.code !== partyParam) {
            await this.removeMemberFromParty(prev.code, userId, username);
          }
          targetParty = {
            code: partyParam,
            hostUserId: userId,
            members: [{ userId, username, elo, lastSeenAt: now }],
            lastActivityAt: now,
            searching: false,
            searchingSince: null,
          };
          parties.set(partyParam, targetParty);
        } else {
          return rejectSocket("Cette équipe n'existe pas ou a été fermée.", 'Équipe introuvable');
        }
      } else {
        const alreadyMember = requested.members.find((m) => m.userId === userId);
        if (alreadyMember) {
          alreadyMember.username = username;
          alreadyMember.elo = elo;
          alreadyMember.lastSeenAt = now;
          requested.lastActivityAt = now;
          targetParty = requested;
        } else if (requested.members.length >= 2) {
          return rejectSocket('Cette équipe est déjà complète (2/2).', 'Équipe complète');
        } else if (requested.searching) {
          return rejectSocket(
            'Cette équipe est déjà en recherche de salon.',
            'Équipe en recherche'
          );
        } else {
          // Leaving any previous party to join this teammate's party
          const prev = this.findPartyByUser(userId);
          if (prev && prev.code !== requested.code) {
            await this.removeMemberFromParty(prev.code, userId, username);
          }
          requested.members.push({ userId, username, elo, lastSeenAt: now });
          requested.lastActivityAt = now;
          targetParty = requested;
        }
      }
    }

    const meta: QueueSocketMeta = {
      userId,
      username,
      elo,
      partyCode: targetParty.code,
      isPartyHost: targetParty.hostUserId === userId,
      searching: targetParty.searching,
      searchingSince: targetParty.searchingSince,
    };
    server.serializeAttachment(meta);

    await this.saveParties();
    this.broadcastPartyState(targetParty.code);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    try {
      const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
      const msg = JSON.parse(raw) as MatchmakerClientMessage;
      const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
      if (!meta || meta.matched) return;

      const parties = await this.loadParties();
      const now = Date.now();

      if (msg.type === 'ping') {
        const party = parties.get(meta.partyCode);
        if (party) {
          party.lastActivityAt = now;
          const me = party.members.find((m) => m.userId === meta.userId);
          if (me) me.lastSeenAt = now;
        }
        return;
      }

      if (msg.type === 'cancel') {
        // Explicit disconnect without leaving the persisted party
        ws.serializeAttachment({ ...meta, matched: true, searching: false });
        try {
          ws.close(1000, 'Fermé');
        } catch {
          // ignore
        }
        return;
      }

      if (msg.type === 'refresh_party_code') {
        const party = parties.get(meta.partyCode);
        if (!party) return;
        if (party.hostUserId !== meta.userId) {
          this.safeSend(ws, {
            type: 'error',
            message: "Seul le chef d'équipe peut rafraîchir le code.",
          });
          return;
        }
        if (party.searching) {
          this.safeSend(ws, {
            type: 'error',
            message: 'Annulez la recherche avant de changer le code.',
          });
          return;
        }

        const oldCode = party.code;
        const newCode = this.generateUniquePartyCode();
        parties.delete(oldCode);
        party.code = newCode;
        party.lastActivityAt = now;
        parties.set(newCode, party);

        this.syncSocketAttachmentsForParty(party);
        await this.saveParties();
        this.broadcastPartyState(newCode, "Nouveau code d'équipe généré.");
        return;
      }

      if (msg.type === 'leave_party') {
        const oldCode = meta.partyCode;
        if (oldCode) {
          await this.removeMemberFromParty(oldCode, meta.userId, meta.username, ws);
        }

        // Create a brand-new solo party with a fresh code for the leaving user
        const newCode = this.generateUniquePartyCode();
        const freshParty: PersistedParty = {
          code: newCode,
          hostUserId: meta.userId,
          members: [{ userId: meta.userId, username: meta.username, elo: meta.elo, lastSeenAt: now }],
          lastActivityAt: now,
          searching: false,
          searchingSince: null,
        };
        parties.set(newCode, freshParty);
        ws.serializeAttachment({
          ...meta,
          partyCode: newCode,
          isPartyHost: true,
          searching: false,
          searchingSince: null,
        });
        await this.saveParties();
        this.broadcastPartyState(newCode);
        return;
      }

      if (msg.type === 'start_party_queue') {
        const party = parties.get(meta.partyCode);
        if (!party || party.members.length === 0) return;
        if (party.members.length > 1 && party.hostUserId !== meta.userId) {
          this.safeSend(ws, {
            type: 'error',
            message: "Seul le chef d'équipe peut lancer la recherche.",
          });
          return;
        }
        const connected = this.getConnectedUserIds();
        if (party.members.some((m) => !connected.has(m.userId))) {
          this.safeSend(ws, {
            type: 'error',
            message: 'Votre partenaire est en cours de reconnexion. Attendez son retour.',
          });
          return;
        }
        party.searching = true;
        party.searchingSince = now;
        party.lastActivityAt = now;
        this.syncSocketAttachmentsForParty(party);
        await this.saveParties();
        this.broadcastPartyState(party.code);
        await this.tryFindSalons();
        return;
      }

      if (msg.type === 'cancel_party_queue') {
        const party = parties.get(meta.partyCode);
        if (!party) return;
        party.searching = false;
        party.searchingSince = null;
        party.lastActivityAt = now;
        this.syncSocketAttachmentsForParty(party);
        await this.saveParties();
        this.broadcastPartyState(party.code, `Recherche annulée par ${meta.username}.`);
      }
    } catch {
      // ignore malformed messages
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
    if (meta && !meta.matched) {
      ws.serializeAttachment({ ...meta, matched: true, searching: false });
      const parties = await this.loadParties();
      const party = meta.partyCode ? parties.get(meta.partyCode) : null;
      if (party) {
        const now = Date.now();
        const me = party.members.find((m) => m.userId === meta.userId);
        if (me) me.lastSeenAt = now;
        party.lastActivityAt = now;
        const wasSearching = party.searching;
        if (wasSearching) {
          party.searching = false;
          party.searchingSince = null;
          this.syncSocketAttachmentsForParty(party);
        }
        await this.saveParties();
        // Keep the member & code intact! Broadcast updated connection status to teammate.
        this.broadcastPartyState(
          party.code,
          wasSearching ? `Recherche mise en pause (${meta.username} déconnecté).` : undefined,
          undefined,
          ws
        );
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
    await this.loadParties();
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
    const activeCodes = new Set<string>(this.parties ? this.parties.keys() : []);
    for (const e of this.getActiveSockets()) {
      if (e.meta.partyCode) activeCodes.add(e.meta.partyCode);
    }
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

  private getPartySockets(partyCode: string, excludeWs?: WebSocket): QueueEntry[] {
    const members = this.getActiveSockets(excludeWs).filter((e) => e.meta.partyCode === partyCode);
    members.sort((a, b) => Number(b.meta.isPartyHost) - Number(a.meta.isPartyHost));
    return members;
  }

  /**
   * Voluntarily removes a member from a party.
   * When a teammate leaves, rotate the remaining member's party code to a new code so the old code is invalidated.
   */
  private async removeMemberFromParty(
    partyCode: string,
    departedUserId: string,
    departedUsername: string,
    excludeWs?: WebSocket
  ): Promise<void> {
    const parties = await this.loadParties();
    const party = parties.get(partyCode);
    if (!party) return;

    party.members = party.members.filter((m) => m.userId !== departedUserId);
    parties.delete(partyCode);

    if (party.members.length === 0) {
      await this.saveParties();
      return;
    }

    // Rotate code for the remaining teammate so the old shared code is invalidated
    const rotatedCode = this.generateUniquePartyCode();
    party.code = rotatedCode;
    party.hostUserId = party.members[0].userId;
    party.searching = false;
    party.searchingSince = null;
    party.lastActivityAt = Date.now();
    parties.set(rotatedCode, party);

    this.syncSocketAttachmentsForParty(party);
    await this.saveParties();
    this.broadcastPartyState(
      rotatedCode,
      `${departedUsername} a quitté l'équipe. Nouveau code généré.`,
      undefined,
      excludeWs
    );
  }

  private broadcastPartyState(
    partyCode: string,
    notice?: string,
    searchingCount?: number,
    excludeWs?: WebSocket
  ): void {
    const party = this.parties?.get(partyCode);
    if (!party || party.members.length === 0) return;

    const connected = this.getConnectedUserIds(excludeWs);
    const orderedMembers = [...party.members].sort(
      (a, b) => Number(b.userId === party.hostUserId) - Number(a.userId === party.hostUserId)
    );

    const memberInfos: PartyMemberInfo[] = orderedMembers.map((m) => ({
      userId: m.userId,
      username: m.username,
      elo: m.elo,
      isHost: m.userId === party.hostUserId,
      connected: connected.has(m.userId),
    }));

    const elapsedSeconds =
      party.searching && party.searchingSince
        ? Math.max(0, Math.floor((Date.now() - party.searchingSince) / 1000))
        : 0;

    const sockets = this.getPartySockets(partyCode, excludeWs);
    for (const m of sockets) {
      this.safeSend(m.ws, {
        type: 'party',
        partyCode: party.code,
        members: memberInfos,
        isHost: m.meta.userId === party.hostUserId,
        searching: party.searching,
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
      const parties = await this.loadParties();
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
          const persisted = parties.get(party.partyCode);
          if (persisted) {
            persisted.searching = false;
            persisted.searchingSince = null;
            persisted.lastActivityAt = Date.now();
          }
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

      await this.saveParties();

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
