import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Crown,
  Download,
  ExternalLink,
  Filter,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trophy,
  User,
  X,
} from 'lucide-react';
import {
  type MatchHistoryComposition,
  type MatchHistoryForfeitFilter,
  type MatchHistoryItem,
  type MatchHistoryPeriod,
  type MatchHistoryPlayer,
  type MatchHistoryResponse,
  type MatchHistoryResultFilter,
  type MatchHistorySort,
  type Suit,
  SUIT_NAMES_FR,
  type UserProfile,
} from '../../shared/types';
import { getRankForElo } from '../../shared/ranks';
import { apiGetGameRounds, apiGetMatchHistory } from '../api';
import { RankIcon } from '../components/RankBadge';
import { SuitEmblem } from '../components/SuitEmblem';

interface HistoryPageProps {
  currentUser: UserProfile;
  initialPlayer?: { type: 'user' | 'ai'; id: string } | null;
  onBack: () => void;
  onOpenGame: (code: string) => void;
  onOpenProfile: (type: 'user' | 'ai', id: string) => void;
}

type MarginPreset = 'all' | 'close5' | 'min10' | 'min20' | 'min30' | 'min40';

interface RoundDetailRow {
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
}

function formatDuration(ms: number | null): string {
  if (!ms || ms <= 0) return '—';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec} s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return `${mins} min${secs > 0 ? ` ${secs.toString().padStart(2, '0')} s` : ''}`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs} h ${remMins.toString().padStart(2, '0')}`;
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('fr-CA', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildPageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({
  currentUser,
  initialPlayer = null,
  onBack,
  onOpenGame,
  onOpenProfile,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedPlayerKey, setSelectedPlayerKey] = useState<string>(
    initialPlayer ? `${initialPlayer.type}:${initialPlayer.id}` : ''
  );
  const [resultFilter, setResultFilter] = useState<MatchHistoryResultFilter>('all');
  const [composition, setComposition] = useState<MatchHistoryComposition>('all');
  const [period, setPeriod] = useState<MatchHistoryPeriod>('all');
  const [forfeitFilter, setForfeitFilter] = useState<MatchHistoryForfeitFilter>('all');
  const [marginPreset, setMarginPreset] = useState<MarginPreset>('all');
  const [sort, setSort] = useState<MatchHistorySort>('date_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [data, setData] = useState<MatchHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  // Expanded match round details cache
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const [roundsCache, setRoundsCache] = useState<Record<string, RoundDetailRow[]>>({});
  const [loadingRoundsCode, setLoadingRoundsCode] = useState<string | null>(null);

  // Sync if initialPlayer prop changes via navigation
  useEffect(() => {
    setSelectedPlayerKey(initialPlayer ? `${initialPlayer.type}:${initialPlayer.id}` : '');
    setResultFilter('all');
    setPage(1);
  }, [initialPlayer?.type, initialPlayer?.id]);

  // Debounce search input
  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 280);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  const parsedPlayer = useMemo(() => {
    if (!selectedPlayerKey || !selectedPlayerKey.includes(':')) return null;
    const idx = selectedPlayerKey.indexOf(':');
    const type = selectedPlayerKey.slice(0, idx);
    const id = selectedPlayerKey.slice(idx + 1);
    if ((type === 'user' || type === 'ai') && id) {
      return { type: type as 'user' | 'ai', id };
    }
    return null;
  }, [selectedPlayerKey]);

  const marginBounds = useMemo(() => {
    switch (marginPreset) {
      case 'close5':
        return { minMargin: undefined, maxMargin: 5 };
      case 'min10':
        return { minMargin: 10, maxMargin: undefined };
      case 'min20':
        return { minMargin: 20, maxMargin: undefined };
      case 'min30':
        return { minMargin: 30, maxMargin: undefined };
      case 'min40':
        return { minMargin: 40, maxMargin: undefined };
      default:
        return { minMargin: undefined, maxMargin: undefined };
    }
  }, [marginPreset]);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiGetMatchHistory({
        page,
        pageSize,
        q: debouncedQuery || undefined,
        playerType: parsedPlayer?.type,
        playerId: parsedPlayer?.id,
        result: parsedPlayer ? resultFilter : 'all',
        composition,
        period,
        forfeit: forfeitFilter,
        minMargin: marginBounds.minMargin,
        maxMargin: marginBounds.maxMargin,
        sort,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de charger l'historique.");
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    debouncedQuery,
    parsedPlayer,
    resultFilter,
    composition,
    period,
    forfeitFilter,
    marginBounds.minMargin,
    marginBounds.maxMargin,
    sort,
    refreshNonce,
  ]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const isMyGamesActive = selectedPlayerKey === `user:${currentUser.id}`;

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (debouncedQuery) n += 1;
    if (parsedPlayer) n += 1;
    if (parsedPlayer && resultFilter !== 'all') n += 1;
    if (composition !== 'all') n += 1;
    if (period !== 'all') n += 1;
    if (forfeitFilter !== 'all') n += 1;
    if (marginPreset !== 'all') n += 1;
    if (sort !== 'date_desc') n += 1;
    return n;
  }, [
    debouncedQuery,
    parsedPlayer,
    resultFilter,
    composition,
    period,
    forfeitFilter,
    marginPreset,
    sort,
  ]);

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setSelectedPlayerKey('');
    setResultFilter('all');
    setComposition('all');
    setPeriod('all');
    setForfeitFilter('all');
    setMarginPreset('all');
    setSort('date_desc');
    setPage(1);
  };

  const toggleExpandMatch = async (code: string) => {
    if (expandedCode === code) {
      setExpandedCode(null);
      return;
    }
    setExpandedCode(code);
    if (roundsCache[code]) return;
    setLoadingRoundsCode(code);
    try {
      const res = await apiGetGameRounds(code);
      setRoundsCache((prev) => ({ ...prev, [code]: res.rounds }));
    } catch {
      setRoundsCache((prev) => ({ ...prev, [code]: [] }));
    } finally {
      setLoadingRoundsCode((cur) => (cur === code ? null : cur));
    }
  };

  const handleExportCsv = () => {
    if (!data || data.games.length === 0) return;
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = [
      'Code',
      'Date',
      'Équipe A (N/S)',
      'Équipe B (E/O)',
      'Score A',
      'Score B',
      'Écart',
      'Rondes',
      'Durée',
      'Gagnant',
      'Forfait',
    ];
    const rows = data.games.map((g) => {
      const teamA = g.players.filter((p) => p.team === 0).map((p) => p.username).join(' & ');
      const teamB = g.players.filter((p) => p.team === 1).map((p) => p.username).join(' & ');
      return [
        g.code,
        new Date(g.finishedAt ?? g.createdAt).toISOString(),
        teamA,
        teamB,
        g.team0Score,
        g.team1Score,
        g.margin,
        g.roundsPlayed,
        formatDuration(g.durationMs),
        g.winningTeam === 0 ? 'Équipe A' : g.winningTeam === 1 ? 'Équipe B' : '—',
        g.forfeitTeam !== null ? 'Oui' : 'Non',
      ]
        .map(esc)
        .join(',');
    });
    const csv = '\uFEFF' + [header.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kaiser-historique-page-${data.page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const humansList = useMemo(
    () => (data?.competitors ?? []).filter((c) => c.type === 'user'),
    [data?.competitors]
  );
  const aisList = useMemo(
    () => (data?.competitors ?? []).filter((c) => c.type === 'ai'),
    [data?.competitors]
  );

  const selectedPlayerName = useMemo(() => {
    if (!parsedPlayer || !data) return null;
    return (
      data.competitors.find((c) => c.type === parsedPlayer.type && c.id === parsedPlayer.id)
        ?.name ?? null
    );
  }, [parsedPlayer, data]);

  const renderPlayerChip = (p: MatchHistoryPlayer, isWinningTeam: boolean) => {
    const rank = p.eloAfter != null ? getRankForElo(p.eloAfter) : null;
    const isHighlighted =
      parsedPlayer !== null && p.entityType === parsedPlayer.type && p.entityId === parsedPlayer.id;

    return (
      <button
        key={p.seat}
        type="button"
        disabled={!p.entityType || !p.entityId}
        onClick={(e) => {
          e.stopPropagation();
          if (p.entityType && p.entityId) {
            onOpenProfile(p.entityType, p.entityId);
          }
        }}
        className={`inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-xs transition cursor-pointer disabled:cursor-default ${
          isHighlighted
            ? 'bg-amber-100 border border-amber-300 text-amber-950 font-extrabold'
            : isWinningTeam
              ? 'hover:bg-teal-100/70 text-stone-900 font-bold'
              : 'hover:bg-stone-100 text-stone-600 font-medium'
        }`}
      >
        {rank && <RankIcon rank={rank} className="w-3.5 h-3.5 shrink-0" />}
        <span className="truncate max-w-[105px]">{p.username}</span>
        {p.isBot && <Bot className="w-3 h-3 text-indigo-500 shrink-0" />}
        {p.delta !== null && (
          <span
            className={`font-mono text-[10px] font-bold ${
              p.delta >= 0 ? 'text-teal-700' : 'text-rose-600'
            }`}
          >
            {p.delta >= 0 ? `+${p.delta}` : p.delta}
          </span>
        )}
      </button>
    );
  };

  const renderExpandedDetails = (g: MatchHistoryItem) => {
    const rounds = roundsCache[g.code];
    const isLoadingRounds = loadingRoundsCode === g.code;
    const seatName = (seat: number) =>
      g.players.find((p) => p.seat === seat)?.username ?? `Siège ${seat + 1}`;

    return (
      <div className="bg-stone-50/90 border-t border-stone-200/80 px-3 sm:px-5 py-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-xs text-stone-600">
            <span className="font-mono font-bold text-stone-900">Partie #{g.code}</span>
            <span>· {formatDate(g.finishedAt ?? g.createdAt)}</span>
            {g.durationMs && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-stone-400" />
                {formatDuration(g.durationMs)}
              </span>
            )}
            {g.forfeitTeam !== null && (
              <span className="rounded-full bg-rose-100 text-rose-700 px-2 py-0.5 text-[11px] font-bold">
                Terminée par forfait
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenGame(g.code);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-teal-50 border border-stone-200 hover:border-teal-300 px-3 py-1.5 text-xs font-bold text-stone-700 hover:text-teal-800 transition cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Ouvrir le résumé de table
          </button>
        </div>

        {/* Elo Before -> After for all 4 players */}
        {g.players.some((p) => p.eloBefore !== null && p.eloAfter !== null) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {g.players.map((p) => (
              <div
                key={p.seat}
                className="rounded-xl bg-white border border-stone-200/90 px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      p.team === 0 ? 'bg-teal-500' : 'bg-indigo-500'
                    }`}
                  />
                  <span className="font-bold text-stone-800 truncate">{p.username}</span>
                  {p.isBot && <Bot className="w-3 h-3 text-indigo-500 shrink-0" />}
                </div>
                {p.eloBefore !== null && p.eloAfter !== null && p.delta !== null ? (
                  <span className="font-mono text-[11px] shrink-0">
                    <span className="text-stone-400">{p.eloBefore}→</span>
                    <strong className="text-stone-900">{p.eloAfter}</strong>{' '}
                    <span
                      className={p.delta >= 0 ? 'text-teal-700 font-bold' : 'text-rose-600 font-bold'}
                    >
                      ({p.delta >= 0 ? `+${p.delta}` : p.delta})
                    </span>
                  </span>
                ) : (
                  <span className="text-stone-400">—</span>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Round-by-round breakdown */}
        {isLoadingRounds ? (
          <div className="flex items-center justify-center py-4 text-xs text-stone-500 gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
            Chargement des rondes…
          </div>
        ) : rounds && rounds.length > 0 ? (
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/80 text-[11px] uppercase text-stone-400">
                  <th className="py-2 px-3">Ronde</th>
                  <th className="py-2 px-3">Mise</th>
                  <th className="py-2 px-3 text-center">Atout</th>
                  <th className="py-2 px-3 text-center">Levées</th>
                  <th className="py-2 px-3 text-center">+5 / -3</th>
                  <th className="py-2 px-3 text-center">Pts manche</th>
                  <th className="py-2 px-3 text-right">Cumulatif</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rounds.map((r) => {
                  const bidderTeam = r.bidder_seat % 2;
                  const suit = r.trump_suit as Suit | null;
                  return (
                    <tr key={r.round_number} className="hover:bg-stone-50/60">
                      <td className="py-2 px-3 font-extrabold text-stone-700">
                        R{r.round_number}
                      </td>
                      <td className="py-2 px-3">
                        <span className="font-semibold text-stone-800">
                          {seatName(r.bidder_seat)}
                        </span>{' '}
                        <span
                          className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                            r.bid_succeeded === 1
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {r.bid_amount} {r.bid_succeeded === 1 ? '✓' : '✗'}
                        </span>
                        <span className="ml-1 text-[10px] text-stone-400">
                          ({bidderTeam === 0 ? 'Éq. A' : 'Éq. B'})
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center">
                        {suit ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-stone-700">
                            <SuitEmblem suit={suit} appearance={g.appearance} className="w-4 h-4" />
                            <span className="hidden sm:inline">{SUIT_NAMES_FR[suit]}</span>
                          </span>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-center font-mono">
                        <span className="text-teal-700 font-bold">{r.team0_tricks}</span>
                        <span className="text-stone-400 mx-1">-</span>
                        <span className="text-indigo-700 font-bold">{r.team1_tricks}</span>
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-[11px]">
                        <span className="inline-flex items-center gap-1">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              r.five_hearts_team === 0
                                ? 'bg-teal-50 text-teal-700'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                          >
                            +5 {r.five_hearts_team === 0 ? 'A' : 'B'}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              r.three_spades_team === 0
                                ? 'bg-teal-50 text-teal-700'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                          >
                            -3 {r.three_spades_team === 0 ? 'A' : 'B'}
                          </span>
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center font-mono font-bold">
                        <span className={r.team0_round_pts >= 0 ? 'text-teal-700' : 'text-rose-600'}>
                          {r.team0_round_pts >= 0 ? `+${r.team0_round_pts}` : r.team0_round_pts}
                        </span>
                        <span className="text-stone-400 mx-1">/</span>
                        <span className={r.team1_round_pts >= 0 ? 'text-indigo-700' : 'text-rose-600'}>
                          {r.team1_round_pts >= 0 ? `+${r.team1_round_pts}` : r.team1_round_pts}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-extrabold">
                        <span className="text-teal-700">{r.team0_total}</span>
                        <span className="text-stone-400 mx-1">-</span>
                        <span className="text-indigo-700">{r.team1_total}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-xs text-stone-400 text-center py-2">
            Aucun détail de ronde enregistré pour cette partie.
          </div>
        )}
      </div>
    );
  };

  const summary = data?.summary;
  const pageNumbers = data ? buildPageNumbers(data.page, data.totalPages) : [];
  const startItem = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0;
  const endItem = data ? Math.min(data.page * data.pageSize, data.total) : 0;

  return (
    <div className="min-h-screen friendly-bg pb-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 space-y-5">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-3.5 py-2 text-sm font-bold text-stone-700 shadow-xs transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Retour
            </button>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900 flex items-center gap-2">
                <History className="w-6 h-6 text-teal-600" />
                Historique des matchs
              </h1>
              <p className="text-xs sm:text-sm text-stone-500">
                Consultez, filtrez et analysez toutes les parties classées.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!data || data.games.length === 0}
              onClick={handleExportCsv}
              title="Exporter la page affichée en fichier CSV"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-stone-100 disabled:opacity-45 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-bold text-stone-700 shadow-xs transition cursor-pointer"
            >
              <Download className="w-4 h-4 text-teal-600" />
              <span className="hidden sm:inline">Exporter CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setRefreshNonce((n) => n + 1)}
              title="Actualiser"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-bold text-stone-700 shadow-xs transition cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 text-teal-600 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
          </div>
        </div>

        {/* Filters & Tools Card */}
        <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-4 sm:p-5 shadow-md shadow-stone-300/20 space-y-3.5">
          {/* Row 1: Quick scope + Period pills + Reset */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-stone-100 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPlayerKey('');
                    setResultFilter('all');
                    setPage(1);
                  }}
                  className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                    !selectedPlayerKey
                      ? 'bg-white text-teal-700 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Toutes les parties
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPlayerKey(`user:${currentUser.id}`);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 transition cursor-pointer ${
                    isMyGamesActive
                      ? 'bg-white text-teal-700 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  Mes parties
                </button>
              </div>

              <div className="inline-flex flex-wrap rounded-xl bg-stone-100 p-1 text-xs font-bold">
                {(
                  [
                    ['all', 'Tout'],
                    ['24h', '24 h'],
                    ['7d', '7 j'],
                    ['30d', '30 j'],
                    ['365d', '1 an'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setPeriod(val);
                      setPage(1);
                    }}
                    className={`rounded-lg px-2.5 py-1.5 transition cursor-pointer ${
                      period === val
                        ? 'bg-white text-teal-700 shadow-2xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  showAdvanced || forfeitFilter !== 'all' || marginPreset !== 'all'
                    ? 'bg-teal-50 border-teal-300 text-teal-800'
                    : 'bg-stone-50 border-stone-200 text-stone-600 hover:bg-stone-100'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Plus de filtres
              </button>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Réinitialiser ({activeFilterCount})
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Search + Player + Composition + Sort */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {/* Search box */}
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Code ou nom de joueur…"
                className="w-full rounded-xl bg-stone-50 border border-stone-200 pl-9 pr-8 py-2 text-xs sm:text-sm text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-500/35 focus:border-teal-500"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Effacer la recherche"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Competitor filter */}
            <select
              value={selectedPlayerKey}
              onChange={(e) => {
                setSelectedPlayerKey(e.target.value);
                if (!e.target.value) setResultFilter('all');
                setPage(1);
              }}
              aria-label="Filtrer par joueur"
              className="w-full rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-500/35 focus:border-teal-500 cursor-pointer"
            >
              <option value="">Joueur : Tous</option>
              {humansList.length > 0 && (
                <optgroup label="Humains">
                  {humansList.map((u) => (
                    <option key={`user:${u.id}`} value={`user:${u.id}`}>
                      {u.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {aisList.length > 0 && (
                <optgroup label="IA">
                  {aisList.map((a) => (
                    <option key={`ai:${a.id}`} value={`ai:${a.id}`}>
                      🤖 {a.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            {/* Composition filter */}
            <select
              value={composition}
              onChange={(e) => {
                setComposition(e.target.value as MatchHistoryComposition);
                setPage(1);
              }}
              aria-label="Type de table"
              className="w-full rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-500/35 focus:border-teal-500 cursor-pointer"
            >
              <option value="all">Table : Toutes</option>
              <option value="with_humans">Avec au moins 1 humain</option>
              <option value="humans_only">100 % humains</option>
              <option value="ai_only">100 % IA</option>
            </select>

            {/* Sort order */}
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as MatchHistorySort);
                setPage(1);
              }}
              aria-label="Ordre de tri"
              className="w-full rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-500/35 focus:border-teal-500 cursor-pointer"
            >
              <option value="date_desc">Tri : Plus récentes</option>
              <option value="date_asc">Tri : Plus anciennes</option>
              <option value="margin_desc">Tri : Plus grand écart</option>
              <option value="margin_asc">Tri : Plus serrées</option>
              <option value="rounds_asc">Tri : Plus rapides (rondes)</option>
              <option value="rounds_desc">Tri : Plus longues (rondes)</option>
              <option value="score_desc">Tri : Plus haut pointage</option>
            </select>
          </div>

          {/* Player Result Filter Pill Row (when a player is selected) */}
          {parsedPlayer && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span className="text-xs font-bold text-stone-500 inline-flex items-center gap-1">
                <Filter className="w-3.5 h-3.5 text-teal-600" />
                Résultat pour <strong className="text-stone-800">{selectedPlayerName ?? 'ce joueur'}</strong> :
              </span>
              <div className="inline-flex rounded-xl bg-stone-100 p-1 text-xs font-bold">
                {(
                  [
                    ['all', 'Tous'],
                    ['win', 'Victoires'],
                    ['loss', 'Défaites'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setResultFilter(val);
                      setPage(1);
                    }}
                    className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                      resultFilter === val
                        ? 'bg-white text-teal-700 shadow-2xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Advanced Filters Row (Forfeit + Spread + Page size) */}
          {showAdvanced && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-stone-100">
              <select
                value={marginPreset}
                onChange={(e) => {
                  setMarginPreset(e.target.value as MarginPreset);
                  setPage(1);
                }}
                aria-label="Filtrer par écart de points"
                className="w-full rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-500/35 focus:border-teal-500 cursor-pointer"
              >
                <option value="all">Écart : Tous</option>
                <option value="close5">Serrées (écart ≤ 5 pts)</option>
                <option value="min10">Écart ≥ 10 pts</option>
                <option value="min20">Écart ≥ 20 pts</option>
                <option value="min30">Écart ≥ 30 pts</option>
                <option value="min40">Écart ≥ 40 pts</option>
              </select>

              <select
                value={forfeitFilter}
                onChange={(e) => {
                  setForfeitFilter(e.target.value as MatchHistoryForfeitFilter);
                  setPage(1);
                }}
                aria-label="Filtrer les forfaits"
                className="w-full rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-500/35 focus:border-teal-500 cursor-pointer"
              >
                <option value="all">Forfaits : Tous</option>
                <option value="exclude">Sans forfait</option>
                <option value="only">Forfaits seulement</option>
              </select>

              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="Nombre de parties par page"
                className="w-full rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-500/35 focus:border-teal-500 cursor-pointer"
              >
                <option value={10}>10 parties par page</option>
                <option value={20}>20 parties par page</option>
                <option value={50}>50 parties par page</option>
              </select>
            </div>
          )}
        </div>

        {/* Live Filtered Summary KPIs */}
        {summary && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white/95 border border-stone-200/90 p-3.5 sm:p-4 shadow-xs">
              <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                Parties trouvées
              </div>
              <div className="text-2xl font-extrabold font-mono text-stone-900 mt-1">
                {summary.totalMatches}
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">
                {summary.forfeitCount > 0
                  ? `dont ${summary.forfeitCount} forfait${summary.forfeitCount > 1 ? 's' : ''}`
                  : 'Aucun forfait'}
              </div>
            </div>

            {parsedPlayer && summary.playerWins !== null && summary.playerLosses !== null ? (
              <>
                <div className="rounded-2xl bg-white/95 border border-stone-200/90 p-3.5 sm:p-4 shadow-xs">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                    Bilan ({selectedPlayerName ?? 'Joueur'})
                  </div>
                  <div className="text-2xl font-extrabold font-mono mt-1">
                    <span className="text-teal-700">{summary.playerWins}V</span>
                    <span className="text-stone-300 mx-1.5">-</span>
                    <span className="text-rose-600">{summary.playerLosses}D</span>
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    {summary.playerWins + summary.playerLosses > 0
                      ? `${Math.round(
                          (summary.playerWins / (summary.playerWins + summary.playerLosses)) * 100
                        )} % de victoires`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-2xl bg-white/95 border border-stone-200/90 p-3.5 sm:p-4 shadow-xs">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                    Variation Elo nette
                  </div>
                  <div
                    className={`text-2xl font-extrabold font-mono mt-1 ${
                      (summary.playerNetElo ?? 0) >= 0 ? 'text-teal-700' : 'text-rose-600'
                    }`}
                  >
                    {(summary.playerNetElo ?? 0) >= 0
                      ? `+${summary.playerNetElo ?? 0}`
                      : summary.playerNetElo}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    Sur la sélection actuelle
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-2xl bg-white/95 border border-stone-200/90 p-3.5 sm:p-4 shadow-xs">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                    Rondes moyennes
                  </div>
                  <div className="text-2xl font-extrabold font-mono text-stone-900 mt-1">
                    {summary.avgRounds ?? '—'}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">Par partie classée</div>
                </div>
                <div className="rounded-2xl bg-white/95 border border-stone-200/90 p-3.5 sm:p-4 shadow-xs">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                    Écart moyen
                  </div>
                  <div className="text-2xl font-extrabold font-mono text-stone-900 mt-1">
                    {summary.avgMargin !== null ? `${summary.avgMargin} pts` : '—'}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    {summary.maxMargin !== null ? `Record : ${summary.maxMargin} pts` : '—'}
                  </div>
                </div>
              </>
            )}

            <div className="rounded-2xl bg-white/95 border border-stone-200/90 p-3.5 sm:p-4 shadow-xs">
              <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                Durée moyenne
              </div>
              <div className="text-2xl font-extrabold font-mono text-stone-900 mt-1">
                {formatDuration(summary.avgDurationMs)}
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">Du début à la fin</div>
            </div>
          </div>
        )}

        {/* Results Card */}
        <div className="rounded-3xl bg-white/95 border border-stone-200/90 shadow-lg shadow-stone-300/25 overflow-hidden">
          {error ? (
            <div className="p-10 text-center text-sm text-rose-600 font-semibold">{error}</div>
          ) : loading && !data ? (
            <div className="p-14 flex flex-col items-center justify-center gap-3 text-stone-500">
              <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
              <span className="text-sm font-medium">Chargement de l&apos;historique…</span>
            </div>
          ) : !data || data.games.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Trophy className="w-10 h-10 text-stone-300 mx-auto" />
              <p className="text-sm font-semibold text-stone-500">
                Aucune partie ne correspond à vos filtres.
              </p>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold px-4 py-2 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Réinitialiser les filtres
                </button>
              )}
            </div>
          ) : (
            <div className={loading ? 'opacity-65 transition-opacity' : ''}>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] uppercase text-stone-400">
                      <th className="py-3 px-4">Code</th>
                      <th className="py-3 px-3">Équipe A (N/S)</th>
                      <th className="py-3 px-3">Équipe B (E/O)</th>
                      <th className="py-3 px-3 text-center">Pointage</th>
                      <th className="py-3 px-3 text-center">Écart</th>
                      <th className="py-3 px-3 text-center">Rondes</th>
                      <th className="py-3 px-3 text-right">Date</th>
                      <th className="py-3 px-4 text-right">Détails</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {data.games.map((g) => {
                      const teamA = g.players.filter((p) => p.team === 0);
                      const teamB = g.players.filter((p) => p.team === 1);
                      const isExpanded = expandedCode === g.code;
                      return (
                        <React.Fragment key={g.id}>
                          <tr
                            onClick={() => toggleExpandMatch(g.code)}
                            className={`transition cursor-pointer ${
                              isExpanded ? 'bg-teal-50/40' : 'hover:bg-stone-50/80'
                            }`}
                          >
                            <td className="py-3 px-4 font-mono font-bold text-stone-900 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span>{g.code}</span>
                                {g.forfeitTeam !== null && (
                                  <span
                                    title="Forfait"
                                    className="rounded bg-rose-100 text-rose-700 px-1.5 py-0.5 text-[10px] font-sans font-bold"
                                  >
                                    Forfait
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex flex-wrap items-center gap-1">
                                {g.winningTeam === 0 && (
                                  <Crown className="w-4 h-4 text-amber-500 shrink-0" />
                                )}
                                {teamA.map((p) => renderPlayerChip(p, g.winningTeam === 0))}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex flex-wrap items-center gap-1">
                                {g.winningTeam === 1 && (
                                  <Crown className="w-4 h-4 text-amber-500 shrink-0" />
                                )}
                                {teamB.map((p) => renderPlayerChip(p, g.winningTeam === 1))}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-extrabold whitespace-nowrap">
                              <span className="text-teal-700">{g.team0Score}</span>
                              <span className="text-stone-400 mx-1.5">-</span>
                              <span className="text-indigo-700">{g.team1Score}</span>
                            </td>
                            <td className="py-3 px-3 text-center font-mono text-xs text-stone-500 whitespace-nowrap">
                              ±{g.margin}
                            </td>
                            <td className="py-3 px-3 text-center font-mono text-xs text-stone-600">
                              {g.roundsPlayed}
                            </td>
                            <td className="py-3 px-3 text-right text-xs text-stone-400 whitespace-nowrap">
                              {formatDate(g.finishedAt ?? g.createdAt)}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleExpandMatch(g.code);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-stone-100 hover:bg-stone-200 px-2.5 py-1 text-xs font-bold text-stone-700 transition cursor-pointer"
                              >
                                {isExpanded ? (
                                  <>
                                    Masquer
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  </>
                                ) : (
                                  <>
                                    Rondes
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  </>
                                )}
                              </button>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr>
                              <td colSpan={8} className="p-0">
                                {renderExpandedDetails(g)}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Compact Card List */}
              <div className="md:hidden divide-y divide-stone-100">
                {data.games.map((g) => {
                  const teamA = g.players.filter((p) => p.team === 0);
                  const teamB = g.players.filter((p) => p.team === 1);
                  const isExpanded = expandedCode === g.code;
                  return (
                    <div key={g.id}>
                      <div
                        onClick={() => toggleExpandMatch(g.code)}
                        className={`p-3.5 space-y-2.5 transition cursor-pointer ${
                          isExpanded ? 'bg-teal-50/40' : 'hover:bg-stone-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-extrabold text-xs text-stone-900">
                              #{g.code}
                            </span>
                            <span className="text-[11px] text-stone-400">
                              {formatDate(g.finishedAt ?? g.createdAt)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {g.forfeitTeam !== null && (
                              <span className="rounded bg-rose-100 text-rose-700 px-1.5 py-0.5 text-[10px] font-bold">
                                Forfait
                              </span>
                            )}
                            <span className="font-mono text-sm font-extrabold">
                              <span className="text-teal-700">{g.team0Score}</span>
                              <span className="text-stone-400 mx-1">-</span>
                              <span className="text-indigo-700">{g.team1Score}</span>
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            {g.winningTeam === 0 && (
                              <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            )}
                            {teamA.map((p) => renderPlayerChip(p, g.winningTeam === 0))}
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            {g.winningTeam === 1 && (
                              <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            )}
                            {teamB.map((p) => renderPlayerChip(p, g.winningTeam === 1))}
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-stone-400">
                          <span>
                            {g.roundsPlayed} rondes · écart ±{g.margin}
                          </span>
                          <span className="inline-flex items-center gap-1 font-bold text-teal-700">
                            {isExpanded ? 'Masquer' : 'Voir les rondes'}
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </span>
                        </div>
                      </div>
                      {isExpanded && renderExpandedDetails(g)}
                    </div>
                  );
                })}
              </div>

              {/* Pagination Bar */}
              <div className="border-t border-stone-200 bg-stone-50/70 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-stone-500">
                  Affichage{' '}
                  <strong className="text-stone-800">
                    {startItem}–{endItem}
                  </strong>{' '}
                  sur <strong className="text-stone-800">{data.total}</strong> parties
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={data.page <= 1}
                    onClick={() => {
                      setPage(1);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    title="Première page"
                    aria-label="Première page"
                    className="w-8 h-8 rounded-lg bg-white hover:bg-stone-100 disabled:opacity-40 border border-stone-200 flex items-center justify-center text-stone-600 transition cursor-pointer disabled:cursor-default"
                  >
                    <ChevronsLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={data.page <= 1}
                    onClick={() => {
                      setPage((p) => Math.max(1, p - 1));
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    title="Page précédente"
                    aria-label="Page précédente"
                    className="w-8 h-8 rounded-lg bg-white hover:bg-stone-100 disabled:opacity-40 border border-stone-200 flex items-center justify-center text-stone-600 transition cursor-pointer disabled:cursor-default"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  {pageNumbers.map((pn, idx) =>
                    pn === 'ellipsis' ? (
                      <span key={`e-${idx}`} className="px-1.5 text-xs text-stone-400">
                        …
                      </span>
                    ) : (
                      <button
                        key={pn}
                        type="button"
                        onClick={() => {
                          setPage(pn);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className={`min-w-8 h-8 px-2 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                          pn === data.page
                            ? 'bg-teal-600 text-white shadow-2xs'
                            : 'bg-white hover:bg-stone-100 border border-stone-200 text-stone-700'
                        }`}
                      >
                        {pn}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    disabled={data.page >= data.totalPages}
                    onClick={() => {
                      setPage((p) => Math.min(data.totalPages, p + 1));
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    title="Page suivante"
                    aria-label="Page suivante"
                    className="w-8 h-8 rounded-lg bg-white hover:bg-stone-100 disabled:opacity-40 border border-stone-200 flex items-center justify-center text-stone-600 transition cursor-pointer disabled:cursor-default"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={data.page >= data.totalPages}
                    onClick={() => {
                      setPage(data.totalPages);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    title="Dernière page"
                    aria-label="Dernière page"
                    className="w-8 h-8 rounded-lg bg-white hover:bg-stone-100 disabled:opacity-40 border border-stone-200 flex items-center justify-center text-stone-600 transition cursor-pointer disabled:cursor-default"
                  >
                    <ChevronsRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
