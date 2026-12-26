import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Cpu,
  Crown,
  Link2,
  Loader2,
  Swords,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  MatchmakerServerMessage,
  PartyMemberInfo,
  UserProfile,
} from '../../shared/types';
import { buildMatchmakingWsUrl } from '../api';

interface CompetitivePartyProps {
  user: UserProfile;
  initialPartyCode: string | null;
  onMatched: (code: string) => void;
  onLeave: () => void;
}

export const CompetitiveParty: React.FC<CompetitivePartyProps> = ({
  user,
  initialPartyCode,
  onMatched,
  onLeave,
}) => {
  const [targetCode, setTargetCode] = useState<string>(initialPartyCode ?? 'new');
  const [partyCode, setPartyCode] = useState<string | null>(initialPartyCode);
  const [members, setMembers] = useState<PartyMemberInfo[]>([]);
  const [isHost, setIsHost] = useState(false);
  const [searching, setSearching] = useState(false);
  const [waitingCount, setWaitingCount] = useState(2);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [maxWaitSeconds, setMaxWaitSeconds] = useState(10);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joinInput, setJoinInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    setError(null);
    setNotice(null);
    setSearching(false);
    setElapsedSeconds(0);

    const ws = new WebSocket(buildMatchmakingWsUrl(targetCode));
    wsRef.current = ws;

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as MatchmakerServerMessage;
        if (msg.type === 'party') {
          setPartyCode(msg.partyCode);
          setMembers(msg.members);
          setIsHost(msg.isHost);
          setSearching(msg.searching);
          setError(null);
          if (msg.notice) setNotice(msg.notice);
          if (window.location.pathname !== `/equipe/${msg.partyCode}`) {
            window.history.replaceState({}, '', `/equipe/${msg.partyCode}`);
          }
        } else if (msg.type === 'queue') {
          setSearching(true);
          setWaitingCount(msg.waitingCount);
          setElapsedSeconds(msg.elapsedSeconds);
          setMaxWaitSeconds(msg.maxWaitSeconds);
          if (msg.partyMembers) {
            setMembers(msg.partyMembers);
          }
        } else if (msg.type === 'matched') {
          onMatched(msg.code);
        } else if (msg.type === 'error') {
          setError(msg.message);
          setSearching(false);
        }
      } catch {
        // ignore
      }
    };

    ws.onerror = () => {
      setError("Erreur de connexion au salon d'équipe.");
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, 'Quitté');
      }
      wsRef.current = null;
    };
  }, [targetCode, onMatched]);

  const handleLeave = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'cancel' }));
    }
    onLeave();
  };

  const handleStartQueue = () => {
    setError(null);
    setNotice(null);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'start_party_queue' }));
    }
  };

  const handleCancelQueue = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'cancel_party_queue' }));
    }
  };

  const handleJoinFriendParty = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinInput.trim().toUpperCase();
    if (!cleaned) return;
    setJoinInput('');
    setTargetCode(cleaned);
  };

  const handleCreateNewParty = () => {
    setTargetCode('new');
  };

  const inviteUrl = partyCode ? `${window.location.origin}/equipe/${partyCode}` : '';

  const copyCode = async () => {
    if (!partyCode) return;
    await navigator.clipboard.writeText(partyCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const copyLink = async () => {
    if (!inviteUrl) return;
    await navigator.clipboard.writeText(inviteUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const avgElo =
    members.length > 0
      ? Math.round(members.reduce((sum, m) => sum + m.elo, 0) / members.length)
      : user.elo;
  const hostMember = members.find((m) => m.isHost) ?? members[0];
  const progressPct = Math.min(
    100,
    Math.round((elapsedSeconds / Math.max(1, maxWaitSeconds)) * 100)
  );

  return (
    <div className="min-h-screen friendly-bg flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white/95 border border-stone-200 p-6 sm:p-8 shadow-xl shadow-stone-300/30 space-y-6">
        {/* Top Bar */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleLeave}
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 px-3 py-2 text-xs font-bold text-stone-700 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Quitter
          </button>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 border border-amber-200 px-3 py-1 text-xs font-extrabold text-amber-900">
            <Trophy className="w-3.5 h-3.5 text-amber-600" />
            Ton Elo : {user.elo}
          </span>
        </div>

        {/* Title */}
        <div className="text-center space-y-2">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-700 relative">
            <Users className="w-7 h-7" />
            {searching && (
              <Loader2 className="w-16 h-16 text-indigo-500/40 animate-spin absolute inset-0" />
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
            Compétition en équipe
          </h1>
          <p className="text-sm text-stone-500">
            {searching
              ? "Recherche d'adversaires dans le bassin compétitif…"
              : 'Formez un duo avec un ami puis entrez ensemble dans la file classée.'}
          </p>
        </div>

        {/* Error state (e.g., invalid/full party code) */}
        {error && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700 space-y-2">
            <div>{error}</div>
            {members.length === 0 && (
              <button
                type="button"
                onClick={handleCreateNewParty}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold px-3 py-1.5 transition cursor-pointer"
              >
                Créer une nouvelle équipe
              </button>
            )}
          </div>
        )}

        {notice && !error && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs font-semibold text-amber-900 text-center">
            {notice}
          </div>
        )}

        {/* Team Members Grid */}
        {members.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-stone-500">
              <span>TON ÉQUIPE ({members.length}/2)</span>
              {members.length === 2 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 border border-teal-200 text-teal-800 px-2.5 py-0.5">
                  Elo moyen : <strong className="font-mono">{avgElo}</strong>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {members.map((m) => (
                <div
                  key={m.userId}
                  className="rounded-2xl bg-teal-50/70 border border-teal-200 p-4 flex flex-col justify-between gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-stone-900 truncate">
                      {m.isHost && <Crown className="w-4 h-4 text-amber-500 shrink-0" />}
                      <span className="truncate">{m.username}</span>
                    </span>
                    {m.userId === user.id && (
                      <span className="text-[10px] font-bold bg-teal-600 text-white px-2 py-0.5 rounded-full shrink-0">
                        Toi
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs text-stone-500">
                    <span>{m.isHost ? "Chef d'équipe" : 'Partenaire'}</span>
                    <span className="font-mono font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md">
                      {m.elo} Elo
                    </span>
                  </div>
                </div>
              ))}

              {members.length < 2 && (
                <div className="rounded-2xl border-2 border-dashed border-stone-300 bg-stone-50/80 p-4 flex flex-col items-center justify-center text-center gap-1.5 min-h-[96px]">
                  <UserPlus className="w-5 h-5 text-stone-400" />
                  <span className="text-xs font-bold text-stone-600">
                    En attente d&apos;un partenaire…
                  </span>
                  <span className="text-[11px] text-stone-400">
                    Partage le code ou le lien ci-dessous
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Invite code / link box (visible when waiting for partner) */}
        {partyCode && members.length === 1 && !searching && (
          <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                  Code d&apos;équipe
                </div>
                <div className="font-mono text-2xl font-extrabold tracking-widest text-teal-800">
                  {partyCode}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyCode}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 px-3 py-2 text-xs font-bold text-stone-700 transition cursor-pointer"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-teal-600" />
                      Copié
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Code
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 px-3 py-2 text-xs font-bold text-white transition cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Lien copié
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" />
                      Lien
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="border-t border-stone-200 pt-3">
              <div className="text-[11px] font-bold text-stone-500 mb-1.5">
                Ou rejoindre l&apos;équipe d&apos;un ami :
              </div>
              <form onSubmit={handleJoinFriendParty} className="flex gap-2">
                <input
                  type="text"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                  placeholder="Code d'équipe (ex. K7M4P2)"
                  maxLength={8}
                  className="flex-1 rounded-xl bg-white border border-stone-200 px-3 py-2 font-mono text-sm tracking-widest uppercase text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={!joinInput.trim()}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 transition cursor-pointer"
                >
                  Rejoindre
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Active Matchmaking Progress */}
        {searching && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-4 h-4 text-indigo-600" />
                {waitingCount} joueur{waitingCount > 1 ? 's' : ''} en attente
              </span>
              <span className="font-mono text-indigo-800">
                {elapsedSeconds}s / {maxWaitSeconds}s
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-stone-100 overflow-hidden border border-stone-200">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 to-teal-500 transition-all duration-500 rounded-full"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-[11px] text-stone-400 flex items-center justify-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-indigo-500" />
              Après {maxWaitSeconds} s, des IA classées complètent automatiquement la table.
            </p>
            <button
              type="button"
              onClick={handleCancelQueue}
              className="w-full rounded-2xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold py-3 text-sm transition cursor-pointer"
            >
              Annuler la recherche
            </button>
          </div>
        )}

        {/* Launch Search Button (when 2/2 and not yet searching) */}
        {!searching && members.length === 2 && (
          <div>
            {isHost ? (
              <button
                type="button"
                onClick={handleStartQueue}
                className="w-full rounded-2xl bg-gradient-to-r from-indigo-600 to-teal-600 hover:from-indigo-500 hover:to-teal-500 text-white font-extrabold py-3.5 px-5 shadow-md shadow-indigo-600/20 transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <Swords className="w-5 h-5" />
                Lancer la recherche (Compétition)
              </button>
            ) : (
              <div className="rounded-2xl bg-indigo-50 border border-indigo-200 px-4 py-3 text-center text-xs font-bold text-indigo-900 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                En attente que {hostMember?.username ?? "le chef d'équipe"} lance la recherche…
              </div>
            )}
          </div>
        )}

        {/* Rules Note */}
        <div className="rounded-2xl bg-amber-50/80 border border-amber-200/80 p-3 text-xs text-amber-950 text-left">
          <strong>Règle compétition en équipe :</strong> vous jouez ensemble dans le même bassin
          que les joueurs seuls (contre un autre duo, deux joueurs seuls ou des IA après 10 s).
          L&apos;Elo de chaque joueur est ajusté à la fin du match.
        </div>
      </div>
    </div>
  );
};
