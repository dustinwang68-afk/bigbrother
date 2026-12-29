import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import { getRelationship } from '../game/relationships';

const STATUS_LABEL: Record<string, string> = {
  active: '在住',
  evicted: '已出局',
  jury: '陪审团',
  winner: '冠军',
  runner_up: '亚军',
};

function Bar({ value, colorClass }: { value: number; colorClass: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
      <div className={`h-full ${colorClass}`} style={{ width: `${value}%` }} />
    </div>
  );
}

export function HouseguestsPage() {
  const { season } = useSeasonContext();

  if (season.houseguests.length === 0) {
    return (
      <div className="px-4 py-6">
        <EmptyState title="还没有房客数据" description="先在“总览”页添加房客名单" />
      </div>
    );
  }

  // 出局的房客（已被驱逐/陪审团/亚军……）统一排到清单最下面，在住房客保持在前面；
  // 出局区内部按淘汰周数从新到旧排（最近出局的排在出局区最前面），没有淘汰周数的
  // （比如冠军/亚军，这俩走的是终局投票，不经过常规驱逐）排在出局区最后
  const sortedHouseguests = [...season.houseguests].sort((a, b) => {
    const aOut = a.status === 'active' ? 0 : 1;
    const bOut = b.status === 'active' ? 0 : 1;
    if (aOut !== bOut) return aOut - bOut;
    if (aOut === 0) return 0; // 在住房客保持原始顺序
    const aWeek = a.evictedWeek ?? -Infinity;
    const bWeek = b.evictedWeek ?? -Infinity;
    return bWeek - aWeek;
  });

  const pairs: { a: string; b: string }[] = [];
  for (let i = 0; i < season.houseguests.length; i++) {
    for (let j = i + 1; j < season.houseguests.length; j++) {
      pairs.push({ a: season.houseguests[i].id, b: season.houseguests[j].id });
    }
  }
  const nameOf = (id: string) => season.houseguests.find((h) => h.id === id)?.name ?? id;

  return (
    <div className="px-4 py-6">
      <h1 className="mb-4 text-xl font-bold">房客名单</h1>
      <div className="mb-6 flex flex-col gap-2">
        {sortedHouseguests.map((h) => (
          <div key={h.id} className="flex items-center gap-3 rounded-xl bg-white/5 px-4 py-3">
            <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full bg-white/10">
              {h.avatarDataUrl && <img src={h.avatarDataUrl} alt={h.name} className="h-full w-full object-cover" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {h.name} <span className="text-xs text-white/40">· {h.age} 岁</span>
                {h.isHaveNot && (
                  <span className="ml-1 rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                    本周贫民
                  </span>
                )}
              </p>
              <p className="truncate text-xs text-white/50">{h.occupation || '职业未填写'}</p>
              <p className="mb-1 truncate text-xs text-white/40">
                体{h.physical} 社{h.socialIntelligence} 策{h.strategy} 威{h.threatManagement} 适{h.adaptability} 叙
                {h.narrativeAwareness}
                {h.personality ? ` · ${h.personality}` : ''}
              </p>
              {h.status === 'active' && (
                <div className="flex gap-3">
                  <div className="flex flex-1 items-center gap-1 text-[10px] text-white/40">
                    <span className="w-6">心情</span>
                    <Bar value={h.mood} colorClass={h.mood < 30 ? 'bg-red-500' : 'bg-yellow-400'} />
                  </div>
                  <div className="flex flex-1 items-center gap-1 text-[10px] text-white/40">
                    <span className="w-6">饱腹</span>
                    <Bar value={h.satiety} colorClass={h.satiety < 30 ? 'bg-red-500' : 'bg-green-500'} />
                  </div>
                </div>
              )}
            </div>
            <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-xs">{STATUS_LABEL[h.status] ?? h.status}</span>
          </div>
        ))}
      </div>

      <h2 className="mb-3 text-lg font-semibold">两两关系值</h2>
      <div className="flex flex-col gap-3">
        {pairs.map(({ a, b }) => {
          const rel = getRelationship(season.relationships, a, b);
          const trustScore = rel?.trustScore ?? 50;
          const grudgeScore = rel?.grudgeScore ?? 0;
          return (
            <div key={`${a}-${b}`} className="rounded-xl bg-white/5 px-4 py-3">
              <p className="mb-2 text-sm font-medium">
                {nameOf(a)} ↔ {nameOf(b)}
              </p>
              <div className="mb-1 flex items-center gap-2 text-xs text-white/50">
                <span className="w-12">信任</span>
                <Bar value={trustScore} colorClass="bg-green-500" />
                <span className="w-8 text-right">{trustScore}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-white/50">
                <span className="w-12">怨恨</span>
                <Bar value={grudgeScore} colorClass="bg-red-500" />
                <span className="w-8 text-right">{grudgeScore}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
