import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

function randInt(max: number): number {
  if (max <= 1) return 0;
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

function decideBid(ctx: ModelBidContext): ModelBidDecision {
  const mustBid = ctx.bids.length === 0;
  const minBid = ctx.highestBid ? ctx.highestBid.amount + 1 : 1;

  if (minBid > 12) {
    return { pass: true };
  }

  // Build list of all legal bid options (pass if allowed + valid amounts 1..12)
  const options: ModelBidDecision[] = [];
  if (!mustBid) {
    options.push({ pass: true });
  }
  for (let amount = minBid; amount <= 12; amount++) {
    options.push({ pass: false, amount });
  }

  return options[randInt(options.length)];
}

function decideCard(ctx: ModelCardContext): string {
  return ctx.legalCardIds[randInt(ctx.legalCardIds.length)];
}

export const randoBot: AIModel = {
  id: 'heuristic-rando',
  name: 'Rando',
  authorModel: 'heuristic-random',
  description: 'IA purement aléatoire : joue toujours une carte valide au hasard',
  chooseBid: decideBid,
  chooseCard: decideCard,
};

export default randoBot;
