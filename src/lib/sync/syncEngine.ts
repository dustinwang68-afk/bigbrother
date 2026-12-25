import { supabase } from '../supabase';
import { getSeason, listSeasons, putSeason } from '../db/indexedDb';
import { complete, getPending, markFailed, markInFlight, markPendingAgain, type OutboxEntry } from './outbox';
import type { Season } from '../../game/types';

export interface SyncResult {
  pushed: number;
  failed: number;
  pulled: number;
  stoppedEarly: boolean;
  lastError: string | null;
}

interface SeasonRow {
  id: string;
  user_id: string;
  name: string;
  status: string;
  current_week: number;
  data: Season;
  updated_at: string;
}

function toRow(season: Season, userId: string): Omit<SeasonRow, 'user_id'> & { user_id: string } {
  return {
    id: season.id,
    user_id: userId,
    name: season.name,
    status: season.status,
    current_week: season.currentWeek,
    data: season,
    updated_at: season.updatedAt,
  };
}

function fromRow(row: SeasonRow): Season {
  // data 列本身就是完整的 Season JSON（本项目把整季状态当作一个聚合 JSON 文档同步，
  // 而不是拆成多张规范化表——这是为了让前端的单一 Season 状态树和云端保持一一对应，
  // 简化 outbox/冲突合并逻辑；顶层的 name/status/current_week 列冗余出来，
  // 只是为了方便以后做列表查询/排序，不是另一份真相源）
  return row.data;
}

let isFlushing = false;

async function pushOne(entry: OutboxEntry): Promise<{ ok: true } | { ok: false; error: string; isNetworkError: boolean }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: '未登录，无法同步到云端', isNetworkError: false };
  }

  try {
    if (entry.op === 'delete') {
      const { error } = await supabase.from('seasons').delete().eq('id', entry.payload.id);
      if (error) return { ok: false, error: error.message, isNetworkError: false };
      return { ok: true };
    }

    const row = toRow(entry.payload, user.id);
    const { error } = await supabase.from('seasons').upsert(row, { onConflict: 'id' });
    if (error) return { ok: false, error: error.message, isNetworkError: false };
    return { ok: true };
  } catch (err) {
    // fetch 失败 / 超时等网络类异常
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message, isNetworkError: true };
  }
}

export async function flush(): Promise<SyncResult> {
  if (isFlushing) {
    return { pushed: 0, failed: 0, pulled: 0, stoppedEarly: true, lastError: '已有同步任务在进行中' };
  }
  isFlushing = true;

  let pushed = 0;
  let failed = 0;
  let stoppedEarly = false;
  let lastError: string | null = null;

  try {
    const pending = await getPending();

    for (const entry of pending) {
      await markInFlight(entry);
      const result = await pushOne(entry);

      if (result.ok) {
        await complete(entry);
        pushed += 1;
        continue;
      }

      lastError = result.error;
      if (result.isNetworkError) {
        await markPendingAgain(entry, result.error);
        stoppedEarly = true;
        break; // 网络错误：保持顺序，本轮不再继续，等下次 flush 整体重来
      } else {
        await markFailed(entry, result.error);
        failed += 1;
        // 业务错误：不阻塞后续记录
      }
    }

    const pulled = await pull();
    return { pushed, failed, pulled, stoppedEarly, lastError };
  } finally {
    isFlushing = false;
  }
}

/** 拉取远端最新数据并按 updated_at 做 Last-Write-Wins 合并。 */
export async function pull(): Promise<number> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return 0;

  const { data, error } = await supabase.from('seasons').select('*').eq('user_id', user.id);
  if (error || !data) return 0;

  const pendingIds = new Set((await getPending()).map((e) => e.payload.id));
  let pulledCount = 0;

  for (const row of data as SeasonRow[]) {
    if (pendingIds.has(row.id)) {
      // 本地还有未发送的变更，暂不覆盖，等那条 outbox 记录发出去后自然收敛
      continue;
    }

    const remoteSeason = fromRow(row);
    const localSeason = await getSeason(row.id);

    if (!localSeason || new Date(remoteSeason.updatedAt) >= new Date(localSeason.updatedAt)) {
      await putSeason(remoteSeason);
      pulledCount += 1;
    }
  }

  return pulledCount;
}

export async function pullAllIntoLocal(): Promise<Season[]> {
  await pull();
  return listSeasons();
}
