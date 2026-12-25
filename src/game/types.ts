// ============================================================================
// 领域模型类型定义（纯类型，无逻辑）
// ============================================================================

export type HouseguestStatus = 'active' | 'evicted' | 'jury' | 'winner' | 'runner_up';

export interface Houseguest {
  id: string;
  name: string;
  archetype: string;
  competitionSkill: number; // 0-100
  status: HouseguestStatus;
  evictedWeek: number | null;
}

export interface Relationship {
  guestA: string;
  guestB: string;
  trustScore: number; // 0-100
  grudgeScore: number; // 0-100
}

export interface Alliance {
  id: string;
  name: string;
  isSecret: boolean;
  memberIds: string[];
}

export interface Vote {
  week: number;
  voterId: string;
  targetId: string;
}

export interface JuryMember {
  houseguestId: string;
  evictedWeek: number;
}

export type WeekPhase =
  | 'not_started'
  | 'hoh_competition'
  | 'nomination'
  | 'veto_competition'
  | 'veto_decision'
  | 'voting'
  | 'eviction'
  | 'jury_update'
  | 'week_complete'
  | 'final_jury_vote';

export interface WeekState {
  week: number;
  phase: WeekPhase;
  hohId: string | null;
  nominees: string[]; // 长度 0 或 2
  vetoCompetitors: string[]; // 长度 0 或最多 6
  vetoHolder: string | null;
  vetoUsed: boolean;
  replacementNominee: string | null;
  votes: Vote[];
  evictedId: string | null;
  isDoubleEviction: boolean;
}

export interface JuryVoteRecord {
  jurorId: string;
  votedForId: string;
}

export interface MemoryEventRecord {
  week: number;
  type: 'nominated_by' | 'saved_by' | 'voted_against_by' | 'voted_for_by' | 'betrayed_by' | 'protected_alliance';
  actorId: string;
  relatedId?: string;
}

export interface Season {
  id: string;
  name: string;
  status: 'setup' | 'in_progress' | 'completed';
  currentWeek: number;
  juryStartWeek: number; // 从第几周开始，被淘汰者进入陪审团
  houseguests: Houseguest[];
  relationships: Relationship[];
  alliances: Alliance[];
  weeks: WeekState[];
  jury: JuryMember[];
  juryVotes: JuryVoteRecord[];
  /** 每位选手的主观记忆（谁背叛过我、谁救过我），按 houseguestId 索引 */
  memories: Record<string, MemoryEventRecord[]>;
  winnerId: string | null;
  runnerUpId: string | null;
  updatedAt: string;
}

export function getActiveHouseguests(season: Season): Houseguest[] {
  return season.houseguests.filter((h) => h.status === 'active');
}

export function getCurrentWeekState(season: Season): WeekState | undefined {
  return season.weeks.find((w) => w.week === season.currentWeek);
}
