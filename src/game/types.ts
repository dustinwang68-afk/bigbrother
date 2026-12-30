// ============================================================================
// 领域模型类型定义（纯类型，无逻辑）
// ============================================================================

import { competitionScoreTraitBonus, threatPerceptionTraitAdjustment } from './traits';

export type HouseguestStatus = 'active' | 'evicted' | 'jury' | 'winner' | 'runner_up';

/**
 * 房客库中的档案（跨赛季持久保存，独立于任何一季的游戏数据）。
 * 每次把房客加入某一季时，会从这里复制一份快照（见 Houseguest），
 * 赛季内的数值变化（好感度、仇恨值等不直接存在这里）不会反向影响库里的原始档案，
 * 这样同一位房客可以反复参加"全明星"赛季，每次都是一份独立的快照。
 */
export interface HouseguestProfile {
  id: string;
  name: string;
  age: number;
  occupation: string; // 职业
  personality: string; // 性格描述（自由文本，仅展示用，如"好胜、敏感、重情义"）
  /** 结构化性格标签（见 traits.ts），真正参与游戏内决策计算 */
  personalityTags: string[];
  hobbies: string; // 爱好（自由文本，关键词匹配会影响自由活动日好感度与心情，见 traits.ts）
  avatarDataUrl: string | null; // 圆形裁剪后的头像，base64 data URL
  /** 六维能力值（0-100），对应《老大哥》所需的六种核心素质 */
  physical: number; // 体能/竞赛能力
  socialIntelligence: number; // 社交智力：读人、共情、信息管理
  strategy: number; // 策略思维：规划路径、结盟/背叛的判断
  threatManagement: number; // 威胁管理与自我调节：让自己显得没那么有威胁
  adaptability: number; // 适应力与韧性：应对突发赛制/被孤立后的恢复力
  narrativeAwareness: number; // 叙事意识与人设感知：能否让陪审团"共情"自己的游戏线
  createdAt: string;
  updatedAt: string;
  /** 历史参赛记录：参加过的赛季 id 列表，用于全明星赛季筛选/展示 */
  seasonHistory: string[];
}

/** 房客在某一季里的游戏内快照：复制自 HouseguestProfile + 本季专属的游戏状态 */
export interface Houseguest {
  id: string;
  poolProfileId: string | null; // 对应房客库档案 id（理论上总是有值；为空代表历史数据迁移前的旧记录）
  name: string;
  age: number;
  occupation: string;
  personality: string;
  personalityTags: string[];
  hobbies: string;
  avatarDataUrl: string | null;
  /** 六维能力值（0-100），含义同 HouseguestProfile */
  physical: number;
  socialIntelligence: number;
  strategy: number;
  threatManagement: number;
  adaptability: number;
  narrativeAwareness: number;
  status: HouseguestStatus;
  evictedWeek: number | null;
  /** 当前所在房间 id（供房屋可视化使用，自由活动阶段会变化） */
  currentRoom?: string;
  /** 本周分配到的"床位"房间：HOH 固定是 HOH 房，其他人随机分到 2 楼某间卧室；
   * 夜间（休息时段）大家会回到这里睡觉，白天仍然可以自由闲逛 */
  homeRoomId?: string;
  /** 心情 0-100，影响状态显示与（未来）决策倾向 */
  mood: number;
  /** 饱腹感 0-100，长期过低会持续拖累心情 */
  satiety: number;
  /** 本周是否为贫民（保卫战失败者）：没有正常食物与洗澡权利，心情/饱腹感每天衰减更快 */
  isHaveNot: boolean;
}

export const INITIAL_MOOD = 70;
export const INITIAL_SATIETY = 70;

/** 在住房客人数低于这个数字后，不再进行保卫战 / 不再有贫民 */
export const HAVE_NOT_MIN_ACTIVE_HOUSEGUESTS = 8;

export function clampStat(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** 竞赛/受尊重程度所用的综合实力分：体能权重最高，策略思维其次，
 * 社交智力（读懂规则/搭档节奏）和适应力（应对突发赛制）各有一定加成；
 * "好胜"性格标签会再加一点分（见 traits.ts） */
export function getCompetitionScore(h: Houseguest): number {
  return (
    h.physical * 0.45 +
    h.strategy * 0.25 +
    h.socialIntelligence * 0.1 +
    h.adaptability * 0.2 +
    competitionScoreTraitBonus(h.personalityTags)
  );
}

/** "看起来有多大威胁"：实力相近时，威胁管理/自我调节更强的人（以及"精于算计"的性格）
 * 会刻意显得没那么张扬，不容易被当成"必须优先除掉"的目标；"张扬"则相反——
 * HOH 提名和投票时用这个而不是纯实力分 */
export function getPerceivedThreat(h: Houseguest): number {
  return Math.max(
    0,
    getCompetitionScore(h) - h.threatManagement * 0.3 - threatPerceptionTraitAdjustment(h.personalityTags)
  );
}

export interface Relationship {
  guestA: string;
  guestB: string;
  trustScore: number; // 0-100
  grudgeScore: number; // 0-100
}

/** 联盟成员背叛联盟共识投票的记录（投给了联盟本该保的人） */
export interface AllianceBetrayalRecord {
  week: number;
  betrayerId: string;
  targetId: string; // 背叛者当周实际投票驱逐的那个人
}

export interface Alliance {
  id: string;
  name: string;
  isSecret: boolean;
  memberIds: string[];
  /** 发起人（最早促成这个联盟的那位房客） */
  founderId: string;
  /** 联盟成立的周数 */
  formedWeek: number;
  /** active = 仍然存续；dissolved = 因背叛/信任崩盘已经名存实亡 */
  status: 'active' | 'dissolved';
  betrayals: AllianceBetrayalRecord[];
  /** 每位成员是第几周加入的（创始成员记为 formedWeek）；旧存档没有这个字段时按 formedWeek 兜底 */
  joinedWeek?: Record<string, number>;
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
  | 'freeroam' // 第 3 / 6 天的自由活动日，没有赛制节点，仅供房客闲逛
  | 'safety_competition' // 第 3 天的保卫战，输家本周成为贫民（住贫民房，无食物/洗澡权利）
  | 'veto_competition'
  | 'veto_decision'
  | 'voting'
  | 'eviction'
  | 'jury_update'
  | 'week_complete'
  // 剩 3 人时的终极 HOH 三连赛（分三天进行）+ 终极 HOH 驱逐决定
  | 'final_hoh_part1'
  | 'final_hoh_part2'
  | 'final_hoh_part3'
  | 'final_hoh_decision'
  | 'final_jury_vote';

/**
 * 一周 7 天对应的节点安排（由玩家手动点击推进，不会自动连续执行）：
 * 第1天 HOH 竞赛 → 第2天 提名仪式 → 第3天 自由活动 + 保卫战 → 第4天 Veto 竞赛 →
 * 第5天 Veto 仪式 → 第6天 自由活动 → 第7天 淘汰会议（投票+驱逐+陪审团更新一次性完成）
 */
export const DAY_PHASE_LABEL: Record<number, string> = {
  1: 'HOH 竞赛',
  2: '提名仪式',
  3: '自由活动日（在住人数≥8 时含保卫战）',
  4: 'Veto 竞赛',
  5: 'Veto 仪式',
  6: '自由活动日',
  7: '淘汰会议',
};

export interface WeekState {
  week: number;
  phase: WeekPhase;
  /** 本周第几天，1-7；freeroam 阶段为 3 或 6 */
  currentDay: number;
  hohId: string | null;
  nominees: string[]; // 长度 0 或 2
  vetoCompetitors: string[]; // 长度 0 或最多 6
  vetoHolder: string | null;
  vetoUsed: boolean;
  /** Veto 被使用时救下的那位提名人 id（未使用或未到该阶段时为 null） */
  vetoSavedId: string | null;
  replacementNominee: string | null;
  votes: Vote[];
  evictedId: string | null;
  isDoubleEviction: boolean;
  /** 本周保卫战（第3天）的输家：本周贫民，住贫民房、无食物/洗澡权利 */
  haveNotIds: string[];
  /** 剩 3 人终局：第一轮终极 HOH 赛的获胜者（自动晋级第三轮） */
  finalHohPart1WinnerId: string | null;
  /** 剩 3 人终局：第二轮（第一轮的两位输家对战）获胜者（晋级第三轮） */
  finalHohPart2WinnerId: string | null;
}

/** 房屋可视化·自由闲逛时生成的动态日志（独自行动或两人互动），仅用于展示，不参与赛季规则判定 */
export interface ActivityLogEntry {
  id: string;
  ts: number; // Date.now()，用于显示"X 分钟前"
  houseguestIds: string[]; // 1 人代表独自行动，2 人代表互动
  roomName: string;
  text: string; // 动作描述，如"刷锅洗碗"
  sound: string; // 拟声词
  quote: string; // 配文/内心 OS
  /** 仅互动类日志才有：这次互动带来的好感度变化（可能为负，代表关系变差） */
  trustDelta?: number;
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
  /** 房屋可视化的动态日志（可选字段，旧存档没有则视为空数组），只保留最近若干条 */
  activityLog?: ActivityLogEntry[];
  /** 房屋可视化观察时钟当前走到的分钟数（0-1439，可选字段，旧存档没有则从早上 9 点开始）；
   * 用来保证每次切回"老大哥房屋"页面时，时间是接着走的，而不是每次都从 9 点重新开始 */
  houseClockMinutes?: number;
}

/** 旧版本（三维能力值）留下来的字段名，只用于下面的兼容迁移 */
interface LegacyStatFields {
  intelligence?: number;
  physical?: number;
  social?: number;
}

/** 把旧版三维能力值（intelligence/physical/social）安全迁移成新的六维能力值：
 * physical 保留原值；social→socialIntelligence；intelligence→strategy（原来在竞赛分里
 * 扮演的角色最接近）；三个全新的维度（威胁管理/适应力/叙事意识）老数据里没有，给中性值 50。
 * 从 IndexedDB 读出来的旧存档可能完全没有新字段，所以即使类型上标了必填，这里也按运行时实际值处理。 */
function migrateStats<T extends LegacyStatFields>(
  raw: T
): T & {
  physical: number;
  socialIntelligence: number;
  strategy: number;
  threatManagement: number;
  adaptability: number;
  narrativeAwareness: number;
} {
  const r = raw as T & Partial<Record<'socialIntelligence' | 'strategy' | 'threatManagement' | 'adaptability' | 'narrativeAwareness', number>>;
  return {
    ...raw,
    physical: r.physical ?? 50,
    socialIntelligence: r.socialIntelligence ?? r.social ?? 50,
    strategy: r.strategy ?? r.intelligence ?? 50,
    threatManagement: r.threatManagement ?? 50,
    adaptability: r.adaptability ?? 50,
    narrativeAwareness: r.narrativeAwareness ?? 50,
  };
}

export function migrateHouseguestProfile(profile: HouseguestProfile): HouseguestProfile {
  return migrateStats(profile);
}

export function migrateHouseguest(houseguest: Houseguest): Houseguest {
  return migrateStats(houseguest);
}

export function migrateSeason(season: Season): Season {
  return { ...season, houseguests: season.houseguests.map(migrateHouseguest) };
}

export function getActiveHouseguests(season: Season): Houseguest[] {
  return season.houseguests.filter((h) => h.status === 'active');
}

/**
 * 根据总人数算出一个合理的默认陪审团开始周数，让陪审团人数大致贴近经典《老大哥》
 * 常见规模（例如 16 人参赛 → 7 人陪审团）：
 * 整季会淘汰 (总人数 - 2) 人（决赛留 2 人），目标陪审团人数固定按 "总人数 - 9" 算
 * （也就是说陪审团之前淘汰人数固定是总人数-9，多出来的淘汰名额都算在陪审团名单里）。
 */
export function computeDefaultJuryStartWeek(houseguestCount: number): number {
  return Math.max(1, houseguestCount - 8);
}

export function getCurrentWeekState(season: Season): WeekState | undefined {
  return season.weeks.find((w) => w.week === season.currentWeek);
}
