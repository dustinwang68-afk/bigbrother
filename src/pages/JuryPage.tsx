import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import { getActiveHouseguests } from '../game/types';

function nameOf(houseguests: { id: string; name: string }[], id: string | null) {
  if (!id) return '未知';
  return houseguests.find((h) => h.id === id)?.name ?? id;
}

export function JuryPage() {
  const { season } = useSeasonContext();
  const active = getActiveHouseguests(season);
  const nameOfFn = (id: string | null) => nameOf(season.houseguests, id);

  if (season.status !== 'completed') {
    return (
      <div className="px-4 py-6">
        <h1 className="mb-4 text-xl font-bold">陪审团</h1>
        <EmptyState
          title="陪审团投票尚未开始"
          description={active.length > 2 ? `还剩 ${active.length} 位在住选手，继续推进周流程` : '即将在下一次推进中进行终局投票'}
        />
        {season.jury.length > 0 && (
          <div className="mt-4">
            <h2 className="mb-2 text-sm font-semibold text-white/70">已进入陪审团</h2>
            <ul className="flex flex-col gap-2">
              {season.jury.map((j) => (
                <li key={j.houseguestId} className="rounded-lg bg-white/5 px-3 py-2 text-sm">
                  {nameOfFn(j.houseguestId)}（第 {j.evictedWeek} 周出局）
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="px-4 py-6">
      <h1 className="mb-4 text-xl font-bold">终局结果</h1>

      <div className="mb-6 rounded-xl bg-brand-accent/20 px-4 py-4 text-center">
        <p className="text-sm text-white/70">冠军</p>
        <p className="text-2xl font-bold">{nameOfFn(season.winnerId)}</p>
        <p className="mt-2 text-sm text-white/50">亚军：{nameOfFn(season.runnerUpId)}</p>
      </div>

      <h2 className="mb-2 text-sm font-semibold text-white/70">陪审团投票明细（上帝视角）</h2>
      <ul className="flex flex-col gap-2">
        {season.juryVotes.map((v) => (
          <li key={v.jurorId} className="flex justify-between rounded-lg bg-white/5 px-3 py-2 text-sm">
            <span>{nameOfFn(v.jurorId)}</span>
            <span className="text-white/60">投给 {nameOfFn(v.votedForId)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
