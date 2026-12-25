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
        {season.houseguests.map((h) => (
          <div key={h.id} className="flex items-center gap-3 rounded-xl bg-white/5 px-4 py-3">
            <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full bg-white/10">
              {h.avatarDataUrl && <img src={h.avatarDataUrl} alt={h.name} className="h-full w-full object-cover" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {h.name} <span className="text-xs text-white/40">· {h.age} 岁</span>
              </p>
              <p className="truncate text-xs text-white/50">{h.occupation || '职业未填写'}</p>
              <p className="truncate text-xs text-white/40">
                智{h.intelligence} 体{h.physical} 社{h.social}
                {h.personality ? ` · ${h.personality}` : ''}
              </p>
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
