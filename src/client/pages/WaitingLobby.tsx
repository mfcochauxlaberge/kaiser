import React, { useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  Play,
  Trash2,
  UserCheck,
  Users,
  Link2,
  Armchair,
} from 'lucide-react';
import {
  BOT_LEVEL_LABELS_FR,
  type BotLevel,
  type ClientMessage,
  type PublicGameState,
  type SeatIndex,
  SEAT_LABELS_FR,
} from '../../shared/types';
import { SuitEmblem } from '../components/SuitEmblem';

interface WaitingLobbyProps {
  state: PublicGameState;
  currentUserId: string;
  onSend: (msg: ClientMessage) => void;
  onLeavePage: () => void;
}

const BOT_LEVELS: BotLevel[] = ['bad', 'good', 'very_good'];

export const WaitingLobby: React.FC<WaitingLobbyProps> = ({
  state,
  currentUserId,
  onSend,
  onLeavePage,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedBotLevel, setSelectedBotLevel] = useState<Record<number, BotLevel>>({
    0: 'good',
    1: 'good',
    2: 'good',
    3: 'good',
  });

  const inviteUrl = `${window.location.origin}/partie/${state.code}`;
  const allOccupied = state.seats.every((s) => s.occupied);
  const canStart =
    allOccupied &&
    (currentUserId === state.hostUserId || state.seats.some((s) => s.userId === currentUserId));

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
    const level = selectedBotLevel[seatIndex] ?? 'good';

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
        <div className="flex items-center justify-between mb-3">
          <span
            className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
              isTeamA ? 'bg-teal-100 text-teal-800' : 'bg-indigo-100 text-indigo-800'
            }`}
          >
            {SEAT_LABELS_FR[seatIndex]}
          </span>
          {seat.occupied && (
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                seat.connected ? 'bg-emerald-500' : 'bg-stone-400'
              }`}
              title={seat.connected ? 'Connecté' : 'Déconnecté'}
            />
          )}
        </div>

        {seat.occupied ? (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-lg ${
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
                  {seat.username}
                  {isMe && (
                    <span className="text-[10px] uppercase bg-teal-600 text-white font-bold px-1.5 py-0.5 rounded">
                      Vous
                    </span>
                  )}
                </div>
                <div className="text-xs text-stone-500">
                  {seat.isBot && seat.botLevel
                    ? `Bot · Niveau : ${BOT_LEVEL_LABELS_FR[seat.botLevel]}`
                    : seat.userId === state.hostUserId
                      ? 'Hôte de la partie'
                      : 'Joueur'}
                </div>
              </div>
            </div>

            {isMe && (
              <button
                type="button"
                onClick={() => onSend({ type: 'leave_seat' })}
                className="w-full rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold py-2 transition cursor-pointer"
              >
                Quitter ce siège
              </button>
            )}

            {seat.isBot && (
              <button
                type="button"
                onClick={() => onSend({ type: 'remove_bot', seat: seatIndex })}
                className="w-full rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold py-2 transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Retirer le bot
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

            <div className="pt-2 border-t border-stone-200 space-y-2">
              <div className="text-[11px] font-semibold text-stone-500 flex items-center gap-1">
                <Bot className="w-3.5 h-3.5 text-amber-600" />
                Ou ajouter un bot :
              </div>
              <div className="flex gap-1.5">
                <select
                  aria-label={`Niveau du bot pour le siège ${seatIndex + 1}`}
                  value={level}
                  onChange={(e) =>
                    setSelectedBotLevel((prev) => ({
                      ...prev,
                      [seatIndex]: e.target.value as BotLevel,
                    }))
                  }
                  className="flex-1 rounded-xl bg-white border border-stone-200 px-2.5 py-1.5 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {BOT_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {BOT_LEVEL_LABELS_FR[lvl]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onSend({ type: 'add_bot', seat: seatIndex, level })}
                  className="rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 px-3 py-1.5 text-xs font-bold transition cursor-pointer"
                >
                  + Bot
                </button>
              </div>
            </div>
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
            Accueil
          </button>

          <div className="flex flex-wrap items-center gap-2">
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
              {copiedLink ? 'Lien copié !' : "Copier le lien"}
            </button>
          </div>
        </div>

        {/* Lobby Header */}
        <div className="rounded-3xl bg-white/95 border border-stone-200 p-5 sm:p-8 shadow-xl shadow-stone-300/25">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div>
              <h1 className="font-display text-3xl font-bold text-stone-900">Salon en attente</h1>
              <p className="text-sm text-stone-500 mt-1">
                Choisissez votre siège ou ajoutez des bots. Les partenaires s&apos;assoient face à
                face (Nord &amp; Sud contre Est &amp; Ouest).
              </p>
            </div>

            <button
              type="button"
              disabled={!canStart}
              onClick={() => onSend({ type: 'start_game' })}
              className="rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold px-7 py-3.5 shadow-md shadow-teal-600/20 transition flex items-center justify-center gap-2.5 cursor-pointer shrink-0"
            >
              <Play className="w-5 h-5 fill-current" />
              Démarrer la partie
            </button>
          </div>

          {/* Table visual grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <div className="md:col-start-2">{renderSeatCard(2)}</div>
            <div className="md:col-start-1 md:row-start-2">{renderSeatCard(1)}</div>

            {/* Center cozy table emblem */}
            <div className="hidden md:flex md:col-start-2 md:row-start-2 flex-col items-center justify-center rounded-3xl friendly-table border-4 border-[#c9a982] p-6 min-h-[160px] text-center">
              <div className="flex items-center gap-2 mb-2">
                <SuitEmblem suit="FR" className="w-5 h-5" />
                <SuitEmblem suit="RU" className="w-5 h-5" />
                <SuitEmblem suit="DE" className="w-5 h-5" />
                <SuitEmblem suit="EN" className="w-5 h-5" />
              </div>
              <div className="font-display text-lg font-bold text-stone-900">Kaiser</div>
              <div className="text-xs font-semibold text-teal-800 mt-1">
                {state.seats.filter((s) => s.occupied).length} / 4 joueurs prêts
              </div>
              <div className="text-[11px] text-stone-600 mt-1.5">
                40 points · 60s / tour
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
