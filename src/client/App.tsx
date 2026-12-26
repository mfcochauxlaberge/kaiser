import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { UserProfile } from '../shared/types';
import { apiMe } from './api';
import { RulesModal } from './components/RulesModal';
import { AuthPage } from './pages/AuthPage';
import { CompetitiveParty } from './pages/CompetitiveParty';
import { CompetitiveQueue } from './pages/CompetitiveQueue';
import { GamePage } from './pages/GamePage';
import { HomePage } from './pages/HomePage';

function parseRoute(pathname: string): {
  gameCode: string | null;
  isQueue: boolean;
  inParty: boolean;
  partyCode: string | null;
} {
  const match = pathname.match(/^\/partie\/([A-Za-z0-9]+)\/?$/);
  if (match) {
    return { gameCode: match[1].toUpperCase(), isQueue: false, inParty: false, partyCode: null };
  }
  const partyMatch = pathname.match(/^\/equipe\/([A-Za-z0-9]+)\/?$/);
  if (partyMatch) {
    return {
      gameCode: null,
      isQueue: false,
      inParty: true,
      partyCode: partyMatch[1].toUpperCase(),
    };
  }
  if (pathname === '/equipe' || pathname === '/equipe/') {
    return { gameCode: null, isQueue: false, inParty: true, partyCode: null };
  }
  if (pathname === '/competition' || pathname === '/competition/') {
    return { gameCode: null, isQueue: true, inParty: false, partyCode: null };
  }
  return { gameCode: null, isQueue: false, inParty: false, partyCode: null };
}

export const App: React.FC = () => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const initialRoute = parseRoute(window.location.pathname);
  const [gameCode, setGameCode] = useState<string | null>(initialRoute.gameCode);
  const [inQueue, setInQueue] = useState<boolean>(initialRoute.isQueue);
  const [inParty, setInParty] = useState<boolean>(initialRoute.inParty);
  const [partyCode, setPartyCode] = useState<string | null>(initialRoute.partyCode);
  const [rulesOpen, setRulesOpen] = useState(false);

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiMe();
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const onPopState = () => {
      const r = parseRoute(window.location.pathname);
      setGameCode(r.gameCode);
      setInQueue(r.isQueue);
      setInParty(r.inParty);
      setPartyCode(r.partyCode);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openGame = useCallback((code: string) => {
    const upper = code.toUpperCase();
    window.history.pushState({}, '', `/partie/${upper}`);
    setInQueue(false);
    setInParty(false);
    setPartyCode(null);
    setGameCode(upper);
  }, []);

  const openCompetitiveQueue = useCallback(() => {
    window.history.pushState({}, '', '/competition');
    setGameCode(null);
    setInParty(false);
    setPartyCode(null);
    setInQueue(true);
  }, []);

  const openCompetitiveParty = useCallback((code?: string) => {
    const upper = code ? code.toUpperCase() : null;
    window.history.pushState({}, '', upper ? `/equipe/${upper}` : '/equipe');
    setGameCode(null);
    setInQueue(false);
    setPartyCode(upper);
    setInParty(true);
  }, []);

  const leaveToHome = useCallback(() => {
    window.history.pushState({}, '', '/');
    setGameCode(null);
    setInQueue(false);
    setInParty(false);
    setPartyCode(null);
    refreshUser();
  }, [refreshUser]);

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center friendly-bg">
        <Loader2 className="w-8 h-8 text-teal-600 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <AuthPage
        pendingGameCode={gameCode}
        pendingPartyCode={partyCode}
        onAuthenticated={(u) => setUser(u)}
      />
    );
  }

  return (
    <>
      {gameCode ? (
        <GamePage
          code={gameCode}
          user={user}
          onLeavePage={leaveToHome}
          onOpenRules={() => setRulesOpen(true)}
        />
      ) : inParty ? (
        <CompetitiveParty
          user={user}
          initialPartyCode={partyCode}
          onMatched={openGame}
          onLeave={leaveToHome}
        />
      ) : inQueue ? (
        <CompetitiveQueue
          user={user}
          onMatched={openGame}
          onCancel={leaveToHome}
        />
      ) : (
        <HomePage
          user={user}
          onRefreshUser={refreshUser}
          onLogout={() => {
            setUser(null);
            window.history.pushState({}, '', '/');
            setGameCode(null);
            setInQueue(false);
            setInParty(false);
            setPartyCode(null);
          }}
          onOpenGame={openGame}
          onOpenCompetitive={openCompetitiveQueue}
          onOpenCompetitiveParty={() => openCompetitiveParty()}
          onOpenRules={() => setRulesOpen(true)}
        />
      )}
      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </>
  );
};
