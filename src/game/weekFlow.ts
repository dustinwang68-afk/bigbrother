import type { Houseguest, MemoryEventRecord, Season, Vote, WeekState } from './types';
import {
  clampStat,
  getActiveHouseguests,
  getCompetitionScore,
  getCurrentWeekState,
  HAVE_NOT_MIN_ACTIVE_HOUSEGUESTS,
} from './types';
import { BEDROOM_ROOM_IDS, HAVE_NOT_ROOM_ID, HOH_ROOM_ID } from './house';
import {
  freeroamTrustBiasFromTraits,
  grudgeEscalationBonusFromTraits,
  grudgeGainTraitMultiplier,
  hasRecognizedHobby,
  shareHobby,
} from './traits';
import type { RNG } from './rng';
import { trust, grudge, updateGrudge, updateTrust } from './relationships';
import { pickNominees, scoreCandidateForNomination, type NominationContext } from './ai/nomination';
import { decideVetoUsage, type VetoContext } from './ai/veto';
import { decideAllVotes, applyMemoryUpdates, tallyVotes, type BatchVoteContext } from './ai/voting';
import { evolveAlliances, recordAllianceBetrayal } from './alliances';
import { tallyJuryVotes } from './ai/jury';
import { recordEvent } from './ai/memory';

/** 被提名、被投票驱逐这类"被针对"的游戏事件会立刻留下怨恨，而不是只靠日常社交摩擦慢慢攒 */
const NOMINATION_GRUDGE_GAIN = 10;
const VOTE_AGAINST_GRUDGE_GAIN = 6;

/** HOH 在位期间会主动拉拢提名席以外的人，为自己卸任后的处境"上保险"——
 * 这是现实 Big Brother 里非常常见的策略：手握权力的这一周，正是修复关系、拉拢票仓的最佳时机。
 * 前几周尤其关键（本季刚开局，个人威胁还没显现，但"第二周就把上周 HOH 干掉"是很常见的剧本），
 * 所以越早期的 HOH，这笔社交投资的回报（信任增幅）越大。 */
const HOH_CAMPAIGN_TRUST_GAIN_BASE = 2;
const EARLY_GAME_CAMPAIGN_WEEK_THRESHOLD = 3;
const EARLY_GAME_CAMPAIGN_MULTIPLIER = 2;

/**
 * HOH 任内的自保社交：对提名席以外的所有在住房客（不含自己）做一次信任"投资"，
 * 社交智力越高、投资回报越好；本季前几周效果翻倍，帮助新科 HOH 卸任后不至于第二周就被针对。
 */
function applyHohSelfPreservationCampaign(
  season: Season,
  hoh: Houseguest,
  nominees: string[],
  currentWeek: number
): Season {
  const others = getActiveHouseguests(season).filter((h) => h.id !== hoh.id && !nominees.includes(h.id));
  if (others.length === 0) return season;

  const earlyGameMultiplier = currentWeek <= EARLY_GAME_CAMPAIGN_WEEK_THRESHOLD ? EARLY_GAME_CAMPAIGN_MULTIPLIER : 1;
  let nextRelationships = season.relationships;
  for (const other of others) {
    const gain = Math.round((HOH_CAMPAIGN_TRUST_GAIN_BASE + hoh.socialIntelligence / 40) * earlyGameMultiplier);
    // 信任值是两人共享的一个数（见 relationships.ts），提升之后下周无论谁掌权，
    // 双方互相提名/投票时都会更倾向于手下留情
    nextRelationships = updateTrust(nextRelationships, other.id, hoh.id, gain);
  }
  return { ...season, relationships: nextRelationships };
}

function assertPhase(week: WeekState, expected: WeekState['phase']) {
  if (week.phase !== expected) {
    throw new Error(`weekFlow: 期望阶段 "${expected}"，但当前阶段是 "${week.phase}"`);
  }
}

function replaceCurrentWeek(season: Season, nextWeek: WeekState): Season {
  return {
    ...season,
    weeks: season.weeks.map((w) => (w.week === nextWeek.week ? nextWeek : w)),
    updatedAt: new Date().toISOString(),
  };
}

function requireCurrentWeek(season: Season): WeekState {
  const week = getCurrentWeekState(season);
  if (!week) throw new Error('weekFlow: 当前没有进行中的周，请先调用 startWeek');
  return week;
}

function weightedRandomPick(rng: RNG, candidates: Houseguest[], weightOf: (h: Houseguest) => number): string {
  const weights = candidates.map((c) => Math.max(0.01, weightOf(c)));
  const total = weights.reduce((a, b) => a + b, 0);
  let threshold = rng.next() * total;
  for (let i = 0; i < candidates.length; i++) {
    threshold -= weights[i];
    if (threshold <= 0) return candidates[i].id;
  }
  return candidates[candidates.length - 1].id;
}

function getHouseguest(season: Season, id: string): Houseguest {
  const h = season.houseguests.find((hg) => hg.id === id);
  if (!h) throw new Error(`weekFlow: 找不到选手 ${id}`);
  return h;
}

function getMemory(season: Season, houseguestId: string): MemoryEventRecord[] {
  return season.memories[houseguestId] ?? [];
}

/**
 * 每个节点推进代表一天过去：正常房客吃饱/洗漱，心情与饱腹感恢复；
 * 本周贫民没有食物/洗澡权利，心情与饱腹感持续走低，饱腹感过低还会进一步拖累心情。
 */
export function applyDailyNeeds(season: Season): Season {
  const activeIds = new Set(getActiveHouseguests(season).map((h) => h.id));
  const nextHouseguests = season.houseguests.map((h) => {
    if (!activeIds.has(h.id)) return h;
    if (h.isHaveNot) {
      return { ...h, mood: clampStat(h.mood - 15), satiety: clampStat(h.satiety - 20) };
    }
    const hungerPenalty = h.satiety < 20 ? 5 : 0;
    const hobbyBonus = hasRecognizedHobby(h.hobbies) ? 2 : 0; // 有机会做自己爱好的事，心情额外好一点
    return { ...h, satiety: clampStat(h.satiety + 12), mood: clampStat(h.mood + 8 - hungerPenalty + hobbyBonus) };
  });
  return { ...season, houseguests: nextHouseguests };
}

// ----------------------------------------------------------------------------
// 1. startWeek
// ----------------------------------------------------------------------------
export function startWeek(season: Season): Season {
  const active = getActiveHouseguests(season);
  const nextWeekNumber = season.currentWeek + 1;
  // 贫民身份只在当周有效，新的一周开始时所有人恢复正常
  const resetHouseguests = season.houseguests.map((h) => (h.isHaveNot ? { ...h, isHaveNot: false } : h));
  const resetSeason = { ...season, houseguests: resetHouseguests };

  if (active.length <= 2) {
    const finalWeek: WeekState = {
      week: nextWeekNumber,
      phase: 'final_jury_vote',
      currentDay: 1,
      hohId: null,
      nominees: [],
      vetoCompetitors: [],
      vetoHolder: null,
      vetoUsed: false,
      vetoSavedId: null,
      replacementNominee: null,
      votes: [],
      evictedId: null,
      isDoubleEviction: false,
      haveNotIds: [],
      finalHohPart1WinnerId: null,
      finalHohPart2WinnerId: null,
    };
    return {
      ...resetSeason,
      currentWeek: nextWeekNumber,
      weeks: [...season.weeks, finalWeek],
      updatedAt: new Date().toISOString(),
    };
  }

  if (active.length === 3) {
    // 剩 3 人：不再有常规提名/投票，改为三连赛终极 HOH + 终极 HOH 驱逐决定
    const finalThreeWeek: WeekState = {
      week: nextWeekNumber,
      phase: 'final_hoh_part1',
      currentDay: 1,
      hohId: null,
      nominees: [],
      vetoCompetitors: [],
      vetoHolder: null,
      vetoUsed: false,
      vetoSavedId: null,
      replacementNominee: null,
      votes: [],
      evictedId: null,
      isDoubleEviction: false,
      haveNotIds: [],
      finalHohPart1WinnerId: null,
      finalHohPart2WinnerId: null,
    };
    return {
      ...resetSeason,
      currentWeek: nextWeekNumber,
      status: 'in_progress',
      weeks: [...season.weeks, finalThreeWeek],
      updatedAt: new Date().toISOString(),
    };
  }

  const newWeek: WeekState = {
    week: nextWeekNumber,
    phase: 'hoh_competition',
    currentDay: 1,
    hohId: null,
    nominees: [],
    vetoCompetitors: [],
    vetoHolder: null,
    vetoUsed: false,
    vetoSavedId: null,
    replacementNominee: null,
    votes: [],
    evictedId: null,
    isDoubleEviction: false,
    haveNotIds: [],
    finalHohPart1WinnerId: null,
    finalHohPart2WinnerId: null,
  };

  return {
    ...resetSeason,
    currentWeek: nextWeekNumber,
    status: 'in_progress',
    weeks: [...season.weeks, newWeek],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * 分配本周"床位"：HOH 固定住 HOH 房，其他在住房客随机分配到 2 楼的某间卧室
 * （夜间大家会回到各自分配到的房间睡觉，白天仍然可以自由闲逛）
 */
function assignHomeRooms(season: Season, hohId: string, rng: RNG): Season {
  const activeIds = new Set(getActiveHouseguests(season).map((h) => h.id));
  const nextHouseguests = season.houseguests.map((h) => {
    if (!activeIds.has(h.id)) return h;
    if (h.id === hohId) return { ...h, homeRoomId: HOH_ROOM_ID };
    return { ...h, homeRoomId: rng.pick(BEDROOM_ROOM_IDS) };
  });
  return { ...season, houseguests: nextHouseguests };
}

/**
 * 上一周的 HOH 不能连任：返回上一周（week.week - 1）的 hohId，没有上一周则返回 null。
 * 终极 HOH（三轮赛）走的是单独的流程，不受这条规则影响。
 */
function getPreviousHohId(season: Season, week: WeekState): string | null {
  return season.weeks.find((w) => w.week === week.week - 1)?.hohId ?? null;
}

// ----------------------------------------------------------------------------
// 2. runHohCompetition —— 占位竞赛策略：按 competitionSkill 加权随机（上一任 HOH 不能连任）
// ----------------------------------------------------------------------------
export function runHohCompetition(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'hoh_competition');

  const active = getActiveHouseguests(season);
  const previousHohId = getPreviousHohId(season, week);
  // 上一任 HOH 不能连任：排除后如果没人可选了（比如只剩 1-2 人的终局），则不做限制，避免卡死
  const eligible = active.filter((h) => h.id !== previousHohId);
  const candidates = eligible.length > 0 ? eligible : active;
  const hohId = weightedRandomPick(rng, candidates, getCompetitionScore);
  const seasonWithRooms = assignHomeRooms(season, hohId, rng);

  return replaceCurrentWeek(applyDailyNeeds(seasonWithRooms), { ...week, hohId, phase: 'nomination', currentDay: 1 });
}

// ----------------------------------------------------------------------------
// 3. nominate —— AI 提名决策
// ----------------------------------------------------------------------------
export function nominate(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'nomination');
  if (!week.hohId) throw new Error('weekFlow: 缺少 hohId');

  const hoh = getHouseguest(season, week.hohId);
  const candidates = getActiveHouseguests(season).filter((h) => h.id !== hoh.id);

  const context: NominationContext = {
    hoh,
    candidates,
    relationships: season.relationships,
    alliances: season.alliances,
    hohMemory: getMemory(season, hoh.id),
    weeks: season.weeks,
  };

  const nominees = pickNominees(context, rng);

  let nextSeason = season;
  for (const nomineeId of nominees) {
    nextSeason = {
      ...nextSeason,
      memories: {
        ...nextSeason.memories,
        [nomineeId]: recordEvent(getMemory(nextSeason, nomineeId), {
          week: week.week,
          type: 'nominated_by',
          actorId: hoh.id,
        }),
      },
      // 被提名是最直接的"被针对"：提名人会立刻对 HOH 记一笔怨恨，而不是只靠信任值下降体现
      relationships: updateGrudge(nextSeason.relationships, nomineeId, hoh.id, NOMINATION_GRUDGE_GAIN),
    };
  }

  // HOH 任内不是只会提名别人：也要为自己卸任后的处境做点"自保"，拉拢提名席以外的人
  nextSeason = applyHohSelfPreservationCampaign(nextSeason, hoh, nominees, week.week);

  return replaceCurrentWeek(applyDailyNeeds(nextSeason), { ...week, nominees, phase: 'freeroam', currentDay: 3 });
}

// ----------------------------------------------------------------------------
// 3.5 runFreeroamDay —— 第 3 / 6 天自由活动日：无赛制节点，房客闲逛产生的偶遇
// 会真实影响好感度（社交力越高、偶遇时越容易升温；已有较深仇恨则可能进一步恶化）
// ----------------------------------------------------------------------------
export function runFreeroamDay(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'freeroam');
  if (week.currentDay !== 3 && week.currentDay !== 6) {
    throw new Error('weekFlow: 自由活动日只能在第 3 或第 6 天触发');
  }

  const active = getActiveHouseguests(season);
  let nextRelationships = season.relationships;

  if (active.length >= 2) {
    const encounterPairCount = Math.max(1, Math.floor(active.length / 2));
    const participantCount = Math.min(active.length - (active.length % 2), encounterPairCount * 2);
    const shuffled = rng.pickMany(active, participantCount);
    for (let i = 0; i + 1 < shuffled.length; i += 2) {
      const a = shuffled[i];
      const b = shuffled[i + 1];
      const socialBias = (a.socialIntelligence + b.socialIntelligence) / 200; // 0~1，社交智力越高越容易升温
      const existingGrudge = grudge(nextRelationships, a.id, b.id);
      // 性格（外向/内向）与共同爱好也会影响这次偶遇的升温幅度
      const traitBias = freeroamTrustBiasFromTraits(a.personalityTags) + freeroamTrustBiasFromTraits(b.personalityTags);
      const hobbyBonus = shareHobby(a.hobbies, b.hobbies) ? 3 : 0;
      const trustDelta = Math.round(2 + socialBias * 6 - existingGrudge / 25 + traitBias + hobbyBonus);
      nextRelationships = updateTrust(nextRelationships, a.id, b.id, trustDelta);
      // 同 houseLive.ts：不再要求"已经有怨恨"才累积怨恨，否则怨恨值永远困在 0 用不上。
      // 只要这次自由活动的偶遇是冷场/不愉快的，就至少留一点小疙瘩；已有积怨时更容易火上浇油。
      if (trustDelta <= 0) {
        const adaptabilityDamping = (a.adaptability + b.adaptability) / 300;
        const escalationChance = Math.max(
          0,
          0.3 + grudgeEscalationBonusFromTraits(a.personalityTags) + grudgeEscalationBonusFromTraits(b.personalityTags) - adaptabilityDamping
        );
        const grudgeGainMultiplier = grudgeGainTraitMultiplier(a.personalityTags) * grudgeGainTraitMultiplier(b.personalityTags);
        const grudgeGain =
          existingGrudge > 30 && rng.next() < escalationChance
            ? Math.round((1 + existingGrudge / 50) * grudgeGainMultiplier)
            : Math.max(1, Math.round(1 * grudgeGainMultiplier));
        nextRelationships = updateGrudge(nextRelationships, a.id, b.id, grudgeGain);
      }
    }
  }

  // 第 3 天自由活动结束后：在住人数 ≥8 时进入保卫战（仍是第 3 天），
  // 低于 8 人则不再有贫民，直接跳到第 4 天 Veto 竞赛；第 6 天自由活动结束后直接进入第 7 天淘汰会议
  const hasSafetyCompetition = active.length >= HAVE_NOT_MIN_ACTIVE_HOUSEGUESTS;
  let nextDay: number;
  let nextPhase: WeekState['phase'];
  if (week.currentDay === 3) {
    nextDay = hasSafetyCompetition ? 3 : 4;
    nextPhase = hasSafetyCompetition ? 'safety_competition' : 'veto_competition';
  } else {
    nextDay = 7;
    nextPhase = 'voting';
  }

  // 好感度刚刚更新完，趁热推进一次联盟的自然演化（结成新联盟 / 吸纳新成员）
  const seasonWithAlliances = evolveAlliances({ ...season, relationships: nextRelationships }, rng);

  return replaceCurrentWeek(
    applyDailyNeeds(seasonWithAlliances),
    { ...week, currentDay: nextDay, phase: nextPhase }
  );
}

// ----------------------------------------------------------------------------
// 3.6 runSafetyCompetition —— 第 3 天保卫战：纯靠运气随机抽若干人本周成为贫民
// （住贫民房、没有食物/洗澡权利，心情与饱腹感每天衰减更快；
// 现实里的贫民游戏往往是抽签/猜谜一类运气局，所以这里完全不看六维能力值）
// ----------------------------------------------------------------------------
export function runSafetyCompetition(season: Season, rng: RNG, numHaveNots = 2): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'safety_competition');

  const active = getActiveHouseguests(season);
  // HOH 本周安全，不参加保卫战，也不会成为贫民
  const candidates = active.filter((h) => h.id !== week.hohId);
  const loserCount = Math.min(numHaveNots, candidates.length);
  const haveNotIds = rng.pickMany(candidates, loserCount).map((h) => h.id);
  const haveNotSet = new Set(haveNotIds);

  const nextHouseguests = season.houseguests.map((h) =>
    haveNotSet.has(h.id) ? { ...h, isHaveNot: true, currentRoom: HAVE_NOT_ROOM_ID } : h
  );

  const nextSeason = applyDailyNeeds({ ...season, houseguests: nextHouseguests });

  return replaceCurrentWeek(nextSeason, { ...week, haveNotIds, phase: 'veto_competition', currentDay: 4 });
}

// ----------------------------------------------------------------------------
// 4. runVetoCompetition —— HOH + 2 提名人 + 最多 3 名随机其他选手，共 6 人（不足则缩减）
// ----------------------------------------------------------------------------
export function runVetoCompetition(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'veto_competition');
  if (!week.hohId || week.nominees.length !== 2) {
    throw new Error('weekFlow: 缺少 hohId 或提名人不足 2 位');
  }

  const active = getActiveHouseguests(season);
  const fixedCompetitors = [week.hohId, ...week.nominees];
  const others = active.filter((h) => !fixedCompetitors.includes(h.id));
  const extraSlots = Math.max(0, Math.min(3, 6 - fixedCompetitors.length, others.length));
  const extra = rng.pickMany(others, extraSlots);

  const vetoCompetitors = [...fixedCompetitors, ...extra.map((h) => h.id)];
  const competitorHouseguests = vetoCompetitors.map((id) => getHouseguest(season, id));
  const vetoHolder = weightedRandomPick(rng, competitorHouseguests, getCompetitionScore);

  return replaceCurrentWeek(applyDailyNeeds(season), {
    ...week,
    vetoCompetitors,
    vetoHolder,
    phase: 'veto_decision',
    currentDay: 5,
  });
}

// ----------------------------------------------------------------------------
// 5. vetoDecision —— AI 否决决策 + 自动选替补提名人
// ----------------------------------------------------------------------------
export function vetoDecision(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'veto_decision');
  if (!week.hohId || !week.vetoHolder || week.nominees.length !== 2) {
    throw new Error('weekFlow: 缺少 hohId / vetoHolder / 提名人');
  }

  const hoh = getHouseguest(season, week.hohId);
  const vetoHolder = getHouseguest(season, week.vetoHolder);
  const nomineesHg: [Houseguest, Houseguest] = [
    getHouseguest(season, week.nominees[0]),
    getHouseguest(season, week.nominees[1]),
  ];
  const active = getActiveHouseguests(season);

  const context: VetoContext = {
    vetoHolder,
    nominees: nomineesHg,
    hoh,
    relationships: season.relationships,
    alliances: season.alliances,
    activeHouseguests: active,
    weeks: season.weeks,
    hohMemory: getMemory(season, hoh.id),
  };

  const decision = decideVetoUsage(context, rng);

  if (!decision.useVeto) {
    return replaceCurrentWeek(applyDailyNeeds(season), {
      ...week,
      vetoUsed: false,
      vetoSavedId: null,
      phase: 'freeroam',
      currentDay: 6,
    });
  }

  const savedId = decision.saveId!;
  const remainingNomineeId = week.nominees.find((id) => id !== savedId)!;
  // 替补提名人不能是：HOH 本人、已被救下的人、原本就留在提名席上的那位，也不能是本周 Veto 得主自己
  const pool = active.filter(
    (h) => h.id !== hoh.id && h.id !== savedId && h.id !== remainingNomineeId && h.id !== vetoHolder.id
  );

  if (pool.length === 0) {
    throw new Error('weekFlow: 没有可用的替补提名人选');
  }

  const nominationContext: NominationContext = {
    hoh,
    candidates: pool,
    relationships: season.relationships,
    alliances: season.alliances,
    hohMemory: getMemory(season, hoh.id),
    weeks: season.weeks,
  };
  let replacementId = pool[0].id;
  let bestScore = -Infinity;
  for (const candidate of pool) {
    const score = scoreCandidateForNomination(nominationContext, candidate);
    if (score > bestScore) {
      bestScore = score;
      replacementId = candidate.id;
    }
  }

  let nextSeason: Season = {
    ...season,
    memories: {
      ...season.memories,
      [savedId]: recordEvent(getMemory(season, savedId), {
        week: week.week,
        type: 'saved_by',
        actorId: vetoHolder.id,
      }),
      [replacementId]: recordEvent(getMemory(season, replacementId), {
        week: week.week,
        type: 'nominated_by',
        actorId: hoh.id,
      }),
    },
    // 替补提名人跟最初被提名一样，是被 HOH 直接针对，一样要记怨恨
    relationships: updateGrudge(season.relationships, replacementId, hoh.id, NOMINATION_GRUDGE_GAIN),
  };

  return replaceCurrentWeek(applyDailyNeeds(nextSeason), {
    ...week,
    vetoUsed: true,
    vetoSavedId: savedId,
    replacementNominee: replacementId,
    nominees: [remainingNomineeId, replacementId],
    phase: 'freeroam',
    currentDay: 6,
  });
}

// ----------------------------------------------------------------------------
// 6. vote —— AI 投票决策（联盟协商 + 个体背叛）+ 平票由 HOH 决定
// ----------------------------------------------------------------------------
export function vote(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'voting');
  if (!week.hohId || week.nominees.length !== 2) {
    throw new Error('weekFlow: 缺少 hohId 或提名人不足 2 位');
  }

  const hoh = getHouseguest(season, week.hohId);
  const nomineesHg: [Houseguest, Houseguest] = [
    getHouseguest(season, week.nominees[0]),
    getHouseguest(season, week.nominees[1]),
  ];
  const voters = getActiveHouseguests(season).filter(
    (h) => h.id !== hoh.id && !week.nominees.includes(h.id)
  );

  const batchContext: BatchVoteContext = {
    voters,
    nominees: nomineesHg,
    relationships: season.relationships,
    alliances: season.alliances,
    week: week.week,
  };

  const result = decideAllVotes(batchContext, rng);
  let votes: Vote[] = result.votes;
  let nextMemories = applyMemoryUpdates(season.memories, result.memoryUpdates);

  // 记录联盟背叛：谁投给了联盟本该保的人（会立刻伤害与盟友的信任，严重时联盟名存实亡）
  let nextSeason = season;
  for (const b of result.betrayals) {
    const betrayerVote = votes.find((v) => v.voterId === b.betrayerId);
    if (!betrayerVote) continue;
    nextSeason = recordAllianceBetrayal(nextSeason, b.allianceId, b.betrayerId, betrayerVote.targetId);
  }

  const tally = tallyVotes(votes);
  const countA = tally[nomineesHg[0].id] ?? 0;
  const countB = tally[nomineesHg[1].id] ?? 0;

  let evictedId: string;
  if (voters.length === 0 || countA === countB) {
    // 平票（或没有其他人投票，仅剩 HOH 决定）：HOH 投决胜票，
    // 倾向投给自己更不信任/更有怨恨的那位，分数相同则用 rng 兜底
    const scoreA = (100 - trust(season.relationships, hoh.id, nomineesHg[0].id)) + grudge(season.relationships, hoh.id, nomineesHg[0].id);
    const scoreB = (100 - trust(season.relationships, hoh.id, nomineesHg[1].id)) + grudge(season.relationships, hoh.id, nomineesHg[1].id);
    if (scoreA === scoreB) {
      evictedId = rng.pick([nomineesHg[0].id, nomineesHg[1].id]);
    } else {
      evictedId = scoreA > scoreB ? nomineesHg[0].id : nomineesHg[1].id;
    }
    votes = [...votes, { week: week.week, voterId: hoh.id, targetId: evictedId }];
  } else {
    evictedId = countA > countB ? nomineesHg[0].id : nomineesHg[1].id;
  }

  // 给被淘汰者记一笔"谁投了我"的记忆（供未来陪审团/剧情使用），
  // 同时真的记一笔怨恨：没被淘汰的那位提名人会带着这份怨恨继续在房子里跟这些人打交道，
  // 被淘汰的那位如果之后进了陪审团，这份怨恨也会影响陪审团最终投票
  let nextRelationships = nextSeason.relationships;
  for (const v of votes) {
    nextMemories = {
      ...nextMemories,
      [v.targetId]: recordEvent(nextMemories[v.targetId] ?? [], {
        week: week.week,
        type: 'voted_against_by',
        actorId: v.voterId,
      }),
    };
    nextRelationships = updateGrudge(nextRelationships, v.targetId, v.voterId, VOTE_AGAINST_GRUDGE_GAIN);
  }

  return replaceCurrentWeek(
    applyDailyNeeds({ ...nextSeason, relationships: nextRelationships, memories: nextMemories }),
    { ...week, votes, evictedId, phase: 'eviction' }
  );
}

// ----------------------------------------------------------------------------
// 7. evict
// ----------------------------------------------------------------------------
export function evict(season: Season): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'eviction');
  if (!week.evictedId) throw new Error('weekFlow: 缺少 evictedId');

  const nextHouseguests = season.houseguests.map((h) =>
    h.id === week.evictedId ? { ...h, status: 'evicted' as const, evictedWeek: week.week } : h
  );

  return replaceCurrentWeek({ ...season, houseguests: nextHouseguests }, { ...week, phase: 'jury_update' });
}

// ----------------------------------------------------------------------------
// 8. updateJury
// ----------------------------------------------------------------------------
export function updateJury(season: Season): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'jury_update');
  if (!week.evictedId) throw new Error('weekFlow: 缺少 evictedId');

  let nextJury = season.jury;
  if (week.week >= season.juryStartWeek) {
    nextJury = [...season.jury, { houseguestId: week.evictedId, evictedWeek: week.week }];
    const nextHouseguests = season.houseguests.map((h) =>
      h.id === week.evictedId ? { ...h, status: 'jury' as const } : h
    );
    return replaceCurrentWeek(
      { ...season, jury: nextJury, houseguests: nextHouseguests },
      { ...week, phase: 'week_complete' }
    );
  }

  return replaceCurrentWeek({ ...season, jury: nextJury }, { ...week, phase: 'week_complete' });
}

// ----------------------------------------------------------------------------
// 终局：剩 2 人时的陪审团投票
// ----------------------------------------------------------------------------
export function isFinalTwo(season: Season): boolean {
  return getActiveHouseguests(season).length === 2;
}

export function runFinalJuryVote(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'final_jury_vote');

  const finalistsHg = getActiveHouseguests(season);
  if (finalistsHg.length !== 2) {
    throw new Error('weekFlow: 终局投票需要恰好 2 位在住选手');
  }
  const finalists: [Houseguest, Houseguest] = [finalistsHg[0], finalistsHg[1]];
  const jurors = season.jury.map((j) => getHouseguest(season, j.houseguestId));

  const result = tallyJuryVotes(jurors, finalists, season.relationships, season.weeks, rng);

  const nextHouseguests = season.houseguests.map((h) => {
    if (h.id === result.winnerId) return { ...h, status: 'winner' as const };
    if (h.id === result.runnerUpId) return { ...h, status: 'runner_up' as const };
    return h;
  });

  return replaceCurrentWeek(
    {
      ...season,
      status: 'completed',
      houseguests: nextHouseguests,
      juryVotes: result.juryVotes,
      winnerId: result.winnerId,
      runnerUpId: result.runnerUpId,
    },
    { ...week }
  );
}

// ----------------------------------------------------------------------------
// 终局：剩 3 人时的三连赛终极 HOH（分三天进行）+ 终极 HOH 驱逐决定
// 第1天 第一轮（3人同场）→ 第2天 第二轮（第一轮两位输家对战）→
// 第3天 第三轮（第一轮赢家 vs 第二轮赢家，胜者成为终极 HOH）→
// 第4天 终极 HOH 决定驱逐谁（另外两人中的一位，另一位与终极 HOH 一起进入最终二人投票）
// ----------------------------------------------------------------------------
export function runFinalHohPart1(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'final_hoh_part1');

  const active = getActiveHouseguests(season);
  if (active.length !== 3) {
    throw new Error('weekFlow: 终极 HOH 第一轮需要恰好 3 位在住选手');
  }
  const winnerId = weightedRandomPick(rng, active, getCompetitionScore);

  return replaceCurrentWeek(applyDailyNeeds(season), {
    ...week,
    finalHohPart1WinnerId: winnerId,
    phase: 'final_hoh_part2',
    currentDay: 2,
  });
}

export function runFinalHohPart2(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'final_hoh_part2');
  if (!week.finalHohPart1WinnerId) throw new Error('weekFlow: 缺少终极 HOH 第一轮获胜者');

  const active = getActiveHouseguests(season);
  const competitors = active.filter((h) => h.id !== week.finalHohPart1WinnerId);
  if (competitors.length !== 2) {
    throw new Error('weekFlow: 终极 HOH 第二轮需要恰好 2 位选手（第一轮的两位输家）');
  }
  const winnerId = weightedRandomPick(rng, competitors, getCompetitionScore);

  return replaceCurrentWeek(applyDailyNeeds(season), {
    ...week,
    finalHohPart2WinnerId: winnerId,
    phase: 'final_hoh_part3',
    currentDay: 3,
  });
}

export function runFinalHohPart3(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'final_hoh_part3');
  if (!week.finalHohPart1WinnerId || !week.finalHohPart2WinnerId) {
    throw new Error('weekFlow: 缺少终极 HOH 第一/二轮获胜者');
  }

  const finalists = [
    getHouseguest(season, week.finalHohPart1WinnerId),
    getHouseguest(season, week.finalHohPart2WinnerId),
  ];
  const winnerId = weightedRandomPick(rng, finalists, getCompetitionScore);
  const seasonWithRooms = assignHomeRooms(season, winnerId, rng);

  return replaceCurrentWeek(applyDailyNeeds(seasonWithRooms), {
    ...week,
    hohId: winnerId, // 本周（终局）的终极 HOH
    phase: 'final_hoh_decision',
    currentDay: 4,
  });
}

export function runFinalHohDecision(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'final_hoh_decision');
  if (!week.hohId) throw new Error('weekFlow: 缺少终极 HOH');

  const active = getActiveHouseguests(season);
  const others = active.filter((h) => h.id !== week.hohId);
  if (others.length !== 2) {
    throw new Error('weekFlow: 终极 HOH 驱逐决定需要恰好另外 2 位选手');
  }

  // 终极 HOH 独自决定驱逐另外两人中的哪一位（信任更低/怨恨更深的那位出局），
  // 留下的另一位与终极 HOH 一起进入最终二人陪审团投票
  const scoreA = (100 - trust(season.relationships, week.hohId, others[0].id)) + grudge(season.relationships, week.hohId, others[0].id);
  const scoreB = (100 - trust(season.relationships, week.hohId, others[1].id)) + grudge(season.relationships, week.hohId, others[1].id);
  let evictedId: string;
  if (scoreA === scoreB) {
    evictedId = rng.pick([others[0].id, others[1].id]);
  } else {
    evictedId = scoreA > scoreB ? others[0].id : others[1].id;
  }

  return replaceCurrentWeek(applyDailyNeeds(season), { ...week, evictedId, phase: 'eviction' });
}

// ----------------------------------------------------------------------------
// runWeek —— 一次性跑完整周（供测试 / UI 的"推进一周"快捷入口使用）
// ----------------------------------------------------------------------------
export function runWeek(season: Season, rng: RNG): Season {
  let next = startWeek(season);
  const week = requireCurrentWeek(next);

  if (week.phase === 'final_jury_vote') {
    return runFinalJuryVote(next, rng);
  }

  if (week.phase === 'final_hoh_part1') {
    next = runFinalHohPart1(next, rng);
    next = runFinalHohPart2(next, rng);
    next = runFinalHohPart3(next, rng);
    next = runFinalHohDecision(next, rng);
    next = evict(next);
    next = updateJury(next);
    return next;
  }

  next = runHohCompetition(next, rng);
  next = nominate(next, rng);
  next = runFreeroamDay(next, rng); // 第 3 天：自由活动
  if (requireCurrentWeek(next).phase === 'safety_competition') {
    next = runSafetyCompetition(next, rng); // 第 3 天：保卫战（在住人数 <8 时会被跳过）
  }
  next = runVetoCompetition(next, rng);
  next = vetoDecision(next, rng);
  next = runFreeroamDay(next, rng); // 第 6 天
  next = vote(next, rng);
  next = evict(next);
  next = updateJury(next);
  return next;
}
