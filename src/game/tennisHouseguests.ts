// ============================================================================
// 原创网球主题房客批量生成：虚构的 ATP / WTA 风格职业网球选手，
// 姓名/数值/性格全部原创，不对应任何真实球员
// ============================================================================

import type { RandomHouseguestDraft } from './randomHouseguest';
import { PERSONALITY_TRAITS, MAX_PERSONALITY_TAGS } from './traits';

const ATP_FIRST_NAMES = [
  'Luca', 'Marco', 'Dario', 'Nikolai', 'Viktor', 'Mateo', 'Theo', 'Hugo', 'Diego', 'Andres',
  'Pavel', 'Milan', 'Jonas', 'Erik', 'Felix', 'Adrian', 'Tomas', 'Nico', 'Bruno', 'Kai',
];
const ATP_LAST_NAMES = [
  'Veron', 'Kovac', 'Novak', 'Lindqvist', 'Dubois', 'Fontaine', 'Alvarez', 'Moreno', 'Castillo', 'Keller',
  'Brandt', 'Huber', 'Santoro', 'Ricci', 'Bianchi', 'Sorensen', 'Baptiste', 'Laurent', 'Mercier', 'Oyelaran',
];

const WTA_FIRST_NAMES = [
  'Elena', 'Sofia', 'Mila', 'Nina', 'Clara', 'Ines', 'Luna', 'Vera', 'Noor', 'Freya',
  'Greta', 'Lucia', 'Marta', 'Paula', 'Sara', 'Zara', 'Emma', 'Livia', 'Anya', 'Dasha',
];
const WTA_LAST_NAMES = [
  'Petrova', 'Kowalska', 'Lindgren', 'Ferreira', 'Moretti', 'Castellano', 'Novakova', 'Dahl', 'Brennan', 'Okafor',
  'Haddad', 'Larsen', 'Mancini', 'Reyes', 'Sokolova', 'Vargas', 'Hoffmann', 'Costa', 'Bergstrom', 'Delacroix',
];

const TENNIS_PLAYSTYLE_HOBBIES = [
  '健身训练', '跑步', '下棋（研究对手打法）', '音乐放松', '园艺', '阅读运动心理学', '社交媒体互动',
];

function pickOne<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickMany<T>(arr: T[], count: number): T[] {
  const pool = [...arr];
  const result: T[] = [];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    result.push(pool.splice(idx, 1)[0]);
  }
  return result;
}

function randomStat(min: number, max: number): number {
  return Math.round(min + Math.random() * (max - min));
}

function buildUniqueNames(firstNames: string[], lastNames: string[], count: number, taken: Set<string>): string[] {
  const names: string[] = [];
  let guard = 0;
  while (names.length < count && guard < count * 50) {
    guard += 1;
    const candidate = `${pickOne(firstNames)} ${pickOne(lastNames)}`;
    if (taken.has(candidate)) continue;
    taken.add(candidate);
    names.push(candidate);
  }
  return names;
}

function buildPlayer(name: string, tour: 'ATP' | 'WTA'): RandomHouseguestDraft {
  const tagCount = 1 + Math.floor(Math.random() * MAX_PERSONALITY_TAGS);
  const personalityTags = pickMany(PERSONALITY_TRAITS.map((t) => t.id), tagCount);
  const hobbies = pickMany(TENNIS_PLAYSTYLE_HOBBIES, 1 + Math.floor(Math.random() * 2)).join('、');

  return {
    name,
    age: randomStat(18, 34),
    occupation: `职业网球运动员（${tour}）`,
    personality: '',
    personalityTags,
    hobbies,
    avatarDataUrl: null,
    // 职业选手体能普遍较高，智力/社交力分布更随机，体现不同球员风格
    physical: randomStat(65, 97),
    intelligence: randomStat(45, 90),
    social: randomStat(30, 90),
  };
}

/**
 * 生成 ATP 风格（50 人）+ WTA 风格（50 人）的原创网球主题房客草稿。
 * existingNames：房客库里已有的姓名，避免重名。
 */
export function generateTennisHouseguestDrafts(existingNames: string[] = []): RandomHouseguestDraft[] {
  const taken = new Set(existingNames);
  const atpNames = buildUniqueNames(ATP_FIRST_NAMES, ATP_LAST_NAMES, 50, taken);
  const wtaNames = buildUniqueNames(WTA_FIRST_NAMES, WTA_LAST_NAMES, 50, taken);

  return [
    ...atpNames.map((name) => buildPlayer(name, 'ATP')),
    ...wtaNames.map((name) => buildPlayer(name, 'WTA')),
  ];
}
