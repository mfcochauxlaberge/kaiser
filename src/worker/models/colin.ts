import {
  BONUS_CARD_ID,
  type Card,
  PENALTY_CARD_ID,
  type Rank,
  type SeatIndex,
  type Suit,
  type TrickCard,
} from '../../shared/types';
import {
  evaluateTrickWinner,
  isBidLegal,
  partnerSeat,
  RANK_POWER,
  seatToTeam,
  SUITS,
} from '../kaiser';
import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

const RANKS_DESC: Rank[] = ['7', '6', '5', '4', '3', '2', '1', '0'];

function evaluateSuit(hand: Card[], suit: Suit): number {
  const cards = hand.filter((c) => c.suit === suit);
  let val = cards.length * 1.25;
  for (const c of cards) {
    if (c.rank === '7') val += 2.1;
    else if (c.rank === '6') val += 1.45;
    else if (c.rank === '5') val += 0.9;
    else if (c.rank === '4') val += 0.45;
  }
  if (suit === 'FR' && cards.some((c) => c.id === BONUS_CARD_ID)) val += 0.9;
  return val;
}

function bestTrumpSuit(hand: Card[]): Suit {
  let best: Suit = 'FR';
  let bestVal = -1;
  for (const s of SUITS) {
    const v = evaluateSuit(hand, s);
    if (v > bestVal) {
      bestVal = v;
      best = s;
    }
  }
  return best;
}

function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const myTeam = seatToTeam(ctx.seat);
  const oppTeam = (1 - myTeam) as 0 | 1;
  const partner = partnerSeat(ctx.seat);
  const trump = bestTrumpSuit(ctx.hand);
  const trumps = ctx.hand.filter((c) => c.suit === trump);
  const hasBonus = ctx.hand.some((c) => c.id === BONUS_CARD_ID);
  const hasPenalty = ctx.hand.some((c) => c.id === PENALTY_CARD_ID);

  // Check if partner already showed strength
  const partnerBid = ctx.bids.find((b) => b.seat === partner && !b.pass);
  const partnerStrong = partnerBid !== undefined && partnerBid.amount >= 6;

  let est = 2.3 + trumps.length * 0.9;
  for (const c of trumps) {
    if (c.rank === '7') est += 1.05;
    else if (c.rank === '6') est += 0.7;
    else if (c.rank === '5') est += 0.4;
  }

  let sideWinners = 0;
  let voidsCount = 0;
  for (const s of SUITS) {
    if (s === trump) continue;
    const sc = ctx.hand.filter((c) => c.suit === s);
    if (sc.length === 0) voidsCount++;
    if (sc.some((c) => c.rank === '7')) sideWinners += 0.85;
    if (sc.some((c) => c.rank === '6') && sc.length >= 2) sideWinners += 0.4;
  }
  est += sideWinners + voidsCount * 0.65;

  if (partnerStrong) est += 0.9; // Partner's hand likely supports ours!
  if (hasBonus) est += trump === 'FR' || trumps.length >= 4 ? 1.8 : 0.7;
  if (hasPenalty) {
    const deCards = ctx.hand.filter((c) => c.suit === 'DE').length;
    est -= deCards <= 2 && trump !== 'DE' ? 0.35 : 0.95;
  }

  // Game-score awareness
  const myScore = ctx.scores[myTeam];
  const oppScore = ctx.scores[oppTeam];
  if (oppScore >= ctx.targetScore - 8) est += 0.7;
  if (myScore >= ctx.targetScore - 7 && myScore > oppScore) est += 0.3;

  const maxBid = Math.max(1, Math.min(12, Math.floor(est)));
  const mustBid = ctx.bids.length === 0;
  const minLegal = ctx.highestBid ? ctx.highestBid.amount + 1 : 5;

  // Never needlessly overcall partner unless we have a clearly superior hand
  if (
    ctx.highestBid &&
    seatToTeam(ctx.highestBid.seat) === myTeam &&
    maxBid < ctx.highestBid.amount + 2
  ) {
    return mustBid ? { pass: false, amount: Math.max(1, Math.min(5, maxBid)) } : { pass: true };
  }

  if (maxBid >= minLegal) {
    const target = ctx.highestBid ? minLegal : Math.min(maxBid, 7);
    if (
      isBidLegal({
        seat: ctx.seat,
        dealerSeat: ctx.dealerSeat,
        bidsCount: ctx.bids.length,
        highestBid: ctx.highestBid,
        pass: false,
        amount: target,
      }).ok
    ) {
      return { pass: false, amount: target };
    }
  }

  return mustBid ? { pass: false, amount: Math.max(1, Math.min(5, maxBid)) } : { pass: true };
}

function decideCard(ctx: ModelCardContext): string {
  const legal = ctx.hand.filter((c) => ctx.legalCardIds.includes(c.id));
  if (legal.length <= 1) return legal[0]?.id ?? ctx.legalCardIds[0];

  const myTeam = seatToTeam(ctx.seat);
  const declarerTeam = seatToTeam(ctx.bidderSeat);
  const isDeclarerSide = myTeam === declarerTeam;
  const partner = partnerSeat(ctx.seat);
  const opponents: SeatIndex[] = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => seatToTeam(s) !== myTeam
  );

  // Full void inference
  const voids = new Map<SeatIndex, Set<Suit>>([
    [0, new Set()],
    [1, new Set()],
    [2, new Set()],
    [3, new Set()],
  ]);
  for (const t of ctx.tricksHistory) {
    if (t.cards.length === 0) continue;
    const lead = t.cards[0].card.suit;
    for (const tc of t.cards) {
      if (tc.card.suit !== lead) voids.get(tc.seat)?.add(lead);
    }
  }
  if (ctx.currentTrick.length > 0) {
    const lead = ctx.currentTrick[0].card.suit;
    for (const tc of ctx.currentTrick) {
      if (tc.card.suit !== lead) voids.get(tc.seat)?.add(lead);
    }
  }

  const seen = new Set<string>([
    ...ctx.playedCards.map((c) => c.id),
    ...ctx.currentTrick.map((tc) => tc.card.id),
  ]);
  const myIds = new Set(ctx.hand.map((c) => c.id));

  const unseenInSuit = (suit: Suit): Rank[] =>
    RANKS_DESC.filter((r) => !seen.has(`${r}${suit}`) && !myIds.has(`${r}${suit}`));

  const isMaster = (card: Card): boolean => {
    const higher = unseenInSuit(card.suit).filter((r) => RANK_POWER[r] > RANK_POWER[card.rank]);
    return higher.length === 0;
  };

  const bonusOut = !seen.has(BONUS_CARD_ID) && !myIds.has(BONUS_CARD_ID);
  const penaltyOut = !seen.has(PENALTY_CARD_ID) && !myIds.has(PENALTY_CARD_ID);
  const enemyAllVoidTrump =
    ctx.trumpSuit !== null &&
    (unseenInSuit(ctx.trumpSuit).length === 0 ||
      opponents.every((o) => voids.get(o)?.has(ctx.trumpSuit!)));
  const partnerVoidTrump = ctx.trumpSuit !== null && Boolean(voids.get(partner)?.has(ctx.trumpSuit));

  // Opening lead of round (sets trump)
  if (ctx.trickNumber === 1 && ctx.currentTrick.length === 0) {
    const trump = bestTrumpSuit(legal);
    const inTrump = legal.filter((c) => c.suit === trump);
    const safe = inTrump.filter((c) => c.id !== BONUS_CARD_ID && c.id !== PENALTY_CARD_ID);
    const pool = safe.length > 0 ? safe : inTrump.length > 0 ? inTrump : legal;
    // Lead 7 if held, else lead mid-high to pull trumps while keeping control
    pool.sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
    return pool[0].id;
  }

  // Leading a trick
  if (ctx.currentTrick.length === 0) {
    let best = legal[0];
    let bestScore = -Infinity;

    for (const c of legal) {
      let score = 0;
      const isTrump = c.suit === ctx.trumpSuit;
      const master = isMaster(c);
      const enemyVoidHere = opponents.some((o) => voids.get(o)?.has(c.suit));
      const partnerVoidHere = Boolean(voids.get(partner)?.has(c.suit));
      const declarerVoidHere = Boolean(voids.get(ctx.bidderSeat)?.has(c.suit));
      const suitRemainingOutside = unseenInSuit(c.suit).length;

      if (c.id === BONUS_CARD_ID) {
        score += enemyAllVoidTrump && partnerVoidHere ? 4 : -30;
      }
      if (c.id === PENALTY_CARD_ID) {
        score -= 18;
      }

      if (isTrump) {
        if (isDeclarerSide && !enemyAllVoidTrump) {
          score += master ? 15 : 5;
        } else if (!isDeclarerSide) {
          // Defenders generally avoid leading trumps unless clearing a master or endgame
          score += master && ctx.trickNumber >= 6 ? 8 : -7;
        } else {
          score -= 2;
        }
      } else {
        if (master) {
          if (enemyVoidHere && !enemyAllVoidTrump) {
            score += 1; // Risk of getting ruffed
          } else {
            score += 13;
            if (c.suit === 'FR' && bonusOut) score += 6;
            if (c.suit === 'DE' && penaltyOut) score -= 6;
          }
        } else {
          // Strategic non-master lead:
          // 1. Feed partner's known void so partner can ruff!
          if (partnerVoidHere && !partnerVoidTrump && ctx.trumpSuit && !enemyVoidHere) {
            score += 9 - RANK_POWER[c.rank] * 0.4;
          }
          // 2. As defender, force declarer to ruff with a low card!
          if (!isDeclarerSide && declarerVoidHere && !enemyAllVoidTrump) {
            score += 7 - RANK_POWER[c.rank] * 0.5;
          }
          // 3. Lead low in a safe suit with cards still out
          score += 4 - RANK_POWER[c.rank] * 0.5 + (suitRemainingOutside >= 2 ? 1.5 : 0);
          if (c.suit === 'FR' && bonusOut) score -= 4;
          if (c.suit === 'DE' && penaltyOut && !master) score += 2;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }

    return best.id;
  }

  // Following / discarding
  const isLast = ctx.currentTrick.length === 3;
  const leadSuit = ctx.currentTrick[0].card.suit;
  const trickHasBonus = ctx.currentTrick.some((tc) => tc.card.id === BONUS_CARD_ID);
  const trickHasPenalty = ctx.currentTrick.some((tc) => tc.card.id === PENALTY_CARD_ID);
  const trickPts = 1 + (trickHasBonus ? 5 : 0) + (trickHasPenalty ? -3 : 0);

  const curWinner = evaluateTrickWinner(ctx.currentTrick, ctx.trumpSuit);
  const partnerWinning = curWinner === partner;
  const curWinCard = ctx.currentTrick.find((tc) => tc.seat === curWinner)!.card;

  const playedSeats = new Set([...ctx.currentTrick.map((tc) => tc.seat), ctx.seat]);
  const behindSeats = ([0, 1, 2, 3] as SeatIndex[]).filter((s) => !playedSeats.has(s));
  const enemyBehind = behindSeats.filter((s) => seatToTeam(s) !== myTeam);

  const canEnemyBehindBeat = (winCard: Card): boolean => {
    if (enemyBehind.length === 0) return false;
    const winIsTrump = winCard.suit === ctx.trumpSuit;
    const higherSameSuit = unseenInSuit(winCard.suit).some(
      (r) => RANK_POWER[r] > RANK_POWER[winCard.rank]
    );
    for (const e of enemyBehind) {
      const eVoidLead = Boolean(voids.get(e)?.has(leadSuit));
      const eVoidTrump = ctx.trumpSuit !== null && Boolean(voids.get(e)?.has(ctx.trumpSuit));
      if (winIsTrump) {
        if (!eVoidTrump && higherSameSuit) return true;
      } else {
        if (!eVoidLead && higherSameSuit) return true;
        if (eVoidLead && ctx.trumpSuit && !eVoidTrump && unseenInSuit(ctx.trumpSuit).length > 0) {
          return true;
        }
      }
    }
    return false;
  };

  const partnerSafe = partnerWinning && !canEnemyBehindBeat(curWinCard);

  let best = legal[0];
  let bestScore = -Infinity;

  for (const c of legal) {
    const sim: TrickCard[] = [...ctx.currentTrick, { seat: ctx.seat, card: c }];
    const winner = evaluateTrickWinner(sim, ctx.trumpSuit);
    const iWin = winner === ctx.seat;
    const teamWins = seatToTeam(winner) === myTeam;
    const isTrump = c.suit === ctx.trumpSuit;
    const master = isMaster(c);

    const cardPts = (c.id === BONUS_CARD_ID ? 5 : 0) + (c.id === PENALTY_CARD_ID ? -3 : 0);
    const totalPts = trickPts + cardPts;

    let score = 0;

    if (partnerSafe) {
      if (iWin) {
        score -= 12;
      } else {
        score += 12;
        if (c.id === BONUS_CARD_ID && !trickHasPenalty) score += 32;
        if (c.id === PENALTY_CARD_ID) score -= 26;
      }
    } else if (iWin) {
      const beatenRisk = canEnemyBehindBeat(c);
      const holdProb = isLast ? 1.0 : !beatenRisk ? 0.95 : master ? 0.75 : 0.4;
      score += totalPts * 5.0 * holdProb - totalPts * 3.0 * (1 - holdProb);
      // Extra reward for capturing +5 or blocking opponents' contract
      if (trickHasBonus) score += 8 * holdProb;
      if (trickHasPenalty && !trickHasBonus) score -= 12 * holdProb;
    } else {
      if (teamWins) {
        const holdProb = !canEnemyBehindBeat(curWinCard) ? 0.95 : 0.5;
        score += totalPts * 4.0 * holdProb;
        if (c.id === BONUS_CARD_ID) score += holdProb >= 0.9 ? 30 : -20;
        if (c.id === PENALTY_CARD_ID) score -= 22;
      } else {
        score -= totalPts * 4.5;
        if (c.id === BONUS_CARD_ID) score -= 40;
        if (c.id === PENALTY_CARD_ID) score += 24;
      }
    }

    // Card conservation & void creation
    const suitCount = ctx.hand.filter((h) => h.suit === c.suit).length;
    score -= RANK_POWER[c.rank] * 0.5;
    if (isTrump) score -= 2.4;
    if (master && !iWin) score -= 4.5;
    // Slight bonus for creating a void in a non-trump loser suit when discarding
    if (!iWin && !isTrump && suitCount === 1 && !master && c.id !== BONUS_CARD_ID) {
      score += 1.4;
    }

    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  return best.id;
}

export const colinBot: AIModel = {
  id: 'heuristic-colin',
  name: 'Colin',
  authorModel: 'heuristic-strong',
  description: 'IA stratège : lecture des coupes, jeu de partenariat et défense calculée',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default colinBot;
