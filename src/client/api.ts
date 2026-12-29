import type {
  AIModelSummary,
  CardAppearance,
  CompetitorProfile,
  GameListItem,
  GameReplayData,
  GlobalStats,
  LeaderboardEntry,
  MatchHistoryQuery,
  MatchHistoryResponse,
  QuestLeaderboardEntry,
  QuestsPageData,
  UserProfile,
} from '../shared/types';

const TOKEN_KEY = 'kaiser_auth_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type') && init?.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Erreur HTTP ${res.status}`);
  }
  return data as T;
}

export async function apiMe(): Promise<{ user: UserProfile | null }> {
  return apiFetch('/api/auth/me');
}

export async function apiUpdatePreferences(prefs: {
  appearance?: CardAppearance;
  preselectCard?: boolean;
}): Promise<{ user: UserProfile }> {
  return apiFetch('/api/preferences', {
    method: 'PATCH',
    body: JSON.stringify(prefs),
  });
}

export async function apiUpdateUsername(username: string): Promise<{ user: UserProfile }> {
  return apiFetch('/api/preferences/username', {
    method: 'PATCH',
    body: JSON.stringify({ username }),
  });
}

export async function apiUpdatePassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean }> {
  return apiFetch('/api/preferences/password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function apiLogin(
  username: string,
  password: string
): Promise<{ user: UserProfile; token: string }> {
  const res = await apiFetch<{ user: UserProfile; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setStoredToken(res.token);
  return res;
}

export async function apiRegister(
  username: string,
  password: string
): Promise<{ user: UserProfile; token: string }> {
  const res = await apiFetch<{ user: UserProfile; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setStoredToken(res.token);
  return res;
}

export async function apiLogout(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } finally {
    setStoredToken(null);
  }
}

export async function apiGetUsers(): Promise<{ users: UserProfile[] }> {
  return apiFetch('/api/users');
}

export async function apiGetLeaderboard(): Promise<{ entries: LeaderboardEntry[] }> {
  return apiFetch('/api/leaderboard');
}

export async function apiGetModels(): Promise<{ models: AIModelSummary[] }> {
  return apiFetch('/api/models');
}

export async function apiGetProfile(
  type: 'user' | 'ai',
  id: string
): Promise<{ profile: CompetitorProfile }> {
  return apiFetch(`/api/profile/${encodeURIComponent(type)}/${encodeURIComponent(id)}`);
}

export async function apiGetGlobalStats(): Promise<{ stats: GlobalStats }> {
  return apiFetch('/api/stats');
}

export async function apiGetQuests(
  type: 'user' | 'ai',
  id: string
): Promise<{ data: QuestsPageData }> {
  return apiFetch(`/api/quests/${encodeURIComponent(type)}/${encodeURIComponent(id)}`);
}

export async function apiGetQuestLeaderboard(): Promise<{ entries: QuestLeaderboardEntry[] }> {
  return apiFetch('/api/quests-leaderboard');
}

export function buildMatchmakingWsUrl(party?: string, createIfMissing?: boolean): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const token = getStoredToken();
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  if (party) params.set('party', party);
  if (createIfMissing) params.set('create', '1');
  const qs = params.toString();
  return `${proto}//${window.location.host}/api/matchmaking/ws${qs ? `?${qs}` : ''}`;
}

export async function apiCreateGame(partyCode?: string): Promise<{ id: string; code: string }> {
  return apiFetch('/api/games', {
    method: 'POST',
    body: JSON.stringify(partyCode ? { partyCode } : {}),
  });
}

export async function apiQuickPlay(partyCode?: string): Promise<{ id: string; code: string }> {
  return apiFetch('/api/games/quick', {
    method: 'POST',
    body: JSON.stringify(partyCode ? { partyCode } : {}),
  });
}

export async function apiStartPractice(partyCode?: string): Promise<{ id: string; code: string }> {
  return apiFetch('/api/games/practice', {
    method: 'POST',
    body: JSON.stringify(partyCode ? { partyCode } : {}),
  });
}

export async function apiResolveCode(
  code: string
): Promise<{ kind: 'game' | 'party'; code: string }> {
  return apiFetch(`/api/resolve-code/${encodeURIComponent(code.trim().toUpperCase())}`);
}

export async function apiJoinGameWithParty(
  gameCode: string,
  partyCode: string
): Promise<{ ok: boolean; code: string }> {
  return apiFetch(`/api/games/${encodeURIComponent(gameCode.trim().toUpperCase())}/join-party`, {
    method: 'POST',
    body: JSON.stringify({ partyCode: partyCode.trim().toUpperCase() }),
  });
}

export async function apiGetGames(
  status?: 'active' | 'finished'
): Promise<{ games: GameListItem[] }> {
  const q = status ? `?status=${status}` : '';
  return apiFetch(`/api/games${q}`);
}

export async function apiGetGameReplay(code: string): Promise<{ replay: GameReplayData }> {
  return apiFetch(`/api/games/${encodeURIComponent(code.trim().toUpperCase())}/replay`);
}

export async function apiGetMatchHistory(query: MatchHistoryQuery): Promise<MatchHistoryResponse> {
  const params = new URLSearchParams();
  if (query.page) params.set('page', String(query.page));
  if (query.pageSize) params.set('pageSize', String(query.pageSize));
  if (query.q) params.set('q', query.q);
  if (query.playerType && query.playerId) {
    params.set('playerType', query.playerType);
    params.set('playerId', query.playerId);
  }
  if (query.result && query.result !== 'all') params.set('result', query.result);
  if (query.composition && query.composition !== 'all') params.set('composition', query.composition);
  if (query.period && query.period !== 'all') params.set('period', query.period);
  if (query.forfeit && query.forfeit !== 'all') params.set('forfeit', query.forfeit);
  if (query.minMargin !== undefined) params.set('minMargin', String(query.minMargin));
  if (query.maxMargin !== undefined) params.set('maxMargin', String(query.maxMargin));
  if (query.sort) params.set('sort', query.sort);
  const qs = params.toString();
  return apiFetch(`/api/history${qs ? `?${qs}` : ''}`);
}

export async function apiGetGameRounds(code: string): Promise<{
  rounds: Array<{
    round_number: number;
    dealer_seat: number;
    bidder_seat: number;
    bid_amount: number;
    bid_no_trump: number;
    trump_suit: string | null;
    team0_tricks: number;
    team1_tricks: number;
    team0_round_pts: number;
    team1_round_pts: number;
    team0_total: number;
    team1_total: number;
    five_hearts_team: number;
    three_spades_team: number;
    bid_succeeded: number;
  }>;
}> {
  return apiFetch(`/api/games/${encodeURIComponent(code.trim().toUpperCase())}/rounds`);
}

export async function apiFindGameByCode(
  code: string
): Promise<{ game: { id: string; code: string; status: string } }> {
  return apiFetch(`/api/games/by-code/${encodeURIComponent(code.trim().toUpperCase())}`);
}

export function buildWsUrl(code: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const token = getStoredToken();
  const q = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${proto}//${window.location.host}/api/games/${encodeURIComponent(code.toUpperCase())}/ws${q}`;
}
