import { describe, expect, it } from 'vitest';
import {
  betrayalMultiplierFromTraits,
  competitionScoreTraitBonus,
  freeroamTrustBiasFromTraits,
  hasRecognizedHobby,
  nominationThreatWeightMultiplier,
  shareHobby,
} from '../traits';
import { getCompetitionScore } from '../types';
import type { Houseguest } from '../types';

function baseHg(overrides: Partial<Houseguest> = {}): Houseguest {
  return {
    id: 'x',
    poolProfileId: null,
    name: 'x',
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

describe('traits: 性格标签效果', () => {
  it('好胜标签提高综合实力分', () => {
    const plain = getCompetitionScore(baseHg());
    const competitive = getCompetitionScore(baseHg({ personalityTags: ['competitive'] }));
    expect(competitive).toBeGreaterThan(plain);
    expect(competitionScoreTraitBonus(['competitive'])).toBeGreaterThan(0);
    expect(competitionScoreTraitBonus([])).toBe(0);
  });

  it('谨慎/忠诚降低背叛倍率，善变/情绪化提高', () => {
    const base = betrayalMultiplierFromTraits([]);
    expect(betrayalMultiplierFromTraits(['cautious'])).toBeLessThan(base);
    expect(betrayalMultiplierFromTraits(['loyal'])).toBeLessThan(betrayalMultiplierFromTraits(['cautious']));
    expect(betrayalMultiplierFromTraits(['fickle'])).toBeGreaterThan(base);
    expect(betrayalMultiplierFromTraits(['emotional'])).toBeGreaterThan(base);
  });

  it('外向提高自由活动升温，内向降低', () => {
    expect(freeroamTrustBiasFromTraits(['extroverted'])).toBeGreaterThan(0);
    expect(freeroamTrustBiasFromTraits(['introverted'])).toBeLessThan(0);
  });

  it('强势性格提高提名时的威胁权重倍率', () => {
    expect(nominationThreatWeightMultiplier(['dominant'])).toBeGreaterThan(1);
    expect(nominationThreatWeightMultiplier([])).toBe(1);
  });
});

describe('traits: 爱好关键词匹配', () => {
  it('能识别关键词并判断两人是否有共同爱好分类', () => {
    expect(hasRecognizedHobby('喜欢健身和跑步')).toBe(true);
    expect(hasRecognizedHobby('说不清楚')).toBe(false);
    expect(shareHobby('健身、跑步', '每天锻炼')).toBe(true);
    expect(shareHobby('健身', '下棋')).toBe(false);
    expect(shareHobby('', '健身')).toBe(false);
  });
});
