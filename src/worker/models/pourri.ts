import { isBidLegal, RANK_POWER } from '../kaiser';
import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

function randInt(max: number): number {
  if (max <= 1) return 0;
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const mustBid = ctx.bids.length === 0;
  const highCount = ctx.hand.filter((c) => RANK_POWER[c.rank] >= 5).length;

  // Noisy, weak valuation: sometimes overbids or underbids erratically
  const noise = randInt(5) - 2; // -2..+2
  const rawEstimate = Math.max(1, Math.min(10, 3 + highCount + noise));
  const minLegal = ctx.highestBid ? ctx.highestBid.amount + 1 : 4;

  // Often passes even on decent hands, or bids too high on weak hands
  if (rawEstimate >= minLegal && randInt(100) < 65) {
    const amount = Math.min(10, minLegal + (randInt(100) < 25 ? 1 : 0));
    const check = isBidLegal({
      seat: ctx.seat,
      dealerSeat: ctx.dealerSeat,
      bidsCount: ctx.bids.length,
      highestBid: ctx.highestBid,
      pass: false,
      amount,
    });
    if (check.ok) {
      return { pass: false, amount };
    }
  }

  if (mustBid) {
    const forced = Math.max(1, Math.min(6, 2 + randInt(5)));
    return { pass: false, amount: forced };
  }

  return { pass: true };
}

function decideCard(ctx: ModelCardContext): string {
  const legal = ctx.hand.filter((c) => ctx.legalCardIds.includes(c.id));
  if (legal.length <= 1) return legal[0]?.id ?? ctx.legalCardIds[0];

  const roll = randInt(100);

  // 60% of the time: pick a completely random legal card
  if (roll < 60) {
    return legal[randInt(legal.length)].id;
  }

  // 20% of the time: blindly throw the highest rank card (often wasting 7s/trumps)
  if (roll < 80) {
    const byHigh = [...legal].sort((a, b) => RANK_POWER[b.rank] - RANK_POWER[a.rank]);
    return byHigh[0].id;
  }

  // 20% of the time: blindly play the lowest rank card (even if +5 is on the table or it's 0FR!)
  const byLow = [...legal].sort((a, b) => RANK_POWER[a.rank] - RANK_POWER[b.rank]);
  return byLow[0].id;
}

export const pourriBot: AIModel = {
  id: 'heuristic-pourri',
  name: 'Pourri',
  authorModel: 'heuristic-weak',
  description: 'IA faible au jeu imprévisible',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default pourriBot;
