import { describe, expect, it } from 'vitest';
import type { Houseguest } from '../types';
import { computeDefaultJuryStartWeek, getCompetitionScore, getPerceivedThreat, migrateHouseguest } from '../types';

function makeHouseguest(overrides: Partial<Houseguest> = {}): Houseguest {
  return {
    id: 'h',
    poolProfileId: null,
    name: 'h',
    age: 25,
    occupation: '',
    personality: '',
    personalityTags: [],
    hobbies: '',
    avatarDataUrl: null,
    physical: 50,
    socialIntelligence: 50,
    strategy: 50,
    threatManagement: 50,
    adaptability: 50,
    narrativeAwareness: 50,
    status: 'active',
    evictedWeek: null,
    mood: 70,
    satiety: 70,
    isHaveNot: false,
    ...overrides,
  };
}

describe('六维能力值：getCompetitionScore', () => {
  it('按体能 45% / 策略 25% / 社交智力 10% / 适应力 20% 加权，不含威胁管理与叙事意识', () => {
    const h = makeHouseguest({
      physical: 80,
      strategy: 60,
      socialIntelligence: 40,
      adaptability: 20,
      threatManagement: 100, // 不应影响竞赛分
      narrativeAwareness: 100, // 不应影响竞赛分
    });
    const expected = 80 * 0.45 + 60 * 0.25 + 40 * 0.1 + 20 * 0.2;
    expect(getCompetitionScore(h)).toBeCloseTo(expected, 5);
  });

  it('"好胜"性格标签会额外加 8 分', () => {
    const base = makeHouseguest();
    const competitive = makeHouseguest({ personalityTags: ['competitive'] });
    expect(getCompetitionScore(competitive) - getCompetitionScore(base)).toBeCloseTo(8, 5);
  });
});

describe('六维能力值：getPerceivedThreat', () => {
  it('威胁管理越高，看起来的威胁分越低（但不影响实际竞赛分）', () => {
    const low = makeHouseguest({ threatManagement: 0 });
    const high = makeHouseguest({ threatManagement: 100 });

    expect(getCompetitionScore(low)).toBe(getCompetitionScore(high));
    expect(getPerceivedThreat(high)).toBeLessThan(getPerceivedThreat(low));
    expect(getPerceivedThreat(low) - getPerceivedThreat(high)).toBeCloseTo(100 * 0.3, 5);
  });

  it('不会被威胁管理压成负数', () => {
    const h = makeHouseguest({ physical: 0, strategy: 0, socialIntelligence: 0, adaptability: 0, threatManagement: 100 });
    expect(getPerceivedThreat(h)).toBe(0);
  });
});

describe('六维能力值：旧存档迁移', () => {
  it('旧版三维数据（intelligence/physical/social）会被安全迁移成六维，新增维度给中性值 50', () => {
    const legacy = {
      ...makeHouseguest(),
      intelligence: 70,
      physical: 65,
      social: 55,
    } as unknown as Houseguest;
    // 模拟旧存档：delete 掉新字段，只保留三个旧字段
    delete (legacy as Partial<Houseguest>).socialIntelligence;
    delete (legacy as Partial<Houseguest>).strategy;
    delete (legacy as Partial<Houseguest>).threatManagement;
    delete (legacy as Partial<Houseguest>).adaptability;
    delete (legacy as Partial<Houseguest>).narrativeAwareness;

    const migrated = migrateHouseguest(legacy);
    expect(migrated.physical).toBe(65);
    expect(migrated.socialIntelligence).toBe(55); // 来自旧的 social
    expect(migrated.strategy).toBe(70); // 来自旧的 intelligence
    expect(migrated.threatManagement).toBe(50);
    expect(migrated.adaptability).toBe(50);
    expect(migrated.narrativeAwareness).toBe(50);
  });

  it('已经是新格式的数据，迁移是幂等的（不会被重新改写）', () => {
    const h = makeHouseguest({ physical: 10, socialIntelligence: 20, strategy: 30, threatManagement: 40, adaptability: 60, narrativeAwareness: 80 });
    expect(migrateHouseguest(h)).toEqual(h);
  });
});

describe('computeDefaultJuryStartWeek：根据总人数推出一个让陪审团规模贴近经典比例的开始周数', () => {
  it('16 人参赛时，陪审团开始周数应该是第 8 周（对应 7 人陪审团）', () => {
    expect(computeDefaultJuryStartWeek(16)).toBe(8);
  });

  it('人数更少时，陪审团开始周数也相应提前，且不会低于第 1 周', () => {
    expect(computeDefaultJuryStartWeek(9)).toBe(1);
    expect(computeDefaultJuryStartWeek(6)).toBe(1);
  });
});
