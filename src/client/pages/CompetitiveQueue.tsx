import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Cpu, Loader2, Swords, Trophy, Users } from 'lucide-react';
import type { MatchmakerServerMessage, UserProfile } from '../../shared/types';
import { buildMatchmakingWsUrl } from '../api';

interface CompetitiveQueueProps {
  user: UserProfile;
  onMatched: (code: string) => void;
  onCancel: () => void;
}

export const CompetitiveQueue: React.FC<CompetitiveQueueProps> = ({
  user,
  onMatched,
  onCancel,
}) => {
  const [waitingCount, setWaitingCount] = useState(1);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [maxWaitSeconds, setMaxWaitSeconds] = useState(10);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const ws = new WebSocket(buildMatchmakingWsUrl());
    wsRef.current = ws;

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as MatchmakerServerMessage;
        if (msg.type === 'queue') {
          setWaitingCount(msg.waitingCount);
          setElapsedSeconds(msg.elapsedSeconds);
          setMaxWaitSeconds(msg.maxWaitSeconds);
        } else if (msg.type === 'matched') {
          onMatched(msg.code);
        } else if (msg.type === 'error') {
          setError(msg.message);
        }
      } catch {
        // ignore
      }
    };

    ws.onerror = () => {
      setError('Erreur de connexion au salon de compétition.');
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, 'Quitté');
      }
      wsRef.current = null;
    };
  }, [onMatched]);

  const handleCancel = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'cancel' }));
    }
    onCancel();
  };

  const progressPct = Math.min(100, Math.round((elapsedSeconds / Math.max(1, maxWaitSeconds)) * 100));

  return (
    <div className="min-h-screen friendly-bg flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-white/95 border border-stone-200 p-6 sm:p-8 shadow-xl shadow-stone-300/30 text-center space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleCancel}
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 px-3 py-2 text-xs font-bold text-stone-700 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Annuler
          </button>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 border border-amber-200 px-3 py-1 text-xs font-extrabold text-amber-900">
            <Trophy className="w-3.5 h-3.5 text-amber-600" />
            Elo : {user.elo}
          </span>
        </div>

        <div className="space-y-2">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 relative">
            <Swords className="w-7 h-7" />
            <Loader2 className="w-16 h-16 text-teal-500/40 animate-spin absolute inset-0" />
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
            Mode Compétition
          </h1>
          <p className="text-sm text-stone-500">
            Recherche d&apos;un coéquipier et d&apos;adversaires de calibre similaire…
          </p>
        </div>

        {/* Progress toward 10s AI fill */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-stone-600">
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-4 h-4 text-teal-600" />
              {waitingCount} joueur{waitingCount > 1 ? 's' : ''} en attente
            </span>
            <span className="font-mono text-teal-800">
              {elapsedSeconds}s / {maxWaitSeconds}s
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-stone-100 overflow-hidden border border-stone-200">
            <div
              className="h-full bg-gradient-to-r from-teal-500 to-amber-500 transition-all duration-500 rounded-full"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="text-[11px] text-stone-400 flex items-center justify-center gap-1.5 pt-1">
            <Cpu className="w-3.5 h-3.5 text-indigo-500" />
            Après {maxWaitSeconds} s, des IA classées complètent automatiquement la table.
          </p>
        </div>

        {error && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="rounded-2xl bg-amber-50/80 border border-amber-200/80 p-3 text-xs text-amber-950 text-left">
          <strong>Règle compétition :</strong> votre Elo est ajusté à la fin du match. Après{' '}
          <strong>120 secondes d&apos;inactivité</strong> sur votre tour, votre équipe perd par forfait.
        </div>

        <button
          type="button"
          onClick={handleCancel}
          className="w-full rounded-2xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold py-3 text-sm transition cursor-pointer"
        >
          Quitter la file d&apos;attente
        </button>
      </div>
    </div>
  );
};
