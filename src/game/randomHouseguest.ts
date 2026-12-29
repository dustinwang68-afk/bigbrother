// ============================================================================
// 随机生成房客档案：用于房客库里快速填充一个"开箱即用"的房客
// ============================================================================

import type { HouseguestProfile } from './types';
import { PERSONALITY_TRAITS, HOBBY_KEYWORD_GROUPS, MAX_PERSONALITY_TAGS } from './traits';

const NAME_POOL = [
  '李明', '王芳', '张伟', '赵丽', '陈杰', '刘洋', '杨柳', '黄磊', '周婷', '吴昊',
  '徐静', '孙悦', '马超', '朱琳', '胡军', '林涛', '何静怡', '郭晓彤', '高远', '罗薇',
  '宋佳', '韩墨', '唐宁', '冯雪', '董成', '潘悦', '范晓明', '蔡文', '石磊', '姜楠',
];

const OCCUPATION_POOL = [
  '咖啡师', '健身教练', '程序员', '护士', '销售经理', '自由摄影师', '厨师',
  '幼儿园老师', '消防员', '美容师', '卡车司机', '演员', '调酒师', '花店老板',
  '瑜伽教练', '保险经纪人', '电竞选手', '兽医', '造型师', '退伍军人',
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

function randomStat(min = 25, max = 95): number {
  return Math.round(min + Math.random() * (max - min));
}

export type RandomHouseguestDraft = Omit<HouseguestProfile, 'id' | 'createdAt' | 'updatedAt' | 'seasonHistory'>;

/**
 * existingNames：房客库里已经存在的姓名，随机生成时会尽量避开，防止出现两位不同的房客
 * 重名——重名不会导致游戏逻辑出错（内部始终按 id 区分），但会让日志读起来像是"同一个人"，容易误解。
 */
export function generateRandomHouseguestDraft(existingNames: string[] = []): RandomHouseguestDraft {
  const tagCount = 1 + Math.floor(Math.random() * MAX_PERSONALITY_TAGS);
  const tags = pickMany(PERSONALITY_TRAITS.map((t) => t.id), tagCount);
  const hobbyGroupCount = 1 + Math.floor(Math.random() * 2);
  const hobbyGroups = pickMany(HOBBY_KEYWORD_GROUPS, hobbyGroupCount);
  const hobbies = hobbyGroups.map((g) => g[0]).join('、');

  const usedNames = new Set(existingNames);
  const availableNames = NAME_POOL.filter((n) => !usedNames.has(n));
  const name = availableNames.length > 0 ? pickOne(availableNames) : `${pickOne(NAME_POOL)}${Math.floor(Math.random() * 90 + 10)}`;

  return {
    name,
    age: randomStat(19, 55),
    occupation: pickOne(OCCUPATION_POOL),
    personality: '',
    personalityTags: tags,
    hobbies,
    avatarDataUrl: null,
    physical: randomStat(),
    socialIntelligence: randomStat(),
    strategy: randomStat(),
    threatManagement: randomStat(),
    adaptability: randomStat(),
    narrativeAwareness: randomStat(),
  };
}
