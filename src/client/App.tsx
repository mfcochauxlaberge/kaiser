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
import { QuestsPage } from './pages/QuestsPage';
import { ReplayPage } from './pages/ReplayPage';

function parseRoute(pathname: string): {
  gameCode: string | null;
  replayCode: string | null;
  partyCode: string | null;
  isPreferences: boolean;
  profileTarget: { type: 'user' | 'ai'; id: string } | null;
  questsTarget: { type: 'user' | 'ai'; id: string } | 'me' | null;
} {
  const replayMatch = pathname.match(/^\/revoir\/([A-Za-z0-9]+)\/?$/);
  if (replayMatch) {
    return {
      gameCode: null,
      replayCode: replayMatch[1].toUpperCase(),
      partyCode: null,
      isPreferences: false,
      profileTarget: null,
      questsTarget: null,
    };
  }
  const match = pathname.match(/^\/partie\/([A-Za-z0-9]+)\/?$/);
  if (match) {
    return {
      gameCode: match[1].toUpperCase(),
      replayCode: null,
      partyCode: null,
      isPreferences: false,
      profileTarget: null,
      questsTarget: null,
    };
  }
  const partyMatch = pathname.match(/^\/equipe\/([A-Za-z0-9]+)\/?$/);
  if (partyMatch) {
    return {
      gameCode: null,
      replayCode: null,
      partyCode: partyMatch[1].toUpperCase(),
      isPreferences: false,
      profileTarget: null,
      questsTarget: null,
    };
  }
  if (pathname === '/preferences' || pathname === '/preferences/') {
    return {
      gameCode: null,
      replayCode: null,
      partyCode: null,
      isPreferences: true,
      profileTarget: null,
      questsTarget: null,
    };
  }
  if (pathname === '/quetes' || pathname === '/quetes/') {
    return {
      gameCode: null,
      replayCode: null,
      partyCode: null,
      isPreferences: false,
      profileTarget: null,
      questsTarget: 'me',
    };
  }
  const questsMatch = pathname.match(/^\/quetes\/(user|ai)\/([^/]+)\/?$/);
  if (questsMatch) {
    return {
      gameCode: null,
      replayCode: null,
      partyCode: null,
      isPreferences: false,
      profileTarget: null,
      questsTarget: {
        type: questsMatch[1] as 'user' | 'ai',
        id: decodeURIComponent(questsMatch[2]),
      },
    };
  }
  const profileMatch = pathname.match(/^\/profil\/(user|ai)\/([^/]+)\/?$/);
  if (profileMatch) {
    return {
      gameCode: null,
      replayCode: null,
      partyCode: null,
      isPreferences: false,
      profileTarget: {
        type: profileMatch[1] as 'user' | 'ai',
        id: decodeURIComponent(profileMatch[2]),
      },
      questsTarget: null,
    };
  }
  return {
    gameCode: null,
    replayCode: null,
    partyCode: null,
    isPreferences: false,
    profileTarget: null,
    questsTarget: null,
  };
}

export const App: React.FC = () => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const initialRoute = parseRoute(window.location.pathname);
  const [gameCode, setGameCode] = useState<string | null>(initialRoute.gameCode);
  const [replayCode, setReplayCode] = useState<string | null>(initialRoute.replayCode);
  const [initialPartyCode, setInitialPartyCode] = useState<string | null>(initialRoute.partyCode);
  const [recreatePartyOnReturn, setRecreatePartyOnReturn] = useState(false);
  const [kickedNotice, setKickedNotice] = useState<string | null>(null);
  const [inPreferences, setInPreferences] = useState<boolean>(initialRoute.isPreferences);
  const [profileTarget, setProfileTarget] = useState<{ type: 'user' | 'ai'; id: string } | null>(
    initialRoute.profileTarget
  );
  const [questsTarget, setQuestsTarget] = useState<{ type: 'user' | 'ai'; id: string } | 'me' | null>(
    initialRoute.questsTarget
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
      setReplayCode(r.replayCode);
      setInitialPartyCode(r.partyCode);
      setRecreatePartyOnReturn(false);
      setInPreferences(r.isPreferences);
      setProfileTarget(r.profileTarget);
      setQuestsTarget(r.questsTarget);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openGame = useCallback((code: string) => {
    const upper = code.toUpperCase();
    window.history.pushState({}, '', `/partie/${upper}`);
    setReplayCode(null);
    setProfileTarget(null);
    setQuestsTarget(null);
    setInPreferences(false);
    setInitialPartyCode(null);
    setRecreatePartyOnReturn(false);
    setGameCode(upper);
  }, []);

  const openReplay = useCallback((code: string) => {
    const upper = code.toUpperCase();
    window.history.pushState({}, '', `/revoir/${upper}`);
    setGameCode(null);
    setProfileTarget(null);
    setQuestsTarget(null);
    setInPreferences(false);
    setInitialPartyCode(null);
    setRecreatePartyOnReturn(false);
    setReplayCode(upper);
  }, []);

  const openProfile = useCallback((type: 'user' | 'ai', id: string) => {
    window.history.pushState({}, '', `/profil/${type}/${encodeURIComponent(id)}`);
    setGameCode(null);
    setReplayCode(null);
    setQuestsTarget(null);
    setInPreferences(false);
    setInitialPartyCode(null);
    setRecreatePartyOnReturn(false);
    setProfileTarget({ type, id });
  }, []);

  const openQuests = useCallback((type?: 'user' | 'ai', id?: string) => {
    if (type && id) {
      window.history.pushState({}, '', `/quetes/${type}/${encodeURIComponent(id)}`);
      setQuestsTarget({ type, id });
    } else {
      window.history.pushState({}, '', '/quetes');
      setQuestsTarget('me');
    }
    setGameCode(null);
    setReplayCode(null);
    setProfileTarget(null);
    setInPreferences(false);
    setInitialPartyCode(null);
    setRecreatePartyOnReturn(false);
  }, []);

  const openPreferences = useCallback(() => {
    window.history.pushState({}, '', '/preferences');
    setGameCode(null);
    setReplayCode(null);
    setProfileTarget(null);
    setQuestsTarget(null);
    setInitialPartyCode(null);
    setRecreatePartyOnReturn(false);
    setInPreferences(true);
  }, []);

  const leaveToHome = useCallback(() => {
    window.history.pushState({}, '', '/');
    setGameCode(null);
    setReplayCode(null);
    setProfileTarget(null);
    setQuestsTarget(null);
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
      setQuestsTarget(null);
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

  // Public replay viewer: accessible without logging in!
  if (replayCode) {
    return (
      <ReplayPage
        code={replayCode}
        user={user}
        onBack={leaveToHome}
        onOpenProfile={user ? openProfile : undefined}
      />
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
          onOpenReplay={openReplay}
          onKicked={handleKickedFromRoom}
          onOpenRules={() => setRulesOpen(true)}
        />
      ) : inPreferences ? (
        <PreferencesPage
          user={user}
          onUserUpdated={(updated) => setUser(updated)}
          onBack={leaveToHome}
        />
      ) : questsTarget ? (
        <QuestsPage
          entityType={questsTarget === 'me' ? 'user' : questsTarget.type}
          entityId={questsTarget === 'me' ? user.id : questsTarget.id}
          currentUserId={user.id}
          onBack={leaveToHome}
          onOpenProfile={openProfile}
        />
      ) : profileTarget ? (
        <ProfilePage
          entityType={profileTarget.type}
          entityId={profileTarget.id}
          currentUserId={user.id}
          onBack={leaveToHome}
          onOpenQuests={openQuests}
          onOpenReplay={openReplay}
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
            setReplayCode(null);
            setInitialPartyCode(null);
            setRecreatePartyOnReturn(false);
            setInPreferences(false);
            setProfileTarget(null);
            setQuestsTarget(null);
            setKickedNotice(null);
          }}
          onOpenGame={openGame}
          onOpenReplay={openReplay}
          onOpenProfile={openProfile}
          onOpenQuests={openQuests}
          onOpenPreferences={openPreferences}
          onOpenRules={() => setRulesOpen(true)}
        />
      )}
      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </>
  );
};
