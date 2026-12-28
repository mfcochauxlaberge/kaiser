import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Loader2 } from 'lucide-react';
import type {
  ClientMessage,
  PublicGameState,
  SeatIndex,
  ServerMessage,
  UserProfile,
} from '../../shared/types';
import { buildWsUrl } from '../api';
import { GameTable, type FloatingEmoji } from './GameTable';
import { WaitingLobby } from './WaitingLobby';

interface GamePageProps {
  code: string;
  user: UserProfile;
  onLeavePage: () => void;
  onOpenReplay: (code: string) => void;
  onKicked: (message: string, partyCode?: string | null) => void;
  onOpenRules: () => void;
}

export const GamePage: React.FC<GamePageProps> = ({
  code,
  user,
  onLeavePage,
  onOpenReplay,
  onKicked,
  onOpenRules,
}) => {
  const [gameState, setGameState] = useState<PublicGameState | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [floatingEmojis, setFloatingEmojis] = useState<FloatingEmoji[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const unmountedRef = useRef(false);

  const connect = useCallback(() => {
    if (unmountedRef.current) return;
    const url = buildWsUrl(code);
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      setFatalError(null);
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        if (msg.type === 'state') {
          setGameState(msg.state);
        } else if (msg.type === 'emoji') {
          const item: FloatingEmoji = {
            id: msg.id,
            seat: msg.seat as SeatIndex,
            emoji: msg.emoji,
            jitter: Math.round((Math.random() - 0.5) * 34),
          };
          setFloatingEmojis((prev) => [...prev.slice(-30), item]);
          window.setTimeout(() => {
            setFloatingEmojis((prev) => prev.filter((e) => e.id !== item.id));
          }, 1750);
        } else if (msg.type === 'kicked') {
          unmountedRef.current = true;
          onKicked(msg.message, msg.partyCode ?? null);
        } else if (msg.type === 'practice_cancelled') {
          unmountedRef.current = true;
          onLeavePage();
        } else if (msg.type === 'error') {
          setToastError(msg.message);
          window.setTimeout(() => setToastError((cur) => (cur === msg.message ? null : cur)), 4000);
        }
      } catch {
        // ignore
      }
    };

    ws.onerror = () => {
      // handled by onclose
    };

    ws.onclose = (ev) => {
      setConnected(false);
      if (unmountedRef.current) return;
      if (ev.code === 4403) return; // kicked by host
      if (ev.code === 1008 || ev.code === 4404) {
        setFatalError('Partie introuvable ou accès refusé.');
        return;
      }
      reconnectTimer.current = window.setTimeout(() => {
        connect();
      }, 2000);
    };
  }, [code, onKicked]);

  useEffect(() => {
    unmountedRef.current = false;
    fetch(`/api/games/by-code/${encodeURIComponent(code.toUpperCase())}`)
      .then((r) => {
        if (!r.ok) throw new Error('Aucune partie trouvée avec ce code.');
        connect();
      })
      .catch((err) => {
        setFatalError(err instanceof Error ? err.message : 'Partie introuvable.');
      });

    return () => {
      unmountedRef.current = true;
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [code, connect]);

  const sendMessage = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  if (fatalError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 friendly-bg">
        <div className="max-w-md w-full rounded-3xl bg-white border border-stone-200 p-8 text-center shadow-xl">
          <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-3" />
          <h2 className="font-display text-2xl font-bold text-stone-900 mb-2">
            Impossible de rejoindre
          </h2>
          <p className="text-sm text-stone-500 mb-6">{fatalError}</p>
          <button
            type="button"
            onClick={onLeavePage}
            className="inline-flex items-center gap-2 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-bold px-5 py-2.5 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour à l&apos;accueil
          </button>
        </div>
      </div>
    );
  }

  if (!gameState) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 friendly-bg text-stone-600 gap-3">
        <Loader2 className="w-8 h-8 text-teal-600 animate-spin" />
        <p className="text-sm font-medium">Connexion au salon {code.toUpperCase()}...</p>
      </div>
    );
  }

  return (
    <div className="relative">
      {!connected && (
        <div className="fixed bottom-4 right-4 z-50 rounded-xl bg-amber-500 text-stone-950 font-bold text-xs px-3.5 py-2 shadow-lg">
          Reconnexion en cours...
        </div>
      )}

      {toastError && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 rounded-2xl bg-rose-600 text-white font-semibold text-sm px-4 py-2.5 shadow-xl">
          {toastError}
        </div>
      )}

      {gameState.status === 'waiting' ? (
        <WaitingLobby
          state={gameState}
          currentUserId={user.id}
          onSend={sendMessage}
          onLeavePage={() => {
            sendMessage({ type: 'leave_lobby' });
            onLeavePage();
          }}
        />
      ) : (
        <GameTable
          state={gameState}
          floatingEmojis={floatingEmojis}
          preselectEnabled={user.preselectCard ?? true}
          onSend={sendMessage}
          onLeavePage={onLeavePage}
          onOpenReplay={() => onOpenReplay(gameState.code)}
          onOpenRules={onOpenRules}
        />
      )}
    </div>
  );
};
