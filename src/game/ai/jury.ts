import type { Houseguest, Relationship, WeekState } from '../types';
import { getCompetitionScore } from '../types';
import type { RNG } from '../rng';
import { trust, grudge } from '../relationships';
import { computeBloodOnHandsBreakdown, didTargetDirectly } from './memory';
import { storyFactorTraitBonus } from '../traits';

export interface JuryWeights {
  trustWeight: number;
  grudgeWeight: number;
  bloodOnHandsWeight: number;
  respectWeight: number;
  /** "你是一个什么样的玩家" 的叙事认同感——很多时候比单纯比赛战绩更打动陪审团 */
  storyWeight: number;
}

export const DEFAULT_JURY_WEIGHTS: JuryWeights = {
  trustWeight: 0.4,
  grudgeWeight: 0.25,
  bloodOnHandsWeight: 0.2,
  respectWeight: 0.1,
  storyWeight: 0.15,
};

export function scoreFinalistForJuror(
  juror: Houseguest,
  finalist: Houseguest,
  relationships: Relationship[],
  weeks: WeekState[],
  weights: Partial<JuryWeights> = {}
): number {
  const w = { ...DEFAULT_JURY_WEIGHTS, ...weights };

  const trustFactor = trust(relationships, juror.id, finalist.id) / 100;
  const grudgeFactor = grudge(relationships, juror.id, finalist.id) / 100;
  const bloodBreakdown = computeBloodOnHandsBreakdown(weeks, finalist.id);
  const targetedThisJuror = didTargetDirectly(weeks, finalist.id, juror.id);
  const bloodFactor = Math.min(1, bloodBreakdown.weightedScore / 5) * (targetedThisJuror ? 1.5 : 1.0);
  const respectFactor = getCompetitionScore(finalist) / 100;
  const storyFactor = finalist.narrativeAwareness / 100 + storyFactorTraitBonus(finalist.personalityTags);

  return (
    w.trustWeight * trustFactor -
    w.grudgeWeight * grudgeFactor -
    w.bloodOnHandsWeight * bloodFactor +
    w.respectWeight * respectFactor +
    w.storyWeight * storyFactor
  );
}

export function decideJuryVote(
  juror: Houseguest,
  finalists: [Houseguest, Houseguest],
  relationships: Relationship[],
  weeks: WeekState[],
  weights?: Partial<JuryWeights>
): string {
  const scoreA = scoreFinalistForJuror(juror, finalists[0], relationships, weeks, weights);
  const scoreB = scoreFinalistForJuror(juror, finalists[1], relationships, weeks, weights);
  return scoreA >= scoreB ? finalists[0].id : finalists[1].id;
}

export interface JuryVoteResult {
  juryVotes: { jurorId: string; votedForId: string }[];
  winnerId: string;
  runnerUpId: string;
}

export function tallyJuryVotes(
  jurors: Houseguest[],
  finalists: [Houseguest, Houseguest],
  relationships: Relationship[],
  weeks: WeekState[],
  rng: RNG,
  weights?: Partial<JuryWeights>
): JuryVoteResult {
  const juryVotes = jurors.map((juror) => ({
    jurorId: juror.id,
    votedForId: decideJuryVote(juror, finalists, relationships, weeks, weights),
  }));

  const counts: Record<string, number> = { [finalists[0].id]: 0, [finalists[1].id]: 0 };
  for (const v of juryVotes) {
    counts[v.votedForId] = (counts[v.votedForId] ?? 0) + 1;
  }

  let winnerId: string;
  if (counts[finalists[0].id] === counts[finalists[1].id]) {
    // 极小概率的平票边界情况（陪审团人数通常为奇数应可避免，这里仍兜底）
    winnerId = rng.pick([finalists[0].id, finalists[1].id]);
  } else {
    winnerId = counts[finalists[0].id] > counts[finalists[1].id] ? finalists[0].id : finalists[1].id;
  }
  const runnerUpId = winnerId === finalists[0].id ? finalists[1].id : finalists[0].id;

  return { juryVotes, winnerId, runnerUpId };
}
