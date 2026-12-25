import type { SeatIndex, TeamIndex } from '../shared/types';

export const DEFAULT_ELO = 1200;
export const ELO_K_FACTOR = 32;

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
