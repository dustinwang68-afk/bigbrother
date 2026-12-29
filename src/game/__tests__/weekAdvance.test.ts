import { describe, expect, it } from 'vitest';
import type { Houseguest, Season } from '../types';
import { canAdvanceWeek, getNextWeekAction } from '../weekAdvance';
import { createSeededRng } from '../rng';

function makeHouseguest(id: string): Houseguest {
  return {
    id,
    poolProfileId: null,
    name: id,
    age: 25,
    occupation: '待业',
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
  };
}

function makeSeason(count: number): Season {
  return {
    id: 'season-advance',
    name: 'Advance Test',
    status: 'in_progress',
    currentWeek: 0,
    juryStartWeek: 5,
    houseguests: Array.from({ length: count }, (_, i) => makeHouseguest(`hg${i + 1}`)),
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

describe('weekAdvance: getNextWeekAction / canAdvanceWeek', () => {
  it('还没开局时，下一步是"开始新的一周"，且可以推进', () => {
    const season = makeSeason(8);
    expect(canAdvanceWeek(season)).toBe(true);
    const action = getNextWeekAction(season);
    expect(action?.label).toBe('开始新的一周');
  });

  it('连续调用 run 能一路把一周推进到结束（跟手动逐步点按钮等价）', () => {
    let season = makeSeason(8);
    const rng = createSeededRng('advance-chain-seed');
    let guard = 0;
    while (guard < 20) {
      const action = getNextWeekAction(season);
      if (!action) break;
      const before = season.weeks[season.weeks.length - 1]?.phase;
      season = action.run(season, rng);
      const after = season.weeks[season.weeks.length - 1]?.phase;
      if (after === 'week_complete' && before !== 'week_complete') break;
      guard++;
    }
    expect(season.weeks[season.weeks.length - 1].phase).toBe('week_complete');
    expect(season.weeks[season.weeks.length - 1].evictedId).toBeTruthy();
  });

  it('赛季已结束时，不再有下一步动作，也不能继续推进', () => {
    const season = { ...makeSeason(8), status: 'completed' as const };
    expect(getNextWeekAction(season)).toBeNull();
    expect(canAdvanceWeek(season)).toBe(false);
  });
});
