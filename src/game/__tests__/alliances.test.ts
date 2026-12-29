import { describe, expect, it } from 'vitest';
import type { Alliance, Houseguest, Season } from '../types';
import { createSeededRng } from '../rng';
import { evolveAlliances, recordAllianceBetrayal } from '../alliances';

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
});
