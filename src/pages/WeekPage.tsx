import { useMemo, useState } from 'react';
import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import { createSeededRng, type RNG } from '../game/rng';
import { getActiveHouseguests, type Season, type WeekState } from '../game/types';
import {
  evict,
  isFinalTwo,
  nominate,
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

function nameOf(houseguests: { id: string; name: string }[], id: string | null) {
  if (!id) return '未知';
  return houseguests.find((h) => h.id === id)?.name ?? id;
}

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
        ? { label: '第 3 天 · 自由活动日（推进到保卫战）', run: runFreeroamDay }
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
    if (lastWeek.hohId) lines.push(`${nameOfFn(lastWeek.hohId)} 当选本周 HOH`);
    if (lastWeek.nominees.length > 0) {
      lines.push(`提名席：${lastWeek.nominees.map(nameOfFn).join(' 和 ')}`);
    }
    if (lastWeek.haveNotIds.length > 0) {
      lines.push(`保卫战失利，本周贫民：${lastWeek.haveNotIds.map(nameOfFn).join('、')}（住贫民房，无食物/洗澡权利）`);
    }
    if (lastWeek.vetoHolder) lines.push(`${nameOfFn(lastWeek.vetoHolder)} 赢得 Veto`);
    if (lastWeek.vetoUsed) {
      lines.push(`Veto 被使用，替补提名人是 ${nameOfFn(lastWeek.replacementNominee)}`);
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
          {advancing ? '推进中…' : isFinalTwo(season) && lastWeek?.phase !== 'final_jury_vote' ? '开始终局陪审团投票' : nextAction?.label ?? '—'}
        </button>
      )}

      <p className="mb-4 text-xs text-white/40">
        每周节点：第1天 HOH竞赛 → 第2天 提名仪式 → 第3天 自由活动+保卫战 → 第4天 Veto竞赛 → 第5天 Veto仪式 → 第6天 自由活动 → 第7天 淘汰会议，逐个手动推进。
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
