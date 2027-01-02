import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  Clock,
  Copy,
  Crown,
  Eye,
  Gamepad2,
  GraduationCap,
  History,
  Link2,
  ListOrdered,
  Loader2,
  Sparkles,
  Swords,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react';
import {
  getNextRankProgress,
  getRankChange,
  getRankForElo,
} from '../../shared/ranks';
import {
  BONUS_CARD_ID,
  type Card,
  type ClientMessage,
  type CompletedTrick,
  GAME_EMOJIS,
  PENALTY_CARD_ID,
  type PublicGameState,
  type SeatIndex,
  SUIT_COLORS,
  SUIT_NAMES_FR,
  TARGET_SCORE,
  type TeamIndex,
} from '../../shared/types';
import { PlayingCard } from '../components/PlayingCard';
import { RankIcon } from '../components/RankBadge';
import { SuitEmblem } from '../components/SuitEmblem';
import { getTabletopSurfaceClass, TabletopDecor } from '../components/TabletopDecor';
import { type GamepadAction, useGamepad } from '../hooks/useGamepad';

export interface FloatingEmoji {
  id: string;
  seat: SeatIndex;
  emoji: string;
  jitter: number;
}

interface GameTableProps {
  state: PublicGameState;
  floatingEmojis: FloatingEmoji[];
  preselectEnabled: boolean;
  onSend: (msg: ClientMessage) => void;
  onLeavePage: () => void;
  onOpenRules: () => void;
}

const BID_AMOUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function formatCountdown(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds >= 3600) {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${hrs}h${mins.toString().padStart(2, '0')}`;
  }
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const GameTable: React.FC<GameTableProps> = ({
  state,
  floatingEmojis,
  preselectEnabled,
  onSend,
  onLeavePage,
  onOpenRules,
}) => {
  const [now, setNow] = useState(() => Date.now());
  const [clockOffset, setClockOffset] = useState(() => state.serverNow - Date.now());
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'scores' | 'tricks'>('scores');
  const [mobileDrawerTab, setMobileDrawerTab] = useState<'scores' | 'tricks' | null>(null);
  const [collectingTrick, setCollectingTrick] = useState(false);
  const [preselectedCardId, setPreselectedCardId] = useState<string | null>(null);
  const [inputMode, setInputMode] = useState<'pointer' | 'keyboard' | 'gamepad'>('pointer');
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null);
  const [focusedBidOption, setFocusedBidOption] = useState<number | 'pass' | null>(null);
  const lastFocusedHandIdxRef = useRef<number>(0);
  const phaseChangedAtRef = useRef<number>(performance.now());

  // Optimistic flying card state: glides smoothly from hand to center while awaiting server confirmation
  const [pendingPlay, setPendingPlay] = useState<{
    card: Card;
    roundNumber: number;
    trickNumber: number;
    deltaX: number;
    deltaY: number;
    startScale: number;
    startAngle: number;
    started: boolean;
    arrived: boolean;
    showSpinner: boolean;
    zIndex: number;
  } | null>(null);
  const bottomTrickSlotRef = useRef<HTMLDivElement | null>(null);
  const handCardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const recentlyAnimatedCardIdRef = useRef<string | null>(null);
  const pendingTimersRef = useRef<{ arrive?: number; spinner?: number; safety?: number; raf?: number }>({});

  const clearPendingTimers = () => {
    if (pendingTimersRef.current.raf !== undefined) {
      window.cancelAnimationFrame(pendingTimersRef.current.raf);
    }
    if (pendingTimersRef.current.arrive !== undefined) {
      window.clearTimeout(pendingTimersRef.current.arrive);
    }
    if (pendingTimersRef.current.spinner !== undefined) {
      window.clearTimeout(pendingTimersRef.current.spinner);
    }
    if (pendingTimersRef.current.safety !== undefined) {
      window.clearTimeout(pendingTimersRef.current.safety);
    }
    pendingTimersRef.current = {};
  };

  useEffect(() => () => clearPendingTimers(), []);

  useEffect(() => {
    setClockOffset(state.serverNow - Date.now());
  }, [state.serverNow]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // Clear optimistic card once it has finished gliding AND server confirmed (or phase/round moved on)
  useEffect(() => {
    if (!pendingPlay) return;
    const viewerSeat: SeatIndex = state.mySeat ?? 0;
    const serverConfirmed =
      state.currentTrick.some(
        (t) => t.seat === viewerSeat && t.card.id === pendingPlay.card.id
      ) ||
      !state.myHand.some((c) => c.id === pendingPlay.card.id);

    const trickMovedOn =
      state.roundNumber !== pendingPlay.roundNumber ||
      state.trickNumber !== pendingPlay.trickNumber ||
      state.phase === 'claim_end' ||
      state.phase === 'round_end' ||
      state.phase === 'game_over';

    if (trickMovedOn || (serverConfirmed && pendingPlay.arrived)) {
      clearPendingTimers();
      setPendingPlay(null);
    }
  }, [
    pendingPlay,
    state.currentTrick,
    state.myHand,
    state.roundNumber,
    state.trickNumber,
    state.phase,
    state.mySeat,
  ]);

  // Clear recentlyAnimatedCardId once trick finishes
  useEffect(() => {
    if (state.currentTrick.length === 0) {
      recentlyAnimatedCardIdRef.current = null;
    }
  }, [state.currentTrick.length, state.roundNumber, state.trickNumber]);

  const handlePlayCard = (card: Card, startAngle: number) => {
    if (pendingPlay) return;

    const cardEl = handCardRefs.current.get(card.id);
    const slotEl = bottomTrickSlotRef.current;

    let deltaX = 0;
    let deltaY = 160;
    let startScale = 1.05;

    if (cardEl && slotEl) {
      const fromRect = cardEl.getBoundingClientRect();
      const toRect = slotEl.getBoundingClientRect();
      deltaX = fromRect.left + fromRect.width / 2 - (toRect.left + toRect.width / 2);
      deltaY = fromRect.top + fromRect.height / 2 - (toRect.top + toRect.height / 2);
      if (toRect.width > 0) {
        startScale = fromRect.width / toRect.width;
      }
    }

    clearPendingTimers();
    recentlyAnimatedCardIdRef.current = card.id;
    const targetZ = 10 + state.currentTrick.length;

    setPendingPlay({
      card,
      roundNumber: state.roundNumber,
      trickNumber: state.trickNumber,
      deltaX,
      deltaY,
      startScale,
      startAngle,
      started: false,
      arrived: false,
      showSpinner: false,
      zIndex: targetZ,
    });

    // Send immediately in parallel with the glide animation
    onSend({ type: 'play_card', cardId: card.id });

    // Trigger glide transition on next paint
    pendingTimersRef.current.raf = window.requestAnimationFrame(() => {
      pendingTimersRef.current.raf = window.requestAnimationFrame(() => {
        setPendingPlay((prev) => (prev && prev.card.id === card.id ? { ...prev, started: true } : prev));
      });
    });

    // Mark arrival after 240ms glide
    pendingTimersRef.current.arrive = window.setTimeout(() => {
      setPendingPlay((prev) => (prev && prev.card.id === card.id ? { ...prev, arrived: true } : prev));
    }, 240);

    // Only show loading spinner if server still hasn't responded 2s after the card arrived
    pendingTimersRef.current.spinner = window.setTimeout(() => {
      setPendingPlay((prev) => (prev && prev.card.id === card.id ? { ...prev, showSpinner: true } : prev));
    }, 240 + 2000);

    // Safety fallback in case of network error / rejected move
    pendingTimersRef.current.safety = window.setTimeout(() => {
      setPendingPlay((prev) => (prev && prev.card.id === card.id ? null : prev));
    }, 6000);
  };

  // Clear pre-selected card whenever trick/round/phase changes, preference is disabled, or Tout manger is available
  useEffect(() => {
    if (!preselectEnabled || state.phase !== 'playing' || state.canClaimAll) {
      setPreselectedCardId(null);
    }
  }, [preselectEnabled, state.phase, state.roundNumber, state.trickNumber, state.canClaimAll]);

  useEffect(() => {
    setPreselectedCardId(null);
  }, [state.roundNumber, state.trickNumber]);

  const canPreselectNow =
    preselectEnabled &&
    !state.isSpectator &&
    state.status === 'playing' &&
    state.phase === 'playing' &&
    state.mySeat !== null &&
    state.turnSeat !== state.mySeat &&
    !state.canClaimAll &&
    !pendingPlay &&
    state.currentTrick.length > 0 &&
    !state.currentTrick.some((t) => t.seat === state.mySeat);

  const preselectLegalSet = useMemo(() => {
    if (!canPreselectNow || state.currentTrick.length === 0) return new Set<string>();
    const lead = state.currentTrick[0].card.suit;
    const following = state.myHand.filter((c) => c.suit === lead);
    const allowed = following.length > 0 ? following : state.myHand;
    return new Set(allowed.map((c) => c.id));
  }, [canPreselectNow, state.currentTrick, state.myHand]);

  // Auto-play pre-selected card the instant it becomes our turn
  useEffect(() => {
    if (!preselectedCardId) return;
    if (
      !preselectEnabled ||
      state.isSpectator ||
      state.status !== 'playing' ||
      state.phase !== 'playing' ||
      state.mySeat === null ||
      state.turnSeat !== state.mySeat ||
      state.canClaimAll ||
      pendingPlay
    ) {
      return;
    }

    const cardIndex = state.myHand.findIndex((c) => c.id === preselectedCardId);
    const isServerLegal = state.legalCardIds.includes(preselectedCardId);
    setPreselectedCardId(null);

    if (cardIndex !== -1 && isServerLegal) {
      const card = state.myHand[cardIndex];
      const total = state.myHand.length;
      const mid = (total - 1) / 2;
      const offset = cardIndex - mid;
      const angleDeg = offset * (total > 6 ? 3.5 : 4.5);
      handlePlayCard(card, angleDeg);
    }
  }, [
    preselectedCardId,
    preselectEnabled,
    state.isSpectator,
    state.status,
    state.phase,
    state.mySeat,
    state.turnSeat,
    state.canClaimAll,
    state.myHand,
    state.legalCardIds,
    pendingPlay,
  ]);

  // Trigger smooth card-sweep animation toward the trick winner after a brief pause to see all 4 cards
  useEffect(() => {
    if (state.phase === 'trick_end' && state.lastTrick) {
      setCollectingTrick(false);
      const t = window.setTimeout(() => setCollectingTrick(true), 650);
      return () => window.clearTimeout(t);
    }
    setCollectingTrick(false);
  }, [state.phase, state.roundNumber, state.trickNumber]);

  const remainingSeconds = useMemo(() => {
    if (!state.turnDeadline || state.status !== 'playing') return null;
    const serverEstNow = now + clockOffset;
    const ms = Math.max(0, state.turnDeadline - serverEstNow);
    return Math.ceil(ms / 1000);
  }, [state.turnDeadline, state.status, now, clockOffset]);

  // Perspective: mySeat at bottom, or seat 0 if spectator
  const bottomSeat: SeatIndex = state.mySeat ?? 0;
  const leftSeat = ((bottomSeat + 1) % 4) as SeatIndex;
  const topSeat = ((bottomSeat + 2) % 4) as SeatIndex;
  const rightSeat = ((bottomSeat + 3) % 4) as SeatIndex;

  // Perspective-aware team labels: seated player's team is always teal & first ("Ton équipe")
  const isSeatedPlayer = state.mySeat !== null;
  const primaryTeam: TeamIndex = isSeatedPlayer ? ((state.mySeat! % 2) as TeamIndex) : 0;
  const otherTeam: TeamIndex = (1 - primaryTeam) as TeamIndex;
  const primaryTeamLabel = isSeatedPlayer ? 'Ton équipe' : 'Équipe A';
  const otherTeamLabel = isSeatedPlayer ? "L'autre équipe" : 'Équipe B';
  const primaryTeamShort = isSeatedPlayer ? 'Nous' : 'Éq. A';
  const otherTeamShort = isSeatedPlayer ? 'Eux' : 'Éq. B';
  const getTeamLabel = (team: TeamIndex) =>
    team === primaryTeam ? primaryTeamLabel : otherTeamLabel;
  const getTeamShort = (team: TeamIndex) =>
    team === primaryTeam ? primaryTeamShort : otherTeamShort;

  const isMyTurn =
    state.mySeat !== null && state.turnSeat === state.mySeat && state.status === 'playing';
  const legalSet = useMemo(() => new Set(state.legalCardIds), [state.legalCardIds]);

  const isFirstCardDefiningTrump =
    state.phase === 'playing' &&
    state.trickNumber === 1 &&
    state.currentTrick.length === 0 &&
    !state.noTrump &&
    state.trumpSuit === null;

  const inviteUrl = `${window.location.origin}/partie/${state.code}`;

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

  const canBidOption = (amount: number): boolean => {
    if (state.mySeat === null) return false;
    if (!state.highestBid) return true;
    return amount > state.highestBid.amount;
  };

  const isFirstBidder = state.bids.length === 0;
  const canPass =
    state.mySeat !== null &&
    !isFirstBidder &&
    !(state.mySeat === state.dealerSeat && state.highestBid === null);

  const getTrickCardForSeat = (seatIdx: SeatIndex) => {
    const found = state.currentTrick.find((t) => t.seat === seatIdx);
    return found?.card ?? null;
  };

  const getTrickZIndex = (seatIdx: SeatIndex) => {
    const idx = state.currentTrick.findIndex((t) => t.seat === seatIdx);
    return idx >= 0 ? 10 + idx : 10;
  };

  const trickWinnerDuringPause =
    state.phase === 'trick_end' && state.lastTrick ? state.lastTrick.winnerSeat : null;

  const trickSweepTransform = useMemo(() => {
    if (!collectingTrick || trickWinnerDuringPause === null) return undefined;
    if (trickWinnerDuringPause === topSeat) return 'translateY(-150px) scale(0.68)';
    if (trickWinnerDuringPause === bottomSeat) return 'translateY(150px) scale(0.68)';
    if (trickWinnerDuringPause === leftSeat) return 'translateX(-150px) scale(0.68)';
    if (trickWinnerDuringPause === rightSeat) return 'translateX(150px) scale(0.68)';
    return undefined;
  }, [collectingTrick, trickWinnerDuringPause, topSeat, bottomSeat, leftSeat, rightSeat]);

  const humanSeats = useMemo(
    () => state.seats.filter((s) => !s.isBot && s.occupied).map((s) => s.seat),
    [state.seats]
  );
  const readyHumanCount = humanSeats.filter((s) =>
    (state.readyForNextRoundSeats ?? []).includes(s)
  ).length;
  const amIReadyForNextRound =
    state.mySeat !== null && (state.readyForNextRoundSeats ?? []).includes(state.mySeat);

  const latestRound =
    state.roundsHistory.length > 0 ? state.roundsHistory[state.roundsHistory.length - 1] : null;

  // Group completed tricks by finished round only (hide current in-progress round; newest round first)
  const tricksByRound = useMemo(() => {
    const finishedRounds = new Set(state.roundsHistory.map((r) => r.roundNumber));
    const map = new Map<number, CompletedTrick[]>();
    for (const t of state.tricksHistory ?? []) {
      if (!finishedRounds.has(t.roundNumber)) continue;
      const list = map.get(t.roundNumber) ?? [];
      list.push(t);
      map.set(t.roundNumber, list);
    }
    return Array.from(map.entries()).sort((a, b) => b[0] - a[0]);
  }, [state.tricksHistory, state.roundsHistory]);

  const roundPointsByTeam: [number, number] = [
    state.tricksWon[0] +
      (state.capturedFiveHeartsTeam === 0 ? 5 : 0) -
      (state.capturedThreeSpadesTeam === 0 ? 3 : 0),
    state.tricksWon[1] +
      (state.capturedFiveHeartsTeam === 1 ? 5 : 0) -
      (state.capturedThreeSpadesTeam === 1 ? 3 : 0),
  ];

  // ---------------------------------------------------------------------------
  // Keyboard (Arrows + Space) & Xbox Controller (Gamepad API) Navigation
  // ---------------------------------------------------------------------------
  const visibleHand = useMemo(
    () => state.myHand.filter((c) => !pendingPlay || c.id !== pendingPlay.card.id),
    [state.myHand, pendingPlay]
  );

  const canPlayNow =
    !state.isSpectator &&
    isMyTurn &&
    state.phase === 'playing' &&
    !state.canClaimAll &&
    !pendingPlay;

  const navigableHandCards = useMemo(() => {
    if (state.isSpectator || state.status !== 'playing' || state.phase !== 'playing') return [];
    if (state.canClaimAll) return [];
    if (canPlayNow) return visibleHand.filter((c) => legalSet.has(c.id));
    if (canPreselectNow) return visibleHand.filter((c) => preselectLegalSet.has(c.id));
    return visibleHand;
  }, [
    state.isSpectator,
    state.status,
    state.phase,
    state.canClaimAll,
    canPlayNow,
    canPreselectNow,
    visibleHand,
    legalSet,
    preselectLegalSet,
  ]);

  const isMyBiddingTurn = !state.isSpectator && isMyTurn && state.phase === 'bidding';

  const legalBidOptions = useMemo<Array<number | 'pass'>>(() => {
    if (!isMyBiddingTurn) return [];
    const options: Array<number | 'pass'> = BID_AMOUNTS.filter((amt) =>
      state.highestBid ? amt > state.highestBid.amount : true
    );
    if (canPass) options.push('pass');
    return options;
  }, [isMyBiddingTurn, state.highestBid, canPass]);

  useEffect(() => {
    phaseChangedAtRef.current = performance.now();
  }, [state.phase, state.roundNumber]);

  useEffect(() => {
    lastFocusedHandIdxRef.current = 0;
    setFocusedCardId(null);
  }, [state.roundNumber]);

  // Keep focusedCardId synced with legal/navigable cards; auto-highlight on turn in keyboard/gamepad mode
  useEffect(() => {
    if (navigableHandCards.length === 0) {
      if (focusedCardId !== null) setFocusedCardId(null);
      return;
    }

    const pickNearestCard = (): Card => {
      const targetIdx = lastFocusedHandIdxRef.current;
      let best = navigableHandCards[0];
      let bestDist = Infinity;
      for (const c of navigableHandCards) {
        const idx = visibleHand.findIndex((h) => h.id === c.id);
        const dist = Math.abs(idx - targetIdx);
        if (dist < bestDist) {
          bestDist = dist;
          best = c;
        }
      }
      return best;
    };

    if (focusedCardId !== null) {
      if (!navigableHandCards.some((c) => c.id === focusedCardId)) {
        const next = pickNearestCard();
        setFocusedCardId(next.id);
        const idx = visibleHand.findIndex((h) => h.id === next.id);
        if (idx !== -1) lastFocusedHandIdxRef.current = idx;
      }
      return;
    }

    if (inputMode !== 'pointer' && (canPlayNow || canPreselectNow)) {
      const next = pickNearestCard();
      setFocusedCardId(next.id);
      const idx = visibleHand.findIndex((h) => h.id === next.id);
      if (idx !== -1) lastFocusedHandIdxRef.current = idx;
    }
  }, [
    navigableHandCards,
    visibleHand,
    focusedCardId,
    inputMode,
    canPlayNow,
    canPreselectNow,
  ]);

  // Keep focusedBidOption synced during bidding
  useEffect(() => {
    if (!isMyBiddingTurn || legalBidOptions.length === 0) {
      if (focusedBidOption !== null) setFocusedBidOption(null);
      return;
    }
    if (focusedBidOption !== null && !legalBidOptions.includes(focusedBidOption)) {
      setFocusedBidOption(legalBidOptions[0]);
      return;
    }
    if (focusedBidOption === null && inputMode !== 'pointer') {
      setFocusedBidOption(legalBidOptions[0]);
    }
  }, [isMyBiddingTurn, legalBidOptions, focusedBidOption, inputMode]);

  const vibrateRef = useRef<(duration?: number) => void>(() => {});

  const handleControllerAction = useCallback(
    (action: GamepadAction, source: 'keyboard' | 'gamepad') => {
      if (state.isSpectator || mobileDrawerTab !== null) return;

      setInputMode(source);

      // Prevent previously clicked buttons from double-firing on Space/Enter
      if (
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
      ) {
        document.activeElement.blur();
      }

      const maybeVibrate = (duration = 26) => {
        if (source === 'gamepad') vibrateRef.current(duration);
      };

      // 1. Bidding phase
      if (isMyBiddingTurn && legalBidOptions.length > 0) {
        if (action === 'cancel') {
          if (canPass) setFocusedBidOption('pass');
          return;
        }

        if (action === 'confirm') {
          if (focusedBidOption === null) {
            setFocusedBidOption(legalBidOptions[0]);
            return;
          }
          if (focusedBidOption === 'pass' && canPass) {
            maybeVibrate(30);
            setFocusedBidOption(null);
            onSend({ type: 'bid', pass: true });
          } else if (typeof focusedBidOption === 'number' && canBidOption(focusedBidOption)) {
            maybeVibrate(30);
            setFocusedBidOption(null);
            onSend({ type: 'bid', pass: false, amount: focusedBidOption, noTrump: false });
          }
          return;
        }

        // Directional navigation across 4x3 bid grid (1..12) + Passer row
        const numericOptions = legalBidOptions.filter((o): o is number => typeof o === 'number');
        const cur = focusedBidOption;

        if (cur === null) {
          setFocusedBidOption(
            action === 'left' || action === 'up'
              ? legalBidOptions[legalBidOptions.length - 1]
              : legalBidOptions[0]
          );
          return;
        }

        if (action === 'left' || action === 'right') {
          const idx = legalBidOptions.indexOf(cur);
          const nextIdx =
            idx === -1
              ? 0
              : action === 'right'
                ? (idx + 1) % legalBidOptions.length
                : (idx - 1 + legalBidOptions.length) % legalBidOptions.length;
          setFocusedBidOption(legalBidOptions[nextIdx]);
          return;
        }

        if (action === 'down') {
          if (cur === 'pass') {
            setFocusedBidOption(numericOptions[0] ?? 'pass');
            return;
          }
          const down1 = cur + 4;
          const down2 = cur + 8;
          if (numericOptions.includes(down1)) {
            setFocusedBidOption(down1);
          } else if (numericOptions.includes(down2)) {
            setFocusedBidOption(down2);
          } else if (canPass) {
            setFocusedBidOption('pass');
          } else {
            // Wrap to top of same column or first legal option
            const col = (cur - 1) % 4;
            const inCol = numericOptions.find((n) => (n - 1) % 4 === col);
            setFocusedBidOption(inCol ?? numericOptions[0]);
          }
          return;
        }

        if (action === 'up') {
          if (cur === 'pass') {
            setFocusedBidOption(numericOptions[numericOptions.length - 1] ?? 'pass');
            return;
          }
          const up1 = cur - 4;
          const up2 = cur - 8;
          if (numericOptions.includes(up1)) {
            setFocusedBidOption(up1);
          } else if (numericOptions.includes(up2)) {
            setFocusedBidOption(up2);
          } else if (canPass) {
            setFocusedBidOption('pass');
          } else {
            const col = (cur - 1) % 4;
            const inCol = [...numericOptions].reverse().find((n) => (n - 1) % 4 === col);
            setFocusedBidOption(inCol ?? numericOptions[numericOptions.length - 1]);
          }
        }
        return;
      }

      // 2. "Tout manger" claim action
      if (state.phase === 'playing' && state.canClaimAll) {
        if (action === 'confirm') {
          maybeVibrate(40);
          onSend({ type: 'claim_all' });
        }
        return;
      }

      // 3. Hand navigation & card selection / pre-selection
      if (state.phase === 'playing' && navigableHandCards.length > 0) {
        if (action === 'left' || action === 'right') {
          const curIdx = focusedCardId
            ? navigableHandCards.findIndex((c) => c.id === focusedCardId)
            : -1;
          let nextCard: Card;
          if (curIdx === -1) {
            nextCard =
              action === 'right'
                ? navigableHandCards[0]
                : navigableHandCards[navigableHandCards.length - 1];
          } else {
            const nextIdx =
              action === 'right'
                ? (curIdx + 1) % navigableHandCards.length
                : (curIdx - 1 + navigableHandCards.length) % navigableHandCards.length;
            nextCard = navigableHandCards[nextIdx];
          }
          setFocusedCardId(nextCard.id);
          const handIdx = visibleHand.findIndex((h) => h.id === nextCard.id);
          if (handIdx !== -1) lastFocusedHandIdxRef.current = handIdx;
          return;
        }

        if (action === 'cancel') {
          if (preselectedCardId) {
            setPreselectedCardId(null);
          } else if (source === 'keyboard') {
            setInputMode('pointer');
            setFocusedCardId(null);
          }
          return;
        }

        if (action === 'confirm') {
          const focusedCard = focusedCardId
            ? navigableHandCards.find((c) => c.id === focusedCardId) ?? null
            : null;

          if (canPlayNow) {
            const target =
              focusedCard ?? (navigableHandCards.length === 1 ? navigableHandCards[0] : null);
            if (!target) {
              const first = navigableHandCards[0];
              setFocusedCardId(first.id);
              const idx = visibleHand.findIndex((h) => h.id === first.id);
              if (idx !== -1) lastFocusedHandIdxRef.current = idx;
              return;
            }
            const cardIdx = visibleHand.findIndex((c) => c.id === target.id);
            const total = visibleHand.length;
            const mid = (total - 1) / 2;
            const offset = (cardIdx >= 0 ? cardIdx : 0) - mid;
            const angleDeg = offset * (total > 6 ? 3.5 : 4.5);
            maybeVibrate(30);
            setFocusedCardId(null);
            handlePlayCard(target, angleDeg);
            return;
          }

          if (canPreselectNow) {
            if (!focusedCard) {
              const first = navigableHandCards[0];
              setFocusedCardId(first.id);
              const idx = visibleHand.findIndex((h) => h.id === first.id);
              if (idx !== -1) lastFocusedHandIdxRef.current = idx;
              return;
            }
            maybeVibrate(18);
            setPreselectedCardId((cur) => (cur === focusedCard.id ? null : focusedCard.id));
            return;
          }

          // Waiting for our turn (preselect unavailable): Space/A highlights first card for browsing
          if (!focusedCard) {
            const first = navigableHandCards[0];
            setFocusedCardId(first.id);
            const idx = visibleHand.findIndex((h) => h.id === first.id);
            if (idx !== -1) lastFocusedHandIdxRef.current = idx;
          }
          return;
        }
      }

      // 4. Round end -> ready for next round (with brief grace delay after transition)
      if (state.phase === 'round_end' && !amIReadyForNextRound && action === 'confirm') {
        if (performance.now() - phaseChangedAtRef.current >= 550) {
          maybeVibrate(24);
          onSend({ type: 'ready_next_round' });
        }
        return;
      }

      // 5. Game over -> return home (with brief grace delay so summary is never dismissed accidentally)
      if (state.phase === 'game_over' && action === 'confirm') {
        if (performance.now() - phaseChangedAtRef.current >= 800) {
          maybeVibrate(24);
          onLeavePage();
        }
      }
    },
    [
      state.isSpectator,
      state.phase,
      state.canClaimAll,
      mobileDrawerTab,
      isMyBiddingTurn,
      legalBidOptions,
      canPass,
      focusedBidOption,
      canBidOption,
      onSend,
      navigableHandCards,
      focusedCardId,
      visibleHand,
      preselectedCardId,
      canPlayNow,
      canPreselectNow,
      handlePlayCard,
      amIReadyForNextRound,
      onLeavePage,
    ]
  );

  const controllerActionRef = useRef(handleControllerAction);
  controllerActionRef.current = handleControllerAction;

  const { connectedGamepad, vibrate } = useGamepad({
    enabled: !state.isSpectator && mobileDrawerTab === null,
    onAction: (action) => controllerActionRef.current(action, 'gamepad'),
  });
  vibrateRef.current = vibrate;

  // Automatically enable gamepad highlight mode as soon as a controller is detected
  useEffect(() => {
    if (connectedGamepad) {
      setInputMode('gamepad');
    }
  }, [connectedGamepad]);

  // Global keyboard shortcuts (Arrows + Space / Enter / Escape)
  useEffect(() => {
    if (state.isSpectator) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (mobileDrawerTab !== null) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        controllerActionRef.current('left', 'keyboard');
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        controllerActionRef.current('right', 'keyboard');
        return;
      }
      if (e.key === 'ArrowUp' && isMyBiddingTurn) {
        e.preventDefault();
        controllerActionRef.current('up', 'keyboard');
        return;
      }
      if (e.key === 'ArrowDown' && isMyBiddingTurn) {
        e.preventDefault();
        controllerActionRef.current('down', 'keyboard');
        return;
      }
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        if (!e.repeat) {
          controllerActionRef.current('confirm', 'keyboard');
        }
        return;
      }
      if (e.key === 'Enter' && inputMode === 'keyboard') {
        e.preventDefault();
        if (!e.repeat) {
          controllerActionRef.current('confirm', 'keyboard');
        }
        return;
      }
      if (e.key === 'Escape') {
        if (preselectedCardId || focusedCardId || focusedBidOption !== null) {
          e.preventDefault();
          controllerActionRef.current('cancel', 'keyboard');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    state.isSpectator,
    mobileDrawerTab,
    isMyBiddingTurn,
    inputMode,
    preselectedCardId,
    focusedCardId,
    focusedBidOption,
  ]);

  // Compact horizontal badge for Top & Bottom players
  const renderHorizontalPlayerBadge = (seatIdx: SeatIndex, compactBottom = false) => {
    const seat = state.seats[seatIdx];
    const isActive = state.turnSeat === seatIdx && state.status === 'playing';
    const isDealer = state.dealerSeat === seatIdx;
    const isPrimaryTeam = seat.team === primaryTeam;
    const roundPts = roundPointsByTeam[seat.team];
    const seatBid = state.bids.find((b) => b.seat === seatIdx);
    const isBidder = state.highestBid?.seat === seatIdx && state.phase !== 'bidding';
    const showBid = seatBid && (state.phase === 'bidding' || isBidder);

    const timerUrgent = isActive && remainingSeconds !== null && remainingSeconds <= 10;
    const timerWarn = isActive && remainingSeconds !== null && remainingSeconds <= 20 && !timerUrgent;

    return (
      <div
        className={`inline-flex items-center gap-2 rounded-2xl px-3 ${
          compactBottom ? 'py-1.5' : 'py-2'
        } border shadow-sm transition-all max-w-[92%] ${
          isActive
            ? timerUrgent
              ? 'bg-rose-50 border-rose-400 ring-2 ring-rose-300'
              : 'bg-amber-50 border-amber-400 ring-2 ring-amber-300/80'
            : 'bg-white/90 border-stone-200/90'
        }`}
      >
        <span
          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
            isPrimaryTeam ? 'bg-teal-600' : 'bg-indigo-600'
          }`}
        />
        {seat.isBot && <Bot className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
        {seat.elo !== null && (
          <RankIcon rank={getRankForElo(seat.elo)} className="w-4 h-4 shrink-0" />
        )}
        <div className="min-w-0 flex items-center gap-1.5">
          <span className="text-xs sm:text-sm font-bold text-stone-900 truncate max-w-[115px] sm:max-w-[155px]">
            {seat.username ?? `Siège ${seatIdx + 1}`}
          </span>
          <span
            title={`Points de la ronde (${getTeamLabel(seat.team)})`}
            className={`font-mono text-[11px] font-extrabold px-1.5 py-0.5 rounded-md shrink-0 ${
              isPrimaryTeam ? 'bg-teal-50 text-teal-800' : 'bg-indigo-50 text-indigo-800'
            }`}
          >
            {roundPts} pts
          </span>
        </div>

        {isDealer && (
          <span
            title="Donneur"
            className="text-[10px] font-black bg-amber-400 text-stone-950 px-1.5 py-0.5 rounded-full shrink-0"
          >
            D
          </span>
        )}

        {showBid && (
          <span
            className={`text-[11px] font-bold px-2 py-0.5 rounded-lg shrink-0 ${
              seatBid.pass
                ? 'bg-stone-100 text-stone-500'
                : isBidder
                  ? 'bg-amber-200/80 text-amber-950'
                  : 'bg-teal-100 text-teal-800'
            }`}
          >
            {seatBid.pass ? 'Passe' : `Mise ${seatBid.amount}`}
          </span>
        )}

        {isActive && remainingSeconds !== null && (
          <span
            className={`inline-flex items-center gap-1 font-mono text-xs font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
              timerUrgent
                ? 'bg-rose-600 text-white animate-pulse'
                : timerWarn
                  ? 'bg-amber-400 text-stone-950'
                  : 'bg-teal-600 text-white'
            }`}
          >
            <Clock className="w-3 h-3" />
            {formatCountdown(remainingSeconds)}
          </span>
        )}
      </div>
    );
  };

  // Rotated 90-degree badge for East/West players — fixed width & absolute anchor so it NEVER moves vertically!
  const renderRotatedSidePlayerBadge = (seatIdx: SeatIndex, side: 'left' | 'right') => {
    const seat = state.seats[seatIdx];
    const isActive = state.turnSeat === seatIdx && state.status === 'playing';
    const isDealer = state.dealerSeat === seatIdx;
    const isPrimaryTeam = seat.team === primaryTeam;
    const roundPts = roundPointsByTeam[seat.team];
    const seatBid = state.bids.find((b) => b.seat === seatIdx);
    const isBidder = state.highestBid?.seat === seatIdx && state.phase !== 'bidding';
    const showBid = seatBid && (state.phase === 'bidding' || isBidder);

    const timerUrgent = isActive && remainingSeconds !== null && remainingSeconds <= 10;
    const timerWarn = isActive && remainingSeconds !== null && remainingSeconds <= 20 && !timerUrgent;

    return (
      <div
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-10 w-10 sm:w-12 flex items-center justify-center ${
          side === 'left' ? 'left-0.5 sm:left-2' : 'right-0.5 sm:right-2'
        }`}
      >
        <div
          className={`pointer-events-auto whitespace-nowrap origin-center ${
            side === 'left' ? '-rotate-90' : 'rotate-90'
          }`}
        >
          <div
            className={`w-[224px] sm:w-[248px] h-8 inline-flex items-center justify-between gap-1.5 rounded-2xl px-2.5 border shadow-sm transition-colors ${
              isActive
                ? timerUrgent
                  ? 'bg-rose-50 border-rose-400 ring-2 ring-rose-300'
                  : 'bg-amber-50 border-amber-400 ring-2 ring-amber-300/80'
                : 'bg-white/90 border-stone-200/90'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isPrimaryTeam ? 'bg-teal-600' : 'bg-indigo-600'
                }`}
              />
              {seat.isBot && <Bot className="w-3 h-3 text-amber-600 shrink-0" />}
              {seat.elo !== null && (
                <RankIcon rank={getRankForElo(seat.elo)} className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="text-xs font-bold text-stone-900 truncate">
                {seat.username ?? `Siège ${seatIdx + 1}`}
              </span>
              <span
                title={`Points de la ronde (${getTeamLabel(seat.team)})`}
                className={`font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded-md shrink-0 ${
                  isPrimaryTeam ? 'bg-teal-50 text-teal-800' : 'bg-indigo-50 text-indigo-800'
                }`}
              >
                {roundPts}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {isDealer && (
                <span
                  title="Donneur"
                  className="text-[9px] font-black bg-amber-400 text-stone-950 px-1.5 py-0.5 rounded-full"
                >
                  D
                </span>
              )}

              {showBid && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                    seatBid.pass
                      ? 'bg-stone-100 text-stone-500'
                      : isBidder
                        ? 'bg-amber-200/80 text-amber-950'
                        : 'bg-teal-100 text-teal-800'
                  }`}
                >
                  {seatBid.pass ? 'Passe' : `${seatBid.amount}`}
                </span>
              )}

              {isActive && remainingSeconds !== null && (
                <span
                  className={`inline-flex items-center gap-0.5 font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
                    timerUrgent
                      ? 'bg-rose-600 text-white animate-pulse'
                      : timerWarn
                        ? 'bg-amber-400 text-stone-950'
                        : 'bg-teal-600 text-white'
                  }`}
                >
                  <Clock className="w-2.5 h-2.5" />
                  {formatCountdown(remainingSeconds)}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderScoresTabContent = () => (
    <div className="space-y-4">
      {/* Current round live status */}
      <div className="rounded-2xl bg-stone-50 border border-stone-200/80 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-stone-500 font-bold uppercase tracking-wider">
            Ronde #{state.roundNumber} · Levée {state.trickNumber}/8
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-teal-50 border border-teal-200/80 p-2.5">
            <div className="text-teal-800 font-bold">{primaryTeamLabel}</div>
            <div className="text-stone-900 font-extrabold text-base mt-0.5">
              {state.tricksWon[primaryTeam]} levée{state.tricksWon[primaryTeam] > 1 ? 's' : ''}
            </div>
            <div className="flex flex-wrap gap-1 mt-1">
              {state.capturedFiveHeartsTeam === primaryTeam && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-[#b91c1c] text-white px-1.5 py-0.5 rounded">
                  Maréchal +5
                </span>
              )}
              {state.capturedThreeSpadesTeam === primaryTeam && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-[#4a280e] text-amber-200 px-1.5 py-0.5 rounded">
                  Chancelier -3
                </span>
              )}
            </div>
          </div>
          <div className="rounded-xl bg-indigo-50 border border-indigo-200/80 p-2.5">
            <div className="text-indigo-800 font-bold">{otherTeamLabel}</div>
            <div className="text-stone-900 font-extrabold text-base mt-0.5">
              {state.tricksWon[otherTeam]} levée{state.tricksWon[otherTeam] > 1 ? 's' : ''}
            </div>
            <div className="flex flex-wrap gap-1 mt-1">
              {state.capturedFiveHeartsTeam === otherTeam && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-[#b91c1c] text-white px-1.5 py-0.5 rounded">
                  Maréchal +5
                </span>
              )}
              {state.capturedThreeSpadesTeam === otherTeam && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-[#4a280e] text-amber-200 px-1.5 py-0.5 rounded">
                  Chancelier -3
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Round-by-round scores table */}
      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2 flex items-center gap-1.5">
          <ListOrdered className="w-3.5 h-3.5 text-teal-600" />
          Pointages des rondes (Objectif {TARGET_SCORE})
        </h3>
        {state.roundsHistory.length === 0 ? (
          <div className="rounded-2xl bg-stone-50 border border-stone-200/70 p-4 text-center text-xs text-stone-400">
            Les pointages de chaque ronde apparaîtront ici dès la fin de la première ronde.
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-stone-200 overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-200 text-stone-500 bg-stone-50">
                  <th className="py-2 px-2 text-left">#</th>
                  <th className="py-2 px-2 text-left">Contrat</th>
                  <th className="py-2 px-2 text-right text-teal-700">{primaryTeamLabel}</th>
                  <th className="py-2 px-2 text-right text-indigo-700">{otherTeamLabel}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {state.roundsHistory.map((r) => {
                  const primaryTotal = primaryTeam === 0 ? r.team0Total : r.team1Total;
                  const primaryRoundPts = primaryTeam === 0 ? r.team0RoundPts : r.team1RoundPts;
                  const otherTotal = otherTeam === 0 ? r.team0Total : r.team1Total;
                  const otherRoundPts = otherTeam === 0 ? r.team0RoundPts : r.team1RoundPts;
                  return (
                    <tr key={r.roundNumber} className="hover:bg-stone-50">
                      <td className="py-2 px-2 font-mono text-stone-400">{r.roundNumber}</td>
                      <td className="py-2 px-2">
                        <span
                          className={`inline-flex items-center gap-1 font-bold ${
                            r.bidSucceeded ? 'text-teal-700' : 'text-rose-600'
                          }`}
                        >
                          {r.bidAmount}
                          {r.trumpSuit && (
                            <SuitEmblem
                              suit={r.trumpSuit}
                              appearance={state.appearance}
                              className="w-3.5 h-3.5"
                            />
                          )}
                        </span>
                        <span className="text-[10px] text-stone-400 ml-1">
                          ({getTeamShort(r.bidderTeam)})
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right font-mono">
                        <span className="text-teal-700 font-bold">{primaryTotal}</span>
                        <span className="text-stone-400 ml-1">
                          ({primaryRoundPts >= 0 ? `+${primaryRoundPts}` : primaryRoundPts})
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right font-mono">
                        <span className="text-indigo-700 font-bold">{otherTotal}</span>
                        <span className="text-stone-400 ml-1">
                          ({otherRoundPts >= 0 ? `+${otherRoundPts}` : otherRoundPts})
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Spectators */}
      {state.spectators.length > 0 && (
        <div className="rounded-2xl bg-stone-50 border border-stone-200 p-3 text-xs text-stone-500">
          <div className="flex items-center gap-1.5 font-bold text-stone-700 mb-1">
            <Eye className="w-3.5 h-3.5 text-amber-600" />
            Spectateurs ({state.spectators.length})
          </div>
          <p className="truncate">{state.spectators.map((s) => s.username).join(', ')}</p>
        </div>
      )}
    </div>
  );

  const renderTricksHistoryContent = () => (
    <div className="space-y-4">
      {tricksByRound.length === 0 ? (
        <div className="rounded-2xl bg-stone-50 border border-stone-200/70 p-6 text-center text-xs text-stone-400">
          Aucune manche terminée pour le moment. Les levées de chaque manche terminée
          s&apos;afficheront ici.
        </div>
      ) : (
        tricksByRound.map(([roundNum, tricks]) => {
          const roundSummary = state.roundsHistory.find((r) => r.roundNumber === roundNum);
          const primaryRoundPts = roundSummary
            ? primaryTeam === 0
              ? roundSummary.team0RoundPts
              : roundSummary.team1RoundPts
            : 0;
          const otherRoundPts = roundSummary
            ? otherTeam === 0
              ? roundSummary.team0RoundPts
              : roundSummary.team1RoundPts
            : 0;
          const roundWinnerLabel = roundSummary
            ? primaryRoundPts > otherRoundPts
              ? `${primaryTeamLabel} (${primaryRoundPts >= 0 ? `+${primaryRoundPts}` : primaryRoundPts} pts)`
              : otherRoundPts > primaryRoundPts
                ? `${otherTeamLabel} (${otherRoundPts >= 0 ? `+${otherRoundPts}` : otherRoundPts} pts)`
                : `Égalité (${primaryRoundPts} pts)`
            : null;

          return (
            <div
              key={roundNum}
              className="rounded-2xl bg-stone-50 border border-stone-200/90 p-3 space-y-2.5"
            >
              {/* Round header + winner of the round (manche) */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 pb-2 border-b border-stone-200">
                <span className="text-xs font-extrabold text-stone-900 inline-flex items-center gap-1">
                  Manche #{roundNum}
                  {roundSummary && (
                    <span className="ml-1 font-semibold text-stone-500 inline-flex items-center gap-1">
                      (Contrat {roundSummary.bidAmount}
                      {roundSummary.trumpSuit && (
                        <SuitEmblem
                          suit={roundSummary.trumpSuit}
                          appearance={state.appearance}
                          className="w-3 h-3"
                        />
                      )}
                      )
                    </span>
                  )}
                </span>
                {roundWinnerLabel ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 text-[10px] font-bold">
                    <Crown className="w-3 h-3 text-amber-600" />
                    Manche : {roundWinnerLabel}
                  </span>
                ) : (
                  <span className="rounded-full bg-teal-100 text-teal-800 px-2 py-0.5 text-[10px] font-bold">
                    En cours
                  </span>
                )}
              </div>

              {/* Tricks in this round (newest first) */}
              <div className="space-y-2">
                {[...tricks].reverse().map((trick) => {
                  const roundTrump =
                    roundSummary?.trumpSuit ??
                    (roundNum === state.roundNumber ? state.trumpSuit : null);

                  if (trick.isClaimAll) {
                    const bySeat = ([0, 1, 2, 3] as SeatIndex[])
                      .map((seatIdx) => ({
                        seatIdx,
                        cards: trick.cards.filter((tc) => tc.seat === seatIdx),
                      }))
                      .filter((g) => g.cards.length > 0);

                    return (
                      <div
                        key={`${trick.roundNumber}-claim-${trick.trickNumber}`}
                        className="rounded-xl bg-amber-50/40 border border-amber-200/90 p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 mb-2 text-[11px]">
                          <span className="inline-flex items-center gap-1 font-extrabold text-amber-900">
                            <Crown className="w-3.5 h-3.5 text-amber-600" />
                            Tout manger
                            {trick.claimedTricksCount ? ` (+${trick.claimedTricksCount})` : ''}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 font-bold px-2 py-0.5 rounded-full ${
                              trick.winnerTeam === primaryTeam
                                ? 'bg-teal-50 text-teal-800'
                                : 'bg-indigo-50 text-indigo-800'
                            }`}
                          >
                            <Trophy className="w-3 h-3 text-amber-500" />
                            {trick.winnerName} ({getTeamLabel(trick.winnerTeam)})
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          {bySeat.map(({ seatIdx, cards }) => {
                            const player = state.seats[seatIdx];
                            const isWinner = seatIdx === trick.winnerSeat;
                            return (
                              <div
                                key={seatIdx}
                                className={`rounded-lg px-2 py-1.5 flex items-center justify-between gap-2 ${
                                  isWinner
                                    ? 'bg-amber-100/75 ring-1 ring-amber-300'
                                    : 'bg-white/90 border border-stone-200/70'
                                }`}
                              >
                                <span
                                  className={`text-[11px] truncate max-w-[92px] shrink-0 ${
                                    isWinner ? 'font-extrabold text-stone-900' : 'font-semibold text-stone-600'
                                  }`}
                                >
                                  {player.username ?? `J${seatIdx + 1}`}
                                </span>
                                <div className="flex flex-wrap items-center justify-end gap-1">
                                  {cards.map((tc, idx) => (
                                    <PlayingCard
                                      key={`${seatIdx}-${tc.card.id}-${idx}`}
                                      card={tc.card}
                                      size="xs"
                                      highlighted={isWinner}
                                      appearance={state.appearance}
                                      isTrump={roundTrump === tc.card.suit}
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

                  return (
                    <div
                      key={`${trick.roundNumber}-${trick.trickNumber}`}
                      className="rounded-xl bg-white border border-stone-200/80 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 mb-2 text-[11px]">
                        <span className="font-bold text-stone-500">Levée #{trick.trickNumber}</span>
                        <span
                          className={`inline-flex items-center gap-1 font-bold px-2 py-0.5 rounded-full ${
                            trick.winnerTeam === primaryTeam
                              ? 'bg-teal-50 text-teal-800'
                              : 'bg-indigo-50 text-indigo-800'
                          }`}
                        >
                          <Trophy className="w-3 h-3 text-amber-500" />
                          {trick.winnerName} ({getTeamLabel(trick.winnerTeam)})
                        </span>
                      </div>

                      <div className="grid grid-cols-4 gap-1.5">
                        {trick.cards.map((tc) => {
                          const player = state.seats[tc.seat];
                          const isWinner = tc.seat === trick.winnerSeat;
                          return (
                            <div
                              key={`${tc.seat}-${tc.card.id}`}
                              className={`flex flex-col items-center gap-1 rounded-lg p-1 ${
                                isWinner ? 'bg-amber-50/90 ring-1 ring-amber-300' : ''
                              }`}
                            >
                              <PlayingCard
                                card={tc.card}
                                size="xs"
                                highlighted={isWinner}
                                appearance={state.appearance}
                                isTrump={roundTrump === tc.card.suit}
                              />
                              <span
                                className={`text-[10px] truncate max-w-full ${
                                  isWinner ? 'font-bold text-stone-900' : 'text-stone-500'
                                }`}
                              >
                                {player.username ?? `J${tc.seat + 1}`}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })
      )}
    </div>
  );

  const trumpColor = state.trumpSuit ? SUIT_COLORS[state.trumpSuit].main : undefined;

  return (
    <div className="min-h-screen friendly-bg text-stone-800 flex flex-col">
      {/* Top HUD Bar — compact single-row layout on mobile so the full tabletop fits without scrolling */}
      <header className="shrink-0 border-b border-stone-200/90 bg-white/90 backdrop-blur-md sticky top-0 z-30 [transform:translateZ(0)]">
        <div className="max-w-[1600px] mx-auto px-2 sm:px-5 py-1.5 sm:py-2 flex items-center justify-between gap-1.5 sm:gap-2">
          {/* Left: Back + Code (or Practice cancel) */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onLeavePage}
              className="rounded-xl bg-stone-100 hover:bg-stone-200 border border-stone-200 p-1.5 sm:p-2 text-stone-600 hover:text-stone-900 transition cursor-pointer"
              title="Retour à l'accueil"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            {state.mode === 'practice' ? (
              <div className="flex items-center gap-1">
                <span
                  title="Mode pratique (sans Elo)"
                  className="inline-flex items-center gap-1 rounded-xl bg-sky-50 border border-sky-200 px-2 py-1 sm:px-2.5 sm:py-1.5 text-[11px] font-extrabold text-sky-800"
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Pratique</span>
                  <span className="hidden md:inline font-semibold text-sky-600">· Sans Elo</span>
                </span>
                {state.status === 'playing' && !state.isSpectator && (
                  <button
                    type="button"
                    onClick={() => onSend({ type: 'cancel_practice' })}
                    className="inline-flex items-center gap-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-1 sm:px-2.5 sm:py-1.5 text-[11px] font-bold text-rose-700 transition cursor-pointer"
                    title="Annuler cette partie pratique"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Annuler</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1 rounded-xl bg-stone-50 border border-stone-200 px-2 py-1 sm:px-2.5 sm:py-1.5">
                <button
                  type="button"
                  onClick={copyCode}
                  title="Copier le code"
                  className="inline-flex items-center gap-1 font-mono text-[11px] sm:text-sm font-extrabold text-teal-800 tracking-wider cursor-pointer"
                >
                  <span>{state.code}</span>
                  {copiedCode ? (
                    <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-teal-600" />
                  ) : (
                    <Copy className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-stone-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={copyLink}
                  title="Copier le lien d'invitation"
                  className="hidden sm:flex items-center gap-1 rounded-lg bg-teal-50 hover:bg-teal-100 px-2 py-0.5 text-[11px] font-bold text-teal-800 transition cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3 h-3" /> : <Link2 className="w-3 h-3" />}
                  <span>{copiedLink ? 'Copié' : 'Inviter'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Center: Trump/Bid & Scoreboard */}
          <div className="flex items-center gap-1 sm:gap-2.5 min-w-0">
            {state.mode === 'competitive' && (
              <div className="hidden md:inline-flex items-center gap-1 rounded-xl bg-indigo-50 border border-indigo-200 px-2.5 py-1.5 text-[11px] font-extrabold text-indigo-800">
                <Swords className="w-3.5 h-3.5" />
                <span>Compétition</span>
              </div>
            )}

            {/* Compact Trump & Bid Pill (no "Atout :" prefix) */}
            <div
              title={
                state.trumpSuit
                  ? `Atout : ${SUIT_NAMES_FR[state.trumpSuit]}${state.highestBid ? ` · Mise ${state.highestBid.amount}` : ''}`
                  : 'Atout défini par la 1re carte'
              }
              className="flex items-center gap-1 sm:gap-1.5 rounded-xl bg-amber-50 border border-amber-200 px-2 py-1 sm:px-2.5 sm:py-1.5 shrink-0"
            >
              {state.trumpSuit ? (
                <span
                  style={{ color: trumpColor }}
                  className="text-xs sm:text-sm font-extrabold flex items-center gap-1"
                >
                  <SuitEmblem
                    suit={state.trumpSuit}
                    appearance={state.appearance}
                    className="w-4 h-4"
                  />
                  <span className="hidden sm:inline">{SUIT_NAMES_FR[state.trumpSuit]}</span>
                </span>
              ) : state.phase === 'bidding' ? (
                <span className="text-[11px] sm:text-xs text-stone-500 italic">Enchères</span>
              ) : (
                <span className="text-[11px] sm:text-xs font-bold text-amber-800">1re carte</span>
              )}
              {state.highestBid && state.phase !== 'bidding' && (
                <span className="text-[11px] text-stone-500 border-l border-amber-200 pl-1 sm:pl-1.5">
                  <span className="hidden sm:inline">Mise </span>
                  <strong className="text-stone-900">{state.highestBid.amount}</strong>
                </span>
              )}
            </div>

            {/* Compact Team Scores (no "/ 40 /") */}
            <div
              title={`${primaryTeamLabel} : ${state.scores[primaryTeam]} — ${otherTeamLabel} : ${state.scores[otherTeam]} (objectif ${TARGET_SCORE})`}
              className="flex items-center gap-1.5 sm:gap-2 rounded-xl bg-stone-50 border border-stone-200 px-2 py-1 sm:px-3 sm:py-1.5 shrink-0"
            >
              <div className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-teal-600" />
                <span className="hidden sm:inline text-[11px] text-stone-500 font-semibold">
                  {primaryTeamLabel}
                </span>
                <span className="font-mono text-xs sm:text-base font-extrabold text-teal-700">
                  {state.scores[primaryTeam]}
                </span>
              </div>
              <span className="text-stone-300 text-xs font-bold">–</span>
              <div className="flex items-center gap-1">
                <span className="font-mono text-xs sm:text-base font-extrabold text-indigo-700">
                  {state.scores[otherTeam]}
                </span>
                <span className="hidden sm:inline text-[11px] text-stone-500 font-semibold">
                  {otherTeamLabel}
                </span>
                <span className="w-2 h-2 rounded-full bg-indigo-600" />
              </div>
            </div>
          </div>

          {/* Right: Gamepad indicator + Mobile drawers (Scores + Trick History) + Rules */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {connectedGamepad && !state.isSpectator && (
              <div
                title={`Manette connectée : ${connectedGamepad.name} — Croix / Stick / LB-RB : choisir · A : sélectionner · B : annuler`}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 border border-emerald-200 px-2 py-1.5 text-[11px] font-bold text-emerald-700"
              >
                <Gamepad2 className="w-4 h-4" />
                <span className="hidden xl:inline">Manette</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setMobileDrawerTab('scores')}
              className="lg:hidden flex items-center gap-1 rounded-xl bg-stone-100 hover:bg-stone-200 border border-stone-200 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-bold text-stone-700 cursor-pointer"
              title="Pointages des rondes"
            >
              <ListOrdered className="w-4 h-4 text-teal-600" />
              <span className="hidden sm:inline">Points</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileDrawerTab('tricks')}
              className="lg:hidden flex items-center gap-1 rounded-xl bg-stone-100 hover:bg-stone-200 border border-stone-200 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-bold text-stone-700 cursor-pointer"
              title="Historique des levées"
            >
              <History className="w-4 h-4 text-amber-600" />
              <span className="hidden sm:inline">Levées</span>
            </button>
            <button
              type="button"
              onClick={onOpenRules}
              className="rounded-xl bg-stone-100 hover:bg-stone-200 border border-stone-200 p-1.5 sm:p-2 text-stone-600 hover:text-stone-900 transition cursor-pointer"
              title="Règles du jeu"
            >
              <BookOpen className="w-4 h-4 text-teal-600" />
            </button>
          </div>
        </div>
      </header>

      {/* Spectator Banner */}
      {state.isSpectator && (
        <div className="bg-amber-100 border-b border-amber-200 px-4 py-1.5 text-center text-xs sm:text-sm text-amber-950 flex items-center justify-center gap-2">
          <Eye className="w-4 h-4 text-amber-700" />
          <strong>Mode spectateur</strong>
        </div>
      )}

      {/* Main Layout: Cozy Tabletop + Right Sidebar (Pointages & Levées) */}
      <div className="flex-1 max-w-[1600px] w-full mx-auto p-2 sm:p-4 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4">
        <div className="flex flex-col gap-2.5 min-w-0">
          {/* Friendly Tabletop Container — scales cleanly with window size while keeping East/West & center cards stationary */}
          <div
            className={`kaiser-tabletop relative h-[clamp(580px,calc(100dvh-135px),680px)] sm:h-[clamp(660px,calc(100dvh-135px),920px)] rounded-[2rem] ${getTabletopSurfaceClass(state.tableStyle)} px-1.5 py-2.5 sm:p-4 flex flex-col overflow-hidden`}
          >
            <TabletopDecor style={state.tableStyle} layer="frame" />
            {/* Floating Emojis Layer — starts near sender's name & drifts toward the center while fading out */}
            {floatingEmojis.length > 0 && (
              <div className="absolute inset-0 pointer-events-none z-40 overflow-hidden">
                {floatingEmojis.map((item) => {
                  if (item.seat === bottomSeat) {
                    return (
                      <div
                        key={item.id}
                        className="absolute bottom-11 left-1/2 text-3xl sm:text-4xl drop-shadow-md animate-emoji-up"
                        style={{ marginLeft: `${item.jitter}px` }}
                      >
                        {item.emoji}
                      </div>
                    );
                  }
                  if (item.seat === topSeat) {
                    return (
                      <div
                        key={item.id}
                        className="absolute top-12 left-1/2 text-3xl sm:text-4xl drop-shadow-md animate-emoji-down"
                        style={{ marginLeft: `${item.jitter}px` }}
                      >
                        {item.emoji}
                      </div>
                    );
                  }
                  if (item.seat === leftSeat) {
                    return (
                      <div
                        key={item.id}
                        className="absolute left-11 sm:left-14 top-1/2 text-3xl sm:text-4xl drop-shadow-md animate-emoji-right"
                        style={{ marginTop: `${item.jitter}px` }}
                      >
                        {item.emoji}
                      </div>
                    );
                  }
                  return (
                    <div
                      key={item.id}
                      className="absolute right-11 sm:right-14 top-1/2 text-3xl sm:text-4xl drop-shadow-md animate-emoji-left"
                      style={{ marginTop: `${item.jitter}px` }}
                    >
                      {item.emoji}
                    </div>
                  );
                })}
              </div>
            )}
          {/* FIXED TOP SLOT (Action toast + Top player) */}
          <div className="h-[74px] sm:h-[82px] shrink-0 flex flex-col items-center justify-start gap-1.5 z-10">
            <div className="h-6 flex items-center justify-center max-w-[92%]">
              {state.lastActionText && (
                <div className="rounded-full bg-white/85 backdrop-blur-sm border border-stone-200/90 px-3.5 py-0.5 text-[11px] sm:text-xs font-semibold text-stone-700 truncate shadow-xs">
                  {state.lastActionText}
                </div>
              )}
            </div>
            <div className="h-10 flex items-center justify-center w-full">
              {renderHorizontalPlayerBadge(topSeat)}
            </div>
          </div>

          {/* FIXED-CENTER MIDDLE PLAY ZONE (Left & Right players pinned at exact vertical midpoint + 4 center trick cards) */}
          <div className="relative flex-1 w-full z-[5]">
            {/* Center tabletop circle/emblem aligned directly behind the 4 played cards */}
            <TabletopDecor style={state.tableStyle} layer="center" bleedX />
            {renderRotatedSidePlayerBadge(leftSeat, 'left')}
            {renderRotatedSidePlayerBadge(rightSeat, 'right')}

            {/* Center Trick Zone — ALL 4 CARDS anchored strictly to the exact midpoint */}
            <div className="absolute inset-0 flex items-center justify-center">
              {/* Animated group of 4 played cards — smoothly glides toward the trick winner! */}
              <div
                style={{
                  transform: trickSweepTransform,
                  opacity: collectingTrick && trickWinnerDuringPause !== null ? 0 : 1,
                }}
                className="absolute inset-0 transition-all duration-700 ease-in-out pointer-events-none"
              >
                {/* Top seat played card */}
                {getTrickCardForSeat(topSeat) && (
                  <div
                    style={{
                      marginTop: 'calc(var(--trick-offset-y) * -1)',
                      zIndex: getTrickZIndex(topSeat),
                    }}
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                  >
                    <div className="animate-card-in">
                      <PlayingCard
                        card={getTrickCardForSeat(topSeat)!}
                        size="trick"
                        highlighted={trickWinnerDuringPause === topSeat}
                        appearance={state.appearance}
                        isTrump={state.trumpSuit === getTrickCardForSeat(topSeat)!.suit}
                      />
                    </div>
                  </div>
                )}

                {/* Invisible anchor at exact bottom trick slot so flying hand cards target it pixel-accurately */}
                <div
                  ref={bottomTrickSlotRef}
                  style={{ marginTop: 'var(--trick-offset-y)' }}
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[var(--trick-w,70px)] h-[var(--trick-h,100px)] pointer-events-none"
                  aria-hidden="true"
                />

                {/* Optimistic flying card from hand -> bottom trick slot (with spinner if server still pending after arrival) */}
                {pendingPlay && (
                  <div
                    style={{
                      marginTop: 'var(--trick-offset-y)',
                      zIndex: pendingPlay.zIndex,
                    }}
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                  >
                    <div
                      style={{
                        transform: pendingPlay.started
                          ? 'translate3d(0px, 0px, 0px) scale(1) rotate(0deg)'
                          : `translate3d(${Math.round(pendingPlay.deltaX)}px, ${Math.round(pendingPlay.deltaY)}px, 0px) scale(${pendingPlay.startScale.toFixed(3)}) rotate(${pendingPlay.startAngle}deg)`,
                        transition: pendingPlay.started
                          ? 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)'
                          : 'none',
                        willChange: 'transform',
                      }}
                      className="relative"
                    >
                      <PlayingCard
                        card={pendingPlay.card}
                        size="trick"
                        appearance={state.appearance}
                        isTrump={
                          state.trumpSuit === pendingPlay.card.suit ||
                          (isFirstCardDefiningTrump && state.currentTrick.length === 0)
                        }
                      />
                      {pendingPlay.showSpinner && (
                        <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-white/35 backdrop-blur-[1px]">
                          <div className="rounded-full bg-white/90 p-1.5 shadow-md border border-stone-200/80">
                            <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin text-teal-700" />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Bottom seat played card */}
                {getTrickCardForSeat(bottomSeat) && !pendingPlay && (
                  <div
                    style={{
                      marginTop: 'var(--trick-offset-y)',
                      zIndex: getTrickZIndex(bottomSeat),
                    }}
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                  >
                    <div
                      className={
                        recentlyAnimatedCardIdRef.current === getTrickCardForSeat(bottomSeat)!.id
                          ? ''
                          : 'animate-card-in'
                      }
                    >
                      <PlayingCard
                        card={getTrickCardForSeat(bottomSeat)!}
                        size="trick"
                        highlighted={trickWinnerDuringPause === bottomSeat}
                        appearance={state.appearance}
                        isTrump={state.trumpSuit === getTrickCardForSeat(bottomSeat)!.suit}
                      />
                    </div>
                  </div>
                )}

                {/* Left (Ouest) played card — proportional offset from CENTER */}
                {getTrickCardForSeat(leftSeat) && (
                  <div
                    style={{
                      marginLeft: 'calc(var(--trick-offset-x) * -1)',
                      zIndex: getTrickZIndex(leftSeat),
                    }}
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                  >
                    <div className="animate-card-in">
                      <PlayingCard
                        card={getTrickCardForSeat(leftSeat)!}
                        size="trick"
                        highlighted={trickWinnerDuringPause === leftSeat}
                        appearance={state.appearance}
                        isTrump={state.trumpSuit === getTrickCardForSeat(leftSeat)!.suit}
                      />
                    </div>
                  </div>
                )}

                {/* Right (Est) played card — proportional offset from CENTER */}
                {getTrickCardForSeat(rightSeat) && (
                  <div
                    style={{
                      marginLeft: 'var(--trick-offset-x)',
                      zIndex: getTrickZIndex(rightSeat),
                    }}
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                  >
                    <div className="animate-card-in">
                      <PlayingCard
                        card={getTrickCardForSeat(rightSeat)!}
                        size="trick"
                        highlighted={trickWinnerDuringPause === rightSeat}
                        appearance={state.appearance}
                        isTrump={state.trumpSuit === getTrickCardForSeat(rightSeat)!.suit}
                      />
                    </div>
                  </div>
                )}
                {/* Clustered hands when someone triggers "Tout manger" — each player's hand stays grouped with subtle chaotic jitter */}
                {state.phase === 'claim_end' && state.claimedPile.length > 0 && (
                  <div className="absolute inset-0 pointer-events-none z-20">
                    {(
                      [
                        {
                          seat: topSeat,
                          offsetStyle: { marginTop: 'calc(var(--claim-offset-y) * -1)' },
                          horizontal: true,
                        },
                        {
                          seat: bottomSeat,
                          offsetStyle: { marginTop: 'var(--claim-offset-y)' },
                          horizontal: true,
                        },
                        {
                          seat: leftSeat,
                          offsetStyle: { marginLeft: 'calc(var(--claim-offset-x) * -1)' },
                          horizontal: false,
                        },
                        {
                          seat: rightSeat,
                          offsetStyle: { marginLeft: 'var(--claim-offset-x)' },
                          horizontal: false,
                        },
                      ] as const
                    ).map(({ seat, offsetStyle, horizontal }) => {
                      const getClaimCardOrder = (cardId: string) => {
                        if (cardId === BONUS_CARD_ID) return 2;
                        if (cardId === PENALTY_CARD_ID) return 1;
                        return 0;
                      };
                      const seatCards = state.claimedPile
                        .filter((c) => c.seat === seat)
                        .sort(
                          (a, b) => getClaimCardOrder(a.card.id) - getClaimCardOrder(b.card.id)
                        );
                      if (seatCards.length === 0) return null;
                      const isDominant = state.claimedBySeat === seat;
                      const mid = (seatCards.length - 1) / 2;

                      return (
                        <div
                          key={seat}
                          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                          style={{ ...offsetStyle, zIndex: isDominant ? 35 : 20 }}
                        >
                          <div className="relative flex items-center justify-center">
                            {seatCards.map((item, idx) => {
                              const spread = idx - mid;
                              const stepX = isDominant
                                ? horizontal
                                  ? 28
                                  : 16
                                : horizontal
                                  ? 24
                                  : 14;
                              const stepY = isDominant
                                ? horizontal
                                  ? 2
                                  : 16
                                : horizontal
                                  ? 2
                                  : 14;
                              const baseX = spread * stepX;
                              const baseY = horizontal ? Math.abs(spread) * stepY : spread * stepY;
                              const isSpecialBonhomme =
                                item.card.id === BONUS_CARD_ID || item.card.id === PENALTY_CARD_ID;
                              return (
                                <div
                                  key={`${item.card.id}-${idx}`}
                                  className={`absolute ${
                                    !isDominant && !isSpecialBonhomme ? 'opacity-85' : ''
                                  }`}
                                  style={{
                                    transform: `translate(${Math.round(baseX + item.offsetX)}px, ${Math.round(baseY + item.offsetY)}px) rotate(${item.rotation}deg)`,
                                    zIndex: isSpecialBonhomme ? 20 + idx : idx + 1,
                                  }}
                                >
                                  <div className="animate-card-in">
                                    <PlayingCard
                                      card={item.card}
                                      size={isDominant ? 'trick' : 'claim'}
                                      highlighted={isDominant}
                                      appearance={state.appearance}
                                      isTrump={state.trumpSuit === item.card.suit}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* "Tout manger" button — available even before it's your turn! Mandatory once it IS your turn. */}
              {state.phase === 'playing' && state.canClaimAll && (
                <div className="z-20 flex flex-col items-center gap-2 rounded-3xl bg-white/95 backdrop-blur-md border-2 border-amber-400 px-5 py-4 shadow-2xl text-center">
                  <div className="text-xs font-bold text-amber-900 leading-snug">
                    Vous remportez automatiquement
                    <br />
                    toutes les levées restantes&nbsp;!
                  </div>
                  <button
                    type="button"
                    onClick={() => onSend({ type: 'claim_all' })}
                    className={`inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 to-teal-600 hover:from-amber-400 hover:to-teal-500 text-white font-extrabold px-6 py-3 text-base shadow-lg transition cursor-pointer ${
                      inputMode !== 'pointer' ? 'ring-[3px] ring-amber-300 ring-offset-2' : ''
                    }`}
                  >
                    <Crown className="w-5 h-5" />
                    Tout manger
                    {inputMode !== 'pointer' && (
                      <span className="ml-1 rounded-md bg-white/25 px-1.5 py-0.5 text-[11px] font-extrabold">
                        {inputMode === 'gamepad' ? 'A' : 'Espace'}
                      </span>
                    )}
                  </button>
                </div>
              )}

              {/* Subtle prompt when waiting for 1st card to set trump */}
              {isFirstCardDefiningTrump && state.currentTrick.length === 0 && !isMyTurn && (
                <div className="rounded-2xl bg-white/80 border border-stone-200 px-3.5 py-2 text-xs font-semibold text-stone-600 text-center shadow-xs">
                  En attente de la 1re carte (définit l&apos;atout)...
                </div>
              )}

              {/* BIDDING POPUP (1 to 12 in a 4x3 grid, NO Sans atout option) */}
              {isMyTurn && state.phase === 'bidding' && (
                <div className="z-20 w-full max-w-[270px] sm:max-w-xs rounded-3xl bg-white/95 backdrop-blur-md border border-amber-300 p-4 sm:p-5 shadow-2xl">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-display text-lg sm:text-xl font-bold text-stone-900">
                      Votre mise
                    </h3>
                    {remainingSeconds !== null && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-900 font-mono text-xs font-extrabold px-2.5 py-1">
                        <Clock className="w-3.5 h-3.5" />
                        {formatCountdown(remainingSeconds)}
                      </span>
                    )}
                  </div>

                  <div className="mb-3 text-xs text-stone-600">
                    {state.highestBid
                      ? `Mise actuelle : ${state.highestBid.amount}`
                      : 'Vous parlez en premier'}
                  </div>

                  {/* 4 x 3 Grid for bids 1..12 */}
                  <div className="grid grid-cols-4 gap-2 mb-3">
                    {BID_AMOUNTS.map((amt) => {
                      const allowed = canBidOption(amt);
                      const isFocusedBid =
                        inputMode !== 'pointer' && focusedBidOption === amt && allowed;
                      return (
                        <button
                          key={amt}
                          type="button"
                          disabled={!allowed}
                          onClick={() => {
                            setInputMode('pointer');
                            setFocusedBidOption(null);
                            onSend({ type: 'bid', pass: false, amount: amt, noTrump: false });
                          }}
                          className={`rounded-xl bg-teal-600 hover:bg-teal-500 disabled:bg-stone-100 disabled:text-stone-300 disabled:cursor-not-allowed text-white font-extrabold py-2.5 text-sm shadow-xs transition cursor-pointer ${
                            isFocusedBid
                              ? 'ring-[3px] ring-amber-400 ring-offset-2 scale-[1.06] bg-teal-500'
                              : ''
                          }`}
                        >
                          {amt}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={!canPass}
                    onClick={() => {
                      setInputMode('pointer');
                      setFocusedBidOption(null);
                      onSend({ type: 'bid', pass: true });
                    }}
                    className={`w-full rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-50 disabled:cursor-not-allowed text-stone-700 font-bold py-2.5 text-xs sm:text-sm transition cursor-pointer ${
                      inputMode !== 'pointer' && focusedBidOption === 'pass' && canPass
                        ? 'ring-[3px] ring-amber-400 ring-offset-2 bg-stone-200'
                        : ''
                    }`}
                  >
                    {canPass ? 'Passer' : '1er joueur : mise obligatoire (1 à 12)'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* FIXED BOTTOM SLOT (Turn prompt + Fanned hand + Bottom player badge — scales proportionally with tabletop) */}
          <div
            style={
              state.isSpectator
                ? undefined
                : { height: 'calc(var(--fan-h) + 86px)' }
            }
            className={`${
              state.isSpectator ? 'h-11' : ''
            } shrink-0 flex flex-col items-center justify-end gap-1.5 z-10`}
          >
            {!state.isSpectator && (
              <>
                {/* Fixed-height turn guidance slot */}
                <div className="h-7 flex items-center justify-center">
                  {isMyTurn && state.phase === 'playing' ? (
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-600 text-white px-3.5 py-1 text-xs font-bold shadow-md">
                      {state.canClaimAll ? (
                        <span>À vous ! Appuyez sur « Tout manger »</span>
                      ) : isFirstCardDefiningTrump ? (
                        <span>À vous ! Votre 1re carte définit l&apos;atout</span>
                      ) : state.leadSuit ? (
                        <span className="inline-flex items-center gap-1.5">
                          À vous ! Fournissez
                          <span className="inline-flex items-center gap-1 bg-white/95 px-2 py-0.5 rounded-full" style={{ color: SUIT_COLORS[state.leadSuit].main }}>
                            <SuitEmblem
                              suit={state.leadSuit}
                              appearance={state.appearance}
                              className="w-3.5 h-3.5"
                            />
                            {SUIT_NAMES_FR[state.leadSuit]}
                          </span>
                        </span>
                      ) : (
                        <span>À vous ! Entamez la levée</span>
                      )}
                    </div>
                  ) : preselectedCardId && canPreselectNow ? (
                    <button
                      type="button"
                      onClick={() => setPreselectedCardId(null)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-sky-600 hover:bg-sky-500 text-white px-3 py-1 text-[11px] font-bold shadow-sm transition cursor-pointer"
                    >
                      <span>Carte pré-sélectionnée · Cliquer pour annuler</span>
                      <X className="w-3 h-3" />
                    </button>
                  ) : null}
                </div>

                {/* Proportional fanned hand slot directly ON the tabletop */}
                <div
                  style={{ height: 'calc(var(--fan-h) + 18px)' }}
                  className="flex items-end justify-center pb-1.5 px-2 max-w-full overflow-visible"
                >
                  {visibleHand.map((card, idx) => {
                      const total = visibleHand.length;
                      const mid = (total - 1) / 2;
                      const offset = idx - mid;
                      const angleDeg = offset * (total > 6 ? 3.5 : 4.5);
                      const arcY = Math.round(offset * offset * 1.8);

                      const isLegal = canPlayNow && legalSet.has(card.id);
                      const isPreselectable = canPreselectNow && preselectLegalSet.has(card.id);
                      const isPreselected = isPreselectable && preselectedCardId === card.id;
                      const isForbidden =
                        (canPlayNow && !isLegal) || (canPreselectNow && !isPreselectable);
                      const isInteractive = isLegal || isPreselectable;
                      const isFocused = focusedCardId === card.id;

                      const liftY = isFocused ? arcY - 22 : isPreselected ? arcY - 18 : arcY;
                      const zIdx = isFocused ? 45 : isPreselected ? 35 : idx + 1;

                      return (
                        <div
                          key={card.id}
                          ref={(el) => {
                            if (el) handCardRefs.current.set(card.id, el);
                            else handCardRefs.current.delete(card.id);
                          }}
                          style={{
                            transform: `translateY(${liftY}px) rotate(${angleDeg}deg)`,
                            transformOrigin: 'bottom center',
                            marginLeft: idx === 0 ? 0 : 'var(--fan-overlap)',
                            zIndex: zIdx,
                          }}
                          className={`relative transition-transform duration-150 ${
                            isInteractive && !isPreselected && !isFocused
                              ? 'hover:-translate-y-5 hover:z-40'
                              : ''
                          }`}
                        >
                          {isPreselected ? (
                            <span className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 z-20 rounded-full bg-sky-600 text-white text-[9px] font-extrabold px-1.5 py-0.5 shadow-sm whitespace-nowrap">
                              Prévue
                            </span>
                          ) : isFocused ? (
                            <span
                              className={`pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2 z-20 rounded-full text-white text-[9px] font-extrabold px-1.5 py-0.5 shadow-sm whitespace-nowrap ${
                                isInteractive ? 'bg-amber-500' : 'bg-stone-500/90'
                              }`}
                            >
                              {isInteractive
                                ? inputMode === 'gamepad'
                                  ? 'A'
                                  : 'Espace'
                                : '▼'}
                            </span>
                          ) : null}
                          <PlayingCard
                            card={card}
                            size="fan"
                            playable={isInteractive}
                            disabled={isForbidden}
                            appearance={state.appearance}
                            isTrump={state.trumpSuit === card.suit}
                            className={
                              isFocused
                                ? 'ring-[3px] ring-amber-400 shadow-xl shadow-amber-400/50'
                                : isPreselected
                                  ? 'ring-2 ring-sky-500 shadow-lg shadow-sky-400/40'
                                  : ''
                            }
                            onClick={
                              isLegal
                                ? () => {
                                    setInputMode('pointer');
                                    setFocusedCardId(null);
                                    handlePlayCard(card, angleDeg);
                                  }
                                : isPreselectable
                                  ? () => {
                                      setInputMode('pointer');
                                      setFocusedCardId(null);
                                      setPreselectedCardId((cur) =>
                                        cur === card.id ? null : card.id
                                      );
                                    }
                                  : undefined
                            }
                          />
                        </div>
                      );
                    })}
                </div>
              </>
            )}

            {/* Fixed-height bottom player badge */}
            <div className="h-9 flex items-center justify-center w-full">
              {renderHorizontalPlayerBadge(bottomSeat, true)}
            </div>
          </div>

          {/* FULL-TABLETOP ROUND END OVERLAY (never clipped on mobile or desktop!) */}
          {state.phase === 'round_end' && latestRound && (
            <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-stone-900/20 backdrop-blur-[1px]">
              <div className="w-full max-w-sm max-h-full overflow-y-auto rounded-3xl bg-white/95 backdrop-blur-md border border-teal-300 p-5 shadow-2xl text-center">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-100 text-teal-800 px-3 py-1 text-xs font-bold mb-2">
                  <Sparkles className="w-3.5 h-3.5" />
                  Fin de la manche #{latestRound.roundNumber}
                </div>
                <h3 className="font-display text-2xl font-bold text-stone-900">
                  {isSeatedPlayer
                    ? latestRound.bidderTeam === primaryTeam
                      ? latestRound.bidSucceeded
                        ? 'Mise réussie!'
                        : 'Mise ratée...'
                      : latestRound.bidSucceeded
                        ? 'Ils ont réussi...'
                        : 'Ils ont raté!'
                    : latestRound.bidSucceeded
                      ? 'Mise réussie!'
                      : 'Mise ratée...'}
                </h3>
                <div className="mt-3.5 grid grid-cols-2 gap-3">
                  {(() => {
                    const primaryRoundPts =
                      primaryTeam === 0 ? latestRound.team0RoundPts : latestRound.team1RoundPts;
                    const primaryTotal =
                      primaryTeam === 0 ? latestRound.team0Total : latestRound.team1Total;
                    const otherRoundPts =
                      otherTeam === 0 ? latestRound.team0RoundPts : latestRound.team1RoundPts;
                    const otherTotal =
                      otherTeam === 0 ? latestRound.team0Total : latestRound.team1Total;
                    return (
                      <>
                        <div className="rounded-2xl bg-teal-50 border border-teal-200 p-3">
                          <div className="text-xs text-teal-800 font-bold">{primaryTeamLabel}</div>
                          <div className="text-xl font-extrabold text-stone-900 mt-0.5">
                            {primaryRoundPts >= 0 ? `+${primaryRoundPts}` : primaryRoundPts}
                          </div>
                          <div className="text-xs text-stone-500">
                            Total : {primaryTotal} / {TARGET_SCORE}
                          </div>
                        </div>
                        <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-3">
                          <div className="text-xs text-indigo-800 font-bold">{otherTeamLabel}</div>
                          <div className="text-xl font-extrabold text-stone-900 mt-0.5">
                            {otherRoundPts >= 0 ? `+${otherRoundPts}` : otherRoundPts}
                          </div>
                          <div className="text-xs text-stone-500">
                            Total : {otherTotal} / {TARGET_SCORE}
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>
                <div className="mt-4 flex flex-col items-center gap-2.5">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-bold text-amber-900">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    Prochaine manche dans{' '}
                    <span className="font-mono">{remainingSeconds ?? 30}s</span>
                  </div>

                  {!state.isSpectator && (
                    <button
                      type="button"
                      disabled={amIReadyForNextRound}
                      onClick={() => onSend({ type: 'ready_next_round' })}
                      className="w-full rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:bg-teal-100 disabled:text-teal-800 disabled:cursor-default text-white font-extrabold py-3 px-4 text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {amIReadyForNextRound ? (
                        <>
                          <Check className="w-4 h-4" />
                          {`Prêt ! En attente (${readyHumanCount}/${humanSeats.length})`}
                        </>
                      ) : (
                        <>
                          Manche suivante
                          {humanSeats.length > 1 && (
                            <span className="text-xs font-semibold opacity-85">
                              ({readyHumanCount}/{humanSeats.length} prêts)
                            </span>
                          )}
                          {inputMode !== 'pointer' && (
                            <span className="ml-1 rounded-md bg-white/20 px-1.5 py-0.5 text-[11px] font-extrabold">
                              {inputMode === 'gamepad' ? 'A' : 'Espace'}
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* FULL-TABLETOP GAME OVER MODAL (reveals real names + Elo deltas cleanly!) */}
          {state.phase === 'game_over' && state.winningTeam !== null && (
            <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-stone-900/25 backdrop-blur-[1px]">
              <div className="w-full max-w-sm max-h-full overflow-y-auto rounded-3xl bg-white/95 backdrop-blur-md border border-amber-300 p-5 sm:p-6 shadow-2xl text-center">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-600 mb-2.5">
                  <Trophy className="w-7 h-7" />
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
                  {isSeatedPlayer
                    ? state.winningTeam === primaryTeam
                      ? 'Victoire de ton équipe\u00A0!'
                      : "Victoire de l'autre équipe\u00A0!"
                    : `Victoire de l'Équipe ${state.winningTeam === 0 ? 'A' : 'B'}\u00A0!`}
                </h2>
                {state.forfeitTeam !== null && (
                  <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-800 px-3 py-0.5 text-xs font-bold">
                    Forfait après{' '}
                    {state.mode === 'competitive'
                      ? state.seats.filter((s) => s.occupied && !s.isBot).length === 1
                        ? '120 min'
                        : '10 min'
                      : '60 s'}{' '}
                    d&apos;inactivité
                  </div>
                )}
                <p className="text-sm text-stone-600 mt-1">
                  {state.seats
                    .filter((s) => s.team === state.winningTeam)
                    .map((s) => s.username)
                    .join(' & ')}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div
                    className={`rounded-2xl p-3 border ${
                      state.winningTeam === primaryTeam
                        ? 'bg-teal-50 border-teal-400'
                        : 'bg-stone-50 border-stone-200'
                    }`}
                  >
                    <div className="text-xs text-teal-800 font-bold flex items-center justify-center gap-1">
                      {state.winningTeam === primaryTeam && (
                        <Crown className="w-3.5 h-3.5 text-amber-500" />
                      )}
                      {primaryTeamLabel}
                    </div>
                    <div className="text-3xl font-extrabold text-stone-900 mt-1">
                      {state.scores[primaryTeam]}
                    </div>
                  </div>
                  <div
                    className={`rounded-2xl p-3 border ${
                      state.winningTeam === otherTeam
                        ? 'bg-indigo-50 border-indigo-400'
                        : 'bg-stone-50 border-stone-200'
                    }`}
                  >
                    <div className="text-xs text-indigo-800 font-bold flex items-center justify-center gap-1">
                      {state.winningTeam === otherTeam && (
                        <Crown className="w-3.5 h-3.5 text-amber-500" />
                      )}
                      {otherTeamLabel}
                    </div>
                    <div className="text-3xl font-extrabold text-stone-900 mt-1">
                      {state.scores[otherTeam]}
                    </div>
                  </div>
                </div>

                {/* Current player's new rank + promotion / demotion banner */}
                {(() => {
                  const myEloChange =
                    state.mySeat !== null
                      ? state.eloChanges?.find((c) => c.seat === state.mySeat) ?? null
                      : null;
                  const mySeatElo =
                    state.mySeat !== null ? state.seats[state.mySeat]?.elo ?? null : null;
                  const currentElo = myEloChange?.eloAfter ?? mySeatElo;
                  if (currentElo === null) return null;

                  const rankChange = myEloChange
                    ? getRankChange(myEloChange.eloBefore, myEloChange.eloAfter)
                    : null;
                  const currentRank = rankChange ? rankChange.after : getRankForElo(currentElo);
                  const nextProg = getNextRankProgress(currentElo);

                  return (
                    <div
                      className={`mt-4 rounded-2xl border p-3.5 text-left ${
                        rankChange?.direction === 'up'
                          ? 'bg-emerald-50/90 border-emerald-300'
                          : rankChange?.direction === 'down'
                            ? 'bg-rose-50/90 border-rose-300'
                            : 'bg-stone-50 border-stone-200'
                      }`}
                    >
                      {rankChange?.direction === 'up' && (
                        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-600 text-white px-2.5 py-0.5 text-[11px] font-extrabold">
                          <TrendingUp className="w-3.5 h-3.5" />
                          Promotion ! {rankChange.before.name} → {rankChange.after.name}
                        </div>
                      )}
                      {rankChange?.direction === 'down' && (
                        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-rose-600 text-white px-2.5 py-0.5 text-[11px] font-extrabold">
                          <TrendingDown className="w-3.5 h-3.5" />
                          Rétrogradation : {rankChange.before.name} → {rankChange.after.name}
                        </div>
                      )}
                      <div className="flex items-center gap-3">
                        <RankIcon rank={currentRank} className="w-11 h-11 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                            Ton rang
                          </div>
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className={`font-display text-xl font-bold ${currentRank.textClass}`}>
                              {currentRank.name}
                            </span>
                            <span className="font-mono text-xs font-extrabold text-stone-700">
                              {currentElo} Elo
                            </span>
                            {myEloChange && (
                              <span
                                className={`font-mono text-xs font-extrabold ${
                                  myEloChange.delta >= 0 ? 'text-teal-700' : 'text-rose-600'
                                }`}
                              >
                                ({myEloChange.delta >= 0 ? `+${myEloChange.delta}` : myEloChange.delta})
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-stone-500 mt-0.5">
                            {nextProg.next
                              ? `Encore ${nextProg.pointsToNext} pts pour ${nextProg.next.name}`
                              : 'Rang maximal atteint !'}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Newly unlocked quests for the viewer */}
                {(() => {
                  const myNewQuests =
                    state.mySeat !== null
                      ? (state.newlyUnlockedQuests ?? []).filter((q) => q.seat === state.mySeat)
                      : [];
                  if (myNewQuests.length === 0) return null;
                  return (
                    <div className="mt-3 rounded-2xl bg-emerald-50/90 border border-emerald-300 p-3 text-left">
                      <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-800 mb-2 flex items-center gap-1.5">
                        <Target className="w-3.5 h-3.5 text-emerald-600" />
                        {myNewQuests.length > 1
                          ? `${myNewQuests.length} nouvelles quêtes débloquées !`
                          : 'Nouvelle quête débloquée !'}
                      </div>
                      <div className="space-y-1.5">
                        {myNewQuests.map((q) => (
                          <div
                            key={q.questId}
                            className="rounded-xl bg-white/90 border border-emerald-200 px-2.5 py-1.5"
                          >
                            <div className="text-xs font-extrabold text-stone-900">{q.title}</div>
                            <div className="text-[11px] text-stone-500">{q.description}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {state.eloChanges && state.eloChanges.length > 0 && (
                  <div className="mt-3 rounded-2xl bg-stone-50 border border-stone-200 p-3 text-left">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500 mb-2">
                      Ajustement Elo &amp; rangs
                    </div>
                    <div className="space-y-1.5 text-xs">
                      {state.eloChanges.map((c) => {
                        const rc = getRankChange(c.eloBefore, c.eloAfter);
                        return (
                          <div key={c.seat} className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-stone-800 truncate inline-flex items-center gap-1.5 min-w-0">
                              <RankIcon rank={rc.after} className="w-4 h-4 shrink-0" />
                              <span className="truncate">{c.entityName}</span>
                              {rc.direction === 'up' && (
                                <span
                                  title={`Promu : ${rc.before.name} → ${rc.after.name}`}
                                  className="inline-flex items-center gap-0.5 rounded bg-emerald-100 text-emerald-800 px-1 py-0.5 text-[10px] font-extrabold shrink-0"
                                >
                                  ↑ {rc.after.name}
                                </span>
                              )}
                              {rc.direction === 'down' && (
                                <span
                                  title={`Rétrogradé : ${rc.before.name} → ${rc.after.name}`}
                                  className="inline-flex items-center gap-0.5 rounded bg-rose-100 text-rose-700 px-1 py-0.5 text-[10px] font-extrabold shrink-0"
                                >
                                  ↓ {rc.after.name}
                                </span>
                              )}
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

                <button
                  type="button"
                  onClick={onLeavePage}
                  className={`mt-4 w-full rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-extrabold py-3 transition cursor-pointer inline-flex items-center justify-center gap-2 ${
                    inputMode !== 'pointer' ? 'ring-[3px] ring-amber-400 ring-offset-2' : ''
                  }`}
                >
                  Retour à l&apos;accueil
                  {inputMode !== 'pointer' && (
                    <span className="rounded-md bg-white/20 px-1.5 py-0.5 text-[11px] font-extrabold">
                      {inputMode === 'gamepad' ? 'A' : 'Espace'}
                    </span>
                  )}
                </button>
              </div>
            </div>
          )}
          </div>

          {/* Emoji Reaction Bar directly beneath the game table (no white background) */}
          {!state.isSpectator && (
            <div className="flex items-center justify-center gap-1 sm:gap-2 px-1 py-1">
              {GAME_EMOJIS.map((item) => (
                <button
                  key={item.emoji}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  onClick={() => onSend({ type: 'send_emoji', emoji: item.emoji })}
                  className="w-9 h-9 sm:w-11 sm:h-11 rounded-full hover:bg-stone-900/5 active:scale-90 flex items-center justify-center text-2xl sm:text-[26px] transition cursor-pointer select-none"
                >
                  {item.emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Desktop Right Sidebar with Tabs: Pointages | Levées */}
        <aside className="hidden lg:flex flex-col rounded-3xl bg-white/95 border border-stone-200 p-4 h-fit max-h-[calc(100vh-5.5rem)] sticky top-18 shadow-lg shadow-stone-300/20">
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-stone-100 p-1 mb-4 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarTab('scores')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                sidebarTab === 'scores'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <ListOrdered className="w-3.5 h-3.5" />
              Pointages
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('tricks')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                sidebarTab === 'tricks'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Levées ({state.tricksHistory?.length ?? 0})
            </button>
          </div>

          <div className="overflow-y-auto pr-0.5">
            {sidebarTab === 'scores' ? renderScoresTabContent() : renderTricksHistoryContent()}
          </div>
        </aside>
      </div>

      {/* Mobile Drawer for Scores & Trick History */}
      {mobileDrawerTab !== null && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end bg-stone-900/40 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-[#fffdf9] border-l border-stone-200 p-5 flex flex-col h-full shadow-2xl">
            <div className="flex items-center justify-between mb-3 shrink-0">
              <h2 className="font-display text-xl font-bold text-stone-900">
                {mobileDrawerTab === 'scores' ? 'Pointages & Rondes' : 'Historique des levées'}
              </h2>
              <button
                type="button"
                onClick={() => setMobileDrawerTab(null)}
                className="rounded-xl p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-stone-100 p-1 mb-4 shrink-0">
              <button
                type="button"
                onClick={() => setMobileDrawerTab('scores')}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                  mobileDrawerTab === 'scores'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-stone-500'
                }`}
              >
                <ListOrdered className="w-3.5 h-3.5" />
                Pointages
              </button>
              <button
                type="button"
                onClick={() => setMobileDrawerTab('tricks')}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                  mobileDrawerTab === 'tricks'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-stone-500'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Levées ({state.tricksHistory?.length ?? 0})
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              {mobileDrawerTab === 'scores'
                ? renderScoresTabContent()
                : renderTricksHistoryContent()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
