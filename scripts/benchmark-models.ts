import { performance } from 'node:perf_hooks';
import {
  BONUS_CARD_ID,
  type BidEntry,
  type Card,
  type CompletedTrick,
  PENALTY_CARD_ID,
  type SeatIndex,
  type Suit,
  TARGET_SCORE,
  type TeamIndex,
  type TrickCard,
} from '../src/shared/types';
import { computeTeamEloUpdates, DEFAULT_ELO, type EloSeatInput } from '../src/worker/elo';
import {
  computeRoundSummary,
  createDeck,
  evaluateTrickWinner,
  getLegalCardIds,
  isBidLegal,
  nextSeat,
  seatToTeam,
  sortHand,
} from '../src/worker/kaiser';
import { AI_MODELS, type AIModel, type ModelBidContext, type ModelCardContext } from '../src/worker/models';

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG (Mulberry32) so benchmarks can be reproduced
// ---------------------------------------------------------------------------
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dealHandsSeeded(rng: () => number): [Card[], Card[], Card[], Card[]] {
  const deck = createDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return [
    sortHand(deck.slice(0, 8)),
    sortHand(deck.slice(8, 16)),
    sortHand(deck.slice(16, 24)),
    sortHand(deck.slice(24, 32)),
  ];
}

// ---------------------------------------------------------------------------
// CLI Argument Parsing
// ---------------------------------------------------------------------------
interface CliOptions {
  listOnly: boolean;
  help: boolean;
  includeRaw: string[];
  excludeRaw: string[];
  focusRaw: string | null;
  games: number | null;
  mode: 'paired' | 'mixed';
  duplicate: boolean;
  seed: number;
  json: boolean;
  quiet: boolean;
}

function parseListArg(val: string): string[] {
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    listOnly: false,
    help: false,
    includeRaw: [],
    excludeRaw: [],
    focusRaw: null,
    games: null,
    mode: 'paired',
    duplicate: true,
    seed: Math.floor(Math.random() * 2_000_000_000),
    json: false,
    quiet: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) {
        throw new Error(`Valeur manquante après ${arg}`);
      }
      return argv[++i];
    };

    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '-l' || arg === '--list') {
      opts.listOnly = true;
    } else if (arg === '-m' || arg === '--models') {
      opts.includeRaw.push(...parseListArg(nextVal()));
    } else if (arg.startsWith('--models=')) {
      opts.includeRaw.push(...parseListArg(arg.slice('--models='.length)));
    } else if (arg === '-x' || arg === '--exclude') {
      opts.excludeRaw.push(...parseListArg(nextVal()));
    } else if (arg.startsWith('--exclude=')) {
      opts.excludeRaw.push(...parseListArg(arg.slice('--exclude='.length)));
    } else if (arg === '-f' || arg === '--focus') {
      opts.focusRaw = nextVal().trim();
    } else if (arg.startsWith('--focus=')) {
      opts.focusRaw = arg.slice('--focus='.length).trim();
    } else if (arg === '-g' || arg === '--games') {
      const n = Number.parseInt(nextVal(), 10);
      if (!Number.isFinite(n) || n < 1) throw new Error('--games doit être un entier >= 1');
      opts.games = n;
    } else if (arg.startsWith('--games=')) {
      const n = Number.parseInt(arg.slice('--games='.length), 10);
      if (!Number.isFinite(n) || n < 1) throw new Error('--games doit être un entier >= 1');
      opts.games = n;
    } else if (arg === '--mode') {
      const v = nextVal().toLowerCase();
      if (v !== 'paired' && v !== 'mixed') throw new Error('--mode doit être "paired" ou "mixed"');
      opts.mode = v;
    } else if (arg.startsWith('--mode=')) {
      const v = arg.slice('--mode='.length).toLowerCase();
      if (v !== 'paired' && v !== 'mixed') throw new Error('--mode doit être "paired" ou "mixed"');
      opts.mode = v;
    } else if (arg === '--no-duplicate') {
      opts.duplicate = false;
    } else if (arg === '--duplicate') {
      opts.duplicate = true;
    } else if (arg === '--seed') {
      const s = Number.parseInt(nextVal(), 10);
      if (!Number.isFinite(s)) throw new Error('--seed doit être un entier');
      opts.seed = s;
    } else if (arg.startsWith('--seed=')) {
      const s = Number.parseInt(arg.slice('--seed='.length), 10);
      if (!Number.isFinite(s)) throw new Error('--seed doit être un entier');
      opts.seed = s;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '-q' || arg === '--quiet') {
      opts.quiet = true;
    } else {
      throw new Error(`Option inconnue : ${arg} (utilisez --help)`);
    }
  }

  return opts;
}

function printHelp(): void {
  console.log(`
Tournoi CLI des modèles IA de Kaiser
====================================

Usage :
  npm run benchmark -- [options]

Sélection des modèles (tous inclus par défaut) :
  -l, --list                  Lister tous les modèles disponibles (ID et nom)
  -m, --models <liste>        Utiliser uniquement ces modèles (IDs ou noms séparés par virgules)
  -x, --exclude <liste>       Exclure certains modèles (IDs ou noms séparés par virgules)
  -f, --focus <modèle>        Chaque partie inclut ce modèle contre tous les autres sélectionnés

Options de simulation :
  -g, --games <N>             Nombre total de parties à simuler (défaut : 40 × nb modèles, min 100)
      --mode <paired|mixed>   paired (défaut) : 2v2 homogènes (A+A vs B+B)
                              mixed : 4 modèles mélangés par table (comme en classé)
      --no-duplicate          Désactiver les donnes miroir en mode paired (activé par défaut)
      --seed <N>              Graine aléatoire fixe pour des comparaisons A/B reproductibles
      --json                  Afficher les résultats en JSON
  -q, --quiet                 Masquer la barre de progression
  -h, --help                  Afficher cette aide

Exemples :
  npm run benchmark -- --list
  npm run benchmark -- --exclude markobot-1 --games 200
  npm run benchmark -- --models markobot-1,opus,sonny,hydro --focus markobot-1 --games 120 --seed 42
  npm run benchmark -- --mode mixed --games 300
`.trim());
}

function resolveModel(token: string): AIModel | null {
  const norm = token.trim().toLowerCase();
  return (
    AI_MODELS.find((m) => m.id.toLowerCase() === norm) ??
    AI_MODELS.find((m) => m.name.toLowerCase() === norm) ??
    AI_MODELS.find((m) => m.id.toLowerCase().includes(norm) || m.name.toLowerCase().includes(norm)) ??
    null
  );
}

// ---------------------------------------------------------------------------
// Per-Model Statistics & Safe Instrumented Wrappers
// ---------------------------------------------------------------------------
interface ModelStats {
  model: AIModel;
  elo: number;
  games: number;
  wins: number;
  losses: number;
  pointsDiffSum: number;
  roundsPlayed: number;
  bidsWon: number;
  bidsMade: number;
  bidCalls: number;
  bidFallbacks: number;
  cardCalls: number;
  cardFallbacks: number;
  thinkMs: number;
  h2h: Map<string, { wins: number; losses: number }>;
}

function callBidTracked(
  stats: ModelStats,
  ctx: ModelBidContext
): { decision: { pass: boolean; amount: number }; fellBack: boolean } {
  stats.bidCalls += 1;
  const t0 = performance.now();
  try {
    const raw = stats.model.chooseBid(ctx);
    stats.thinkMs += performance.now() - t0;
    if (raw && typeof raw.pass === 'boolean') {
      const check = isBidLegal({
        seat: ctx.seat,
        dealerSeat: ctx.dealerSeat,
        bidsCount: ctx.bids.length,
        highestBid: ctx.highestBid,
        pass: raw.pass,
        amount: raw.amount,
      });
      if (check.ok) {
        return {
          decision: { pass: raw.pass, amount: raw.pass ? 0 : (raw.amount ?? 1) },
          fellBack: false,
        };
      }
    }
  } catch {
    stats.thinkMs += performance.now() - t0;
  }

  stats.bidFallbacks += 1;
  if (ctx.bids.length === 0 || (ctx.seat === ctx.dealerSeat && ctx.highestBid === null)) {
    return { decision: { pass: false, amount: 1 }, fellBack: true };
  }
  return { decision: { pass: true, amount: 0 }, fellBack: true };
}

function callCardTracked(stats: ModelStats, ctx: ModelCardContext): { cardId: string; fellBack: boolean } {
  stats.cardCalls += 1;
  const t0 = performance.now();
  try {
    const chosen = stats.model.chooseCard(ctx);
    stats.thinkMs += performance.now() - t0;
    if (typeof chosen === 'string' && ctx.legalCardIds.includes(chosen)) {
      return { cardId: chosen, fellBack: false };
    }
  } catch {
    stats.thinkMs += performance.now() - t0;
  }

  stats.cardFallbacks += 1;
  return { cardId: ctx.legalCardIds[0], fellBack: true };
}

// ---------------------------------------------------------------------------
// Single Full Match Simulation (Exact Kaiser Rules to 40 pts)
// ---------------------------------------------------------------------------
const MAX_ROUNDS_SAFETY = 80;

interface MatchResult {
  winningTeam: TeamIndex;
  scores: [number, number];
  roundsPlayed: number;
}

function simulateMatch(
  seatStats: [ModelStats, ModelStats, ModelStats, ModelStats],
  dealSeed: number
): MatchResult {
  const rng = createRng(dealSeed);
  let scores: [number, number] = [0, 0];
  let dealerSeat: SeatIndex = 3; // Round 1 dealer rotates to seat 0
  let roundNumber = 0;

  while (roundNumber < MAX_ROUNDS_SAFETY) {
    roundNumber += 1;
    dealerSeat = nextSeat(dealerSeat);
    const hands = dealHandsSeeded(rng);

    // 1. Bidding
    const bids: BidEntry[] = [];
    let highestBid: { seat: SeatIndex; amount: number; noTrump: boolean } | null = null;
    let curSeat = nextSeat(dealerSeat);

    for (let b = 0; b < 4; b++) {
      const ctx: ModelBidContext = {
        seat: curSeat,
        dealerSeat,
        bids: [...bids],
        highestBid: highestBid ? { ...highestBid } : null,
        hand: [...hands[curSeat]],
        scores: [scores[0], scores[1]],
        roundNumber,
        targetScore: TARGET_SCORE,
      };
      const { decision } = callBidTracked(seatStats[curSeat], ctx);
      const entry: BidEntry = {
        seat: curSeat,
        pass: decision.pass,
        amount: decision.pass ? 0 : decision.amount,
        noTrump: false,
      };
      bids.push(entry);
      if (!entry.pass) {
        highestBid = { seat: curSeat, amount: entry.amount, noTrump: false };
      }
      curSeat = nextSeat(curSeat);
    }

    const winnerBid = highestBid ?? { seat: nextSeat(dealerSeat), amount: 1, noTrump: false };

    // 2. Playing 8 tricks
    let trumpSuit: Suit | null = null;
    const tricksWon: [number, number] = [0, 0];
    let capturedFiveHeartsTeam: TeamIndex | null = null;
    let capturedThreeSpadesTeam: TeamIndex | null = null;
    const tricksHistory: CompletedTrick[] = [];
    const playedCards: Card[] = [];
    let leadSeat: SeatIndex = winnerBid.seat;

    for (let trickNumber = 1; trickNumber <= 8; trickNumber++) {
      const currentTrick: TrickCard[] = [];
      let turnSeat: SeatIndex = leadSeat;

      for (let p = 0; p < 4; p++) {
        const hand = hands[turnSeat];
        const legalCardIds = getLegalCardIds(hand, currentTrick);
        const cardId =
          legalCardIds.length === 1
            ? legalCardIds[0]
            : callCardTracked(seatStats[turnSeat], {
                seat: turnSeat,
                dealerSeat,
                bidderSeat: winnerBid.seat,
                bidAmount: winnerBid.amount,
                hand: [...hand],
                legalCardIds,
                trumpSuit,
                currentTrick: [...currentTrick],
                trickNumber,
                tricksWon: [tricksWon[0], tricksWon[1]],
                tricksHistory: [...tricksHistory],
                playedCards: [...playedCards],
                scores: [scores[0], scores[1]],
                roundNumber,
                targetScore: TARGET_SCORE,
                capturedBonusTeam: capturedFiveHeartsTeam,
                capturedPenaltyTeam: capturedThreeSpadesTeam,
              }).cardId;

        const idx = hand.findIndex((c) => c.id === cardId);
        const [card] = hand.splice(idx >= 0 ? idx : 0, 1);

        if (trickNumber === 1 && currentTrick.length === 0 && trumpSuit === null) {
          trumpSuit = card.suit;
        }
        currentTrick.push({ seat: turnSeat, card });
        playedCards.push(card);
        turnSeat = nextSeat(turnSeat);
      }

      const trickWinnerSeat = evaluateTrickWinner(currentTrick, trumpSuit);
      const trickWinnerTeam = seatToTeam(trickWinnerSeat);
      tricksWon[trickWinnerTeam] += 1;

      if (currentTrick.some((t) => t.card.id === BONUS_CARD_ID)) {
        capturedFiveHeartsTeam = trickWinnerTeam;
      }
      if (currentTrick.some((t) => t.card.id === PENALTY_CARD_ID)) {
        capturedThreeSpadesTeam = trickWinnerTeam;
      }

      tricksHistory.push({
        roundNumber,
        trickNumber,
        cards: currentTrick,
        winnerSeat: trickWinnerSeat,
        winnerName: seatStats[trickWinnerSeat].model.name,
        winnerTeam: trickWinnerTeam,
      });

      leadSeat = trickWinnerSeat;
    }

    // 3. Round scoring
    const { summary, newScores, winningTeam } = computeRoundSummary({
      roundNumber,
      dealerSeat,
      bidderSeat: winnerBid.seat,
      bidAmount: winnerBid.amount,
      bidNoTrump: false,
      trumpSuit,
      tricksWon,
      fiveHeartsTeam: capturedFiveHeartsTeam ?? 0,
      threeSpadesTeam: capturedThreeSpadesTeam ?? 0,
      previousScores: scores,
    });

    seatStats[winnerBid.seat].bidsWon += 1;
    if (summary.bidSucceeded) {
      seatStats[winnerBid.seat].bidsMade += 1;
    }
    scores = newScores;

    if (winningTeam !== null) {
      return { winningTeam, scores, roundsPlayed: roundNumber };
    }
  }

  // Fallback tie-break if max safety rounds reached
  const winningTeam: TeamIndex = scores[0] >= scores[1] ? 0 : 1;
  return { winningTeam, scores, roundsPlayed: roundNumber };
}

// ---------------------------------------------------------------------------
// Match Scheduling & Elo Accounting
// ---------------------------------------------------------------------------
interface ScheduledMatch {
  seats: [ModelStats, ModelStats, ModelStats, ModelStats];
  dealSeed: number;
}

function buildSchedule(
  pool: ModelStats[],
  opts: CliOptions,
  totalGames: number,
  schedRng: () => number,
  focusStats: ModelStats | null
): ScheduledMatch[] {
  const schedule: ScheduledMatch[] = [];
  const nextDealSeed = () => Math.floor(schedRng() * 2_000_000_000);

  if (opts.mode === 'paired') {
    if (pool.length < 2) {
      throw new Error('Il faut au moins 2 modèles différents pour lancer un tournoi.');
    }

    const buildCyclePairs = (): Array<[ModelStats, ModelStats]> => {
      if (focusStats) {
        const oppPairs: Array<[ModelStats, ModelStats]> = pool
          .filter((opp) => opp !== focusStats)
          .map((opp) => [focusStats, opp]);
        for (let i = oppPairs.length - 1; i > 0; i--) {
          const j = Math.floor(schedRng() * (i + 1));
          [oppPairs[i], oppPairs[j]] = [oppPairs[j], oppPairs[i]];
        }
        return oppPairs;
      }

      // Balanced round-robin (circle method): every model plays once per round
      // before any model plays twice, while covering all N*(N-1)/2 matchups per cycle.
      const ring: Array<ModelStats | null> = [...pool];
      for (let i = ring.length - 1; i > 0; i--) {
        const j = Math.floor(schedRng() * (i + 1));
        [ring[i], ring[j]] = [ring[j], ring[i]];
      }
      if (ring.length % 2 === 1) {
        ring.push(null);
      }
      const m = ring.length;
      const ordered: Array<[ModelStats, ModelStats]> = [];
      for (let r = 0; r < m - 1; r++) {
        const roundPairs: Array<[ModelStats, ModelStats]> = [];
        for (let k = 0; k < m / 2; k++) {
          const a = ring[k];
          const b = ring[m - 1 - k];
          if (a && b) {
            roundPairs.push([a, b]);
          }
        }
        for (let i = roundPairs.length - 1; i > 0; i--) {
          const j = Math.floor(schedRng() * (i + 1));
          [roundPairs[i], roundPairs[j]] = [roundPairs[j], roundPairs[i]];
        }
        ordered.push(...roundPairs);
        // Rotate ring[1..m-1] clockwise by 1
        const last = ring.pop()!;
        ring.splice(1, 0, last);
      }
      return ordered;
    };

    let pairs: Array<[ModelStats, ModelStats]> = [];
    let pairIdx = 0;
    while (schedule.length < totalGames) {
      if (pairIdx >= pairs.length) {
        pairs = buildCyclePairs();
        pairIdx = 0;
      }
      const [a, b] = pairs[pairIdx++];
      const dealSeed = nextDealSeed();
      schedule.push({ seats: [a, b, a, b], dealSeed });
      if (opts.duplicate && schedule.length < totalGames) {
        // Mirror match on the exact same deal with seats rotated (B gets A's hands & vice-versa!)
        schedule.push({ seats: [b, a, b, a], dealSeed });
      }
    }
    return schedule;
  }

  // Mixed mode (4 players per table, like live ranked play)
  for (let g = 0; g < totalGames; g++) {
    const dealSeed = nextDealSeed();
    const chosen: ModelStats[] = [];

    if (focusStats) {
      chosen.push(focusStats);
      const others = pool.filter((m) => m !== focusStats);
      while (chosen.length < 4) {
        const src = others.length > 0 ? others : pool;
        const pick = src[Math.floor(schedRng() * src.length)];
        if (others.length >= 3 && chosen.includes(pick)) continue;
        chosen.push(pick);
      }
      // Randomize seat positions
      for (let i = chosen.length - 1; i > 0; i--) {
        const j = Math.floor(schedRng() * (i + 1));
        [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
      }
    } else if (pool.length >= 4) {
      const copy = [...pool];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(schedRng() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      chosen.push(copy[0], copy[1], copy[2], copy[3]);
    } else {
      for (let s = 0; s < 4; s++) {
        chosen.push(pool[Math.floor(schedRng() * pool.length)]);
      }
    }

    schedule.push({
      seats: [chosen[0], chosen[1], chosen[2], chosen[3]],
      dealSeed,
    });
  }

  return schedule;
}

function recordMatchOutcome(
  seats: [ModelStats, ModelStats, ModelStats, ModelStats],
  result: MatchResult
): void {
  const eloInputs: EloSeatInput[] = seats.map((s, i) => ({
    seat: i as SeatIndex,
    team: seatToTeam(i as SeatIndex),
    entityType: 'ai',
    entityId: s.model.id,
    entityName: s.model.name,
    elo: s.elo,
  }));

  const { entityUpdates } = computeTeamEloUpdates(eloInputs, result.winningTeam);
  const byId = new Map<string, ModelStats>();
  for (const s of seats) byId.set(s.model.id, s);

  for (const u of entityUpdates) {
    const st = byId.get(u.entityId);
    if (st) st.elo = u.eloAfter;
  }

  // Update per-seat stats (deduplicated per team in paired mode so 1 match = 1 game per model!)
  const team0Unique = new Set<ModelStats>([seats[0], seats[2]]);
  const team1Unique = new Set<ModelStats>([seats[1], seats[3]]);

  for (const st of team0Unique) {
    const alsoOnOtherTeam = team1Unique.has(st);
    if (alsoOnOtherTeam) continue;
    st.games += 1;
    st.roundsPlayed += result.roundsPlayed;
    st.pointsDiffSum += result.scores[0] - result.scores[1];
    if (result.winningTeam === 0) st.wins += 1;
    else st.losses += 1;

    for (const opp of team1Unique) {
      const rec = st.h2h.get(opp.model.id) ?? { wins: 0, losses: 0 };
      if (result.winningTeam === 0) rec.wins += 1;
      else rec.losses += 1;
      st.h2h.set(opp.model.id, rec);
    }
  }

  for (const st of team1Unique) {
    const alsoOnOtherTeam = team0Unique.has(st);
    if (alsoOnOtherTeam) continue;
    st.games += 1;
    st.roundsPlayed += result.roundsPlayed;
    st.pointsDiffSum += result.scores[1] - result.scores[0];
    if (result.winningTeam === 1) st.wins += 1;
    else st.losses += 1;

    for (const opp of team0Unique) {
      const rec = st.h2h.get(opp.model.id) ?? { wins: 0, losses: 0 };
      if (result.winningTeam === 1) rec.wins += 1;
      else rec.losses += 1;
      st.h2h.set(opp.model.id, rec);
    }
  }
}

// ---------------------------------------------------------------------------
// Formatting Helpers
// ---------------------------------------------------------------------------
function padR(str: string, len: number): string {
  return str.length >= len ? str.slice(0, len) : str + ' '.repeat(len - str.length);
}
function padL(str: string, len: number): string {
  return str.length >= len ? str : ' '.repeat(len - str.length) + str;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function main(): void {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) {
    printHelp();
    return;
  }

  if (opts.listOnly) {
    console.log('\nModèles IA disponibles :\n');
    for (const m of AI_MODELS) {
      console.log(`  ${padR(m.name, 14)}  id: ${padR(m.id, 28)}  ${m.description}`);
    }
    console.log('');
    return;
  }

  // Resolve included models (default: ALL)
  let selectedModels: AIModel[] = [];
  if (opts.includeRaw.length > 0) {
    const seen = new Set<string>();
    for (const tok of opts.includeRaw) {
      const found = resolveModel(tok);
      if (!found) {
        throw new Error(
          `Modèle introuvable : "${tok}". Utilisez --list pour voir les IDs et noms disponibles.`
        );
      }
      if (!seen.has(found.id)) {
        seen.add(found.id);
        selectedModels.push(found);
      }
    }
  } else {
    selectedModels = [...AI_MODELS];
  }

  // Apply exclusions
  if (opts.excludeRaw.length > 0) {
    const excludeIds = new Set<string>();
    for (const tok of opts.excludeRaw) {
      const found = resolveModel(tok);
      if (!found) {
        throw new Error(
          `Modèle à exclure introuvable : "${tok}". Utilisez --list pour voir les IDs et noms disponibles.`
        );
      }
      excludeIds.add(found.id);
    }
    selectedModels = selectedModels.filter((m) => !excludeIds.has(m.id));
  }

  if (selectedModels.length < 2) {
    throw new Error(
      `Il faut au moins 2 modèles sélectionnés (actuellement ${selectedModels.length}).`
    );
  }

  let focusModel: AIModel | null = null;
  if (opts.focusRaw) {
    focusModel = resolveModel(opts.focusRaw);
    if (!focusModel) {
      throw new Error(`Modèle --focus introuvable : "${opts.focusRaw}".`);
    }
    if (!selectedModels.some((m) => m.id === focusModel!.id)) {
      selectedModels.push(focusModel);
    }
  }

  const totalGames = opts.games ?? Math.max(100, selectedModels.length * 40);
  const statsList: ModelStats[] = selectedModels.map((model) => ({
    model,
    elo: DEFAULT_ELO,
    games: 0,
    wins: 0,
    losses: 0,
    pointsDiffSum: 0,
    roundsPlayed: 0,
    bidsWon: 0,
    bidsMade: 0,
    bidCalls: 0,
    bidFallbacks: 0,
    cardCalls: 0,
    cardFallbacks: 0,
    thinkMs: 0,
    h2h: new Map(),
  }));

  const focusStats = focusModel
    ? statsList.find((s) => s.model.id === focusModel!.id) ?? null
    : null;

  const schedRng = createRng(opts.seed);
  const schedule = buildSchedule(statsList, opts, totalGames, schedRng, focusStats);

  if (!opts.json && !opts.quiet) {
    console.log(
      `\nTournoi Kaiser — ${statsList.length} modèles · ${schedule.length} parties · mode=${opts.mode}${
        opts.mode === 'paired' && opts.duplicate ? ' (miroir)' : ''
      }${focusStats ? ` · focus=${focusStats.model.name}` : ''} · seed=${opts.seed}`
    );
  }

  const startMs = performance.now();
  const progressStep = Math.max(1, Math.floor(schedule.length / 25));

  for (let i = 0; i < schedule.length; i++) {
    const m = schedule[i];
    const res = simulateMatch(m.seats, m.dealSeed);
    recordMatchOutcome(m.seats, res);

    if (!opts.json && !opts.quiet && ((i + 1) % progressStep === 0 || i === schedule.length - 1)) {
      const pct = Math.round(((i + 1) / schedule.length) * 100);
      process.stdout.write(`\rProgression : ${i + 1}/${schedule.length} parties (${pct}%)`);
    }
  }

  const elapsedMs = performance.now() - startMs;
  if (!opts.json && !opts.quiet) {
    process.stdout.write(`\rTerminé : ${schedule.length} parties en ${(elapsedMs / 1000).toFixed(2)} s (${Math.round((schedule.length / elapsedMs) * 1000)} parties/s)\n`);
  }

  const ranked = [...statsList].sort((a, b) => {
    if (b.elo !== a.elo) return b.elo - a.elo;
    const wrA = a.games > 0 ? a.wins / a.games : 0;
    const wrB = b.games > 0 ? b.wins / b.games : 0;
    if (wrB !== wrA) return wrB - wrA;
    return b.pointsDiffSum - a.pointsDiffSum;
  });

  if (opts.json) {
    const payload = {
      seed: opts.seed,
      mode: opts.mode,
      duplicate: opts.mode === 'paired' ? opts.duplicate : false,
      totalGames: schedule.length,
      elapsedMs: Math.round(elapsedMs),
      focus: focusStats?.model.id ?? null,
      rankings: ranked.map((s, idx) => ({
        rank: idx + 1,
        id: s.model.id,
        name: s.model.name,
        elo: s.elo,
        games: s.games,
        wins: s.wins,
        losses: s.losses,
        winRate: s.games > 0 ? Number(((s.wins / s.games) * 100).toFixed(1)) : 0,
        avgPointDiff: s.games > 0 ? Number((s.pointsDiffSum / s.games).toFixed(1)) : 0,
        bidsWon: s.bidsWon,
        bidsMade: s.bidsMade,
        bidSuccessRate: s.bidsWon > 0 ? Number(((s.bidsMade / s.bidsWon) * 100).toFixed(1)) : null,
        avgThinkMs:
          s.bidCalls + s.cardCalls > 0
            ? Number((s.thinkMs / (s.bidCalls + s.cardCalls)).toFixed(3))
            : 0,
        fallbacks: s.bidFallbacks + s.cardFallbacks,
      })),
    };
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  // Pretty ranking table
  console.log('\nClassement des modèles :');
  const sep = '-'.repeat(106);
  console.log(sep);
  console.log(
    `${padL('#', 2)}  ${padR('Modèle', 14)} ${padR('ID', 26)} ${padL('Elo', 5)} ${padL('Matchs', 6)} ${padL('V / D', 9)} ${padL('Vic. %', 7)} ${padL('Écart', 7)} ${padL('Mises %', 8)} ${padL('ms/coup', 8)} ${padL('Fallback', 8)}`
  );
  console.log(sep);

  ranked.forEach((s, idx) => {
    const wr = s.games > 0 ? `${((s.wins / s.games) * 100).toFixed(1)}%` : '—';
    const avgDiffNum = s.games > 0 ? s.pointsDiffSum / s.games : 0;
    const avgDiff = s.games > 0 ? `${avgDiffNum >= 0 ? '+' : ''}${avgDiffNum.toFixed(1)}` : '—';
    const bidPct = s.bidsWon > 0 ? `${((s.bidsMade / s.bidsWon) * 100).toFixed(0)}%` : '—';
    const calls = s.bidCalls + s.cardCalls;
    const msPerMove = calls > 0 ? (s.thinkMs / calls).toFixed(3) : '—';
    const fallbacks = s.bidFallbacks + s.cardFallbacks;
    const fbStr = fallbacks > 0 ? `${fallbacks}` : '0';
    const mark = focusStats && s.model.id === focusStats.model.id ? '*' : ' ';

    console.log(
      `${padL(String(idx + 1), 2)}${mark} ${padR(s.model.name, 14)} ${padR(s.model.id, 26)} ${padL(String(s.elo), 5)} ${padL(String(s.games), 6)} ${padL(`${s.wins}/${s.losses}`, 9)} ${padL(wr, 7)} ${padL(avgDiff, 7)} ${padL(bidPct, 8)} ${padL(msPerMove, 8)} ${padL(fbStr, 8)}`
    );
  });
  console.log(sep);

  // If --focus was specified, print head-to-head breakdown against every opponent
  if (focusStats) {
    console.log(`\nFace-à-face pour ${focusStats.model.name} (${focusStats.model.id}) :`);
    for (const opp of ranked) {
      if (opp.model.id === focusStats.model.id) continue;
      const rec = focusStats.h2h.get(opp.model.id);
      if (!rec) continue;
      const tot = rec.wins + rec.losses;
      const pct = tot > 0 ? ((rec.wins / tot) * 100).toFixed(1) : '0.0';
      console.log(
        `  vs ${padR(opp.model.name, 14)} ${padL(`${rec.wins}V - ${rec.losses}D`, 12)} (${padL(`${pct}%`, 6)})`
      );
    }
  }

  // Warn if any model triggered fallbacks (very helpful while implementing Markobot I!)
  const withFallbacks = ranked.filter((s) => s.bidFallbacks + s.cardFallbacks > 0);
  if (withFallbacks.length > 0) {
    const verb = withFallbacks.length === 1 ? 'a utilisé' : 'ont utilisé';
    console.log(
      `\nNote : ${withFallbacks
        .map((s) => `${s.model.name} (${s.bidFallbacks} mises, ${s.cardFallbacks} cartes)`)
        .join(', ')} ${verb} des coups de repli (non implémenté ou coup illégal).`
    );
  }
  console.log('');
}

try {
  main();
} catch (err) {
  console.error('Erreur :', err instanceof Error ? err.message : err);
  process.exit(1);
}
