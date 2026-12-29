import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import type { WeekState } from '../game/types';

function nameOf(houseguests: { id: string; name: string }[], id: string | null | undefined) {
  if (!id) return '—';
  return houseguests.find((h) => h.id === id)?.name ?? id;
}

function namesOf(houseguests: { id: string; name: string }[], ids: string[]) {
  if (ids.length === 0) return '—';
  return ids.map((id) => nameOf(houseguests, id)).join('、');
}

/** 根据 Veto 使用情况算出"最终提名"：没用 Veto 就是原提名席；用了就去掉被救的人、加上替补提名人 */
function finalNominees(week: WeekState): string[] {
  if (!week.vetoUsed || !week.vetoSavedId) return week.nominees;
  const kept = week.nominees.filter((id) => id !== week.vetoSavedId);
  return week.replacementNominee ? [...kept, week.replacementNominee] : kept;
}

/** 这一周有没有发生过常规的 HOH/提名/Veto/淘汰流程（终局三人赛、陪审团投票周不走这套） */
function isRegularWeek(week: WeekState): boolean {
  return !week.phase.startsWith('final_hoh') && week.phase !== 'final_jury_vote';
}

export function HistoryPage() {
  const { season } = useSeasonContext();
  const nameOfFn = (id: string | null | undefined) => nameOf(season.houseguests, id);
  const namesOfFn = (ids: string[]) => namesOf(season.houseguests, ids);

  // 每个自然周（week 编号）可能对应多条 WeekState（阶段推进过程中的快照），
  // 只取每个 week 编号里"最新"的那条，作为这一周最终定格的结果
  const latestByWeek = new Map<number, WeekState>();
  for (const w of season.weeks) {
    latestByWeek.set(w.week, w);
  }
  const weeks = [...latestByWeek.values()].sort((a, b) => a.week - b.week);

  const regularWeeks = weeks.filter((w) => isRegularWeek(w) && (w.hohId || w.nominees.length > 0 || w.evictedId));
  const finalWeeks = weeks.filter((w) => !isRegularWeek(w));

  if (weeks.length === 0) {
    return (
      <div className="px-4 py-6">
        <h1 className="mb-4 text-xl font-bold">历史记录</h1>
        <EmptyState title="赛季尚未开始" description="前往“本周”页推进第一周流程" />
      </div>
    );
  }

  return (
    <div className="px-4 py-6">
      <h1 className="mb-1 text-xl font-bold">历史记录</h1>
      <p className="mb-4 text-sm text-white/50">每周 HOH / 提名 / Veto / 淘汰一览</p>

      <ul className="flex flex-col gap-3">
        {regularWeeks.map((week) => {
          const finalNoms = finalNominees(week);
          return (
            <li key={week.week} className="rounded-xl bg-white/5 px-4 py-3">
              <h2 className="mb-2 text-sm font-semibold text-brand-accent">第 {week.week} 周</h2>
              <dl className="flex flex-col gap-1 text-sm">
                <Row label="HOH" value={nameOfFn(week.hohId)} />
                <Row label="初始提名" value={namesOfFn(week.nominees)} />
                <Row
                  label="Veto"
                  value={
                    week.vetoHolder
                      ? `${nameOfFn(week.vetoHolder)} 获胜${
                          week.vetoUsed
                            ? ` · 使用，救下 ${nameOfFn(week.vetoSavedId)}` +
                              (week.replacementNominee ? `，替补提名 ${nameOfFn(week.replacementNominee)}` : '')
                            : ' · 未使用'
                        }`
                      : '—'
                  }
                />
                <Row label="最终提名" value={namesOfFn(finalNoms)} />
                <Row
                  label="最终淘汰"
                  value={week.evictedId ? `${nameOfFn(week.evictedId)} 出局` : '—'}
                  emphasize={!!week.evictedId}
                />
              </dl>
            </li>
          );
        })}

        {finalWeeks.map((week) => (
          <li key={`final-${week.week}`} className="rounded-xl bg-brand-accent/10 px-4 py-3">
            <h2 className="mb-2 text-sm font-semibold text-brand-accent">终局（第 {week.week} 周）</h2>
            <dl className="flex flex-col gap-1 text-sm">
              {week.phase === 'final_jury_vote' ? (
                <>
                  <Row label="决赛选手" value={namesOfFn([season.winnerId, season.runnerUpId].filter((x): x is string => !!x))} />
                  <Row label="冠军" value={season.winnerId ? nameOfFn(season.winnerId) : '待陪审团投票'} emphasize />
                </>
              ) : (
                <>
                  <Row label="终极 HOH 第一轮" value={nameOfFn(week.finalHohPart1WinnerId)} />
                  <Row label="终极 HOH 第二轮" value={nameOfFn(week.finalHohPart2WinnerId)} />
                  <Row label="终极 HOH（本周胜者）" value={nameOfFn(week.hohId)} />
                  <Row label="终极 HOH 驱逐决定" value={week.evictedId ? `${nameOfFn(week.evictedId)} 出局` : '—'} emphasize={!!week.evictedId} />
                </>
              )}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ label, value, emphasize }: { label: string; value: string; emphasize?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-xs text-white/40">{label}</dt>
      <dd className={`text-right ${emphasize ? 'font-medium text-brand-accent' : 'text-white/80'}`}>{value}</dd>
    </div>
  );
}
