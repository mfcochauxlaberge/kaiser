import type { Env } from '../env';
import { isBidLegal } from '../kaiser';
import { arnoldBot } from './arnold';
import { claudeOpus55Med2512 } from './claude-opus-55-med-2512';
import { claudeSonnet55Med } from './claude-sonnet-55-med-2512';
import { colinBot } from './colin';
import { gem4HydroHigh2512 } from './gem-4-hydro-high-2512';
import { gem4NeonMed1225 } from './gem-4-neon-med-1225';
import { harryBot } from './harry';
import { hippyBot } from './hippy';
import { ludoBot } from './ludo';
import { markobot1 } from './markobot-1';
import { pourriBot } from './pourri';
import { rexBot } from './rex';
import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

export type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

// Static registry of all AI models in src/worker/models/
export const AI_MODELS: AIModel[] = [
  gem4NeonMed1225,
  gem4HydroHigh2512,
  claudeSonnet55Med,
  claudeOpus55Med2512,
  harryBot,
  colinBot,
  rexBot,
  arnoldBot,
  hippyBot,
  ludoBot,
  pourriBot,
  markobot1,
];

const MODEL_MAP = new Map<string, AIModel>(AI_MODELS.map((m) => [m.id, m]));

export function getAIModel(modelId: string): AIModel | null {
  return MODEL_MAP.get(modelId) ?? null;
}

/**
 * Ensures every registered AI model in models/ exists in D1 `ai_models`.
 */
export async function syncAIModelsToD1(env: Env): Promise<void> {
  const now = Date.now();
  const stmts = AI_MODELS.map((m) =>
    env.DB.prepare(
      `INSERT INTO ai_models (id, name, description, elo, created_at)
       VALUES (?, ?, ?, 1200, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description`
    ).bind(m.id, m.name, m.description, now)
  );
  if (stmts.length > 0) {
    await env.DB.batch(stmts);
  }
}

/**
 * Safe wrapper around model.chooseBid: guarantees a legal bid even if a model fails.
 */
export function safeChooseModelBid(modelId: string, ctx: ModelBidContext): ModelBidDecision {
  const model = getAIModel(modelId) ?? AI_MODELS[0];
  try {
    const decision = model.chooseBid(ctx);
    const check = isBidLegal({
      seat: ctx.seat,
      dealerSeat: ctx.dealerSeat,
      bidsCount: ctx.bids.length,
      highestBid: ctx.highestBid,
      pass: decision.pass,
      amount: decision.amount,
    });
    if (check.ok) {
      return decision;
    }
  } catch (err) {
    console.error(`AI model ${modelId} chooseBid error:`, err);
  }

  // Fallback legal bid
  if (ctx.bids.length === 0 || (ctx.seat === ctx.dealerSeat && ctx.highestBid === null)) {
    return { pass: false, amount: 1 };
  }
  return { pass: true };
}

/**
 * Safe wrapper around model.chooseCard: guarantees a legal card ID even if a model fails.
 */
export function safeChooseModelCard(modelId: string, ctx: ModelCardContext): string {
  const model = getAIModel(modelId) ?? AI_MODELS[0];
  try {
    const chosenId = model.chooseCard(ctx);
    if (ctx.legalCardIds.includes(chosenId)) {
      return chosenId;
    }
  } catch (err) {
    console.error(`AI model ${modelId} chooseCard error:`, err);
  }
  return ctx.legalCardIds[0];
}
