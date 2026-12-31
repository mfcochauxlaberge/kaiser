import type { SeatIndex, TeamIndex } from '../shared/types';

export const DEFAULT_ELO = 1200;
export const ELO_K_FACTOR = 24;

export interface EloSeatInput {
  seat: SeatIndex;
  team: TeamIndex;
  entityType: 'user' | 'ai';
  entityId: string;
  entityName: string;
  elo: number;
}

export interface EloSeatResult extends EloSeatInput {
  eloBefore: number;
  eloAfter: number;
  delta: number;
}

export interface EloEntityAggregate {
  entityType: 'user' | 'ai';
  entityId: string;
  entityName: string;
  eloBefore: number;
  eloAfter: number;
  delta: number;
  won: boolean;
}

/**
 * Computes 2v2 Elo adjustments using team average Elo.
 * If the same AI model occupies multiple seats, its net Elo delta is the sum of its seat deltas
 * (e.g., 1 seat winning + 1 seat losing => net 0; 1 winning + 2 losing => net -delta).
 */
export function computeTeamEloUpdates(
  seats: EloSeatInput[],
  winningTeam: TeamIndex
): { seatResults: EloSeatResult[]; entityUpdates: EloEntityAggregate[] } {
  const team0 = seats.filter((s) => s.team === 0);
  const team1 = seats.filter((s) => s.team === 1);

  const avg0 = team0.reduce((acc, s) => acc + s.elo, 0) / Math.max(1, team0.length);
  const avg1 = team1.reduce((acc, s) => acc + s.elo, 0) / Math.max(1, team1.length);

  const expected0 = 1 / (1 + Math.pow(10, (avg1 - avg0) / 400));
  const actual0 = winningTeam === 0 ? 1 : 0;
  const delta0 = Math.round(ELO_K_FACTOR * (actual0 - expected0));
  const delta1 = -delta0;

  const seatResults: EloSeatResult[] = seats.map((s) => {
    const delta = s.team === 0 ? delta0 : delta1;
    return {
      ...s,
      eloBefore: s.elo,
      eloAfter: Math.max(100, s.elo + delta),
      delta,
    };
  });

  // Aggregate by unique entity (handles same AI model appearing in multiple seats)
  const aggMap = new Map<string, EloEntityAggregate>();
  for (const r of seatResults) {
    const key = `${r.entityType}:${r.entityId}`;
    const existing = aggMap.get(key);
    if (!existing) {
      aggMap.set(key, {
        entityType: r.entityType,
        entityId: r.entityId,
        entityName: r.entityName,
        eloBefore: r.eloBefore,
        eloAfter: Math.max(100, r.eloBefore + r.delta),
        delta: r.delta,
        won: r.team === winningTeam,
      });
    } else {
      existing.delta += r.delta;
      existing.eloAfter = Math.max(100, existing.eloBefore + existing.delta);
      existing.won = existing.delta > 0;
    }
  }

  return {
    seatResults,
    entityUpdates: Array.from(aggMap.values()),
  };
}

export interface BalancedAiCandidate {
  id: string;
  name: string;
  elo: number;
}

function cryptoUnitRandom(): number {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] / 4294967296;
}

function pickWeightedNearBest<T extends { cost: number }>(candidates: T[]): T {
  let minCost = Infinity;
  for (const c of candidates) {
    if (c.cost < minCost) minCost = c.cost;
  }
  const nearBest = candidates.filter((c) => c.cost <= minCost + 90);
  const weights = nearBest.map((c) => Math.exp(-(c.cost - minCost) / 55));
  const total = weights.reduce((acc, w) => acc + w, 0);
  let r = cryptoUnitRandom() * total;
  for (let i = 0; i < nearBest.length; i++) {
    r -= weights[i];
    if (r <= 0) return nearBest[i];
  }
  return nearBest[nearBest.length - 1];
}

function dedupeCandidates(ais: BalancedAiCandidate[]): BalancedAiCandidate[] {
  const seen = new Set<string>();
  const unique: BalancedAiCandidate[] = [];
  for (const ai of ais) {
    if (seen.has(ai.id)) continue;
    seen.add(ai.id);
    unique.push(ai);
  }
  return unique;
}

/**
 * Selects 3 distinct bots (1 partner + 2 opponents) for a solo human in Quick Play,
 * minimizing team Elo imbalance while keeping partner & opponents close to the player's caliber.
 */
export function selectBalancedBotsForSolo(
  humanElo: number,
  ais: BalancedAiCandidate[]
): { partner: BalancedAiCandidate; opponents: [BalancedAiCandidate, BalancedAiCandidate] } {
  const pool = dedupeCandidates(ais);
  if (pool.length < 3) {
    throw new Error('At least 3 distinct AI models are required for solo quick play.');
  }

  const lineups: Array<{
    partner: BalancedAiCandidate;
    opponents: [BalancedAiCandidate, BalancedAiCandidate];
    cost: number;
  }> = [];

  for (let pIdx = 0; pIdx < pool.length; pIdx++) {
    const p = pool[pIdx];
    for (let i = 0; i < pool.length; i++) {
      if (i === pIdx) continue;
      for (let j = i + 1; j < pool.length; j++) {
        if (j === pIdx) continue;
        const o1 = pool[i];
        const o2 = pool[j];
        // Team balance is highest priority, followed by similar caliber to human and opponent parity
        const teamDiff = Math.abs(humanElo + p.elo - (o1.elo + o2.elo));
        const partnerCaliber = Math.abs(p.elo - humanElo);
        const oppCaliber = Math.abs(o1.elo - humanElo) + Math.abs(o2.elo - humanElo);
        const oppSpread = Math.abs(o1.elo - o2.elo);
        const cost =
          teamDiff * 1.5 + partnerCaliber * 0.9 + oppCaliber * 0.65 + oppSpread * 0.25;
        lineups.push({ partner: p, opponents: [o1, o2], cost });
      }
    }
  }

  const picked = pickWeightedNearBest(lineups);
  const swapOpps = cryptoUnitRandom() < 0.5;
  return {
    partner: picked.partner,
    opponents: swapOpps
      ? [picked.opponents[1], picked.opponents[0]]
      : [picked.opponents[0], picked.opponents[1]],
  };
}

/**
 * Selects 2 distinct opponent bots for a premade human duo in Quick Play,
 * minimizing team Elo imbalance while keeping opponents close to the duo's caliber.
 */
export function selectBalancedOpponentsForDuo(
  human1Elo: number,
  human2Elo: number,
  ais: BalancedAiCandidate[]
): [BalancedAiCandidate, BalancedAiCandidate] {
  const pool = dedupeCandidates(ais);
  if (pool.length < 2) {
    throw new Error('At least 2 distinct AI models are required for duo quick play.');
  }

  const targetElo = (human1Elo + human2Elo) / 2;
  const pairs: Array<{
    opponents: [BalancedAiCandidate, BalancedAiCandidate];
    cost: number;
  }> = [];

  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const o1 = pool[i];
      const o2 = pool[j];
      const teamDiff = Math.abs(human1Elo + human2Elo - (o1.elo + o2.elo));
      const oppCaliber = Math.abs(o1.elo - targetElo) + Math.abs(o2.elo - targetElo);
      const oppSpread = Math.abs(o1.elo - o2.elo);
      const cost = teamDiff * 1.5 + oppCaliber * 0.65 + oppSpread * 0.25;
      pairs.push({ opponents: [o1, o2], cost });
    }
  }

  const picked = pickWeightedNearBest(pairs);
  return cryptoUnitRandom() < 0.5
    ? [picked.opponents[1], picked.opponents[0]]
    : [picked.opponents[0], picked.opponents[1]];
}
