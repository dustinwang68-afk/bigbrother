import { useMemo, useState } from 'react';
import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import type { HouseguestStatus } from '../game/types';
import { trust, grudge } from '../game/relationships';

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

function barColor(value: number, kind: 'trust' | 'grudge') {
  if (kind === 'trust') {
    if (value >= 70) return 'bg-emerald-400';
    if (value >= 40) return 'bg-amber-300';
    return 'bg-rose-400';
  }
  if (value >= 60) return 'bg-rose-500';
  if (value >= 25) return 'bg-amber-400';
  return 'bg-white/20';
}

export function RelationshipsPage() {
  const { season } = useSeasonContext();
  // 好感度页面只关心"目前还住在房子里"的人之间的关系：已出局/陪审团/冠亚军不再参与房内的提名、
  // Veto、投票博弈，继续把他们混在列表里只会让列表越来越长、越来越没意义
  const houseguests = useMemo(() => season.houseguests.filter((h) => h.status === 'active'), [season.houseguests]);
  const [viewerId, setViewerId] = useState<string | null>(null);

  const viewer = useMemo(() => {
    if (viewerId) return houseguests.find((h) => h.id === viewerId) ?? null;
    return houseguests[0] ?? null;
  }, [viewerId, houseguests]);

  if (houseguests.length < 2) {
    return (
      <div className="px-4 py-6">
        <EmptyState title="房客人数不足" description="至少需要 2 位房客才能查看好感度" />
      </div>
    );
  }

  // 按"净好感"（信任 - 怨恨）从高到低排序：最喜欢的人排最上面，最讨厌的排最下面
  const rows = viewer
    ? houseguests
        .filter((h) => h.id !== viewer.id)
        .map((other) => ({
          other,
          trustScore: trust(season.relationships, viewer.id, other.id),
          grudgeScore: grudge(season.relationships, viewer.id, other.id),
        }))
        .sort((a, b) => b.trustScore - b.grudgeScore - (a.trustScore - a.grudgeScore))
    : [];

  return (
    <div className="px-4 py-6">
      <h1 className="mb-1 text-xl font-bold">好感度</h1>
      <p className="mb-3 text-xs text-white/40">
        选一位房客，查看 TA 对其他每一位房客的信任值与怨恨值。这些数值会随自由活动日 / 房屋闲逛互动变化，并影响提名、Veto、投票等 AI 决策。
      </p>

      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {houseguests.map((h) => (
          <button
            key={h.id}
            onClick={() => setViewerId(h.id)}
            className={`flex shrink-0 flex-col items-center gap-1 rounded-xl px-2 py-2 ${
              viewer?.id === h.id ? 'bg-brand-accent' : 'bg-white/5'
            }`}
            style={{ width: 56 }}
          >
            <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-white/30 bg-brand-dark text-xs font-medium">
              {h.avatarDataUrl ? (
                <img src={h.avatarDataUrl} alt={h.name} className="h-full w-full object-cover" />
              ) : (
                initials(h.name)
              )}
            </div>
            <span className="max-w-[52px] truncate text-[10px] text-white/80">{h.name}</span>
          </button>
        ))}
      </div>

      {viewer && (
        <>
          <p className="mb-2 text-sm text-white/70">
            {viewer.name} 眼中的其他房客（{STATUS_LABEL[viewer.status]}）
          </p>
          <div className="mb-3 flex items-center gap-4 px-1 text-[10px] text-white/40">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> 信任值（默认 50 中立）
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-500" /> 怨恨值（默认 0）
            </span>
          </div>

          <ul className="flex flex-col gap-2">
            {rows.map(({ other, trustScore, grudgeScore }) => (
              <li key={other.id} className="rounded-xl bg-white/5 px-3 py-2">
                <div className="mb-1.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border border-white/20 bg-brand-dark text-[10px] font-medium">
                      {other.avatarDataUrl ? (
                        <img src={other.avatarDataUrl} alt={other.name} className="h-full w-full object-cover" />
                      ) : (
                        initials(other.name)
                      )}
                    </div>
                    <span className="text-sm text-white/85">{other.name}</span>
                    <span className="text-[10px] text-white/30">{STATUS_LABEL[other.status]}</span>
                  </div>
                  <span className="text-[10px] text-white/40">
                    净好感 {trustScore - grudgeScore > 0 ? '+' : ''}
                    {trustScore - grudgeScore}
                  </span>
                </div>

                <div className="mb-1 flex items-center gap-2">
                  <span className="w-10 shrink-0 text-[10px] text-white/40">信任</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                    <div className={`h-full ${barColor(trustScore, 'trust')}`} style={{ width: `${trustScore}%` }} />
                  </div>
                  <span className="w-6 shrink-0 text-right text-[10px] tabular-nums text-white/50">{trustScore}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-10 shrink-0 text-[10px] text-white/40">怨恨</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                    <div className={`h-full ${barColor(grudgeScore, 'grudge')}`} style={{ width: `${grudgeScore}%` }} />
                  </div>
                  <span className="w-6 shrink-0 text-right text-[10px] tabular-nums text-white/50">{grudgeScore}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

