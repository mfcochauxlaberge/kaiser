import {
  type AIModelSummary,
  type CardAppearance,
  type CompetitorProfile,
  type EloChangeInfo,
  type GameListItem,
  type GameMode,
  type GameReplayData,
  type GameStatus,
  type GlobalStats,
  type LeaderboardEntry,
  type MatchHistoryCompetitorOption,
  type MatchHistoryItem,
  type MatchHistoryPlayer,
  type MatchHistoryResponse,
  type MatchHistorySummary,
  normalizeCardAppearance,
  type ProfileEloPoint,
  type ProfileRecentGame,
  type ReplayRoundRecord,
  type RoundSummary,
  type SeatIndex,
  type SeatInfo,
  type StandoutPlayer,
  type Suit,
  type TeamIndex,
} from '../shared/types';
import {
  createSession,
  deleteSession,
  generateGameCode,
  getAuthenticatedUser,
  getTokenFromRequest,
  hashPassword,
  mapUserRow,
  randomId,
  verifyPassword,
} from './auth';
import type { Env } from './env';
import { TOTAL_QUESTS_COUNT } from '../shared/quests';
import { AI_MODELS, syncAIModelsToD1 } from './models';
import { getQuestLeaderboard, getQuestsPageData } from './quests';

export { GameRoom } from './GameRoom';
export { Matchmaker } from './Matchmaker';

function json(data: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

function makeSessionCookie(token: string, maxAgeSeconds = 60 * 60 * 24 * 30): string {
  return `kaiser_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

const INACTIVE_GAME_TTL_MS = 60 * 60 * 1000; // 1 hour
const INACTIVE_SOLO_PLAYING_TTL_MS = 125 * 60 * 1000; // 125 minutes (covers 120-min solo-human turn limit)

async function cleanupInactiveGames(env: Env): Promise<number> {
  const now = Date.now();
  const defaultCutoff = now - INACTIVE_GAME_TTL_MS;
  const soloPlayingCutoff = now - INACTIVE_SOLO_PLAYING_TTL_MS;
  const { results } = await env.DB.prepare(
    `SELECT id, code FROM games
     WHERE (
       status = 'waiting'
       AND COALESCE(last_activity_at, started_at, created_at) < ?
     ) OR (
       status = 'playing'
       AND COALESCE(last_activity_at, started_at, created_at) < CASE
         WHEN (SELECT COUNT(*) FROM game_players gp WHERE gp.game_id = games.id AND gp.is_bot = 0) = 1
           THEN ?
         ELSE ?
       END
     )`
  )
    .bind(defaultCutoff, soloPlayingCutoff, defaultCutoff)
    .all();

  const stale = (results ?? []) as Array<{ id: string; code: string }>;
  if (stale.length === 0) return 0;

  // Clean up Durable Object state for each expired game
  await Promise.allSettled(
    stale.map(async (g) => {
      const doId = env.GAME_ROOM.idFromName(g.code);
      const stub = env.GAME_ROOM.get(doId);
      await stub.fetch('https://room.internal/cleanup', { method: 'DELETE' });
    })
  );

  // Delete expired games from D1 (cascades game_players, game_rounds, elo_history)
  const stmts = stale.map((g) => env.DB.prepare('DELETE FROM games WHERE id = ?').bind(g.id));
  await env.DB.batch(stmts);
  return stale.length;
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    await cleanupInactiveGames(env);
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/')) {
      const assetRes = await env.ASSETS.fetch(request);
      if (pathname.startsWith('/assets/')) {
        const ct = (assetRes.headers.get('content-type') ?? '').toLowerCase();
        if (ct.includes('text/html')) {
          return new Response('Not Found', {
            status: 404,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Cache-Control': 'no-store',
            },
          });
        }
      }
      if (pathname === '/sw.js') {
        const headers = new Headers(assetRes.headers);
        headers.set('Cache-Control', 'no-cache');
        return new Response(assetRes.body, { status: assetRes.status, headers });
      }
      return assetRes;
    }

    try {
      // ===== AUTH =====
      const createAuthResponder = (minMs = 2000) => {
        const startedAt = Date.now();
        return async (res: Response): Promise<Response> => {
          const remaining = minMs - (Date.now() - startedAt);
          if (remaining > 0) {
            await new Promise((resolve) => setTimeout(resolve, remaining));
          }
          return res;
        };
      };

      if (pathname === '/api/auth/register' && request.method === 'POST') {
        const respond = createAuthResponder();
        const body = (await request.json().catch(() => null)) as {
          username?: string;
          password?: string;
        } | null;

        const username = (body?.username ?? '').trim();
        const password = body?.password ?? '';

        if (username.length < 3 || username.length > 24) {
          return respond(
            json(
              { error: "Le nom d'utilisateur doit contenir entre 3 et 24 caractères." },
              400
            )
          );
        }
        if (!/^[a-zA-Z0-9À-ÿ _-]+$/.test(username)) {
          return respond(
            json(
              { error: "Le nom d'utilisateur contient des caractères non autorisés." },
              400
            )
          );
        }
        if (password.length < 4 || password.length > 100) {
          return respond(
            json({ error: 'Le mot de passe doit contenir au moins 4 caractères.' }, 400)
          );
        }

        const existing = await env.DB.prepare(
          'SELECT id FROM users WHERE username = ? COLLATE NOCASE'
        )
          .bind(username)
          .first();
        if (existing) {
          return respond(json({ error: "Ce nom d'utilisateur est déjà pris." }, 409));
        }

        const userId = randomId(16);
        const { hash, salt } = await hashPassword(password);
        const now = Date.now();

        await env.DB.prepare(
          `INSERT INTO users (id, username, password_hash, password_salt, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
          .bind(userId, username, hash, salt, now)
          .run();

        const token = await createSession(env, userId);
        const userRow = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
          .bind(userId)
          .first();

        return respond(
          json(
            { user: mapUserRow(userRow as Record<string, unknown>), token },
            201,
            { 'Set-Cookie': makeSessionCookie(token) }
          )
        );
      }

      if (pathname === '/api/auth/login' && request.method === 'POST') {
        const respond = createAuthResponder();
        const body = (await request.json().catch(() => null)) as {
          username?: string;
          password?: string;
        } | null;

        const username = (body?.username ?? '').trim();
        const password = body?.password ?? '';

        if (!username || !password) {
          return respond(
            json({ error: "Veuillez saisir votre nom d'utilisateur et mot de passe." }, 400)
          );
        }

        const row = (await env.DB.prepare(
          'SELECT * FROM users WHERE username = ? COLLATE NOCASE'
        )
          .bind(username)
          .first()) as Record<string, unknown> | null;

        if (!row) {
          // Run a dummy PBKDF2 derivation so CPU work matches an existing account
          await hashPassword(password, '00000000000000000000000000000000');
          return respond(json({ error: 'Identifiants invalides.' }, 401));
        }

        const valid = await verifyPassword(
          password,
          String(row.password_hash),
          String(row.password_salt)
        );
        if (!valid) {
          return respond(json({ error: 'Identifiants invalides.' }, 401));
        }

        const token = await createSession(env, String(row.id));
        return respond(
          json(
            { user: mapUserRow(row), token },
            200,
            { 'Set-Cookie': makeSessionCookie(token) }
          )
        );
      }

      if (pathname === '/api/auth/logout' && request.method === 'POST') {
        const token = getTokenFromRequest(request);
        if (token) {
          await deleteSession(env, token);
        }
        return json({ ok: true }, 200, { 'Set-Cookie': makeSessionCookie('', 0) });
      }

      if (pathname === '/api/auth/me' && request.method === 'GET') {
        const user = await getAuthenticatedUser(env, request);
        if (!user) return json({ user: null }, 200);
        return json({ user }, 200);
      }

      // ===== USER PREFERENCES =====
      if (pathname === '/api/preferences' && request.method === 'PATCH') {
        const user = await getAuthenticatedUser(env, request);
        if (!user) {
          return json({ error: 'Connexion requise.' }, 401);
        }
        const body = (await request.json().catch(() => ({}))) as {
          appearance?: string;
          preselectCard?: boolean;
        };
        const appearance: CardAppearance =
          body.appearance !== undefined
            ? normalizeCardAppearance(body.appearance)
            : user.appearance;
        const preselectCard: boolean =
          typeof body.preselectCard === 'boolean' ? body.preselectCard : user.preselectCard;
        await env.DB.prepare('UPDATE users SET appearance = ?, preselect_card = ? WHERE id = ?')
          .bind(appearance, preselectCard ? 1 : 0, user.id)
          .run();
        return json({ user: { ...user, appearance, preselectCard } });
      }

      if (pathname === '/api/preferences/username' && request.method === 'PATCH') {
        const user = await getAuthenticatedUser(env, request);
        if (!user) {
          return json({ error: 'Connexion requise.' }, 401);
        }
        const body = (await request.json().catch(() => null)) as { username?: string } | null;
        const username = (body?.username ?? '').trim();

        if (username.length < 3 || username.length > 24) {
          return json(
            { error: "Le nom d'utilisateur doit contenir entre 3 et 24 caractères." },
            400
          );
        }
        if (!/^[a-zA-Z0-9À-ÿ _-]+$/.test(username)) {
          return json(
            { error: "Le nom d'utilisateur contient des caractères non autorisés." },
            400
          );
        }

        const existing = await env.DB.prepare(
          'SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id != ?'
        )
          .bind(username, user.id)
          .first();
        if (existing) {
          return json({ error: "Ce nom d'utilisateur est déjà pris." }, 409);
        }

        await env.DB.batch([
          env.DB.prepare('UPDATE users SET username = ? WHERE id = ?').bind(username, user.id),
          env.DB.prepare('UPDATE game_players SET username = ? WHERE user_id = ?').bind(
            username,
            user.id
          ),
          env.DB.prepare(
            "UPDATE elo_history SET entity_name = ? WHERE entity_type = 'user' AND entity_id = ?"
          ).bind(username, user.id),
        ]);

        return json({ user: { ...user, username } });
      }

      if (pathname === '/api/preferences/password' && request.method === 'POST') {
        const respond = createAuthResponder();
        const user = await getAuthenticatedUser(env, request);
        if (!user) {
          return respond(json({ error: 'Connexion requise.' }, 401));
        }

        const body = (await request.json().catch(() => null)) as {
          currentPassword?: string;
          newPassword?: string;
        } | null;
        const currentPassword = body?.currentPassword ?? '';
        const newPassword = body?.newPassword ?? '';

        if (!currentPassword || !newPassword) {
          return respond(
            json({ error: 'Veuillez remplir tous les champs de mot de passe.' }, 400)
          );
        }
        if (newPassword.length < 4 || newPassword.length > 100) {
          return respond(
            json({ error: 'Le nouveau mot de passe doit contenir au moins 4 caractères.' }, 400)
          );
        }

        const row = (await env.DB.prepare(
          'SELECT password_hash, password_salt FROM users WHERE id = ?'
        )
          .bind(user.id)
          .first()) as Record<string, unknown> | null;

        if (!row) {
          await hashPassword(currentPassword, '00000000000000000000000000000000');
          return respond(json({ error: 'Compte introuvable.' }, 404));
        }

        const valid = await verifyPassword(
          currentPassword,
          String(row.password_hash),
          String(row.password_salt)
        );
        if (!valid) {
          return respond(json({ error: 'Le mot de passe actuel est incorrect.' }, 401));
        }

        const { hash, salt } = await hashPassword(newPassword);
        const currentToken = getTokenFromRequest(request);
        if (currentToken) {
          await env.DB.batch([
            env.DB.prepare(
              'UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?'
            ).bind(hash, salt, user.id),
            env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').bind(
              user.id,
              currentToken
            ),
          ]);
        } else {
          await env.DB.prepare(
            'UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?'
          )
            .bind(hash, salt, user.id)
            .run();
        }

        return respond(json({ ok: true }));
      }

      // ===== USERS / LEADERBOARD =====
      if (pathname === '/api/users' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT id, username, elo, ranked_played, ranked_won, ranked_lost,
                  games_played, games_won, games_lost, total_points, bids_won, bids_made, created_at
           FROM users
           ORDER BY elo DESC, games_won DESC, total_points DESC, username ASC
           LIMIT 50`
        ).all();
        const users = (results ?? []).map((r) => mapUserRow(r as Record<string, unknown>));
        return json({ users });
      }

      if (pathname === '/api/leaderboard' && request.method === 'GET') {
        await syncAIModelsToD1(env);

        const [{ results: userRows }, { results: aiRows }] = await Promise.all([
          env.DB.prepare(
            `SELECT id, username, elo, ranked_played, ranked_won, ranked_lost
             FROM users
             WHERE ranked_played >= 5
             ORDER BY elo DESC, ranked_won DESC`
          ).all(),
          env.DB.prepare(
            `SELECT id, name, description, elo, games_played, games_won, games_lost
             FROM ai_models
             WHERE games_played >= 5
             ORDER BY elo DESC, games_won DESC`
          ).all(),
        ]);

        const entries: LeaderboardEntry[] = [];
        for (const r of (userRows ?? []) as Array<Record<string, unknown>>) {
          entries.push({
            id: String(r.id),
            name: String(r.username),
            type: 'user',
            elo: Number(r.elo ?? 1200),
            rankedPlayed: Number(r.ranked_played ?? 0),
            rankedWon: Number(r.ranked_won ?? 0),
            rankedLost: Number(r.ranked_lost ?? 0),
          });
        }
        const registeredAiIds = new Set(AI_MODELS.map((m) => m.id));
        for (const r of (aiRows ?? []) as Array<Record<string, unknown>>) {
          const aiId = String(r.id);
          if (!registeredAiIds.has(aiId)) continue;
          entries.push({
            id: aiId,
            name: String(r.name),
            type: 'ai',
            description: String(r.description ?? ''),
            elo: Number(r.elo ?? 1200),
            rankedPlayed: Number(r.games_played ?? 0),
            rankedWon: Number(r.games_won ?? 0),
            rankedLost: Number(r.games_lost ?? 0),
          });
        }

        entries.sort(
          (a, b) => b.elo - a.elo || b.rankedWon - a.rankedWon || a.name.localeCompare(b.name)
        );
        return json({ entries });
      }

      // ===== AI MODELS LIST =====
      if (pathname === '/api/models' && request.method === 'GET') {
        await syncAIModelsToD1(env);
        const registeredIds = new Set(AI_MODELS.map((m) => m.id));
        const { results } = await env.DB.prepare('SELECT id, name, elo FROM ai_models').all();
        const models: AIModelSummary[] = [];
        for (const r of (results ?? []) as Array<Record<string, unknown>>) {
          const id = String(r.id);
          if (!registeredIds.has(id)) continue;
          models.push({
            id,
            name: String(r.name),
            elo: Number(r.elo ?? 1200),
          });
        }
        models.sort((a, b) => b.elo - a.elo || a.name.localeCompare(b.name));
        return json({ models });
      }

      // ===== GLOBAL COMMUNITY STATS =====
      if (pathname === '/api/stats' && request.method === 'GET') {
        const now = Date.now();
        const ts24h = now - 24 * 60 * 60 * 1000;
        const ts7d = now - 7 * 24 * 60 * 60 * 1000;
        const ts30d = now - 30 * 24 * 60 * 60 * 1000;
        const ts12m = now - 365 * 24 * 60 * 60 * 1000;

        const [userCounts, gameCounts, recent7dRows, recent30dRows] = await Promise.all([
          env.DB.prepare(
            `SELECT COUNT(*) AS total_users,
                    SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_30d
             FROM users`
          )
            .bind(ts30d)
            .first() as Promise<{ total_users?: number; new_30d?: number } | null>,
          env.DB.prepare(
            `SELECT COUNT(*) AS total_games,
                    SUM(CASE WHEN COALESCE(finished_at, created_at) >= ? THEN 1 ELSE 0 END) AS games_12m,
                    SUM(CASE WHEN COALESCE(finished_at, created_at) >= ? THEN 1 ELSE 0 END) AS games_30d,
                    SUM(CASE WHEN COALESCE(finished_at, created_at) >= ? THEN 1 ELSE 0 END) AS games_24h
             FROM games
             WHERE status = 'finished' AND mode != 'practice'`
          )
            .bind(ts12m, ts30d, ts24h)
            .first() as Promise<{
            total_games?: number;
            games_12m?: number;
            games_30d?: number;
            games_24h?: number;
          } | null>,
          env.DB.prepare(
            `SELECT eh.entity_id AS user_id, u.username, u.elo,
                    COUNT(*) AS played,
                    SUM(CASE WHEN (eh.seat % 2) = g.winning_team THEN 1 ELSE 0 END) AS won,
                    SUM(eh.delta) AS elo_delta
             FROM elo_history eh
             JOIN users u ON u.id = eh.entity_id
             JOIN games g ON g.id = eh.game_id
             WHERE eh.entity_type = 'user' AND COALESCE(g.finished_at, eh.created_at) >= ?
             GROUP BY eh.entity_id`
          )
            .bind(ts7d)
            .all(),
          env.DB.prepare(
            `SELECT eh.entity_id AS user_id, u.username, u.elo,
                    COUNT(*) AS played,
                    SUM(CASE WHEN (eh.seat % 2) = g.winning_team THEN 1 ELSE 0 END) AS won,
                    SUM(eh.delta) AS elo_delta
             FROM elo_history eh
             JOIN users u ON u.id = eh.entity_id
             JOIN games g ON g.id = eh.game_id
             WHERE eh.entity_type = 'user' AND COALESCE(g.finished_at, eh.created_at) >= ?
             GROUP BY eh.entity_id`
          )
            .bind(ts30d)
            .all(),
        ]);

        const rows7d = (recent7dRows.results ?? []) as Array<Record<string, unknown>>;
        const rows30d = (recent30dRows.results ?? []) as Array<Record<string, unknown>>;
        const use7d = rows7d.length >= 3;
        const chosenRows = use7d ? rows7d : rows30d;
        const standoutWindowDays = use7d ? 7 : 30;

        const standoutPlayers: StandoutPlayer[] = chosenRows
          .map((r) => {
            const played = Number(r.played ?? 0);
            const won = Number(r.won ?? 0);
            const lost = Math.max(0, played - won);
            const eloDelta = Number(r.elo_delta ?? 0);
            const score = eloDelta + won * 6 + Math.min(played, 10) * 1.5;
            return {
              id: String(r.user_id),
              name: String(r.username),
              elo: Number(r.elo ?? 1200),
              recentPlayed: played,
              recentWon: won,
              recentLost: lost,
              recentEloDelta: eloDelta,
              _score: score,
            };
          })
          .sort((a, b) => b._score - a._score || b.elo - a.elo)
          .slice(0, 3)
          .map(({ _score: _unused, ...p }) => p);

        const stats: GlobalStats = {
          totalUsers: Number(userCounts?.total_users ?? 0),
          newUsers30d: Number(userCounts?.new_30d ?? 0),
          gamesTotal: Number(gameCounts?.total_games ?? 0),
          games12m: Number(gameCounts?.games_12m ?? 0),
          games30d: Number(gameCounts?.games_30d ?? 0),
          games24h: Number(gameCounts?.games_24h ?? 0),
          standoutWindowDays,
          standoutPlayers,
        };

        return json({ stats });
      }

      // ===== COMPETITOR PROFILE (USER OR AI) =====
      const profileMatch = pathname.match(/^\/api\/profile\/(user|ai)\/([^/]+)$/);
      if (profileMatch && request.method === 'GET') {
        const entityType = profileMatch[1] as 'user' | 'ai';
        const entityId = decodeURIComponent(profileMatch[2]);
        await syncAIModelsToD1(env);

        let name = '';
        let description: string | undefined;
        let elo = 1200;
        let rankedPlayed = 0;
        let rankedWon = 0;
        let rankedLost = 0;
        let bidsWon: number | undefined;
        let bidsMade: number | undefined;
        let createdAt = Date.now();

        if (entityType === 'user') {
          const row = (await env.DB.prepare(
            `SELECT id, username, elo, ranked_played, ranked_won, ranked_lost, bids_won, bids_made, created_at
             FROM users WHERE id = ?`
          )
            .bind(entityId)
            .first()) as Record<string, unknown> | null;
          if (!row) return json({ error: 'Joueur introuvable.' }, 404);
          name = String(row.username);
          elo = Number(row.elo ?? 1200);
          rankedPlayed = Number(row.ranked_played ?? 0);
          rankedWon = Number(row.ranked_won ?? 0);
          rankedLost = Number(row.ranked_lost ?? 0);
          bidsWon = Number(row.bids_won ?? 0);
          bidsMade = Number(row.bids_made ?? 0);
          createdAt = Number(row.created_at ?? Date.now());
        } else {
          const registeredIds = new Set(AI_MODELS.map((m) => m.id));
          if (!registeredIds.has(entityId)) {
            return json({ error: 'IA introuvable.' }, 404);
          }
          const row = (await env.DB.prepare(
            `SELECT id, name, description, elo, games_played, games_won, games_lost, created_at
             FROM ai_models WHERE id = ?`
          )
            .bind(entityId)
            .first()) as Record<string, unknown> | null;
          if (!row) return json({ error: 'IA introuvable.' }, 404);
          name = String(row.name);
          description = String(row.description ?? '');
          elo = Number(row.elo ?? 1200);
          rankedPlayed = Number(row.games_played ?? 0);
          rankedWon = Number(row.games_won ?? 0);
          rankedLost = Number(row.games_lost ?? 0);
          createdAt = Number(row.created_at ?? Date.now());
        }

        // Compute current leaderboard rank (only if >= 5 games)
        let rank: number | null = null;
        if (rankedPlayed >= 5) {
          const [{ results: uRows }, { results: aRows }] = await Promise.all([
            env.DB.prepare(
              `SELECT id, username AS name, elo, ranked_won FROM users WHERE ranked_played >= 5`
            ).all(),
            env.DB.prepare(
              `SELECT id, name, elo, games_won AS ranked_won FROM ai_models WHERE games_played >= 5`
            ).all(),
          ]);
          const regAiIds = new Set(AI_MODELS.map((m) => m.id));
          const allRanked: Array<{ key: string; elo: number; won: number; name: string }> = [];
          for (const r of (uRows ?? []) as Array<Record<string, unknown>>) {
            allRanked.push({
              key: `user:${String(r.id)}`,
              elo: Number(r.elo ?? 1200),
              won: Number(r.ranked_won ?? 0),
              name: String(r.name),
            });
          }
          for (const r of (aRows ?? []) as Array<Record<string, unknown>>) {
            const aid = String(r.id);
            if (!regAiIds.has(aid)) continue;
            allRanked.push({
              key: `ai:${aid}`,
              elo: Number(r.elo ?? 1200),
              won: Number(r.ranked_won ?? 0),
              name: String(r.name),
            });
          }
          allRanked.sort((a, b) => b.elo - a.elo || b.won - a.won || a.name.localeCompare(b.name));
          const idx = allRanked.findIndex((x) => x.key === `${entityType}:${entityId}`);
          if (idx >= 0) rank = idx + 1;
        }

        // Fetch full Elo history for the last 365 days (plus all-time peak/low)
        const oneYearAgo = Date.now() - 365 * 24 * 60 * 60 * 1000;
        const { results: histRows } = await env.DB.prepare(
          `SELECT eh.game_id, eh.seat, eh.elo_before, eh.elo_after, eh.delta, eh.created_at,
                  g.code AS game_code, g.winning_team, g.team0_score, g.team1_score, g.finished_at,
                  CASE WHEN g.replay_json IS NOT NULL THEN 1 ELSE 0 END AS has_replay
           FROM elo_history eh
           JOIN games g ON g.id = eh.game_id
           WHERE eh.entity_type = ? AND eh.entity_id = ?
           ORDER BY eh.created_at ASC, eh.id ASC`
        )
          .bind(entityType, entityId)
          .all();

        let peakElo = elo;
        let lowElo = elo;
        const eloHistory: ProfileEloPoint[] = [];
        const allRows = (histRows ?? []) as Array<Record<string, unknown>>;

        for (const r of allRows) {
          const eBefore = Number(r.elo_before ?? 1200);
          const eAfter = Number(r.elo_after ?? 1200);
          const seat = Number(r.seat ?? 0);
          const team = seat % 2;
          const winningTeam = Number(r.winning_team ?? -1);
          const won = team === winningTeam;
          const ts = Number(r.finished_at ?? r.created_at ?? Date.now());

          peakElo = Math.max(peakElo, eBefore, eAfter);
          lowElo = Math.min(lowElo, eBefore, eAfter);

          if (ts >= oneYearAgo) {
            eloHistory.push({
              gameId: String(r.game_id),
              gameCode: String(r.game_code ?? ''),
              eloBefore: eBefore,
              eloAfter: eAfter,
              delta: Number(r.delta ?? 0),
              createdAt: ts,
              won,
            });
          }
        }

        // Compute current win/loss streak from most recent matches
        let currentStreak: { type: 'win' | 'loss'; count: number } | null = null;
        for (let i = allRows.length - 1; i >= 0; i--) {
          const r = allRows[i];
          const won = Number(r.seat ?? 0) % 2 === Number(r.winning_team ?? -1);
          const kind: 'win' | 'loss' = won ? 'win' : 'loss';
          if (!currentStreak) {
            currentStreak = { type: kind, count: 1 };
          } else if (currentStreak.type === kind) {
            currentStreak.count += 1;
          } else {
            break;
          }
        }

        // Fetch players for the last 15 games to build recentGames list
        const recentRows = [...allRows].reverse().slice(0, 15);
        const recentGames: ProfileRecentGame[] = [];
        if (recentRows.length > 0) {
          const gameIds = recentRows.map((r) => String(r.game_id));
          const placeholders = gameIds.map(() => '?').join(',');
          const { results: gpRows } = await env.DB.prepare(
            `SELECT game_id, seat, username, team FROM game_players WHERE game_id IN (${placeholders}) ORDER BY seat ASC`
          )
            .bind(...gameIds)
            .all();

          const gpByGame = new Map<string, Array<{ seat: number; username: string; team: number }>>();
          for (const p of (gpRows ?? []) as Array<Record<string, unknown>>) {
            const gid = String(p.game_id);
            const list = gpByGame.get(gid) ?? [];
            list.push({
              seat: Number(p.seat),
              username: String(p.username),
              team: Number(p.team),
            });
            gpByGame.set(gid, list);
          }

          for (const r of recentRows) {
            const gid = String(r.game_id);
            const seat = Number(r.seat ?? 0);
            const myTeam = seat % 2;
            const won = myTeam === Number(r.winning_team ?? -1);
            const t0 = Number(r.team0_score ?? 0);
            const t1 = Number(r.team1_score ?? 0);
            const players = gpByGame.get(gid) ?? [];
            const partner = players.find((p) => p.team === myTeam && p.seat !== seat);
            const opponents = players.filter((p) => p.team !== myTeam);

            recentGames.push({
              gameId: gid,
              code: String(r.game_code ?? ''),
              won,
              myTeamScore: myTeam === 0 ? t0 : t1,
              oppTeamScore: myTeam === 0 ? t1 : t0,
              delta: Number(r.delta ?? 0),
              eloAfter: Number(r.elo_after ?? 1200),
              finishedAt: Number(r.finished_at ?? r.created_at ?? Date.now()),
              partnerName: partner?.username ?? 'Partenaire',
              opponentNames: opponents.map((o) => o.username),
              hasReplay: Number(r.has_replay ?? 0) === 1,
            });
          }
        }

        // Compute bidding stats (average bid, bids won, bids succeeded) from game_rounds for both humans & AIs
        const bidRow = (await env.DB.prepare(
          entityType === 'user'
            ? `SELECT COUNT(*) AS bids_won, SUM(gr.bid_succeeded) AS bids_made, AVG(gr.bid_amount) AS avg_bid
               FROM game_rounds gr
               JOIN game_players gp ON gp.game_id = gr.game_id AND gp.seat = gr.bidder_seat
               WHERE gp.user_id = ?`
            : `SELECT COUNT(*) AS bids_won, SUM(gr.bid_succeeded) AS bids_made, AVG(gr.bid_amount) AS avg_bid
               FROM game_rounds gr
               JOIN game_players gp ON gp.game_id = gr.game_id AND gp.seat = gr.bidder_seat
               WHERE gp.model_id = ?`
        )
          .bind(entityId)
          .first()) as { bids_won?: number; bids_made?: number; avg_bid?: number | null } | null;

        const roundBidsWon = Number(bidRow?.bids_won ?? 0);
        const roundBidsMade = Number(bidRow?.bids_made ?? 0);
        const avgBid =
          roundBidsWon > 0 && bidRow?.avg_bid !== null && bidRow?.avg_bid !== undefined
            ? Math.round(Number(bidRow.avg_bid) * 100) / 100
            : null;

        const questCountRow = (await env.DB.prepare(
          'SELECT COUNT(*) AS cnt FROM entity_quests WHERE entity_type = ? AND entity_id = ?'
        )
          .bind(entityType, entityId)
          .first()
          .catch(() => null)) as { cnt?: number } | null;

        const profile: CompetitorProfile = {
          id: entityId,
          type: entityType,
          name,
          description,
          elo,
          peakElo,
          lowElo,
          rank,
          rankedPlayed,
          rankedWon,
          rankedLost,
          bidsWon: roundBidsWon > 0 ? roundBidsWon : bidsWon,
          bidsMade: roundBidsWon > 0 ? roundBidsMade : bidsMade,
          avgBid,
          currentStreak,
          questsCompleted: Number(questCountRow?.cnt ?? 0),
          questsTotal: TOTAL_QUESTS_COUNT,
          createdAt,
          eloHistory,
          recentGames,
        };

        return json({ profile });
      }

      // ===== QUESTS =====
      if (pathname === '/api/quests-leaderboard' && request.method === 'GET') {
        const entries = await getQuestLeaderboard(env);
        return json({ entries });
      }

      const questsMatch = pathname.match(/^\/api\/quests\/(user|ai)\/([^/]+)$/);
      if (questsMatch && request.method === 'GET') {
        const entityType = questsMatch[1] as 'user' | 'ai';
        const entityId = decodeURIComponent(questsMatch[2]);
        const data = await getQuestsPageData(env, entityType, entityId);
        if (!data) {
          return json({ error: 'Joueur introuvable.' }, 404);
        }
        return json({ data });
      }

      // ===== COMPETITIVE MATCHMAKING WS =====
      if (pathname === '/api/matchmaking/ws') {
        const user = await getAuthenticatedUser(env, request);
        if (!user) {
          return json({ error: 'Connexion requise pour le mode compétition.' }, 401);
        }
        const doId = env.MATCHMAKER.idFromName('global');
        const stub = env.MATCHMAKER.get(doId);
        const headers = new Headers(request.headers);
        headers.set('X-User-Id', user.id);
        headers.set('X-Username', user.username);
        headers.set('X-User-Elo', String(user.elo));
        return stub.fetch(new Request(request, { headers }));
      }

      // ===== UNIFIED CODE RESOLVER (TEAM OR SALON) =====
      const resolveMatch = pathname.match(/^\/api\/resolve-code\/([A-Za-z0-9]+)$/);
      if (resolveMatch && request.method === 'GET') {
        const code = resolveMatch[1].toUpperCase();
        const mmStub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global'));
        const partyRes = await mmStub.fetch(`https://matchmaker.internal/check-party/${code}`);
        if (partyRes.ok) {
          const partyData = (await partyRes.json()) as { exists?: boolean };
          if (partyData.exists) {
            return json({ kind: 'party', code });
          }
        }
        const gameRow = await env.DB.prepare(
          "SELECT code FROM games WHERE code = ? AND mode != 'practice'"
        )
          .bind(code)
          .first();
        if (gameRow) {
          return json({ kind: 'game', code: String(gameRow.code) });
        }
        return json({ error: 'Aucun salon ou équipe trouvé avec ce code.' }, 404);
      }

      // ===== QUICK PLAY (INSTANT START WITH AI) =====
      if (pathname === '/api/games/quick' && request.method === 'POST') {
        const user = await getAuthenticatedUser(env, request);
        if (!user) {
          return json({ error: 'Vous devez être connecté pour jouer.' }, 401);
        }

        const body = (await request.json().catch(() => ({}))) as { partyCode?: string };
        const partyCode = body.partyCode?.trim().toUpperCase() || null;

        let partner: { userId: string; username: string; elo: number } | null = null;
        if (partyCode) {
          const mmStub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global'));
          const partyRes = await mmStub.fetch(`https://matchmaker.internal/check-party/${partyCode}`);
          if (partyRes.ok) {
            const partyData = (await partyRes.json()) as {
              members?: Array<{ userId: string; username: string; elo: number }>;
            };
            const other = (partyData.members ?? []).find((m) => m.userId !== user.id);
            if (other) {
              partner = {
                userId: other.userId,
                username: other.username,
                elo: other.elo,
              };
            }
          }
        }

        await syncAIModelsToD1(env);
        const registeredIds = new Set(AI_MODELS.map((m) => m.id));
        const { results: aiRows } = await env.DB.prepare('SELECT id, name, elo FROM ai_models').all();
        const eloById = new Map<string, number>();
        for (const r of (aiRows ?? []) as Array<Record<string, unknown>>) {
          eloById.set(String(r.id), Number(r.elo ?? 1200));
        }

        const targetElo = partner ? (user.elo + partner.elo) / 2 : user.elo;
        const shuffleArr = <T,>(items: T[]): T[] => {
          const arr = [...items];
          for (let i = arr.length - 1; i > 0; i--) {
            const r = new Uint32Array(1);
            crypto.getRandomValues(r);
            const j = r[0] % (i + 1);
            [arr[i], arr[j]] = [arr[j], arr[i]];
          }
          return arr;
        };

        const allAis = shuffleArr(
          AI_MODELS.filter((m) => registeredIds.has(m.id)).map((m) => ({
            id: m.id,
            name: m.name,
            elo: eloById.get(m.id) ?? 1200,
          }))
        );

        type SeatSpec = {
          userId: string | null;
          username: string;
          isBot: boolean;
          modelId: string | null;
          elo: number;
        };

        const toAiSpec = (m: { id: string; name: string; elo: number }): SeatSpec => ({
          userId: null,
          username: m.name,
          isBot: true,
          modelId: m.id,
          elo: m.elo,
        });

        const humanSpec: SeatSpec = {
          userId: user.id,
          username: user.username,
          isBot: false,
          modelId: null,
          elo: user.elo,
        };

        let orderedSeats: SeatSpec[];
        if (partner) {
          const partnerSpec: SeatSpec = {
            userId: partner.userId,
            username: partner.username,
            isBot: false,
            modelId: null,
            elo: partner.elo,
          };
          const opponents = [...allAis]
            .sort((a, b) => Math.abs(a.elo - targetElo) - Math.abs(b.elo - targetElo))
            .slice(0, 2)
            .map(toAiSpec);
          orderedSeats = [humanSpec, opponents[0], partnerSpec, opponents[1]];
        } else {
          // Always pair the solo human player with the highest-Elo AI
          const bestAi = [...allAis].sort((a, b) => b.elo - a.elo)[0];
          const teamTargetElo = (user.elo + bestAi.elo) / 2;
          const opponents = allAis
            .filter((m) => m.id !== bestAi.id)
            .sort((a, b) => Math.abs(a.elo - teamTargetElo) - Math.abs(b.elo - teamTargetElo))
            .slice(0, 2)
            .map(toAiSpec);
          orderedSeats = [humanSpec, opponents[0], toAiSpec(bestAi), opponents[1]];
        }

        const gameId = randomId(16);
        let code = generateGameCode();
        for (let attempt = 0; attempt < 5; attempt++) {
          const exists = await env.DB.prepare('SELECT id FROM games WHERE code = ?')
            .bind(code)
            .first();
          if (!exists) break;
          code = generateGameCode();
        }

        const now = Date.now();
        const gameAppearance: CardAppearance = normalizeCardAppearance(user.appearance);
        await env.DB.prepare(
          `INSERT INTO games (id, code, mode, status, is_private, appearance, host_user_id, created_at, started_at, last_activity_at)
           VALUES (?, ?, 'competitive', 'playing', 1, ?, ?, ?, ?, ?)`
        )
          .bind(gameId, code, gameAppearance, user.id, now, now, now)
          .run();

        const doId = env.GAME_ROOM.idFromName(code);
        const stub = env.GAME_ROOM.get(doId);
        const initRes = await stub.fetch('https://room.internal/init-competitive', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gameId,
            code,
            hostUserId: user.id,
            hostUsername: user.username,
            appearance: gameAppearance,
            premadeTeams: [Boolean(partner), false],
            seats: orderedSeats.map((s, idx) => ({
              seat: idx as SeatIndex,
              ...s,
            })),
          }),
        });
        if (!initRes.ok) {
          return json({ error: 'Impossible de démarrer la partie rapide.' }, 500);
        }

        if (partyCode && partner) {
          const mmStub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global'));
          await mmStub.fetch('https://matchmaker.internal/notify-party-matched', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ partyCode, gameCode: code }),
          });
        }

        return json({ id: gameId, code }, 201);
      }

      // ===== PRACTICE MODE (RANDOM AIs, NO ELO, CANCELLABLE, NO INVITES) =====
      if (pathname === '/api/games/practice' && request.method === 'POST') {
        const user = await getAuthenticatedUser(env, request);
        if (!user) {
          return json({ error: 'Vous devez être connecté pour jouer.' }, 401);
        }

        const body = (await request.json().catch(() => ({}))) as { partyCode?: string };
        const partyCode = body.partyCode?.trim().toUpperCase() || null;

        let partner: { userId: string; username: string; elo: number } | null = null;
        if (partyCode) {
          const mmStub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global'));
          const partyRes = await mmStub.fetch(`https://matchmaker.internal/check-party/${partyCode}`);
          if (partyRes.ok) {
            const partyData = (await partyRes.json()) as {
              members?: Array<{ userId: string; username: string; elo: number }>;
            };
            const other = (partyData.members ?? []).find((m) => m.userId !== user.id);
            if (other) {
              partner = {
                userId: other.userId,
                username: other.username,
                elo: other.elo,
              };
            }
          }
        }

        await syncAIModelsToD1(env);
        const registeredIds = new Set(AI_MODELS.map((m) => m.id));
        const { results: aiRows } = await env.DB.prepare('SELECT id, name, elo FROM ai_models').all();
        const eloById = new Map<string, number>();
        for (const r of (aiRows ?? []) as Array<Record<string, unknown>>) {
          eloById.set(String(r.id), Number(r.elo ?? 1200));
        }

        // Purely random selection of distinct AI models (no Elo filtering)
        const shuffledAis = [...AI_MODELS.filter((m) => registeredIds.has(m.id))];
        for (let i = shuffledAis.length - 1; i > 0; i--) {
          const r = new Uint32Array(1);
          crypto.getRandomValues(r);
          const j = r[0] % (i + 1);
          [shuffledAis[i], shuffledAis[j]] = [shuffledAis[j], shuffledAis[i]];
        }

        const aiNeeded = partner ? 2 : 3;
        const chosenAis = shuffledAis.slice(0, aiNeeded);

        type SeatSpec = {
          userId: string | null;
          username: string;
          isBot: boolean;
          modelId: string | null;
          elo: number;
        };

        const humanSpec: SeatSpec = {
          userId: user.id,
          username: user.username,
          isBot: false,
          modelId: null,
          elo: user.elo,
        };
        const aiSpecs: SeatSpec[] = chosenAis.map((m) => ({
          userId: null,
          username: m.name,
          isBot: true,
          modelId: m.id,
          elo: eloById.get(m.id) ?? 1200,
        }));

        const orderedSeats: SeatSpec[] = partner
          ? [
              humanSpec,
              aiSpecs[0],
              {
                userId: partner.userId,
                username: partner.username,
                isBot: false,
                modelId: null,
                elo: partner.elo,
              },
              aiSpecs[1],
            ]
          : [humanSpec, aiSpecs[0], aiSpecs[1], aiSpecs[2]];

        const gameId = randomId(16);
        let code = generateGameCode();
        for (let attempt = 0; attempt < 5; attempt++) {
          const exists = await env.DB.prepare('SELECT id FROM games WHERE code = ?')
            .bind(code)
            .first();
          if (!exists) break;
          code = generateGameCode();
        }

        const now = Date.now();
        const gameAppearance: CardAppearance = normalizeCardAppearance(user.appearance);
        await env.DB.prepare(
          `INSERT INTO games (id, code, mode, status, is_private, appearance, host_user_id, created_at, started_at, last_activity_at)
           VALUES (?, ?, 'practice', 'playing', 1, ?, ?, ?, ?, ?)`
        )
          .bind(gameId, code, gameAppearance, user.id, now, now, now)
          .run();

        const doId = env.GAME_ROOM.idFromName(code);
        const stub = env.GAME_ROOM.get(doId);
        const initRes = await stub.fetch('https://room.internal/init-competitive', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gameId,
            code,
            mode: 'practice',
            hostUserId: user.id,
            hostUsername: user.username,
            appearance: gameAppearance,
            premadeTeams: [Boolean(partner), false],
            seats: orderedSeats.map((s, idx) => ({
              seat: idx as SeatIndex,
              ...s,
            })),
          }),
        });
        if (!initRes.ok) {
          return json({ error: 'Impossible de démarrer la partie pratique.' }, 500);
        }

        if (partyCode && partner) {
          const mmStub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global'));
          await mmStub.fetch('https://matchmaker.internal/notify-party-matched', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ partyCode, gameCode: code }),
          });
        }

        return json({ id: gameId, code }, 201);
      }

      // ===== GAMES =====
      if (pathname === '/api/games' && request.method === 'POST') {
        const user = await getAuthenticatedUser(env, request);
        if (!user) {
          return json({ error: 'Vous devez être connecté pour créer une partie.' }, 401);
        }

        const body = (await request.json().catch(() => ({}))) as { partyCode?: string };
        const partyCode = body.partyCode?.trim().toUpperCase() || null;

        let partner: { userId: string; username: string; elo: number; partyId: string } | undefined;
        if (partyCode) {
          const mmStub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global'));
          const partyRes = await mmStub.fetch(`https://matchmaker.internal/check-party/${partyCode}`);
          if (partyRes.ok) {
            const partyData = (await partyRes.json()) as {
              exists?: boolean;
              members?: Array<{ userId: string; username: string; elo: number }>;
            };
            const other = (partyData.members ?? []).find((m) => m.userId !== user.id);
            if (other) {
              partner = {
                userId: other.userId,
                username: other.username,
                elo: other.elo,
                partyId: partyCode,
              };
            }
          }
        }

        const gameId = randomId(16);
        let code = generateGameCode();
        // Ensure unique code
        for (let attempt = 0; attempt < 5; attempt++) {
          const exists = await env.DB.prepare('SELECT id FROM games WHERE code = ?')
            .bind(code)
            .first();
          if (!exists) break;
          code = generateGameCode();
        }

        const now = Date.now();
        const gameAppearance: CardAppearance = normalizeCardAppearance(user.appearance);
        await env.DB.prepare(
          `INSERT INTO games (id, code, mode, status, is_private, appearance, host_user_id, created_at, last_activity_at)
           VALUES (?, ?, 'competitive', 'waiting', 1, ?, ?, ?, ?)`
        )
          .bind(gameId, code, gameAppearance, user.id, now, now)
          .run();

        // Initialize Durable Object room (private by default, competitive Elo, host's appearance)
        const doId = env.GAME_ROOM.idFromName(code);
        const stub = env.GAME_ROOM.get(doId);
        const initRes = await stub.fetch('https://room.internal/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gameId,
            code,
            hostUserId: user.id,
            hostUsername: user.username,
            hostElo: user.elo,
            appearance: gameAppearance,
            partner,
          }),
        });
        if (!initRes.ok) {
          return json({ error: 'Impossible de créer le salon de jeu.' }, 500);
        }

        // Bring partner along automatically if creating as a duo!
        if (partyCode && partner) {
          const mmStub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global'));
          await mmStub.fetch('https://matchmaker.internal/notify-party-matched', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ partyCode, gameCode: code }),
          });
        }

        return json({ id: gameId, code }, 201);
      }

      // Join an existing salon with your current team (duo)
      const joinPartyMatch = pathname.match(/^\/api\/games\/([A-Za-z0-9]+)\/join-party$/);
      if (joinPartyMatch && request.method === 'POST') {
        const user = await getAuthenticatedUser(env, request);
        if (!user) {
          return json({ error: 'Connexion requise.' }, 401);
        }
        const gameCode = joinPartyMatch[1].toUpperCase();
        const body = (await request.json().catch(() => ({}))) as { partyCode?: string };
        const partyCode = body.partyCode?.trim().toUpperCase();
        if (!partyCode) {
          return json({ error: 'Code équipe manquant.' }, 400);
        }

        const mmStub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global'));
        const partyRes = await mmStub.fetch(`https://matchmaker.internal/check-party/${partyCode}`);
        const partyData = (await partyRes.json().catch(() => ({}))) as {
          members?: Array<{ userId: string; username: string; elo: number }>;
        };
        const members = partyData.members ?? [];
        if (members.length < 2) {
          return json({ ok: true, code: gameCode });
        }

        const doId = env.GAME_ROOM.idFromName(gameCode);
        const stub = env.GAME_ROOM.get(doId);
        const assignRes = await stub.fetch('https://room.internal/assign-waiting', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            partyId: partyCode,
            allowPrivate: true,
            players: members,
          }),
        });
        if (!assignRes.ok) {
          const errData = (await assignRes.json().catch(() => ({}))) as { error?: string };
          return json(
            { error: errData.error ?? 'Impossible de rejoindre ce salon en équipe.' },
            assignRes.status
          );
        }

        await mmStub.fetch('https://matchmaker.internal/notify-party-matched', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ partyCode, gameCode }),
        });
        return json({ ok: true, code: gameCode });
      }

      if (pathname === '/api/games' && request.method === 'GET') {
        await cleanupInactiveGames(env);
        const statusFilter = url.searchParams.get('status'); // 'active' | 'finished' | null
        let query = `
          SELECT g.id, g.code, g.mode, g.status, g.is_private, g.host_user_id,
                 g.winning_team, g.team0_score, g.team1_score, g.rounds_played,
                 g.created_at, g.started_at, g.finished_at,
                 CASE WHEN g.replay_json IS NOT NULL THEN 1 ELSE 0 END AS has_replay,
                 u.username AS host_username
          FROM games g
          JOIN users u ON u.id = g.host_user_id
        `;
        if (statusFilter === 'active') {
          query += " WHERE g.status IN ('waiting', 'playing') AND g.mode != 'practice'";
        } else if (statusFilter === 'finished') {
          query += " WHERE g.status = 'finished' AND g.mode != 'practice'";
        } else {
          query += " WHERE g.mode != 'practice'";
        }
        query += ' ORDER BY g.created_at DESC LIMIT 40';

        const { results: gameRows } = await env.DB.prepare(query).all();
        const games: GameListItem[] = [];

        if (gameRows && gameRows.length > 0) {
          const ids = gameRows.map((g) => String((g as Record<string, unknown>).id));
          const placeholders = ids.map(() => '?').join(',');
          const { results: playerRows } = await env.DB.prepare(
            `SELECT * FROM game_players WHERE game_id IN (${placeholders}) ORDER BY seat ASC`
          )
            .bind(...ids)
            .all();

          const playersByGame = new Map<string, GameListItem['players']>();
          for (const p of (playerRows ?? []) as Array<Record<string, unknown>>) {
            const gid = String(p.game_id);
            const list = playersByGame.get(gid) ?? [];
            list.push({
              seat: Number(p.seat) as SeatIndex,
              username: String(p.username),
              isBot: Number(p.is_bot) === 1,
              botLevel: (p.bot_level as string | null) ?? null,
              team: Number(p.team) as TeamIndex,
            });
            playersByGame.set(gid, list);
          }

          for (const g of gameRows as Array<Record<string, unknown>>) {
            const gid = String(g.id);
            const gMode = String(g.mode ?? 'competitive') as GameMode;
            const gStatus = String(g.status) as GameStatus;
            const rawPlayers = playersByGame.get(gid) ?? [];
            games.push({
              id: gid,
              code: String(g.code),
              mode: gMode,
              status: gStatus,
              isPrivate: Number(g.is_private ?? 1) === 1,
              hostUsername: String(g.host_username),
              team0Score: Number(g.team0_score ?? 0),
              team1Score: Number(g.team1_score ?? 0),
              roundsPlayed: Number(g.rounds_played ?? 0),
              winningTeam:
                g.winning_team === null || g.winning_team === undefined
                  ? null
                  : (Number(g.winning_team) as TeamIndex),
              createdAt: Number(g.created_at),
              startedAt: g.started_at ? Number(g.started_at) : null,
              finishedAt: g.finished_at ? Number(g.finished_at) : null,
              hasReplay: Number(g.has_replay ?? 0) === 1,
              players: rawPlayers,
            });
          }
        }

        return json({ games });
      }

      // ===== FULL MATCH HISTORY (PAGINATED, FILTERABLE, SORTABLE) =====
      if (pathname === '/api/history' && request.method === 'GET') {
        const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
        const rawPageSize = Number.parseInt(url.searchParams.get('pageSize') ?? '20', 10) || 20;
        const pageSize = Math.min(100, Math.max(5, rawPageSize));
        const q = (url.searchParams.get('q') ?? '').trim();
        const playerTypeRaw = url.searchParams.get('playerType');
        const playerType: 'user' | 'ai' | null =
          playerTypeRaw === 'user' || playerTypeRaw === 'ai' ? playerTypeRaw : null;
        const playerId = (url.searchParams.get('playerId') ?? '').trim() || null;
        const resultFilter = url.searchParams.get('result') ?? 'all';
        const composition = url.searchParams.get('composition') ?? 'all';
        const period = url.searchParams.get('period') ?? 'all';
        const forfeit = url.searchParams.get('forfeit') ?? 'all';
        const sort = url.searchParams.get('sort') ?? 'date_desc';
        const minMarginRaw = url.searchParams.get('minMargin');
        const maxMarginRaw = url.searchParams.get('maxMargin');
        const minMargin =
          minMarginRaw !== null && minMarginRaw !== '' && Number.isFinite(Number(minMarginRaw))
            ? Number(minMarginRaw)
            : null;
        const maxMargin =
          maxMarginRaw !== null && maxMarginRaw !== '' && Number.isFinite(Number(maxMarginRaw))
            ? Number(maxMarginRaw)
            : null;

        const whereParts: string[] = ["g.status = 'finished'", "g.mode != 'practice'"];
        const params: unknown[] = [];

        if (q) {
          const codeLike = `%${q.toUpperCase()}%`;
          const nameLike = `%${q.toLowerCase()}%`;
          whereParts.push(
            '(UPPER(g.code) LIKE ? OR EXISTS (SELECT 1 FROM game_players gp WHERE gp.game_id = g.id AND LOWER(gp.username) LIKE ?))'
          );
          params.push(codeLike, nameLike);
        }

        const hasPlayerFilter = Boolean(playerType && playerId);
        if (hasPlayerFilter) {
          let resultCond = '';
          if (resultFilter === 'win') {
            resultCond = ' AND (eh.seat % 2) = g.winning_team';
          } else if (resultFilter === 'loss') {
            resultCond = ' AND g.winning_team IS NOT NULL AND (eh.seat % 2) != g.winning_team';
          }
          whereParts.push(
            `EXISTS (SELECT 1 FROM elo_history eh WHERE eh.game_id = g.id AND eh.entity_type = ? AND eh.entity_id = ?${resultCond})`
          );
          params.push(playerType, playerId);
        }

        if (composition === 'with_humans') {
          whereParts.push('EXISTS (SELECT 1 FROM game_players gp WHERE gp.game_id = g.id AND gp.is_bot = 0)');
        } else if (composition === 'humans_only') {
          whereParts.push('NOT EXISTS (SELECT 1 FROM game_players gp WHERE gp.game_id = g.id AND gp.is_bot = 1)');
        } else if (composition === 'ai_only') {
          whereParts.push('NOT EXISTS (SELECT 1 FROM game_players gp WHERE gp.game_id = g.id AND gp.is_bot = 0)');
        }

        const nowMs = Date.now();
        const periodDurations: Record<string, number> = {
          '24h': 24 * 60 * 60 * 1000,
          '7d': 7 * 24 * 60 * 60 * 1000,
          '30d': 30 * 24 * 60 * 60 * 1000,
          '365d': 365 * 24 * 60 * 60 * 1000,
        };
        if (period in periodDurations) {
          whereParts.push('COALESCE(g.finished_at, g.created_at) >= ?');
          params.push(nowMs - periodDurations[period]);
        }

        if (forfeit === 'exclude') {
          whereParts.push('g.forfeit_team IS NULL');
        } else if (forfeit === 'only') {
          whereParts.push('g.forfeit_team IS NOT NULL');
        }

        if (minMargin !== null) {
          whereParts.push('ABS(g.team0_score - g.team1_score) >= ?');
          params.push(minMargin);
        }
        if (maxMargin !== null) {
          whereParts.push('ABS(g.team0_score - g.team1_score) <= ?');
          params.push(maxMargin);
        }

        const whereSql = whereParts.join(' AND ');

        let orderBySql = 'COALESCE(g.finished_at, g.created_at) DESC, g.id DESC';
        switch (sort) {
          case 'date_asc':
            orderBySql = 'COALESCE(g.finished_at, g.created_at) ASC, g.id ASC';
            break;
          case 'margin_desc':
            orderBySql = 'ABS(g.team0_score - g.team1_score) DESC, COALESCE(g.finished_at, g.created_at) DESC';
            break;
          case 'margin_asc':
            orderBySql = 'ABS(g.team0_score - g.team1_score) ASC, COALESCE(g.finished_at, g.created_at) DESC';
            break;
          case 'rounds_asc':
            orderBySql = 'g.rounds_played ASC, COALESCE(g.finished_at, g.created_at) DESC';
            break;
          case 'rounds_desc':
            orderBySql = 'g.rounds_played DESC, COALESCE(g.finished_at, g.created_at) DESC';
            break;
          case 'score_desc':
            orderBySql = 'MAX(g.team0_score, g.team1_score) DESC, COALESCE(g.finished_at, g.created_at) DESC';
            break;
          default:
            break;
        }

        // Aggregate summary across all matching games + fetch competitors list in parallel
        await syncAIModelsToD1(env);
        const registeredAiIds = new Set(AI_MODELS.map((m) => m.id));

        const summaryPromise = env.DB.prepare(
          `SELECT
             COUNT(*) AS total_matches,
             AVG(g.rounds_played) AS avg_rounds,
             AVG(ABS(g.team0_score - g.team1_score)) AS avg_margin,
             MAX(ABS(g.team0_score - g.team1_score)) AS max_margin,
             SUM(CASE WHEN g.forfeit_team IS NOT NULL THEN 1 ELSE 0 END) AS forfeit_count,
             AVG(CASE WHEN g.started_at IS NOT NULL AND g.finished_at IS NOT NULL AND g.finished_at > g.started_at
                      THEN g.finished_at - g.started_at ELSE NULL END) AS avg_duration_ms
           FROM games g
           WHERE ${whereSql}`
        )
          .bind(...params)
          .first();

        const playerAggPromise = hasPlayerFilter
          ? env.DB.prepare(
              `SELECT
                 SUM(CASE WHEN (eh.seat % 2) = g.winning_team THEN 1 ELSE 0 END) AS wins,
                 SUM(CASE WHEN g.winning_team IS NOT NULL AND (eh.seat % 2) != g.winning_team THEN 1 ELSE 0 END) AS losses,
                 SUM(eh.delta) AS net_elo
               FROM games g
               JOIN elo_history eh ON eh.game_id = g.id AND eh.entity_type = ? AND eh.entity_id = ?
               WHERE ${whereSql}`
            )
              .bind(playerType, playerId, ...params)
              .first()
          : Promise.resolve(null);

        const [summaryRow, playerAggRow, userRowsRes, aiRowsRes] = await Promise.all([
          summaryPromise,
          playerAggPromise,
          env.DB.prepare('SELECT id, username FROM users ORDER BY LOWER(username) ASC').all(),
          env.DB.prepare('SELECT id, name FROM ai_models ORDER BY LOWER(name) ASC').all(),
        ]);

        const total = Number((summaryRow as Record<string, unknown> | null)?.total_matches ?? 0);
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        const safePage = Math.min(page, totalPages);
        const offset = (safePage - 1) * pageSize;

        const { results: gameRows } = await env.DB.prepare(
          `SELECT g.id, g.code, g.mode, g.appearance, g.winning_team, g.forfeit_team,
                  g.team0_score, g.team1_score, g.rounds_played,
                  g.created_at, g.started_at, g.finished_at
           FROM games g
           WHERE ${whereSql}
           ORDER BY ${orderBySql}
           LIMIT ? OFFSET ?`
        )
          .bind(...params, pageSize, offset)
          .all();

        const games: MatchHistoryItem[] = [];
        if (gameRows && gameRows.length > 0) {
          const ids = (gameRows as Array<Record<string, unknown>>).map((g) => String(g.id));
          const placeholders = ids.map(() => '?').join(',');

          const [{ results: gpRows }, { results: ehRows }] = await Promise.all([
            env.DB.prepare(
              `SELECT game_id, seat, user_id, username, is_bot, team
               FROM game_players WHERE game_id IN (${placeholders}) ORDER BY seat ASC`
            )
              .bind(...ids)
              .all(),
            env.DB.prepare(
              `SELECT game_id, seat, entity_type, entity_id, elo_before, elo_after, delta
               FROM elo_history WHERE game_id IN (${placeholders})`
            )
              .bind(...ids)
              .all(),
          ]);

          const ehByGameSeat = new Map<string, Record<string, unknown>>();
          for (const e of (ehRows ?? []) as Array<Record<string, unknown>>) {
            ehByGameSeat.set(`${String(e.game_id)}:${Number(e.seat)}`, e);
          }

          const playersByGame = new Map<string, MatchHistoryPlayer[]>();
          for (const p of (gpRows ?? []) as Array<Record<string, unknown>>) {
            const gid = String(p.game_id);
            const seat = Number(p.seat) as SeatIndex;
            const isBot = Number(p.is_bot) === 1;
            const eh = ehByGameSeat.get(`${gid}:${seat}`);
            const entityType: 'user' | 'ai' | null = eh
              ? String(eh.entity_type) === 'ai'
                ? 'ai'
                : 'user'
              : !isBot && p.user_id
                ? 'user'
                : null;
            const entityId: string | null = eh
              ? String(eh.entity_id)
              : !isBot && p.user_id
                ? String(p.user_id)
                : null;

            const list = playersByGame.get(gid) ?? [];
            list.push({
              seat,
              team: Number(p.team) as TeamIndex,
              username: String(p.username),
              isBot,
              entityType,
              entityId,
              eloBefore: eh?.elo_before != null ? Number(eh.elo_before) : null,
              eloAfter: eh?.elo_after != null ? Number(eh.elo_after) : null,
              delta: eh?.delta != null ? Number(eh.delta) : null,
            });
            playersByGame.set(gid, list);
          }

          for (const g of gameRows as Array<Record<string, unknown>>) {
            const gid = String(g.id);
            const t0 = Number(g.team0_score ?? 0);
            const t1 = Number(g.team1_score ?? 0);
            const startedAt = g.started_at ? Number(g.started_at) : null;
            const finishedAt = g.finished_at ? Number(g.finished_at) : null;
            const durationMs =
              startedAt && finishedAt && finishedAt > startedAt ? finishedAt - startedAt : null;

            games.push({
              id: gid,
              code: String(g.code),
              mode: String(g.mode ?? 'competitive') as GameMode,
              appearance: normalizeCardAppearance(g.appearance),
              winningTeam:
                g.winning_team === null || g.winning_team === undefined
                  ? null
                  : (Number(g.winning_team) as TeamIndex),
              forfeitTeam:
                g.forfeit_team === null || g.forfeit_team === undefined
                  ? null
                  : (Number(g.forfeit_team) as TeamIndex),
              team0Score: t0,
              team1Score: t1,
              margin: Math.abs(t0 - t1),
              roundsPlayed: Number(g.rounds_played ?? 0),
              createdAt: Number(g.created_at),
              startedAt,
              finishedAt,
              durationMs,
              players: playersByGame.get(gid) ?? [],
            });
          }
        }

        const competitors: MatchHistoryCompetitorOption[] = [];
        for (const u of (userRowsRes.results ?? []) as Array<Record<string, unknown>>) {
          competitors.push({ id: String(u.id), type: 'user', name: String(u.username) });
        }
        for (const a of (aiRowsRes.results ?? []) as Array<Record<string, unknown>>) {
          const aid = String(a.id);
          if (!registeredAiIds.has(aid)) continue;
          competitors.push({ id: aid, type: 'ai', name: String(a.name) });
        }

        const sRow = (summaryRow ?? {}) as Record<string, unknown>;
        const pRow = (playerAggRow ?? {}) as Record<string, unknown>;
        const summary: MatchHistorySummary = {
          totalMatches: total,
          avgRounds: sRow.avg_rounds != null ? Math.round(Number(sRow.avg_rounds) * 10) / 10 : null,
          avgMargin: sRow.avg_margin != null ? Math.round(Number(sRow.avg_margin) * 10) / 10 : null,
          maxMargin: sRow.max_margin != null ? Number(sRow.max_margin) : null,
          forfeitCount: Number(sRow.forfeit_count ?? 0),
          avgDurationMs: sRow.avg_duration_ms != null ? Math.round(Number(sRow.avg_duration_ms)) : null,
          playerWins: hasPlayerFilter ? Number(pRow.wins ?? 0) : null,
          playerLosses: hasPlayerFilter ? Number(pRow.losses ?? 0) : null,
          playerNetElo: hasPlayerFilter ? Number(pRow.net_elo ?? 0) : null,
        };

        const responseBody: MatchHistoryResponse = {
          games,
          total,
          page: safePage,
          pageSize,
          totalPages,
          summary,
          competitors,
        };
        return json(responseBody);
      }

      // Match /api/games/by-code/:code
      const byCodeMatch = pathname.match(/^\/api\/games\/by-code\/([A-Za-z0-9]+)$/);
      if (byCodeMatch && request.method === 'GET') {
        const code = byCodeMatch[1].toUpperCase();
        const row = await env.DB.prepare(
          `SELECT g.id, g.code, g.status, g.team0_score, g.team1_score, g.rounds_played, u.username AS host_username
           FROM games g JOIN users u ON u.id = g.host_user_id
           WHERE g.code = ?`
        )
          .bind(code)
          .first();
        if (!row) {
          return json({ error: 'Aucune partie trouvée avec ce code.' }, 404);
        }
        return json({ game: row });
      }

      // Match /api/games/:code/replay (PUBLIC — no authentication required!)
      const replayMatch = pathname.match(/^\/api\/games\/([A-Za-z0-9]+)\/replay$/);
      if (replayMatch && request.method === 'GET') {
        const code = replayMatch[1].toUpperCase();
        const game = (await env.DB.prepare(
          `SELECT id, code, mode, status, appearance, winning_team, forfeit_team,
                  team0_score, team1_score, rounds_played, started_at, finished_at, replay_json
           FROM games WHERE code = ?`
        )
          .bind(code)
          .first()) as Record<string, unknown> | null;

        if (!game) {
          return json({ error: 'Partie introuvable.' }, 404);
        }
        if (String(game.status) !== 'finished') {
          return json({ error: "Cette partie n'est pas encore terminée." }, 400);
        }

        // 1. Fast path: replay_json already stored in D1
        if (typeof game.replay_json === 'string' && game.replay_json.length > 2) {
          try {
            const parsed = JSON.parse(game.replay_json) as GameReplayData;
            return json({ replay: parsed });
          } catch {
            // fall through to DO reconstruction
          }
        }

        // 2. Try reconstructing from GameRoom Durable Object storage (preserves full card-by-card history!)
        try {
          const doId = env.GAME_ROOM.idFromName(code);
          const stub = env.GAME_ROOM.get(doId);
          const doRes = await stub.fetch('https://room.internal/replay');
          if (doRes.ok) {
            const data = (await doRes.json()) as { replay?: GameReplayData };
            if (data.replay && data.replay.rounds.length > 0) {
              try {
                await env.DB.prepare('UPDATE games SET replay_json = ? WHERE id = ?')
                  .bind(JSON.stringify(data.replay), String(game.id))
                  .run();
              } catch {
                // ignore cache write failure
              }
              return json({ replay: data.replay });
            }
          }
        } catch {
          // fall through to D1 round-summary reconstruction
        }

        // 3. Fallback: build round-by-round replay from D1 game_players + game_rounds + elo_history
        const gameId = String(game.id);
        const [{ results: pRows }, { results: rRows }, { results: eloRows }] = await Promise.all([
          env.DB.prepare('SELECT * FROM game_players WHERE game_id = ? ORDER BY seat ASC')
            .bind(gameId)
            .all(),
          env.DB.prepare('SELECT * FROM game_rounds WHERE game_id = ? ORDER BY round_number ASC')
            .bind(gameId)
            .all(),
          env.DB.prepare('SELECT * FROM elo_history WHERE game_id = ? ORDER BY seat ASC')
            .bind(gameId)
            .all(),
        ]);

        const eloBySeat = new Map<number, Record<string, unknown>>();
        for (const e of (eloRows ?? []) as Array<Record<string, unknown>>) {
          eloBySeat.set(Number(e.seat), e);
        }

        const seats: [SeatInfo, SeatInfo, SeatInfo, SeatInfo] = [0, 1, 2, 3].map((idx) => {
          const p = ((pRows ?? []) as Array<Record<string, unknown>>).find(
            (row) => Number(row.seat) === idx
          );
          const e = eloBySeat.get(idx);
          return {
            seat: idx as SeatIndex,
            team: (idx % 2) as TeamIndex,
            occupied: Boolean(p),
            userId: p?.user_id ? String(p.user_id) : null,
            username: p?.username ? String(p.username) : `Siège ${idx + 1}`,
            isBot: Number(p?.is_bot ?? 0) === 1,
            botLevel: p?.bot_level ? String(p.bot_level) : null,
            modelId: p?.model_id ? String(p.model_id) : null,
            elo: e?.elo_after !== undefined ? Number(e.elo_after) : null,
            connected: false,
            ready: true,
            partyId: null,
          };
        }) as [SeatInfo, SeatInfo, SeatInfo, SeatInfo];

        const eloChanges: EloChangeInfo[] = ((eloRows ?? []) as Array<Record<string, unknown>>).map(
          (e) => ({
            seat: Number(e.seat) as SeatIndex,
            entityType: String(e.entity_type) === 'ai' ? 'ai' : 'user',
            entityId: String(e.entity_id),
            entityName: String(e.entity_name),
            eloBefore: Number(e.elo_before ?? 1200),
            eloAfter: Number(e.elo_after ?? 1200),
            delta: Number(e.delta ?? 0),
          })
        );

        const rounds: ReplayRoundRecord[] = ((rRows ?? []) as Array<Record<string, unknown>>).map(
          (r) => {
            const trumpSuit = r.trump_suit ? (String(r.trump_suit) as Suit) : null;
            const bidderSeat = Number(r.bidder_seat) as SeatIndex;
            const team0Tricks = Number(r.team0_tricks);
            const team1Tricks = Number(r.team1_tricks);
            const fiveHeartsTeam = Number(r.five_hearts_team) as TeamIndex;
            const threeSpadesTeam = Number(r.three_spades_team) as TeamIndex;
            const team0RawPts =
              team0Tricks + (fiveHeartsTeam === 0 ? 5 : 0) + (threeSpadesTeam === 0 ? -3 : 0);
            const team1RawPts =
              team1Tricks + (fiveHeartsTeam === 1 ? 5 : 0) + (threeSpadesTeam === 1 ? -3 : 0);
            const summary: RoundSummary = {
              roundNumber: Number(r.round_number),
              dealerSeat: Number(r.dealer_seat) as SeatIndex,
              bidderSeat,
              bidderTeam: (bidderSeat % 2) as TeamIndex,
              bidAmount: Number(r.bid_amount),
              bidNoTrump: Number(r.bid_no_trump ?? 0) === 1,
              trumpSuit,
              team0Tricks,
              team1Tricks,
              team0RawPts,
              team1RawPts,
              team0RoundPts: Number(r.team0_round_pts),
              team1RoundPts: Number(r.team1_round_pts),
              team0Total: Number(r.team0_total),
              team1Total: Number(r.team1_total),
              fiveHeartsTeam,
              threeSpadesTeam,
              bidSucceeded: Number(r.bid_succeeded) === 1,
            };
            return {
              roundNumber: summary.roundNumber,
              dealerSeat: summary.dealerSeat,
              initialHands: [[], [], [], []],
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
              trumpSuit,
              plays: [],
              summary,
            };
          }
        );

        const fallbackReplay: GameReplayData = {
          version: 1,
          gameId,
          code: String(game.code),
          mode: String(game.mode ?? 'competitive') as GameMode,
          appearance: normalizeCardAppearance(game.appearance),
          seats,
          rounds,
          winningTeam:
            game.winning_team === null || game.winning_team === undefined
              ? null
              : (Number(game.winning_team) as TeamIndex),
          forfeitTeam:
            game.forfeit_team === null || game.forfeit_team === undefined
              ? null
              : (Number(game.forfeit_team) as TeamIndex),
          finalScores: [Number(game.team0_score ?? 0), Number(game.team1_score ?? 0)],
          eloChanges,
          startedAt: game.started_at ? Number(game.started_at) : null,
          finishedAt: game.finished_at ? Number(game.finished_at) : null,
          reconstructed: true,
        };

        return json({ replay: fallbackReplay });
      }

      // Match /api/games/:code/rounds
      const roundsMatch = pathname.match(/^\/api\/games\/([A-Za-z0-9]+)\/rounds$/);
      if (roundsMatch && request.method === 'GET') {
        const code = roundsMatch[1].toUpperCase();
        const game = (await env.DB.prepare('SELECT id FROM games WHERE code = ?')
          .bind(code)
          .first()) as { id: string } | null;
        if (!game) {
          return json({ error: 'Partie introuvable.' }, 404);
        }
        const { results } = await env.DB.prepare(
          'SELECT * FROM game_rounds WHERE game_id = ? ORDER BY round_number ASC'
        )
          .bind(game.id)
          .all();
        return json({ rounds: results ?? [] });
      }

      // Match /api/games/:code/ws
      const wsMatch = pathname.match(/^\/api\/games\/([A-Za-z0-9]+)\/ws$/);
      if (wsMatch) {
        const user = await getAuthenticatedUser(env, request);
        if (!user) {
          return json({ error: 'Connexion requise pour rejoindre une partie.' }, 401);
        }
        const code = wsMatch[1].toUpperCase();
        const game = await env.DB.prepare('SELECT id FROM games WHERE code = ?')
          .bind(code)
          .first();
        if (!game) {
          return json({ error: 'Partie introuvable.' }, 404);
        }

        const doId = env.GAME_ROOM.idFromName(code);
        const stub = env.GAME_ROOM.get(doId);
        const headers = new Headers(request.headers);
        headers.set('X-User-Id', user.id);
        headers.set('X-Username', user.username);
        return stub.fetch(new Request(request, { headers }));
      }

      return json({ error: 'Route introuvable.' }, 404);
    } catch (err) {
      console.error('Worker error:', err);
      return json({ error: 'Erreur interne du serveur.' }, 500);
    }
  },
};
