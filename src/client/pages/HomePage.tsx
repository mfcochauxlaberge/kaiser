import React, { useEffect, useRef, useState } from 'react';
import {
  PlusCircle,
  ArrowRight,
  Trophy,
  History,
  Play,
  Users,
  BookOpen,
  LogOut,
  Eye,
  RefreshCw,
  Crown,
  Bot,
  Swords,
  Cpu,
  User,
  Download,
} from 'lucide-react';
import type { GameListItem, LeaderboardEntry, UserProfile } from '../../shared/types';
import {
  apiCreateGame,
  apiFindGameByCode,
  apiGetGames,
  apiGetLeaderboard,
  apiLogout,
} from '../api';
import { SuitEmblem } from '../components/SuitEmblem';

interface HomePageProps {
  user: UserProfile;
  onRefreshUser: () => void;
  onLogout: () => void;
  onOpenGame: (code: string) => void;
  onOpenCompetitive: () => void;
  onOpenCompetitiveParty: () => void;
  onOpenRules: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  user,
  onRefreshUser,
  onLogout,
  onOpenGame,
  onOpenCompetitive,
  onOpenCompetitiveParty,
  onOpenRules,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const [joining, setJoining] = useState(false);

  const [tab, setTab] = useState<'leaderboard' | 'active' | 'history'>('leaderboard');
  const [leaderboardFilter, setLeaderboardFilter] = useState<'all' | 'user' | 'ai'>('all');
  const [activeGames, setActiveGames] = useState<GameListItem[]>([]);
  const [finishedGames, setFinishedGames] = useState<GameListItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loadingLists, setLoadingLists] = useState(true);
  const [installPrompt, setInstallPrompt] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: string }>;
  } | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(
        e as unknown as {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: string }>;
        }
      );
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    setInstallPrompt(null);
  };

  const loadData = async () => {
    setLoadingLists(true);
    try {
      const [aRes, fRes, lRes] = await Promise.all([
        apiGetGames('active'),
        apiGetGames('finished'),
        apiGetLeaderboard(),
      ]);
      setActiveGames(aRes.games);
      setFinishedGames(fRes.games);
      setLeaderboard(lRes.entries);
    } catch {
      // ignore transient error
    } finally {
      setLoadingLists(false);
    }
  };

  useEffect(() => {
    onRefreshUser();
    loadData();
  }, []);

  const handleCreateGame = async () => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    setJoinError(null);
    try {
      const { code } = await apiCreateGame();
      onOpenGame(code);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Erreur lors de la création.');
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) return;
    setJoining(true);
    setJoinError(null);
    try {
      const { game } = await apiFindGameByCode(cleaned);
      onOpenGame(game.code);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Partie introuvable.');
    } finally {
      setJoining(false);
    }
  };

  const handleLogoutClick = async () => {
    await apiLogout();
    onLogout();
  };

  const winRate =
    user.rankedPlayed > 0 ? Math.round((user.rankedWon / user.rankedPlayed) * 100) : 0;

  return (
    <div className="min-h-screen friendly-bg pb-16">
      {/* Top Navbar */}
      <header className="border-b border-stone-200/80 bg-white/85 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#fdf8ec] border border-[#c7b89c] flex items-center justify-center shadow-xs">
              <SuitEmblem suit="FR" className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-stone-900 leading-none">
                <span className="text-teal-700">Kaiser</span>
              </h1>
              <p className="text-[11px] text-stone-500">Soirée de cartes · Objectif 40 pts</p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 px-3 py-2 text-xs sm:text-sm font-bold text-white shadow-xs transition cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Installer</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenRules}
              className="flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-700 transition cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-teal-600" />
              <span className="hidden sm:inline">Règles</span>
            </button>
            <div className="hidden md:flex items-center gap-2 rounded-xl bg-teal-50 border border-teal-200 px-3 py-1.5">
              <span className="w-2 h-2 rounded-full bg-teal-500" />
              <span className="text-sm font-bold text-teal-900">{user.username}</span>
              <span className="text-xs font-mono font-extrabold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-lg">
                {user.elo} Elo
              </span>
            </div>
            <button
              type="button"
              onClick={handleLogoutClick}
              title="Se déconnecter"
              className="flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-rose-50 border border-stone-200 hover:border-rose-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-600 hover:text-rose-700 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Déconnexion</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-7 space-y-7">
        {/* Hero: Create or Join by Code + Personal Stats */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Join / Create Card */}
          <div className="lg:col-span-2 rounded-3xl bg-white/95 border border-stone-200/90 p-6 sm:p-8 shadow-lg shadow-stone-300/25 flex flex-col justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 text-amber-800 px-3 py-1 text-xs font-bold mb-3">
                Salut {user.username} !
              </span>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
                Rejoindre ou ouvrir une table
              </h2>
              <p className="mt-1.5 text-sm text-stone-500">
                Entrez un code d&apos;invitation pour retrouver vos amis, ou créez une nouvelle
                table pour jouer ensemble (avec ou sans bots).
              </p>
            </div>

            <div className="mt-6 space-y-4">
              <form onSubmit={handleJoinByCode} className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Code de la partie (ex. K7M4P2)"
                  maxLength={8}
                  className="flex-1 rounded-2xl bg-stone-50 border border-stone-200 px-4 py-3.5 font-mono text-lg tracking-widest uppercase text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
                />
                <button
                  type="submit"
                  disabled={joining || !joinCode.trim()}
                  className="rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold px-6 py-3.5 shadow-sm transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  {joining ? 'Recherche...' : 'Rejoindre'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              {joinError && (
                <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700">
                  {joinError}
                </div>
              )}

              <div className="flex items-center gap-3 pt-1">
                <div className="h-px flex-1 bg-stone-200" />
                <span className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                  ou
                </span>
                <div className="h-px flex-1 bg-stone-200" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={onOpenCompetitive}
                  className="w-full rounded-2xl bg-gradient-to-r from-indigo-600 to-teal-600 hover:from-indigo-500 hover:to-teal-500 text-white font-extrabold py-3.5 px-4 shadow-md shadow-indigo-600/20 transition flex items-center justify-center gap-2 cursor-pointer text-sm"
                >
                  <Swords className="w-4 h-4 shrink-0" />
                  <span>Compétition solo</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenCompetitiveParty}
                  className="w-full rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-extrabold py-3.5 px-4 shadow-md shadow-violet-600/20 transition flex items-center justify-center gap-2 cursor-pointer text-sm"
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>Compétition équipe</span>
                </button>
                <button
                  type="button"
                  onClick={handleCreateGame}
                  disabled={creating}
                  className="w-full rounded-2xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 font-extrabold py-3.5 px-4 shadow-md shadow-amber-500/20 transition flex items-center justify-center gap-2 cursor-pointer text-sm"
                >
                  <PlusCircle className="w-4 h-4 shrink-0" />
                  <span>{creating ? 'Création...' : 'Partie amicale'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Personal Stats Card */}
          <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-6 shadow-lg shadow-stone-300/25 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold text-stone-900 flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-amber-500" />
                  Mes statistiques
                </h3>
                <span className="text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-full">
                  {winRate}% victoires
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-amber-50/90 border border-amber-200 p-3.5">
                  <div className="text-2xl font-extrabold text-amber-800">{user.elo}</div>
                  <div className="text-xs text-stone-500 mt-0.5">Score Elo</div>
                </div>
                <div className="rounded-2xl bg-stone-50 border border-stone-200/70 p-3.5">
                  <div className="text-2xl font-extrabold text-stone-900">{user.rankedPlayed}</div>
                  <div className="text-xs text-stone-500 mt-0.5">Parties classées</div>
                </div>
                <div className="rounded-2xl bg-teal-50/70 border border-teal-200/70 p-3.5">
                  <div className="text-2xl font-extrabold text-teal-700">{user.rankedWon}</div>
                  <div className="text-xs text-stone-500 mt-0.5">Victoires</div>
                </div>
                <div className="rounded-2xl bg-rose-50/70 border border-rose-200/70 p-3.5">
                  <div className="text-2xl font-extrabold text-rose-600">{user.rankedLost}</div>
                  <div className="text-xs text-stone-500 mt-0.5">Défaites</div>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-4 border-t border-stone-200 text-xs font-medium text-stone-500 flex items-center justify-between">
              <span className="text-[#b91c1c] font-semibold inline-flex items-center gap-1">
                <SuitEmblem suit="FR" className="w-3.5 h-3.5" /> Maréchal (+5 pts)
              </span>
              <span className="text-[#7c4a21] font-semibold inline-flex items-center gap-1">
                <SuitEmblem suit="DE" className="w-3.5 h-3.5" /> Chancelier (-3 pts)
              </span>
            </div>
          </div>
        </div>

        {/* Lists Section: Active Games / History / Leaderboard */}
        <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-5 sm:p-6 shadow-lg shadow-stone-300/25">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setTab('leaderboard')}
                className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                  tab === 'leaderboard'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70'
                }`}
              >
                <Trophy className="w-4 h-4" />
                Classement Elo ({leaderboard.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('active')}
                className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                  tab === 'active'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70'
                }`}
              >
                <Play className="w-4 h-4" />
                En cours ({activeGames.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('history')}
                className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                  tab === 'history'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70'
                }`}
              >
                <History className="w-4 h-4" />
                Historique ({finishedGames.length})
              </button>
            </div>

            <button
              type="button"
              onClick={loadData}
              className="flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 px-3 py-2 text-xs font-semibold text-stone-600 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingLists ? 'animate-spin' : ''}`} />
              Actualiser
            </button>
          </div>

          {tab === 'active' && (
            <div>
              {activeGames.length === 0 ? (
                <div className="text-center py-12 text-stone-400">
                  Aucune partie en cours pour le moment. Créez-en une pour commencer !
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {activeGames.map((g) => (
                    <div
                      key={g.id}
                      className="rounded-2xl bg-stone-50/90 border border-stone-200 hover:border-teal-400 p-4 transition flex flex-col justify-between gap-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-lg font-extrabold text-stone-900 tracking-wider">
                              {g.code}
                            </span>
                            <span
                              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                                g.status === 'waiting'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-teal-100 text-teal-800'
                              }`}
                            >
                              {g.status === 'waiting'
                                ? 'En attente'
                                : `En cours · Ronde ${g.roundsPlayed + 1}`}
                            </span>
                          </div>
                          <p className="text-xs text-stone-500 mt-1">Hôte : {g.hostUsername}</p>
                        </div>

                        {g.status === 'playing' && (
                          <div className="text-right font-mono text-sm">
                            <span className="text-teal-700 font-extrabold">{g.team0Score}</span>
                            <span className="text-stone-400 mx-1.5">-</span>
                            <span className="text-indigo-700 font-extrabold">{g.team1Score}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {g.players.map((p) => (
                          <span
                            key={p.seat}
                            className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-xl border ${
                              p.team === 0
                                ? 'bg-teal-50 border-teal-200 text-teal-800'
                                : 'bg-indigo-50 border-indigo-200 text-indigo-800'
                            }`}
                          >
                            {p.isBot && <Bot className="w-3 h-3" />}
                            {p.username}
                          </span>
                        ))}
                        {g.status === 'waiting' && g.players.length < 4 && (
                          <span className="text-xs px-2.5 py-1 rounded-xl border border-dashed border-stone-300 text-stone-400">
                            {4 - g.players.length} place(s) libre(s)
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenGame(g.code)}
                        className="w-full rounded-xl bg-white hover:bg-teal-600 hover:text-white border border-stone-200 hover:border-teal-600 text-stone-800 font-bold py-2.5 text-sm transition flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {g.status === 'waiting' ? (
                          <>
                            <Play className="w-4 h-4" />
                            Rejoindre le salon
                          </>
                        ) : (
                          <>
                            <Eye className="w-4 h-4" />
                            Ouvrir / Regarder
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div>
              {finishedGames.length === 0 ? (
                <div className="text-center py-12 text-stone-400">
                  Aucune partie terminée dans l&apos;historique pour l&apos;instant.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-stone-200 text-xs uppercase text-stone-400">
                        <th className="py-3 px-3">Code</th>
                        <th className="py-3 px-3">Équipe A (N/S)</th>
                        <th className="py-3 px-3">Équipe B (E/O)</th>
                        <th className="py-3 px-3 text-center">Pointage</th>
                        <th className="py-3 px-3 text-center">Rondes</th>
                        <th className="py-3 px-3 text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {finishedGames.map((g) => {
                        const teamA = g.players.filter((p) => p.team === 0);
                        const teamB = g.players.filter((p) => p.team === 1);
                        return (
                          <tr
                            key={g.id}
                            onClick={() => onOpenGame(g.code)}
                            className="hover:bg-stone-50 cursor-pointer transition"
                          >
                            <td className="py-3 px-3 font-mono font-bold text-stone-900">
                              {g.code}
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-1.5">
                                {g.winningTeam === 0 && (
                                  <Crown className="w-4 h-4 text-amber-500 shrink-0" />
                                )}
                                <span
                                  className={
                                    g.winningTeam === 0
                                      ? 'text-teal-700 font-bold'
                                      : 'text-stone-600'
                                  }
                                >
                                  {teamA.map((p) => p.username).join(' & ') || '—'}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-1.5">
                                {g.winningTeam === 1 && (
                                  <Crown className="w-4 h-4 text-amber-500 shrink-0" />
                                )}
                                <span
                                  className={
                                    g.winningTeam === 1
                                      ? 'text-indigo-700 font-bold'
                                      : 'text-stone-600'
                                  }
                                >
                                  {teamB.map((p) => p.username).join(' & ') || '—'}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-bold">
                              <span className="text-teal-700">{g.team0Score}</span>
                              <span className="text-stone-400 mx-1.5">-</span>
                              <span className="text-indigo-700">{g.team1Score}</span>
                            </td>
                            <td className="py-3 px-3 text-center text-stone-500">
                              {g.roundsPlayed}
                            </td>
                            <td className="py-3 px-3 text-right text-stone-400 text-xs">
                              {new Date(g.finishedAt ?? g.createdAt).toLocaleDateString('fr-CA', {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'leaderboard' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-stone-500">
                  Minimum <strong>5 parties classées</strong> requises pour figurer au classement Elo.
                </p>
                <div className="inline-flex gap-1 rounded-xl bg-stone-100 p-1 text-xs font-bold">
                  {(
                    [
                      ['all', 'Tous'],
                      ['user', 'Humains'],
                      ['ai', 'IA'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setLeaderboardFilter(val)}
                      className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                        leaderboardFilter === val
                          ? 'bg-white text-teal-800 shadow-xs'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs uppercase text-stone-400">
                      <th className="py-3 px-3">#</th>
                      <th className="py-3 px-3">Compétiteur</th>
                      <th className="py-3 px-3 text-center">Type</th>
                      <th className="py-3 px-3 text-center">V / D</th>
                      <th className="py-3 px-3 text-center">%</th>
                      <th className="py-3 px-3 text-right">Elo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {leaderboard.filter(
                      (e) => leaderboardFilter === 'all' || e.type === leaderboardFilter
                    ).length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-sm text-stone-400">
                          Aucun compétiteur n&apos;a encore joué 5 parties classées.
                        </td>
                      </tr>
                    ) : (
                      leaderboard
                        .filter((e) => leaderboardFilter === 'all' || e.type === leaderboardFilter)
                        .map((e, i) => {
                          const rate =
                            e.rankedPlayed > 0
                              ? Math.round((e.rankedWon / e.rankedPlayed) * 100)
                              : 0;
                          const isMe = e.type === 'user' && e.id === user.id;
                          return (
                            <tr
                              key={`${e.type}-${e.id}`}
                              className={isMe ? 'bg-teal-50/70' : 'hover:bg-stone-50'}
                            >
                              <td className="py-3 px-3 font-mono font-bold text-stone-500">
                                {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-bold text-stone-900 flex items-center gap-1.5">
                                  {e.name}
                                  {isMe && (
                                    <span className="text-[10px] uppercase bg-teal-600 text-white px-1.5 py-0.5 rounded">
                                      Vous
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-center">
                                {e.type === 'ai' ? (
                                  <span
                                    title="IA"
                                    aria-label="IA"
                                    className="inline-flex items-center justify-center rounded-full bg-indigo-50 border border-indigo-200 p-1.5 text-indigo-700"
                                  >
                                    <Cpu className="w-3.5 h-3.5" />
                                  </span>
                                ) : (
                                  <span
                                    title="Humain"
                                    aria-label="Humain"
                                    className="inline-flex items-center justify-center rounded-full bg-stone-100 border border-stone-200 p-1.5 text-stone-600"
                                  >
                                    <User className="w-3.5 h-3.5" />
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-center font-mono text-xs">
                                <span className="font-bold text-teal-700">{e.rankedWon}</span>
                                <span className="text-stone-400 mx-1">/</span>
                                <span className="font-bold text-rose-600">{e.rankedLost}</span>
                              </td>
                              <td className="py-3 px-3 text-center text-stone-600">
                                {e.rankedPlayed > 0 ? `${rate}%` : '—'}
                              </td>
                              <td className="py-3 px-3 text-right font-mono text-base font-extrabold text-amber-800">
                                {e.elo}
                              </td>
                            </tr>
                          );
                        })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
