/**
 * claude-sonnet-55-med-2512
 * ====================
 * IA Kaiser fondée sur l'inférence d'information cachée :
 *
 *  - Les mains adverses sont ÉCHANTILLONNÉES (déterminisation) en respectant tout ce qu'un
 *    joueur peut déduire : cartes déjà jouées, nombre de cartes restantes de chacun, couleurs
 *    manquantes (un joueur qui n'a pas fourni est « coupé » dans cette couleur) et plausibilité
 *    des mises annoncées.
 *  - Mises : pour chaque main échantillonnée, on simule la manche complète (politique heuristique
 *    sans triche) avec chaque déclarant possible, puis on choisit la mise qui maximise la
 *    probabilité de gagner la partie (et pas seulement les points), en tenant compte de la
 *    surenchère probable des joueurs qui parlent après nous.
 *  - Jeu de la carte : fin de manche (≤ 5 cartes) résolue EXACTEMENT par alpha-bêta
 *    « double-dummy » avec table de transposition et élagage des cartes équivalentes ; début de
 *    manche évalué par simulations (Monte-Carlo) sur les mains échantillonnées.
 *  - La fonction d'utilité tient compte du contrat (réussite/chute), du pointage courant et de
 *    l'objectif de la partie.
 *
 * Aucune dépendance au serveur : uniquement des types partagés. Les mains cachées ne sont
 * jamais lues (le contexte ne les contient pas).
 */

import type { Card, Suit } from '../../shared/types';
import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

// ---------------------------------------------------------------------------
// Paramètres réglables
// ---------------------------------------------------------------------------

export const CFG = {
  bidSamples: 250, // mains échantillonnées pour les mises
  rollSamples: 200, // mains échantillonnées (simulations) en début de manche
  ddSamples: 100, // mains échantillonnées (résolution exacte) en fin de manche
  ddMaxHand: 5, // résolution exacte quand il reste ≤ ddMaxHand cartes en main
  ddNodeCap: 200000, // plafond de nœuds par main échantillonnée
  ddNodeBudget: 1500000, // budget total de nœuds par décision
  edge: 0.35, // probabilité d'un point de plus (notre jeu > politique heuristique)
  tau: 2.2, // tolérance de l'inférence sur les mises passées
  mu: 0.8, // marge de prudence des joueurs qui surenchérissent après nous
  rawBase: 3.4, // points attendus ≈ rawBase + rawSlope × valeur de la main (calibré par simulation)
  rawSlope: 0.65,
};

// ---------------------------------------------------------------------------
// Représentation compacte : carte = couleur*8 + puissance (0..7), main = masque 32 bits
// ---------------------------------------------------------------------------

const SUIT_LIST: Suit[] = ['FR', 'RU', 'DE', 'EN'];
const SUIT_INDEX: Record<Suit, number> = { FR: 0, RU: 1, DE: 2, EN: 3 };
const SUIT_MASK: number[] = [0x000000ff, 0x0000ff00, 0x00ff0000, 0xff000000 | 0];
const BONUS_CARD = 0; // 0 Rouge (Maréchal) : +5
const PENALTY_CARD = 16; // 0 Brun (Chancelier) : -3

const POW_THIRD = new Float64Array(34);
const POW_TWO_THIRDS = new Float64Array(34);
for (let i = 0; i < 34; i++) {
  POW_THIRD[i] = Math.pow(1 / 3, i);
  POW_TWO_THIRDS[i] = Math.pow(2 / 3, i);
}

function popc(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

function lowBit(m: number): number {
  return 31 - Math.clz32(m & -m);
}

function cardIndex(card: Card): number {
  return SUIT_INDEX[card.suit] * 8 + Number(card.rank);
}

function maskOf(cards: Card[]): number {
  let m = 0;
  for (const c of cards) m |= 1 << cardIndex(c);
  return m;
}

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeed(): number {
  return (Math.random() * 4294967296) >>> 0;
}

// ---------------------------------------------------------------------------
// Règles : gagnant d'une levée, points d'une levée
// ---------------------------------------------------------------------------

/** Indice (dans l'ordre de jeu) de la carte qui gagne actuellement parmi les n premières. */
function bestIndex(cards: Int32Array, n: number, trump: number): number {
  let best = cards[0];
  let bi = 0;
  for (let i = 1; i < n; i++) {
    const c = cards[i];
    const sc = c >> 3;
    const sb = best >> 3;
    if (sc === sb) {
      if ((c & 7) > (best & 7)) {
        best = c;
        bi = i;
      }
    } else if (sc === trump) {
      best = c;
      bi = i;
    }
  }
  return bi;
}

function trickPoints(cards: Int32Array): number {
  let pts = 1;
  for (let i = 0; i < 4; i++) {
    if (cards[i] === BONUS_CARD) pts += 5;
    else if (cards[i] === PENALTY_CARD) pts -= 3;
  }
  return pts;
}

// ---------------------------------------------------------------------------
// Valeur d'une main (heuristique) et points attendus
// ---------------------------------------------------------------------------

const POWER_W = [0.1, 0.12, 0.2, 0.32, 0.5, 0.75, 1.15, 1.75];

function suitStrength(hand: number, s: number): number {
  const sm = (hand >>> (8 * s)) & 0xff;
  if (sm === 0) return 0;
  let sum = 0;
  let n = 0;
  for (let p = 0; p < 8; p++) {
    if (sm & (1 << p)) {
      sum += POWER_W[p];
      n++;
    }
  }
  let v = sum + (n >= 4 ? (n - 3) * 0.95 : 0);
  if (s === 0 && sm & 1 && n >= 3) v += 1.6; // Maréchal protégé dans l'atout
  if (s === 2 && sm & 1) v -= 0.5; // Chancelier en atout : fardeau
  return v;
}

function handValue(hand: number): number {
  let best = -1;
  let bestS = 0;
  for (let s = 0; s < 4; s++) {
    const v = suitStrength(hand, s);
    if (v > best) {
      best = v;
      bestS = s;
    }
  }
  const trumpLen = popc((hand >>> (8 * bestS)) & 0xff);
  let hv = best * 0.9;
  for (let s = 0; s < 4; s++) {
    if (s === bestS) continue;
    const sm = (hand >>> (8 * s)) & 0xff;
    const n = popc(sm);
    if (sm & 0x80) hv += 1.0;
    if (sm & 0x40 && n >= 2) hv += 0.45;
    if (n === 0 && trumpLen >= 3) hv += 0.8;
    else if (n === 1 && trumpLen >= 3 && !(s === 0 && sm & 1)) hv += 0.35;
  }
  if (bestS !== 0 && hand & 1) hv += hand & 0x80 ? 0.8 : 0.1;
  if (bestS !== 2 && hand & (1 << 16)) {
    const dn = popc((hand >>> 16) & 0xff);
    hv += dn === 1 ? 0.3 : -0.8;
  }
  return hv;
}

function expectedRaw(hand: number): number {
  return CFG.rawBase + CFG.rawSlope * handValue(hand);
}

// ---------------------------------------------------------------------------
// Utilité : probabilité de gagner la partie après la manche
// ---------------------------------------------------------------------------

function stateValue(
  newMe: number,
  newOpp: number,
  target: number,
  declMine: boolean,
  success: boolean
): number {
  const meWin = newMe >= target;
  const oppWin = newOpp >= target;
  if (meWin && oppWin) {
    if (success) return declMine ? 1 : 0;
    if (newMe !== newOpp) return newMe > newOpp ? 1 : 0;
    return declMine ? 0 : 1;
  }
  if (meWin) return 1;
  if (oppWin) return 0;
  const remMin = Math.max(1, Math.min(target - newMe, target - newOpp));
  const sigma = 6.5 * Math.sqrt(Math.max(1, remMin / 4.5));
  return 1 / (1 + Math.exp((-1.7 * (newMe - newOpp)) / sigma));
}

function roundValue(
  rMe: number,
  declMine: boolean,
  bid: number,
  myScore: number,
  oppScore: number,
  target: number
): number {
  const rOpp = 10 - rMe;
  const declRaw = declMine ? rMe : rOpp;
  const success = declRaw >= bid;
  let dMe: number;
  let dOpp: number;
  if (declMine) {
    dMe = success ? rMe : -bid;
    dOpp = rOpp;
  } else {
    dMe = rMe;
    dOpp = success ? rOpp : -bid;
  }
  return stateValue(myScore + dMe, oppScore + dOpp, target, declMine, success);
}

function buildUtil(
  declMine: boolean,
  bid: number,
  myScore: number,
  oppScore: number,
  target: number
): Float64Array {
  const u = new Float64Array(17);
  for (let r = -3; r <= 13; r++) u[r + 3] = roundValue(r, declMine, bid, myScore, oppScore, target);
  return u;
}

// ---------------------------------------------------------------------------
// Position de jeu (simulation)
// ---------------------------------------------------------------------------

class Pos {
  hands = new Int32Array(4);
  cards = new Int32Array(4);
  curLen = 0;
  leader = 0;
  trump = -1; // -1 : pas encore défini (la 1re carte de la manche le définit)
  played = 0;
  rMe = 0; // points bruts de notre équipe déjà acquis
  myTeam = 0;

  copyFrom(o: Pos): void {
    this.hands.set(o.hands);
    this.cards.set(o.cards);
    this.curLen = o.curLen;
    this.leader = o.leader;
    this.trump = o.trump;
    this.played = o.played;
    this.rMe = o.rMe;
    this.myTeam = o.myTeam;
  }

  play(seat: number, card: number): void {
    this.hands[seat] &= ~(1 << card);
    this.played |= 1 << card;
    if (this.curLen === 0 && this.trump < 0) this.trump = card >> 3;
    this.cards[this.curLen++] = card;
    if (this.curLen === 4) {
      const bi = bestIndex(this.cards, 4, this.trump);
      const w = (this.leader + bi) & 3;
      if ((w & 1) === this.myTeam) this.rMe += trickPoints(this.cards);
      this.leader = w;
      this.curLen = 0;
    }
  }

  finished(): boolean {
    return this.curLen === 0 && (this.hands[0] | this.hands[1] | this.hands[2] | this.hands[3]) === 0;
  }
}

// ---------------------------------------------------------------------------
// Politique heuristique (sans triche) utilisée dans les simulations
// ---------------------------------------------------------------------------

/** Probabilité que la carte c ne soit pas battue par les o adversaires qui jouent encore. */
function surviveProb(unseen: number, c: number, trump: number, o: number): number {
  if (o === 0) return 1;
  const s = c >> 3;
  const p = c & 7;
  const suitUnseen = unseen & SUIT_MASK[s];
  const k = popc(((suitUnseen >>> (8 * s)) & 0xff) >>> (p + 1));
  let q = o === 1 ? POW_TWO_THIRDS[k] : POW_THIRD[k];
  if (s !== trump && trump >= 0) {
    const tU = popc(unseen & SUIT_MASK[trump]);
    if (tU > 0) {
      const ruff = POW_TWO_THIRDS[popc(suitUnseen)] * (1 - POW_TWO_THIRDS[tU]);
      q *= o === 1 ? 1 - ruff : (1 - ruff) * (1 - ruff);
    }
  }
  return q;
}

/** Première carte de la manche : on s'appuie sur notre meilleure couleur pour fixer l'atout. */
function declarerLead(hand: number): number {
  let bestS = 0;
  let bestV = -1;
  for (let s = 0; s < 4; s++) {
    const v = suitStrength(hand, s);
    if (v > bestV) {
      bestV = v;
      bestS = s;
    }
  }
  const sm = (hand >>> (8 * bestS)) & 0xff;
  for (let p = 7; p >= 0; p--) {
    if (sm & (1 << p)) {
      const c = bestS * 8 + p;
      if (c !== BONUS_CARD && c !== PENALTY_CARD) return c;
    }
  }
  return bestS * 8 + (31 - Math.clz32(sm));
}

function policyPick(pos: Pos, seat: number): number {
  const hand = pos.hands[seat];
  const n = pos.curLen;
  const cards = pos.cards;
  let legal = hand;
  if (n > 0) {
    const lm = hand & SUIT_MASK[cards[0] >> 3];
    if (lm !== 0) legal = lm;
  }
  if ((legal & (legal - 1)) === 0) return lowBit(legal);

  const trump = pos.trump;
  const unseen = ~(hand | pos.played);
  let bestCard = -1;
  let bestScore = -1e9;

  if (n === 0) {
    // Entame
    for (let m = legal; m !== 0; m &= m - 1) {
      const c = lowBit(m);
      const s = c >> 3;
      const p = c & 7;
      const suitUnseen = unseen & SUIT_MASK[s];
      const k = popc(((suitUnseen >>> (8 * s)) & 0xff) >>> (p + 1));
      let q = POW_THIRD[k];
      if (s !== trump && trump >= 0) {
        const tU = popc(unseen & SUIT_MASK[trump]);
        if (tU > 0) {
          const ruff = POW_TWO_THIRDS[popc(suitUnseen)] * (1 - POW_TWO_THIRDS[tU]);
          q *= (1 - ruff) * (1 - ruff);
        }
      }
      const P = q + (1 - q) * 0.12;
      let tv = 1;
      if (c === BONUS_CARD) tv += 5;
      else if (c === PENALTY_CARD) tv -= 3;
      let sc = (2 * P - 1) * tv + 0.35 * P - 0.1 * p * (1 - P);
      if (s === trump && P < 0.6) sc -= 0.35;
      if (sc > bestScore) {
        bestScore = sc;
        bestCard = c;
      }
    }
    return bestCard;
  }

  // Suite
  const bi = bestIndex(cards, n, trump);
  const bestCur = cards[bi];
  const winnerSeat = (pos.leader + bi) & 3;
  const partnerWinning = winnerSeat === ((seat + 2) & 3);
  let baseTv = 1;
  for (let i = 0; i < n; i++) {
    if (cards[i] === BONUS_CARD) baseTv += 5;
    else if (cards[i] === PENALTY_CARD) baseTv -= 3;
  }
  const remaining = 3 - n;
  let o = 0;
  for (let j = 1; j <= remaining; j++) if (((seat + j) & 1) !== (seat & 1)) o++;
  const partnerAfter = remaining >= 2;
  const bs = bestCur >> 3;
  const bp = bestCur & 7;
  const partnerSurvive = partnerWinning ? surviveProb(unseen, bestCur, trump, o) : 0;

  for (let m = legal; m !== 0; m &= m - 1) {
    const c = lowBit(m);
    const s = c >> 3;
    const p = c & 7;
    const beats = s === bs ? p > bp : s === trump;
    let tv = baseTv;
    if (c === BONUS_CARD) tv += 5;
    else if (c === PENALTY_CARD) tv -= 3;
    let P: number;
    if (beats) P = surviveProb(unseen, c, trump, o);
    else if (partnerWinning) P = partnerSurvive;
    else P = partnerAfter ? 0.08 : 0;
    let sc = (2 * P - 1) * tv - 0.1 * p - (s === trump ? 0.3 : 0);
    if (beats) sc += 0.2 * P;
    if (sc > bestScore) {
      bestScore = sc;
      bestCard = c;
    }
  }
  return bestCard;
}

function playOut(pos: Pos): number {
  while (!pos.finished()) {
    const seat = (pos.leader + pos.curLen) & 3;
    const card =
      pos.trump < 0 ? declarerLead(pos.hands[seat]) : policyPick(pos, seat);
    pos.play(seat, card);
  }
  return pos.rMe;
}

// ---------------------------------------------------------------------------
// Élagage des cartes équivalentes (même couleur, adjacentes parmi les cartes restantes)
// ---------------------------------------------------------------------------

function pruneEquivalent(legal: number, hand: number, rel: number): number {
  let keep = 0;
  for (let s = 0; s < 4; s++) {
    const lb = (legal >>> (8 * s)) & 0xff;
    if (lb === 0) continue;
    const hb = (hand >>> (8 * s)) & 0xff;
    const others = ((rel >>> (8 * s)) & 0xff) & ~hb;
    let lastP = -1;
    let lastSpecial = false;
    for (let p = 7; p >= 0; p--) {
      if (!(lb & (1 << p))) continue;
      const c = s * 8 + p;
      const special = c === BONUS_CARD || c === PENALTY_CARD;
      let merge = false;
      if (lastP >= 0 && !special && !lastSpecial) {
        const between = ((1 << lastP) - (1 << (p + 1))) & 0xff;
        if ((others & between) === 0) merge = true;
      }
      if (!merge) {
        keep |= 1 << c;
        lastP = p;
        lastSpecial = special;
      }
    }
  }
  return keep | 0;
}

// ---------------------------------------------------------------------------
// Résolution exacte (double-dummy) : alpha-bêta + table de transposition
// ---------------------------------------------------------------------------

interface DDState {
  hands: Int32Array;
  cards: Int32Array;
  curLen: number;
  leader: number;
  trump: number;
  myTeam: number;
  rMe: number;
  util: Float64Array;
  nodes: number;
  cap: number;
  aborted: boolean;
  tt: Map<string, Float64Array>;
  moveBuf: Int32Array;
  scoreBuf: Float64Array;
}

function ddSearch(st: DDState, alpha: number, beta: number, ply: number): number {
  if (++st.nodes > st.cap) {
    st.aborted = true;
    return 0.5;
  }
  const hands = st.hands;
  const curLen = st.curLen;
  const turn = (st.leader + curLen) & 3;

  let key = '';
  if (curLen === 0) {
    key = hands[0] + ',' + hands[1] + ',' + hands[2] + ',' + hands[3] + ',' + st.leader + ',' + st.rMe;
    const e = st.tt.get(key);
    if (e !== undefined) {
      if (e[0] >= beta) return e[0];
      if (e[1] <= alpha) return e[1];
      if (e[0] > alpha) alpha = e[0];
      if (e[1] < beta) beta = e[1];
      if (alpha >= beta) return e[0];
    }
  }
  const aN = alpha;
  const bN = beta;

  const hand = hands[turn];
  let legal = hand;
  let curMask = 0;
  for (let i = 0; i < curLen; i++) curMask |= 1 << st.cards[i];
  let bestCur = -1;
  if (curLen > 0) {
    const lm = hand & SUIT_MASK[st.cards[0] >> 3];
    if (lm !== 0) legal = lm;
    bestCur = st.cards[bestIndex(st.cards, curLen, st.trump)];
  }
  const rel = hands[0] | hands[1] | hands[2] | hands[3] | curMask;
  const keep = pruneEquivalent(legal, hand, rel);

  // Génération + tri (insertion) des coups
  const base = ply * 8;
  const mb = st.moveBuf;
  const sb = st.scoreBuf;
  let nm = 0;
  for (let m = keep; m !== 0; m &= m - 1) {
    const c = lowBit(m);
    const p = c & 7;
    let sc: number;
    if (curLen === 0) sc = p;
    else {
      const s = c >> 3;
      const bs = bestCur >> 3;
      const beats = s === bs ? p > (bestCur & 7) : s === st.trump;
      sc = beats ? 100 - p : -p;
    }
    let i = nm++;
    while (i > 0 && sb[base + i - 1] < sc) {
      sb[base + i] = sb[base + i - 1];
      mb[base + i] = mb[base + i - 1];
      i--;
    }
    sb[base + i] = sc;
    mb[base + i] = c;
  }

  const maximizing = (turn & 1) === st.myTeam;
  let best = maximizing ? -1 : 2;
  for (let mi = 0; mi < nm; mi++) {
    const c = mb[base + mi];
    hands[turn] = hand & ~(1 << c);
    st.cards[curLen] = c;
    let v: number;
    if (curLen === 3) {
      const prevR = st.rMe;
      const prevLeader = st.leader;
      const bi = bestIndex(st.cards, 4, st.trump);
      const w = (prevLeader + bi) & 3;
      if ((w & 1) === st.myTeam) st.rMe += trickPoints(st.cards);
      st.leader = w;
      st.curLen = 0;
      if ((hands[0] | hands[1] | hands[2] | hands[3]) === 0) v = st.util[st.rMe + 3];
      else v = ddSearch(st, alpha, beta, ply + 1);
      st.rMe = prevR;
      st.leader = prevLeader;
      st.curLen = 3;
    } else {
      st.curLen = curLen + 1;
      v = ddSearch(st, alpha, beta, ply + 1);
      st.curLen = curLen;
    }
    hands[turn] = hand;
    if (st.aborted) return 0.5;
    if (maximizing) {
      if (v > best) best = v;
      if (best > alpha) alpha = best;
    } else {
      if (v < best) best = v;
      if (best < beta) beta = best;
    }
    if (alpha >= beta) break;
  }

  if (key !== '') {
    let e = st.tt.get(key);
    if (e === undefined) {
      e = new Float64Array([0, 1]);
      st.tt.set(key, e);
    }
    if (best <= aN) e[1] = Math.min(e[1], best);
    else if (best >= bN) e[0] = Math.max(e[0], best);
    else {
      e[0] = best;
      e[1] = best;
    }
  }
  return best;
}

function makeDDState(util: Float64Array, myTeam: number, cap: number): DDState {
  return {
    hands: new Int32Array(4),
    cards: new Int32Array(4),
    curLen: 0,
    leader: 0,
    trump: -1,
    myTeam,
    rMe: 0,
    util,
    nodes: 0,
    cap,
    aborted: false,
    tt: new Map(),
    moveBuf: new Int32Array(34 * 8),
    scoreBuf: new Float64Array(34 * 8),
  };
}

// ---------------------------------------------------------------------------
// Échantillonnage des mains cachées
// ---------------------------------------------------------------------------

function sampleHands(
  rng: () => number,
  unknown: number[],
  caps: number[],
  voids: number[],
  me: number,
  myHand: number
): Int32Array {
  const allowed = [0, 0, 0, 0];
  for (let s = 0; s < 4; s++) {
    for (let j = 0; j < 4; j++) if (j !== me && !((voids[j] >> s) & 1)) allowed[s]++;
  }
  const order = unknown.slice();

  for (let pass = 0; pass < 2; pass++) {
    const useVoids = pass === 0;
    const attempts = useVoids ? 30 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      for (let i = order.length - 1; i > 0; i--) {
        const k = Math.floor(rng() * (i + 1));
        const t = order[i];
        order[i] = order[k];
        order[k] = t;
      }
      if (useVoids) order.sort((a, b) => allowed[a >> 3] - allowed[b >> 3]);
      const rem = caps.slice();
      const hands = new Int32Array(4);
      hands[me] = myHand;
      let ok = true;
      for (let i = 0; i < order.length; i++) {
        const c = order[i];
        const s = c >> 3;
        let total = 0;
        for (let j = 0; j < 4; j++) {
          if (j !== me && rem[j] > 0 && (!useVoids || !((voids[j] >> s) & 1))) total += rem[j];
        }
        if (total === 0) {
          if (useVoids) {
            ok = false;
            break;
          }
          // Repli ultime : n'importe quel adversaire
          let j2 = (me + 1 + Math.floor(rng() * 3)) & 3;
          if (j2 === me) j2 = (me + 1) & 3;
          hands[j2] |= 1 << c;
          continue;
        }
        let r = rng() * total;
        let pick = -1;
        for (let j = 0; j < 4; j++) {
          if (j !== me && rem[j] > 0 && (!useVoids || !((voids[j] >> s) & 1))) {
            pick = j;
            r -= rem[j];
            if (r <= 0) break;
          }
        }
        hands[pick] |= 1 << c;
        rem[pick]--;
      }
      if (ok) return hands;
    }
  }
  // Ne devrait jamais arriver : distribution aléatoire simple
  const hands = new Int32Array(4);
  hands[me] = myHand;
  for (let i = 0; i < order.length; i++) {
    hands[(me + 1 + (i % 3)) & 3] |= 1 << order[i];
  }
  return hands;
}

// ---------------------------------------------------------------------------
// Mises
// ---------------------------------------------------------------------------

function decideBidInner(ctx: ModelBidContext): ModelBidDecision {
  const me = ctx.seat;
  const myTeam = me & 1;
  const dealer = ctx.dealerSeat;
  const hand = maskOf(ctx.hand);
  const spoken = ctx.bids.length;
  const highest = ctx.highestBid;
  const canPass = spoken > 0 && !(me === dealer && highest === null);
  const minBid = highest ? highest.amount + 1 : 1;

  const options: number[] = [];
  if (canPass) options.push(0);
  for (let b = minBid; b <= 12; b++) options.push(b);
  if (options.length === 0) return { pass: true };
  if (options.length === 1) {
    return options[0] === 0 ? { pass: true } : { pass: false, amount: options[0] };
  }

  // Mises précédentes (avec la mise minimale qui était exigée à ce moment-là)
  const priors: Array<{ seat: number; pass: boolean; amount: number; minLegal: number }> = [];
  let curAmt = 0;
  for (const e of ctx.bids) {
    const min = curAmt === 0 ? 1 : curAmt + 1;
    priors.push({ seat: e.seat, pass: e.pass, amount: e.amount, minLegal: min });
    if (!e.pass) curAmt = e.amount;
  }

  const later: number[] = [];
  for (let i = 1; i <= 3 - spoken; i++) later.push((me + i) & 3);

  const unknown: number[] = [];
  for (let c = 0; c < 32; c++) if (!(hand & (1 << c))) unknown.push(c);

  const target = ctx.targetScore;
  const myScore = ctx.scores[myTeam];
  const oppScore = ctx.scores[1 - myTeam];

  const rng = makeRng(randomSeed());
  const work = new Pos();
  const sums = new Float64Array(options.length);
  const hands = new Int32Array(4);
  const rhat = [0, 0, 0, 0];
  const others = [(me + 1) & 3, (me + 2) & 3, (me + 3) & 3];
  let accepted = 0;
  let attempts = 0;
  const maxAttempts = CFG.bidSamples * 25;

  while (accepted < CFG.bidSamples && attempts < maxAttempts) {
    attempts++;
    // Distribution aléatoire des 24 cartes inconnues
    for (let i = unknown.length - 1; i > 0; i--) {
      const k = Math.floor(rng() * (i + 1));
      const t = unknown[i];
      unknown[i] = unknown[k];
      unknown[k] = t;
    }
    hands[me] = hand;
    for (let oi = 0; oi < 3; oi++) {
      let m = 0;
      for (let i = 0; i < 8; i++) m |= 1 << unknown[oi * 8 + i];
      hands[others[oi]] = m;
      rhat[others[oi]] = expectedRaw(m);
    }

    // Plausibilité des mises passées (rejet probabiliste)
    const plain = attempts > maxAttempts / 2 && accepted < 10;
    if (!plain) {
      let acc = 1;
      for (const pr of priors) {
        const j = pr.seat;
        if (j === me) continue;
        let x: number;
        if (!pr.pass) x = (pr.amount - 1 - rhat[j]) / CFG.tau;
        else x = (rhat[j] - (pr.minLegal + 1.5)) / CFG.tau;
        if (x > 0) acc *= Math.exp(-0.5 * x * x);
      }
      if (rng() > acc) continue;
    }
    accepted++;

    const cache = [-100, -100, -100, -100];
    const getR = (seat: number): number => {
      if (cache[seat] !== -100) return cache[seat];
      work.hands.set(hands);
      work.cards.fill(0);
      work.curLen = 0;
      work.leader = seat;
      work.trump = -1;
      work.played = 0;
      work.rMe = 0;
      work.myTeam = myTeam;
      let r = playOut(work);
      if (rng() < CFG.edge) r += 1;
      if (r > 13) r = 13;
      cache[seat] = r;
      return r;
    };

    for (let oi = 0; oi < options.length; oi++) {
      const a = options[oi];
      let curSeat = highest ? highest.seat : -1;
      let cAmt = highest ? highest.amount : 0;
      if (a > 0) {
        curSeat = me;
        cAmt = a;
      }
      for (const j of later) {
        const min = cAmt === 0 ? 1 : cAmt + 1;
        if (min > 12) continue;
        let need = rhat[j] - CFG.mu;
        if (curSeat >= 0 && curSeat !== j && ((curSeat ^ j) & 1) === 0) need -= 1.0;
        if (need >= min) {
          curSeat = j;
          cAmt = min;
        }
      }
      if (curSeat < 0) {
        curSeat = (dealer + 1) & 3;
        cAmt = 1;
      }
      const r = getR(curSeat);
      sums[oi] += roundValue(r, ((curSeat & 1) === myTeam), cAmt, myScore, oppScore, target);
    }
  }

  if (accepted === 0) {
    // Repli : miser le minimum si la main est correcte, sinon passer si possible
    if (canPass && expectedRaw(hand) < minBid + 0.5) return { pass: true };
    return { pass: false, amount: minBid };
  }

  let bestIdx = 0;
  let bestAvg = sums[0] / accepted;
  for (let oi = 1; oi < options.length; oi++) {
    const avg = sums[oi] / accepted;
    if (avg > bestAvg + 0.0015) {
      bestAvg = avg;
      bestIdx = oi;
    }
  }
  const choice = options[bestIdx];
  return choice === 0 ? { pass: true } : { pass: false, amount: choice };
}

function decideBid(ctx: ModelBidContext): ModelBidDecision {
  try {
    return decideBidInner(ctx);
  } catch {
    const highest = ctx.highestBid;
    const first = ctx.bids.length === 0;
    if (first) return { pass: false, amount: 1 };
    if (ctx.seat === ctx.dealerSeat && highest === null) return { pass: false, amount: 1 };
    return { pass: true };
  }
}

// ---------------------------------------------------------------------------
// Jeu de la carte
// ---------------------------------------------------------------------------

function decideCardInner(ctx: ModelCardContext): string {
  const me = ctx.seat;
  const myTeam = me & 1;
  const myCards = ctx.hand;
  const hand = maskOf(myCards);
  const idOf = (idx: number): string => {
    for (const c of myCards) if (cardIndex(c) === idx) return c.id;
    return ctx.legalCardIds[0];
  };

  let legal = 0;
  for (const c of myCards) if (ctx.legalCardIds.includes(c.id)) legal |= 1 << cardIndex(c);
  if (legal === 0) legal = hand;
  if ((legal & (legal - 1)) === 0) return idOf(lowBit(legal));

  // Cartes jouées cette manche + couleurs manquantes
  let played = 0;
  for (const c of ctx.playedCards) played |= 1 << cardIndex(c);
  const voids = [0, 0, 0, 0];
  const noteTrick = (tcs: Array<{ seat: number; card: Card }>): void => {
    if (tcs.length === 0) return;
    const lead = SUIT_INDEX[tcs[0].card.suit];
    for (let i = 0; i < tcs.length; i++) {
      played |= 1 << cardIndex(tcs[i].card);
      if (i > 0 && SUIT_INDEX[tcs[i].card.suit] !== lead) voids[tcs[i].seat] |= 1 << lead;
    }
  };
  for (const t of ctx.tricksHistory) if (t.roundNumber === ctx.roundNumber) noteTrick(t.cards);
  noteTrick(ctx.currentTrick);

  const curLen = ctx.currentTrick.length;
  const trump = ctx.trumpSuit ? SUIT_INDEX[ctx.trumpSuit] : -1;
  const leader = curLen > 0 ? ctx.currentTrick[0].seat : me;

  const rBase =
    ctx.tricksWon[myTeam] +
    (ctx.capturedBonusTeam === myTeam ? 5 : 0) -
    (ctx.capturedPenaltyTeam === myTeam ? 3 : 0);

  const declSeat = ctx.bidderSeat;
  const declMine = (declSeat & 1) === myTeam;
  const util = buildUtil(
    declMine,
    ctx.bidAmount,
    ctx.scores[myTeam],
    ctx.scores[1 - myTeam],
    ctx.targetScore
  );

  // Cartes inconnues et capacités
  const unknown: number[] = [];
  for (let c = 0; c < 32; c++) if (!(hand & (1 << c)) && !(played & (1 << c))) unknown.push(c);
  const caps = [0, 0, 0, 0];
  const playedInTrick = [false, false, false, false];
  for (const tc of ctx.currentTrick) playedInTrick[tc.seat] = true;
  for (let j = 0; j < 4; j++) {
    if (j === me) continue;
    caps[j] = 8 - (ctx.trickNumber - 1) - (playedInTrick[j] ? 1 : 0);
  }

  const n = popc(hand);
  const rootMask = pruneEquivalent(legal, hand, ~played);
  const moves: number[] = [];
  for (let m = rootMask; m !== 0; m &= m - 1) moves.push(lowBit(m));
  if (moves.length === 1) return idOf(moves[0]);

  // Plausibilité du contrat annoncé (1re levée uniquement) : on rejette les mains trop faibles
  let declLed = 0;
  if (ctx.trickNumber === 1 && declSeat !== me) {
    for (const tc of ctx.currentTrick) if (tc.seat === declSeat) declLed |= 1 << cardIndex(tc.card);
  }
  const checkDecl = ctx.trickNumber === 1 && declSeat !== me;

  const root = new Pos();
  root.cards.fill(0);
  for (let i = 0; i < curLen; i++) root.cards[i] = cardIndex(ctx.currentTrick[i].card);
  root.curLen = curLen;
  root.leader = leader;
  root.trump = trump;
  root.played = played;
  root.rMe = rBase;
  root.myTeam = myTeam;

  const useDD = n <= CFG.ddMaxHand;
  const wanted = useDD ? CFG.ddSamples : CFG.rollSamples;
  const rng = makeRng(randomSeed());
  const work = new Pos();
  const pos2 = new Pos();
  const sums = new Float64Array(moves.length);
  let accepted = 0;
  let attempts = 0;
  const maxAttempts = wanted * 20;
  let totalNodes = 0;

  while (accepted < wanted && attempts < maxAttempts) {
    attempts++;
    const hands = sampleHands(rng, unknown, caps, voids, me, hand);

    if (checkDecl && attempts <= maxAttempts / 2) {
      const rh = expectedRaw(hands[declSeat] | declLed);
      const x = (ctx.bidAmount - 1 - rh) / CFG.tau;
      if (x > 0 && rng() > Math.exp(-0.5 * x * x)) continue;
    }
    accepted++;
    root.hands.set(hands);

    let vals: Float64Array | null = null;
    if (useDD) {
      const st = makeDDState(util, myTeam, CFG.ddNodeCap);
      vals = new Float64Array(moves.length);
      for (let mi = 0; mi < moves.length; mi++) {
        pos2.copyFrom(root);
        pos2.play(me, moves[mi]);
        if (pos2.finished()) {
          vals[mi] = util[pos2.rMe + 3];
          continue;
        }
        st.hands.set(pos2.hands);
        st.cards.set(pos2.cards);
        st.curLen = pos2.curLen;
        st.leader = pos2.leader;
        st.trump = pos2.trump;
        st.rMe = pos2.rMe;
        vals[mi] = ddSearch(st, -1, 2, 0);
        if (st.aborted) {
          vals = null;
          break;
        }
      }
      totalNodes += st.nodes;
    }
    if (vals === null) {
      vals = new Float64Array(moves.length);
      for (let mi = 0; mi < moves.length; mi++) {
        work.copyFrom(root);
        work.play(me, moves[mi]);
        vals[mi] = util[playOut(work) + 3];
      }
    }
    for (let mi = 0; mi < moves.length; mi++) sums[mi] += vals[mi];

    if (useDD && totalNodes > CFG.ddNodeBudget && accepted >= 12) break;
  }

  if (accepted === 0) return idOf(moves[0]);

  let bestIdx = 0;
  let bestVal = -1;
  for (let mi = 0; mi < moves.length; mi++) {
    // Départage : à valeur égale, on conserve les cartes fortes (on joue la plus basse)
    const v = sums[mi] / accepted - 1e-6 * (moves[mi] & 7);
    if (v > bestVal) {
      bestVal = v;
      bestIdx = mi;
    }
  }
  return idOf(moves[bestIdx]);
}

function decideCard(ctx: ModelCardContext): string {
  try {
    return decideCardInner(ctx);
  } catch {
    // Repli sûr : la plus basse carte légale
    let bestId = ctx.legalCardIds[0];
    let bestP = 99;
    for (const c of ctx.hand) {
      if (ctx.legalCardIds.includes(c.id) && Number(c.rank) < bestP) {
        bestP = Number(c.rank);
        bestId = c.id;
      }
    }
    return bestId;
  }
}

export const claudeSonnet55Med: AIModel = {
  id: 'claude-sonnet-55-med-2512',
  name: 'Sonny',
  authorModel: 'claude-sonnet-55-med-2512',
  description:
    'IA Kaiser : inférence des mains cachées, simulations de manche et résolution exacte des fins de manche',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export const __internals = {
  CFG,
  decideBidInner,
  decideCardInner,
  Pos,
  playOut,
  handValue,
  expectedRaw,
  declarerLead,
  policyPick,
  roundValue,
  maskOf,
  cardIndex,
  SUIT_LIST,
};

export default claudeSonnet55Med;
