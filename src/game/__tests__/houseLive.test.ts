import { describe, expect, it } from 'vitest';
import type { Houseguest } from '../types';
import { createSeededRng } from '../rng';
import { runHouseLiveTick } from '../houseLive';
import { DEFAULT_ROOM_ID, HAVE_NOT_ROOM_ID } from '../house';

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
    socialIntelligence: 60,
    strategy: 60,
    threatManagement: 60,
    adaptability: 60,
    narrativeAwareness: 60,
    status: 'active',
    evictedWeek: null,
    currentRoom: DEFAULT_ROOM_ID,
    mood: 70,
    satiety: 70,
    isHaveNot: false,
    ...overrides,
  };
}

describe('houseLive: runHouseLiveTick', () => {
  it('贫民无论概率如何，始终待在贫民房', () => {
    const haveNot = makeHouseguest('h1', { isHaveNot: true, currentRoom: DEFAULT_ROOM_ID });
    const positions = { h1: DEFAULT_ROOM_ID };
    const rng = createSeededRng('havenot-tick-seed');

    const result = runHouseLiveTick([haveNot], positions, [], rng);
    expect(result.positions.h1).toBe(HAVE_NOT_ROOM_ID);
  });

  it('两人同处一室时，可能产生互动日志并更新好感度（信任分变化）', () => {
    const a = makeHouseguest('a', { socialIntelligence: 90, currentRoom: DEFAULT_ROOM_ID });
    const b = makeHouseguest('b', { socialIntelligence: 90, currentRoom: DEFAULT_ROOM_ID });
    const positions = { a: DEFAULT_ROOM_ID, b: DEFAULT_ROOM_ID };

    let sawEncounter = false;
    let sawRelationshipChange = false;
    for (let seedIndex = 0; seedIndex < 30 && !(sawEncounter && sawRelationshipChange); seedIndex++) {
      const rng = createSeededRng(`encounter-seed-${seedIndex}`);
      const result = runHouseLiveTick([a, b], positions, [], rng);
      const encounterEntries = result.newEntries.filter((e) => e.houseguestIds.length === 2);
      if (encounterEntries.length > 0) {
        sawEncounter = true;
        if (result.relationships.length > 0) sawRelationshipChange = true;
      }
    }

    expect(sawEncounter).toBe(true);
    expect(sawRelationshipChange).toBe(true);
  });

  it('夜间大家都回到各自分配到的床位，不产生新动态/好感度变化', () => {
    const a = makeHouseguest('a', { homeRoomId: 'f2_bed1', currentRoom: 'f3_gym' });
    const b = makeHouseguest('b', { homeRoomId: 'f4_hoh', currentRoom: 'f1_kitchen' });
    const positions = { a: 'f3_gym', b: 'f1_kitchen' };
    const rng = createSeededRng('night-seed');

    const result = runHouseLiveTick([a, b], positions, [], rng, true);
    expect(result.positions.a).toBe('f2_bed1');
    expect(result.positions.b).toBe('f4_hoh');
    expect(result.newEntries).toHaveLength(0);
    expect(result.relationships).toEqual([]);
  });

  it('夜间如果还没分配到床位（homeRoomId 缺失），留在当前房间而不是被塞进默认房间', () => {
    const a = makeHouseguest('a', { homeRoomId: undefined, currentRoom: 'f3_gym' });
    const b = makeHouseguest('b', { homeRoomId: undefined, currentRoom: 'f4_terrace' });
    const positions = { a: 'f3_gym', b: 'f4_terrace' };
    const rng = createSeededRng('no-home-room-night-seed');

    const result = runHouseLiveTick([a, b], positions, [], rng, true);
    // 不应该被统一吸到 DEFAULT_ROOM_ID（f1_living）
    expect(result.positions.a).toBe('f3_gym');
    expect(result.positions.b).toBe('f4_terrace');
  });

  it('产出的动态条数不会超过单次 tick 的上限（上限会随在住人数适当放宽）', () => {
    const houseguests = Array.from({ length: 20 }, (_, i) =>
      makeHouseguest(`hg${i}`, { currentRoom: i % 2 === 0 ? 'f1_living' : 'f1_study', socialIntelligence: 95 })
    );
    const positions: Record<string, string> = {};
    for (const h of houseguests) positions[h.id] = h.currentRoom!;

    const rng = createSeededRng('crowded-seed');
    const result = runHouseLiveTick(houseguests, positions, [], rng);
    // 20 人时上限 = max(3, ceil(20/3)) = 7
    expect(result.newEntries.length).toBeLessThanOrEqual(7);
  });

  it('同一个房间人多时，一个 tick 里可以撮合不止一对互动，避免只有落单的人才有动态', () => {
    const houseguests = Array.from({ length: 8 }, (_, i) =>
      makeHouseguest(`hg${i}`, { currentRoom: 'f1_living', socialIntelligence: 95 })
    );
    const positions: Record<string, string> = {};
    for (const h of houseguests) positions[h.id] = 'f1_living';

    let sawMultiplePairsInOneTick = false;
    for (let seedIndex = 0; seedIndex < 30 && !sawMultiplePairsInOneTick; seedIndex++) {
      const rng = createSeededRng(`multi-pair-seed-${seedIndex}`);
      const result = runHouseLiveTick(houseguests, positions, [], rng);
      const encounterEntries = result.newEntries.filter((e) => e.houseguestIds.length === 2);
      if (encounterEntries.length >= 2) sawMultiplePairsInOneTick = true;
    }

    expect(sawMultiplePairsInOneTick).toBe(true);
  });
});
