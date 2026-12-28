import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Crown,
  Eye,
  EyeOff,
  History,
  Link2,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Trophy,
  X,
} from 'lucide-react';
import {
  BONUS_CARD_ID,
  type Card,
  type GameReplayData,
  PENALTY_CARD_ID,
  type SeatIndex,
  SUIT_COLORS,
  SUIT_NAMES_FR,
  TARGET_SCORE,
  type TeamIndex,
  type UserProfile,
} from '../../shared/types';
import { buildReplayTimeline } from '../../shared/replayEngine';
import { getRankChange, getRankForElo } from '../../shared/ranks';
import { apiGetGameReplay } from '../api';
import { PlayingCard } from '../components/PlayingCard';
import { RankIcon } from '../components/RankBadge';
import { SuitEmblem } from '../components/SuitEmblem';

interface ReplayPageProps {
  code: string;
  user: UserProfile | null;
  onBack: () => void;
  onOpenProfile?: (type: 'user' | 'ai', id: string) => void;
}

const SPEED_OPTIONS = [0.5, 1, 2, 4] as const;
type PlaybackSpeed = (typeof SPEED_OPTIONS)[number];
const BASE_STEP_MS = 950;

export const ReplayPage: React.FC<ReplayPageProps> = ({
  code,
  user,
  onBack,
  onOpenProfile,
}) => {
  const [replay, setReplay] = useState<GameReplayData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [showAllHands, setShowAllHands] = useState(true);
  const [bottomSeat, setBottomSeat] = useState<SeatIndex>(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'scores' | 'tricks'>('scores');
  const [mobileDrawerTab, setMobileDrawerTab] = useState<'scores' | 'tricks' | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPlaying(false);
    setStepIdx(0);

    apiGetGameReplay(code)
      .then((res) => {
        if (cancelled) return;
        setReplay(res.replay);
        // Default perspective to the signed-in player's seat if they played in this match
        const mySeatInfo = user
          ? res.replay.seats.find((s) => !s.isBot && s.userId === user.id)
          : null;
        setBottomSeat(mySeatInfo ? mySeatInfo.seat : 0);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Impossible de charger le revisionnement.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [code, user?.id]);

  const timeline = useMemo(() => {
    if (!replay) return null;
    return buildReplayTimeline(replay);
  }, [replay]);

  const totalFrames = timeline?.frames.length ?? 0;
  const clampedIdx = totalFrames > 0 ? Math.min(Math.max(stepIdx, 0), totalFrames - 1) : 0;
  const frame = timeline?.frames[clampedIdx] ?? null;

  // Autoplay timer
  useEffect(() => {
    if (!playing || !timeline || totalFrames === 0) return;
    if (clampedIdx >= totalFrames - 1) {
      setPlaying(false);
      return;
    }
    const curFrame = timeline.frames[clampedIdx];
    const delayMs = Math.max(
      140,
      Math.round((BASE_STEP_MS * (curFrame?.dwellMultiplier ?? 1)) / speed)
    );
    const id = window.setTimeout(() => {
      setStepIdx((prev) => {
        if (prev + 1 >= totalFrames) {
          setPlaying(false);
          return totalFrames - 1;
        }
        return prev + 1;
      });
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [playing, clampedIdx, speed, timeline, totalFrames]);

  const goStart = useCallback(() => {
    setPlaying(false);
    setStepIdx(0);
  }, []);

  const goEnd = useCallback(() => {
    setPlaying(false);
    setStepIdx(Math.max(0, totalFrames - 1));
  }, [totalFrames]);

  const stepPrev = useCallback(() => {
    setPlaying(false);
    setStepIdx((prev) => Math.max(0, prev - 1));
  }, []);

  const stepNext = useCallback(() => {
    setPlaying(false);
    setStepIdx((prev) => Math.min(Math.max(0, totalFrames - 1), prev + 1));
  }, [totalFrames]);

  const togglePlay = useCallback(() => {
    if (totalFrames <= 1) return;
    setPlaying((wasPlaying) => {
      if (!wasPlaying && clampedIdx >= totalFrames - 1) {
        setStepIdx(0);
      }
      return !wasPlaying;
    });
  }, [clampedIdx, totalFrames]);

  // Keyboard shortcuts: Space (Play/Pause), Left/Right (Step), Home/End (Start/End)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepNext();
      } else if (e.key === 'Home') {
        e.preventDefault();
        goStart();
      } else if (e.key === 'End') {
        e.preventDefault();
        goEnd();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay, stepPrev, stepNext, goStart, goEnd]);

  const handleCopyShareLink = async () => {
    const shareUrl = `${window.location.origin}/revoir/${code.toUpperCase()}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 friendly-bg text-stone-600 gap-3">
        <Loader2 className="w-8 h-8 text-teal-600 animate-spin" />
        <p className="text-sm font-medium">Chargement du revisionnement #{code.toUpperCase()}…</p>
      </div>
    );
  }

  if (error || !replay || !timeline || !frame) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 friendly-bg">
        <div className="max-w-md w-full rounded-3xl bg-white border border-stone-200 p-8 text-center shadow-xl">
          <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-3" />
          <h2 className="font-display text-2xl font-bold text-stone-900 mb-2">
            Revisionnement indisponible
          </h2>
          <p className="text-sm text-stone-500 mb-6">
            {error ?? 'Impossible de charger cette partie.'}
          </p>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-bold px-5 py-2.5 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {user ? "Retour à l'accueil" : 'Aller à la connexion'}
          </button>
        </div>
      </div>
    );
  }

  const leftSeat = ((bottomSeat + 1) % 4) as SeatIndex;
  const topSeat = ((bottomSeat + 2) % 4) as SeatIndex;
  const rightSeat = ((bottomSeat + 3) % 4) as SeatIndex;

  const teamLabel = (t: TeamIndex): string =>
    t === 0 ? 'Équipe A (N/S)' : 'Équipe B (E/O)';

  const seatPosOf = (seat: SeatIndex): 'bottom' | 'left' | 'top' | 'right' => {
    if (seat === bottomSeat) return 'bottom';
    if (seat === leftSeat) return 'left';
    if (seat === topSeat) return 'top';
    return 'right';
  };

  const trickCardByPos: Record<
    'bottom' | 'left' | 'top' | 'right',
    { card: (typeof frame.currentTrick)[number]['card']; seat: SeatIndex; playOrder: number } | undefined
  > = {
    bottom: undefined,
    left: undefined,
    top: undefined,
    right: undefined,
  };
  frame.currentTrick.forEach((tc, idx) => {
    trickCardByPos[seatPosOf(tc.seat)] = { card: tc.card, seat: tc.seat, playOrder: idx };
  });

  const bidBySeat = new Map<SeatIndex, (typeof frame.bids)[number]>();
  for (const b of frame.bids) {
    bidBySeat.set(b.seat, b);
  }

  const renderSeatPill = (seat: SeatIndex, compact = false) => {
    const info = replay.seats[seat];
    const isActive = frame.activeSeat === seat;
    const isDealer = frame.dealerSeat === seat;
    const isBidder = frame.highestBid?.seat === seat;
    const seatBid = bidBySeat.get(seat);
    const rank = info.elo != null ? getRankForElo(info.elo) : null;
    const isBottom = seat === bottomSeat;
    const teamColorDot = info.team === 0 ? 'bg-teal-500' : 'bg-indigo-500';

    return (
      <button
        type="button"
        onClick={() => setBottomSeat(seat)}
        title={`Voir la table du point de vue de ${info.username ?? `Siège ${seat + 1}`}`}
        className={`inline-flex items-center gap-1.5 rounded-full bg-white/95 border px-2.5 py-1 text-xs font-bold shadow-xs transition cursor-pointer ${
          isActive
            ? 'border-amber-400 ring-2 ring-amber-400/70 text-stone-900'
            : isBottom
              ? 'border-teal-400 text-stone-900'
              : 'border-stone-200/90 hover:border-teal-300 text-stone-800'
        }`}
      >
        <span className={`w-2 h-2 rounded-full shrink-0 ${teamColorDot}`} />
        {rank && <RankIcon rank={rank} className="w-3.5 h-3.5 shrink-0" />}
        <span className={compact ? 'max-w-[82px] truncate' : 'max-w-[125px] truncate'}>
          {info.username ?? `Siège ${seat + 1}`}
        </span>
        {info.isBot && <Bot className="w-3 h-3 text-indigo-500 shrink-0" />}
        {isDealer && (
          <span
            title="Donneur"
            className="w-4 h-4 rounded-full bg-amber-400 text-stone-950 text-[10px] font-black inline-flex items-center justify-center shrink-0"
          >
            D
          </span>
        )}
        {isBidder && frame.highestBid && (
          <span className="rounded-full bg-teal-100 text-teal-800 px-1.5 py-0.2 text-[10px] font-extrabold shrink-0">
            Mise {frame.highestBid.amount}
          </span>
        )}
        {!isBidder && seatBid && (frame.kind === 'bid' || frame.kind === 'deal') && (
          <span className="rounded-full bg-stone-100 text-stone-500 px-1.5 py-0.2 text-[10px] font-bold shrink-0">
            {seatBid.pass ? 'Passe' : `Mise ${seatBid.amount}`}
          </span>
        )}
      </button>
    );
  };

  const renderMiniHandHorizontal = (seat: SeatIndex) => {
    const cards = frame.hands[seat];
    if (cards.length === 0) return null;
    if (!showAllHands) {
      return (
        <div className="flex items-center justify-center">
          {cards.map((c, idx) => (
            <div
              key={c.id}
              style={{ marginLeft: idx === 0 ? 0 : -14 }}
              className="w-7 h-10 rounded-md bg-gradient-to-br from-teal-700 to-teal-900 border border-amber-200/80 shadow-xs"
            />
          ))}
        </div>
      );
    }
    return (
      <div className="flex items-center justify-center">
        {cards.map((c, idx) => (
          <div key={c.id} style={{ marginLeft: idx === 0 ? 0 : -10, zIndex: idx + 1 }}>
            <PlayingCard
              card={c}
              size="xs"
              isTrump={frame.trumpSuit !== null && c.suit === frame.trumpSuit}
              appearance={replay.appearance}
            />
          </div>
        ))}
      </div>
    );
  };

  const renderMiniHandVertical = (seat: SeatIndex) => {
    const cards = frame.hands[seat];
    if (cards.length === 0) return null;
    if (!showAllHands) {
      return (
        <div className="flex flex-col items-center justify-center">
          {cards.map((c, idx) => (
            <div
              key={c.id}
              style={{ marginTop: idx === 0 ? 0 : -22 }}
              className="w-8 h-9 rounded-md bg-gradient-to-br from-teal-700 to-teal-900 border border-amber-200/80 shadow-xs"
            />
          ))}
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-0.5 sm:gap-1">
        {cards.map((c: Card) => {
          const isTrump = frame.trumpSuit !== null && c.suit === frame.trumpSuit;
          const isBonus = c.id === BONUS_CARD_ID;
          const isPenalty = c.id === PENALTY_CARD_ID;
          const colors = SUIT_COLORS[c.suit];
          return (
            <div
              key={c.id}
              style={{
                background: isTrump ? colors.soft : '#fdf8ec',
                borderColor: isTrump ? colors.main : '#c7b89c',
                color: colors.dark,
              }}
              className="w-[46px] sm:w-[58px] h-[22px] sm:h-[26px] rounded-md border px-1 sm:px-1.5 flex items-center justify-between shadow-2xs select-none"
            >
              <span className="font-serif font-extrabold text-[11px] sm:text-xs leading-none">
                {c.rank === '0' ? (isBonus ? '+5' : isPenalty ? '-3' : '0') : c.rank}
              </span>
              <SuitEmblem
                suit={c.suit}
                appearance={replay.appearance}
                className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0"
              />
            </div>
          );
        })}
      </div>
    );
  };

  const renderScoresPanel = () => (
    <div className="space-y-4">
      {/* Current Scoreboard */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl bg-teal-50/90 border border-teal-200 p-3 text-center">
          <div className="text-[11px] font-bold text-teal-800 truncate">{teamLabel(0)}</div>
          <div className="text-[10px] text-teal-700/80 truncate">
            {replay.seats[0].username} &amp; {replay.seats[2].username}
          </div>
          <div className="text-2xl font-extrabold font-mono text-stone-900 mt-1">
            {frame.scores[0]}
          </div>
          <div className="text-[10px] text-stone-500">
            {frame.tricksWon[0]} {frame.tricksWon[0] > 1 ? 'levées' : 'levée'}
          </div>
        </div>
        <div className="rounded-2xl bg-indigo-50/90 border border-indigo-200 p-3 text-center">
          <div className="text-[11px] font-bold text-indigo-800 truncate">{teamLabel(1)}</div>
          <div className="text-[10px] text-indigo-700/80 truncate">
            {replay.seats[1].username} &amp; {replay.seats[3].username}
          </div>
          <div className="text-2xl font-extrabold font-mono text-stone-900 mt-1">
            {frame.scores[1]}
          </div>
          <div className="text-[10px] text-stone-500">
            {frame.tricksWon[1]} {frame.tricksWon[1] > 1 ? 'levées' : 'levée'}
          </div>
        </div>
      </div>

      {/* Round-by-round history up to current frame */}
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400 mb-2">
          Rondes complétées ({frame.roundsHistory.length}/{replay.rounds.length})
        </div>
        {frame.roundsHistory.length === 0 ? (
          <div className="rounded-2xl bg-stone-50 border border-stone-200/80 px-3 py-4 text-center text-xs text-stone-400">
            Aucune ronde terminée à ce moment.
          </div>
        ) : (
          <div className="space-y-1.5">
            {frame.roundsHistory.map((r) => (
              <div
                key={r.roundNumber}
                className="rounded-xl bg-stone-50 border border-stone-200/80 px-3 py-2 text-xs flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-extrabold text-stone-700">R{r.roundNumber}</span>
                  {r.trumpSuit && (
                    <SuitEmblem suit={r.trumpSuit} appearance={replay.appearance} className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="text-stone-500 truncate">
                    {replay.seats[r.bidderSeat].username} ({r.bidAmount})
                  </span>
                </div>
                <div className="font-mono font-bold shrink-0">
                  <span className="text-teal-700">{r.team0Total}</span>
                  <span className="text-stone-400 mx-1">-</span>
                  <span className="text-indigo-700">{r.team1Total}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Elo Changes Summary */}
      {replay.eloChanges.length > 0 && (
        <div className="rounded-2xl bg-stone-50 border border-stone-200/80 p-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400 mb-2">
            Impact Elo (fin de partie)
          </div>
          <div className="space-y-1.5 text-xs">
            {replay.eloChanges.map((c) => {
              const rc = getRankChange(c.eloBefore, c.eloAfter);
              return (
                <div key={c.seat} className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={!onOpenProfile}
                    onClick={() => onOpenProfile?.(c.entityType, c.entityId)}
                    className="inline-flex items-center gap-1.5 font-semibold text-stone-800 hover:text-teal-700 truncate disabled:cursor-default cursor-pointer"
                  >
                    <RankIcon rank={rc.after} className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{c.entityName}</span>
                  </button>
                  <span className="font-mono shrink-0">
                    <strong className="text-stone-900">{c.eloAfter}</strong>{' '}
                    <span className={c.delta >= 0 ? 'text-teal-700 font-bold' : 'text-rose-600 font-bold'}>
                      ({c.delta >= 0 ? `+${c.delta}` : c.delta})
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const renderTricksPanel = () => {
    const tricksReversed = [...frame.tricksHistory].reverse();
    if (tricksReversed.length === 0) {
      return (
        <div className="rounded-2xl bg-stone-50 border border-stone-200/80 px-3 py-8 text-center text-xs text-stone-400">
          Aucune levée complétée à ce moment.
        </div>
      );
    }
    return (
      <div className="space-y-2.5">
        {tricksReversed.map((t, idx) => (
          <div
            key={`${t.roundNumber}-${t.trickNumber}-${idx}`}
            className="rounded-2xl bg-stone-50 border border-stone-200/80 p-2.5 space-y-2"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-stone-700">
                R{t.roundNumber} · {t.isClaimAll ? 'Tout manger' : `Levée #${t.trickNumber}`}
              </span>
              <span
                className={`font-extrabold ${
                  t.winnerTeam === 0 ? 'text-teal-700' : 'text-indigo-700'
                }`}
              >
                {t.winnerName}
                {t.isClaimAll && t.claimedTricksCount ? ` (+${t.claimedTricksCount})` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {t.cards.map((tc, cIdx) => (
                <div key={`${tc.seat}-${tc.card.id}-${cIdx}`} className="flex flex-col items-center gap-0.5">
                  <PlayingCard
                    card={tc.card}
                    size="xs"
                    highlighted={!t.isClaimAll && tc.seat === t.winnerSeat}
                    appearance={replay.appearance}
                  />
                  <span className="text-[9px] text-stone-500 max-w-[38px] truncate">
                    {replay.seats[tc.seat].username}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const bottomHand = frame.hands[bottomSeat];

  return (
    <div className="min-h-screen friendly-bg flex flex-col">
      {/* Compact Header */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-stone-200/90 px-2.5 sm:px-5 py-2 flex items-center justify-between gap-2 shadow-2xs">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs sm:text-sm font-bold px-2.5 sm:px-3 py-1.5 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">{user ? 'Accueil' : 'Connexion'}</span>
          </button>

          <div className="inline-flex items-center gap-1.5 rounded-xl bg-teal-50 border border-teal-200 px-2.5 py-1 text-xs font-extrabold text-teal-800 shrink-0">
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="font-mono">#{replay.code}</span>
          </div>

          {frame.trumpSuit && (
            <div className="inline-flex items-center gap-1 rounded-xl bg-stone-100 border border-stone-200 px-2 py-1 text-xs font-bold text-stone-800 shrink-0">
              <SuitEmblem suit={frame.trumpSuit} appearance={replay.appearance} className="w-4 h-4" />
              <span className="hidden md:inline">{SUIT_NAMES_FR[frame.trumpSuit]}</span>
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 rounded-xl bg-stone-100 border border-stone-200 px-2.5 py-1 text-xs font-mono font-extrabold shrink-0">
            <span className="text-teal-700">{frame.scores[0]}</span>
            <span className="text-stone-400">-</span>
            <span className="text-indigo-700">{frame.scores[1]}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowAllHands((v) => !v)}
            title={showAllHands ? 'Masquer les mains des autres joueurs' : 'Afficher toutes les mains'}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
              showAllHands
                ? 'bg-teal-50 border-teal-300 text-teal-800'
                : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
            }`}
          >
            {showAllHands ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">Toutes les mains</span>
          </button>

          <button
            type="button"
            onClick={handleCopyShareLink}
            title="Copier le lien public du revisionnement"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 px-2.5 py-1.5 text-xs font-bold transition cursor-pointer"
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span className="hidden sm:inline text-emerald-700">Copié !</span>
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5 text-teal-600" />
                <span className="hidden sm:inline">Partager</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileDrawerTab('scores')}
            className="lg:hidden inline-flex items-center gap-1 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 px-2.5 py-1.5 text-xs font-bold transition cursor-pointer"
            title="Pointages & Levées"
          >
            <History className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 max-w-[1600px] w-full mx-auto p-2 sm:p-4 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4">
        <div className="flex flex-col gap-3 min-w-0">
          {!timeline.hasCardMoves && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs sm:text-sm text-amber-900">
              Les coups carte par carte n&apos;étaient pas enregistrés pour cette ancienne partie. Vous pouvez tout de même parcourir chaque ronde et l&apos;évolution des pointages.
            </div>
          )}

          {/* Tabletop */}
          <div className="kaiser-tabletop relative h-[clamp(520px,calc(100dvh-230px),680px)] sm:h-[clamp(600px,calc(100dvh-220px),800px)] rounded-[2rem] friendly-table border-[6px] border-[#c9a982] px-2 py-2.5 sm:p-4 flex flex-col overflow-hidden">
            {/* Top Player */}
            <div className="flex flex-col items-center gap-1.5 z-10 shrink-0">
              {renderSeatPill(topSeat)}
              {renderMiniHandHorizontal(topSeat)}
              <div className="max-w-full px-1">
                <div className="rounded-full bg-white/92 backdrop-blur-xs border border-stone-200/90 px-3 py-0.5 text-[11px] sm:text-xs font-bold text-stone-800 shadow-xs text-center truncate">
                  {frame.actionText}
                </div>
              </div>
            </div>

            {/* Middle Area: Left + Center Trick + Right */}
            <div className="flex-1 min-h-0 flex items-center justify-between gap-1 sm:gap-3 relative my-1">
              {/* Left Player */}
              <div className="flex flex-col items-center gap-1.5 z-10 shrink-0">
                {renderMiniHandVertical(leftSeat)}
                {renderSeatPill(leftSeat, true)}
              </div>

              {/* Center Play Area */}
              <div className="flex-1 h-full flex items-center justify-center relative min-w-0">

                {/* Claim All pile */}
                {frame.kind === 'claim_all' && frame.claimedPile.length > 0 && (
                  <div className="relative w-full h-full flex items-center justify-center">
                    {(['top', 'left', 'right', 'bottom'] as const).map((pos) => {
                      const seatForPos =
                        pos === 'bottom'
                          ? bottomSeat
                          : pos === 'left'
                            ? leftSeat
                            : pos === 'top'
                              ? topSeat
                              : rightSeat;
                      const pileCards = frame.claimedPile.filter((p) => p.seat === seatForPos);
                      if (pileCards.length === 0) return null;
                      const posClass =
                        pos === 'top'
                          ? 'top-[12%] left-1/2 -translate-x-1/2'
                          : pos === 'bottom'
                            ? 'bottom-[10%] left-1/2 -translate-x-1/2'
                            : pos === 'left'
                              ? 'left-[8%] top-1/2 -translate-y-1/2'
                              : 'right-[8%] top-1/2 -translate-y-1/2';
                      return (
                        <div key={pos} className={`absolute ${posClass} flex items-center`}>
                          {pileCards.map((item, idx) => (
                            <div
                              key={`${item.card.id}-${idx}`}
                              style={{
                                marginLeft: idx === 0 ? 0 : -26,
                                transform: `translate(${item.offsetX}px, ${item.offsetY}px) rotate(${item.rotation}deg)`,
                                zIndex: idx + 1,
                              }}
                            >
                              <PlayingCard
                                card={item.card}
                                size="claim"
                                isTrump={frame.trumpSuit !== null && item.card.suit === frame.trumpSuit}
                                appearance={replay.appearance}
                              />
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Active Trick Cards (4 positions stacked in play order) */}
                {(frame.kind === 'card' || frame.kind === 'trick_end') && (
                  <div className="relative w-[195px] h-[200px] sm:w-[290px] sm:h-[260px] flex items-center justify-center">
                    {(['top', 'left', 'right', 'bottom'] as const).map((pos) => {
                      const slot = trickCardByPos[pos];
                      if (!slot) return null;
                      const posClass =
                        pos === 'top'
                          ? 'top-0 left-1/2 -translate-x-1/2'
                          : pos === 'bottom'
                            ? 'bottom-0 left-1/2 -translate-x-1/2'
                            : pos === 'left'
                              ? 'left-0 top-1/2 -translate-y-1/2'
                              : 'right-0 top-1/2 -translate-y-1/2';
                      return (
                        <div
                          key={pos}
                          style={{ zIndex: 10 + slot.playOrder }}
                          className={`absolute ${posClass} transition-all duration-200`}
                        >
                          <PlayingCard
                            card={slot.card}
                            size="trick"
                            highlighted={
                              frame.kind === 'trick_end' && frame.trickWinnerSeat === slot.seat
                            }
                            isTrump={frame.trumpSuit !== null && slot.card.suit === frame.trumpSuit}
                            appearance={replay.appearance}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Bidding / Deal Summary Card */}
                {(frame.kind === 'deal' || frame.kind === 'bid') && (
                  <div className="w-full max-w-xs rounded-2xl bg-white/92 backdrop-blur-md border border-stone-200 p-4 shadow-lg text-center space-y-2.5">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-teal-700">
                      Ronde {frame.roundNumber} · {frame.kind === 'deal' ? 'Distribution' : 'Enchères'}
                    </div>
                    {frame.bids.length === 0 ? (
                      <p className="text-xs text-stone-500">
                        Les cartes sont distribuées. Appuyez sur <strong>Lecture</strong> ou{' '}
                        <strong>Suivant</strong> pour avancer coup par coup.
                      </p>
                    ) : (
                      <div className="space-y-1.5 text-xs">
                        {frame.bids.map((b, i) => {
                          const isTop =
                            !b.pass &&
                            frame.highestBid?.seat === b.seat &&
                            frame.highestBid?.amount === b.amount;
                          return (
                            <div
                              key={`${b.seat}-${i}`}
                              className={`flex items-center justify-between rounded-xl px-3 py-1.5 ${
                                isTop
                                  ? 'bg-teal-50 border border-teal-300 font-extrabold text-teal-900'
                                  : 'bg-stone-50 border border-stone-200/70 text-stone-600'
                              }`}
                            >
                              <span>{replay.seats[b.seat].username}</span>
                              <span>{b.pass ? 'Passe' : `Mise ${b.amount}`}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Round End Overlay Card */}
                {frame.kind === 'round_end' && frame.roundSummary && (
                  <div className="w-full max-w-xs rounded-3xl bg-white/95 backdrop-blur-md border border-amber-300 p-4 sm:p-5 shadow-xl text-center space-y-3">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-amber-700">
                      Fin de la ronde {frame.roundSummary.roundNumber}
                    </div>
                    <div className="font-display text-xl font-bold text-stone-900">
                      {frame.roundSummary.bidSucceeded ? 'Mise réussie !' : 'Mise ratée…'}
                    </div>
                    <p className="text-xs text-stone-600">
                      {replay.seats[frame.roundSummary.bidderSeat].username} a misé{' '}
                      <strong>{frame.roundSummary.bidAmount}</strong>
                      {frame.roundSummary.trumpSuit && (
                        <> ({SUIT_NAMES_FR[frame.roundSummary.trumpSuit]})</>
                      )}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl bg-teal-50 border border-teal-200 p-2">
                        <div className="text-[11px] font-bold text-teal-800">{teamLabel(0)}</div>
                        <div className="text-lg font-extrabold text-stone-900">
                          {frame.roundSummary.team0RoundPts >= 0
                            ? `+${frame.roundSummary.team0RoundPts}`
                            : frame.roundSummary.team0RoundPts}
                        </div>
                        <div className="text-[10px] text-stone-500">
                          Total : {frame.roundSummary.team0Total} / {TARGET_SCORE}
                        </div>
                      </div>
                      <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-2">
                        <div className="text-[11px] font-bold text-indigo-800">{teamLabel(1)}</div>
                        <div className="text-lg font-extrabold text-stone-900">
                          {frame.roundSummary.team1RoundPts >= 0
                            ? `+${frame.roundSummary.team1RoundPts}`
                            : frame.roundSummary.team1RoundPts}
                        </div>
                        <div className="text-[10px] text-stone-500">
                          Total : {frame.roundSummary.team1Total} / {TARGET_SCORE}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Game Over Summary Card */}
                {frame.kind === 'game_over' && (
                  <div className="w-full max-w-sm rounded-3xl bg-white/95 backdrop-blur-md border border-amber-300 p-5 shadow-2xl text-center space-y-3">
                    <div className="w-11 h-11 mx-auto rounded-2xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-600">
                      <Trophy className="w-6 h-6" />
                    </div>
                    <div>
                      <h2 className="font-display text-2xl font-bold text-stone-900">
                        {replay.winningTeam !== null
                          ? `Victoire — ${teamLabel(replay.winningTeam)}`
                          : 'Partie terminée'}
                      </h2>
                      {replay.winningTeam !== null && (
                        <p className="text-xs sm:text-sm text-stone-600 mt-0.5 inline-flex items-center gap-1 justify-center">
                          <Crown className="w-3.5 h-3.5 text-amber-500" />
                          {replay.seats
                            .filter((s) => s.team === replay.winningTeam)
                            .map((s) => s.username)
                            .join(' & ')}
                        </p>
                      )}
                    </div>
                    <div className="inline-flex items-center gap-2 rounded-2xl bg-stone-100 border border-stone-200 px-4 py-2 font-mono text-xl font-extrabold">
                      <span className="text-teal-700">{replay.finalScores[0]}</span>
                      <span className="text-stone-400">-</span>
                      <span className="text-indigo-700">{replay.finalScores[1]}</span>
                    </div>
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setStepIdx(0);
                          setPlaying(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-extrabold px-4 py-2 transition cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Rejouer depuis le début
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Player */}
              <div className="flex flex-col items-center gap-1.5 z-10 shrink-0">
                {renderMiniHandVertical(rightSeat)}
                {renderSeatPill(rightSeat, true)}
              </div>
            </div>

            {/* Bottom Player Fanned Hand */}
            <div className="flex flex-col items-center gap-1.5 z-10 shrink-0">
              {bottomHand.length > 0 && (
                <div className="flex items-end justify-center pt-1">
                  {bottomHand.map((card, idx) => {
                    const mid = (bottomHand.length - 1) / 2;
                    const offset = idx - mid;
                    return (
                      <div
                        key={card.id}
                        style={{
                          marginLeft: idx === 0 ? 0 : 'var(--fan-overlap, -18px)',
                          transform: `rotate(${offset * 2.4}deg) translateY(${Math.abs(offset) * 2.5}px)`,
                          zIndex: idx + 1,
                        }}
                      >
                        <PlayingCard
                          card={card}
                          size="fan"
                          isTrump={frame.trumpSuit !== null && card.suit === frame.trumpSuit}
                          appearance={replay.appearance}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
              {renderSeatPill(bottomSeat)}
            </div>
          </div>

          {/* Playback Controls Dock */}
          <div className="rounded-3xl bg-white/95 border border-stone-200/90 p-3 sm:p-4 shadow-md space-y-3">
            {/* Top row: Round jump pills + Step counter */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {timeline.roundStarts.map((rs) => {
                  const isCurrentRound = frame.roundNumber === rs.roundNumber && frame.kind !== 'game_over';
                  return (
                    <button
                      key={rs.roundNumber}
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setStepIdx(rs.frameIndex);
                      }}
                      className={`rounded-lg px-2 py-0.5 text-xs font-bold transition cursor-pointer ${
                        isCurrentRound
                          ? 'bg-teal-600 text-white shadow-2xs'
                          : 'bg-stone-100 hover:bg-stone-200 text-stone-600'
                      }`}
                    >
                      R{rs.roundNumber}
                    </button>
                  );
                })}
              </div>
              <div className="text-xs font-mono font-bold text-stone-500">
                Coup <span className="text-stone-900">{clampedIdx + 1}</span> / {totalFrames}
              </div>
            </div>

            {/* Progress Scrubber */}
            <input
              type="range"
              min={0}
              max={Math.max(0, totalFrames - 1)}
              value={clampedIdx}
              onChange={(e) => {
                setPlaying(false);
                setStepIdx(Number(e.target.value));
              }}
              aria-label="Position dans le revisionnement"
              className="w-full accent-teal-600 cursor-pointer h-2 rounded-lg"
            />

            {/* Transport Buttons + Speed Selector */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Transport buttons */}
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={goStart}
                  disabled={clampedIdx === 0}
                  title="Aller au début (Home)"
                  aria-label="Aller au début"
                  className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-40 text-stone-700 transition cursor-pointer disabled:cursor-default"
                >
                  <SkipBack className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={stepPrev}
                  disabled={clampedIdx === 0}
                  title="Reculer d'un coup (←)"
                  aria-label="Reculer d'un coup"
                  className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-40 text-stone-700 transition cursor-pointer disabled:cursor-default"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={togglePlay}
                  title={playing ? 'Pause (Espace)' : 'Lecture (Espace)'}
                  aria-label={playing ? 'Pause' : 'Lecture'}
                  className="inline-flex items-center justify-center gap-1.5 h-9 sm:h-10 px-4 sm:px-5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs sm:text-sm font-extrabold shadow-xs transition cursor-pointer"
                >
                  {playing ? (
                    <>
                      <Pause className="w-4 h-4" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" />
                      <span>Lecture</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={stepNext}
                  disabled={clampedIdx >= totalFrames - 1}
                  title="Avancer d'un coup (→)"
                  aria-label="Avancer d'un coup"
                  className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-40 text-stone-700 transition cursor-pointer disabled:cursor-default"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={goEnd}
                  disabled={clampedIdx >= totalFrames - 1}
                  title="Aller à la fin (End)"
                  aria-label="Aller à la fin"
                  className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-40 text-stone-700 transition cursor-pointer disabled:cursor-default"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              {/* Speed pills */}
              <div className="flex items-center gap-1 rounded-xl bg-stone-100 p-1">
                <span className="text-[11px] font-bold text-stone-500 px-1.5 hidden sm:inline">
                  Vitesse
                </span>
                {SPEED_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setSpeed(opt)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-extrabold transition cursor-pointer ${
                      speed === opt
                        ? 'bg-white text-teal-700 shadow-2xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {opt}×
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Right Sidebar */}
        <aside className="hidden lg:flex flex-col rounded-3xl bg-white/95 border border-stone-200/90 shadow-lg overflow-hidden max-h-[calc(100dvh-96px)] sticky top-16">
          <div className="flex border-b border-stone-200 p-1.5 gap-1 bg-stone-50/80">
            <button
              type="button"
              onClick={() => setSidebarTab('scores')}
              className={`flex-1 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                sidebarTab === 'scores'
                  ? 'bg-white text-teal-700 shadow-2xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              Pointages &amp; Rondes
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('tricks')}
              className={`flex-1 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                sidebarTab === 'tricks'
                  ? 'bg-white text-teal-700 shadow-2xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              Levées ({frame.tricksHistory.length})
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            {sidebarTab === 'scores' ? renderScoresPanel() : renderTricksPanel()}
          </div>
        </aside>
      </div>

      {/* Mobile Drawer for Pointages & Levées */}
      {mobileDrawerTab && (
        <div
          className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-end lg:hidden overscroll-contain touch-none"
          onClick={() => setMobileDrawerTab(null)}
        >
          <div
            className="w-full max-h-[82dvh] rounded-t-3xl bg-white shadow-2xl flex flex-col overflow-hidden touch-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setMobileDrawerTab('scores')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    mobileDrawerTab === 'scores'
                      ? 'bg-teal-600 text-white'
                      : 'bg-stone-100 text-stone-600'
                  }`}
                >
                  Pointages
                </button>
                <button
                  type="button"
                  onClick={() => setMobileDrawerTab('tricks')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    mobileDrawerTab === 'tricks'
                      ? 'bg-teal-600 text-white'
                      : 'bg-stone-100 text-stone-600'
                  }`}
                >
                  Levées ({frame.tricksHistory.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerTab(null)}
                className="w-8 h-8 rounded-xl bg-stone-100 text-stone-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain touch-pan-y p-4">
              {mobileDrawerTab === 'scores' ? renderScoresPanel() : renderTricksPanel()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
