// ============================================================================
// 房屋可视化·"观察模式"每一跳（tick）的纯函数逻辑：
// 房客闲逛换房间、同处一室时生成互动动态、互动会真实影响好感度（好感度继续影响
// AI 决策，见 weekFlow.ts / ai/*.ts 里对 relationships 的读取）。
// ============================================================================

import type { ActivityLogEntry, Houseguest, Relationship } from './types';
import { DEFAULT_ROOM_ID, HAVE_NOT_ROOM_ID, WANDERABLE_ROOM_IDS, getRoom } from './house';
import {
  freeroamTrustBiasFromTraits,
  grudgeEscalationBonusFromTraits,
  grudgeGainTraitMultiplier,
  hobbyGroupIndices,
  shareHobby,
} from './traits';
import { grudge, updateGrudge, updateTrust } from './relationships';
import type { RNG } from './rng';
import {
  CATEGORY_SOLO_ACTIVITIES,
  ENCOUNTER_TENSE_ACTIVITIES,
  ENCOUNTER_WARM_ACTIVITIES,
  HOBBY_GROUP_ACTIVITIES,
  getRoomCategory,
  pickRandom,
} from './activityFlavors';

/** 每次换房间的概率（调高一些，避免大家长期堆在同一个房间不动） */
export const WANDER_CHANCE = 0.45;
/** 独自待在房间时，生成一条"动态"的概率 */
const SOLO_ACTIVITY_CHANCE = 0.45;
/** 两人同处一室时，生成一次互动的概率 */
const ENCOUNTER_CHANCE = 0.55;
/** 单次 tick 最多产出的动态条数（避免房客很多时刷屏）；房客越多，上限也会按比例放宽，
 * 否则人多的时候大部分人都轮不到，动态会被少数几个落单的人长期霸屏 */
const MIN_MAX_ENTRIES_PER_TICK = 3;
/** 一个房间里挤的人越多，这一个 tick 里允许撮合的互动对数也越多（但设了上限避免刷屏） */
const MAX_PAIRS_PER_ROOM_PER_TICK = 3;

/** 爱好关键词分组下标 → 更"对口"的房间类别（见 traits.ts 的 HOBBY_KEYWORD_GROUPS 顺序） */
const HOBBY_INDEX_PREFERRED_CATEGORY: Record<number, string> = {
  0: 'gym', // 健身
  1: 'study', // 读书
  2: 'games', // 下棋
  3: 'kitchen', // 烹饪
  4: 'garden', // 园艺
  5: 'lounge', // 音乐
  6: 'games', // 台球
  7: 'lounge', // 社交
};

export interface HouseLiveTickResult {
  positions: Record<string, string>;
  relationships: Relationship[];
  newEntries: ActivityLogEntry[];
}

function nextPositions(
  activeHouseguests: Houseguest[],
  positions: Record<string, string>,
  rng: RNG,
  isNight: boolean
): Record<string, string> {
  const next = { ...positions };
  for (const h of activeHouseguests) {
    if (h.isHaveNot) {
      next[h.id] = HAVE_NOT_ROOM_ID; // 贫民无论白天黑夜都固定住在贫民房
      continue;
    }
    if (isNight) {
      // 夜间大家各自回房睡觉：HOH 回 HOH 房，其他人回本周分配到的卧室；
      // 如果还没分配到床位（比如本周 HOH 竞赛还没跑过），不要把人全部塞进同一个默认房间
      // （那样每晚都会把一整屋子人重新"吸"回同一间客厅，白天也救不回来）——
      // 退而求其次，留在当前房间，真的没有当前房间记录时才兜底用默认房间
      next[h.id] = h.homeRoomId ?? positions[h.id] ?? DEFAULT_ROOM_ID;
      continue;
    }
    if (rng.next() < WANDER_CHANCE) {
      const candidates = WANDERABLE_ROOM_IDS.filter((id) => id !== HAVE_NOT_ROOM_ID && id !== positions[h.id]);
      if (candidates.length > 0) next[h.id] = rng.pick(candidates);
    }
  }
  return next;
}

function soloActivityEntry(h: Houseguest, roomId: string, rng: RNG): ActivityLogEntry | null {
  const room = getRoom(roomId);
  if (!room) return null;
  if (rng.next() >= SOLO_ACTIVITY_CHANCE) return null;

  const category = getRoomCategory(room.name);
  const matchedHobbyIndex = hobbyGroupIndices(h.hobbies).find((i) => HOBBY_INDEX_PREFERRED_CATEGORY[i] === category);
  const pool =
    matchedHobbyIndex !== undefined && HOBBY_GROUP_ACTIVITIES[matchedHobbyIndex]
      ? HOBBY_GROUP_ACTIVITIES[matchedHobbyIndex]
      : CATEGORY_SOLO_ACTIVITIES[category];
  if (!pool || pool.length === 0) return null;

  const template = pickRandom(pool);
  return {
    id: `${h.id}-${Date.now()}-${Math.floor(rng.next() * 1e6)}`,
    ts: Date.now(),
    houseguestIds: [h.id],
    roomName: room.name,
    text: template.verb,
    sound: template.sound,
    quote: pickRandom(template.quotes),
  };
}

function encounterEntry(
  a: Houseguest,
  b: Houseguest,
  roomId: string,
  relationships: Relationship[],
  rng: RNG
): { entry: ActivityLogEntry; nextRelationships: Relationship[] } | null {
  const room = getRoom(roomId);
  if (!room) return null;
  if (rng.next() >= ENCOUNTER_CHANCE) return null;

  const socialBias = (a.socialIntelligence + b.socialIntelligence) / 200; // 0~1
  const existingGrudge = grudge(relationships, a.id, b.id);
  const traitBias = freeroamTrustBiasFromTraits(a.personalityTags) + freeroamTrustBiasFromTraits(b.personalityTags);
  const hobbySharedBonus = shareHobby(a.hobbies, b.hobbies) ? 1.5 : 0;
  // 幅度比"自由活动日"小很多：这个互动每天可能发生很多次，避免好感度一天内暴涨暴跌
  const trustDelta = Math.round(0.5 + socialBias * 1.5 - existingGrudge / 60 + traitBias * 0.3 + hobbySharedBonus);

  let nextRelationships = updateTrust(relationships, a.id, b.id, trustDelta);
  let isTense = trustDelta <= 0;

  // 注意：这里不再要求"已经有怨恨"才会累积怨恨——否则怨恨值永远困在 0（鸡生蛋问题），
  // 实际上永远不会被用到。只要这次互动是"冷场/不愉快"（trustDelta <= 0），就至少留下一点小疙瘩；
  // 已经有怨恨积累时，摩擦更容易火上浇油，涨得更快更猛。
  if (isTense) {
    // 适应力/韧性越强，越不容易被一次摩擦激化成更深的仇怨
    const adaptabilityDamping = (a.adaptability + b.adaptability) / 600;
    const escalationChance = Math.max(
      0,
      (0.3 + grudgeEscalationBonusFromTraits(a.personalityTags) + grudgeEscalationBonusFromTraits(b.personalityTags)) * 0.3 -
        adaptabilityDamping
    );
    const grudgeGainMultiplier = grudgeGainTraitMultiplier(a.personalityTags) * grudgeGainTraitMultiplier(b.personalityTags);
    const grudgeGain =
      existingGrudge > 30 && rng.next() < escalationChance
        ? Math.round((1 + existingGrudge / 60) * grudgeGainMultiplier)
        : Math.max(1, Math.round(0.5 * grudgeGainMultiplier));
    nextRelationships = updateGrudge(nextRelationships, a.id, b.id, grudgeGain);
  }

  const pool = isTense ? ENCOUNTER_TENSE_ACTIVITIES : ENCOUNTER_WARM_ACTIVITIES;
  const template = pickRandom(pool);

  const entry: ActivityLogEntry = {
    id: `${a.id}-${b.id}-${Date.now()}-${Math.floor(rng.next() * 1e6)}`,
    ts: Date.now(),
    houseguestIds: [a.id, b.id],
    roomName: room.name,
    text: template.verb,
    sound: template.sound,
    quote: pickRandom(template.quotes),
    trustDelta,
  };

  return { entry, nextRelationships };
}

/**
 * 推进一个 tick：房客按概率换房间，然后根据各房间的在室情况生成动态
 * （独自行动 / 两人互动，互动会更新好感度），并把条数限制在 MAX_ENTRIES_PER_TICK 以内。
 */
export function runHouseLiveTick(
  activeHouseguests: Houseguest[],
  positions: Record<string, string>,
  relationships: Relationship[],
  rng: RNG,
  isNight = false
): HouseLiveTickResult {
  const next = nextPositions(activeHouseguests, positions, rng, isNight);

  // 夜间大家都在睡觉，不产生新的动态、也不触发好感度变化
  if (isNight) {
    return { positions: next, relationships, newEntries: [] };
  }

  const byRoom = new Map<string, Houseguest[]>();
  for (const h of activeHouseguests) {
    const roomId = next[h.id];
    if (!roomId) continue;
    byRoom.set(roomId, [...(byRoom.get(roomId) ?? []), h]);
  }

  let nextRelationships = relationships;
  const candidates: ActivityLogEntry[] = [];

  for (const [roomId, occupants] of byRoom) {
    if (occupants.length === 1) {
      const entry = soloActivityEntry(occupants[0], roomId, rng);
      if (entry) candidates.push(entry);
    } else if (occupants.length >= 2) {
      // 房间里人越多，这一 tick 允许撮合的互动对数也越多（但封顶），
      // 否则一个挤了七八个人的房间每 tick 也只出一条动态，个人几乎轮不到，
      // 导致动态时间线长期被"落单在别的房间"的那一两个人霸屏
      const pairRounds = Math.min(Math.floor(occupants.length / 2), MAX_PAIRS_PER_ROOM_PER_TICK);
      const pool = [...occupants];
      for (let round = 0; round < pairRounds && pool.length >= 2; round++) {
        const [a, b] = rng.pickMany(pool, 2);
        pool.splice(pool.indexOf(a), 1);
        pool.splice(pool.indexOf(b), 1);
        const result = encounterEntry(a, b, roomId, nextRelationships, rng);
        if (result) {
          nextRelationships = result.nextRelationships;
          candidates.push(result.entry);
        }
      }
    }
  }

  // 房客越多，单次 tick 允许展示的动态条数上限也跟着放宽
  const maxEntriesThisTick = Math.max(MIN_MAX_ENTRIES_PER_TICK, Math.ceil(activeHouseguests.length / 3));
  let newEntries = candidates;
  if (newEntries.length > maxEntriesThisTick) {
    newEntries = rng.pickMany(candidates, maxEntriesThisTick);
  }

  return { positions: next, relationships: nextRelationships, newEntries };
}
