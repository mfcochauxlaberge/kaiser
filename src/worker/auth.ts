import {
  normalizeCardAppearance,
  normalizeTableStyle,
  type UserProfile,
} from '../shared/types';
import type { Env } from './env';

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function randomId(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return bytesToHex(arr);
}

export function generateGameCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[arr[i] % chars.length];
  }
  return code;
}

export async function hashPassword(
  password: string,
  saltHex?: string
): Promise<{ hash: string; salt: string }> {
  const saltBytes = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    hash: bytesToHex(new Uint8Array(derived)),
    salt: bytesToHex(saltBytes),
  };
}

export async function verifyPassword(
  password: string,
  expectedHash: string,
  saltHex: string
): Promise<boolean> {
  const { hash } = await hashPassword(password, saltHex);
  if (hash.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) {
    diff |= hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export function mapUserRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    username: String(row.username),
    elo: Number(row.elo ?? 1200),
    rankedPlayed: Number(row.ranked_played ?? 0),
    rankedWon: Number(row.ranked_won ?? 0),
    rankedLost: Number(row.ranked_lost ?? 0),
    gamesPlayed: Number(row.games_played ?? 0),
    gamesWon: Number(row.games_won ?? 0),
    gamesLost: Number(row.games_lost ?? 0),
    totalPoints: Number(row.total_points ?? 0),
    bidsWon: Number(row.bids_won ?? 0),
    bidsMade: Number(row.bids_made ?? 0),
    appearance: normalizeCardAppearance(row.appearance),
    tableStyle: normalizeTableStyle(row.table_style),
    preselectCard: row.preselect_card === undefined ? true : Boolean(Number(row.preselect_card)),
    createdAt: Number(row.created_at ?? 0),
  };
}

export async function createSession(env: Env, userId: string): Promise<string> {
  const token = randomId(32);
  const now = Date.now();
  await env.DB.prepare(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  )
    .bind(token, userId, now, now + SESSION_TTL_MS)
    .run();
  return token;
}

export function getTokenFromRequest(req: Request): string | null {
  const auth = req.headers.get('Authorization');
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const url = new URL(req.url);
  const queryToken = url.searchParams.get('token');
  if (queryToken) return queryToken;
  const cookie = req.headers.get('Cookie');
  if (cookie) {
    const match = cookie.match(/(?:^|;\s*)kaiser_session=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

export async function getAuthenticatedUser(
  env: Env,
  req: Request
): Promise<UserProfile | null> {
  const token = getTokenFromRequest(req);
  if (!token) return null;
  return getUserBySessionToken(env, token);
}

export async function getUserBySessionToken(
  env: Env,
  token: string
): Promise<UserProfile | null> {
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT u.* FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > ?`
  )
    .bind(token, now)
    .first();
  if (!row) return null;
  return mapUserRow(row as Record<string, unknown>);
}

export async function deleteSession(env: Env, token: string): Promise<void> {
  await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
}
