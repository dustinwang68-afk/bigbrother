import type { Alliance, Houseguest, MemoryEventRecord, Relationship, WeekState } from '../types';
import type { RNG } from '../rng';
import { trust, grudge } from '../relationships';
import { shareAlliance, scoreCandidateForNomination, type NominationContext } from './nomination';

export interface VetoWeights {
  allianceLoyaltyWeight: number;
  trustWeight: number;
  grudgeWeight: number;
  backlashWeight: number;
}

export const DEFAULT_VETO_WEIGHTS: VetoWeights = {
  allianceLoyaltyWeight: 0.4,
  trustWeight: 0.2,
  grudgeWeight: 0.2,
  backlashWeight: 0.35,
};

const USE_VETO_THRESHOLD = 0.5;

export interface VetoContext {
  vetoHolder: Houseguest;
  nominees: [Houseguest, Houseguest];
  hoh: Houseguest;
  relationships: Relationship[];
  alliances: Alliance[];
  activeHouseguests: Houseguest[];
  weeks: WeekState[];
  hohMemory: MemoryEventRecord[];
  weights?: Partial<VetoWeights>;
}

/** 模拟：如果救下 candidate，HOH 最可能选谁当替补提名人；用于评估反噬风险。 */
function predictReplacement(context: VetoContext, savedCandidateId: string): string | null {
  // 替补候选池：除 HOH 自己、已在提名席且未被救的那位、以及被救的本人之外的所有在住选手
  const otherNominee = context.nominees.find((n) => n.id !== savedCandidateId);
  const pool = context.activeHouseguests.filter(
    (h) => h.id !== context.hoh.id && h.id !== savedCandidateId && h.id !== otherNominee?.id
  );
  if (pool.length === 0) return null;

  const nominationContext: NominationContext = {
    hoh: context.hoh,
    candidates: pool,
    relationships: context.relationships,
    alliances: context.alliances,
    hohMemory: context.hohMemory,
    weeks: context.weeks,
  };

  let best = pool[0];
  let bestScore = -Infinity;
  for (const candidate of pool) {
    const score = scoreCandidateForNomination(nominationContext, candidate);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best.id;
}

function computeUseScore(context: VetoContext, candidate: Houseguest, weights: VetoWeights): number {
  const isAlly = shareAlliance(context.vetoHolder.id, candidate.id, context.alliances) ? 1 : 0;
  const trustFactor = trust(context.relationships, context.vetoHolder.id, candidate.id) / 100;
  // 对这位提名人积怨越深，Veto 得主越不愿意出手相救——哪怕两人表面上还算信任
  const grudgeFactor = grudge(context.relationships, context.vetoHolder.id, candidate.id) / 100;

  const predictedReplacementId = predictReplacement(context, candidate.id);
  const replacementIsRisky =
    predictedReplacementId !== null &&
    (predictedReplacementId === context.vetoHolder.id ||
      shareAlliance(context.vetoHolder.id, predictedReplacementId, context.alliances));
  const backlashFactor = replacementIsRisky ? 1 : 0;

  return (
    weights.allianceLoyaltyWeight * isAlly +
    weights.trustWeight * trustFactor -
    weights.grudgeWeight * grudgeFactor -
    weights.backlashWeight * backlashFactor
  );
}

export function decideVetoUsage(
  context: VetoContext,
  rng: RNG
): { useVeto: boolean; saveId: string | null } {
  // 硬规则：自己被提名必用
  const selfNominated = context.nominees.find((n) => n.id === context.vetoHolder.id);
  if (selfNominated) {
    return { useVeto: true, saveId: selfNominated.id };
  }

  const weights = { ...DEFAULT_VETO_WEIGHTS, ...context.weights };
  const scored = context.nominees.map((n) => ({
    id: n.id,
    score: computeUseScore(context, n, weights),
  }));

  const best = scored[0].score >= scored[1].score ? scored[0] : scored[1];
  if (best.score >= USE_VETO_THRESHOLD) {
    return { useVeto: true, saveId: best.id };
  }

  void rng; // 当前分支未使用随机性（无并列场景需要打破），保留参数以符合策略接口
  return { useVeto: false, saveId: null };
}
