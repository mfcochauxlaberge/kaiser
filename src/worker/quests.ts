import { QUEST_BY_ID, QUESTS, TOTAL_QUESTS_COUNT } from '../shared/quests';
import type {
  Card,
  QuestLeaderboardEntry,
  QuestProgressItem,
  QuestsPageData,
  QuestUnlockInfo,
  RoundSummary,
  SeatIndex,
  TeamIndex,
} from '../shared/types';
import type { Env } from './env';
import { AI_MODELS, syncAIModelsToD1 } from './models';

export interface FinishedGameQuestSeat {
  seat: SeatIndex;
  team: TeamIndex;
  entityType: 'user' | 'ai';
  entityId: string;
  eloBefore: number;
  eloAfter: number;
}

export interface RoundQuestMeta {
  roundNumber: number;
  initialHands: [Card[], Card[], Card[], Card[]];
  claimedBySeat: SeatIndex | null;
}

export interface FinishedGameQuestContext {
  gameId: string;
  winningTeam: TeamIndex;
  forfeitTeam: TeamIndex | null;
  scores: [number, number];
  roundsHistory: RoundSummary[];
  roundQuestMeta?: RoundQuestMeta[];
  seats: FinishedGameQuestSeat[];
  now: number;
}

const GAME_MILESTONES: Array<[string, number]> = [
  ['games_1', 1],
  ['games_10', 10],
  ['games_50', 50],
  ['games_100', 100],
  ['games_200', 200],
  ['games_500', 500],
  ['games_1000', 1000],
  ['games_2000', 2000],
  ['games_5000', 5000],
];

const WIN_MILESTONES: Array<[string, number]> = [
  ['wins_1', 1],
  ['wins_10', 10],
  ['wins_50', 50],
  ['wins_100', 100],
  ['wins_200', 200],
  ['wins_500', 500],
  ['wins_1000', 1000],
  ['wins_2000', 2000],
];

const STREAK_MILESTONES: Array<[string, number]> = [
  ['streak_3', 3],
  ['streak_5', 5],
  ['streak_10', 10],
];

const BID_MILESTONES: Array<[string, number]> = [
  ['bid_8', 8],
  ['bid_9', 9],
  ['bid_10', 10],
  ['bid_11', 11],
  ['bid_12', 12],
];

const SPEED_MILESTONES: Array<[string, number]> = [
  ['speed_6', 6],
  ['speed_5', 5],
  ['speed_4', 4],
];

const MARGIN_MILESTONES: Array<[string, number]> = [
  ['margin_20', 20],
  ['margin_30', 30],
  ['margin_40', 40],
  ['margin_50', 50],
  ['margin_60', 60],
];

const CLOSE_OPP_MILESTONES: Array<[string, number]> = [
  ['close_opp_36', 36],
  ['close_opp_38', 38],
  ['close_opp_40', 40],
  ['close_opp_42', 42],
];

const COMEBACK_MILESTONES: Array<[string, number]> = [
  ['comeback_15', 15],
  ['comeback_20', 20],
  ['comeback_25', 25],
  ['comeback_30', 30],
];

const RANK_MILESTONES: Array<[string, number]> = [
  ['rank_or', 1340],
  ['rank_platine', 1400],
  ['rank_diamant', 1460],
  ['rank_diamant_noir', 1520],
];

async function computeCurrentWinStreak(
  env: Env,
  entityType: 'user' | 'ai',
  entityId: string
): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT eh.seat, g.winning_team
     FROM elo_history eh
     JOIN games g ON g.id = eh.game_id
     WHERE eh.entity_type = ? AND eh.entity_id = ?
     ORDER BY eh.created_at DESC, eh.id DESC
     LIMIT 12`
  )
    .bind(entityType, entityId)
    .all();

  let streak = 0;
  for (const r of (results ?? []) as Array<Record<string, unknown>>) {
    const won = Number(r.seat) % 2 === Number(r.winning_team);
    if (won) streak += 1;
    else break;
  }
  return streak;
}

async function computeBestWinStreakAndPeakElo(
  env: Env,
  entityType: 'user' | 'ai',
  entityId: string,
  currentElo: number
): Promise<{ bestStreak: number; peakElo: number }> {
  const { results } = await env.DB.prepare(
    `SELECT eh.seat, eh.elo_after, g.winning_team
     FROM elo_history eh
     JOIN games g ON g.id = eh.game_id
     WHERE eh.entity_type = ? AND eh.entity_id = ?
     ORDER BY eh.created_at ASC, eh.id ASC`
  )
    .bind(entityType, entityId)
    .all();

  let bestStreak = 0;
  let curStreak = 0;
  let peakElo = currentElo;

  for (const r of (results ?? []) as Array<Record<string, unknown>>) {
    const eloAfter = Number(r.elo_after ?? 1200);
    if (eloAfter > peakElo) peakElo = eloAfter;
    const won = Number(r.seat) % 2 === Number(r.winning_team);
    if (won) {
      curStreak += 1;
      if (curStreak > bestStreak) bestStreak = curStreak;
    } else {
      curStreak = 0;
    }
  }
  return { bestStreak, peakElo };
}

/**
 * Evaluates and persists newly unlocked quests for all 4 seated competitors at the end of a competitive game.
 * Must be called AFTER users / ai_models / elo_history have been updated for the finished game.
 */
export async function evaluateAndUnlockQuestsForFinishedGame(
  env: Env,
  ctx: FinishedGameQuestContext
): Promise<QuestUnlockInfo[]> {
  const isForfeit = ctx.forfeitTeam !== null;
  const roundsPlayed = ctx.roundsHistory.length;
  const metaByRound = new Map<number, RoundQuestMeta>();
  for (const m of ctx.roundQuestMeta ?? []) {
    metaByRound.set(m.roundNumber, m);
  }
  const team0Seats = ctx.seats.filter((st) => st.team === 0);
  const team1Seats = ctx.seats.filter((st) => st.team === 1);
  const teamAvgEloBefore: [number | null, number | null] = [
    team0Seats.length === 2 ? (team0Seats[0].eloBefore + team0Seats[1].eloBefore) / 2 : null,
    team1Seats.length === 2 ? (team1Seats[0].eloBefore + team1Seats[1].eloBefore) / 2 : null,
  ];
  const unlockedOut: QuestUnlockInfo[] = [];
  const insertStmts: D1PreparedStatement[] = [];

  for (const s of ctx.seats) {
    const won = s.team === ctx.winningTeam;
    const myScore = ctx.scores[s.team];
    const oppScore = ctx.scores[(1 - s.team) as TeamIndex];
    const margin = myScore - oppScore;

    // Fetch existing unlocked quests + updated cumulative totals
    const [existingRows, statsRow, currentWinStreak] = await Promise.all([
      env.DB.prepare(
        'SELECT quest_id FROM entity_quests WHERE entity_type = ? AND entity_id = ?'
      )
        .bind(s.entityType, s.entityId)
        .all(),
      s.entityType === 'user'
        ? env.DB.prepare('SELECT ranked_played AS played, ranked_won AS won, elo FROM users WHERE id = ?')
            .bind(s.entityId)
            .first()
        : env.DB.prepare('SELECT games_played AS played, games_won AS won, elo FROM ai_models WHERE id = ?')
            .bind(s.entityId)
            .first(),
      won ? computeCurrentWinStreak(env, s.entityType, s.entityId) : Promise.resolve(0),
    ]);

    const already = new Set(
      ((existingRows.results ?? []) as Array<Record<string, unknown>>).map((r) => String(r.quest_id))
    );
    const totalPlayed = Number((statsRow as Record<string, unknown> | null)?.played ?? 0);
    const totalWon = Number((statsRow as Record<string, unknown> | null)?.won ?? 0);
    const effectiveElo = Math.max(
      s.eloAfter,
      Number((statsRow as Record<string, unknown> | null)?.elo ?? s.eloAfter)
    );

    const earned = new Set<string>();

    // 1. Games played
    for (const [qid, target] of GAME_MILESTONES) {
      if (totalPlayed >= target) earned.add(qid);
    }

    // 2. Wins
    for (const [qid, target] of WIN_MILESTONES) {
      if (totalWon >= target) earned.add(qid);
    }

    // 3. Win streaks
    if (won) {
      for (const [qid, target] of STREAK_MILESTONES) {
        if (currentWinStreak >= target) earned.add(qid);
      }
    }

    // 4. Audacious bids & 5. Round feats (can be earned even if the match was lost)
    let myBidsTaken = 0;
    let myBidsFailed = 0;
    let maxDeficit = 0;
    let hadNegativeScore = false;
    let curPoisonStreak = 0;
    let bestPoisonStreak = 0;
    const oppTeam = (1 - s.team) as TeamIndex;

    for (const r of ctx.roundsHistory) {
      if (r.bidderSeat === s.seat) {
        myBidsTaken += 1;
        if (r.bidSucceeded) {
          for (const [qid, minBid] of BID_MILESTONES) {
            if (r.bidAmount >= minBid) earned.add(qid);
          }
        } else {
          myBidsFailed += 1;
        }
      }

      const myTricks = s.team === 0 ? r.team0Tricks : r.team1Tricks;
      if (myTricks === 8) {
        earned.add('grand_slam');
      }

      const myRoundPts = s.team === 0 ? r.team0RoundPts : r.team1RoundPts;
      const oppRoundPts = s.team === 0 ? r.team1RoundPts : r.team0RoundPts;
      const wonRound = myRoundPts > oppRoundPts;

      if (r.bidderTeam === s.team && r.bidSucceeded && wonRound && r.threeSpadesTeam === s.team) {
        earned.add('win_round_with_penalty');
      }

      if (r.threeSpadesTeam === oppTeam) {
        curPoisonStreak += 1;
        if (curPoisonStreak > bestPoisonStreak) bestPoisonStreak = curPoisonStreak;
      } else {
        curPoisonStreak = 0;
      }

      const meta = metaByRound.get(r.roundNumber);
      if (meta) {
        if (meta.claimedBySeat === s.seat) {
          earned.add('claim_all_round');
        }
        if (wonRound) {
          const myHand = meta.initialHands[s.seat];
          if (myHand && myHand.length === 8) {
            if (!myHand.some((c) => c.suit === 'FR')) {
              earned.add('no_red_round_win');
            }
            if (!myHand.some((c) => c.rank === '7' || c.rank === '0')) {
              earned.add('modest_hand_win');
            }
          }
          const oppSeatA = oppTeam === 0 ? 0 : 1;
          const oppSeatB = oppTeam === 0 ? 2 : 3;
          const oppHandA = meta.initialHands[oppSeatA] ?? [];
          const oppHandB = meta.initialHands[oppSeatB] ?? [];
          if (oppHandA.length === 8 && oppHandB.length === 8) {
            const oppIds = new Set([...oppHandA, ...oppHandB].map((c) => c.id));
            if (
              oppIds.has('5FR') &&
              oppIds.has('6FR') &&
              oppIds.has('7FR') &&
              oppIds.has('0FR')
            ) {
              earned.add('beat_red_arsenal');
            }
          }
        }
      }

      const myCum = s.team === 0 ? r.team0Total : r.team1Total;
      const oppCum = s.team === 0 ? r.team1Total : r.team0Total;
      if (myCum < 0) hadNegativeScore = true;
      if (oppCum - myCum > maxDeficit) maxDeficit = oppCum - myCum;
    }

    if (bestPoisonStreak >= 3) {
      earned.add('poison_gift_3');
    }

    // Non-forfeit victory feats
    if (won && !isForfeit) {
      // Sans faute
      if (myBidsTaken >= 2 && myBidsFailed === 0) {
        earned.add('perfect_bids');
      }

      // Aimant à +5: captured +5 in every round of a won game
      if (roundsPlayed > 0 && ctx.roundsHistory.every((r) => r.fiveHeartsTeam === s.team)) {
        earned.add('bonus_magnet');
      }

      // Speed wins (<= 6, 5, 4 rounds)
      if (roundsPlayed > 0) {
        for (const [qid, maxRounds] of SPEED_MILESTONES) {
          if (roundsPlayed <= maxRounds) earned.add(qid);
        }
      }

      // Point margins (>= 20, 30, 40, 50, 60)
      for (const [qid, minMargin] of MARGIN_MILESTONES) {
        if (margin >= minMargin) earned.add(qid);
      }

      // Close wins (opponent >= 36, 38, 40, 42; margin === 1; Elo underdog >= 100)
      for (const [qid, minOppScore] of CLOSE_OPP_MILESTONES) {
        if (oppScore >= minOppScore) earned.add(qid);
      }
      if (margin === 1) {
        earned.add('win_by_1');
      }
      const myAvgBefore = teamAvgEloBefore[s.team];
      const oppAvgBefore = teamAvgEloBefore[oppTeam];
      if (myAvgBefore !== null && oppAvgBefore !== null && oppAvgBefore - myAvgBefore >= 100) {
        earned.add('david_vs_goliath');
      }

      // Comebacks
      for (const [qid, minDeficit] of COMEBACK_MILESTONES) {
        if (maxDeficit >= minDeficit) earned.add(qid);
      }
      if (hadNegativeScore) {
        earned.add('comeback_negative');
      }
    }

    // 9. Elo ranks
    for (const [qid, minElo] of RANK_MILESTONES) {
      if (effectiveElo >= minElo) earned.add(qid);
    }

    // Record only newly unlocked quests
    for (const qid of earned) {
      if (already.has(qid)) continue;
      const def = QUEST_BY_ID[qid];
      if (!def) continue;

      insertStmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO entity_quests (entity_type, entity_id, quest_id, unlocked_at, game_id)
           VALUES (?, ?, ?, ?, ?)`
        ).bind(s.entityType, s.entityId, qid, ctx.now, ctx.gameId)
      );

      unlockedOut.push({
        seat: s.seat,
        entityType: s.entityType,
        entityId: s.entityId,
        questId: qid,
        title: def.title,
        description: def.description,
      });
    }
  }

  if (insertStmts.length > 0) {
    await env.DB.batch(insertStmts);
  }

  return unlockedOut;
}

export async function getQuestsPageData(
  env: Env,
  entityType: 'user' | 'ai',
  entityId: string
): Promise<QuestsPageData | null> {
  await syncAIModelsToD1(env);
  const registeredAiIds = new Set(AI_MODELS.map((m) => m.id));

  let entityName = '';
  let elo = 1200;
  let totalPlayed = 0;
  let totalWon = 0;

  if (entityType === 'user') {
    const row = (await env.DB.prepare(
      'SELECT username, elo, ranked_played, ranked_won FROM users WHERE id = ?'
    )
      .bind(entityId)
      .first()) as Record<string, unknown> | null;
    if (!row) return null;
    entityName = String(row.username);
    elo = Number(row.elo ?? 1200);
    totalPlayed = Number(row.ranked_played ?? 0);
    totalWon = Number(row.ranked_won ?? 0);
  } else {
    if (!registeredAiIds.has(entityId)) return null;
    const row = (await env.DB.prepare(
      'SELECT name, elo, games_played, games_won FROM ai_models WHERE id = ?'
    )
      .bind(entityId)
      .first()) as Record<string, unknown> | null;
    if (!row) return null;
    entityName = String(row.name);
    elo = Number(row.elo ?? 1200);
    totalPlayed = Number(row.games_played ?? 0);
    totalWon = Number(row.games_won ?? 0);
  }

  const [unlockedRows, globalCountsRows, usersCountRow, streakAndPeak] = await Promise.all([
    env.DB.prepare(
      'SELECT quest_id, unlocked_at FROM entity_quests WHERE entity_type = ? AND entity_id = ?'
    )
      .bind(entityType, entityId)
      .all(),
    env.DB.prepare(
      `SELECT quest_id, COUNT(*) AS cnt
       FROM entity_quests
       WHERE entity_type = 'user'
          OR (entity_type = 'ai' AND entity_id IN (${AI_MODELS.map(() => '?').join(',')}))
       GROUP BY quest_id`
    )
      .bind(...AI_MODELS.map((m) => m.id))
      .all(),
    env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first(),
    computeBestWinStreakAndPeakElo(env, entityType, entityId, elo),
  ]);

  const unlockedMap = new Map<string, number>();
  for (const r of (unlockedRows.results ?? []) as Array<Record<string, unknown>>) {
    unlockedMap.set(String(r.quest_id), Number(r.unlocked_at ?? 0));
  }

  const globalCountMap = new Map<string, number>();
  for (const r of (globalCountsRows.results ?? []) as Array<Record<string, unknown>>) {
    globalCountMap.set(String(r.quest_id), Number(r.cnt ?? 0));
  }

  const totalEntities = Math.max(
    1,
    Number((usersCountRow as Record<string, unknown> | null)?.cnt ?? 0) + AI_MODELS.length
  );

  const quests: QuestProgressItem[] = QUESTS.map((q) => {
    const unlockedAt = unlockedMap.get(q.id) ?? null;
    const unlocked = unlockedAt !== null;
    const globalUnlockCount = globalCountMap.get(q.id) ?? 0;
    const globalUnlockPct = Math.round((globalUnlockCount / totalEntities) * 100);

    let currentValue: number | null = null;
    if (q.target !== null) {
      if (q.progressMetric === 'games') currentValue = totalPlayed;
      else if (q.progressMetric === 'wins') currentValue = totalWon;
      else if (q.progressMetric === 'bestStreak') currentValue = streakAndPeak.bestStreak;
      else if (q.progressMetric === 'peakElo') currentValue = streakAndPeak.peakElo;
      if (unlocked && currentValue !== null && currentValue < q.target) {
        currentValue = q.target;
      }
    }

    return {
      id: q.id,
      unlocked,
      unlockedAt,
      currentValue,
      targetValue: q.target,
      globalUnlockPct,
      globalUnlockCount,
    };
  });

  const completedCount = quests.filter((q) => q.unlocked).length;

  return {
    entityType,
    entityId,
    entityName,
    elo,
    completedCount,
    totalCount: TOTAL_QUESTS_COUNT,
    totalEntities,
    quests,
  };
}

export async function getQuestLeaderboard(env: Env): Promise<QuestLeaderboardEntry[]> {
  await syncAIModelsToD1(env);
  const registeredAiIds = new Set(AI_MODELS.map((m) => m.id));

  const [userRows, aiRows, questAggRows] = await Promise.all([
    env.DB.prepare('SELECT id, username, elo FROM users').all(),
    env.DB.prepare('SELECT id, name, elo FROM ai_models').all(),
    env.DB.prepare(
      `SELECT entity_type, entity_id, COUNT(*) AS completed_count, MAX(unlocked_at) AS last_unlocked_at
       FROM entity_quests
       GROUP BY entity_type, entity_id`
    ).all(),
  ]);

  const aggMap = new Map<string, { completedCount: number; lastUnlockedAt: number | null }>();
  for (const r of (questAggRows.results ?? []) as Array<Record<string, unknown>>) {
    const key = `${String(r.entity_type)}:${String(r.entity_id)}`;
    aggMap.set(key, {
      completedCount: Number(r.completed_count ?? 0),
      lastUnlockedAt: r.last_unlocked_at != null ? Number(r.last_unlocked_at) : null,
    });
  }

  const entries: QuestLeaderboardEntry[] = [];

  for (const r of (userRows.results ?? []) as Array<Record<string, unknown>>) {
    const id = String(r.id);
    const agg = aggMap.get(`user:${id}`) ?? { completedCount: 0, lastUnlockedAt: null };
    entries.push({
      id,
      type: 'user',
      name: String(r.username),
      elo: Number(r.elo ?? 1200),
      completedCount: agg.completedCount,
      totalCount: TOTAL_QUESTS_COUNT,
      completionPct: Math.round((agg.completedCount / TOTAL_QUESTS_COUNT) * 100),
      lastUnlockedAt: agg.lastUnlockedAt,
    });
  }

  for (const r of (aiRows.results ?? []) as Array<Record<string, unknown>>) {
    const id = String(r.id);
    if (!registeredAiIds.has(id)) continue;
    const agg = aggMap.get(`ai:${id}`) ?? { completedCount: 0, lastUnlockedAt: null };
    entries.push({
      id,
      type: 'ai',
      name: String(r.name),
      elo: Number(r.elo ?? 1200),
      completedCount: agg.completedCount,
      totalCount: TOTAL_QUESTS_COUNT,
      completionPct: Math.round((agg.completedCount / TOTAL_QUESTS_COUNT) * 100),
      lastUnlockedAt: agg.lastUnlockedAt,
    });
  }

  entries.sort((a, b) => {
    if (b.completedCount !== a.completedCount) return b.completedCount - a.completedCount;
    if (b.elo !== a.elo) return b.elo - a.elo;
    return a.name.localeCompare(b.name, 'fr');
  });

  return entries;
}
