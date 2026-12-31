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
  Search,
  Download,
  Copy,
  Check,
  Link2,
  UserPlus,
  Loader2,
  AlertTriangle,
  Lock,
  Globe,
  X,
  BarChart3,
  Flame,
  Zap,
  GraduationCap,
  SlidersHorizontal,
  Target,
  ChevronDown,
} from 'lucide-react';
import type {
  GameListItem,
  GlobalStats,
  LeaderboardEntry,
  MatchmakerServerMessage,
  PartyMemberInfo,
  QuestLeaderboardEntry,
  UserProfile,
} from '../../shared/types';
import { getRankForElo } from '../../shared/ranks';
import { RankBadge, RankIcon } from '../components/RankBadge';
import {
  apiCreateGame,
  apiGetGames,
  apiGetGlobalStats,
  apiGetLeaderboard,
  apiGetQuestLeaderboard,
  apiJoinGameWithParty,
  apiLogout,
  apiQuickPlay,
  apiResolveCode,
  apiStartPractice,
  buildMatchmakingWsUrl,
} from '../api';
import { SuitEmblem } from '../components/SuitEmblem';

interface HomePageProps {
  user: UserProfile;
  initialPartyCode?: string | null;
  recreateParty?: boolean;
  kickedNotice?: string | null;
  onDismissKickedNotice: () => void;
  onRefreshUser: () => void;
  onLogout: () => void;
  onOpenGame: (code: string) => void;
  onOpenHistory: (type?: 'user' | 'ai', id?: string) => void;
  onOpenProfile: (type: 'user' | 'ai', id: string) => void;
  onOpenQuests: (type?: 'user' | 'ai', id?: string) => void;
  onOpenPreferences: () => void;
  onOpenRules: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  user,
  initialPartyCode = null,
  recreateParty = false,
  kickedNotice = null,
  onDismissKickedNotice,
  onRefreshUser,
  onLogout,
  onOpenGame,
  onOpenHistory,
  onOpenProfile,
  onOpenQuests,
  onOpenPreferences,
  onOpenRules,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const [quickStarting, setQuickStarting] = useState(false);
  const quickRef = useRef(false);
  const [practiceStarting, setPracticeStarting] = useState(false);
  const practiceRef = useRef(false);
  const [joining, setJoining] = useState(false);

  // Live Home Team (Duo) + Salon Finder state
  const [targetParty, setTargetParty] = useState<{ code: string; create: boolean }>(() => ({
    code: initialPartyCode ?? 'new',
    create: recreateParty,
  }));
  const [partyCode, setPartyCode] = useState<string | null>(initialPartyCode);
  const [partyMembers, setPartyMembers] = useState<PartyMemberInfo[]>([
    { userId: user.id, username: user.username, elo: user.elo, isHost: true },
  ]);
  const [isPartyHost, setIsPartyHost] = useState(true);
  const [searching, setSearching] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [partyNotice, setPartyNotice] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [wsReconnectNonce, setWsReconnectNonce] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);

  const [tab, setTab] = useState<'leaderboard' | 'quests' | 'history'>('leaderboard');
  const [liveExpanded, setLiveExpanded] = useState(false);
  const [leaderboardFilter, setLeaderboardFilter] = useState<'all' | 'user' | 'ai'>('all');
  const [questLbFilter, setQuestLbFilter] = useState<'all' | 'user' | 'ai'>('all');
  const [activeGames, setActiveGames] = useState<GameListItem[]>([]);
  const [finishedGames, setFinishedGames] = useState<GameListItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [questLeaderboard, setQuestLeaderboard] = useState<QuestLeaderboardEntry[]>([]);
  const [globalStats, setGlobalStats] = useState<GlobalStats | null>(null);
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
      const [aRes, fRes, lRes, qRes, sRes] = await Promise.all([
        apiGetGames('active'),
        apiGetGames('finished'),
        apiGetLeaderboard(),
        apiGetQuestLeaderboard(),
        apiGetGlobalStats(),
      ]);
      setActiveGames(aRes.games);
      setFinishedGames(fRes.games);
      setLeaderboard(lRes.entries);
      setQuestLeaderboard(qRes.entries);
      setGlobalStats(sRes.stats);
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

  // Sync if user arrives via /equipe/:code or kicked duo
  useEffect(() => {
    if (initialPartyCode) {
      setTargetParty({ code: initialPartyCode, create: recreateParty });
    }
  }, [initialPartyCode, recreateParty]);

  // Persistent Home WebSocket for instant duo formation & indefinite salon search
  useEffect(() => {
    let closedByEffect = false;
    let reconnectTimer: number | null = null;
    const ws = new WebSocket(buildMatchmakingWsUrl(targetParty.code, targetParty.create));
    wsRef.current = ws;

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as MatchmakerServerMessage;
        if (msg.type === 'party') {
          setPartyCode(msg.partyCode);
          setPartyMembers(msg.members);
          setIsPartyHost(msg.isHost);
          setSearching(msg.searching);
          if (typeof msg.elapsedSeconds === 'number') {
            setElapsedSeconds(msg.elapsedSeconds);
          }
          if (msg.notice) {
            setPartyNotice(msg.notice);
            window.setTimeout(
              () => setPartyNotice((cur) => (cur === msg.notice ? null : cur)),
              5000
            );
          }
          setJoinError(null);
        } else if (msg.type === 'matched') {
          closedByEffect = true;
          onOpenGame(msg.code);
        } else if (msg.type === 'error') {
          setJoinError(msg.message);
          setSearching(false);
          // If joining a non-existent party failed, fall back cleanly to our own fresh team
          if (targetParty.code !== 'new') {
            setTargetParty({ code: 'new', create: false });
          }
        }
      } catch {
        // ignore
      }
    };

    ws.onclose = () => {
      if (closedByEffect) return;
      reconnectTimer = window.setTimeout(() => {
        setWsReconnectNonce((n) => n + 1);
      }, 1500);
    };

    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        !closedByEffect &&
        ws.readyState !== WebSocket.OPEN &&
        ws.readyState !== WebSocket.CONNECTING
      ) {
        setWsReconnectNonce((n) => n + 1);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      closedByEffect = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, 'Navigation');
      }
      wsRef.current = null;
    };
  }, [targetParty.code, targetParty.create, onOpenGame, wsReconnectNonce]);

  const handleRefreshPartyCode = () => {
    setJoinError(null);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'refresh_party_code' }));
    }
  };

  const handleStartFindSalon = () => {
    setJoinError(null);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'start_party_queue' }));
    }
  };

  const handleCancelFindSalon = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'cancel_party_queue' }));
    }
  };

  const handleLeaveParty = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'leave_party' }));
    }
  };

  const handleQuickPlay = async () => {
    if (quickRef.current) return;
    quickRef.current = true;
    setQuickStarting(true);
    setJoinError(null);
    try {
      const { code } = await apiQuickPlay(
        partyMembers.length === 2 && partyCode ? partyCode : undefined
      );
      onOpenGame(code);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Erreur lors du démarrage rapide.');
    } finally {
      quickRef.current = false;
      setQuickStarting(false);
    }
  };

  const handleStartPractice = async () => {
    if (practiceRef.current) return;
    practiceRef.current = true;
    setPracticeStarting(true);
    setJoinError(null);
    try {
      const { code } = await apiStartPractice(
        partyMembers.length === 2 && partyCode ? partyCode : undefined
      );
      onOpenGame(code);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Erreur lors du démarrage pratique.');
    } finally {
      practiceRef.current = false;
      setPracticeStarting(false);
    }
  };

  const handleCreateGame = async () => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    setJoinError(null);
    try {
      const { code } = await apiCreateGame(
        partyMembers.length === 2 && partyCode ? partyCode : undefined
      );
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
      const resolved = await apiResolveCode(cleaned);
      setJoinCode('');
      if (resolved.kind === 'party') {
        if (resolved.code === partyCode) {
          setJoinError('Vous êtes déjà dans cette équipe.');
        } else {
          setTargetParty({ code: resolved.code, create: false });
        }
      } else {
        if (partyMembers.length === 2 && partyCode) {
          await apiJoinGameWithParty(resolved.code, partyCode);
        }
        onOpenGame(resolved.code);
      }
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Salon ou équipe introuvable.');
    } finally {
      setJoining(false);
    }
  };

  const copyTeamCode = async () => {
    if (!partyCode) return;
    await navigator.clipboard.writeText(partyCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const copyTeamLink = async () => {
    if (!partyCode) return;
    const url = `${window.location.origin}/equipe/${partyCode}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const formatElapsed = (sec: number) => {
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const handleLogoutClick = async () => {
    await apiLogout();
    onLogout();
  };

  const winRate =
    user.rankedPlayed > 0 ? Math.round((user.rankedWon / user.rankedPlayed) * 100) : 0;

  return (
    <div className="min-h-screen friendly-bg pt-16 pb-16">
      {/* Top Navbar */}
      <header className="fixed top-0 inset-x-0 z-30 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#fdf8ec] border border-[#c7b89c] flex items-center justify-center shadow-xs">
              <SuitEmblem suit="FR" className="w-6 h-6" />
            </div>
            <h1 className="font-display text-xl font-bold text-stone-900 leading-none">
              <span className="text-teal-700">Kaiser</span>
            </h1>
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
              onClick={() => onOpenHistory()}
              title="Historique complet des matchs"
              className="flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-700 transition cursor-pointer"
            >
              <History className="w-4 h-4 text-teal-600" />
              <span className="hidden sm:inline">Historique</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenQuests()}
              title="Mes quêtes"
              className="flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-700 transition cursor-pointer"
            >
              <Target className="w-4 h-4 text-teal-600" />
              <span className="hidden sm:inline">Quêtes</span>
            </button>
            <button
              type="button"
              onClick={onOpenPreferences}
              title="Préférences"
              className="flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-700 transition cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4 text-teal-600" />
              <span className="hidden sm:inline">Préférences</span>
            </button>
            <button
              type="button"
              onClick={onOpenRules}
              className="flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 border border-stone-200 px-3 py-2 text-xs sm:text-sm font-semibold text-stone-700 transition cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-teal-600" />
              <span className="hidden sm:inline">Règles</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenProfile('user', user.id)}
              title="Voir mon profil"
              className="hidden md:flex items-center gap-2 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 px-3 py-1.5 transition cursor-pointer"
            >
              <RankIcon rank={getRankForElo(user.elo)} className="w-5 h-5" />
              <span className="text-sm font-bold text-teal-900">{user.username}</span>
              <span className="text-xs font-mono font-extrabold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-lg">
                {user.elo} Elo
              </span>
            </button>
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

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-7 space-y-6">
        {/* Live Active Games Bar — shown only when games are currently active */}
        {activeGames.length > 0 && (
          <section className="rounded-2xl bg-white/95 border border-rose-200/80 shadow-md shadow-rose-200/20 overflow-hidden">
            <button
              type="button"
              onClick={() => setLiveExpanded((prev) => !prev)}
              aria-expanded={liveExpanded}
              className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-rose-50/40 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                </span>
                <span className="inline-flex items-center rounded-full bg-rose-100 text-rose-700 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider shrink-0">
                  En direct
                </span>
                <span className="text-sm font-bold text-stone-800 truncate">
                  {activeGames.length === 1
                    ? '1 partie en cours'
                    : `${activeGames.length} parties en cours`}
                </span>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold shrink-0 transition border ${
                  liveExpanded
                    ? 'bg-teal-50/80 text-teal-800 border-teal-200'
                    : 'bg-white text-teal-700 border-teal-200/80 shadow-2xs'
                }`}
              >
                {liveExpanded ? 'Masquer' : 'Voir'}
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    liveExpanded ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </button>

            {liveExpanded && (
              <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-rose-100/80 bg-stone-50/40">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {activeGames.map((g) => (
                    <div
                      key={g.id}
                      className="rounded-2xl bg-white border border-stone-200 hover:border-teal-400 p-4 transition flex flex-col justify-between gap-3.5 shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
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
                            {g.status === 'waiting' && (
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  g.isPrivate
                                    ? 'bg-stone-200 text-stone-700'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {g.isPrivate ? (
                                  <>
                                    <Lock className="w-2.5 h-2.5" />
                                    Privé
                                  </>
                                ) : (
                                  <>
                                    <Globe className="w-2.5 h-2.5" />
                                    Public
                                  </>
                                )}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-stone-500 mt-1">Hôte : {g.hostUsername}</p>
                        </div>

                        {g.status === 'playing' && (
                          <div className="text-right font-mono text-sm shrink-0">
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
                        className="w-full rounded-xl bg-stone-50 hover:bg-teal-600 hover:text-white border border-stone-200 hover:border-teal-600 text-stone-800 font-bold py-2.5 text-sm transition flex items-center justify-center gap-2 cursor-pointer"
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
              </div>
            )}
          </section>
        )}

        {/* Hero: Create or Join by Code + Personal Stats */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Hero: Team Lobby + Find/Create/Join Salon */}
          <div className="lg:col-span-2 rounded-3xl bg-white/95 border border-stone-200/90 p-5 sm:p-7 shadow-lg shadow-stone-300/25 flex flex-col justify-between gap-5">
            {/* Team slots (Toi + Siège partenaire) */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
                    Prêt à jouer, {user.username} ?
                  </h2>
                  <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
                    Invite un partenaire dans ton équipe ou lance-toi directement en solo.
                  </p>
                </div>
                {partyMembers.length === 2 && (
                  <button
                    type="button"
                    onClick={handleLeaveParty}
                    disabled={searching}
                    className="rounded-xl bg-stone-100 hover:bg-rose-50 border border-stone-200 hover:border-rose-200 px-3 py-1.5 text-xs font-bold text-stone-600 hover:text-rose-700 disabled:opacity-40 transition cursor-pointer"
                  >
                    Quitter l&apos;équipe
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {partyMembers.map((m) => (
                  <div
                    key={m.userId}
                    className="rounded-2xl bg-teal-50/75 border border-teal-200 p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-teal-100 border border-teal-200 flex items-center justify-center font-bold text-teal-800 shrink-0">
                        {m.username.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-stone-900 text-sm truncate flex items-center gap-1">
                          {m.isHost && <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                          <span className="truncate">{m.username}</span>
                          {m.userId === user.id && (
                            <span className="text-[10px] uppercase bg-teal-600 text-white px-1.5 py-0.5 rounded shrink-0">
                              Toi
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-stone-500 flex items-center gap-1.5">
                          <span>{m.isHost ? "Chef d'équipe" : 'Partenaire'}</span>
                          {m.connected === false && m.userId !== user.id && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-stone-200/90 text-stone-600 px-1.5 py-0.5 text-[10px] font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-stone-400 animate-pulse" />
                              Reconnexion…
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <RankBadge elo={m.elo} size="xs" />
                      <span className="font-mono text-xs font-extrabold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-lg">
                        {m.elo}
                      </span>
                    </div>
                  </div>
                ))}

                {/* Empty partner seat with invite code & link */}
                {partyMembers.length < 2 && (
                  <div className="rounded-2xl border-2 border-dashed border-stone-300 bg-stone-50/80 p-3.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-stone-700 flex items-center gap-1.5">
                        <UserPlus className="w-4 h-4 text-teal-600 shrink-0" />
                        <span>Siège partenaire libre</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="text-[11px] text-stone-400">Code :</span>
                        <span className="font-mono text-sm font-extrabold tracking-widest text-teal-800">
                          {partyCode ?? '……'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleRefreshPartyCode}
                        disabled={!partyCode || searching}
                        title="Générer un nouveau code d'équipe"
                        className="p-2 rounded-xl bg-white hover:bg-stone-100 disabled:opacity-40 border border-stone-200 text-stone-600 transition cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={copyTeamCode}
                        disabled={!partyCode}
                        title="Copier le code d'équipe"
                        className="p-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-600 transition cursor-pointer"
                      >
                        {copiedCode ? (
                          <Check className="w-4 h-4 text-teal-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={copyTeamLink}
                        disabled={!partyCode}
                        title="Copier le lien d'invitation"
                        className="p-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white transition cursor-pointer"
                      >
                        {copiedLink ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {partyNotice && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2 text-xs font-semibold text-amber-900">
                {partyNotice}
              </div>
            )}

            {/* Active indefinite search banner */}
            {searching ? (
              <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Loader2 className="w-6 h-6 text-indigo-600 animate-spin shrink-0" />
                  <div>
                    <div className="text-sm font-extrabold text-indigo-950">
                      Recherche d&apos;un salon public ({partyMembers.length === 2 ? '2 places' : '1 place'})…
                    </div>
                    <div className="text-xs text-indigo-700">
                      Temps d&apos;attente : <strong className="font-mono">{formatElapsed(elapsedSeconds)}</strong> · Dès qu&apos;un salon public a de la place, vous y entrez automatiquement.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCancelFindSalon}
                  className="rounded-xl bg-white hover:bg-rose-50 border border-indigo-200 hover:border-rose-200 px-4 py-2 text-xs font-bold text-stone-700 hover:text-rose-700 transition cursor-pointer shrink-0"
                >
                  Annuler
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {/* Primary actions: Trouver un salon / Créer un salon */}
                {partyMembers.length === 2 && !isPartyHost ? (
                  <div className="rounded-2xl bg-indigo-50 border border-indigo-200 px-4 py-3 text-center text-xs font-bold text-indigo-900 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                    En attente que le chef d&apos;équipe trouve ou crée un salon…
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleQuickPlay}
                      disabled={quickStarting || practiceStarting}
                      className="w-full rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-extrabold py-3.5 px-4 shadow-md shadow-teal-600/20 transition flex items-center justify-center gap-2 cursor-pointer text-sm"
                    >
                      <Zap className="w-4 h-4 shrink-0" />
                      <span>{quickStarting ? 'Démarrage...' : 'Jouer rapidement'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleStartPractice}
                      disabled={practiceStarting || quickStarting}
                      className="w-full rounded-2xl bg-gradient-to-r from-sky-600 to-cyan-600 hover:from-sky-500 hover:to-cyan-500 disabled:opacity-50 text-white font-extrabold py-3.5 px-4 shadow-md shadow-sky-600/20 transition flex items-center justify-center gap-2 cursor-pointer text-sm"
                    >
                      <GraduationCap className="w-4 h-4 shrink-0" />
                      <span>{practiceStarting ? 'Démarrage...' : 'Mode pratique'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleStartFindSalon}
                      className="w-full rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-extrabold py-3.5 px-4 shadow-md shadow-indigo-600/20 transition flex items-center justify-center gap-2 cursor-pointer text-sm"
                    >
                      <Search className="w-4 h-4 shrink-0" />
                      <span>Trouver un salon</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCreateGame}
                      disabled={creating}
                      className="w-full rounded-2xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 font-extrabold py-3.5 px-4 shadow-md shadow-amber-500/20 transition flex items-center justify-center gap-2 cursor-pointer text-sm"
                    >
                      <PlusCircle className="w-4 h-4 shrink-0" />
                      <span>{creating ? 'Création...' : 'Créer un salon'}</span>
                    </button>
                  </div>
                )}

                {/* Unified Code Bar (Team OR Salon) */}
                <form onSubmit={handleJoinByCode} className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Code d'équipe ou de salon"
                    maxLength={8}
                    className="flex-1 rounded-2xl bg-stone-50 border border-stone-200 px-4 py-3 font-mono text-base tracking-widest uppercase text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
                  />
                  <button
                    type="submit"
                    disabled={joining || !joinCode.trim()}
                    className="rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold px-6 py-3 shadow-sm transition flex items-center justify-center gap-2 cursor-pointer"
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
              </div>
            )}
          </div>

          {/* Personal Stats Card */}
          <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-6 shadow-lg shadow-stone-300/25 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-4">
                <button
                  type="button"
                  onClick={() => onOpenProfile('user', user.id)}
                  className="font-bold text-stone-900 hover:text-teal-700 flex items-center gap-2 transition cursor-pointer"
                >
                  <Trophy className="w-5 h-5 text-amber-500" />
                  Mes statistiques
                  <ArrowRight className="w-3.5 h-3.5 text-stone-400" />
                </button>
                <span className="text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-full">
                  {winRate}% victoires
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-amber-50/90 border border-amber-200 p-3.5">
                  <div className="text-2xl font-extrabold text-amber-800">{user.elo}</div>
                  <div className="text-xs text-stone-500 mt-0.5">Score Elo</div>
                </div>
                {(() => {
                  const myRank = getRankForElo(user.elo);
                  return (
                    <div
                      title={`${myRank.name} (${myRank.rangeLabel} Elo)`}
                      className="rounded-2xl bg-stone-50 border border-stone-200/80 p-3.5 flex flex-col justify-between min-w-0"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <RankIcon rank={myRank} className="w-7 h-7 shrink-0" />
                        <div className={`text-lg font-extrabold leading-tight truncate ${myRank.textClass}`}>
                          {myRank.name}
                        </div>
                      </div>
                      <div className="text-xs text-stone-500 mt-0.5">Rang</div>
                    </div>
                  );
                })()}
                <div className="rounded-2xl bg-stone-50 border border-stone-200/70 p-3.5">
                  <div className="text-2xl font-extrabold text-stone-900">{user.rankedPlayed}</div>
                  <div className="text-xs text-stone-500 mt-0.5">Parties classées</div>
                </div>
                <div className="rounded-2xl bg-teal-50/60 border border-teal-200/70 p-3.5">
                  <div className="text-2xl font-extrabold flex items-baseline gap-1.5">
                    <span className="text-teal-700">{user.rankedWon}</span>
                    <span className="text-stone-300 text-lg font-bold">/</span>
                    <span className="text-rose-600">{user.rankedLost}</span>
                  </div>
                  <div className="text-xs text-stone-500 mt-0.5">Victoires / Défaites</div>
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

        {/* Global Community Stats Section */}
        {globalStats && (
          <section className="rounded-3xl bg-white/95 border border-stone-200/90 p-5 sm:p-6 shadow-lg shadow-stone-300/20 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-xl font-bold text-stone-900 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-teal-600" />
                Statistiques générales
              </h3>
              <span className="text-xs text-stone-400 font-semibold">
                Activité de la communauté Kaiser
              </span>
            </div>

            {/* Players & Games Counters */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div className="rounded-2xl bg-teal-50/70 border border-teal-200/80 p-3">
                <div className="text-[11px] font-semibold text-teal-800">Joueurs inscrits</div>
                <div className="font-mono text-2xl font-extrabold text-teal-950 mt-0.5">
                  {globalStats.totalUsers}
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/80 p-3">
                <div className="text-[11px] font-semibold text-emerald-800">Nouveaux (30 j)</div>
                <div className="font-mono text-2xl font-extrabold text-emerald-950 mt-0.5">
                  +{globalStats.newUsers30d}
                </div>
              </div>
              <div className="rounded-2xl bg-stone-50 border border-stone-200/80 p-3">
                <div className="text-[11px] font-semibold text-stone-500">Parties totales</div>
                <div className="font-mono text-2xl font-extrabold text-stone-900 mt-0.5">
                  {globalStats.gamesTotal}
                </div>
              </div>
              <div className="rounded-2xl bg-stone-50 border border-stone-200/80 p-3">
                <div className="text-[11px] font-semibold text-stone-500">12 derniers mois</div>
                <div className="font-mono text-2xl font-extrabold text-stone-900 mt-0.5">
                  {globalStats.games12m}
                </div>
              </div>
              <div className="rounded-2xl bg-amber-50/70 border border-amber-200/80 p-3">
                <div className="text-[11px] font-semibold text-amber-800">Dernier mois</div>
                <div className="font-mono text-2xl font-extrabold text-amber-950 mt-0.5">
                  {globalStats.games30d}
                </div>
              </div>
              <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200/80 p-3">
                <div className="text-[11px] font-semibold text-indigo-800">Dernières 24 h</div>
                <div className="font-mono text-2xl font-extrabold text-indigo-950 mt-0.5">
                  {globalStats.games24h}
                </div>
              </div>
            </div>

            {/* Top 3 Standout Humans */}
            {globalStats.standoutPlayers.length > 0 && (
              <div className="pt-2 border-t border-stone-100 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-stone-700 inline-flex items-center gap-1.5">
                    <Flame className="w-4 h-4 text-amber-500" />
                    Joueurs en vedette ({globalStats.standoutWindowDays} derniers jours)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {globalStats.standoutPlayers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onOpenProfile('user', p.id)}
                      className="rounded-2xl bg-stone-50/90 hover:bg-teal-50/70 border border-stone-200 hover:border-teal-300 p-3.5 text-left transition flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <RankIcon rank={getRankForElo(p.elo)} className="w-7 h-7 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold text-stone-900 text-sm truncate">{p.name}</div>
                          <div className="text-[11px] font-mono text-stone-500">
                            <span className="text-teal-700 font-bold">{p.recentWon}V</span>
                            <span className="mx-0.5">/</span>
                            <span className="text-rose-600 font-bold">{p.recentLost}D</span>
                            <span className="mx-1.5 text-stone-300">·</span>
                            <span className="text-amber-800 font-bold">{p.elo} Elo</span>
                          </div>
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs font-extrabold px-2 py-1 rounded-lg shrink-0 ${
                          p.recentEloDelta >= 0
                            ? 'bg-teal-100 text-teal-800'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {p.recentEloDelta >= 0 ? `+${p.recentEloDelta}` : p.recentEloDelta}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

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
                onClick={() => setTab('quests')}
                className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                  tab === 'quests'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70'
                }`}
              >
                <Target className="w-4 h-4" />
                Quêtes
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

          {tab === 'history' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-stone-500">
                  Aperçu des dernières parties terminées.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenHistory()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 px-3 py-1.5 text-xs font-bold text-teal-800 transition cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  Voir tout l&apos;historique →
                </button>
              </div>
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
                        <td colSpan={5} className="py-10 text-center text-sm text-stone-400">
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
                              onClick={() => onOpenProfile(e.type, e.id)}
                              className={`cursor-pointer transition ${
                                isMe ? 'bg-teal-50/70 hover:bg-teal-100/70' : 'hover:bg-stone-50'
                              }`}
                            >
                              <td className="py-3 px-3 font-mono font-bold text-stone-500">
                                {i + 1}
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-bold text-stone-900 hover:text-teal-700 flex items-center gap-1.5">
                                  <RankIcon rank={getRankForElo(e.elo)} className="w-5 h-5 shrink-0" />
                                  <span>{e.name}</span>
                                  {e.type === 'ai' && (
                                    <Bot
                                      className="w-4 h-4 text-indigo-600 shrink-0"
                                      aria-label="IA"
                                    />
                                  )}
                                  {isMe && (
                                    <span className="text-[10px] uppercase bg-teal-600 text-white px-1.5 py-0.5 rounded">
                                      Vous
                                    </span>
                                  )}
                                </div>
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

          {tab === 'quests' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 rounded-xl bg-stone-100 p-1 text-xs font-bold">
                  {(['all', 'user', 'ai'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setQuestLbFilter(f)}
                      className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                        questLbFilter === f
                          ? 'bg-white text-teal-800 shadow-xs'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      {f === 'all' ? 'Tous' : f === 'user' ? 'Humains' : 'IA'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenQuests()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 px-3 py-1.5 text-xs font-bold text-teal-800 transition cursor-pointer"
                >
                  <Target className="w-3.5 h-3.5" />
                  Voir mes quêtes
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-stone-500 text-xs uppercase tracking-wider">
                      <th className="py-3 px-3 text-left">#</th>
                      <th className="py-3 px-3 text-left">Joueur</th>
                      <th className="py-3 px-3 text-left">Progression</th>
                      <th className="py-3 px-3 text-right">Quêtes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {questLeaderboard
                      .filter((e) => questLbFilter === 'all' || e.type === questLbFilter)
                      .map((e, i) => {
                        const isMe = e.type === 'user' && e.id === user.id;
                        return (
                          <tr
                            key={`${e.type}-${e.id}`}
                            onClick={() => onOpenQuests(e.type, e.id)}
                            className={`cursor-pointer transition ${
                              isMe ? 'bg-teal-50/70 hover:bg-teal-100/70' : 'hover:bg-stone-50'
                            }`}
                          >
                            <td className="py-3 px-3 font-mono font-bold text-stone-500">{i + 1}</td>
                            <td className="py-3 px-3">
                              <div className="font-bold text-stone-900 hover:text-teal-700 flex items-center gap-1.5">
                                <RankIcon rank={getRankForElo(e.elo)} className="w-5 h-5 shrink-0" />
                                <span>{e.name}</span>
                                {e.type === 'ai' && (
                                  <Bot className="w-4 h-4 text-indigo-600 shrink-0" aria-label="IA" />
                                )}
                                {isMe && (
                                  <span className="text-[10px] uppercase bg-teal-600 text-white px-1.5 py-0.5 rounded">
                                    Vous
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-3 w-40 sm:w-56">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-2 rounded-full bg-stone-100 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-teal-500"
                                    style={{ width: `${e.completionPct}%` }}
                                  />
                                </div>
                                <span className="font-mono text-xs font-bold text-stone-600 w-9 text-right">
                                  {e.completionPct}%
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-extrabold text-teal-800">
                              {e.completedCount}
                              <span className="text-stone-400 font-semibold text-xs">
                                /{e.totalCount}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Kick explanation modal */}
      {kickedNotice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white border border-rose-200 p-6 shadow-2xl text-center space-y-4">
            <div className="flex justify-end -mt-2 -mr-2">
              <button
                type="button"
                onClick={onDismissKickedNotice}
                className="p-1.5 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="w-12 h-12 mx-auto -mt-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="font-display text-xl font-bold text-stone-900">
              Renvoyé du salon
            </h3>
            <p className="text-sm text-stone-600">{kickedNotice}</p>
            <button
              type="button"
              onClick={onDismissKickedNotice}
              className="w-full rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-bold py-3 text-sm transition cursor-pointer"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
