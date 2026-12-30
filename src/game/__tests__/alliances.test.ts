import { describe, expect, it } from 'vitest';
import type { Alliance, Houseguest, Season } from '../types';
import { createSeededRng } from '../rng';
import { evolveAlliances, recordAllianceBetrayal } from '../alliances';
import { grudge } from '../relationships';

function makeHouseguest(id: string, overrides: Partial<Houseguest> = {}): Houseguest {
  return {
    id,
    poolProfileId: null,
    name: id,
    age: 25,
    occupation: '待业',
    personality: '待定',
    personalityTags: [],
    hobbies: '',
    avatarDataUrl: null,
    physical: 60,
    socialIntelligence: 70,
    strategy: 60,
    threatManagement: 60,
    adaptability: 60,
    narrativeAwareness: 60,
    status: 'active',
    evictedWeek: null,
    mood: 70,
    satiety: 70,
    isHaveNot: false,
    ...overrides,
  };
}

function makeSeason(houseguests: Houseguest[], alliances: Alliance[] = []): Season {
  return {
    id: 'season-alliance-test',
    name: 'Alliance Test Season',
    status: 'in_progress',
    currentWeek: 2,
    juryStartWeek: 5,
    houseguests,
    relationships: [],
    alliances,
    weeks: [],
    jury: [],
    juryVotes: [],
    memories: {},
    winnerId: null,
    runnerUpId: null,
    updatedAt: new Date().toISOString(),
  };
}

describe('alliances: evolveAlliances', () => {
  it('三人互相信任值都足够高时，经过多次调用后会自然结成至少 3 人的联盟', () => {
    const a = makeHouseguest('a');
    const b = makeHouseguest('b');
    const c = makeHouseguest('c');
    const season = makeSeason([a, b, c]);
    const highTrustRelationships = [
      { guestA: 'a', guestB: 'b', trustScore: 90, grudgeScore: 0 },
      { guestA: 'a', guestB: 'c', trustScore: 90, grudgeScore: 0 },
      { guestA: 'b', guestB: 'c', trustScore: 90, grudgeScore: 0 },
    ];

    let formed = false;
    for (let seedIndex = 0; seedIndex < 30 && !formed; seedIndex++) {
      const rng = createSeededRng(`alliance-form-seed-${seedIndex}`);
      const result = evolveAlliances({ ...season, relationships: highTrustRelationships }, rng);
      if (result.alliances.length > 0) {
        formed = true;
        expect(result.alliances[0].memberIds.sort()).toEqual(['a', 'b', 'c']);
        expect(['a', 'b', 'c']).toContain(result.alliances[0].founderId);
        expect(result.alliances[0].status).toBe('active');
      }
    }
    expect(formed).toBe(true);
  });

  it('只有两人互相信任、没有第三人同时信任这两人时，不会结成联盟（联盟至少要 3 人）', () => {
    const a = makeHouseguest('a');
    const b = makeHouseguest('b');
    const c = makeHouseguest('c');
    const season = makeSeason([a, b, c]);
    const relationships = [
      { guestA: 'a', guestB: 'b', trustScore: 90, grudgeScore: 0 },
      { guestA: 'a', guestB: 'c', trustScore: 20, grudgeScore: 0 },
      { guestA: 'b', guestB: 'c', trustScore: 20, grudgeScore: 0 },
    ];

    for (let seedIndex = 0; seedIndex < 20; seedIndex++) {
      const rng = createSeededRng(`alliance-need-third-seed-${seedIndex}`);
      const result = evolveAlliances({ ...season, relationships }, rng);
      expect(result.alliances).toHaveLength(0);
    }
  });

  it('信任值不够时，不会结成联盟', () => {
    const a = makeHouseguest('a');
    const b = makeHouseguest('b');
    const c = makeHouseguest('c');
    const season = {
      ...makeSeason([a, b, c]),
      relationships: [
        { guestA: 'a', guestB: 'b', trustScore: 50, grudgeScore: 0 },
        { guestA: 'a', guestB: 'c', trustScore: 50, grudgeScore: 0 },
        { guestA: 'b', guestB: 'c', trustScore: 50, grudgeScore: 0 },
      ],
    };

    for (let seedIndex = 0; seedIndex < 20; seedIndex++) {
      const rng = createSeededRng(`alliance-no-form-seed-${seedIndex}`);
      const result = evolveAlliances(season, rng);
      expect(result.alliances).toHaveLength(0);
    }
  });

  it('每人同一时间只能属于一个存续联盟：已经在联盟里的人不会被拉进第二个联盟', () => {
    // a 已经和 b、c 结盟；d、e 和 a 互相高度信任，但房子里没有其他人同时信任 d 和 e，
    // 所以哪怕 a 本身信任值够高，也不该被吸收进一个围绕 d/e 的新联盟——a 已经"名花有主"了
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const houseguests = ids.map((id) => makeHouseguest(id));
    const existingAlliance: Alliance = {
      id: 'existing',
      name: '元老联盟',
      isSecret: true,
      memberIds: ['a', 'b', 'c'],
      founderId: 'a',
      formedWeek: 1,
      status: 'active',
      betrayals: [],
      joinedWeek: { a: 1, b: 1, c: 1 },
    };
    const season = makeSeason(houseguests, [existingAlliance]);
    const relationships = [
      { guestA: 'a', guestB: 'd', trustScore: 90, grudgeScore: 0 },
      { guestA: 'a', guestB: 'e', trustScore: 90, grudgeScore: 0 },
      { guestA: 'd', guestB: 'e', trustScore: 90, grudgeScore: 0 },
    ];

    for (let seedIndex = 0; seedIndex < 20; seedIndex++) {
      const rng = createSeededRng(`alliance-exclusivity-seed-${seedIndex}`);
      const result = evolveAlliances({ ...season, relationships }, rng);
      // 不应该有新联盟结成：d、e 唯一共同信任的第三人就是已经结盟的 a
      expect(result.alliances).toHaveLength(1);
      expect(result.alliances[0].memberIds.sort()).toEqual(['a', 'b', 'c']);
    }
  });

  it('同时存续的联盟数量有上限：人数较少时不会同时冒出太多联盟', () => {
    // 10 人在住，三组互不重叠的三人团体互相都高度信任——如果不限制联盟总数，
    // 这三组都会结成联盟；但上限是 floor(10/5)=2，所以最多只能存续 2 个
    const trioA = ['a1', 'a2', 'a3'];
    const trioB = ['b1', 'b2', 'b3'];
    const trioC = ['c1', 'c2', 'c3'];
    const filler = ['x1'];
    const ids = [...trioA, ...trioB, ...trioC, ...filler];
    const houseguests = ids.map((id) => makeHouseguest(id));
    const season = makeSeason(houseguests);

    const relationships = [];
    for (const trio of [trioA, trioB, trioC]) {
      for (let i = 0; i < trio.length; i++) {
        for (let j = i + 1; j < trio.length; j++) {
          relationships.push({ guestA: trio[i], guestB: trio[j], trustScore: 90, grudgeScore: 0 });
        }
      }
    }

    let maxObserved = 0;
    for (let seedIndex = 0; seedIndex < 30; seedIndex++) {
      const rng = createSeededRng(`alliance-cap-seed-${seedIndex}`);
      const result = evolveAlliances({ ...season, relationships }, rng);
      expect(result.alliances.length).toBeLessThanOrEqual(2);
      maxObserved = Math.max(maxObserved, result.alliances.length);
    }
    // 确认上限机制真的会被触发到（而不是巧合地从没达到过 2 个）
    expect(maxObserved).toBe(2);
  });
});

describe('alliances: recordAllianceBetrayal', () => {
  it('背叛会降低背叛者与其他盟友的信任，并记录背叛事件', () => {
    const a = makeHouseguest('a');
    const b = makeHouseguest('b');
    const alliance: Alliance = {
      id: 'ally1',
      name: '测试联盟',
      isSecret: true,
      memberIds: ['a', 'b'],
      founderId: 'a',
      formedWeek: 1,
      status: 'active',
      betrayals: [],
    };
    const season = {
      ...makeSeason([a, b], [alliance]),
      relationships: [{ guestA: 'a', guestB: 'b', trustScore: 80, grudgeScore: 0 }],
    };

    const next = recordAllianceBetrayal(season, 'ally1', 'b', 'someoneElse');
    const updatedAlliance = next.alliances.find((x) => x.id === 'ally1')!;
    expect(updatedAlliance.betrayals).toHaveLength(1);
    expect(updatedAlliance.betrayals[0]).toMatchObject({ betrayerId: 'b', targetId: 'someoneElse' });

    const rel = next.relationships.find(
      (r) => [r.guestA, r.guestB].includes('a') && [r.guestA, r.guestB].includes('b')
    )!;
    expect(rel.trustScore).toBeLessThan(80);
  });

  it('信任崩盘到阈值以下时，联盟会被标记为已瓦解', () => {
    const a = makeHouseguest('a');
    const b = makeHouseguest('b');
    const alliance: Alliance = {
      id: 'ally1',
      name: '测试联盟',
      isSecret: true,
      memberIds: ['a', 'b'],
      founderId: 'a',
      formedWeek: 1,
      status: 'active',
      betrayals: [],
    };
    const season = {
      ...makeSeason([a, b], [alliance]),
      relationships: [{ guestA: 'a', guestB: 'b', trustScore: 40, grudgeScore: 0 }],
    };

    const next = recordAllianceBetrayal(season, 'ally1', 'b', 'someoneElse');
    const updatedAlliance = next.alliances.find((x) => x.id === 'ally1')!;
    expect(updatedAlliance.status).toBe('dissolved');
  });

  it('人数较多的联盟里，背叛者会被直接请出联盟（脱离），其余人剩下够 3 人时联盟照常存续', () => {
    const a = makeHouseguest('a');
    const b = makeHouseguest('b');
    const c = makeHouseguest('c');
    const d = makeHouseguest('d'); // 背叛者
    const alliance: Alliance = {
      id: 'ally1',
      name: '四人联盟',
      isSecret: true,
      memberIds: ['a', 'b', 'c', 'd'],
      founderId: 'a',
      formedWeek: 1,
      status: 'active',
      betrayals: [],
      joinedWeek: { a: 1, b: 1, c: 1, d: 1 },
    };
    const season = {
      ...makeSeason([a, b, c, d], [alliance]),
      relationships: [
        { guestA: 'a', guestB: 'd', trustScore: 80, grudgeScore: 0 },
        { guestA: 'b', guestB: 'd', trustScore: 80, grudgeScore: 0 },
        { guestA: 'c', guestB: 'd', trustScore: 80, grudgeScore: 0 },
      ],
    };

    const next = recordAllianceBetrayal(season, 'ally1', 'd', 'someoneElse');
    const updatedAlliance = next.alliances.find((x) => x.id === 'ally1')!;
    // 联盟还剩 3 人，足够继续存续，但背叛者本人已经不在成员名单里了——这就是"脱离了联盟"
    expect(updatedAlliance.status).toBe('active');
    expect(updatedAlliance.memberIds.sort()).toEqual(['a', 'b', 'c']);
    expect(updatedAlliance.memberIds).not.toContain('d');

    // 背叛这件事也该被记成实打实的怨恨，而不只是信任值下降
    expect(grudge(next.relationships, 'a', 'd')).toBeGreaterThan(0);
  });
});
