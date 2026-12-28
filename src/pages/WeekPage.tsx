import { useMemo, useState } from 'react';
import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import { createSeededRng, type RNG } from '../game/rng';
import { getActiveHouseguests, HAVE_NOT_MIN_ACTIVE_HOUSEGUESTS, type Season, type WeekState } from '../game/types';
import {
  evict,
  isFinalTwo,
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
} from '../game/weekFlow';

function isFinalThree(season: Season): boolean {
  return getActiveHouseguests(season).length === 3;
}

function nameOf(houseguests: { id: string; name: string }[], id: string | null) {
  if (!id) return '未知';
  return houseguests.find((h) => h.id === id)?.name ?? id;
}

/** 每个节点对应按钮点下去时，游戏内部到底是怎么判定结果的——给玩家一个简短说明 */
const PHASE_EXPLAINER: Record<string, string> = {
  hoh_competition:
    '规则：每位房客的综合实力分（体力 50% + 智力 30% + 社交 20%，"好胜"标签额外加成）越高，加权随机胜出的概率越大——不是分数最高者 100% 必胜，但大概率赢。',
  nomination: '规则：HOH 不能提名自己，会综合考虑威胁程度、联盟关系、信任/仇恨值等因素，AI 自动选出 2 位提名人。',
  freeroam: '规则：没有赛制任务，房客之间随机发生偶遇，社交力、性格标签（外向/内向）、共同爱好都会影响这次好感度的升温幅度。',
  safety_competition:
    '规则：HOH 本周安全，不参加保卫战。其余房客里综合实力分最低的若干位（默认 2 位）本周成为贫民，要住进贫民房，没有食物/洗澡权利，心情和饱腹感会每天下降。',
  veto_competition: '规则：HOH + 2 位提名人 + 最多 3 位随机其他房客参赛（人数不足则相应减少），综合实力分越高胜出概率越大。',
  veto_decision:
    '规则：Veto 得主决定是否使用否决权救下一位提名人；若使用，原提名人中留下的那位继续留在提名席，HOH 会在剩余房客（不含 HOH、Veto 得主、两位原提名人）中选一位替补提名人。',
  voting: '规则：除 HOH 和提名人以外的所有在住房客投票，得票多者出局；如果平票，由 HOH 投决胜票决定。',
  final_hoh_part1: '规则：只剩最后 3 人，不再有常规提名投票，改为终极 HOH 三连赛。第一轮 3 人同场竞技，获胜者直接晋级第三轮。',
  final_hoh_part2: '规则：第一轮的两位输家在第二轮一对一较量，获胜者晋级第三轮，与第一轮获胜者会师。',
  final_hoh_part3: '规则：第一轮获胜者 vs 第二轮获胜者，胜出的一方成为终极 HOH，掌握最终驱逐权。',
  final_hoh_decision:
    '规则：终极 HOH 独自决定驱逐另外两人中的一位（信任更低/积怨更深的那位出局），出局者进入陪审团；留下的另一位与终极 HOH 一起进入最终二人陪审团投票。',
  final_jury_vote: '规则：只剩最后 2 人时，陪审团成员会根据信任、仇恨与历史恩怨对两位决赛者投票，得票多者获胜。',
};

interface NextAction {
  label: string;
  run: (season: Season, rng: RNG) => Season;
}

function getNextAction(season: Season): NextAction | null {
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

export function WeekPage() {
  const { season, saveSeason } = useSeasonContext();
  const [advancing, setAdvancing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastWeek: WeekState | undefined = season.weeks[season.weeks.length - 1];
  const nameOfFn = (id: string | null) => nameOf(season.houseguests, id);
  const nextAction = getNextAction(season);

  const log = useMemo(() => {
    if (!lastWeek) return [];
    const lines: string[] = [`第 ${lastWeek.week} 周开始`];
    if (lastWeek.phase === 'final_jury_vote') {
      lines.push('只剩最后 2 人，进入陪审团终局投票');
      if (season.winnerId) {
        lines.push(`陪审团投票结果：冠军是 ${nameOfFn(season.winnerId)}，亚军是 ${nameOfFn(season.runnerUpId)}`);
        for (const v of season.juryVotes) {
          lines.push(`陪审员 ${nameOfFn(v.jurorId)} 投给了 ${nameOfFn(v.votedForId)}`);
        }
      }
      return lines;
    }
    if (lastWeek.phase.startsWith('final_hoh') || lastWeek.finalHohPart1WinnerId) {
      lines.push('只剩最后 3 人，进入终极 HOH 三连赛');
      if (lastWeek.finalHohPart1WinnerId) lines.push(`终极 HOH 第一轮获胜：${nameOfFn(lastWeek.finalHohPart1WinnerId)}（直接晋级第三轮）`);
      if (lastWeek.finalHohPart2WinnerId) lines.push(`终极 HOH 第二轮获胜：${nameOfFn(lastWeek.finalHohPart2WinnerId)}（晋级第三轮）`);
      if (lastWeek.hohId) lines.push(`终极 HOH 第三轮获胜，本季终极 HOH：${nameOfFn(lastWeek.hohId)}`);
      if (lastWeek.evictedId) lines.push(`终极 HOH 决定驱逐：${nameOfFn(lastWeek.evictedId)}（进入陪审团）`);
      return lines;
    }
    if (lastWeek.hohId) lines.push(`${nameOfFn(lastWeek.hohId)} 当选本周 HOH`);
    if (lastWeek.nominees.length > 0) {
      lines.push(`提名席：${lastWeek.nominees.map(nameOfFn).join(' 和 ')}`);
    }
    if (lastWeek.haveNotIds.length > 0) {
      lines.push(`保卫战失利，本周贫民：${lastWeek.haveNotIds.map(nameOfFn).join('、')}（住贫民房，无食物/洗澡权利）`);
    }
    if (lastWeek.vetoHolder) lines.push(`${nameOfFn(lastWeek.vetoHolder)} 赢得 Veto`);
    if (lastWeek.vetoUsed) {
      lines.push(
        `Veto 被使用，救下了 ${nameOfFn(lastWeek.vetoSavedId)}，替补提名人是 ${nameOfFn(lastWeek.replacementNominee)}`
      );
    } else if (lastWeek.currentDay >= 5) {
      lines.push('Veto 未被使用');
    }
    for (const v of lastWeek.votes) {
      lines.push(`${nameOfFn(v.voterId)} 投票驱逐 ${nameOfFn(v.targetId)}`);
    }
    if (lastWeek.evictedId) {
      lines.push(`${nameOfFn(lastWeek.evictedId)} 本周被驱逐`);
    }
    return lines;
  }, [lastWeek, season.winnerId, season.runnerUpId, season.juryVotes]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeCount = getActiveHouseguests(season).length;
  const canAdvance = season.status !== 'completed' && activeCount >= 2 && season.houseguests.length >= 3 && !!nextAction;
  const explainerPhase =
    !lastWeek || lastWeek.phase === 'week_complete'
      ? isFinalTwo(season)
        ? 'final_jury_vote'
        : isFinalThree(season)
          ? 'final_hoh_part1'
          : 'hoh_competition'
      : lastWeek.phase;
  const explainer = PHASE_EXPLAINER[explainerPhase];

  async function handleAdvance() {
    if (!nextAction) return;
    setError(null);
    setAdvancing(true);
    try {
      const rng = createSeededRng(`${season.id}-${season.currentWeek}-${lastWeek?.currentDay ?? 0}-${Date.now()}`);
      const next = nextAction.run(season, rng);
      await saveSeason(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAdvancing(false);
    }
  }

  if (season.houseguests.length < 3) {
    return (
      <div className="px-4 py-6">
        <EmptyState title="房客人数不足" description="请先在“总览”页添加至少 3 位房客" />
      </div>
    );
  }

  return (
    <div className="px-4 py-6">
      <h1 className="mb-1 text-xl font-bold">本周流程</h1>
      <p className="mb-4 text-sm text-white/50">
        在住 {activeCount} 人{lastWeek && lastWeek.phase !== 'week_complete' ? ` · 第 ${lastWeek.week} 周 · 第 ${lastWeek.currentDay} 天` : ''}
      </p>

      {season.status === 'completed' ? (
        <div className="mb-4 rounded-xl bg-brand-accent/20 px-4 py-3 text-center text-sm">
          赛季已结束，冠军是 {nameOfFn(season.winnerId)}
        </div>
      ) : (
        <button
          onClick={handleAdvance}
          disabled={advancing || !canAdvance}
          className="mb-4 min-h-11 w-full rounded-xl bg-brand-accent px-4 py-3 font-medium disabled:opacity-50"
        >
          {advancing
            ? '推进中…'
            : isFinalTwo(season) && lastWeek?.phase !== 'final_jury_vote'
              ? '开始终局陪审团投票'
              : isFinalThree(season) && (!lastWeek || lastWeek.phase === 'week_complete')
                ? '开始终极 HOH 三连赛'
                : (nextAction?.label ?? '—')}
        </button>
      )}

      {season.status !== 'completed' && explainer && (
        <p className="mb-4 rounded-xl bg-white/5 px-3 py-2 text-xs leading-relaxed text-white/50">{explainer}</p>
      )}

      <p className="mb-4 text-xs text-white/40">
        每周节点：第1天 HOH竞赛 → 第2天 提名仪式 → 第3天 自由活动（在住人数≥{HAVE_NOT_MIN_ACTIVE_HOUSEGUESTS}时含保卫战）→ 第4天 Veto竞赛 →
        第5天 Veto仪式 → 第6天 自由活动 → 第7天 淘汰会议，逐个手动推进。剩 3 人时改为终极 HOH 三连赛 + 驱逐决定，剩 2 人时进入陪审团终局投票。
      </p>

      {error && <p className="mb-4 text-sm text-red-400">{error}</p>}

      <h2 className="mb-2 text-sm font-semibold text-white/70">事件日志</h2>
      {log.length === 0 ? (
        <EmptyState title="本周尚未开始" description="点击上方按钮推进第一天" />
      ) : (
        <ul className="flex flex-col gap-2">
          {log.map((line, i) => (
            <li key={i} className="rounded-lg bg-white/5 px-3 py-2 text-sm">
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
