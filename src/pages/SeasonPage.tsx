import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSeasonContext } from './SeasonLayout';
import { EmptyState } from '../components/EmptyState';
import {
  computeDefaultJuryStartWeek,
  getActiveHouseguests,
  getCurrentWeekState,
  INITIAL_MOOD,
  INITIAL_SATIETY,
} from '../game/types';
import type { Houseguest, HouseguestProfile } from '../game/types';
import { listHouseguestProfiles, putHouseguestProfile } from '../lib/db/indexedDb';
import { DEFAULT_ROOM_ID } from '../game/house';

const PHASE_LABEL: Record<string, string> = {
  not_started: '未开始',
  hoh_competition: 'HOH 竞赛中',
  nomination: '提名中',
  freeroam: '自由活动日',
  safety_competition: '保卫战进行中',
  veto_competition: 'Veto 竞赛中',
  veto_decision: 'Veto 决定中',
  voting: '投票中',
  eviction: '驱逐结算中',
  jury_update: '陪审团更新中',
  week_complete: '本周已完成',
  final_hoh_part1: '终极 HOH 第一轮',
  final_hoh_part2: '终极 HOH 第二轮',
  final_hoh_part3: '终极 HOH 第三轮',
  final_hoh_decision: '终极 HOH 驱逐决定中',
  final_jury_vote: '终局陪审团投票',
};

function nameOf(houseguests: Houseguest[], id: string | null) {
  if (!id) return '—';
  return houseguests.find((h) => h.id === id)?.name ?? id;
}

function profileToSeasonSnapshot(p: HouseguestProfile): Houseguest {
  return {
    id: crypto.randomUUID(),
    poolProfileId: p.id,
    name: p.name,
    age: p.age,
    occupation: p.occupation,
    personality: p.personality,
    personalityTags: p.personalityTags,
    hobbies: p.hobbies,
    avatarDataUrl: p.avatarDataUrl,
    physical: p.physical,
    socialIntelligence: p.socialIntelligence,
    strategy: p.strategy,
    threatManagement: p.threatManagement,
    adaptability: p.adaptability,
    narrativeAwareness: p.narrativeAwareness,
    status: 'active',
    evictedWeek: null,
    currentRoom: DEFAULT_ROOM_ID,
    mood: INITIAL_MOOD,
    satiety: INITIAL_SATIETY,
    isHaveNot: false,
  };
}

export function SeasonPage() {
  const { season, saveSeason } = useSeasonContext();
  const navigate = useNavigate();
  const week = getCurrentWeekState(season);
  const active = getActiveHouseguests(season);

  const [picking, setPicking] = useState(false);
  const [pool, setPool] = useState<HouseguestProfile[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (picking) {
      void listHouseguestProfiles().then(setPool);
      setSelected(new Set());
    }
  }, [picking]);

  const alreadyInSeasonProfileIds = new Set(season.houseguests.map((h) => h.poolProfileId).filter(Boolean));

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleConfirmAdd() {
    if (!pool) return;
    const chosen = pool.filter((p) => selected.has(p.id));
    if (chosen.length === 0) {
      setPicking(false);
      return;
    }
    setSaving(true);
    try {
      const newHouseguests = chosen.map(profileToSeasonSnapshot);
      const totalCount = season.houseguests.length + newHouseguests.length;
      // 赛季还没正式开始（currentWeek 为 0）之前，陪审团开始周数跟着最终参赛人数走，
      // 让陪审团规模贴近经典《老大哥》比例（比如 16 人参赛 → 7 人陪审团）；
      // 赛季已经在进行中再加人（比如全明星返场）则不改动，避免打乱已经定好的规则
      const nextJuryStartWeek =
        season.currentWeek === 0 ? computeDefaultJuryStartWeek(totalCount) : season.juryStartWeek;
      await saveSeason({
        ...season,
        houseguests: [...season.houseguests, ...newHouseguests],
        juryStartWeek: nextJuryStartWeek,
        status: season.houseguests.length === 0 ? 'in_progress' : season.status,
      });
      // 回写房客库：记录这些档案参加过本赛季
      for (const p of chosen) {
        if (!p.seasonHistory.includes(season.id)) {
          await putHouseguestProfile({
            ...p,
            seasonHistory: [...p.seasonHistory, season.id],
            updatedAt: new Date().toISOString(),
          });
        }
      }
      setPicking(false);
    } finally {
      setSaving(false);
    }
  }

  if (season.houseguests.length === 0) {
    return (
      <div className="px-4 py-6">
        <h1 className="mb-4 text-xl font-bold">{season.name}</h1>
        <EmptyState
          title="还没有房客"
          description="从房客库里选几位加入本赛季，或先去房客库新建"
          action={{ label: '添加房客', onClick: () => setPicking(true) }}
        />
        {renderPicker()}
      </div>
    );
  }

  return (
    <div className="px-4 py-6">
      <div className="mb-1 flex items-center justify-between">
        <h1 className="text-xl font-bold">{season.name}</h1>
        {season.status !== 'completed' && (
          <button onClick={() => setPicking(true)} className="min-h-11 text-sm text-brand-accent">
            + 添加房客
          </button>
        )}
      </div>
      <p className="mb-4 text-sm text-white/50">
        第 {season.currentWeek} 周 · {week ? PHASE_LABEL[week.phase] ?? week.phase : '尚未开始'}
        {week ? ` · 第 ${week.currentDay} 天` : ''} · 在住 {active.length} 人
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

      {renderPicker()}
    </div>
  );

  function renderPicker() {
    if (!picking) return null;
    return (
      <div className="fixed inset-0 z-40 overflow-y-auto bg-black/90 px-4 py-6">
        <div className="mx-auto max-w-md">
          <h2 className="mb-1 text-lg font-bold">从房客库选择</h2>
          <p className="mb-4 text-sm text-white/50">勾选要加入本赛季的房客，会复制一份快照（赛季内数值变化不影响库里原始档案）</p>

          {pool === null && <p className="text-sm text-white/50">加载中…</p>}

          {pool !== null && pool.length === 0 && (
            <EmptyState
              title="房客库是空的"
              description="先去房客库新建几位房客档案"
              action={{ label: '去房客库', onClick: () => navigate('/houseguest-pool') }}
            />
          )}

          {pool !== null && pool.length > 0 && (
            <div className="mb-4 flex flex-col gap-2">
              {pool.map((p) => {
                const already = alreadyInSeasonProfileIds.has(p.id);
                return (
                  <label
                    key={p.id}
                    className={`flex min-h-11 items-center gap-3 rounded-xl px-4 py-3 ${
                      already ? 'bg-white/5 opacity-40' : 'bg-white/10'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={already}
                      checked={selected.has(p.id)}
                      onChange={() => toggleSelect(p.id)}
                    />
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-white/10">
                      {p.avatarDataUrl && <img src={p.avatarDataUrl} alt={p.name} className="h-full w-full object-cover" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{p.name}</p>
                      <p className="truncate text-xs text-white/50">
                        {already ? '已在本赛季' : `${p.occupation || '职业未填'} · 参赛 ${p.seasonHistory.length} 季`}
                      </p>
                    </div>
                  </label>
                );
              })}
              <button
                onClick={() => navigate('/houseguest-pool')}
                className="min-h-11 rounded-xl border border-dashed border-white/20 px-4 py-3 text-sm text-white/60"
              >
                去房客库新建房客
              </button>
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={() => setPicking(false)} className="min-h-11 flex-1 rounded-xl bg-white/10 px-4 py-3 font-medium">
              取消
            </button>
            <button
              onClick={handleConfirmAdd}
              disabled={saving}
              className="min-h-11 flex-1 rounded-xl bg-brand-accent px-4 py-3 font-medium disabled:opacity-50"
            >
              {saving ? '添加中…' : `确认添加（${selected.size}）`}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

function Card({ label, value, span }: { label: string; value: string; span?: boolean }) {
  return (
    <div className={`rounded-xl bg-white/5 px-4 py-3 ${span ? 'col-span-2' : ''}`}>
      <p className="text-xs text-white/50">{label}</p>
      <p className="mt-1 font-medium">{value}</p>
    </div>
  );
}
