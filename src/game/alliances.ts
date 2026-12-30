// ============================================================================
// 联盟的自动形成/发展逻辑：没有玩家手动"拉盟友"的界面，联盟由房客之间的
// 好感度（信任值）自然结成——两人互相足够信任就可能结盟，足够信任盟内所有成员
// 也可能被邀请加入已有联盟。联盟会被 AI 的提名/Veto/投票决策实际使用（见 ai/*.ts）。
// ============================================================================

import type { Alliance, Houseguest, Season } from './types';
import { getActiveHouseguests } from './types';
import { trust, updateTrust, updateGrudge } from './relationships';
import { allianceFormTraitMultiplier } from './traits';
import type { RNG } from './rng';

/** 两人互相信任达到这个值以上，才有可能结成新联盟
 * （调低过：现在房屋闲逛的互动会更频繁地触发这项检查，门槛太高的话第一周基本不可能结盟） */
const ALLIANCE_FORM_TRUST_THRESHOLD = 62;
/** 每次检查时，满足条件的一对人实际结盟的概率（调高，让结盟不至于要等很多轮） */
const ALLIANCE_FORM_CHANCE = 0.65;
/** 非成员对联盟内所有成员的信任都达到这个值以上，才有可能被邀请入盟 */
const ALLIANCE_JOIN_TRUST_THRESHOLD = 58;
const ALLIANCE_JOIN_CHANCE = 0.45;
/** 联盟人数上限，避免最后所有人变成一个大联盟 */
const ALLIANCE_MAX_MEMBERS = 5;
/** 每人同一时间只能属于一个"存续中"的联盟——现实里联盟也很少互相高度重叠，
 * 重合度太高会让"是否联盟"这个信号在提名/Veto/投票里形同虚设（谁跟谁都算盟友），
 * 见 isInAnyActiveAlliance。
 * 同时存续的联盟数量上限（随在住人数缩放）：避免房子里一下子冒出七八个联盟，
 * 让每个联盟都显得无足轻重 */
function maxConcurrentAlliances(activeCount: number): number {
  return Math.max(1, Math.floor(activeCount / 5));
}

const ALLIANCE_NAME_POOL = [
  '深夜厨房同盟',
  '后花园联盟',
  '沙发政治联盟',
  '天台密谋团',
  '铁三角',
  '无敌同盟',
  '洗衣房联盟',
  '早餐桌联盟',
  '健身房战友团',
  '棋牌室联盟',
  '秘密结社',
  '贫民互助会',
];

function pickAllianceName(rng: RNG): string {
  return rng.pick(ALLIANCE_NAME_POOL);
}

function shareAnyActiveAlliance(aId: string, bId: string, alliances: Alliance[]): boolean {
  return alliances.some((a) => a.status === 'active' && a.memberIds.includes(aId) && a.memberIds.includes(bId));
}

/** 这个人现在是不是已经在某个"存续中"的联盟里了——用于强制同一时间只属于一个联盟，降低重合度 */
function isInAnyActiveAlliance(id: string, alliances: Alliance[]): boolean {
  return alliances.some((a) => a.status === 'active' && a.memberIds.includes(id));
}

function countActiveAlliances(alliances: Alliance[]): number {
  return alliances.filter((a) => a.status === 'active').length;
}

/**
 * 推进一次联盟的自然演化：检查是否有新联盟结成、是否有新人被邀请加入已有联盟。
 * 建议在每次自由活动日（好感度刚刚更新之后）调用一次。
 */
export function evolveAlliances(season: Season, rng: RNG): Season {
  const active = getActiveHouseguests(season);
  let alliances = season.alliances;

  // 1. 结盟：联盟至少要有 3 个人才算正式结成——两人互相信任只是必要条件，
  // 还需要同时存在至少一位对这两人都足够信任的"第三人"，三人一起才正式结盟
  // （现实里的联盟基本不会只是两人抱团，那更像是"暧昧"/个人同盟而不是正式联盟）
  //
  // 同时强制"每人只能属于一个存续联盟"+"同时存续的联盟总数有上限"：
  // 避免联盟之间高度重合、数量泛滥，导致"是否联盟"这个信号在决策里形同虚设。
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      if (countActiveAlliances(alliances) >= maxConcurrentAlliances(active.length)) break;
      const a = active[i];
      const b = active[j];
      if (shareAnyActiveAlliance(a.id, b.id, alliances)) continue;
      if (isInAnyActiveAlliance(a.id, alliances) || isInAnyActiveAlliance(b.id, alliances)) continue;
      const mutualTrust = Math.min(trust(season.relationships, a.id, b.id), trust(season.relationships, b.id, a.id));
      if (mutualTrust < ALLIANCE_FORM_TRUST_THRESHOLD) continue;

      const thirdCandidates = active
        .filter((h) => h.id !== a.id && h.id !== b.id)
        .filter((c) => !isInAnyActiveAlliance(c.id, alliances))
        .filter((c) => {
          const trustWithA = Math.min(trust(season.relationships, a.id, c.id), trust(season.relationships, c.id, a.id));
          const trustWithB = Math.min(trust(season.relationships, b.id, c.id), trust(season.relationships, c.id, b.id));
          return trustWithA >= ALLIANCE_FORM_TRUST_THRESHOLD && trustWithB >= ALLIANCE_FORM_TRUST_THRESHOLD;
        });
      if (thirdCandidates.length === 0) continue;
      const c = rng.pick(thirdCandidates);

      // "孤狼"性格更不容易结盟：取三人里最"孤狼"的那个来打折扣
      const formChance =
        ALLIANCE_FORM_CHANCE *
        Math.min(
          allianceFormTraitMultiplier(a.personalityTags),
          allianceFormTraitMultiplier(b.personalityTags),
          allianceFormTraitMultiplier(c.personalityTags)
        );
      if (rng.next() >= formChance) continue;

      const founder = [a, b, c].reduce((best, h) => (h.socialIntelligence > best.socialIntelligence ? h : best));
      const newAlliance: Alliance = {
        // 不用 crypto.randomUUID()：那样同一个随机种子跑两次会产生不同的联盟 id，
        // 破坏了整个游戏引擎"相同种子 = 相同结果"的可复现性约定
        id: `alliance-w${season.currentWeek}-${a.id}-${b.id}-${c.id}-${alliances.length}`,
        name: pickAllianceName(rng),
        isSecret: true,
        memberIds: [a.id, b.id, c.id],
        founderId: founder.id,
        formedWeek: season.currentWeek,
        status: 'active',
        betrayals: [],
        joinedWeek: { [a.id]: season.currentWeek, [b.id]: season.currentWeek, [c.id]: season.currentWeek },
      };
      alliances = [...alliances, newAlliance];
    }
  }

  // 2. 已有联盟吸纳新成员：非成员对盟内所有人信任都够高，就可能被拉入伙
  // （同样要求这个人目前不在任何其他存续联盟里，维持"每人只属于一个联盟"的互斥性）
  alliances = alliances.map((alliance) => {
    if (alliance.status !== 'active' || alliance.memberIds.length >= ALLIANCE_MAX_MEMBERS) return alliance;
    const outsiders = active.filter(
      (h) => !alliance.memberIds.includes(h.id) && !isInAnyActiveAlliance(h.id, alliances)
    );
    for (const outsider of outsiders) {
      const trustsEveryone = alliance.memberIds.every(
        (memberId) => trust(season.relationships, outsider.id, memberId) >= ALLIANCE_JOIN_TRUST_THRESHOLD
      );
      if (!trustsEveryone) continue;
      const joinChance = ALLIANCE_JOIN_CHANCE * allianceFormTraitMultiplier(outsider.personalityTags);
      if (rng.next() >= joinChance) continue;
      return {
        ...alliance,
        memberIds: [...alliance.memberIds, outsider.id],
        joinedWeek: { ...alliance.joinedWeek, [outsider.id]: season.currentWeek },
      };
    }
    return alliance;
  });

  return { ...season, alliances };
}

/**
 * 记录一次联盟背叛：背叛者投票驱逐了联盟本该保的人。
 * 背叛者会被直接请出这个联盟（这就是"脱离了联盟"）：联盟剩下的人如果还够 3 人，
 * 联盟照常存续；剩不够 3 人就只能整体瓦解（dissolved），但完整名单仍保留用于历史展示。
 */
export function recordAllianceBetrayal(
  season: Season,
  allianceId: string,
  betrayerId: string,
  targetId: string
): Season {
  const BETRAYAL_TRUST_PENALTY = 20;
  // 被盟友背叛是游戏里最伤感情的事件之一：光是信任值下降还不够，
  // 这笔账要实实在在记成怨恨，供以后的提名/Veto/投票乃至陪审团投票参考
  const BETRAYAL_GRUDGE_GAIN = 25;
  const MIN_ALLIANCE_MEMBERS = 3;

  const alliance = season.alliances.find((a) => a.id === allianceId);
  if (!alliance) return season;

  let nextRelationships = season.relationships;
  const otherMembers = alliance.memberIds.filter((id) => id !== betrayerId);
  for (const memberId of otherMembers) {
    nextRelationships = updateTrust(nextRelationships, betrayerId, memberId, -BETRAYAL_TRUST_PENALTY);
    nextRelationships = updateGrudge(nextRelationships, memberId, betrayerId, BETRAYAL_GRUDGE_GAIN);
  }

  const shouldDissolve = otherMembers.length < MIN_ALLIANCE_MEMBERS;

  const nextAlliances = season.alliances.map((a) =>
    a.id === allianceId
      ? {
          ...a,
          // 瓦解时保留完整名单（含背叛者）方便回看历史；没瓦解则把背叛者从现任成员里移除
          memberIds: shouldDissolve ? a.memberIds : otherMembers,
          status: shouldDissolve ? ('dissolved' as const) : a.status,
          betrayals: [...a.betrayals, { week: season.currentWeek, betrayerId, targetId }],
        }
      : a
  );

  return { ...season, relationships: nextRelationships, alliances: nextAlliances };
}

export function getHouseguestAlliances(houseguestId: string, alliances: Alliance[]): Alliance[] {
  return alliances.filter((a) => a.memberIds.includes(houseguestId));
}

export function nameOfHouseguest(houseguests: Houseguest[], id: string): string {
  return houseguests.find((h) => h.id === id)?.name ?? id;
}
