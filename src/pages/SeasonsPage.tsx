import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { EmptyState } from '../components/EmptyState';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { SyncStatusBadge } from '../components/SyncStatusBadge';
import { listSeasons } from '../lib/db/indexedDb';
import { createLocalSeason, listLocalSeasonsForDisplay } from '../lib/localMode';
import { enqueue } from '../lib/sync/outbox';
import { pull } from '../lib/sync/syncEngine';
import type { Season } from '../game/types';

interface SeasonListItem {
  id: string;
  name: string;
  status: Season['status'];
  currentWeek: number;
  source: 'remote' | 'local';
}

export function SeasonsPage() {
  const { status: authStatus, user } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<SeasonListItem[] | null>(null);
  const [networkNotice, setNetworkNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setItems(null);
      setNetworkNotice(null);

      if (authStatus === 'authenticated') {
        try {
          await pull();
          const seasons = await listSeasons();
          if (cancelled) return;
          setItems(
            seasons.map((s) => ({ id: s.id, name: s.name, status: s.status, currentWeek: s.currentWeek, source: 'remote' as const }))
          );
        } catch (err) {
          if (cancelled) return;
          setNetworkNotice('网络不可用，已切换本地模式展示缓存数据');
          const seasons = await listSeasons();
          setItems(
            seasons.map((s) => ({ id: s.id, name: s.name, status: s.status, currentWeek: s.currentWeek, source: 'remote' as const }))
          );
        }
      } else if (authStatus === 'unauthenticated') {
        const seasons = await listLocalSeasonsForDisplay();
        if (cancelled) return;
        setItems(
          seasons.map((s) => ({ id: s.id, name: s.name, status: s.status, currentWeek: s.currentWeek, source: 'local' as const }))
        );
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [authStatus]);

  async function handleCreate() {
    const name = window.prompt('赛季名称？', `赛季 ${new Date().toLocaleDateString()}`);
    if (!name) return;
    setCreating(true);
    try {
      if (authStatus === 'authenticated' && user) {
        const season: Season = {
          id: crypto.randomUUID(),
          name,
          status: 'setup',
          currentWeek: 0,
          juryStartWeek: 5,
          houseguests: [],
          relationships: [],
          alliances: [],
          weeks: [],
          jury: [],
          juryVotes: [],
          memories: {},
          winnerId: null,
          runnerUpId: null,
          updatedAt: new Date().toISOString(),
        };
        await enqueue(season, 'insert');
        navigate(`/seasons/${season.id}`);
      } else {
        const season = await createLocalSeason(name);
        navigate(`/seasons/${season.id}`);
      }
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">我的赛季</h1>
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/houseguest-pool')} className="min-h-11 text-sm text-brand-accent">
            房客库
          </button>
          {authStatus === 'authenticated' && <SyncStatusBadge />}
        </div>
      </div>

      {authStatus === 'unauthenticated' && (
        <div className="mb-4 flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-sm text-white/70">
          <span>本地模式试玩（数据仅保存在本设备）</span>
          <button onClick={() => navigate('/login')} className="min-h-11 text-brand-accent underline">
            登录以同步
          </button>
        </div>
      )}

      {networkNotice && (
        <div className="mb-4 rounded-lg bg-yellow-600/20 px-3 py-2 text-sm text-yellow-200">{networkNotice}</div>
      )}

      {items === null && <LoadingSkeleton lines={3} />}

      {items !== null && items.length === 0 && (
        <EmptyState
          title="还没有赛季"
          description="创建第一个赛季，开始推演 Big Brother 剧情"
          action={{ label: creating ? '创建中…' : '创建赛季', onClick: handleCreate }}
        />
      )}

      {items !== null && items.length > 0 && (
        <div className="flex flex-col gap-3">
          {items.map((s) => (
            <button
              key={s.id}
              onClick={() => navigate(`/seasons/${s.id}`)}
              className="flex min-h-11 flex-col items-start rounded-xl bg-white/5 px-4 py-3 text-left active:bg-white/10"
            >
              <span className="font-medium">{s.name}</span>
              <span className="text-xs text-white/50">
                第 {s.currentWeek} 周 · {s.status} {s.source === 'local' && '· 本地'}
              </span>
            </button>
          ))}
          <button
            onClick={handleCreate}
            disabled={creating}
            className="min-h-11 rounded-xl border border-dashed border-white/20 px-4 py-3 text-sm text-white/60"
          >
            {creating ? '创建中…' : '+ 创建新赛季'}
          </button>
        </div>
      )}
    </div>
  );
}
