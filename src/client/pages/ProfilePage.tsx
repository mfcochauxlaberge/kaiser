import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Bot,
  Calendar,
  Flame,
  History,
  Loader2,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import type { CompetitorProfile, ProfileEloPoint } from '../../shared/types';
import { getNextRankProgress } from '../../shared/ranks';
import { apiGetProfile } from '../api';
import { RankBadge, RankIcon } from '../components/RankBadge';

interface ProfilePageProps {
  entityType: 'user' | 'ai';
  entityId: string;
  currentUserId: string;
  onBack: () => void;
  onOpenQuests: (type: 'user' | 'ai', id: string) => void;
  onOpenHistory: (type?: 'user' | 'ai', id?: string) => void;
}

type ChartRange = 100 | 500 | 1000;

const CHART_RANGES: readonly ChartRange[] = [100, 500, 1000];

interface ChartNode {
  x: number;
  y: number;
  ts: number;
  elo: number;
  delta: number | null;
  gameCode: string | null;
  won: boolean | null;
  isAnchor?: boolean;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  entityType,
  entityId,
  currentUserId,
  onBack,
  onOpenQuests,
  onOpenHistory,
}) => {
  const [profile, setProfile] = useState<CompetitorProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<ChartRange>(100);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setHoveredIdx(null);

    apiGetProfile(entityType, entityId)
      .then((res) => {
        if (active) setProfile(res.profile);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Profil introuvable.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [entityType, entityId]);

  // Reset hover when switching range
  useEffect(() => {
    setHoveredIdx(null);
  }, [range]);

  const chartData = useMemo(() => {
    if (!profile) return null;
    const now = Date.now();
    const inRange: ProfileEloPoint[] = profile.eloHistory.slice(-range);

    // Build series of (ts, elo) points evenly spaced per match
    const rawPoints: Array<{
      ts: number;
      elo: number;
      delta: number | null;
      gameCode: string | null;
      won: boolean | null;
      isAnchor?: boolean;
    }> = [];

    if (inRange.length > 0) {
      // Starting anchor right before first match in the selected window
      const first = inRange[0];
      rawPoints.push({
        ts: first.createdAt,
        elo: first.eloBefore,
        delta: null,
        gameCode: null,
        won: null,
        isAnchor: true,
      });
      for (const p of inRange) {
        rawPoints.push({
          ts: p.createdAt,
          elo: p.eloAfter,
          delta: p.delta,
          gameCode: p.gameCode,
          won: p.won,
        });
      }
    } else {
      // No matches recorded -> flat reference line at current Elo
      rawPoints.push(
        { ts: now, elo: profile.elo, delta: null, gameCode: null, won: null, isAnchor: true },
        { ts: now, elo: profile.elo, delta: null, gameCode: null, won: null, isAnchor: true }
      );
    }

    const elos = rawPoints.map((p) => p.elo);
    const minVal = Math.min(...elos, 1200);
    const maxVal = Math.max(...elos, 1200);
    const pad = Math.max(25, Math.round((maxVal - minVal) * 0.18));
    const yMin = Math.floor((minVal - pad) / 10) * 10;
    const yMax = Math.ceil((maxVal + pad) / 10) * 10;
    const ySpan = Math.max(20, yMax - yMin);

    const W = 640;
    const H = 220;
    const padL = 46;
    const padR = 18;
    const padT = 18;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const nodes: ChartNode[] = rawPoints.map((p, idx) => {
      const ratioX = rawPoints.length <= 1 ? 0.5 : idx / (rawPoints.length - 1);
      const x = padL + ratioX * plotW;
      const y = padT + (1 - (p.elo - yMin) / ySpan) * plotH;
      return { ...p, x, y };
    });

    const linePath = nodes
      .map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x.toFixed(1)} ${n.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      nodes.length > 0
        ? `${linePath} L ${nodes[nodes.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${nodes[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';

    const yTicks = [yMin, Math.round((yMin + yMax) / 2), yMax];
    const baselineY = padT + (1 - (1200 - yMin) / ySpan) * plotH;

    const periodDelta =
      inRange.length > 0 ? inRange[inRange.length - 1].eloAfter - inRange[0].eloBefore : 0;

    const spansMultipleYears =
      inRange.length > 1 &&
      new Date(inRange[0].createdAt).getFullYear() !==
        new Date(inRange[inRange.length - 1].createdAt).getFullYear();

    // X-axis date labels (start, middle, end)
    const xLabels = [
      { x: padL, ts: rawPoints[0].ts },
      { x: padL + plotW / 2, ts: rawPoints[Math.floor(rawPoints.length / 2)].ts },
      { x: padL + plotW, ts: rawPoints[rawPoints.length - 1].ts },
    ];

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      nodes,
      linePath,
      areaPath,
      yTicks,
      yMin,
      yMax,
      ySpan,
      baselineY,
      xLabels,
      spansMultipleYears,
      matchCount: inRange.length,
      periodDelta,
      periodMin: Math.min(...elos),
      periodMax: Math.max(...elos),
    };
  }, [profile, range]);

  if (loading) {
    return (
      <div className="min-h-screen friendly-bg flex items-center justify-center p-4">
        <Loader2 className="w-8 h-8 text-teal-600 animate-spin" />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="min-h-screen friendly-bg flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-3xl bg-white border border-stone-200 p-8 text-center shadow-xl space-y-4">
          <h2 className="font-display text-2xl font-bold text-stone-900">Profil introuvable</h2>
          <p className="text-sm text-stone-500">{error ?? 'Ce profil n’existe pas.'}</p>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-bold px-5 py-2.5 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour à l&apos;accueil
          </button>
        </div>
      </div>
    );
  }

  const isMe = profile.type === 'user' && profile.id === currentUserId;
  const winRate =
    profile.rankedPlayed > 0 ? Math.round((profile.rankedWon / profile.rankedPlayed) * 100) : 0;
  const bidSuccessRate =
    profile.bidsWon && profile.bidsWon > 0
      ? Math.round(((profile.bidsMade ?? 0) / profile.bidsWon) * 100)
      : null;

  const activeNode =
    hoveredIdx !== null && chartData && chartData.nodes[hoveredIdx]
      ? chartData.nodes[hoveredIdx]
      : null;

  const formatShortDate = (ts: number) =>
    new Date(ts).toLocaleDateString('fr-CA', {
      day: '2-digit',
      month: 'short',
      ...(chartData?.spansMultipleYears ? { year: '2-digit' } : {}),
    });

  return (
    <div className="min-h-screen friendly-bg pb-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-4 py-2 text-sm font-bold text-stone-700 shadow-xs transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour
          </button>
          {profile.rank !== null ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 border border-amber-200 px-3.5 py-1.5 text-xs font-extrabold text-amber-900">
              <Trophy className="w-3.5 h-3.5 text-amber-600" />
              Rang #{profile.rank} au classement Elo
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 border border-stone-200 px-3.5 py-1.5 text-xs font-semibold text-stone-500">
              Non classé ({profile.rankedPlayed}/5 parties)
            </span>
          )}
        </div>

        {/* Profile Header Card */}
        <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-6 sm:p-7 shadow-lg shadow-stone-300/25 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div
                className={`w-16 h-16 rounded-2xl flex items-center justify-center font-display text-2xl font-extrabold border shadow-xs ${
                  profile.type === 'ai'
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : 'bg-teal-50 text-teal-800 border-teal-200'
                }`}
              >
                {profile.type === 'ai' ? (
                  <Bot className="w-8 h-8" />
                ) : (
                  profile.name.slice(0, 1).toUpperCase()
                )}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
                    {profile.name}
                  </h1>
                  {profile.type === 'ai' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-800 px-2.5 py-0.5 text-xs font-bold">
                      <Bot className="w-3.5 h-3.5" />
                      IA
                    </span>
                  )}
                  {isMe && (
                    <span className="text-[11px] uppercase bg-teal-600 text-white font-bold px-2 py-0.5 rounded-full">
                      Vous
                    </span>
                  )}
                </div>
                {profile.description ? (
                  <p className="text-xs sm:text-sm text-stone-500 mt-1">{profile.description}</p>
                ) : (
                  <p className="text-xs text-stone-400 mt-1 inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    Membre depuis le{' '}
                    {new Date(profile.createdAt).toLocaleDateString('fr-CA', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </p>
                )}
              </div>
            </div>

            {(() => {
              const prog = getNextRankProgress(profile.elo);
              return (
                <div className="rounded-2xl bg-amber-50/90 border border-amber-200 px-4 py-3 flex items-center gap-3.5">
                  <RankIcon rank={prog.current} className="w-11 h-11 shrink-0" />
                  <div className="text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <RankBadge elo={profile.elo} size="xs" />
                    </div>
                    <div className="font-mono text-2xl sm:text-3xl font-extrabold text-amber-900 leading-tight mt-0.5">
                      {profile.elo}
                      <span className="text-xs font-semibold text-amber-700 ml-1">Elo</span>
                    </div>
                    <div className="text-[11px] text-stone-500">
                      {prog.next
                        ? `Encore ${prog.pointsToNext} pts pour ${prog.next.name}`
                        : 'Rang maximal'}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Stats Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-stone-50 border border-stone-200/80 p-3.5">
              <div className="text-xs text-stone-500 font-semibold">Parties classées</div>
              <div className="text-2xl font-extrabold text-stone-900 mt-0.5">
                {profile.rankedPlayed}
              </div>
              <div className="text-xs font-mono mt-0.5">
                <span className="text-teal-700 font-bold">{profile.rankedWon}V</span>
                <span className="text-stone-400 mx-1">/</span>
                <span className="text-rose-600 font-bold">{profile.rankedLost}D</span>
              </div>
            </div>

            <div className="rounded-2xl bg-teal-50/70 border border-teal-200/80 p-3.5">
              <div className="text-xs text-teal-800 font-semibold">Taux de victoire</div>
              <div className="text-2xl font-extrabold text-teal-900 mt-0.5">{winRate}%</div>
              <div className="text-[11px] text-teal-700/80 mt-0.5">
                {profile.currentStreak ? (
                  <span className="inline-flex items-center gap-1 font-bold">
                    <Flame className="w-3 h-3 text-amber-500" />
                    {profile.currentStreak.count}{' '}
                    {profile.currentStreak.type === 'win'
                      ? profile.currentStreak.count > 1
                        ? 'victoires'
                        : 'victoire'
                      : profile.currentStreak.count > 1
                        ? 'défaites'
                        : 'défaite'}
                  </span>
                ) : (
                  'Aucune série'
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-amber-50/70 border border-amber-200/80 p-3.5">
              <div className="text-xs text-amber-800 font-semibold">Sommet / Creux</div>
              <div className="font-mono text-xl font-extrabold text-amber-900 mt-1">
                {profile.peakElo}
                <span className="text-stone-400 text-sm font-normal mx-1">/</span>
                <span className="text-stone-600 text-base">{profile.lowElo}</span>
              </div>
              <div className="text-[11px] text-amber-700/80 mt-0.5">Record Elo</div>
            </div>

            <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200/80 p-3.5">
              <div className="text-xs text-indigo-800 font-semibold flex items-center gap-1">
                <Award className="w-3.5 h-3.5" />
                Mise moyenne
              </div>
              <div className="font-mono text-2xl font-extrabold text-indigo-900 mt-0.5">
                {profile.avgBid !== null ? profile.avgBid.toFixed(1) : '—'}
              </div>
              <div className="text-[11px] text-indigo-700/80 mt-0.5">
                {bidSuccessRate !== null
                  ? `${bidSuccessRate}% réussies (${profile.bidsMade ?? 0}/${profile.bidsWon ?? 0})`
                  : 'Aucune mise'}
              </div>
            </div>
          </div>

          {/* Quests Completion Summary Bar */}
          {(() => {
            const pct =
              profile.questsTotal > 0
                ? Math.round((profile.questsCompleted / profile.questsTotal) * 100)
                : 0;
            return (
              <button
                type="button"
                onClick={() => onOpenQuests(profile.type, profile.id)}
                className="w-full rounded-2xl bg-stone-50 hover:bg-teal-50/70 border border-stone-200 hover:border-teal-300 p-4 text-left transition cursor-pointer space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-bold text-stone-800 inline-flex items-center gap-1.5">
                    <Target className="w-4 h-4 text-teal-600" />
                    Complétion des quêtes
                  </span>
                  <span className="font-mono text-xs sm:text-sm font-extrabold text-teal-800">
                    {profile.questsCompleted} / {profile.questsTotal}{' '}
                    <span className="text-stone-500 font-semibold">({pct}%)</span>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-stone-200/80 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })()}
        </div>

        {/* Elo Evolution Chart Card */}
        {chartData && (
          <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-5 sm:p-7 shadow-lg shadow-stone-300/25 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-stone-900 flex items-center gap-2">
                  {chartData.periodDelta >= 0 ? (
                    <TrendingUp className="w-5 h-5 text-teal-600" />
                  ) : (
                    <TrendingDown className="w-5 h-5 text-rose-600" />
                  )}
                  Évolution du score Elo
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 mt-1">
                  <span>
                    {chartData.matchCount > 0
                      ? `${chartData.matchCount} dernière${chartData.matchCount > 1 ? 's' : ''} partie${chartData.matchCount > 1 ? 's' : ''}`
                      : 'Aucune partie classée'}
                  </span>
                  {chartData.matchCount > 0 && (
                    <span
                      className={`font-mono font-extrabold px-2 py-0.5 rounded-full ${
                        chartData.periodDelta >= 0
                          ? 'bg-teal-50 text-teal-700'
                          : 'bg-rose-50 text-rose-600'
                      }`}
                    >
                      {chartData.periodDelta >= 0
                        ? `+${chartData.periodDelta}`
                        : chartData.periodDelta}{' '}
                      Elo
                    </span>
                  )}
                </div>
              </div>

              {/* Range Switcher: 100 / 500 / 1000 dernières parties */}
              <div className="inline-flex items-center gap-1 rounded-xl bg-stone-100 p-1 text-xs font-bold">
                {CHART_RANGES.map((limit) => (
                  <button
                    key={limit}
                    type="button"
                    onClick={() => setRange(limit)}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      range === limit
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-stone-500 hover:text-stone-800'
                    }`}
                  >
                    {limit} parties
                  </button>
                ))}
              </div>
            </div>

            {/* Hover readout bar */}
            <div className="h-6 flex items-center justify-between text-xs">
              {activeNode ? (
                <div className="inline-flex items-center gap-2 rounded-full bg-stone-100 border border-stone-200 px-3 py-0.5 text-stone-700 font-semibold">
                  <span>{formatShortDate(activeNode.ts)}</span>
                  <span className="font-mono font-extrabold text-amber-800">
                    {activeNode.elo} Elo
                  </span>
                  {activeNode.delta !== null && (
                    <span
                      className={`font-mono font-bold ${
                        activeNode.delta >= 0 ? 'text-teal-700' : 'text-rose-600'
                      }`}
                    >
                      ({activeNode.delta >= 0 ? `+${activeNode.delta}` : activeNode.delta})
                    </span>
                  )}
                  {activeNode.gameCode && (
                    <span className="font-mono text-[11px] text-stone-400">
                      #{activeNode.gameCode}
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-stone-400 text-[11px]">
                  {chartData.matchCount > 0
                    ? 'Survolez ou touchez un point pour voir le détail.'
                    : 'Aucun match enregistré sur cette période.'}
                </span>
              )}
              <span className="text-[11px] text-stone-400 font-mono">
                Min {chartData.periodMin} · Max {chartData.periodMax}
              </span>
            </div>

            {/* Responsive SVG Line Chart */}
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartData.W} ${chartData.H}`}
                className="w-full h-auto min-w-[300px] select-none cursor-crosshair"
                role="img"
                aria-label="Graphique d'évolution du score Elo"
                onMouseMove={(e) => {
                  if (chartData.matchCount === 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const svgX = ((e.clientX - rect.left) / rect.width) * chartData.W;
                  const clamped = Math.max(
                    chartData.padL,
                    Math.min(chartData.padL + chartData.plotW, svgX)
                  );
                  const ratio = (clamped - chartData.padL) / chartData.plotW;
                  const rawIdx = Math.round(ratio * (chartData.nodes.length - 1));
                  const minIdx = chartData.matchCount > 0 ? 1 : 0;
                  setHoveredIdx(Math.max(minIdx, Math.min(chartData.nodes.length - 1, rawIdx)));
                }}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={(e) => {
                  if (chartData.matchCount === 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const svgX = ((e.clientX - rect.left) / rect.width) * chartData.W;
                  const clamped = Math.max(
                    chartData.padL,
                    Math.min(chartData.padL + chartData.plotW, svgX)
                  );
                  const ratio = (clamped - chartData.padL) / chartData.plotW;
                  const rawIdx = Math.round(ratio * (chartData.nodes.length - 1));
                  const minIdx = chartData.matchCount > 0 ? 1 : 0;
                  setHoveredIdx(Math.max(minIdx, Math.min(chartData.nodes.length - 1, rawIdx)));
                }}
              >
                <defs>
                  <linearGradient id="eloAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0d9488" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#0d9488" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {/* Horizontal grid lines + Y labels */}
                {chartData.yTicks.map((val) => {
                  const y =
                    chartData.padT +
                    (1 - (val - chartData.yMin) / chartData.ySpan) * chartData.plotH;
                  return (
                    <g key={val}>
                      <line
                        x1={chartData.padL}
                        y1={y}
                        x2={chartData.W - chartData.padR}
                        y2={y}
                        stroke="#e7e5e4"
                        strokeWidth="1"
                      />
                      <text
                        x={chartData.padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        fill="#78716c"
                        fontSize="11"
                        fontFamily="monospace"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {/* 1200 Elo baseline dashed line */}
                {chartData.baselineY >= chartData.padT &&
                  chartData.baselineY <= chartData.padT + chartData.plotH && (
                    <line
                      x1={chartData.padL}
                      y1={chartData.baselineY}
                      x2={chartData.W - chartData.padR}
                      y2={chartData.baselineY}
                      stroke="#d97706"
                      strokeOpacity="0.45"
                      strokeDasharray="4 4"
                      strokeWidth="1.2"
                    />
                  )}

                {/* Area fill */}
                {chartData.areaPath && <path d={chartData.areaPath} fill="url(#eloAreaGrad)" />}

                {/* Line */}
                {chartData.linePath && (
                  <path
                    d={chartData.linePath}
                    fill="none"
                    stroke="#0d9488"
                    strokeWidth={chartData.nodes.length > 250 ? '1.8' : '2.4'}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Static data points only when not overcrowded (<= 120 points) */}
                {chartData.nodes.length <= 120 &&
                  chartData.nodes.map((n, idx) => {
                    if (n.isAnchor && chartData.matchCount > 0) return null;
                    if (hoveredIdx === idx) return null;
                    const dotFill =
                      n.won === true ? '#0d9488' : n.won === false ? '#e11d48' : '#78716c';
                    return (
                      <circle
                        key={idx}
                        cx={n.x}
                        cy={n.y}
                        r={chartData.nodes.length > 60 ? 2 : chartData.nodes.length > 25 ? 2.8 : 3.8}
                        fill={dotFill}
                        stroke="#ffffff"
                        strokeWidth={chartData.nodes.length > 60 ? '0.9' : '1.4'}
                      />
                    );
                  })}

                {/* Active hover vertical guide + highlighted point (works smoothly even at 1000 points) */}
                {activeNode && (
                  <g className="pointer-events-none">
                    <line
                      x1={activeNode.x}
                      y1={chartData.padT}
                      x2={activeNode.x}
                      y2={chartData.padT + chartData.plotH}
                      stroke="#78716c"
                      strokeOpacity="0.35"
                      strokeDasharray="3 3"
                      strokeWidth="1"
                    />
                    <circle
                      cx={activeNode.x}
                      cy={activeNode.y}
                      r={5.5}
                      fill={
                        activeNode.won === true
                          ? '#0d9488'
                          : activeNode.won === false
                            ? '#e11d48'
                            : '#78716c'
                      }
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                  </g>
                )}

                {/* X-axis date labels */}
                {chartData.xLabels.map((lbl, idx) => (
                  <text
                    key={idx}
                    x={lbl.x}
                    y={chartData.H - 8}
                    textAnchor={idx === 0 ? 'start' : idx === 2 ? 'end' : 'middle'}
                    fill="#78716c"
                    fontSize="11"
                  >
                    {formatShortDate(lbl.ts)}
                  </text>
                ))}
              </svg>
            </div>
          </div>
        )}

        {/* Recent Ranked Matches */}
        <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-5 sm:p-7 shadow-lg shadow-stone-300/25 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-stone-900 flex items-center gap-2">
              <History className="w-5 h-5 text-teal-600" />
              Dernières parties classées
            </h2>
            <button
              type="button"
              onClick={() => onOpenHistory(entityType, entityId)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 px-3 py-1.5 text-xs font-bold text-teal-800 transition cursor-pointer"
            >
              Voir tout l&apos;historique →
            </button>
          </div>

          {profile.recentGames.length === 0 ? (
            <div className="text-center py-8 text-sm text-stone-400">
              Aucune partie classée enregistrée pour le moment.
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {profile.recentGames.map((g) => (
                <div
                  key={`${g.gameId}-${g.finishedAt}`}
                  className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`text-xs font-extrabold px-2.5 py-1 rounded-full shrink-0 ${
                        g.won ? 'bg-teal-100 text-teal-800' : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {g.won ? 'Victoire' : 'Défaite'}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-stone-800 truncate">
                        Avec <span className="text-teal-800">{g.partnerName}</span>
                        <span className="text-stone-400 font-normal mx-1.5">vs</span>
                        <span className="text-indigo-800">
                          {g.opponentNames.join(' & ') || 'Adversaires'}
                        </span>
                      </div>
                      <div className="text-[11px] text-stone-400">
                        {new Date(g.finishedAt).toLocaleDateString('fr-CA', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 font-mono">
                    <span className="text-sm font-extrabold text-stone-800">
                      <span className={g.won ? 'text-teal-700' : 'text-stone-600'}>
                        {g.myTeamScore}
                      </span>
                      <span className="text-stone-400 mx-1">-</span>
                      <span className={!g.won ? 'text-indigo-700' : 'text-stone-600'}>
                        {g.oppTeamScore}
                      </span>
                    </span>
                    <span
                      className={`text-xs font-extrabold px-2 py-0.5 rounded-lg min-w-[54px] text-center ${
                        g.delta >= 0
                          ? 'bg-teal-50 text-teal-700 border border-teal-200'
                          : 'bg-rose-50 text-rose-600 border border-rose-200'
                      }`}
                    >
                      {g.delta >= 0 ? `+${g.delta}` : g.delta}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
