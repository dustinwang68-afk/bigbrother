// ============================================================================
// 性格标签 & 爱好关键词：把房客档案里的"软性"信息转换成具体、可计算的决策影响
// ============================================================================

export type PersonalityTraitId =
  | 'competitive' // 好胜
  | 'cautious' // 谨慎
  | 'loyal' // 忠诚
  | 'fickle' // 善变
  | 'emotional' // 情绪化
  | 'extroverted' // 外向 / 社牛
  | 'introverted' // 内向
  | 'dominant' // 强势
  | 'calculating' // 精于算计
  | 'flashy' // 张扬
  | 'charming' // 讨喜
  | 'funny' // 幽默
  | 'ally_protective' // 讲义气
  | 'lone_wolf' // 孤狼
  | 'grudge_holder' // 记仇
  | 'forgiving'; // 大度

export interface PersonalityTraitDef {
  id: PersonalityTraitId;
  label: string;
  /** 展示给玩家看的效果说明 */
  effect: string;
}

export const PERSONALITY_TRAITS: PersonalityTraitDef[] = [
  { id: 'competitive', label: '好胜', effect: '竞赛 / 陪审团实力分小幅加成' },
  { id: 'dominant', label: '强势', effect: '当选 HOH 时更倾向直接提名场上实力最强的人' },
  { id: 'cautious', label: '谨慎', effect: '投票时更不容易背叛联盟共识' },
  { id: 'loyal', label: '忠诚', effect: '投票时非常不容易背叛联盟共识' },
  { id: 'fickle', label: '善变', effect: '投票时更容易背叛联盟共识' },
  { id: 'emotional', label: '情绪化', effect: '更容易背叛联盟共识，仇恨也更容易升级' },
  { id: 'extroverted', label: '外向 / 社牛', effect: '自由活动日更容易和人升温好感度' },
  { id: 'introverted', label: '内向', effect: '自由活动日好感度升温较慢' },
  { id: 'calculating', label: '精于算计', effect: '实力相近时，看起来没那么有威胁，更不容易被提名/投票针对' },
  { id: 'flashy', label: '张扬', effect: '更容易被当成头号威胁，但陪审团投票时人设更出彩' },
  { id: 'charming', label: '讨喜', effect: '自由活动日好感度升温更快，陪审团眼中也更讨喜' },
  { id: 'funny', label: '幽默', effect: '陪审团投票时人设/叙事更占优势' },
  { id: 'ally_protective', label: '讲义气', effect: '投票时更不愿意对自己的盟友动手' },
  { id: 'lone_wolf', label: '孤狼', effect: '更不容易和别人自然结成或被邀请加入联盟' },
  { id: 'grudge_holder', label: '记仇', effect: '一旦产生摩擦，仇恨值会涨得更猛' },
  { id: 'forgiving', label: '大度', effect: '就算有摩擦，仇恨值涨得也比较克制' },
];

export const MAX_PERSONALITY_TAGS = 4;

export function competitionScoreTraitBonus(tags: string[]): number {
  return tags.includes('competitive') ? 8 : 0;
}

/** 投票背叛概率的倍率：谨慎/忠诚降低，善变/情绪化提高，可叠加 */
export function betrayalMultiplierFromTraits(tags: string[]): number {
  let multiplier = 1;
  if (tags.includes('cautious')) multiplier *= 0.75;
  if (tags.includes('loyal')) multiplier *= 0.6;
  if (tags.includes('fickle')) multiplier *= 1.4;
  if (tags.includes('emotional')) multiplier *= 1.2;
  return multiplier;
}

/** 自由活动日好感度升温的额外加减分 */
export function freeroamTrustBiasFromTraits(tags: string[]): number {
  let bias = 0;
  if (tags.includes('extroverted')) bias += 2;
  if (tags.includes('introverted')) bias -= 2;
  return bias;
}

/** 情绪化的人仇恨更容易进一步恶化 */
export function grudgeEscalationBonusFromTraits(tags: string[]): number {
  return tags.includes('emotional') ? 0.15 : 0;
}

/** 强势的 HOH 提名时更看重候选人的实际竞赛实力（威胁程度） */
export function nominationThreatWeightMultiplier(tags: string[]): number {
  return tags.includes('dominant') ? 1.5 : 1;
}

/** "看起来有多大威胁"的性格修正：精于算计会藏得更深，张扬则相反，更容易被当成目标
 * （正数降低威胁感知，负数提高；和 Houseguest.threatManagement 数值叠加使用） */
export function threatPerceptionTraitAdjustment(tags: string[]): number {
  let adjustment = 0;
  if (tags.includes('calculating')) adjustment += 10;
  if (tags.includes('flashy')) adjustment -= 10;
  return adjustment;
}

/** 陪审团投票时的"叙事加成"：张扬/讨喜/幽默都会让陪审团更容易记住你的游戏线
 * （和 Houseguest.narrativeAwareness/100 相加后再乘权重） */
export function storyFactorTraitBonus(tags: string[]): number {
  let bonus = 0;
  if (tags.includes('flashy')) bonus += 0.08;
  if (tags.includes('charming')) bonus += 0.05;
  if (tags.includes('funny')) bonus += 0.08;
  return bonus;
}

/** 讲义气：投票时对盟友的"保护权重"再放大一些 */
export function allyProtectionTraitMultiplier(tags: string[]): number {
  return tags.includes('ally_protective') ? 1.6 : 1;
}

/** 孤狼：自然结盟/被邀请入盟的概率大幅降低 */
export function allianceFormTraitMultiplier(tags: string[]): number {
  return tags.includes('lone_wolf') ? 0.35 : 1;
}

/** 记仇 / 大度：仇恨值每次升级实际增加的幅度倍率，可叠加（两个记仇的人冲突起来会特别狠） */
export function grudgeGainTraitMultiplier(tags: string[]): number {
  let multiplier = 1;
  if (tags.includes('grudge_holder')) multiplier *= 1.5;
  if (tags.includes('forgiving')) multiplier *= 0.6;
  return multiplier;
}

// ----------------------------------------------------------------------------
// 爱好关键词匹配（自由文本模糊匹配，不要求精确对应）
// ----------------------------------------------------------------------------

export const HOBBY_KEYWORD_GROUPS: string[][] = [
  ['健身', '运动', '锻炼', '跑步'],
  ['读书', '阅读', '书'],
  ['下棋', '棋牌', '桌游', '打牌', '麻将'],
  ['烹饪', '做饭', '美食', '厨艺'],
  ['园艺', '种花', '植物', '养花'],
  ['音乐', '唱歌', '乐器', '弹琴'],
  ['台球', '桌球'],
  ['社交', '聊天', '交友', '八卦'],
];

export function hobbyGroupIndices(hobbies: string): number[] {
  if (!hobbies) return [];
  const indices: number[] = [];
  HOBBY_KEYWORD_GROUPS.forEach((group, i) => {
    if (group.some((kw) => hobbies.includes(kw))) indices.push(i);
  });
  return indices;
}

/** 两人的爱好是否有重叠分类（供自由活动日好感度加成使用） */
export function shareHobby(hobbiesA: string, hobbiesB: string): boolean {
  const a = hobbyGroupIndices(hobbiesA);
  if (a.length === 0) return false;
  const b = hobbyGroupIndices(hobbiesB);
  return a.some((i) => b.includes(i));
}

export function hasRecognizedHobby(hobbies: string): boolean {
  return hobbyGroupIndices(hobbies).length > 0;
}
