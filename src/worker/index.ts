import type {
  AIModelSummary,
  GameListItem,
  GameMode,
  GameStatus,
  LeaderboardEntry,
  SeatIndex,
  TeamIndex,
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
import { AI_MODELS, syncAIModelsToD1 } from './models';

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

async function cleanupInactiveGames(env: Env): Promise<number> {
  const cutoff = Date.now() - INACTIVE_GAME_TTL_MS;
  const { results } = await env.DB.prepare(
    `SELECT id, code FROM games
     WHERE status IN ('waiting', 'playing')
       AND COALESCE(last_activity_at, started_at, created_at) < ?`
  )
    .bind(cutoff)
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
      return env.ASSETS.fetch(request);
    }

    try {
      // ===== AUTH =====
      if (pathname === '/api/auth/register' && request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as {
          username?: string;
          password?: string;
        } | null;

        const username = (body?.username ?? '').trim();
        const password = body?.password ?? '';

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
        if (password.length < 4 || password.length > 100) {
          return json({ error: 'Le mot de passe doit contenir au moins 4 caractères.' }, 400);
        }

        const existing = await env.DB.prepare(
          'SELECT id FROM users WHERE username = ? COLLATE NOCASE'
        )
          .bind(username)
          .first();
        if (existing) {
          return json({ error: "Ce nom d'utilisateur est déjà pris." }, 409);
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

        return json(
          { user: mapUserRow(userRow as Record<string, unknown>), token },
          201,
          { 'Set-Cookie': makeSessionCookie(token) }
        );
      }

      if (pathname === '/api/auth/login' && request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as {
          username?: string;
          password?: string;
        } | null;

        const username = (body?.username ?? '').trim();
        const password = body?.password ?? '';

        if (!username || !password) {
          return json({ error: "Veuillez saisir votre nom d'utilisateur et mot de passe." }, 400);
        }

        const row = (await env.DB.prepare(
          'SELECT * FROM users WHERE username = ? COLLATE NOCASE'
        )
          .bind(username)
          .first()) as Record<string, unknown> | null;

        if (!row) {
          return json({ error: 'Identifiants invalides.' }, 401);
        }

        const valid = await verifyPassword(
          password,
          String(row.password_hash),
          String(row.password_salt)
        );
        if (!valid) {
          return json({ error: 'Identifiants invalides.' }, 401);
        }

        const token = await createSession(env, String(row.id));
        return json(
          { user: mapUserRow(row), token },
          200,
          { 'Set-Cookie': makeSessionCookie(token) }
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

      // ===== GAMES =====
      if (pathname === '/api/games' && request.method === 'POST') {
        const user = await getAuthenticatedUser(env, request);
        if (!user) {
          return json({ error: 'Vous devez être connecté pour créer une partie.' }, 401);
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
        await env.DB.prepare(
          `INSERT INTO games (id, code, mode, status, host_user_id, created_at, last_activity_at)
           VALUES (?, ?, 'competitive', 'waiting', ?, ?, ?)`
        )
          .bind(gameId, code, user.id, now, now)
          .run();

        // Initialize Durable Object room (custom competitive lobby)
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
          }),
        });
        if (!initRes.ok) {
          return json({ error: 'Impossible de créer le salon de jeu.' }, 500);
        }

        return json({ id: gameId, code }, 201);
      }

      if (pathname === '/api/games' && request.method === 'GET') {
        await cleanupInactiveGames(env);
        const statusFilter = url.searchParams.get('status'); // 'active' | 'finished' | null
        let query = `
          SELECT g.*, u.username AS host_username
          FROM games g
          JOIN users u ON u.id = g.host_user_id
        `;
        if (statusFilter === 'active') {
          query += " WHERE g.status IN ('waiting', 'playing')";
        } else if (statusFilter === 'finished') {
          query += " WHERE g.status = 'finished'";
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
            const hideCompetitivePlayers = gMode === 'competitive' && gStatus === 'playing';
            const rawPlayers = playersByGame.get(gid) ?? [];
            games.push({
              id: gid,
              code: String(g.code),
              mode: gMode,
              status: gStatus,
              hostUsername: hideCompetitivePlayers ? 'Anonyme' : String(g.host_username),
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
              players: hideCompetitivePlayers
                ? rawPlayers.map((p) => ({
                    seat: p.seat,
                    username: `Joueur ${p.seat + 1}`,
                    isBot: false,
                    botLevel: null,
                    team: p.team,
                  }))
                : rawPlayers,
            });
          }
        }

        return json({ games });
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
