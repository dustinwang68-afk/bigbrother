import type { Houseguest, MemoryEventRecord, Season, Vote, WeekState } from './types';
import { clampStat, getActiveHouseguests, getCompetitionScore, getCurrentWeekState } from './types';
import { HAVE_NOT_ROOM_ID } from './house';
import {
  freeroamTrustBiasFromTraits,
  grudgeEscalationBonusFromTraits,
  hasRecognizedHobby,
  shareHobby,
} from './traits';
import type { RNG } from './rng';
import { trust, grudge, updateGrudge, updateTrust } from './relationships';
import { pickNominees, scoreCandidateForNomination, type NominationContext } from './ai/nomination';
import { decideVetoUsage, type VetoContext } from './ai/veto';
import { decideAllVotes, applyMemoryUpdates, tallyVotes, type BatchVoteContext } from './ai/voting';
import { tallyJuryVotes } from './ai/jury';
import { recordEvent } from './ai/memory';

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
    };
    return {
      ...resetSeason,
      currentWeek: nextWeekNumber,
      weeks: [...season.weeks, finalWeek],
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
  };

  return {
    ...resetSeason,
    currentWeek: nextWeekNumber,
    status: 'in_progress',
    weeks: [...season.weeks, newWeek],
    updatedAt: new Date().toISOString(),
  };
}

// ----------------------------------------------------------------------------
// 2. runHohCompetition —— 占位竞赛策略：按 competitionSkill 加权随机
// ----------------------------------------------------------------------------
export function runHohCompetition(season: Season, rng: RNG): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'hoh_competition');

  const active = getActiveHouseguests(season);
  const hohId = weightedRandomPick(rng, active, getCompetitionScore);

  return replaceCurrentWeek(applyDailyNeeds(season), { ...week, hohId, phase: 'nomination', currentDay: 1 });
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
    };
  }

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
      const socialBias = (a.social + b.social) / 200; // 0~1，社交力越高越容易升温
      const existingGrudge = grudge(nextRelationships, a.id, b.id);
      // 性格（外向/内向）与共同爱好也会影响这次偶遇的升温幅度
      const traitBias = freeroamTrustBiasFromTraits(a.personalityTags) + freeroamTrustBiasFromTraits(b.personalityTags);
      const hobbyBonus = shareHobby(a.hobbies, b.hobbies) ? 3 : 0;
      const trustDelta = Math.round(2 + socialBias * 6 - existingGrudge / 25 + traitBias + hobbyBonus);
      nextRelationships = updateTrust(nextRelationships, a.id, b.id, trustDelta);
      if (existingGrudge > 30) {
        const escalationChance = 0.3 + grudgeEscalationBonusFromTraits(a.personalityTags) + grudgeEscalationBonusFromTraits(b.personalityTags);
        if (rng.next() < escalationChance) {
          nextRelationships = updateGrudge(nextRelationships, a.id, b.id, Math.round(1 + existingGrudge / 50));
        }
      }
    }
  }

  // 第 3 天自由活动结束后进入保卫战（仍是第 3 天）；第 6 天自由活动结束后直接进入第 7 天淘汰会议
  const nextDay = week.currentDay === 3 ? 3 : 7;
  const nextPhase: WeekState['phase'] = week.currentDay === 3 ? 'safety_competition' : 'voting';

  return replaceCurrentWeek(
    applyDailyNeeds({ ...season, relationships: nextRelationships }),
    { ...week, currentDay: nextDay, phase: nextPhase }
  );
}

// ----------------------------------------------------------------------------
// 3.6 runSafetyCompetition —— 第 3 天保卫战：综合实力分最低的若干人本周成为贫民
// （住贫民房、没有食物/洗澡权利，心情与饱腹感每天衰减更快）
// ----------------------------------------------------------------------------
export function runSafetyCompetition(season: Season, rng: RNG, numHaveNots = 2): Season {
  const week = requireCurrentWeek(season);
  assertPhase(week, 'safety_competition');

  const active = getActiveHouseguests(season);
  // HOH 本周安全，不参加保卫战，也不会成为贫民
  const candidates = active.filter((h) => h.id !== week.hohId);
  const scored = candidates.map((h) => ({ id: h.id, score: getCompetitionScore(h) + rng.next() * 30 }));
  scored.sort((a, b) => a.score - b.score);
  const loserCount = Math.min(numHaveNots, candidates.length);
  const haveNotIds = scored.slice(0, loserCount).map((s) => s.id);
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

  // 给被淘汰者记一笔"谁投了我"的记忆（供未来陪审团/剧情使用）
  for (const v of votes) {
    nextMemories = {
      ...nextMemories,
      [v.targetId]: recordEvent(nextMemories[v.targetId] ?? [], {
        week: week.week,
        type: 'voted_against_by',
        actorId: v.voterId,
      }),
    };
  }

  return replaceCurrentWeek(
    applyDailyNeeds({ ...season, memories: nextMemories }),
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
// runWeek —— 一次性跑完整周（供测试 / UI 的"推进一周"快捷入口使用）
// ----------------------------------------------------------------------------
export function runWeek(season: Season, rng: RNG): Season {
  let next = startWeek(season);
  const week = requireCurrentWeek(next);

  if (week.phase === 'final_jury_vote') {
    return runFinalJuryVote(next, rng);
  }

  next = runHohCompetition(next, rng);
  next = nominate(next, rng);
  next = runFreeroamDay(next, rng); // 第 3 天：自由活动
  next = runSafetyCompetition(next, rng); // 第 3 天：保卫战
  next = runVetoCompetition(next, rng);
  next = vetoDecision(next, rng);
  next = runFreeroamDay(next, rng); // 第 6 天
  next = vote(next, rng);
  next = evict(next);
  next = updateJury(next);
  return next;
}
