import {
  addOutboxEntry,
  countOutbox,
  listFailedOutbox,
  listPendingOutbox,
  removeOutboxEntry,
  updateOutboxEntry,
  writeSeasonAndEnqueue,
  type OutboxEntry,
} from '../db/indexedDb';
import type { Season } from '../../game/types';

export type { OutboxEntry };

/**
 * 写入一条本地状态变更并排入同步队列。
 * 本地落库（IndexedDB 的 seasons store）和 outbox 入队在同一个事务里完成，
 * 保证"业务数据写了但 outbox 没记下"这种情况不会发生。
 */
export async function enqueue(season: Season, op: 'insert' | 'update' | 'delete' = 'update'): Promise<void> {
  await writeSeasonAndEnqueue(season, op);
}

export async function getPending(): Promise<OutboxEntry[]> {
  return listPendingOutbox();
}

export async function getFailed(): Promise<OutboxEntry[]> {
  return listFailedOutbox();
}

export async function markInFlight(entry: OutboxEntry): Promise<void> {
  await updateOutboxEntry({ ...entry, status: 'in_flight' });
}

export async function markPendingAgain(entry: OutboxEntry, error: string): Promise<void> {
  await updateOutboxEntry({
    ...entry,
    status: 'pending',
    retry_count: entry.retry_count + 1,
    last_error: error,
  });
}

export async function markFailed(entry: OutboxEntry, error: string): Promise<void> {
  await updateOutboxEntry({
    ...entry,
    status: 'failed',
    retry_count: entry.retry_count + 1,
    last_error: error,
  });
}

export async function complete(entry: OutboxEntry): Promise<void> {
  await removeOutboxEntry(entry.id);
}

export async function getCounts(): Promise<{ pending: number; failed: number }> {
  return countOutbox();
}
