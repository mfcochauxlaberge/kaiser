import { DurableObject } from 'cloudflare:workers';
import type {
  MatchmakerClientMessage,
  MatchmakerServerMessage,
  PartyMemberInfo,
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
  mode: 'solo' | 'party';
  partyCode?: string;
  isPartyHost?: boolean;
  queued: boolean;
  joinedAt: number;
  matched?: boolean;
}

interface QueueEntry {
  ws: WebSocket;
  meta: QueueSocketMeta;
}

interface QueueUnit {
  kind: 'solo' | 'duo';
  id: string;
  members: QueueEntry[];
  avgElo: number;
  joinedAt: number;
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

    const url = new URL(request.url);
    const partyParam = url.searchParams.get('party')?.trim().toUpperCase() || null;

    // Close any previous duplicate queue/party socket for the same user
    const affectedPartyCodes = new Set<string>();
    for (const existingWs of this.ctx.getWebSockets()) {
      const meta = existingWs.deserializeAttachment() as QueueSocketMeta | null;
      if (meta && meta.userId === userId) {
        if (meta.mode === 'party' && meta.partyCode && !meta.matched) {
          affectedPartyCodes.add(meta.partyCode);
        }
        existingWs.serializeAttachment({ ...meta, matched: true, queued: false });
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

    const now = Date.now();

    if (partyParam) {
      let partyCode: string;
      let isPartyHost = false;

      if (partyParam === 'NEW') {
        const activeCodes = new Set(
          this.getActiveSockets()
            .map((e) => e.meta.partyCode)
            .filter((c): c is string => Boolean(c))
        );
        partyCode = generateGameCode();
        for (let i = 0; i < 10 && activeCodes.has(partyCode); i++) {
          partyCode = generateGameCode();
        }
        isPartyHost = true;
      } else {
        partyCode = partyParam;
        const existingMembers = this.getPartyMembers(partyCode);
        if (existingMembers.length === 0) {
          server.serializeAttachment({
            userId,
            username,
            elo,
            mode: 'party',
            queued: false,
            joinedAt: now,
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
        if (existingMembers.length >= 2) {
          server.serializeAttachment({
            userId,
            username,
            elo,
            mode: 'party',
            queued: false,
            joinedAt: now,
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
        }
        if (existingMembers.some((m) => m.meta.queued)) {
          server.serializeAttachment({
            userId,
            username,
            elo,
            mode: 'party',
            queued: false,
            joinedAt: now,
            matched: true,
          } satisfies QueueSocketMeta);
          this.safeSend(server, {
            type: 'error',
            message: 'Cette équipe est déjà en recherche de partie.',
          });
          try {
            server.close(1000, 'Équipe en file');
          } catch {
            // ignore
          }
          for (const oldCode of affectedPartyCodes) {
            this.handlePartyMemberLeft(oldCode, username);
          }
          return new Response(null, { status: 101, webSocket: client });
        }
        isPartyHost = false;
      }

      const meta: QueueSocketMeta = {
        userId,
        username,
        elo,
        mode: 'party',
        partyCode,
        isPartyHost,
        queued: false,
        joinedAt: now,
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

    // Standard solo competitive queue
    const meta: QueueSocketMeta = {
      userId,
      username,
      elo,
      mode: 'solo',
      queued: true,
      joinedAt: now,
    };
    server.serializeAttachment(meta);

    for (const oldCode of affectedPartyCodes) {
      this.handlePartyMemberLeft(oldCode, username);
    }

    await this.tryMatchAndBroadcast();

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    try {
      const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
      const msg = JSON.parse(raw) as MatchmakerClientMessage;
      const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
      if (!meta || meta.matched) return;

      if (msg.type === 'cancel') {
        ws.serializeAttachment({ ...meta, matched: true, queued: false });
        try {
          ws.close(1000, 'Annulé par le joueur');
        } catch {
          // ignore
        }
        if (meta.mode === 'party' && meta.partyCode) {
          this.handlePartyMemberLeft(meta.partyCode, meta.username, ws);
        }
        await this.tryMatchAndBroadcast(ws);
        return;
      }

      if (msg.type === 'start_party_queue') {
        if (meta.mode !== 'party' || !meta.partyCode) return;
        const members = this.getPartyMembers(meta.partyCode);
        if (members.length < 2) {
          this.safeSend(ws, {
            type: 'error',
            message: 'Il faut 2 joueurs dans l’équipe pour lancer la recherche.',
          });
          return;
        }
        if (!meta.isPartyHost) {
          this.safeSend(ws, {
            type: 'error',
            message: 'Seul le chef d’équipe peut lancer la recherche.',
          });
          return;
        }
        const now = Date.now();
        for (const m of members) {
          m.ws.serializeAttachment({
            ...m.meta,
            queued: true,
            joinedAt: now,
          });
        }
        this.broadcastPartyState(meta.partyCode);
        await this.tryMatchAndBroadcast();
        return;
      }

      if (msg.type === 'cancel_party_queue') {
        if (meta.mode !== 'party' || !meta.partyCode) return;
        const members = this.getPartyMembers(meta.partyCode);
        for (const m of members) {
          m.ws.serializeAttachment({
            ...m.meta,
            queued: false,
          });
        }
        this.broadcastPartyState(
          meta.partyCode,
          `Recherche annulée par ${meta.username}.`
        );
        await this.tryMatchAndBroadcast();
      }
    } catch {
      // ignore malformed messages
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const meta = ws.deserializeAttachment() as QueueSocketMeta | null;
    if (meta && !meta.matched) {
      ws.serializeAttachment({ ...meta, matched: true, queued: false });
      if (meta.mode === 'party' && meta.partyCode) {
        this.handlePartyMemberLeft(meta.partyCode, meta.username, ws);
      }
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

  private safeSend(ws: WebSocket, payload: MatchmakerServerMessage): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore
    }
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
    const members = this.getActiveSockets(excludeWs).filter(
      (e) => e.meta.mode === 'party' && e.meta.partyCode === partyCode
    );
    // Keep host first
    members.sort((a, b) => Number(Boolean(b.meta.isPartyHost)) - Number(Boolean(a.meta.isPartyHost)));
    return members;
  }

  private handlePartyMemberLeft(
    partyCode: string,
    departedUsername: string,
    excludeWs?: WebSocket
  ): void {
    const remaining = this.getPartyMembers(partyCode, excludeWs);
    if (remaining.length === 0) return;

    // Unqueue remaining member and promote them to host so they can invite another partner
    for (let i = 0; i < remaining.length; i++) {
      const m = remaining[i];
      m.ws.serializeAttachment({
        ...m.meta,
        queued: false,
        isPartyHost: i === 0,
      });
    }
    this.broadcastPartyState(partyCode, `${departedUsername} a quitté l'équipe.`);
  }

  private broadcastPartyState(partyCode: string, notice?: string): void {
    const members = this.getPartyMembers(partyCode);
    if (members.length === 0) return;

    const memberInfos: PartyMemberInfo[] = members.map((m) => ({
      userId: m.meta.userId,
      username: m.meta.username,
      elo: m.meta.elo,
      isHost: Boolean(m.meta.isPartyHost),
    }));
    const searching = members.length === 2 && members.every((m) => m.meta.queued);

    for (const m of members) {
      this.safeSend(m.ws, {
        type: 'party',
        partyCode,
        members: memberInfos,
        isHost: Boolean(m.meta.isPartyHost),
        searching,
        notice,
      });
    }
  }

  private getQueuedUnits(excludeWs?: WebSocket): { solos: QueueUnit[]; duos: QueueUnit[] } {
    const active = this.getActiveSockets(excludeWs).filter((e) => e.meta.queued);
    const solos: QueueUnit[] = [];
    const partyMap = new Map<string, QueueEntry[]>();

    for (const entry of active) {
      if (entry.meta.mode === 'party' && entry.meta.partyCode) {
        const list = partyMap.get(entry.meta.partyCode) ?? [];
        list.push(entry);
        partyMap.set(entry.meta.partyCode, list);
      } else {
        solos.push({
          kind: 'solo',
          id: entry.meta.userId,
          members: [entry],
          avgElo: entry.meta.elo,
          joinedAt: entry.meta.joinedAt,
        });
      }
    }

    const duos: QueueUnit[] = [];
    for (const [code, members] of partyMap.entries()) {
      if (members.length === 2) {
        duos.push({
          kind: 'duo',
          id: code,
          members,
          avgElo: (members[0].meta.elo + members[1].meta.elo) / 2,
          joinedAt: Math.min(members[0].meta.joinedAt, members[1].meta.joinedAt),
        });
      } else {
        // Defensive: incomplete party should not stay queued
        for (const m of members) {
          m.ws.serializeAttachment({ ...m.meta, queued: false, isPartyHost: true });
        }
        this.broadcastPartyState(code);
      }
    }

    solos.sort((a, b) => a.joinedAt - b.joinedAt);
    duos.sort((a, b) => a.joinedAt - b.joinedAt);
    return { solos, duos };
  }

  private markUnitsMatched(units: QueueUnit[]): void {
    for (const u of units) {
      for (const m of u.members) {
        m.ws.serializeAttachment({ ...m.meta, matched: true, queued: false });
      }
    }
  }

  private async tryMatchAndBroadcast(excludeWs?: WebSocket): Promise<void> {
    // Prevent concurrent matching (e.g. alarm + webSocketClose racing during D1/DO awaits)
    if (this.matching) return;
    this.matching = true;

    try {
      let { solos, duos } = this.getQueuedUnits(excludeWs);
      const now = Date.now();

      // 1. Priority: Duo vs Duo (4 humans)
      while (duos.length >= 2) {
        const byElo = [...duos].sort((a, b) => a.avgElo - b.avgElo);
        let bestIdx = -1;
        let bestDiff = Infinity;

        for (let i = 0; i < byElo.length - 1; i++) {
          const d1 = byElo[i];
          const d2 = byElo[i + 1];
          const diff = Math.abs(d1.avgElo - d2.avgElo);
          const maxWaitSec = Math.max(now - d1.joinedAt, now - d2.joinedAt) / 1000;
          const allowedDiff = 150 + maxWaitSec * 60;
          if (diff <= allowedDiff && diff < bestDiff) {
            bestDiff = diff;
            bestIdx = i;
          }
        }

        if (bestIdx === -1) break;
        const d1 = byElo[bestIdx];
        const d2 = byElo[bestIdx + 1];
        this.markUnitsMatched([d1, d2]);
        duos = duos.filter((d) => d.id !== d1.id && d.id !== d2.id);
        await this.launchCompetitiveGame({
          lockedTeam0: d1.members,
          lockedTeam1: d2.members,
          freeHumans: [],
        });
      }

      // 2. Duo vs 2 Solos (4 humans)
      while (duos.length >= 1 && solos.length >= 2) {
        let matchedCombo: { duo: QueueUnit; s1: QueueUnit; s2: QueueUnit } | null = null;
        let bestScore = Infinity;

        for (const duo of duos) {
          for (let i = 0; i < solos.length; i++) {
            for (let j = i + 1; j < solos.length; j++) {
              const s1 = solos[i];
              const s2 = solos[j];
              const soloAvg = (s1.avgElo + s2.avgElo) / 2;
              const teamDiff = Math.abs(duo.avgElo - soloAvg);
              const soloSpread = Math.abs(s1.avgElo - s2.avgElo);
              const maxWaitSec =
                Math.max(now - duo.joinedAt, now - s1.joinedAt, now - s2.joinedAt) / 1000;
              const allowedTeamDiff = 150 + maxWaitSec * 60;
              const allowedSoloSpread = 250 + maxWaitSec * 60;
              if (teamDiff <= allowedTeamDiff && soloSpread <= allowedSoloSpread) {
                const score = teamDiff + soloSpread * 0.25;
                if (score < bestScore) {
                  bestScore = score;
                  matchedCombo = { duo, s1, s2 };
                }
              }
            }
          }
        }

        if (!matchedCombo) break;
        const { duo, s1, s2 } = matchedCombo;
        this.markUnitsMatched([duo, s1, s2]);
        duos = duos.filter((d) => d.id !== duo.id);
        solos = solos.filter((s) => s.id !== s1.id && s.id !== s2.id);
        await this.launchCompetitiveGame({
          lockedTeam0: duo.members,
          freeHumans: [s1.members[0], s2.members[0]],
        });
      }

      // 3. 4 Solos (4 humans)
      while (solos.length >= 4) {
        const byElo = [...solos].sort((a, b) => a.avgElo - b.avgElo);
        let bestStart = -1;
        let bestSpread = Infinity;

        for (let i = 0; i <= byElo.length - 4; i++) {
          const group = byElo.slice(i, i + 4);
          const spread = group[3].avgElo - group[0].avgElo;
          const maxWaitSec = Math.max(...group.map((g) => (now - g.joinedAt) / 1000));
          const allowedSpread = 150 + maxWaitSec * 60;
          if (spread <= allowedSpread && spread < bestSpread) {
            bestSpread = spread;
            bestStart = i;
          }
        }

        if (bestStart === -1) break;
        const chosen = byElo.slice(bestStart, bestStart + 4);
        const chosenIds = new Set(chosen.map((c) => c.id));
        this.markUnitsMatched(chosen);
        solos = solos.filter((s) => !chosenIds.has(s.id));
        await this.launchCompetitiveGame({
          freeHumans: chosen.map((c) => c.members[0]),
        });
      }

      // 4. If any unit (solo or duo) has waited >= 10 seconds, match them with closest waiting units + AI models
      let allUnits: QueueUnit[] = [...duos, ...solos].sort((a, b) => a.joinedAt - b.joinedAt);
      while (allUnits.length > 0 && now - allUnits[0].joinedAt >= MAX_WAIT_MS) {
        const anchor = allUnits[0];
        const rest = allUnits.slice(1);

        if (anchor.kind === 'duo') {
          const otherDuos = rest
            .filter((u) => u.kind === 'duo')
            .sort((a, b) => Math.abs(a.avgElo - anchor.avgElo) - Math.abs(b.avgElo - anchor.avgElo));

          if (otherDuos.length > 0) {
            const partnerDuo = otherDuos[0];
            this.markUnitsMatched([anchor, partnerDuo]);
            allUnits = rest.filter((u) => u.id !== partnerDuo.id);
            await this.launchCompetitiveGame({
              lockedTeam0: anchor.members,
              lockedTeam1: partnerDuo.members,
              freeHumans: [],
            });
          } else {
            const otherSolos = rest
              .filter((u) => u.kind === 'solo')
              .sort(
                (a, b) => Math.abs(a.avgElo - anchor.avgElo) - Math.abs(b.avgElo - anchor.avgElo)
              )
              .slice(0, 2);
            const chosenIds = new Set(otherSolos.map((s) => s.id));
            this.markUnitsMatched([anchor, ...otherSolos]);
            allUnits = rest.filter((u) => !chosenIds.has(u.id));
            await this.launchCompetitiveGame({
              lockedTeam0: anchor.members,
              freeHumans: otherSolos.map((s) => s.members[0]),
            });
          }
        } else {
          // Anchor is a solo player
          const waitingDuos = rest
            .filter((u) => u.kind === 'duo')
            .sort((a, b) => Math.abs(a.avgElo - anchor.avgElo) - Math.abs(b.avgElo - anchor.avgElo));

          if (waitingDuos.length > 0) {
            const duo = waitingDuos[0];
            const extraSolo = rest
              .filter((u) => u.kind === 'solo')
              .sort((a, b) => Math.abs(a.avgElo - duo.avgElo) - Math.abs(b.avgElo - duo.avgElo))
              .slice(0, 1);
            const chosenUnits = [anchor, duo, ...extraSolo];
            const chosenIds = new Set(chosenUnits.map((u) => u.id));
            this.markUnitsMatched(chosenUnits);
            allUnits = rest.filter((u) => !chosenIds.has(u.id));
            await this.launchCompetitiveGame({
              lockedTeam0: duo.members,
              freeHumans: [anchor.members[0], ...extraSolo.map((s) => s.members[0])],
            });
          } else {
            const otherSolos = rest
              .filter((u) => u.kind === 'solo')
              .sort(
                (a, b) => Math.abs(a.avgElo - anchor.avgElo) - Math.abs(b.avgElo - anchor.avgElo)
              )
              .slice(0, 3);
            const chosenUnits = [anchor, ...otherSolos];
            const chosenIds = new Set(chosenUnits.map((u) => u.id));
            this.markUnitsMatched(chosenUnits);
            allUnits = rest.filter((u) => !chosenIds.has(u.id));
            await this.launchCompetitiveGame({
              freeHumans: chosenUnits.map((u) => u.members[0]),
            });
          }
        }
      }

      // 5. Broadcast queue status to remaining waiting players & schedule next 1s tick
      if (allUnits.length > 0) {
        const totalWaitingHumans = allUnits.reduce((sum, u) => sum + u.members.length, 0);
        for (const unit of allUnits) {
          const elapsedSeconds = Math.max(0, Math.floor((now - unit.joinedAt) / 1000));
          const partyMembers: PartyMemberInfo[] | undefined =
            unit.kind === 'duo'
              ? unit.members.map((m) => ({
                  userId: m.meta.userId,
                  username: m.meta.username,
                  elo: m.meta.elo,
                  isHost: Boolean(m.meta.isPartyHost),
                }))
              : undefined;

          for (const entry of unit.members) {
            const msg: MatchmakerServerMessage = {
              type: 'queue',
              waitingCount: totalWaitingHumans,
              elapsedSeconds,
              maxWaitSeconds: Math.floor(MAX_WAIT_MS / 1000),
              yourElo: entry.meta.elo,
              partyCode: unit.kind === 'duo' ? unit.id : undefined,
              partyMembers,
            };
            this.safeSend(entry.ws, msg);
          }
        }
        await this.ctx.storage.setAlarm(now + 1000);
      }
    } finally {
      this.matching = false;
    }
  }

  private async pickUniqueAIModels(count: number, targetElo: number): Promise<ParticipantSpec[]> {
    if (count <= 0) return [];
    const registeredIds = new Set(AI_MODELS.map((m) => m.id));
    const { results } = await this.env.DB.prepare('SELECT id, name, elo FROM ai_models').all();

    const eloById = new Map<string, number>();
    for (const r of (results ?? []) as Array<Record<string, unknown>>) {
      eloById.set(String(r.id), Number(r.elo ?? DEFAULT_ELO));
    }

    // Shuffle first to break Elo ties randomly, then pick closest-caliber distinct models
    const candidates = shuffle(
      AI_MODELS.filter((m) => registeredIds.has(m.id)).map((m) => ({
        id: m.id,
        name: m.name,
        elo: eloById.get(m.id) ?? DEFAULT_ELO,
      }))
    ).sort((a, b) => Math.abs(a.elo - targetElo) - Math.abs(b.elo - targetElo));

    return candidates.slice(0, count).map((model) => ({
      userId: null,
      username: model.name,
      isBot: true,
      modelId: model.id,
      elo: model.elo,
    }));
  }

  private toHumanSpec(entry: QueueEntry): ParticipantSpec {
    return {
      userId: entry.meta.userId,
      username: entry.meta.username,
      isBot: false,
      modelId: null,
      elo: entry.meta.elo,
      ws: entry.ws,
    };
  }

  private async launchCompetitiveGame(config: {
    lockedTeam0?: QueueEntry[];
    lockedTeam1?: QueueEntry[];
    freeHumans: QueueEntry[];
  }): Promise<void> {
    await syncAIModelsToD1(this.env);

    const allHumans: QueueEntry[] = [
      ...(config.lockedTeam0 ?? []),
      ...(config.lockedTeam1 ?? []),
      ...config.freeHumans,
    ];
    const avgHumanElo =
      allHumans.reduce((sum, h) => sum + h.meta.elo, 0) / Math.max(1, allHumans.length);

    let orderedSeats: ParticipantSpec[];
    let premadeTeams: [boolean, boolean] = [false, false];

    if (config.lockedTeam0 && config.lockedTeam1) {
      // Duo vs Duo: randomly assign which duo gets Team 0 (seats 0 & 2) vs Team 1 (seats 1 & 3)
      const swap = shuffle([false, true])[0];
      const t0 = shuffle((swap ? config.lockedTeam1 : config.lockedTeam0).map((h) => this.toHumanSpec(h)));
      const t1 = shuffle((swap ? config.lockedTeam0 : config.lockedTeam1).map((h) => this.toHumanSpec(h)));
      orderedSeats = [t0[0], t1[0], t0[1], t1[1]];
      premadeTeams = [true, true];
    } else if (config.lockedTeam0) {
      // One Duo vs (freeHumans + AIs)
      const duoSpecs = shuffle(config.lockedTeam0.map((h) => this.toHumanSpec(h)));
      const oppHumans = config.freeHumans.map((h) => this.toHumanSpec(h));
      const oppAis = await this.pickUniqueAIModels(2 - oppHumans.length, avgHumanElo);
      const oppSpecs = shuffle([...oppHumans, ...oppAis]);

      const duoIsTeam0 = shuffle([true, false])[0];
      const t0 = duoIsTeam0 ? duoSpecs : oppSpecs;
      const t1 = duoIsTeam0 ? oppSpecs : duoSpecs;
      orderedSeats = [t0[0], t1[0], t0[1], t1[1]];
      premadeTeams = duoIsTeam0 ? [true, false] : [false, true];
    } else {
      // All solo humans + AIs
      const humanSpecs = config.freeHumans.map((h) => this.toHumanSpec(h));
      const aiSpecs = await this.pickUniqueAIModels(4 - humanSpecs.length, avgHumanElo);

      // Existing rule: if 2 solo humans + 2 AIs, NEVER put both solo humans on the same team
      if (humanSpecs.length === 2) {
        const shuffledHumans = shuffle(humanSpecs);
        const shuffledAis = shuffle(aiSpecs);
        const t0 = shuffle([shuffledHumans[0], shuffledAis[0]]);
        const t1 = shuffle([shuffledHumans[1], shuffledAis[1]]);
        orderedSeats = [t0[0], t1[0], t0[1], t1[1]];
      } else {
        orderedSeats = shuffle([...humanSpecs, ...aiSpecs]);
      }
      premadeTeams = [false, false];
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

    const hostUserId = allHumans[0].meta.userId;
    const hostUsername = allHumans[0].meta.username;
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
        premadeTeams,
        seats: orderedSeats.map((p, idx) => ({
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
      for (const h of allHumans) {
        this.safeSend(h.ws, {
          type: 'error',
          message: 'Impossible de démarrer la partie compétitive.',
        });
        try {
          h.ws.close(1011, 'Init failed');
        } catch {
          // ignore
        }
      }
      return;
    }

    // Notify all matched human clients to redirect to /partie/:code
    const matchedMsg: MatchmakerServerMessage = { type: 'matched', code };
    for (const h of allHumans) {
      this.safeSend(h.ws, matchedMsg);
      try {
        h.ws.close(1000, 'Match trouvé');
      } catch {
        // ignore
      }
    }
  }
}
