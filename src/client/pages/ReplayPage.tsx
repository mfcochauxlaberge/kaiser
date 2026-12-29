import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Crown,
  Gavel,
  Link2,
  Loader2,
  ScrollText,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  formatCardLabelFr,
  type GameReplayData,
  type SeatIndex,
  SUIT_NAMES_FR,
  TARGET_SCORE,
  type TeamIndex,
  type UserProfile,
} from '../../shared/types';
import { buildReplayActionFeed } from '../../shared/replayEngine';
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

export const ReplayPage: React.FC<ReplayPageProps> = ({
  code,
  user,
  onBack,
  onOpenProfile,
}) => {
  const [replay, setReplay] = useState<GameReplayData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [expandedHands, setExpandedHands] = useState<Record<number, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setExpandedHands({});

    apiGetGameReplay(code)
      .then((res) => {
        if (!cancelled) setReplay(res.replay);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Impossible de charger cette partie.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [code]);

  const feed = useMemo(() => {
    if (!replay) return null;
    return buildReplayActionFeed(replay);
  }, [replay]);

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

  const scrollToElement = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 friendly-bg text-stone-600 gap-3">
        <Loader2 className="w-8 h-8 text-teal-600 animate-spin" />
        <p className="text-sm font-medium">Chargement de la partie #{code.toUpperCase()}…</p>
      </div>
    );
  }

  if (error || !replay || !feed) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 friendly-bg">
        <div className="max-w-md w-full rounded-3xl bg-white border border-stone-200 p-8 text-center shadow-xl">
          <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-3" />
          <h2 className="font-display text-2xl font-bold text-stone-900 mb-2">
            Partie indisponible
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

  const seatName = (seat: SeatIndex): string =>
    replay.seats[seat]?.username ?? `Siège ${seat + 1}`;

  const teamDot = (team: TeamIndex) =>
    team === 0 ? 'bg-teal-500' : 'bg-indigo-500';

  const teamTextClass = (team: TeamIndex) =>
    team === 0 ? 'text-teal-800' : 'text-indigo-800';

  const renderPlayerBadge = (seat: SeatIndex) => {
    const info = replay.seats[seat];
    const rank = info.elo != null ? getRankForElo(info.elo) : null;
    const entityType: 'user' | 'ai' | null =
      !info.isBot && info.userId ? 'user' : info.modelId ? 'ai' : null;
    const entityId = !info.isBot ? info.userId : info.modelId;
    const clickable = Boolean(onOpenProfile && entityType && entityId);

    const content = (
      <>
        {rank && <RankIcon rank={rank} className="w-3.5 h-3.5 shrink-0" />}
        <span className="truncate">{info.username ?? `Siège ${seat + 1}`}</span>
        {info.isBot && <Bot className="w-3 h-3 text-indigo-500 shrink-0" />}
      </>
    );

    if (clickable) {
      return (
        <button
          type="button"
          onClick={() => onOpenProfile?.(entityType!, entityId!)}
          className="inline-flex items-center gap-1 font-bold hover:text-teal-700 transition cursor-pointer min-w-0"
        >
          {content}
        </button>
      );
    }
    return <span className="inline-flex items-center gap-1 font-bold min-w-0">{content}</span>;
  };

  return (
    <div id="replay-top" className="min-h-screen friendly-bg pb-16">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-white/92 backdrop-blur-md border-b border-stone-200/90 shadow-2xs">
        <div className="max-w-3xl mx-auto px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2">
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
              <ScrollText className="w-3.5 h-3.5" />
              <span className="font-mono">#{replay.code}</span>
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-xl bg-stone-100 border border-stone-200 px-2.5 py-1 text-xs font-mono font-extrabold shrink-0">
              <span className="text-teal-700">{replay.finalScores[0]}</span>
              <span className="text-stone-400">-</span>
              <span className="text-indigo-700">{replay.finalScores[1]}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyShareLink}
            title="Copier le lien public de cette partie"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 px-3 py-1.5 text-xs font-bold transition cursor-pointer shrink-0"
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700">Lien copié</span>
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5 text-teal-600" />
                <span>Partager</span>
              </>
            )}
          </button>
        </div>

        {/* Quick Round Jump Strip */}
        {feed.rounds.length > 0 && (
          <div className="max-w-3xl mx-auto px-3 sm:px-5 pb-2 flex items-center gap-1.5 overflow-x-auto">
            <span className="text-[11px] font-bold text-stone-400 shrink-0 mr-0.5">Rondes :</span>
            {feed.rounds.map((r) => (
              <button
                key={r.roundNumber}
                type="button"
                onClick={() => scrollToElement(`round-${r.roundNumber}`)}
                className="rounded-lg bg-stone-100 hover:bg-teal-50 hover:text-teal-800 border border-stone-200/80 px-2.5 py-0.5 text-xs font-bold text-stone-700 transition cursor-pointer shrink-0"
              >
                R{r.roundNumber}
              </button>
            ))}
            <button
              type="button"
              onClick={() => scrollToElement('replay-end')}
              className="rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2.5 py-0.5 text-xs font-bold text-amber-900 transition cursor-pointer shrink-0"
            >
              Fin
            </button>
          </div>
        )}
      </header>

      <main className="max-w-3xl mx-auto px-3 sm:px-5 pt-4 sm:pt-6 space-y-5">
        {/* Match Summary Card */}
        <section className="rounded-3xl bg-white/95 border border-stone-200/90 p-4 sm:p-6 shadow-md space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-stone-900 flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-500 shrink-0" />
                Déroulement de la partie #{replay.code}
              </h1>
              {replay.finishedAt && (
                <p className="text-xs text-stone-500 mt-0.5">
                  Terminée le{' '}
                  {new Date(replay.finishedAt).toLocaleDateString('fr-CA', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {' · '}
                  {feed.rounds.length} {feed.rounds.length > 1 ? 'rondes' : 'ronde'}
                </p>
              )}
            </div>
            {replay.forfeitTeam !== null && (
              <span className="rounded-full bg-rose-100 text-rose-800 px-3 py-1 text-xs font-bold">
                Terminée par forfait
              </span>
            )}
          </div>

          {/* Teams & Final Score */}
          <div className="grid grid-cols-2 gap-3">
            {([0, 1] as TeamIndex[]).map((team) => {
              const isWinner = replay.winningTeam === team;
              const teamSeats = ([0, 1, 2, 3] as SeatIndex[]).filter(
                (s) => replay.seats[s].team === team
              );
              return (
                <div
                  key={team}
                  className={`rounded-2xl border p-3.5 ${
                    team === 0
                      ? isWinner
                        ? 'bg-teal-50/90 border-teal-400'
                        : 'bg-teal-50/40 border-teal-200/80'
                      : isWinner
                        ? 'bg-indigo-50/90 border-indigo-400'
                        : 'bg-indigo-50/40 border-indigo-200/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-xs font-extrabold ${teamTextClass(team)}`}>
                      {team === 0 ? 'Équipe A (N/S)' : 'Équipe B (E/O)'}
                    </span>
                    {isWinner && <Crown className="w-4 h-4 text-amber-500 shrink-0" />}
                  </div>
                  <div className="mt-1.5 flex flex-col gap-0.5 text-xs sm:text-sm text-stone-800">
                    {teamSeats.map((s) => (
                      <div key={s}>{renderPlayerBadge(s)}</div>
                    ))}
                  </div>
                  <div className="mt-2 font-mono text-2xl font-extrabold text-stone-900">
                    {replay.finalScores[team]}
                    <span className="text-xs font-normal text-stone-400"> / {TARGET_SCORE}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {!feed.hasCardMoves && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
              Les coups carte par carte n&apos;étaient pas enregistrés pour cette ancienne partie. Les rondes, enchères gagnantes et pointages restent affichés ci-dessous.
            </div>
          )}
        </section>

        {/* Chronological Rounds & Actions Feed */}
        {feed.rounds.map((round) => {
          const handsOpen = Boolean(expandedHands[round.roundNumber]);
          return (
            <section
              key={round.roundNumber}
              id={`round-${round.roundNumber}`}
              className="scroll-mt-28 rounded-3xl bg-white/95 border border-stone-200/90 shadow-md overflow-hidden"
            >
              {/* Round Header */}
              <div className="bg-stone-50/90 border-b border-stone-200/80 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-lg font-bold text-stone-900">
                    Ronde {round.roundNumber}
                  </span>
                  <span className="text-xs text-stone-500">
                    Donneur : <strong className="text-stone-700">{seatName(round.dealerSeat)}</strong>
                  </span>
                  {round.trumpSuit && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white border border-stone-200 px-2.5 py-0.5 text-xs font-bold text-stone-800">
                      <SuitEmblem
                        suit={round.trumpSuit}
                        appearance={replay.appearance}
                        className="w-3.5 h-3.5"
                      />
                      Atout {SUIT_NAMES_FR[round.trumpSuit]}
                    </span>
                  )}
                </div>

                {round.highestBid && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-xs font-extrabold text-teal-800">
                    Mise {round.highestBid.amount} · {seatName(round.highestBid.seat)}
                  </span>
                )}
              </div>

              <div className="p-3.5 sm:p-5 space-y-4">
                {/* Optional Collapsible Starting Hands */}
                {round.hasHands && (
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHands((prev) => ({
                          ...prev,
                          [round.roundNumber]: !prev[round.roundNumber],
                        }))
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 text-stone-700 px-3 py-1.5 text-xs font-bold transition cursor-pointer"
                    >
                      {handsOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      {handsOpen
                        ? 'Masquer les mains distribuées'
                        : 'Voir les 4 mains distribuées'}
                    </button>

                    {handsOpen && (
                      <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {([0, 1, 2, 3] as SeatIndex[]).map((seat) => (
                          <div
                            key={seat}
                            className="rounded-2xl bg-stone-50 border border-stone-200/80 p-2.5 space-y-1.5"
                          >
                            <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
                              <span
                                className={`w-2 h-2 rounded-full ${teamDot(replay.seats[seat].team)}`}
                              />
                              <span>{seatName(seat)}</span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {round.initialHands[seat].map((card) => (
                                <PlayingCard
                                  key={card.id}
                                  card={card}
                                  size="xs"
                                  isTrump={round.trumpSuit !== null && card.suit === round.trumpSuit}
                                  appearance={replay.appearance}
                                />
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 1. Bidding Events */}
                {round.bids.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-stone-400 flex items-center gap-1.5">
                      <Gavel className="w-3.5 h-3.5" />
                      Enchères
                    </div>
                    <div className="rounded-2xl border border-stone-200/80 divide-y divide-stone-100 overflow-hidden">
                      {round.bids.map((b, idx) => (
                        <div
                          key={`${b.seat}-${idx}`}
                          className={`px-3 py-2 text-xs sm:text-sm flex items-center justify-between gap-2 ${
                            b.isWinningBid ? 'bg-teal-50/70' : 'bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${teamDot(replay.seats[b.seat].team)}`}
                            />
                            <span className="font-bold text-stone-800 truncate">
                              {seatName(b.seat)}
                            </span>
                            {b.autoPlayed && (
                              <span className="text-[10px] text-stone-400 font-semibold">
                                (auto)
                              </span>
                            )}
                          </div>
                          {b.pass ? (
                            <span className="text-xs font-semibold text-stone-400">Passe</span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                                b.isWinningBid
                                  ? 'bg-teal-600 text-white'
                                  : 'bg-stone-100 text-stone-700'
                              }`}
                            >
                              {b.isWinningBid && <Crown className="w-3 h-3 text-amber-300" />}
                              Mise {b.amount}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 2. Tricks & Claim-All Events */}
                {round.groups.length > 0 && (
                  <div className="space-y-2.5">
                    {round.groups.map((group, gIdx) => {
                      if (group.kind === 'claim_all') {
                        return (
                          <div
                            key={`claim-${gIdx}`}
                            className="rounded-2xl bg-amber-50/80 border border-amber-300 p-3 sm:p-3.5 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-amber-950">
                                <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                                <span>
                                  {seatName(group.seat)} mange tout ! (+{group.remainingTricks}{' '}
                                  {group.remainingTricks > 1 ? 'levées' : 'levée'})
                                </span>
                              </div>
                              <div className="flex items-center gap-1">
                                {group.capturedBonus && (
                                  <span className="rounded-full bg-[#b91c1c] text-white px-2 py-0.5 text-[10px] font-extrabold">
                                    +5
                                  </span>
                                )}
                                {group.capturedPenalty && (
                                  <span className="rounded-full bg-[#4a280e] text-amber-200 px-2 py-0.5 text-[10px] font-extrabold">
                                    -3
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {([0, 1, 2, 3] as SeatIndex[]).map((seat) => {
                                const seatPile = group.claimedPile.filter((c) => c.seat === seat);
                                if (seatPile.length === 0) return null;
                                return (
                                  <div
                                    key={seat}
                                    className="rounded-xl bg-white/90 border border-amber-200/80 p-2 space-y-1"
                                  >
                                    <div className="text-[11px] font-bold text-stone-700">
                                      {seatName(seat)}
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                      {seatPile.map((item, idx) => (
                                        <PlayingCard
                                          key={`${item.card.id}-${idx}`}
                                          card={item.card}
                                          size="xs"
                                          isTrump={
                                            round.trumpSuit !== null &&
                                            item.card.suit === round.trumpSuit
                                          }
                                          appearance={replay.appearance}
                                        />
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }

                      // Regular Trick Block
                      return (
                        <div
                          key={`trick-${group.trickNumber}-${gIdx}`}
                          className="rounded-2xl border border-stone-200/85 overflow-hidden bg-white"
                        >
                          <div className="bg-stone-50/80 border-b border-stone-100 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-extrabold text-stone-700">
                              Levée #{group.trickNumber}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {group.capturedBonus && (
                                <span className="rounded-full bg-[#b91c1c] text-white px-2 py-0.5 text-[10px] font-extrabold">
                                  +5
                                </span>
                              )}
                              {group.capturedPenalty && (
                                <span className="rounded-full bg-[#4a280e] text-amber-200 px-2 py-0.5 text-[10px] font-extrabold">
                                  -3
                                </span>
                              )}
                              {group.winnerSeat !== null && group.winnerTeam !== null && (
                                <span
                                  className={`inline-flex items-center gap-1 font-extrabold ${teamTextClass(group.winnerTeam)}`}
                                >
                                  <Crown className="w-3 h-3 text-amber-500" />
                                  {seatName(group.winnerSeat)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="divide-y divide-stone-100">
                            {group.plays.map((p) => (
                              <div
                                key={`${p.seat}-${p.card.id}`}
                                className={`px-3 py-2 flex items-center justify-between gap-2.5 ${
                                  p.isWinner ? 'bg-amber-50/55' : ''
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="text-[11px] font-mono font-bold text-stone-400 w-4 shrink-0">
                                    {p.order}.
                                  </span>
                                  <PlayingCard
                                    card={p.card}
                                    size="xs"
                                    highlighted={p.isWinner}
                                    isTrump={
                                      round.trumpSuit !== null && p.card.suit === round.trumpSuit
                                    }
                                    appearance={replay.appearance}
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 text-xs sm:text-sm">
                                      <span
                                        className={`w-2 h-2 rounded-full shrink-0 ${teamDot(replay.seats[p.seat].team)}`}
                                      />
                                      <span className="font-bold text-stone-900 truncate">
                                        {seatName(p.seat)}
                                      </span>
                                      {p.autoPlayed && (
                                        <span className="text-[10px] text-stone-400 font-semibold">
                                          (auto)
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-stone-500 flex flex-wrap items-center gap-1.5">
                                      <span>{formatCardLabelFr(p.card, replay.appearance)}</span>
                                      {p.definedTrump && (
                                        <span className="rounded-full bg-teal-100 text-teal-800 px-1.5 py-0.2 text-[10px] font-extrabold">
                                          Définit l&apos;atout
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {p.isWinner && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[11px] font-extrabold text-amber-900 shrink-0">
                                    <Crown className="w-3 h-3 text-amber-600" />
                                    Gagne
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 3. Round Result Footer */}
                {round.summary && (
                  <div className="rounded-2xl bg-stone-50 border border-stone-200/90 p-3 sm:p-3.5 flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm">
                    <div className="space-y-0.5">
                      <div className="font-extrabold text-stone-900">
                        {round.summary.bidSucceeded ? 'Mise réussie !' : 'Mise ratée…'}
                      </div>
                      <div className="text-xs text-stone-500">
                        Levées : Équipe A {round.summary.team0Tricks} — {round.summary.team1Tricks}{' '}
                        Équipe B
                      </div>
                    </div>

                    <div className="flex items-center gap-3 font-mono">
                      <div className="text-right">
                        <div className="text-[11px] font-sans font-bold text-teal-800">
                          Équipe A ({round.summary.team0RoundPts >= 0 ? `+${round.summary.team0RoundPts}` : round.summary.team0RoundPts})
                        </div>
                        <div className="text-sm font-extrabold text-stone-900">
                          {round.summary.team0Total}
                        </div>
                      </div>
                      <span className="text-stone-300 font-bold">/</span>
                      <div className="text-right">
                        <div className="text-[11px] font-sans font-bold text-indigo-800">
                          Équipe B ({round.summary.team1RoundPts >= 0 ? `+${round.summary.team1RoundPts}` : round.summary.team1RoundPts})
                        </div>
                        <div className="text-sm font-extrabold text-stone-900">
                          {round.summary.team1Total}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          );
        })}

        {/* Final End-of-Game Card */}
        <section
          id="replay-end"
          className="scroll-mt-28 rounded-3xl bg-white/95 border border-amber-300 p-5 sm:p-6 shadow-md space-y-4 text-center"
        >
          <div className="w-11 h-11 mx-auto rounded-2xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-600">
            <Trophy className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-stone-900">
              {replay.winningTeam === 0
                ? 'Victoire — Équipe A (N/S)'
                : replay.winningTeam === 1
                  ? 'Victoire — Équipe B (E/O)'
                  : 'Fin de la partie'}
            </h2>
            {replay.winningTeam !== null && (
              <p className="text-sm text-stone-600 mt-0.5">
                {replay.seats
                  .filter((s) => s.team === replay.winningTeam)
                  .map((s) => s.username)
                  .join(' & ')}
              </p>
            )}
          </div>

          <div className="inline-flex items-center gap-2 rounded-2xl bg-stone-100 border border-stone-200 px-5 py-2 font-mono text-2xl font-extrabold">
            <span className="text-teal-700">{replay.finalScores[0]}</span>
            <span className="text-stone-400">-</span>
            <span className="text-indigo-700">{replay.finalScores[1]}</span>
          </div>

          {replay.eloChanges.length > 0 && (
            <div className="max-w-md mx-auto rounded-2xl bg-stone-50 border border-stone-200 p-3.5 text-left">
              <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400 mb-2">
                Ajustement Elo &amp; rangs
              </div>
              <div className="space-y-1.5 text-xs">
                {replay.eloChanges.map((c) => {
                  const rc = getRankChange(c.eloBefore, c.eloAfter);
                  return (
                    <div key={c.seat} className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-stone-800 truncate">
                        <RankIcon rank={rc.after} className="w-4 h-4 shrink-0" />
                        <span className="truncate">{c.entityName}</span>
                      </span>
                      <span className="font-mono shrink-0">
                        <span className="text-stone-400">{c.eloBefore} → </span>
                        <strong className="text-stone-900">{c.eloAfter}</strong>{' '}
                        <span
                          className={
                            c.delta >= 0
                              ? 'text-teal-700 font-extrabold'
                              : 'text-rose-600 font-extrabold'
                          }
                        >
                          ({c.delta >= 0 ? `+${c.delta}` : c.delta})
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => scrollToElement('replay-top')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 px-4 py-2 text-xs sm:text-sm font-bold transition cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
              Remonter en haut
            </button>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white px-4 py-2 text-xs sm:text-sm font-bold transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              {user ? "Retour à l'accueil" : 'Aller à la connexion'}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
};
