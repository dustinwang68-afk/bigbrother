import type { Alliance, Houseguest, MemoryEventRecord, WeekState } from '../types';
import type { Relationship } from '../types';
import { getPerceivedThreat } from '../types';
import type { RNG } from '../rng';
import { trust, grudge } from '../relationships';
import { computeBloodOnHandsBreakdown, getBetrayalCount } from './memory';
import { nominationThreatWeightMultiplier } from '../traits';

export function shareAlliance(aId: string, bId: string, alliances: Alliance[]): boolean {
  // 只看还"活着"的联盟：已经破裂（dissolved）的联盟不该在提名/Veto/投票决策里继续被当成盟友关系
  return alliances.some((a) => a.status === 'active' && a.memberIds.includes(aId) && a.memberIds.includes(bId));
}

export interface NominationWeights {
  threatWeight: number;
  allianceOppositionWeight: number;
  distrustWeight: number;
  grudgeWeight: number;
  bloodOnHandsWeight: number;
  betrayalMemoryWeight: number;
}

export const DEFAULT_NOMINATION_WEIGHTS: NominationWeights = {
  threatWeight: 0.3,
  allianceOppositionWeight: 0.2,
  distrustWeight: 0.2,
  grudgeWeight: 0.15,
  bloodOnHandsWeight: 0.05,
  betrayalMemoryWeight: 0.1,
};

export interface NominationContext {
  hoh: Houseguest;
  candidates: Houseguest[];
  relationships: Relationship[];
  alliances: Alliance[];
  hohMemory: MemoryEventRecord[];
  weeks: WeekState[];
  weights?: Partial<NominationWeights>;
}

export function scoreCandidateForNomination(context: NominationContext, candidate: Houseguest): number {
  const w = { ...DEFAULT_NOMINATION_WEIGHTS, ...context.weights };
  // "强势"性格的 HOH 提名时更看重候选人的实际竞赛实力（见 traits.ts）
  const threatWeight = w.threatWeight * nominationThreatWeightMultiplier(context.hoh.personalityTags);

  const threatFactor = getPerceivedThreat(candidate) / 100;
  const allianceOppositionFactor = shareAlliance(context.hoh.id, candidate.id, context.alliances) ? 0 : 1;
  const distrustFactor = (100 - trust(context.relationships, context.hoh.id, candidate.id)) / 100;
  const grudgeFactor = grudge(context.relationships, context.hoh.id, candidate.id) / 100;
  const bloodOnHandsFactor = Math.min(
    1,
    computeBloodOnHandsBreakdown(context.weeks, candidate.id).weightedScore / 5
  );
  const betrayalFactor = getBetrayalCount(context.hohMemory, candidate.id) > 0 ? 1 : 0;

  return (
    threatWeight * threatFactor +
    w.allianceOppositionWeight * allianceOppositionFactor +
    w.distrustWeight * distrustFactor +
    w.grudgeWeight * grudgeFactor +
    w.bloodOnHandsWeight * bloodOnHandsFactor +
    w.betrayalMemoryWeight * betrayalFactor
  );
}

const SCORE_EPSILON = 1e-6;

export function pickNominees(context: NominationContext, rng: RNG): [string, string] {
  const eligible = context.candidates.filter((c) => c.id !== context.hoh.id);
  if (eligible.length < 2) {
    throw new Error('pickNominees: 候选人不足 2 人');
  }

  const scored = eligible
    .map((c) => ({ id: c.id, score: scoreCandidateForNomination(context, c) }))
    .sort((a, b) => b.score - a.score);

  // 处理分数并列：找到第二名分数的截止线，把所有落在该截止线附近 epsilon 内的候选人
  // 都视为"并列"，用 rng 从中随机选，保证结果可复现又不总是机械地选数组里第一个。
  const secondBoundaryScore = scored[1].score;
  const tiedAtBoundary = scored.filter((s) => Math.abs(s.score - secondBoundaryScore) <= SCORE_EPSILON);

  if (tiedAtBoundary.length <= 1) {
    return [scored[0].id, scored[1].id];
  }

  const definiteTop = scored.filter((s) => s.score > secondBoundaryScore + SCORE_EPSILON);
  const needed = 2 - definiteTop.length;
  const chosenFromTie = rng.pickMany(tiedAtBoundary, needed);
  const result = [...definiteTop, ...chosenFromTie].slice(0, 2).map((s) => s.id);
  return [result[0], result[1]];
}
