import type { MemoryEventRecord, WeekState } from '../types';

export type MemoryEventType = MemoryEventRecord['type'];
export type MemoryEvent = MemoryEventRecord;

/** 每位选手的记忆就是一个事件数组，按 houseguestId 存在 Season.memories 里。 */
export function recordEvent(events: MemoryEventRecord[], event: MemoryEventRecord): MemoryEventRecord[] {
  return [...events, event];
}

export function getEventsByActor(
  events: MemoryEventRecord[],
  actorId: string,
  type?: MemoryEventType
): MemoryEventRecord[] {
  return events.filter((e) => e.actorId === actorId && (type ? e.type === type : true));
}

export function getBetrayalCount(events: MemoryEventRecord[], actorId: string): number {
  return getEventsByActor(events, actorId, 'betrayed_by').length;
}

export function getSaveCount(events: MemoryEventRecord[], actorId: string): number {
  return getEventsByActor(events, actorId, 'saved_by').length;
}

export interface BloodOnHandsBreakdown {
  nominationCount: number;
  evictionVoteCount: number;
  weightedScore: number;
}

/** 统计某选手历史上"主动针对别人"的客观记录（与主观记忆相对，不依赖 memory）。 */
export function computeBloodOnHandsBreakdown(weeks: WeekState[], houseguestId: string): BloodOnHandsBreakdown {
  let nominationCount = 0;
  let evictionVoteCount = 0;

  for (const week of weeks) {
    if (week.hohId === houseguestId && week.nominees.length > 0) {
      nominationCount += 1;
    }
    for (const vote of week.votes) {
      if (vote.voterId === houseguestId) {
        evictionVoteCount += 1;
      }
    }
  }

  return {
    nominationCount,
    evictionVoteCount,
    weightedScore: nominationCount * 1.0 + evictionVoteCount * 0.5,
  };
}

/** 该选手是否曾经直接针对（提名或投票驱逐）过某个特定目标。 */
export function didTargetDirectly(weeks: WeekState[], actorId: string, targetId: string): boolean {
  for (const week of weeks) {
    if (week.hohId === actorId && week.nominees.includes(targetId)) {
      return true;
    }
    if (week.votes.some((v) => v.voterId === actorId && v.targetId === targetId)) {
      return true;
    }
  }
  return false;
}
