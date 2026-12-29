import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Link, Outlet, useNavigate, useParams } from 'react-router-dom';
import type { Season } from '../game/types';
import { getLocalSeason, getSeason } from '../lib/db/indexedDb';
import { saveLocalSeason } from '../lib/localMode';
import { enqueue } from '../lib/sync/outbox';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EmptyState } from '../components/EmptyState';

interface SeasonContextValue {
  season: Season;
  isLocal: boolean;
  saveSeason: (next: Season) => Promise<void>;
  reload: () => Promise<void>;
}

const SeasonContext = createContext<SeasonContextValue | null>(null);

export function useSeasonContext(): SeasonContextValue {
  const ctx = useContext(SeasonContext);
  if (!ctx) throw new Error('useSeasonContext 必须在 <SeasonLayout> 内部使用');
  return ctx;
}

function isLocalId(id: string) {
  return id.startsWith('local-');
}

export function SeasonLayout() {
  const { seasonId } = useParams<{ seasonId: string }>();
  const navigate = useNavigate();
  const [season, setSeason] = useState<Season | null | undefined>(undefined); // undefined = loading, null = not found

  const load = useCallback(async () => {
    if (!seasonId) return;
    const found = isLocalId(seasonId) ? await getLocalSeason(seasonId) : await getSeason(seasonId);
    setSeason(found ?? null);
  }, [seasonId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveSeason(next: Season) {
    const updated = { ...next, updatedAt: new Date().toISOString() };
    if (isLocalId(updated.id)) {
      await saveLocalSeason(updated);
    } else {
      await enqueue(updated, 'update');
    }
    setSeason(updated);
  }

  if (season === undefined) {
    return (
      <div className="mx-auto max-w-md px-4 py-6">
        <LoadingSkeleton lines={4} />
      </div>
    );
  }

  if (season === null) {
    return (
      <div className="mx-auto max-w-md px-4 py-6">
        <EmptyState title="赛季不存在或已被删除" action={{ label: '返回赛季列表', onClick: () => navigate('/') }} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col pb-20">
      <SeasonContext.Provider value={{ season, isLocal: isLocalId(season.id), saveSeason, reload: load }}>
        <Outlet />
        <SeasonNavTabs seasonId={season.id} />
      </SeasonContext.Provider>
    </div>
  );
}

function SeasonNavTabs({ seasonId }: { seasonId: string }) {
  const tabs = [
    { to: `/seasons/${seasonId}`, label: '总览' },
    { to: `/seasons/${seasonId}/houseguests`, label: '房客' },
    { to: `/seasons/${seasonId}/house`, label: '房屋' },
    { to: `/seasons/${seasonId}/relationships`, label: '好感度' },
    { to: `/seasons/${seasonId}/alliances`, label: '联盟' },
    { to: `/seasons/${seasonId}/week`, label: '本周' },
    { to: `/seasons/${seasonId}/history`, label: '历史' },
    { to: `/seasons/${seasonId}/jury`, label: 'Jury' },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 mx-auto flex max-w-md overflow-x-auto border-t border-white/10 bg-brand-light">
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          className="flex min-h-11 flex-1 shrink-0 basis-0 items-center justify-center whitespace-nowrap px-1 text-xs text-white/80"
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
