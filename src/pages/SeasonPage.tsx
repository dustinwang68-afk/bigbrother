import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import { getActiveHouseguests, getCurrentWeekState } from '../game/types';
import type { Houseguest } from '../game/types';

const PHASE_LABEL: Record<string, string> = {
  not_started: '未开始',
  hoh_competition: 'HOH 竞赛中',
  nomination: '提名中',
  veto_competition: 'Veto 竞赛中',
  veto_decision: 'Veto 决定中',
  voting: '投票中',
  eviction: '驱逐结算中',
  jury_update: '陪审团更新中',
  week_complete: '本周已完成',
  final_jury_vote: '终局陪审团投票',
};

function nameOf(houseguests: Houseguest[], id: string | null) {
  if (!id) return '—';
  return houseguests.find((h) => h.id === id)?.name ?? id;
}

export function SeasonPage() {
  const { season, saveSeason } = useSeasonContext();
  const week = getCurrentWeekState(season);
  const active = getActiveHouseguests(season);

  async function handleQuickAddHouseguests() {
    const input = window.prompt('输入房客姓名，用逗号分隔（至少 5 人，建议 8-12 人）：', '张三,李四,王五,赵六,孙七,周八');
    if (!input) return;
    const names = input.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    if (names.length < 3) {
      window.alert('至少需要 3 位房客');
      return;
    }
    const houseguests: Houseguest[] = names.map((name, i) => ({
      id: crypto.randomUUID(),
      name,
      archetype: 'generic',
      competitionSkill: 40 + ((i * 13) % 50),
      status: 'active',
      evictedWeek: null,
    }));
    await saveSeason({ ...season, houseguests, status: 'in_progress' });
  }

  if (season.houseguests.length === 0) {
    return (
      <div className="px-4 py-6">
        <h1 className="mb-4 text-xl font-bold">{season.name}</h1>
        <EmptyState
          title="还没有房客"
          description="添加房客名单后即可推进第一周"
          action={{ label: '添加房客', onClick: handleQuickAddHouseguests }}
        />
      </div>
    );
  }

  return (
    <div className="px-4 py-6">
      <h1 className="mb-1 text-xl font-bold">{season.name}</h1>
      <p className="mb-4 text-sm text-white/50">
        第 {season.currentWeek} 周 · {week ? PHASE_LABEL[week.phase] ?? week.phase : '尚未开始'} · 在住 {active.length} 人
      </p>

      <div className="grid grid-cols-2 gap-3">
        <Card label="HOH" value={nameOf(season.houseguests, week?.hohId ?? null)} />
        <Card label="Veto 持有者" value={nameOf(season.houseguests, week?.vetoHolder ?? null)} />
        <Card
          label="提名席"
          value={week && week.nominees.length > 0 ? week.nominees.map((id) => nameOf(season.houseguests, id)).join(' / ') : '—'}
          span
        />
        <Card label="陪审团人数" value={String(season.jury.length)} />
        <Card label="赛季状态" value={season.status} />
      </div>

      {season.status === 'completed' && season.winnerId && (
        <div className="mt-4 rounded-xl bg-brand-accent/20 px-4 py-3 text-center">
          <p className="text-sm text-white/70">冠军</p>
          <p className="text-lg font-bold">{nameOf(season.houseguests, season.winnerId)}</p>
        </div>
      )}
    </div>
  );
}

function Card({ label, value, span }: { label: string; value: string; span?: boolean }) {
  return (
    <div className={`rounded-xl bg-white/5 px-4 py-3 ${span ? 'col-span-2' : ''}`}>
      <p className="text-xs text-white/50">{label}</p>
      <p className="mt-1 font-medium">{value}</p>
    </div>
  );
}
