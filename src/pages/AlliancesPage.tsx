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

export function AlliancesPage() {
  const { season } = useSeasonContext();
  const houseguests = season.houseguests;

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

  return (
    <div className="px-4 py-6">
      <h1 className="mb-1 text-xl font-bold">联盟</h1>
      <p className="mb-4 text-xs text-white/40">
        联盟不是手动组建的：当两人互相信任值足够高时，有概率自然结成联盟；信任足够高的其他人也可能被拉入已有联盟。
        投票时如果有人背叛了联盟本该保的人，会被记录下来，并伤害 TA 和其他盟友的信任，信任崩盘到一定程度联盟就会瓦解。
      </p>

      {alliances.length === 0 ? (
        <EmptyState
          title="目前房子里还没有联盟"
          description="继续推进自由活动日 / 房屋互动，等房客之间的好感度够高，联盟就会自然结成"
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {alliances.map((alliance) => (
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
                {alliance.memberIds.map((id) => (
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
                  </div>
                ))}
              </div>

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
          ))}
        </ul>
      )}
    </div>
  );
}
