import type { Card, SeatIndex, Suit, TrickCard } from '../shared/types';
import { evaluateTrickWinner, getLegalCardIds, RANK_POWER } from './kaiser';

export interface ClaimAllPublicInput {
  hands: [Card[], Card[], Card[], Card[]];
  currentTrick: TrickCard[];
  turnSeat: SeatIndex;
  trumpSuit: Suit | null;
  seat: SeatIndex;
}

/**
 * Checks whether player `S` (leading with `currentTrick.length === 0`, `trumpSuit = T`)
 * is mathematically FORCED to win all `k = myHand.length` remaining tricks across:
 *   - EVERY possible distribution of the unseen cards `unseen` (`|unseen| = 3k`) among
 *     the 3 other players (hands of size `k` each), AND
 *   - EVERY legal play order by `S` and by the 3 other players.
 *
 * Necessary & sufficient characterization:
 * 1. Suit-rank dominance: for every suit A in `myHand` (including trump T),
 *    min_rank(myHand, A) > max_rank(unseen, A).
 * 2. Trump-ruff immunity: if `unseen` contains at least one trump (`u_T > 0`), then for
 *    every non-trump suit A != T present in `myHand` (count `m_A`), every player who
 *    could hold a trump in ANY deal of `unseen` must be forced by Pigeonhole to hold at
 *    least `m_A` cards of suit A: `u_A - 2k >= m_A` (equivalently `u_A >= 2k + m_A`).
 */
function isGuaranteedSweepWhenLeading(
  myHand: Card[],
  unseen: Card[],
  trumpSuit: Suit
): boolean {
  const k = myHand.length;
  if (k === 0) return true;

  const mySuitCount: Record<Suit, number> = { FR: 0, RU: 0, DE: 0, EN: 0 };
  const mySuitMinRank: Record<Suit, number> = { FR: 99, RU: 99, DE: 99, EN: 99 };
  for (const c of myHand) {
    mySuitCount[c.suit]++;
    const p = RANK_POWER[c.rank];
    if (p < mySuitMinRank[c.suit]) mySuitMinRank[c.suit] = p;
  }

  const unseenSuitCount: Record<Suit, number> = { FR: 0, RU: 0, DE: 0, EN: 0 };
  const unseenSuitMaxRank: Record<Suit, number> = { FR: -1, RU: -1, DE: -1, EN: -1 };
  for (const c of unseen) {
    unseenSuitCount[c.suit]++;
    const p = RANK_POWER[c.rank];
    if (p > unseenSuitMaxRank[c.suit]) unseenSuitMaxRank[c.suit] = p;
  }

  const unseenTrumps = unseenSuitCount[trumpSuit];
  const suits: Suit[] = ['FR', 'RU', 'DE', 'EN'];

  for (const suit of suits) {
    const m = mySuitCount[suit];
    if (m === 0) continue;

    // 1. Every card S holds in `suit` must beat every unseen card in `suit`
    if (unseenSuitMaxRank[suit] > mySuitMinRank[suit]) {
      return false;
    }

    // 2. If any unseen trump exists, no player holding a trump may be able to run out of `suit`
    if (suit !== trumpSuit && unseenTrumps > 0) {
      if (unseenSuitCount[suit] < 2 * k + m) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Checks whether player `seat` is guaranteed to win `currentTrick` (length >= 1) AND all
 * subsequent tricks when playing a specific `playedCard` (either already in `currentTrick`
 * or one of `seat`'s legal cards), across EVERY valid distribution of `unseen` among the
 * 3 other players (with `alreadyPlayedOthers` holding `kAfter` cards and
 * `remainingOthers` holding `kAfter + 1` cards) and EVERY legal play sequence.
 */
function isGuaranteedSweepForCardOnTrick(params: {
  remainingMyHand: Card[];
  playedCard: Card;
  seat: SeatIndex;
  trickWithMyCard: TrickCard[];
  unseen: Card[];
  remainingOthersCount: number; // r in [0..3]
  trumpSuit: Suit;
}): boolean {
  const {
    remainingMyHand,
    playedCard,
    seat,
    trickWithMyCard,
    unseen,
    remainingOthersCount: r,
    trumpSuit,
  } = params;

  const leadSuit = trickWithMyCard[0].card.suit;
  const kAfter = remainingMyHand.length;
  const a = 3 - r; // other players who already played in currentTrick

  // Step 1A: `playedCard` must currently beat all cards already on the table
  if (evaluateTrickWinner(trickWithMyCard, trumpSuit) !== seat) {
    return false;
  }

  const unseenSuitCount: Record<Suit, number> = { FR: 0, RU: 0, DE: 0, EN: 0 };
  const unseenSuitMaxRank: Record<Suit, number> = { FR: -1, RU: -1, DE: -1, EN: -1 };
  for (const c of unseen) {
    unseenSuitCount[c.suit]++;
    const p = RANK_POWER[c.rank];
    if (p > unseenSuitMaxRank[c.suit]) unseenSuitMaxRank[c.suit] = p;
  }

  const uL = unseenSuitCount[leadSuit];
  const uT = unseenSuitCount[trumpSuit];
  const playedPower = RANK_POWER[playedCard.rank];

  // Step 1B: None of the `r` remaining other players may be able to beat `playedCard` on this trick
  if (r > 0) {
    // Can a remaining player (hand size kAfter + 1) be void in `leadSuit`?
    // Pigeonhole: there are `|unseen| - uL` non-lead cards in `unseen`.
    // A remaining player can hold 0 lead cards iff `|unseen| - uL >= kAfter + 1`
    // (equivalently `uL < 2 * kAfter + r`).
    const remainingPlayerCanBeVoidInLead = uL < 2 * kAfter + r;

    if (playedCard.suit === trumpSuit) {
      const hasHigherUnseenTrump = unseenSuitMaxRank[trumpSuit] > playedPower;
      if (hasHigherUnseenTrump) {
        // If lead is trump, a remaining player holding that higher trump can play it.
        // If lead is not trump, a remaining player holding it can play it iff they can be void in leadSuit.
        if (leadSuit === trumpSuit || remainingPlayerCanBeVoidInLead) {
          return false;
        }
      }
    } else if (playedCard.suit === leadSuit) {
      // Any higher card of leadSuit in unseen can be held and played by a remaining player
      if (unseenSuitMaxRank[leadSuit] > playedPower) {
        return false;
      }
      // Any unseen trump can ruff iff a remaining player can hold a trump AND be void in leadSuit
      if (uT > 0 && remainingPlayerCanBeVoidInLead) {
        return false;
      }
    } else {
      // An off-suit non-trump discard can never win a trick
      return false;
    }
  }

  // Step 2: After this trick finishes, `seat` leads the remaining `kAfter` tricks with `remainingMyHand`.
  if (kAfter === 0) {
    return true;
  }

  const mySuitCount: Record<Suit, number> = { FR: 0, RU: 0, DE: 0, EN: 0 };
  const mySuitMinRank: Record<Suit, number> = { FR: 99, RU: 99, DE: 99, EN: 99 };
  for (const c of remainingMyHand) {
    mySuitCount[c.suit]++;
    const p = RANK_POWER[c.rank];
    if (p < mySuitMinRank[c.suit]) mySuitMinRank[c.suit] = p;
  }

  // Can at least one unseen trump survive currentTrick into the remaining `3 * kAfter` unseen cards?
  // Only impossible when uT === 0, OR when ALL 3 others have yet to play on a trump lead and uT === 1
  // (forcing whoever holds that single trump to spend it right now).
  const trumpCanSurvive = uT > 0 && !(leadSuit === trumpSuit && r === 3 && uT === 1);

  // Minimum number of the `r` remaining players who are forced to hold & play a card of `leadSuit`
  // on currentTrick (since at most `a * kAfter` lead cards can hide in already-played hands).
  const forcedLeadInRemaining = Math.max(0, uL - a * kAfter);
  const minLeadPlayersInRemaining =
    forcedLeadInRemaining > 0 ? Math.ceil(forcedLeadInRemaining / (kAfter + 1)) : 0;

  const suits: Suit[] = ['FR', 'RU', 'DE', 'EN'];
  for (const suit of suits) {
    const m = mySuitCount[suit];
    if (m === 0) continue;

    // 2A. Suit-rank dominance against every card in `unseen` that could survive currentTrick
    if (unseenSuitMaxRank[suit] > mySuitMinRank[suit]) {
      // A higher card of `suit` is guaranteed to be flushed out on currentTrick iff
      // `suit === leadSuit`, all 3 other players still have to play (`r === 3`), and it is
      // the ONLY card of `leadSuit` in `unseen` (`uL === 1`).
      const flushedOnCurrentTrick = suit === leadSuit && r === 3 && uL === 1;
      if (!flushedOnCurrentTrick) {
        return false;
      }
    }

    // 2B. Trump-ruff immunity after currentTrick
    if (suit !== trumpSuit && trumpCanSurvive) {
      // How many cards of `suit` can the `r` remaining players drop on currentTrick?
      // - If `suit === leadSuit`, up to `r` of them can follow `leadSuit`.
      // - Otherwise, only players NOT forced to follow `leadSuit` can discard `suit`.
      const maxSuitDrops = suit === leadSuit ? r : r - minLeadPlayersInRemaining;
      const minSuitAfterTrick = unseenSuitCount[suit] - maxSuitDrops;
      if (minSuitAfterTrick < 2 * kAfter + m) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Checks `currentTrick.length > 0` with a known `trumpSuit`.
 */
function isGuaranteedSweepOnCurrentTrick(
  myHand: Card[],
  unseen: Card[],
  currentTrick: TrickCard[],
  seat: SeatIndex,
  trumpSuit: Suit
): boolean {
  const myPlayedEntry = currentTrick.find((tc) => tc.seat === seat);

  if (myPlayedEntry) {
    const remainingOthersCount = 4 - currentTrick.length;
    return isGuaranteedSweepForCardOnTrick({
      remainingMyHand: myHand,
      playedCard: myPlayedEntry.card,
      seat,
      trickWithMyCard: currentTrick,
      unseen,
      remainingOthersCount,
      trumpSuit,
    });
  }

  // `seat` has NOT played yet in `currentTrick`: EVERY legal card `seat` can play
  // must mathematically guarantee winning this trick and all remaining tricks.
  const legalIds = new Set(getLegalCardIds(myHand, currentTrick));
  const legalCards = myHand.filter((c) => legalIds.has(c.id));
  if (legalCards.length === 0) return false;

  // Exclude `seat` itself from the remaining other players in this trick
  const remainingOthersCount = 3 - currentTrick.length;

  for (const card of legalCards) {
    const remainingMyHand = myHand.filter((c) => c.id !== card.id);
    const trickWithMyCard: TrickCard[] = [...currentTrick, { seat, card }];
    if (
      !isGuaranteedSweepForCardOnTrick({
        remainingMyHand,
        playedCard: card,
        seat,
        trickWithMyCard,
        unseen,
        remainingOthersCount,
        trumpSuit,
      })
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Public-information "Tout manger" check from `seat`'s perspective.
 *
 * Returns `true` if and only if:
 * - `seat` has at least 2 cards left in hand, AND
 * - Using ONLY information publicly known to `seat` (their own hand, the current trick,
 *   the trump suit, whose turn it is, and the exact set of unseen cards remaining across
 *   the other 3 hands combined — NEVER leaking how unseen cards are distributed among
 *   the other 3 players), it is mathematically IMPOSSIBLE for `seat` to lose any
 *   remaining trick regardless of card play order by `seat` or any other player.
 */
export function canSeatClaimAllPublic(input: ClaimAllPublicInput): boolean {
  const { hands, currentTrick, turnSeat, trumpSuit, seat } = input;
  const myHand = hands[seat];
  if (myHand.length < 2) return false;

  // Collect all unseen cards held collectively by the other 3 players
  // (equivalent to FullDeck(32) \ (myHand ∪ playedCards ∪ currentTrick)).
  // Crucially, we NEVER inspect which other seat holds which card!
  const unseen: Card[] = [];
  for (let s = 0; s < 4; s++) {
    if (s === seat) continue;
    for (const c of hands[s]) {
      unseen.push(c);
    }
  }

  // Case 1: Very start of Trick 1 before trump is determined (trumpSuit === null)
  if (trumpSuit === null) {
    if (currentTrick.length > 0) return false;
    if (turnSeat !== seat) return false;
    // Whichever card `seat` leads sets trump = card.suit.
    // Must guarantee sweep for EVERY card `seat` could lead.
    for (const card of myHand) {
      const remainingMyHand = myHand.filter((c) => c.id !== card.id);
      const ok = isGuaranteedSweepForCardOnTrick({
        remainingMyHand,
        playedCard: card,
        seat,
        trickWithMyCard: [{ seat, card }],
        unseen,
        remainingOthersCount: 3,
        trumpSuit: card.suit,
      });
      if (!ok) return false;
    }
    return true;
  }

  // Case 2: Trick in progress
  if (currentTrick.length > 0) {
    return isGuaranteedSweepOnCurrentTrick(myHand, unseen, currentTrick, seat, trumpSuit);
  }

  // Case 3: Start of a new trick and it is `seat`'s turn to lead
  if (turnSeat === seat) {
    return isGuaranteedSweepWhenLeading(myHand, unseen, trumpSuit);
  }

  // Case 4: Start of a new trick and ANOTHER player (`turnSeat`) is about to lead.
  // Because `seat` does not know which unseen card `turnSeat` holds, `turnSeat` could
  // lead ANY card `d` from `unseen`. Every possible lead `d` must guarantee a sweep.
  for (let i = 0; i < unseen.length; i++) {
    const leadCard = unseen[i];
    const remainingUnseen = unseen.filter((_, idx) => idx !== i);
    const ok = isGuaranteedSweepOnCurrentTrick(
      myHand,
      remainingUnseen,
      [{ seat: turnSeat, card: leadCard }],
      seat,
      trumpSuit
    );
    if (!ok) return false;
  }

  return true;
}
