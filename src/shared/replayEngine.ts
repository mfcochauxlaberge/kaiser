import {
  BONUS_CARD_ID,
  type BidEntry,
  type Card,
  type ClaimedPileCard,
  type CompletedTrick,
  formatCardLabelFr,
  type GameReplayData,
  PENALTY_CARD_ID,
  type Rank,
  type RoundSummary,
  type SeatIndex,
  type Suit,
  SUIT_NAMES_FR,
  type TeamIndex,
  type TrickCard,
} from './types';

export type ReplayFrameKind =
  | 'deal'
  | 'bid'
  | 'card'
  | 'trick_end'
  | 'claim_all'
  | 'round_end'
  | 'game_over';

export interface ReplayFrame {
  index: number;
  kind: ReplayFrameKind;
  roundNumber: number;
  dealerSeat: SeatIndex;
  activeSeat: SeatIndex | null;
  hands: [Card[], Card[], Card[], Card[]];
  bids: BidEntry[];
  highestBid: { seat: SeatIndex; amount: number; noTrump: boolean } | null;
  trumpSuit: Suit | null;
  trickNumber: number;
  currentTrick: TrickCard[];
  trickWinnerSeat: SeatIndex | null;
  claimedBySeat: SeatIndex | null;
  claimedPile: ClaimedPileCard[];
  tricksWon: [number, number];
  capturedFiveHeartsTeam: TeamIndex | null;
  capturedThreeSpadesTeam: TeamIndex | null;
  scores: [number, number];
  roundsHistory: RoundSummary[];
  tricksHistory: CompletedTrick[];
  roundSummary: RoundSummary | null;
  actionText: string;
  /** Relative autoplay dwell multiplier (1.0 = normal move, 1.5–2.0 = trick/round pause) */
  dwellMultiplier: number;
}

export interface ReplayTimeline {
  frames: ReplayFrame[];
  roundStarts: Array<{ roundNumber: number; frameIndex: number }>;
  hasCardMoves: boolean;
}

const RANK_POWER: Record<Rank, number> = {
  '7': 7,
  '6': 6,
  '5': 5,
  '4': 4,
  '3': 3,
  '2': 2,
  '1': 1,
  '0': 0,
};

function evaluateTrickWinner(cards: TrickCard[], trumpSuit: Suit | null): SeatIndex {
  if (cards.length === 0) return 0;
  const leadSuit = cards[0].card.suit;
  let best = cards[0];
  for (let i = 1; i < cards.length; i++) {
    const cur = cards[i];
    const bestIsTrump = trumpSuit !== null && best.card.suit === trumpSuit;
    const curIsTrump = trumpSuit !== null && cur.card.suit === trumpSuit;
    if (curIsTrump && !bestIsTrump) {
      best = cur;
    } else if (curIsTrump === bestIsTrump && cur.card.suit === best.card.suit) {
      if (RANK_POWER[cur.card.rank] > RANK_POWER[best.card.rank]) {
        best = cur;
      }
    }
  }
  if (!trumpSuit && best.card.suit !== leadSuit) {
    return cards[0].seat;
  }
  return best.seat;
}

function cloneHands(hands: [Card[], Card[], Card[], Card[]]): [Card[], Card[], Card[], Card[]] {
  return [[...hands[0]], [...hands[1]], [...hands[2]], [...hands[3]]];
}

export function buildReplayTimeline(replay: GameReplayData): ReplayTimeline {
  const frames: ReplayFrame[] = [];
  const roundStarts: Array<{ roundNumber: number; frameIndex: number }> = [];
  let hasCardMoves = false;

  const seatName = (seat: SeatIndex): string =>
    replay.seats[seat]?.username ?? `Siège ${seat + 1}`;

  let runningScores: [number, number] = [0, 0];
  const runningRoundsHistory: RoundSummary[] = [];
  const runningTricksHistory: CompletedTrick[] = [];

  for (const round of replay.rounds) {
    roundStarts.push({ roundNumber: round.roundNumber, frameIndex: frames.length });

    const hands: [Card[], Card[], Card[], Card[]] = cloneHands(round.initialHands);
    const bids: BidEntry[] = [];
    let highestBid: { seat: SeatIndex; amount: number; noTrump: boolean } | null = null;
    let trumpSuit: Suit | null = null;
    let currentTrick: TrickCard[] = [];
    let trickNumber = 1;
    const tricksWon: [number, number] = [0, 0];
    let capturedFiveHeartsTeam: TeamIndex | null = null;
    let capturedThreeSpadesTeam: TeamIndex | null = null;

    // 1. Deal frame
    frames.push({
      index: frames.length,
      kind: 'deal',
      roundNumber: round.roundNumber,
      dealerSeat: round.dealerSeat,
      activeSeat: round.dealerSeat,
      hands: cloneHands(hands),
      bids: [],
      highestBid: null,
      trumpSuit: null,
      trickNumber: 0,
      currentTrick: [],
      trickWinnerSeat: null,
      claimedBySeat: null,
      claimedPile: [],
      tricksWon: [0, 0],
      capturedFiveHeartsTeam: null,
      capturedThreeSpadesTeam: null,
      scores: [...runningScores] as [number, number],
      roundsHistory: [...runningRoundsHistory],
      tricksHistory: [...runningTricksHistory],
      roundSummary: null,
      actionText: `Ronde ${round.roundNumber} — Distribution (${seatName(round.dealerSeat)} donne)`,
      dwellMultiplier: 1.2,
    });

    // 2. Bid frames
    for (let bIdx = 0; bIdx < round.bids.length; bIdx++) {
      const b = round.bids[bIdx];
      bids.push({
        seat: b.seat,
        pass: b.pass,
        amount: b.pass ? 0 : b.amount,
        noTrump: b.pass ? false : b.noTrump,
      });
      if (!b.pass) {
        highestBid = { seat: b.seat, amount: b.amount, noTrump: b.noTrump };
      }
      const isFinalBid = bIdx === round.bids.length - 1;
      if (isFinalBid && round.highestBid) {
        highestBid = { ...round.highestBid };
      }
      const bidDesc = b.pass
        ? `${seatName(b.seat)} passe`
        : `${seatName(b.seat)} mise ${b.amount}${b.noTrump ? ' sans atout' : ''}`;
      const suffix =
        isFinalBid && highestBid
          ? ` — ${seatName(highestBid.seat)} remporte la mise à ${highestBid.amount}`
          : '';

      frames.push({
        index: frames.length,
        kind: 'bid',
        roundNumber: round.roundNumber,
        dealerSeat: round.dealerSeat,
        activeSeat: b.seat,
        hands: cloneHands(hands),
        bids: [...bids],
        highestBid: highestBid ? { ...highestBid } : null,
        trumpSuit: round.plays.length === 0 ? round.trumpSuit : null,
        trickNumber: 0,
        currentTrick: [],
        trickWinnerSeat: null,
        claimedBySeat: null,
        claimedPile: [],
        tricksWon: [0, 0],
        capturedFiveHeartsTeam: null,
        capturedThreeSpadesTeam: null,
        scores: [...runningScores] as [number, number],
        roundsHistory: [...runningRoundsHistory],
        tricksHistory: [...runningTricksHistory],
        roundSummary: null,
        actionText: `${b.autoPlayed ? '⏱️ ' : ''}${bidDesc}${suffix}`,
        dwellMultiplier: isFinalBid ? 1.35 : 0.9,
      });
    }

    // 3. Card plays & claim_all frames
    for (const play of round.plays) {
      hasCardMoves = true;
      if (play.kind === 'claim_all') {
        const claimTeam = (play.seat % 2) as TeamIndex;
        tricksWon[claimTeam] += play.remainingTricks;
        for (const item of play.claimedPile) {
          if (item.card.id === BONUS_CARD_ID) capturedFiveHeartsTeam = claimTeam;
          if (item.card.id === PENALTY_CARD_ID) capturedThreeSpadesTeam = claimTeam;
        }
        runningTricksHistory.push({
          roundNumber: round.roundNumber,
          trickNumber,
          cards: play.claimedPile.map((c) => ({ seat: c.seat, card: c.card })),
          winnerSeat: play.seat,
          winnerName: seatName(play.seat),
          winnerTeam: claimTeam,
          isClaimAll: true,
          claimedTricksCount: play.remainingTricks,
        });
        currentTrick = [];
        hands[0] = [];
        hands[1] = [];
        hands[2] = [];
        hands[3] = [];

        frames.push({
          index: frames.length,
          kind: 'claim_all',
          roundNumber: round.roundNumber,
          dealerSeat: round.dealerSeat,
          activeSeat: play.seat,
          hands: cloneHands(hands),
          bids: [...bids],
          highestBid: highestBid ? { ...highestBid } : null,
          trumpSuit,
          trickNumber,
          currentTrick: [],
          trickWinnerSeat: play.seat,
          claimedBySeat: play.seat,
          claimedPile: [...play.claimedPile],
          tricksWon: [...tricksWon] as [number, number],
          capturedFiveHeartsTeam,
          capturedThreeSpadesTeam,
          scores: [...runningScores] as [number, number],
          roundsHistory: [...runningRoundsHistory],
          tricksHistory: [...runningTricksHistory],
          roundSummary: null,
          actionText: `${seatName(play.seat)} mange tout ! (+${play.remainingTricks} levées)`,
          dwellMultiplier: 2.0,
        });
        continue;
      }

      // Normal card play
      if (currentTrick.length === 4) {
        currentTrick = [];
        trickNumber += 1;
      }

      const seatHand = hands[play.seat];
      const cardIdx = seatHand.findIndex((c) => c.id === play.card.id);
      if (cardIdx !== -1) {
        seatHand.splice(cardIdx, 1);
      }

      let definedTrump = false;
      if (trickNumber === 1 && currentTrick.length === 0 && trumpSuit === null) {
        trumpSuit = play.card.suit;
        definedTrump = true;
      }

      currentTrick.push({ seat: play.seat, card: play.card });
      const cardLabel = formatCardLabelFr(play.card, replay.appearance);

      if (currentTrick.length < 4) {
        frames.push({
          index: frames.length,
          kind: 'card',
          roundNumber: round.roundNumber,
          dealerSeat: round.dealerSeat,
          activeSeat: play.seat,
          hands: cloneHands(hands),
          bids: [...bids],
          highestBid: highestBid ? { ...highestBid } : null,
          trumpSuit,
          trickNumber,
          currentTrick: [...currentTrick],
          trickWinnerSeat: null,
          claimedBySeat: null,
          claimedPile: [],
          tricksWon: [...tricksWon] as [number, number],
          capturedFiveHeartsTeam,
          capturedThreeSpadesTeam,
          scores: [...runningScores] as [number, number],
          roundsHistory: [...runningRoundsHistory],
          tricksHistory: [...runningTricksHistory],
          roundSummary: null,
          actionText: definedTrump
            ? `${play.autoPlayed ? '⏱️ ' : ''}${seatName(play.seat)} joue ${cardLabel} — Atout ${SUIT_NAMES_FR[play.card.suit]} !`
            : `${play.autoPlayed ? '⏱️ ' : ''}${seatName(play.seat)} joue ${cardLabel}`,
          dwellMultiplier: 1.0,
        });
      } else {
        // 4th card completes the trick!
        const winnerSeat = evaluateTrickWinner(currentTrick, trumpSuit);
        const winnerTeam = (winnerSeat % 2) as TeamIndex;
        tricksWon[winnerTeam] += 1;
        if (currentTrick.some((t) => t.card.id === BONUS_CARD_ID)) {
          capturedFiveHeartsTeam = winnerTeam;
        }
        if (currentTrick.some((t) => t.card.id === PENALTY_CARD_ID)) {
          capturedThreeSpadesTeam = winnerTeam;
        }
        runningTricksHistory.push({
          roundNumber: round.roundNumber,
          trickNumber,
          cards: [...currentTrick],
          winnerSeat,
          winnerName: seatName(winnerSeat),
          winnerTeam,
        });

        frames.push({
          index: frames.length,
          kind: 'trick_end',
          roundNumber: round.roundNumber,
          dealerSeat: round.dealerSeat,
          activeSeat: play.seat,
          hands: cloneHands(hands),
          bids: [...bids],
          highestBid: highestBid ? { ...highestBid } : null,
          trumpSuit,
          trickNumber,
          currentTrick: [...currentTrick],
          trickWinnerSeat: winnerSeat,
          claimedBySeat: null,
          claimedPile: [],
          tricksWon: [...tricksWon] as [number, number],
          capturedFiveHeartsTeam,
          capturedThreeSpadesTeam,
          scores: [...runningScores] as [number, number],
          roundsHistory: [...runningRoundsHistory],
          tricksHistory: [...runningTricksHistory],
          roundSummary: null,
          actionText: `${seatName(play.seat)} joue ${cardLabel} — ${seatName(winnerSeat)} gagne la levée #${trickNumber}`,
          dwellMultiplier: 1.55,
        });
      }
    }

    // 4. Round summary frame
    if (round.summary) {
      runningScores = [round.summary.team0Total, round.summary.team1Total];
      runningRoundsHistory.push(round.summary);
      const bidderName = seatName(round.summary.bidderSeat);
      const statusTxt = round.summary.bidSucceeded
        ? `${bidderName} réussit sa mise (${round.summary.bidAmount})`
        : `${bidderName} rate sa mise (${round.summary.bidAmount})`;

      frames.push({
        index: frames.length,
        kind: 'round_end',
        roundNumber: round.roundNumber,
        dealerSeat: round.dealerSeat,
        activeSeat: round.summary.bidderSeat,
        hands: [[], [], [], []],
        bids: [...bids],
        highestBid: highestBid ? { ...highestBid } : null,
        trumpSuit: round.summary.trumpSuit,
        trickNumber: 8,
        currentTrick: [],
        trickWinnerSeat: null,
        claimedBySeat: null,
        claimedPile: [],
        tricksWon: [round.summary.team0Tricks, round.summary.team1Tricks],
        capturedFiveHeartsTeam: round.summary.fiveHeartsTeam,
        capturedThreeSpadesTeam: round.summary.threeSpadesTeam,
        scores: [...runningScores] as [number, number],
        roundsHistory: [...runningRoundsHistory],
        tricksHistory: [...runningTricksHistory],
        roundSummary: round.summary,
        actionText: `Fin de la ronde ${round.roundNumber} — ${statusTxt} (${round.summary.team0Total} à ${round.summary.team1Total})`,
        dwellMultiplier: 2.0,
      });
    }
  }

  // 5. Final Game Over frame
  const lastRound = replay.rounds[replay.rounds.length - 1];
  const team0Names = [seatName(0), seatName(2)].join(' & ');
  const team1Names = [seatName(1), seatName(3)].join(' & ');
  const winnerText =
    replay.winningTeam === 0
      ? `${team0Names} remportent la partie (${replay.finalScores[0]} à ${replay.finalScores[1]}) !`
      : replay.winningTeam === 1
        ? `${team1Names} remportent la partie (${replay.finalScores[1]} à ${replay.finalScores[0]}) !`
        : `Partie terminée (${replay.finalScores[0]} à ${replay.finalScores[1]})`;

  frames.push({
    index: frames.length,
    kind: 'game_over',
    roundNumber: lastRound?.roundNumber ?? 0,
    dealerSeat: lastRound?.dealerSeat ?? 0,
    activeSeat: null,
    hands: [[], [], [], []],
    bids: [],
    highestBid: lastRound?.highestBid ?? null,
    trumpSuit: lastRound?.trumpSuit ?? null,
    trickNumber: 8,
    currentTrick: [],
    trickWinnerSeat: null,
    claimedBySeat: null,
    claimedPile: [],
    tricksWon: lastRound?.summary
      ? [lastRound.summary.team0Tricks, lastRound.summary.team1Tricks]
      : [0, 0],
    capturedFiveHeartsTeam: lastRound?.summary?.fiveHeartsTeam ?? null,
    capturedThreeSpadesTeam: lastRound?.summary?.threeSpadesTeam ?? null,
    scores: [...replay.finalScores] as [number, number],
    roundsHistory: [...runningRoundsHistory],
    tricksHistory: [...runningTricksHistory],
    roundSummary: lastRound?.summary ?? null,
    actionText: replay.forfeitTeam !== null ? `⏱️ Forfait — ${winnerText}` : `🏆 ${winnerText}`,
    dwellMultiplier: 1.0,
  });

  return { frames, roundStarts, hasCardMoves };
}
