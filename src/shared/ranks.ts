export type RankTierId =
  | 'feuillage'
  | 'bois'
  | 'pierre'
  | 'bronze'
  | 'argent'
  | 'or'
  | 'platine'
  | 'diamant'
  | 'diamant_noir';

export interface RankInfo {
  id: RankTierId;
  name: string;
  order: number;
  minElo: number | null;
  maxElo: number | null;
  rangeLabel: string;
  badgeClass: string;
  textClass: string;
  accentHex: string;
}

/**
 * 9 rangs du plus bas au plus haut avec plages égales de 60 points (Bois à partir de 1100) :
 * - Feuillage    : < 1100
 * - Bois         : 1100 – 1159 (60 pts)
 * - Pierre       : 1160 – 1219 (60 pts — Elo de départ 1200)
 * - Bronze       : 1220 – 1279 (60 pts)
 * - Argent       : 1280 – 1339 (60 pts)
 * - Or           : 1340 – 1399 (60 pts)
 * - Platine      : 1400 – 1459 (60 pts)
 * - Diamant      : 1460 – 1519 (60 pts)
 * - Diamant noir : 1520+
 */
export const RANKS: readonly RankInfo[] = [
  {
    id: 'feuillage',
    name: 'Feuillage',
    order: 0,
    minElo: null,
    maxElo: 1099,
    rangeLabel: '< 1100',
    badgeClass: 'bg-emerald-50 border-emerald-300 text-emerald-900',
    textClass: 'text-emerald-700',
    accentHex: '#16a34a',
  },
  {
    id: 'bois',
    name: 'Bois',
    order: 1,
    minElo: 1100,
    maxElo: 1159,
    rangeLabel: '1100 – 1159',
    badgeClass: 'bg-amber-950/10 border-amber-800/30 text-amber-950',
    textClass: 'text-amber-900',
    accentHex: '#8b5a2b',
  },
  {
    id: 'pierre',
    name: 'Pierre',
    order: 2,
    minElo: 1160,
    maxElo: 1219,
    rangeLabel: '1160 – 1219',
    badgeClass: 'bg-slate-100 border-slate-300 text-slate-700',
    textClass: 'text-slate-700',
    accentHex: '#64748b',
  },
  {
    id: 'bronze',
    name: 'Bronze',
    order: 3,
    minElo: 1220,
    maxElo: 1279,
    rangeLabel: '1220 – 1279',
    badgeClass: 'bg-orange-100/80 border-orange-300 text-orange-900',
    textClass: 'text-orange-800',
    accentHex: '#c26d38',
  },
  {
    id: 'argent',
    name: 'Argent',
    order: 4,
    minElo: 1280,
    maxElo: 1339,
    rangeLabel: '1280 – 1339',
    badgeClass: 'bg-zinc-100 border-zinc-300 text-zinc-800',
    textClass: 'text-zinc-700',
    accentHex: '#94a3b8',
  },
  {
    id: 'or',
    name: 'Or',
    order: 5,
    minElo: 1340,
    maxElo: 1399,
    rangeLabel: '1340 – 1399',
    badgeClass: 'bg-amber-100 border-amber-300 text-amber-900',
    textClass: 'text-amber-700',
    accentHex: '#d97706',
  },
  {
    id: 'platine',
    name: 'Platine',
    order: 6,
    minElo: 1400,
    maxElo: 1459,
    rangeLabel: '1400 – 1459',
    badgeClass: 'bg-cyan-50 border-cyan-300 text-cyan-900',
    textClass: 'text-cyan-800',
    accentHex: '#0891b2',
  },
  {
    id: 'diamant',
    name: 'Diamant',
    order: 7,
    minElo: 1460,
    maxElo: 1519,
    rangeLabel: '1460 – 1519',
    badgeClass: 'bg-indigo-100/90 border-sky-400 text-indigo-950',
    textClass: 'text-indigo-700',
    accentHex: '#2563eb',
  },
  {
    id: 'diamant_noir',
    name: 'Diamant noir',
    order: 8,
    minElo: 1520,
    maxElo: null,
    rangeLabel: '1520+',
    badgeClass: 'bg-zinc-900 border-violet-400/70 text-zinc-100',
    textClass: 'text-zinc-900',
    accentHex: '#18181b',
  },
] as const;

export function getRankForElo(elo: number): RankInfo {
  const value = Number.isFinite(elo) ? Math.round(elo) : 1200;
  for (let i = RANKS.length - 1; i >= 0; i--) {
    const rank = RANKS[i];
    if (rank.minElo === null || value >= rank.minElo) {
      return rank;
    }
  }
  return RANKS[0];
}

export function getRankChange(
  eloBefore: number,
  eloAfter: number
): {
  before: RankInfo;
  after: RankInfo;
  direction: 'up' | 'down' | 'same';
} {
  const before = getRankForElo(eloBefore);
  const after = getRankForElo(eloAfter);
  const direction =
    after.order > before.order ? 'up' : after.order < before.order ? 'down' : 'same';
  return { before, after, direction };
}

export function getNextRankProgress(elo: number): {
  current: RankInfo;
  next: RankInfo | null;
  pointsToNext: number;
  progressPct: number;
} {
  const value = Number.isFinite(elo) ? Math.round(elo) : 1200;
  const current = getRankForElo(value);
  const next = current.order < RANKS.length - 1 ? RANKS[current.order + 1] : null;
  if (!next || next.minElo === null) {
    return { current, next: null, pointsToNext: 0, progressPct: 100 };
  }
  const floor = current.minElo ?? Math.min(value, next.minElo - 60);
  const span = Math.max(1, next.minElo - floor);
  const progressPct = Math.max(0, Math.min(100, Math.round(((value - floor) / span) * 100)));
  return {
    current,
    next,
    pointsToNext: Math.max(0, next.minElo - value),
    progressPct,
  };
}
