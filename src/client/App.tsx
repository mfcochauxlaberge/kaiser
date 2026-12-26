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
import { ProfilePage } from './pages/ProfilePage';

function parseRoute(pathname: string): {
  gameCode: string | null;
  isQueue: boolean;
  inParty: boolean;
  partyCode: string | null;
  profileTarget: { type: 'user' | 'ai'; id: string } | null;
} {
  const match = pathname.match(/^\/partie\/([A-Za-z0-9]+)\/?$/);
  if (match) {
    return {
      gameCode: match[1].toUpperCase(),
      isQueue: false,
      inParty: false,
      partyCode: null,
      profileTarget: null,
    };
  }
  const partyMatch = pathname.match(/^\/equipe\/([A-Za-z0-9]+)\/?$/);
  if (partyMatch) {
    return {
      gameCode: null,
      isQueue: false,
      inParty: true,
      partyCode: partyMatch[1].toUpperCase(),
      profileTarget: null,
    };
  }
  if (pathname === '/equipe' || pathname === '/equipe/') {
    return { gameCode: null, isQueue: false, inParty: true, partyCode: null, profileTarget: null };
  }
  if (pathname === '/competition' || pathname === '/competition/') {
    return { gameCode: null, isQueue: true, inParty: false, partyCode: null, profileTarget: null };
  }
  const profileMatch = pathname.match(/^\/profil\/(user|ai)\/([^/]+)\/?$/);
  if (profileMatch) {
    return {
      gameCode: null,
      isQueue: false,
      inParty: false,
      partyCode: null,
      profileTarget: {
        type: profileMatch[1] as 'user' | 'ai',
        id: decodeURIComponent(profileMatch[2]),
      },
    };
  }
  return { gameCode: null, isQueue: false, inParty: false, partyCode: null, profileTarget: null };
}

export const App: React.FC = () => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const initialRoute = parseRoute(window.location.pathname);
  const [gameCode, setGameCode] = useState<string | null>(initialRoute.gameCode);
  const [inQueue, setInQueue] = useState<boolean>(initialRoute.isQueue);
  const [inParty, setInParty] = useState<boolean>(initialRoute.inParty);
  const [partyCode, setPartyCode] = useState<string | null>(initialRoute.partyCode);
  const [profileTarget, setProfileTarget] = useState<{ type: 'user' | 'ai'; id: string } | null>(
    initialRoute.profileTarget
  );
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
      setProfileTarget(r.profileTarget);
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
    setProfileTarget(null);
    setGameCode(upper);
  }, []);

  const openCompetitiveQueue = useCallback(() => {
    window.history.pushState({}, '', '/competition');
    setGameCode(null);
    setInParty(false);
    setPartyCode(null);
    setProfileTarget(null);
    setInQueue(true);
  }, []);

  const openCompetitiveParty = useCallback((code?: string) => {
    const upper = code ? code.toUpperCase() : null;
    window.history.pushState({}, '', upper ? `/equipe/${upper}` : '/equipe');
    setGameCode(null);
    setInQueue(false);
    setProfileTarget(null);
    setPartyCode(upper);
    setInParty(true);
  }, []);

  const openProfile = useCallback((type: 'user' | 'ai', id: string) => {
    window.history.pushState({}, '', `/profil/${type}/${encodeURIComponent(id)}`);
    setGameCode(null);
    setInQueue(false);
    setInParty(false);
    setPartyCode(null);
    setProfileTarget({ type, id });
  }, []);

  const leaveToHome = useCallback(() => {
    window.history.pushState({}, '', '/');
    setGameCode(null);
    setInQueue(false);
    setInParty(false);
    setPartyCode(null);
    setProfileTarget(null);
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
      ) : profileTarget ? (
        <ProfilePage
          entityType={profileTarget.type}
          entityId={profileTarget.id}
          currentUserId={user.id}
          onBack={leaveToHome}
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
            setProfileTarget(null);
          }}
          onOpenGame={openGame}
          onOpenCompetitive={openCompetitiveQueue}
          onOpenCompetitiveParty={() => openCompetitiveParty()}
          onOpenProfile={openProfile}
          onOpenRules={() => setRulesOpen(true)}
        />
      )}
      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </>
  );
};
