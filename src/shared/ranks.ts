export type RankTierId =
  | 'bois'
  | 'pierre'
  | 'bronze'
  | 'argent'
  | 'or'
  | 'platine'
  | 'diamant';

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
 * 7 rangs du plus bas au plus haut.
 * Les plages se resserrent progressivement à mesure que le niveau monte :
 * - Bois    : < 1100
 * - Pierre  : 1100 – 1174 (75 pts)
 * - Bronze  : 1175 – 1229 (55 pts — Elo de départ 1200 au centre)
 * - Argent  : 1230 – 1274 (45 pts)
 * - Or      : 1275 – 1309 (35 pts)
 * - Platine : 1310 – 1339 (30 pts)
 * - Diamant : 1340+
 */
export const RANKS: readonly RankInfo[] = [
  {
    id: 'bois',
    name: 'Bois',
    order: 0,
    minElo: null,
    maxElo: 1099,
    rangeLabel: '< 1100',
    badgeClass: 'bg-amber-950/10 border-amber-800/30 text-amber-950',
    textClass: 'text-amber-900',
    accentHex: '#8b5a2b',
  },
  {
    id: 'pierre',
    name: 'Pierre',
    order: 1,
    minElo: 1100,
    maxElo: 1174,
    rangeLabel: '1100 – 1174',
    badgeClass: 'bg-slate-100 border-slate-300 text-slate-700',
    textClass: 'text-slate-700',
    accentHex: '#64748b',
  },
  {
    id: 'bronze',
    name: 'Bronze',
    order: 2,
    minElo: 1175,
    maxElo: 1229,
    rangeLabel: '1175 – 1229',
    badgeClass: 'bg-orange-100/80 border-orange-300 text-orange-900',
    textClass: 'text-orange-800',
    accentHex: '#c26d38',
  },
  {
    id: 'argent',
    name: 'Argent',
    order: 3,
    minElo: 1230,
    maxElo: 1274,
    rangeLabel: '1230 – 1274',
    badgeClass: 'bg-zinc-100 border-zinc-300 text-zinc-800',
    textClass: 'text-zinc-700',
    accentHex: '#94a3b8',
  },
  {
    id: 'or',
    name: 'Or',
    order: 4,
    minElo: 1275,
    maxElo: 1309,
    rangeLabel: '1275 – 1309',
    badgeClass: 'bg-amber-100 border-amber-300 text-amber-900',
    textClass: 'text-amber-700',
    accentHex: '#d97706',
  },
  {
    id: 'platine',
    name: 'Platine',
    order: 5,
    minElo: 1310,
    maxElo: 1339,
    rangeLabel: '1310 – 1339',
    badgeClass: 'bg-cyan-50 border-cyan-300 text-cyan-900',
    textClass: 'text-cyan-800',
    accentHex: '#0891b2',
  },
  {
    id: 'diamant',
    name: 'Diamant',
    order: 6,
    minElo: 1340,
    maxElo: null,
    rangeLabel: '1340+',
    badgeClass: 'bg-indigo-100/90 border-sky-400 text-indigo-950',
    textClass: 'text-indigo-700',
    accentHex: '#2563eb',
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
  const floor = current.minElo ?? Math.min(value, next.minElo - 100);
  const span = Math.max(1, next.minElo - floor);
  const progressPct = Math.max(0, Math.min(100, Math.round(((value - floor) / span) * 100)));
  return {
    current,
    next,
    pointsToNext: Math.max(0, next.minElo - value),
    progressPct,
  };
}
