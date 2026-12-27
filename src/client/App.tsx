import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { UserProfile } from '../shared/types';
import { apiMe } from './api';
import { RulesModal } from './components/RulesModal';
import { AuthPage } from './pages/AuthPage';
import { GamePage } from './pages/GamePage';
import { HomePage } from './pages/HomePage';
import { PreferencesPage } from './pages/PreferencesPage';
import { ProfilePage } from './pages/ProfilePage';

function parseRoute(pathname: string): {
  gameCode: string | null;
  partyCode: string | null;
  isPreferences: boolean;
  profileTarget: { type: 'user' | 'ai'; id: string } | null;
} {
  const match = pathname.match(/^\/partie\/([A-Za-z0-9]+)\/?$/);
  if (match) {
    return {
      gameCode: match[1].toUpperCase(),
      partyCode: null,
      isPreferences: false,
      profileTarget: null,
    };
  }
  const partyMatch = pathname.match(/^\/equipe\/([A-Za-z0-9]+)\/?$/);
  if (partyMatch) {
    return {
      gameCode: null,
      partyCode: partyMatch[1].toUpperCase(),
      isPreferences: false,
      profileTarget: null,
    };
  }
  if (pathname === '/preferences' || pathname === '/preferences/') {
    return { gameCode: null, partyCode: null, isPreferences: true, profileTarget: null };
  }
  const profileMatch = pathname.match(/^\/profil\/(user|ai)\/([^/]+)\/?$/);
  if (profileMatch) {
    return {
      gameCode: null,
      partyCode: null,
      isPreferences: false,
      profileTarget: {
        type: profileMatch[1] as 'user' | 'ai',
        id: decodeURIComponent(profileMatch[2]),
      },
    };
  }
  return { gameCode: null, partyCode: null, isPreferences: false, profileTarget: null };
}

export const App: React.FC = () => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const initialRoute = parseRoute(window.location.pathname);
  const [gameCode, setGameCode] = useState<string | null>(initialRoute.gameCode);
  const [initialPartyCode, setInitialPartyCode] = useState<string | null>(initialRoute.partyCode);
  const [recreatePartyOnReturn, setRecreatePartyOnReturn] = useState(false);
  const [kickedNotice, setKickedNotice] = useState<string | null>(null);
  const [inPreferences, setInPreferences] = useState<boolean>(initialRoute.isPreferences);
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
      setInitialPartyCode(r.partyCode);
      setRecreatePartyOnReturn(false);
      setInPreferences(r.isPreferences);
      setProfileTarget(r.profileTarget);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openGame = useCallback((code: string) => {
    const upper = code.toUpperCase();
    window.history.pushState({}, '', `/partie/${upper}`);
    setProfileTarget(null);
    setInPreferences(false);
    setInitialPartyCode(null);
    setRecreatePartyOnReturn(false);
    setGameCode(upper);
  }, []);

  const openProfile = useCallback((type: 'user' | 'ai', id: string) => {
    window.history.pushState({}, '', `/profil/${type}/${encodeURIComponent(id)}`);
    setGameCode(null);
    setInPreferences(false);
    setInitialPartyCode(null);
    setRecreatePartyOnReturn(false);
    setProfileTarget({ type, id });
  }, []);

  const openPreferences = useCallback(() => {
    window.history.pushState({}, '', '/preferences');
    setGameCode(null);
    setProfileTarget(null);
    setInitialPartyCode(null);
    setRecreatePartyOnReturn(false);
    setInPreferences(true);
  }, []);

  const leaveToHome = useCallback(() => {
    window.history.pushState({}, '', '/');
    setGameCode(null);
    setProfileTarget(null);
    setInPreferences(false);
    setInitialPartyCode(null);
    setRecreatePartyOnReturn(false);
    refreshUser();
  }, [refreshUser]);

  const handleKickedFromRoom = useCallback(
    (message: string, partyCode?: string | null) => {
      window.history.pushState({}, '', '/');
      setGameCode(null);
      setProfileTarget(null);
      setInPreferences(false);
      setKickedNotice(message);
      if (partyCode) {
        setInitialPartyCode(partyCode);
        setRecreatePartyOnReturn(true);
      } else {
        setInitialPartyCode(null);
        setRecreatePartyOnReturn(false);
      }
      refreshUser();
    },
    [refreshUser]
  );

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
        pendingPartyCode={initialPartyCode}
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
          onKicked={handleKickedFromRoom}
          onOpenRules={() => setRulesOpen(true)}
        />
      ) : inPreferences ? (
        <PreferencesPage
          user={user}
          onUserUpdated={(updated) => setUser(updated)}
          onBack={leaveToHome}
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
          initialPartyCode={initialPartyCode}
          recreateParty={recreatePartyOnReturn}
          kickedNotice={kickedNotice}
          onDismissKickedNotice={() => setKickedNotice(null)}
          onRefreshUser={refreshUser}
          onLogout={() => {
            setUser(null);
            window.history.pushState({}, '', '/');
            setGameCode(null);
            setInitialPartyCode(null);
            setRecreatePartyOnReturn(false);
            setInPreferences(false);
            setProfileTarget(null);
            setKickedNotice(null);
          }}
          onOpenGame={openGame}
          onOpenProfile={openProfile}
          onOpenPreferences={openPreferences}
          onOpenRules={() => setRulesOpen(true)}
        />
      )}
      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </>
  );
};
