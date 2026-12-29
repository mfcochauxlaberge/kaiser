import type { AIModel, ModelBidContext, ModelBidDecision, ModelCardContext } from './types';

/**
 * Markobot I — Modèle à implémenter à la main.
 *
 * `chooseBid(ctx)` reçoit :
 *   - ctx.seat, ctx.dealerSeat
 *   - ctx.bids, ctx.highestBid
 *   - ctx.hand (8 cartes triées)
 *   - ctx.scores, ctx.roundNumber, ctx.targetScore
 *
 * `chooseCard(ctx)` reçoit :
 *   - ctx.seat, ctx.dealerSeat, ctx.bidderSeat, ctx.bidAmount
 *   - ctx.hand, ctx.legalCardIds
 *   - ctx.trumpSuit, ctx.currentTrick, ctx.trickNumber
 *   - ctx.tricksWon, ctx.tricksHistory, ctx.playedCards
 *   - ctx.scores, ctx.roundNumber, ctx.targetScore
 *   - ctx.capturedBonusTeam, ctx.capturedPenaltyTeam
 */

function chooseBid(_ctx: ModelBidContext): ModelBidDecision {
  // TODO: Implémenter la logique de mise de Markobot I
  return { pass: true };
}

function chooseCard(_ctx: ModelCardContext): string {
  // TODO: Implémenter la logique de jeu de Markobot I
  return '';
}

export const markobot1: AIModel = {
  id: 'markobot-1',
  name: 'Markobot I',
  authorModel: 'manual-marco',
  description: 'IA expérimentale conçue à la main',
  chooseBid,
  chooseCard,
};

export default markobot1;
