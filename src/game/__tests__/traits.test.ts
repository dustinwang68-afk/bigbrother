import { describe, expect, it } from 'vitest';
import {
  allianceFormTraitMultiplier,
  allyProtectionTraitMultiplier,
  betrayalMultiplierFromTraits,
  competitionScoreTraitBonus,
  freeroamTrustBiasFromTraits,
  grudgeGainTraitMultiplier,
  hasRecognizedHobby,
  nominationThreatWeightMultiplier,
  shareHobby,
  storyFactorTraitBonus,
} from '../traits';
import { getCompetitionScore, getPerceivedThreat } from '../types';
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

  it('精于算计降低看起来的威胁，张扬则提高；且都不影响实际竞赛分', () => {
    const calculating = baseHg({ personalityTags: ['calculating'] });
    const flashy = baseHg({ personalityTags: ['flashy'] });
    const plain = baseHg();

    expect(getCompetitionScore(calculating)).toBe(getCompetitionScore(plain));
    expect(getCompetitionScore(flashy)).toBe(getCompetitionScore(plain));
    expect(getPerceivedThreat(calculating)).toBeLessThan(getPerceivedThreat(plain));
    expect(getPerceivedThreat(flashy)).toBeGreaterThan(getPerceivedThreat(plain));
  });

  it('张扬/讨喜/幽默都会提高陪审团的叙事加成', () => {
    const base = storyFactorTraitBonus([]);
    expect(storyFactorTraitBonus(['flashy'])).toBeGreaterThan(base);
    expect(storyFactorTraitBonus(['charming'])).toBeGreaterThan(base);
    expect(storyFactorTraitBonus(['funny'])).toBeGreaterThan(base);
  });

  it('讲义气提高对盟友的投票保护倍率', () => {
    expect(allyProtectionTraitMultiplier(['ally_protective'])).toBeGreaterThan(1);
    expect(allyProtectionTraitMultiplier([])).toBe(1);
  });

  it('孤狼大幅降低结盟/入盟概率倍率', () => {
    expect(allianceFormTraitMultiplier(['lone_wolf'])).toBeLessThan(1);
    expect(allianceFormTraitMultiplier([])).toBe(1);
  });

  it('记仇放大仇恨增幅，大度缩小；两者叠加大致互相抵消', () => {
    const base = grudgeGainTraitMultiplier([]);
    expect(grudgeGainTraitMultiplier(['grudge_holder'])).toBeGreaterThan(base);
    expect(grudgeGainTraitMultiplier(['forgiving'])).toBeLessThan(base);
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
