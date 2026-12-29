import { describe, expect, it } from 'vitest';
import type { Alliance, Houseguest, Relationship, WeekState } from '../types';
import { createSeededRng } from '../rng';
import { pickNominees, shareAlliance, type NominationContext } from '../ai/nomination';
import { decideVetoUsage, type VetoContext } from '../ai/veto';
import { decideAllVotes, type BatchVoteContext } from '../ai/voting';
import { tallyJuryVotes } from '../ai/jury';

function hg(id: string, skill = 50): Houseguest {
  // physical/intelligence/social 都设为 skill，getCompetitionScore 结果恰好等于 skill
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

function rel(guestA: string, guestB: string, trustScore: number, grudgeScore = 0): Relationship {
  return { guestA, guestB, trustScore, grudgeScore };
}

describe('nomination: 避开联盟、针对高威胁', () => {
  it('HOH 会优先提名联盟外的高威胁选手，而不是联盟内的低威胁盟友', () => {
    const hoh = hg('hoh', 50);
    const ally = hg('ally', 20); // 联盟内、低威胁
    const threatA = hg('threatA', 90); // 联盟外、高威胁
    const threatB = hg('threatB', 85); // 联盟外、高威胁
    const neutral = hg('neutral', 30);

    const alliances: Alliance[] = [{ id: 'a1', name: 'Core', isSecret: true, memberIds: [hoh.id, ally.id], founderId: hoh.id, formedWeek: 1, status: 'active', betrayals: [] }];

    const context: NominationContext = {
      hoh,
      candidates: [ally, threatA, threatB, neutral],
      relationships: [],
      alliances,
      hohMemory: [],
      weeks: [],
    };

    const nominees = pickNominees(context, createSeededRng('nom-seed'));
    expect(nominees).toContain(threatA.id);
    expect(nominees).toContain(threatB.id);
    expect(nominees).not.toContain(ally.id);
  });

  it('shareAlliance：已经瓦解（dissolved）的联盟不再算作盟友关系，只有 active 的联盟才算', () => {
    const alliances: Alliance[] = [
      { id: 'a1', name: 'Old Core', isSecret: true, memberIds: ['hoh', 'exAlly'], founderId: 'hoh', formedWeek: 1, status: 'dissolved', betrayals: [] },
      { id: 'a2', name: 'Current Core', isSecret: true, memberIds: ['hoh', 'ally'], founderId: 'hoh', formedWeek: 2, status: 'active', betrayals: [] },
    ];

    // 联盟已经瓦解：不该再被当成盟友关系（即使 memberIds 里还留着这两个人）
    expect(shareAlliance('hoh', 'exAlly', alliances)).toBe(false);
    // 还在生效的联盟：正常算作盟友关系
    expect(shareAlliance('hoh', 'ally', alliances)).toBe(true);
  });
});

describe('veto: 自己被提名必用（硬规则）', () => {
  it('不管权重如何，vetoHolder 自己在提名席时必定使用否决权自救', () => {
    const hoh = hg('hoh');
    const vetoHolder = hg('self');
    const otherNominee = hg('other');
    const active = [hoh, vetoHolder, otherNominee, hg('x1'), hg('x2')];

    const context: VetoContext = {
      vetoHolder,
      nominees: [vetoHolder, otherNominee],
      hoh,
      relationships: [],
      alliances: [],
      activeHouseguests: active,
      weeks: [],
      hohMemory: [],
      // 故意把联盟忠诚度和信任权重都设为 0，验证自救不依赖这些权重
      weights: { allianceLoyaltyWeight: 0, trustWeight: 0, backlashWeight: 999 },
    };

    const decision = decideVetoUsage(context, createSeededRng('veto-self-seed'));
    expect(decision.useVeto).toBe(true);
    expect(decision.saveId).toBe(vetoHolder.id);
  });
});

describe('veto: 反噬顾虑生效', () => {
  it('当救下某人会导致自己联盟成员被替补提名时，倾向不救', () => {
    const hoh = hg('hoh', 50);
    const vetoHolder = hg('vh', 50);
    const allyOfVh = hg('ally', 20); // 低威胁，但是 vetoHolder 的联盟成员
    const nomineeA = hg('nomA', 50); // vetoHolder 的联盟成员，若救TA，替补可能选中 allyOfVh
    const nomineeB = hg('nomB', 50); // 与 vetoHolder 无关

    const alliances: Alliance[] = [{ id: 'vhAlliance', name: 'VH Crew', isSecret: true, memberIds: [vetoHolder.id, nomineeA.id, allyOfVh.id], founderId: vetoHolder.id, formedWeek: 1, status: 'active', betrayals: [] }];
    // 让 HOH 对 allyOfVh 怀有强烈怨恨，使得"救 nomineeA 后替补选 allyOfVh"的预测更容易成立
    const relationships: Relationship[] = [rel(hoh.id, allyOfVh.id, 10, 90)];

    const active = [hoh, vetoHolder, nomineeA, nomineeB, allyOfVh];

    const context: VetoContext = {
      vetoHolder,
      nominees: [nomineeA, nomineeB],
      hoh,
      relationships,
      alliances,
      activeHouseguests: active,
      weeks: [],
      hohMemory: [],
    };

    const decision = decideVetoUsage(context, createSeededRng('veto-backlash-seed'));
    // 由于替补会打到自己联盟成员 allyOfVh，反噬权重应压低"救 nomineeA"的意愿，
    // 预期结果是不使用否决权（或至少不会救 nomineeA）
    if (decision.useVeto) {
      expect(decision.saveId).not.toBe(nomineeA.id);
    } else {
      expect(decision.useVeto).toBe(false);
    }
  });
});

describe('voting: 联盟一致投票（无背叛）', () => {
  it('当背叛不触发时，同联盟成员全部投向协商目标', () => {
    const nomA = hg('nomA');
    const nomB = hg('nomB');
    const member1 = hg('m1');
    const member2 = hg('m2');
    const alliances: Alliance[] = [{ id: 'all1', name: 'Squad', isSecret: false, memberIds: [member1.id, member2.id], founderId: member1.id, formedWeek: 1, status: 'active', betrayals: [] }];
    // 让联盟对 nomA 怨恨更高，协商目标应是 nomA
    const relationships: Relationship[] = [
      rel(member1.id, nomA.id, 50, 80),
      rel(member2.id, nomA.id, 50, 80),
      rel(member1.id, member2.id, 95), // 高内部信任 -> cohesion 高 -> 背叛概率低
    ];

    const context: BatchVoteContext = {
      voters: [member1, member2],
      nominees: [nomA, nomB],
      relationships,
      alliances,
      week: 1,
    };

    // 用一个不太可能触发小概率背叛的 seed；如仍不稳定，测试断言允许极少数背叛，
    // 这里主要验证"多数情况下联盟一致"这一行为存在
    const result = decideAllVotes(context, createSeededRng('vote-consensus-seed'));
    const targets = result.votes.map((v) => v.targetId);
    const allSame = targets.every((t) => t === targets[0]);
    expect(allSame).toBe(true);
    expect(targets[0]).toBe(nomA.id);
  });
});

describe('jury: 惩罚"沾血记录"', () => {
  it('在 trust/grudge 持平时，陪审员更倾向投给没有针对过自己的决赛者', () => {
    const juror = hg('juror');
    const cleanFinalist = hg('clean', 60);
    const bloodyFinalist = hg('bloody', 60);

    const relationships: Relationship[] = [
      rel(juror.id, cleanFinalist.id, 60, 10),
      rel(juror.id, bloodyFinalist.id, 60, 10),
    ];

    // bloodyFinalist 历史上当过 HOH 并提名过 juror
    const weeks: WeekState[] = [
      {
        week: 1,
        phase: 'week_complete',
        currentDay: 7,
        hohId: bloodyFinalist.id,
        nominees: [juror.id, 'someoneElse'],
        vetoCompetitors: [],
        vetoHolder: null,
        vetoUsed: false,
        vetoSavedId: null,
        replacementNominee: null,
        votes: [],
        evictedId: 'someoneElse',
        isDoubleEviction: false,
        haveNotIds: [],
        finalHohPart1WinnerId: null,
        finalHohPart2WinnerId: null,
      },
    ];

    const result = tallyJuryVotes([juror], [cleanFinalist, bloodyFinalist], relationships, weeks, createSeededRng('jury-seed'));
    expect(result.juryVotes[0].votedForId).toBe(cleanFinalist.id);
  });
});
