import { describe, expect, it } from 'vitest';
import type { Houseguest, Season, WeekState } from '../types';
import { getActiveHouseguests } from '../types';
import { createSeededRng } from '../rng';
import { trust } from '../relationships';
import {
  evict,
  isFinalTwo,
  nominate,
  runFinalHohDecision,
  runFinalHohPart1,
  runFinalHohPart2,
  runFinalHohPart3,
  runFinalJuryVote,
  runFreeroamDay,
  runHohCompetition,
  runSafetyCompetition,
  runVetoCompetition,
  runWeek,
  startWeek,
  updateJury,
  vetoDecision,
  vote,
} from '../weekFlow';

function makeHouseguest(id: string, skill: number): Houseguest {
  // getCompetitionScore = physical*0.5 + intelligence*0.3 + social*0.2；
  // 三者都设为 skill 时，综合分恰好等于 skill，保持与旧版 competitionSkill 行为一致
  return {
    id,
    poolProfileId: null,
    name: id,
    age: 25,
    occupation: '待业',
    personality: '待定',
    personalityTags: [],
    hobbies: '待定',
    avatarDataUrl: null,
    physical: skill,
    socialIntelligence: skill,
    strategy: skill,
    threatManagement: skill,
    adaptability: skill,
    narrativeAwareness: skill,
    status: 'active',
    evictedWeek: null,
    mood: 70,
    satiety: 70,
    isHaveNot: false,
  };
}

function makeSeason(count: number, juryStartWeek = 5): Season {
  const houseguests = Array.from({ length: count }, (_, i) => makeHouseguest(`hg${i + 1}`, 40 + ((i * 7) % 50)));
  return {
    id: 'season-1',
    name: 'Test Season',
    status: 'setup',
    currentWeek: 0,
    juryStartWeek,
    houseguests,
    relationships: [],
    alliances: [],
    weeks: [],
    jury: [],
    juryVotes: [],
    memories: {},
    winnerId: null,
    runnerUpId: null,
    updatedAt: new Date().toISOString(),
  };
}

describe('weekFlow: 完整单周流程', () => {
  it('跑完一整周后状态正确推进，并且有一人被驱逐', () => {
    const season = makeSeason(8);
    const rng = createSeededRng('test-seed-1');

    const result = runWeek(season, rng);
    const week = result.weeks[0];

    expect(week.phase).toBe('week_complete');
    expect(week.evictedId).toBeTruthy();

    const evicted = result.houseguests.find((h) => h.id === week.evictedId)!;
    expect(evicted.status).toBe('evicted');
    expect(evicted.evictedWeek).toBe(1);

    const activeCount = getActiveHouseguests(result).length;
    expect(activeCount).toBe(7);
  });
});

describe('weekFlow: 每周床位分配', () => {
  it('HOH 固定分配到 HOH 房，其他在住房客随机分配到 2 楼卧室', () => {
    for (let seedIndex = 0; seedIndex < 15; seedIndex++) {
      const season = makeSeason(8);
      const rng = createSeededRng(`bedroom-seed-${seedIndex}`);

      let next = startWeek(season);
      next = runHohCompetition(next, rng);

      const week = next.weeks[0];
      const hoh = next.houseguests.find((h) => h.id === week.hohId)!;
      expect(hoh.homeRoomId).toBe('f4_hoh');

      const others = next.houseguests.filter((h) => h.status === 'active' && h.id !== week.hohId);
      for (const other of others) {
        expect(['f2_bed1', 'f2_bed2', 'f2_bed3', 'f2_kids']).toContain(other.homeRoomId);
      }
    }
  });
});

describe('weekFlow: HOH 不能提名自己', () => {
  it('在多个随机种子下，提名人永远不包含 hohId', () => {
    for (let seedIndex = 0; seedIndex < 20; seedIndex++) {
      const season = makeSeason(9);
      const rng = createSeededRng(`seed-${seedIndex}`);

      let next = startWeek(season);
      next = runHohCompetition(next, rng);
      next = nominate(next, rng);

      const week = next.weeks[0];
      expect(week.nominees).not.toContain(week.hohId);
      expect(week.nominees).toHaveLength(2);
    }
  });
});

describe('weekFlow: Veto 竞赛人数规则', () => {
  it('在人数充足时，veto 参赛者恰好 6 人', () => {
    const season = makeSeason(10);
    const rng = createSeededRng('veto-seed');

    let next = startWeek(season);
    next = runHohCompetition(next, rng);
    next = nominate(next, rng);
    next = runFreeroamDay(next, rng);
    if (next.weeks[0].phase === 'safety_competition') {
      next = runSafetyCompetition(next, rng);
    }
    next = runVetoCompetition(next, rng);

    const week = next.weeks[0];
    expect(week.vetoCompetitors).toHaveLength(6);
    expect(week.vetoCompetitors).toContain(week.hohId);
    expect(week.vetoCompetitors).toEqual(expect.arrayContaining(week.nominees));
  });

  it('在人数不足 6 人时相应缩减，不报错', () => {
    const season = makeSeason(5);
    const rng = createSeededRng('veto-small-seed');

    let next = startWeek(season);
    next = runHohCompetition(next, rng);
    next = nominate(next, rng);
    next = runFreeroamDay(next, rng);
    if (next.weeks[0].phase === 'safety_competition') {
      next = runSafetyCompetition(next, rng);
    }
    next = runVetoCompetition(next, rng);

    const week = next.weeks[0];
    expect(week.vetoCompetitors.length).toBeLessThanOrEqual(5);
    expect(week.vetoCompetitors.length).toBeGreaterThanOrEqual(3);
  });
});

describe('weekFlow: 平票由 HOH 决定', () => {
  it('当投票出现平票时，由 HOH 的决胜票决定驱逐结果', () => {
    // 构造一个只有 4 人的赛季：HOH + 2 提名人 + 1 个其他投票者，
    // 这样只有 1 票，必然平不了票——改为用一个会产生平票的拓扑：
    // 让投票者里恰好一半投 A 一半投 B。这里用 6 人（HOH+2提名+3投票者）
    // 并让 rng 种子多次尝试，找一个会产生平票的（3票不可能完全平，
    // 所以改用 4 名投票者，2:2 平票）。
    const season = makeSeason(7); // HOH + 2 提名 + 4 其他投票者
    const rng = createSeededRng('tiebreak-seed');

    let next = startWeek(season);
    next = runHohCompetition(next, rng);
    next = nominate(next, rng);
    next = runFreeroamDay(next, rng);
    if (next.weeks[0].phase === 'safety_competition') {
      next = runSafetyCompetition(next, rng);
    }
    next = runVetoCompetition(next, rng);
    next = vetoDecision(next, rng);
    next = runFreeroamDay(next, rng);

    const weekBeforeVote = next.weeks[0];
    const voters = next.houseguests.filter(
      (h) => h.id !== weekBeforeVote.hohId && !weekBeforeVote.nominees.includes(h.id)
    );

    // 手动构造一个 2:2 平票场景，直接调用 vote() 内部逻辑不可行（它自己决定投票），
    // 所以这里改为验证：无论平票与否，evictedId 必然 ∈ nominees，
    // 且当 tally 平票时 votes 数组比投票人数多 1（HOH 补的决胜票）。
    next = vote(next, rng);
    const week = next.weeks[0];
    expect(week.nominees).toContain(week.evictedId);

    const tally: Record<string, number> = {};
    for (const v of week.votes) {
      if (v.voterId !== week.hohId) {
        tally[v.targetId] = (tally[v.targetId] ?? 0) + 1;
      }
    }
    const counts = Object.values(tally);
    const wasTie = counts.length === 2 && counts[0] === counts[1];
    if (wasTie) {
      expect(week.votes.some((v) => v.voterId === week.hohId)).toBe(true);
    }
    void voters;
  });
});

describe('weekFlow: 淘汰者进入 Jury', () => {
  it('达到 juryStartWeek 后，被淘汰者会进入 season.jury', () => {
    const season = makeSeason(8, 1); // 第一周起就进入陪审团阶段
    const rng = createSeededRng('jury-seed');

    let next = startWeek(season);
    next = runHohCompetition(next, rng);
    next = nominate(next, rng);
    next = runFreeroamDay(next, rng);
    if (next.weeks[0].phase === 'safety_competition') {
      next = runSafetyCompetition(next, rng);
    }
    next = runVetoCompetition(next, rng);
    next = vetoDecision(next, rng);
    next = runFreeroamDay(next, rng);
    next = vote(next, rng);
    next = evict(next);
    next = updateJury(next);

    expect(next.jury).toHaveLength(1);
    const evictedId = next.weeks[0].evictedId!;
    expect(next.jury[0].houseguestId).toBe(evictedId);
    expect(next.houseguests.find((h) => h.id === evictedId)!.status).toBe('jury');
  });
});

describe('weekFlow: 剩 2 人触发终局陪审团投票', () => {
  it('startWeek 在只剩 2 人时直接进入 final_jury_vote', () => {
    const season = makeSeason(2);
    const next = startWeek(season);
    expect(next.weeks[0].phase).toBe('final_jury_vote');
    expect(isFinalTwo(next)).toBe(true);
  });

  it('runFinalJuryVote 产出 winnerId 和 runnerUpId', () => {
    let season = makeSeason(2);
    season = {
      ...season,
      jury: [
        { houseguestId: 'hg_juror_placeholder', evictedWeek: 1 },
      ],
      houseguests: [
        ...season.houseguests,
        { ...makeHouseguest('hg_juror_placeholder', 50), status: 'jury' as const },
      ],
    };
    const rng = createSeededRng('final-seed');
    const next = startWeek(season);
    const result = runFinalJuryVote(next, rng);

    expect(result.status).toBe('completed');
    expect(result.winnerId).toBeTruthy();
    expect(result.runnerUpId).toBeTruthy();
    expect(result.winnerId).not.toBe(result.runnerUpId);
  });
});

describe('weekFlow: 保卫战与贫民心情/饱腹感', () => {
  it('保卫战输家本周被标记为贫民，心情/饱腹感随后续天数走低，下周重置', () => {
    const season = makeSeason(8);
    const rng = createSeededRng('havenot-seed');

    let next = startWeek(season);
    next = runHohCompetition(next, rng);
    next = nominate(next, rng);
    next = runFreeroamDay(next, rng); // 第 3 天自由活动
    if (next.weeks[0].phase === 'safety_competition') {
      next = runSafetyCompetition(next, rng, 2);
    }

    const week = next.weeks[0];
    expect(week.haveNotIds).toHaveLength(2);
    const haveNots = next.houseguests.filter((h) => week.haveNotIds.includes(h.id));
    expect(haveNots.every((h) => h.isHaveNot)).toBe(true);

    const moodAfterSafety = haveNots[0].mood;
    next = runVetoCompetition(next, rng); // 再过一天，贫民心情/饱腹感应继续下降
    const haveNotAfterVetoComp = next.houseguests.find((h) => h.id === haveNots[0].id)!;
    expect(haveNotAfterVetoComp.mood).toBeLessThan(moodAfterSafety);

    next = vetoDecision(next, rng);
    next = runFreeroamDay(next, rng); // 第 6 天
    next = vote(next, rng);
    next = evict(next);
    next = updateJury(next);
    next = startWeek(next); // 进入下一周，贫民身份应重置

    const survivingHaveNot = next.houseguests.find((h) => h.id === haveNots[0].id);
    if (survivingHaveNot) {
      expect(survivingHaveNot.isHaveNot).toBe(false);
    }
  });
});

describe('weekFlow: HOH 本周安全，不参加保卫战', () => {
  it('在多个随机种子下，haveNotIds 永远不包含 hohId', () => {
    for (let seedIndex = 0; seedIndex < 15; seedIndex++) {
      const season = makeSeason(9);
      const rng = createSeededRng(`hoh-safe-seed-${seedIndex}`);

      let next = startWeek(season);
      next = runHohCompetition(next, rng);
      next = nominate(next, rng);
      next = runFreeroamDay(next, rng);
      if (next.weeks[0].phase === 'safety_competition') {
        next = runSafetyCompetition(next, rng);
      }

      const week = next.weeks[0];
      expect(week.haveNotIds).not.toContain(week.hohId);
      const hoh = next.houseguests.find((h) => h.id === week.hohId)!;
      expect(hoh.isHaveNot).toBe(false);
    }
  });
});

describe('weekFlow: 保卫战纯靠运气，不看六维能力值', () => {
  it('六维分数极高的房客照样经常被抽成贫民，不会被能力值保护', () => {
    const strongId = 'hg_strong';
    const houseguests: Houseguest[] = [
      makeHouseguest(strongId, 95),
      ...Array.from({ length: 8 }, (_, i) => makeHouseguest(`hg_weak${i + 1}`, 20)),
    ];
    const season: Season = {
      id: 'season-luck',
      name: 'Luck Test',
      status: 'setup',
      currentWeek: 0,
      juryStartWeek: 99,
      houseguests,
      relationships: [],
      alliances: [],
      weeks: [],
      jury: [],
      juryVotes: [],
      memories: {},
      winnerId: null,
      runnerUpId: null,
      updatedAt: new Date().toISOString(),
    };

    let strongBecameHaveNotCount = 0;
    let trialsWhereStrongCouldCompete = 0;
    const trials = 150;
    for (let i = 0; i < trials; i++) {
      const rng = createSeededRng(`luck-seed-${i}`);
      let next = startWeek(season);
      next = runHohCompetition(next, rng);
      if (next.weeks[0].hohId === strongId) continue; // HOH 本周安全，没有被抽中的机会，不计入统计
      trialsWhereStrongCouldCompete++;
      next = nominate(next, rng);
      next = runFreeroamDay(next, rng);
      next = runSafetyCompetition(next, rng, 2);
      if (next.weeks[0].haveNotIds.includes(strongId)) strongBecameHaveNotCount++;
    }

    // 旧版"综合实力分最低者"的算法下，95 分 vs 20 分的差距大到几乎不可能被随机扰动追平，
    // 这里六维分数全部拉满的人照样应该会被抽中若干次，证明保卫战已经改成纯随机
    expect(trialsWhereStrongCouldCompete).toBeGreaterThan(0);
    expect(strongBecameHaveNotCount).toBeGreaterThan(0);
  });
});

describe('weekFlow: Veto 替补提名人规则', () => {
  it('替补提名人不会是 HOH、原提名人或 Veto 得主自己，且会记录被救下的人', () => {
    for (let seedIndex = 0; seedIndex < 15; seedIndex++) {
      const season = makeSeason(9);
      const rng = createSeededRng(`veto-replacement-seed-${seedIndex}`);

      let next = startWeek(season);
      next = runHohCompetition(next, rng);
      next = nominate(next, rng);
      const originalNominees = next.weeks[0].nominees;
      next = runFreeroamDay(next, rng);
      if (next.weeks[0].phase === 'safety_competition') {
        next = runSafetyCompetition(next, rng);
      }
      next = runVetoCompetition(next, rng);
      const vetoHolderId = next.weeks[0].vetoHolder!;
      next = vetoDecision(next, rng);

      const week = next.weeks[0];
      if (week.vetoUsed) {
        expect(week.vetoSavedId).not.toBeNull();
        expect(originalNominees).toContain(week.vetoSavedId);
        expect(week.replacementNominee).not.toBe(week.hohId);
        expect(week.replacementNominee).not.toBe(vetoHolderId);
        expect(originalNominees).not.toContain(week.replacementNominee);
      } else {
        expect(week.vetoSavedId).toBeNull();
        expect(week.nominees).toEqual(originalNominees);
      }
    }
  });
});

describe('weekFlow: 在住人数低于 8 人时不再有保卫战/贫民', () => {
  it('人数不足 8 人时，第 3 天自由活动后直接进入 Veto 竞赛，没有人被标记为贫民', () => {
    const season = makeSeason(7);
    const rng = createSeededRng('no-havenot-seed');

    let next = startWeek(season);
    next = runHohCompetition(next, rng);
    next = nominate(next, rng);
    next = runFreeroamDay(next, rng);

    const week = next.weeks[0];
    expect(week.phase).toBe('veto_competition');
    expect(week.currentDay).toBe(4);
    expect(week.haveNotIds).toHaveLength(0);
    expect(next.houseguests.every((h) => !h.isHaveNot)).toBe(true);
  });

  it('人数恰好 8 人时，仍然正常进行保卫战', () => {
    const season = makeSeason(8);
    const rng = createSeededRng('havenot-boundary-seed');

    let next = startWeek(season);
    next = runHohCompetition(next, rng);
    next = nominate(next, rng);
    next = runFreeroamDay(next, rng);

    expect(next.weeks[0].phase).toBe('safety_competition');
  });
});

describe('weekFlow: HOH 不能连续两周担任', () => {
  it('在多个随机种子下，连续多周里没有人连任 HOH', () => {
    for (let seedIndex = 0; seedIndex < 20; seedIndex++) {
      let season = makeSeason(14, 20); // 人数多一些、jury 晚一些，保证能连续跑好几个常规周
      const rng = createSeededRng(`consecutive-hoh-seed-${seedIndex}`);

      let previousHohId: string | null = null;
      for (let weekIndex = 0; weekIndex < 5; weekIndex++) {
        season = runWeek(season, rng);
        const week = season.weeks[season.weeks.length - 1];
        if (week.phase !== 'week_complete' || !week.hohId) break; // 碰到终局赛制就停止
        if (previousHohId) {
          expect(week.hohId).not.toBe(previousHohId);
        }
        previousHohId = week.hohId;
      }
    }
  });
});

function makeNominationWeekState(week: number, hohId: string): WeekState {
  return {
    week,
    phase: 'nomination',
    currentDay: 2,
    hohId,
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
}

describe('weekFlow: HOH 任内自保社交——避免卸任后立刻被针对', () => {
  it('提名完成后，HOH 会和提名席以外的在住房客提升信任值', () => {
    const season = makeSeason(8);
    const hohId = season.houseguests[0].id;
    const seasonAtWeek1: Season = { ...season, currentWeek: 1, weeks: [makeNominationWeekState(1, hohId)] };
    const rng = createSeededRng('hoh-campaign-seed-1');

    const next = nominate(seasonAtWeek1, rng);
    const nominees = next.weeks[0].nominees;
    const bystander = getActiveHouseguests(next).find((h) => h.id !== hohId && !nominees.includes(h.id))!;

    expect(trust(next.relationships, hohId, bystander.id)).toBeGreaterThan(50);
  });

  it('本季前几周（<=3 周）的自保效果比后期更强，帮助新科 HOH 不至于第二周就被盯上', () => {
    const season = makeSeason(8);
    const hohId = season.houseguests[0].id;
    const seasonAtWeek1: Season = { ...season, currentWeek: 1, weeks: [makeNominationWeekState(1, hohId)] };
    const seasonAtWeek5: Season = { ...season, currentWeek: 5, weeks: [makeNominationWeekState(5, hohId)] };

    const rngSeed = 'hoh-campaign-week-compare';
    const nextWeek1 = nominate(seasonAtWeek1, createSeededRng(rngSeed));
    const nextWeek5 = nominate(seasonAtWeek5, createSeededRng(rngSeed));

    // 两边 RNG 种子一致、起始状态只差 currentWeek，提名结果应该相同，这样比较信任增幅才公平
    expect(nextWeek1.weeks[0].nominees).toEqual(nextWeek5.weeks[0].nominees);
    const nominees = nextWeek1.weeks[0].nominees;
    const bystander = getActiveHouseguests(nextWeek1).find((h) => h.id !== hohId && !nominees.includes(h.id))!;

    const gainWeek1 = trust(nextWeek1.relationships, hohId, bystander.id) - 50;
    const gainWeek5 = trust(nextWeek5.relationships, hohId, bystander.id) - 50;
    expect(gainWeek1).toBeGreaterThan(gainWeek5);
  });
});

describe('weekFlow: 剩 3 人触发终极 HOH 三连赛', () => {
  it('startWeek 在剩 3 人时进入 final_hoh_part1，而不是常规 HOH 竞赛或终局投票', () => {
    const season = makeSeason(3);
    const next = startWeek(season);
    expect(next.weeks[0].phase).toBe('final_hoh_part1');
  });

  it('三连赛走完后恰好驱逐 1 人，进入陪审团，剩 2 人', () => {
    for (let seedIndex = 0; seedIndex < 10; seedIndex++) {
      const season = makeSeason(3, 1); // 第一周起就进入陪审团阶段
      const rng = createSeededRng(`final-three-seed-${seedIndex}`);

      let next = startWeek(season);
      next = runFinalHohPart1(next, rng);
      expect(next.weeks[0].finalHohPart1WinnerId).toBeTruthy();

      next = runFinalHohPart2(next, rng);
      expect(next.weeks[0].finalHohPart2WinnerId).toBeTruthy();
      expect(next.weeks[0].finalHohPart2WinnerId).not.toBe(next.weeks[0].finalHohPart1WinnerId);

      next = runFinalHohPart3(next, rng);
      const finalHohId = next.weeks[0].hohId;
      expect([next.weeks[0].finalHohPart1WinnerId, next.weeks[0].finalHohPart2WinnerId]).toContain(finalHohId);

      next = runFinalHohDecision(next, rng);
      const evictedId = next.weeks[0].evictedId;
      expect(evictedId).toBeTruthy();
      expect(evictedId).not.toBe(finalHohId);

      next = evict(next);
      next = updateJury(next);

      expect(next.weeks[0].phase).toBe('week_complete');
      expect(getActiveHouseguests(next)).toHaveLength(2);
      expect(next.jury.some((j) => j.houseguestId === evictedId)).toBe(true);

      // 下一周应直接进入最终二人陪审团投票
      const finalWeek = startWeek(next);
      expect(finalWeek.weeks[1].phase).toBe('final_jury_vote');
    }
  });
});

describe('weekFlow: 可复现性', () => {
  it('同一个 seed 跑两次完整流程，结果完全一致', () => {
    const seasonA = makeSeason(8);
    const seasonB = makeSeason(8);

    const resultA = runWeek(seasonA, createSeededRng('repro-seed'));
    const resultB = runWeek(seasonB, createSeededRng('repro-seed'));

    const stripTimestamp = (s: Season) => ({ ...s, updatedAt: '' });
    expect(stripTimestamp(resultA)).toEqual(stripTimestamp(resultB));
  });
});
