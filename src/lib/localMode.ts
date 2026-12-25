import type { Season } from '../game/types';
import { listLocalSeasons, putLocalSeason } from './db/indexedDb';

/**
 * 未登录时的本地试玩数据：永远只写 IndexedDB 的 local_seasons store，
 * 不进 outbox、不参与任何同步。登录后是否要"认领"这些本地赛季上云
 * 是产品决策，本轮不实现，只做并列展示。
 */
export async function listLocalSeasonsForDisplay(): Promise<Season[]> {
  const seasons = await listLocalSeasons();
  return seasons.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function createLocalSeason(name: string, juryStartWeek = 5): Promise<Season> {
  const season: Season = {
    id: `local-${crypto.randomUUID()}`,
    name,
    status: 'setup',
    currentWeek: 0,
    juryStartWeek,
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
  await putLocalSeason(season);
  return season;
}

export async function saveLocalSeason(season: Season): Promise<void> {
  await putLocalSeason({ ...season, updatedAt: new Date().toISOString() });
}
