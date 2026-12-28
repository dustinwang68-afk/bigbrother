import { describe, expect, it } from 'vitest';
import { generateTennisHouseguestDrafts } from '../tennisHouseguests';

describe('tennisHouseguests: 原创网球主题房客批量生成', () => {
  it('生成 50 位 ATP 风格 + 50 位 WTA 风格，姓名互不重复', () => {
    const drafts = generateTennisHouseguestDrafts();
    expect(drafts).toHaveLength(100);

    const atp = drafts.filter((d) => d.occupation.includes('ATP'));
    const wta = drafts.filter((d) => d.occupation.includes('WTA'));
    expect(atp).toHaveLength(50);
    expect(wta).toHaveLength(50);

    const names = new Set(drafts.map((d) => d.name));
    expect(names.size).toBe(100);
  });

  it('会避开已有房客库中的姓名', () => {
    const first = generateTennisHouseguestDrafts();
    const existingNames = first.slice(0, 10).map((d) => d.name);
    const second = generateTennisHouseguestDrafts(existingNames);
    const secondNames = new Set(second.map((d) => d.name));
    for (const name of existingNames) {
      expect(secondNames.has(name)).toBe(false);
    }
  });

  it('每位房客都有合理的三维数值和职业描述', () => {
    const drafts = generateTennisHouseguestDrafts();
    for (const d of drafts) {
      expect(d.occupation).toMatch(/职业网球运动员/);
      expect(d.avatarDataUrl).toBeNull();
      expect(d.physical).toBeGreaterThanOrEqual(0);
      expect(d.physical).toBeLessThanOrEqual(100);
      expect(d.intelligence).toBeGreaterThanOrEqual(0);
      expect(d.intelligence).toBeLessThanOrEqual(100);
      expect(d.social).toBeGreaterThanOrEqual(0);
      expect(d.social).toBeLessThanOrEqual(100);
      expect(d.personalityTags.length).toBeGreaterThan(0);
    }
  });
});
