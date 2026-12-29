import type { Alliance, Houseguest, MemoryEventRecord, Relationship, Vote } from '../types';
import { getPerceivedThreat } from '../types';
import type { RNG } from '../rng';
import { trust, grudge } from '../relationships';
import { shareAlliance } from './nomination';
import { recordEvent } from './memory';
import { allyProtectionTraitMultiplier, betrayalMultiplierFromTraits } from '../traits';

export interface VotingWeights {
  allianceAlignmentWeight: number;
  distrustWeight: number;
  grudgeWeight: number;
  futureThreatWeight: number;
  allyProtectionWeight: number;
}

export const DEFAULT_VOTING_WEIGHTS: VotingWeights = {
  allianceAlignmentWeight: 0.35,
  distrustWeight: 0.2,
  grudgeWeight: 0.2,
  futureThreatWeight: 0.15,
  allyProtectionWeight: 0.1,
};

const BASE_BETRAYAL_RATE = 0.15;

export interface AllianceConsensus {
  allianceId: string;
  targetId: string;
  cohesion: number; // 0-1
}

function averageTrustWithinAlliance(alliance: Alliance, relationships: Relationship[]): number {
  const members = alliance.memberIds;
  if (members.length < 2) return 1;
  let total = 0;
  let count = 0;
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      total += trust(relationships, members[i], members[j]);
      count += 1;
    }
  }
  return count === 0 ? 1 : total / count / 100;
}

export function negotiateAllianceConsensus(
  alliance: Alliance,
  nominees: [string, string],
  relationships: Relationship[]
): AllianceConsensus {
  const votingMembers = alliance.memberIds.filter((id) => !nominees.includes(id));
  let scoreA = 0;
  let scoreB = 0;
  for (const memberId of votingMembers) {
    scoreA += (100 - trust(relationships, memberId, nominees[0])) + grudge(relationships, memberId, nominees[0]);
    scoreB += (100 - trust(relationships, memberId, nominees[1])) + grudge(relationships, memberId, nominees[1]);
  }
  const targetId = scoreA >= scoreB ? nominees[0] : nominees[1];
  return {
    allianceId: alliance.id,
    targetId,
    cohesion: averageTrustWithinAlliance(alliance, relationships),
  };
}

export interface VoteDecisionContext {
  voter: Houseguest;
  nominees: [Houseguest, Houseguest];
  relationships: Relationship[];
  alliances: Alliance[];
  weights?: Partial<VotingWeights>;
}

function scoreCandidateForVote(
  context: VoteDecisionContext,
  candidate: Houseguest,
  consensusTargetId: string | null,
  weights: VotingWeights
): number {
  const alignmentFactor = consensusTargetId === candidate.id ? 1 : 0;
  const distrustFactor = (100 - trust(context.relationships, context.voter.id, candidate.id)) / 100;
  const grudgeFactor = grudge(context.relationships, context.voter.id, candidate.id) / 100;
  const threatFactor = getPerceivedThreat(candidate) / 100;
  const allyFactor = shareAlliance(context.voter.id, candidate.id, context.alliances) ? 1 : 0;
  // "讲义气"的人对盟友的保护权重会再放大
  const allyProtectionBoost = allyProtectionTraitMultiplier(context.voter.personalityTags);

  return (
    weights.allianceAlignmentWeight * alignmentFactor +
    weights.distrustWeight * distrustFactor +
    weights.grudgeWeight * grudgeFactor +
    weights.futureThreatWeight * threatFactor -
    weights.allyProtectionWeight * allyFactor * allyProtectionBoost
  );
}

export function decideVote(
  context: VoteDecisionContext,
  consensus: AllianceConsensus | null,
  rng: RNG
): { targetId: string; betrayed: boolean } {
  const weights = { ...DEFAULT_VOTING_WEIGHTS, ...context.weights };

  const scored = context.nominees.map((n) => ({
    id: n.id,
    score: scoreCandidateForVote(context, n, consensus?.targetId ?? null, weights),
  }));
  const personalChoice = scored[0].score >= scored[1].score ? scored[0].id : scored[1].id;

  if (!consensus) {
    return { targetId: personalChoice, betrayed: false };
  }

  if (personalChoice === consensus.targetId) {
    return { targetId: consensus.targetId, betrayed: false };
  }

  const grudgeTowardConsensusTarget = grudge(context.relationships, context.voter.id, consensus.targetId) / 100;
  // 社交智力越高，越看重联盟关系网，背叛联盟共识的概率相应降低（最多降低 40%）
  const socialLoyaltyFactor = 1 - (context.voter.socialIntelligence / 100) * 0.4;
  // 性格标签：谨慎/忠诚降低背叛概率，善变/情绪化提高（见 traits.ts）
  const traitFactor = betrayalMultiplierFromTraits(context.voter.personalityTags);
  const betrayalProbability =
    BASE_BETRAYAL_RATE * (1 - consensus.cohesion) * (1 + grudgeTowardConsensusTarget) * socialLoyaltyFactor * traitFactor;

  if (rng.next() < betrayalProbability) {
    return { targetId: personalChoice, betrayed: true };
  }
  return { targetId: consensus.targetId, betrayed: false };
}

export interface BatchVoteContext {
  voters: Houseguest[]; // 不含 HOH、不含提名人（由调用方预先过滤）
  nominees: [Houseguest, Houseguest];
  relationships: Relationship[];
  alliances: Alliance[];
  week: number;
  weights?: Partial<VotingWeights>;
}

export interface BatchVoteResult {
  votes: Vote[];
  betrayals: { allianceId: string; betrayerId: string }[];
  memoryUpdates: { houseguestId: string; event: MemoryEventRecord }[];
}

export function decideAllVotes(context: BatchVoteContext, rng: RNG): BatchVoteResult {
  const nomineeIds: [string, string] = [context.nominees[0].id, context.nominees[1].id];

  const relevantAlliances = context.alliances.filter(
    (a) => a.status === 'active' && a.memberIds.some((id) => context.voters.some((v) => v.id === id))
  );
  const consensusByAlliance = new Map<string, AllianceConsensus>();
  for (const alliance of relevantAlliances) {
    consensusByAlliance.set(
      alliance.id,
      negotiateAllianceConsensus(alliance, nomineeIds, context.relationships)
    );
  }

  const votes: Vote[] = [];
  const betrayals: { allianceId: string; betrayerId: string }[] = [];
  const memoryUpdates: BatchVoteResult['memoryUpdates'] = [];

  for (const voter of context.voters) {
    const voterAlliance = relevantAlliances.find((a) => a.memberIds.includes(voter.id));
    const consensus = voterAlliance ? consensusByAlliance.get(voterAlliance.id) ?? null : null;

    const { targetId, betrayed } = decideVote(
      { voter, nominees: context.nominees, relationships: context.relationships, alliances: context.alliances, weights: context.weights },
      consensus,
      rng
    );

    votes.push({ week: context.week, voterId: voter.id, targetId });

    if (betrayed && voterAlliance) {
      betrayals.push({ allianceId: voterAlliance.id, betrayerId: voter.id });
      for (const memberId of voterAlliance.memberIds) {
        if (memberId !== voter.id) {
          memoryUpdates.push({
            houseguestId: memberId,
            event: { week: context.week, type: 'betrayed_by', actorId: voter.id },
          });
        }
      }
    }
  }

  return { votes, betrayals, memoryUpdates };
}

export function tallyVotes(votes: Vote[]): Record<string, number> {
  const tally: Record<string, number> = {};
  for (const vote of votes) {
    tally[vote.targetId] = (tally[vote.targetId] ?? 0) + 1;
  }
  return tally;
}

export function applyMemoryUpdates(
  memories: Record<string, MemoryEventRecord[]>,
  updates: BatchVoteResult['memoryUpdates']
): Record<string, MemoryEventRecord[]> {
  const next = { ...memories };
  for (const update of updates) {
    const existing = next[update.houseguestId] ?? [];
    next[update.houseguestId] = recordEvent(existing, update.event);
  }
  return next;
}
