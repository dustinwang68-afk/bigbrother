// ============================================================================
// 把"推进一天"这个动作抽成共享逻辑：WeekPage（手动点按钮）和 HousePage
// （观察模式时间走满 24 小时后自动推进）都用这一份，避免逻辑分叉
// ============================================================================

import type { RNG } from './rng';
import { getActiveHouseguests, type Season, type WeekState } from './types';
import {
  evict,
  nominate,
  runFinalHohDecision,
  runFinalHohPart1,
  runFinalHohPart2,
  runFinalHohPart3,
  runFinalJuryVote,
  runFreeroamDay,
  runHohCompetition,
  runSafetyCompetition,
  runVetoCompetition,
  startWeek,
  updateJury,
  vetoDecision,
  vote,
} from './weekFlow';

export interface NextWeekAction {
  label: string;
  run: (season: Season, rng: RNG) => Season;
}

export function getNextWeekAction(season: Season): NextWeekAction | null {
  if (season.status === 'completed') return null;

  const lastWeek: WeekState | undefined = season.weeks[season.weeks.length - 1];

  if (!lastWeek || lastWeek.phase === 'week_complete') {
    return { label: '开始新的一周', run: (s) => startWeek(s) };
  }

  switch (lastWeek.phase) {
    case 'hoh_competition':
      return { label: '第 1 天 · 进行 HOH 竞赛', run: runHohCompetition };
    case 'nomination':
      return { label: '第 2 天 · 进行提名仪式', run: nominate };
    case 'freeroam':
      return lastWeek.currentDay === 3
        ? { label: '第 3 天 · 自由活动日', run: runFreeroamDay }
        : { label: '第 6 天 · 自由活动日（推进到第 7 天）', run: runFreeroamDay };
    case 'safety_competition':
      return { label: '第 3 天 · 进行保卫战（决定本周贫民）', run: runSafetyCompetition };
    case 'veto_competition':
      return { label: '第 4 天 · 进行 Veto 竞赛', run: runVetoCompetition };
    case 'veto_decision':
      return { label: '第 5 天 · 进行 Veto 仪式', run: vetoDecision };
    case 'voting':
      return {
        label: '第 7 天 · 淘汰会议',
        run: (s, rng) => {
          let next = vote(s, rng);
          next = evict(next);
          next = updateJury(next);
          return next;
        },
      };
    case 'final_hoh_part1':
      return { label: '第 1 天 · 终极 HOH 第一轮（3 人同场）', run: runFinalHohPart1 };
    case 'final_hoh_part2':
      return { label: '第 2 天 · 终极 HOH 第二轮（两位输家对战）', run: runFinalHohPart2 };
    case 'final_hoh_part3':
      return { label: '第 3 天 · 终极 HOH 第三轮（决出终极 HOH）', run: runFinalHohPart3 };
    case 'final_hoh_decision':
      return {
        label: '第 4 天 · 终极 HOH 决定驱逐',
        run: (s, rng) => {
          let next = runFinalHohDecision(s, rng);
          next = evict(next);
          next = updateJury(next);
          return next;
        },
      };
    case 'final_jury_vote':
      return { label: '进行终局陪审团投票', run: runFinalJuryVote };
    default:
      return null;
  }
}

/** 是否还能继续推进（赛季未结束、人数足够、且确实存在下一步动作） */
export function canAdvanceWeek(season: Season): boolean {
  const activeCount = getActiveHouseguests(season).length;
  return (
    season.status !== 'completed' &&
    activeCount >= 2 &&
    season.houseguests.length >= 3 &&
    !!getNextWeekAction(season)
  );
}
