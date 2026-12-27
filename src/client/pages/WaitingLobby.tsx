import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Crown,
  Globe,
  Link2,
  Lock,
  Trash2,
  Trophy,
  UserCheck,
  UserX,
  Users,
  Armchair,
} from 'lucide-react';
import {
  type AIModelSummary,
  type ClientMessage,
  type PublicGameState,
  type SeatIndex,
  SEAT_LABELS_FR,
} from '../../shared/types';
import { apiGetModels } from '../api';
import { RankBadge } from '../components/RankBadge';
import { SuitEmblem } from '../components/SuitEmblem';

interface WaitingLobbyProps {
  state: PublicGameState;
  currentUserId: string;
  onSend: (msg: ClientMessage) => void;
  onLeavePage: () => void;
}

export const WaitingLobby: React.FC<WaitingLobbyProps> = ({
  state,
  currentUserId,
  onSend,
  onLeavePage,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [models, setModels] = useState<AIModelSummary[]>([]);
  const [selectedModelBySeat, setSelectedModelBySeat] = useState<Record<number, string>>({});
  const [now, setNow] = useState(() => Date.now());
  const [clockOffset, setClockOffset] = useState(() => state.serverNow - Date.now());

  useEffect(() => {
    setClockOffset(state.serverNow - Date.now());
  }, [state.serverNow]);

  useEffect(() => {
    if (!state.hostDisconnectedSince) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [state.hostDisconnectedSince]);

  const isHost = currentUserId === state.hostUserId;
  const mySeatInfo = state.seats.find((s) => !s.isBot && s.userId === currentUserId) ?? null;

  const hostOfflineSeconds =
    !isHost && state.hostDisconnectedSince
      ? Math.max(0, Math.floor((now + clockOffset - state.hostDisconnectedSince) / 1000))
      : null;
  const canClaimHost = hostOfflineSeconds !== null && hostOfflineSeconds >= 30;

  useEffect(() => {
    if (!isHost) return;
    let active = true;
    apiGetModels()
      .then((res) => {
        if (active) setModels(res.models);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, [isHost]);

  const seatedModelIds = new Set(
    state.seats.filter((s) => s.occupied && s.modelId).map((s) => s.modelId as string)
  );
  const availableModels = models.filter((m) => !seatedModelIds.has(m.id));

  const inviteUrl = `${window.location.origin}/partie/${state.code}`;
  const readyCount = state.seats.filter((s) => s.occupied && s.ready).length;

  const copyCode = async () => {
    await navigator.clipboard.writeText(state.code).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(inviteUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const renderSeatCard = (seatIndex: SeatIndex) => {
    const seat = state.seats[seatIndex];
    const isMe = !seat.isBot && seat.userId === currentUserId;
    const isTeamA = seat.team === 0;
    const currentSelection = selectedModelBySeat[seatIndex];
    const chosenModelId =
      currentSelection && availableModels.some((m) => m.id === currentSelection)
        ? currentSelection
        : (availableModels[0]?.id ?? '');

    return (
      <div
        key={seatIndex}
        className={`rounded-2xl border p-4 transition ${
          isMe
            ? 'bg-teal-50/90 border-teal-400 shadow-md shadow-teal-500/10'
            : seat.occupied
              ? 'bg-white border-stone-200 shadow-xs'
              : 'bg-stone-50/80 border-dashed border-stone-300'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <span
            className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
              isTeamA ? 'bg-teal-100 text-teal-800' : 'bg-indigo-100 text-indigo-800'
            }`}
          >
            {SEAT_LABELS_FR[seatIndex]}
          </span>
          {seat.occupied && (
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${
                seat.ready
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  : 'bg-stone-100 text-stone-500 border border-stone-200'
              }`}
            >
              {seat.ready ? (
                <>
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  Prêt
                </>
              ) : (
                <>
                  <Circle className="w-3 h-3 text-stone-400" />
                  Pas prêt
                </>
              )}
            </span>
          )}
        </div>

        {seat.occupied ? (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-lg shrink-0 ${
                  seat.isBot
                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                    : isTeamA
                      ? 'bg-teal-100 text-teal-800 border border-teal-200'
                      : 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                }`}
              >
                {seat.isBot ? <Bot className="w-5 h-5" /> : seat.username?.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-bold text-stone-900 truncate flex items-center gap-1.5">
                  {seat.userId === state.hostUserId && (
                    <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  )}
                  <span className="truncate">{seat.username}</span>
                  {isMe && (
                    <span className="text-[10px] uppercase bg-teal-600 text-white font-bold px-1.5 py-0.5 rounded shrink-0">
                      Vous
                    </span>
                  )}
                  {!seat.isBot && !seat.connected && !isMe && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-stone-200 text-stone-600 px-1.5 py-0.5 text-[10px] font-semibold shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-stone-400 animate-pulse" />
                      Reconnexion…
                    </span>
                  )}
                </div>
                <div className="text-xs text-stone-500 flex items-center gap-1.5 flex-wrap">
                  <span>
                    {seat.isBot
                      ? 'IA classée'
                      : seat.userId === state.hostUserId
                        ? 'Créateur'
                        : seat.partyId
                          ? 'En équipe'
                          : 'Joueur'}
                  </span>
                  {seat.elo !== null && (
                    <>
                      <RankBadge elo={seat.elo} size="xs" />
                      <span className="font-mono font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded text-[10px]">
                        {seat.elo} Elo
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {isMe && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onSend({ type: 'toggle_ready' })}
                  className={`flex-1 rounded-xl font-bold py-2 text-xs transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    seat.ready
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs'
                      : 'bg-teal-600 hover:bg-teal-500 text-white shadow-xs'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  {seat.ready ? 'Prêt (annuler)' : 'Je suis prêt'}
                </button>
                <button
                  type="button"
                  onClick={() => onSend({ type: 'leave_seat' })}
                  className="rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold px-3 py-2 transition cursor-pointer"
                >
                  Quitter
                </button>
              </div>
            )}

            {seat.isBot && isHost && (
              <button
                type="button"
                onClick={() => onSend({ type: 'remove_bot', seat: seatIndex })}
                className="w-full rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold py-2 transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Retirer l&apos;IA
              </button>
            )}

            {!seat.isBot && !isMe && isHost && (
              <button
                type="button"
                onClick={() => onSend({ type: 'kick_player', seat: seatIndex })}
                className="w-full rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold py-2 transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <UserX className="w-3.5 h-3.5" />
                {seat.partyId ? "Renvoyer l'équipe" : 'Renvoyer'}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => onSend({ type: 'choose_seat', seat: seatIndex })}
              className="w-full rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold py-2.5 text-sm transition flex items-center justify-center gap-2 cursor-pointer shadow-xs"
            >
              <Armchair className="w-4 h-4" />
              Choisir ce siège
            </button>

            {isHost && (
              <div className="pt-2 border-t border-stone-200 space-y-2">
                <div className="text-[11px] font-semibold text-stone-500 flex items-center gap-1">
                  <Bot className="w-3.5 h-3.5 text-amber-600" />
                  Ou ajouter une IA classée :
                </div>
                {availableModels.length > 0 ? (
                  <div className="flex gap-1.5">
                    <select
                      aria-label={`Modèle IA pour le siège ${seatIndex + 1}`}
                      value={chosenModelId}
                      onChange={(e) =>
                        setSelectedModelBySeat((prev) => ({
                          ...prev,
                          [seatIndex]: e.target.value,
                        }))
                      }
                      className="flex-1 min-w-0 rounded-xl bg-white border border-stone-200 px-2.5 py-1.5 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      {availableModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.elo} Elo)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!chosenModelId}
                      onClick={() =>
                        chosenModelId &&
                        onSend({ type: 'add_bot', seat: seatIndex, modelId: chosenModelId })
                      }
                      className="rounded-xl bg-amber-100 hover:bg-amber-200 disabled:opacity-40 border border-amber-300 text-amber-900 px-3 py-1.5 text-xs font-bold transition cursor-pointer shrink-0"
                    >
                      + IA
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] text-stone-400 italic">
                    {models.length === 0
                      ? 'Chargement des IA…'
                      : 'Toutes les IA disponibles sont déjà assises.'}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen friendly-bg p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onLeavePage}
            className="flex items-center gap-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-4 py-2.5 text-sm font-semibold text-stone-700 transition cursor-pointer shadow-xs"
          >
            <ArrowLeft className="w-4 h-4" />
            Quitter le salon
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {/* Privacy toggle (Host) or badge (Guests) */}
            {isHost ? (
              <button
                type="button"
                onClick={() => onSend({ type: 'set_privacy', isPrivate: !state.isPrivate })}
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-bold transition cursor-pointer shadow-xs ${
                  state.isPrivate
                    ? 'bg-stone-800 hover:bg-stone-700 border-stone-700 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-600 text-white'
                }`}
                title="Cliquer pour basculer entre Privé et Public"
              >
                {state.isPrivate ? (
                  <>
                    <Lock className="w-4 h-4" />
                    Privé
                  </>
                ) : (
                  <>
                    <Globe className="w-4 h-4" />
                    Public
                  </>
                )}
              </button>
            ) : (
              <span
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
                  state.isPrivate
                    ? 'bg-stone-100 border-stone-200 text-stone-700'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                {state.isPrivate ? (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    Salon privé
                  </>
                ) : (
                  <>
                    <Globe className="w-3.5 h-3.5" />
                    Salon public
                  </>
                )}
              </span>
            )}

            <div className="flex items-center gap-2 rounded-xl bg-white border border-teal-200 px-3.5 py-2 shadow-xs">
              <span className="text-xs text-stone-500">Code :</span>
              <span className="font-mono text-base sm:text-lg font-extrabold tracking-widest text-teal-800">
                {state.code}
              </span>
              <button
                type="button"
                onClick={copyCode}
                title="Copier le code"
                className="p-1 rounded-lg hover:bg-stone-100 text-stone-500 hover:text-stone-900 transition cursor-pointer"
              >
                {copiedCode ? (
                  <Check className="w-4 h-4 text-teal-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={copyLink}
              className="flex items-center gap-2 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-teal-800 transition cursor-pointer"
            >
              {copiedLink ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
              {copiedLink ? 'Lien copié !' : 'Copier le lien'}
            </button>
          </div>
        </div>

        {/* Host disconnected banner: allow taking over after 30s of inactivity */}
        {!isHost && hostOfflineSeconds !== null && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs sm:text-sm font-semibold text-amber-950 flex items-center gap-2">
              <Crown className="w-4 h-4 text-amber-600 shrink-0" />
              {canClaimHost ? (
                <span>
                  L&apos;hôte du salon est déconnecté depuis plus de 30 s. Vous pouvez prendre le
                  relais.
                </span>
              ) : (
                <span>
                  L&apos;hôte est en cours de reconnexion… Relais possible dans{' '}
                  <strong className="font-mono">{Math.max(1, 30 - hostOfflineSeconds)} s</strong>.
                </span>
              )}
            </div>
            {canClaimHost && (
              <button
                type="button"
                onClick={() => onSend({ type: 'claim_host' })}
                className="rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold px-4 py-2 text-xs sm:text-sm shadow-xs transition cursor-pointer shrink-0"
              >
                Devenir hôte
              </button>
            )}
          </div>
        )}

        {/* Lobby Header */}
        <div className="rounded-3xl bg-white/95 border border-stone-200 p-5 sm:p-8 shadow-xl shadow-stone-300/25">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 border border-amber-200 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-900 mb-2">
                <Trophy className="w-3.5 h-3.5 text-amber-600" />
                Match classé Elo · {readyCount} / 4 prêts
              </div>
              <h1 className="font-display text-3xl font-bold text-stone-900">Salon en attente</h1>
              <p className="text-sm text-stone-500 mt-1">
                La partie démarre automatiquement dès que les 4 sièges sont occupés et que tout le
                monde est prêt.{' '}
                {state.isPrivate
                  ? 'Salon privé : seuls les joueurs invités par code peuvent entrer.'
                  : 'Salon public : des joueurs en recherche peuvent remplir les sièges vides.'}
              </p>
            </div>

            {mySeatInfo && (
              <button
                type="button"
                onClick={() => onSend({ type: 'toggle_ready' })}
                className={`rounded-2xl font-extrabold px-7 py-3.5 shadow-md transition flex items-center justify-center gap-2.5 cursor-pointer shrink-0 ${
                  mySeatInfo.ready
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/20'
                    : 'bg-teal-600 hover:bg-teal-500 text-white shadow-teal-600/20'
                }`}
              >
                <CheckCircle2 className="w-5 h-5" />
                {mySeatInfo.ready ? 'Prêt ! (Cliquer pour annuler)' : 'Je suis prêt'}
              </button>
            )}
          </div>

          {/* Table visual grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <div className="md:col-start-2">{renderSeatCard(2)}</div>
            <div className="md:col-start-1 md:row-start-2">{renderSeatCard(1)}</div>

            {/* Center cozy table emblem */}
            <div className="hidden md:flex md:col-start-2 md:row-start-2 flex-col items-center justify-center rounded-3xl friendly-table border-4 border-[#c9a982] p-6 min-h-[160px] text-center">
              <div className="flex items-center gap-2 mb-2">
                <SuitEmblem suit="FR" appearance={state.appearance} className="w-5 h-5" />
                <SuitEmblem suit="RU" appearance={state.appearance} className="w-5 h-5" />
                <SuitEmblem suit="DE" appearance={state.appearance} className="w-5 h-5" />
                <SuitEmblem suit="EN" appearance={state.appearance} className="w-5 h-5" />
              </div>
              <div className="font-display text-lg font-bold text-stone-900">Kaiser</div>
              <div className="text-xs font-semibold text-teal-800 mt-1">
                {readyCount} / 4 joueurs prêts
              </div>
              <div className="text-[11px] text-stone-600 mt-1.5">
                40 points · 10 min / tour · Elo
              </div>
            </div>

            <div className="md:col-start-3 md:row-start-2">{renderSeatCard(3)}</div>
            <div className="md:col-start-2 md:row-start-3">{renderSeatCard(0)}</div>
          </div>

          {/* Spectators & activity */}
          <div className="mt-6 pt-5 border-t border-stone-200 flex flex-wrap items-center justify-between gap-4 text-xs text-stone-500">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-stone-400" />
              <span>
                Dans le salon (sans siège) :{' '}
                {state.spectators.length === 0
                  ? 'Aucun'
                  : state.spectators.map((s) => s.username).join(', ')}
              </span>
            </div>
            {state.lastActionText && (
              <div className="flex items-center gap-1.5 text-teal-700 font-medium">
                <UserCheck className="w-4 h-4" />
                {state.lastActionText}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
