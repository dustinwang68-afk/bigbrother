import { useMemo } from 'react';
import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import type { HouseguestStatus } from '../game/types';

function initials(name: string) {
  return name.slice(0, 1);
}

const STATUS_LABEL: Record<HouseguestStatus, string> = {
  active: '在住',
  evicted: '已出局',
  jury: '陪审团',
  winner: '冠军',
  runner_up: '亚军',
};

/** 关系网里给不同联盟区分颜色用的调色板，循环使用 */
const NETWORK_COLORS = ['#e94560', '#4ade80', '#38bdf8', '#facc15', '#c084fc', '#fb923c', '#2dd4bf', '#f472b6'];

export function AlliancesPage() {
  const { season } = useSeasonContext();
  const houseguests = season.houseguests;
  const activeHouseguests = useMemo(() => houseguests.filter((h) => h.status === 'active'), [houseguests]);

  function nameOf(id: string) {
    return houseguests.find((h) => h.id === id)?.name ?? id;
  }
  function avatarOf(id: string) {
    return houseguests.find((h) => h.id === id)?.avatarDataUrl ?? null;
  }
  function statusOf(id: string) {
    const h = houseguests.find((hg) => hg.id === id);
    return h ? STATUS_LABEL[h.status] : '';
  }

  const alliances = [...season.alliances].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    return b.formedWeek - a.formedWeek;
  });
  const activeAlliances = alliances.filter((a) => a.status === 'active');

  // 关系网布局：在住房客沿一个圆环排开，同一联盟内的成员两两连线（按联盟分配不同颜色）
  const network = useMemo(() => {
    const n = activeHouseguests.length;
    const radiusFrac = 0.38;
    const nodes = activeHouseguests.map((h, i) => {
      const angle = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
      return {
        id: h.id,
        name: h.name,
        avatarDataUrl: h.avatarDataUrl,
        xPct: 50 + radiusFrac * 100 * Math.cos(angle),
        yPct: 50 + radiusFrac * 100 * Math.sin(angle),
        xSvg: 160 + radiusFrac * 320 * Math.cos(angle),
        ySvg: 160 + radiusFrac * 320 * Math.sin(angle),
      };
    });
    const posById = new Map(nodes.map((p) => [p.id, p]));
    const alliedIds = new Set<string>();
    const edges: { x1: number; y1: number; x2: number; y2: number; color: string; key: string }[] = [];
    activeAlliances.forEach((alliance, allianceIndex) => {
      const color = NETWORK_COLORS[allianceIndex % NETWORK_COLORS.length];
      const members = alliance.memberIds.filter((id) => posById.has(id));
      members.forEach((id) => alliedIds.add(id));
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          const p1 = posById.get(members[i])!;
          const p2 = posById.get(members[j])!;
          edges.push({ x1: p1.xSvg, y1: p1.ySvg, x2: p2.xSvg, y2: p2.ySvg, color, key: `${alliance.id}-${i}-${j}` });
        }
      }
    });
    return { nodes, edges, alliedIds };
  }, [activeHouseguests, activeAlliances]);

  return (
    <div className="px-4 py-6">
      <h1 className="mb-1 text-xl font-bold">联盟</h1>
      <p className="mb-4 text-xs text-white/40">
        联盟不是手动组建的：当两人互相信任值足够高、且有第三人同时信任两人时，有概率自然结成至少 3
        人的联盟。每人同一时间只能属于一个联盟，同时存续的联盟数量也有上限，避免联盟之间高度重合、泛滥成灾。
        投票时如果有人背叛了联盟本该保的人，背叛者会被直接请出联盟（人数不够 3 人则整个联盟瓦解），并对盟友留下真实的怨恨。
      </p>

      {activeHouseguests.length >= 2 && (
        <div className="mb-5 rounded-xl bg-white/5 px-3 py-4">
          <h2 className="mb-2 text-sm font-semibold text-white/70">在住房客关系网</h2>
          <div className="relative mx-auto" style={{ width: '100%', maxWidth: 360, aspectRatio: '1' }}>
            <svg viewBox="0 0 320 320" className="absolute inset-0 h-full w-full">
              {network.edges.map((e) => (
                <line key={e.key} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={e.color} strokeWidth={1.5} strokeOpacity={0.7} />
              ))}
            </svg>
            {network.nodes.map((node) => {
              const isAllied = network.alliedIds.has(node.id);
              return (
                <div
                  key={node.id}
                  className="absolute flex flex-col items-center gap-0.5"
                  style={{ left: `${node.xPct}%`, top: `${node.yPct}%`, transform: 'translate(-50%, -50%)' }}
                >
                  <div
                    className={`flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border text-[10px] font-medium ${
                      isAllied ? 'border-white/60 bg-brand-dark' : 'border-white/15 bg-brand-dark opacity-50'
                    }`}
                  >
                    {node.avatarDataUrl ? (
                      <img src={node.avatarDataUrl} alt={node.name} className="h-full w-full object-cover" />
                    ) : (
                      initials(node.name)
                    )}
                  </div>
                  <span className={`max-w-[48px] truncate text-[9px] ${isAllied ? 'text-white/80' : 'text-white/35'}`}>
                    {node.name}
                  </span>
                </div>
              );
            })}
          </div>
          {activeAlliances.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
              {activeAlliances.map((alliance, i) => (
                <span key={alliance.id} className="flex items-center gap-1 text-[10px] text-white/50">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: NETWORK_COLORS[i % NETWORK_COLORS.length] }} />
                  {alliance.name}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {alliances.length === 0 ? (
        <EmptyState
          title="目前房子里还没有联盟"
          description="继续推进自由活动日 / 房屋互动，等房客之间的好感度够高，联盟就会自然结成"
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {alliances.map((alliance) => {
            // "已脱离"的历史成员：出现在背叛记录里、但已经不在现任成员名单上的人
            const departedIds = [...new Set(alliance.betrayals.map((b) => b.betrayerId))].filter(
              (id) => !alliance.memberIds.includes(id)
            );
            return (
              <li key={alliance.id} className="rounded-xl bg-white/5 px-3 py-3">
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white/90">{alliance.name}</span>
                    {alliance.isSecret && (
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/50">秘密联盟</span>
                    )}
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        alliance.status === 'active' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {alliance.status === 'active' ? '存续中' : '已瓦解'}
                    </span>
                  </div>
                  <span className="text-[10px] text-white/30">第 {alliance.formedWeek} 周结成</span>
                </div>

                <p className="mb-2 text-[11px] text-white/50">
                  发起人：<span className="text-amber-300">{nameOf(alliance.founderId)}</span>
                </p>

                <div className="mb-2 flex flex-wrap gap-2">
                  {alliance.memberIds.map((id) => {
                    const isNew = (alliance.joinedWeek?.[id] ?? alliance.formedWeek) === season.currentWeek && season.currentWeek > alliance.formedWeek;
                    return (
                      <div key={id} className="flex items-center gap-1.5 rounded-lg bg-white/5 px-2 py-1">
                        <div className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-brand-dark text-[9px] font-medium">
                          {avatarOf(id) ? (
                            <img src={avatarOf(id)!} alt="" className="h-full w-full object-cover" />
                          ) : (
                            initials(nameOf(id))
                          )}
                        </div>
                        <span className="text-[11px] text-white/80">
                          {nameOf(id)}
                          {id === alliance.founderId && <span className="ml-0.5 text-amber-300">👑</span>}
                        </span>
                        <span className="text-[9px] text-white/30">{statusOf(id)}</span>
                        {isNew && (
                          <span className="rounded bg-sky-500/20 px-1 py-0.5 text-[9px] text-sky-300">本周新加入</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {departedIds.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {departedIds.map((id) => (
                      <div key={id} className="flex items-center gap-1.5 rounded-lg bg-white/5 px-2 py-1 opacity-50">
                        <div className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-brand-dark text-[9px] font-medium">
                          {avatarOf(id) ? (
                            <img src={avatarOf(id)!} alt="" className="h-full w-full object-cover" />
                          ) : (
                            initials(nameOf(id))
                          )}
                        </div>
                        <span className="text-[11px] text-white/60 line-through">{nameOf(id)}</span>
                        <span className="text-[9px] text-rose-300">已背叛脱离</span>
                      </div>
                    ))}
                  </div>
                )}

                {alliance.betrayals.length > 0 && (
                  <div className="rounded-lg bg-rose-900/10 px-2 py-1.5">
                    <p className="mb-1 text-[10px] font-medium text-rose-300">背叛记录</p>
                    <ul className="flex flex-col gap-0.5">
                      {alliance.betrayals.map((b, i) => (
                        <li key={i} className="text-[10px] text-white/50">
                          第 {b.week} 周：<span className="text-rose-300">{nameOf(b.betrayerId)}</span> 背叛联盟，投票驱逐了{' '}
                          {nameOf(b.targetId)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
