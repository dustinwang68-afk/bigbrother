import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { HouseguestProfile, Season } from '../../game/types';
import { migrateHouseguestProfile, migrateSeason } from '../../game/types';

export interface OutboxEntry {
  id: string; // outbox 自身主键（本地专用，不同步）
  table: 'seasons';
  op: 'insert' | 'update' | 'delete';
  payload: Season;
  created_at: string;
  retry_count: number;
  last_error: string | null;
  status: 'pending' | 'in_flight' | 'failed';
}

interface BBSimDB extends DBSchema {
  seasons: {
    key: string;
    value: Season;
    indexes: { 'by-updatedAt': string };
  };
  local_seasons: {
    key: string;
    value: Season;
  };
  outbox: {
    key: string;
    value: OutboxEntry;
    indexes: { 'by-status': string; 'by-created': string };
  };
  houseguest_pool: {
    key: string;
    value: HouseguestProfile;
    indexes: { 'by-updatedAt': string };
  };
}

const DB_NAME = 'big-brother-sim';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<BBSimDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<BBSimDB>> {
  if (!dbPromise) {
    dbPromise = openDB<BBSimDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('seasons')) {
          const store = db.createObjectStore('seasons', { keyPath: 'id' });
          store.createIndex('by-updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('local_seasons')) {
          db.createObjectStore('local_seasons', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('outbox')) {
          const store = db.createObjectStore('outbox', { keyPath: 'id' });
          store.createIndex('by-status', 'status');
          store.createIndex('by-created', 'created_at');
        }
        if (!db.objectStoreNames.contains('houseguest_pool')) {
          const store = db.createObjectStore('houseguest_pool', { keyPath: 'id' });
          store.createIndex('by-updatedAt', 'updatedAt');
        }
      },
    });
  }
  return dbPromise;
}

// ---------------------------------------------------------------------------
// seasons（已登录用户，云端同步的那一份本地副本）
// ---------------------------------------------------------------------------
export async function listSeasons(): Promise<Season[]> {
  const db = await getDb();
  const all = await db.getAll('seasons');
  return all.map(migrateSeason);
}

export async function getSeason(id: string): Promise<Season | undefined> {
  const db = await getDb();
  const season = await db.get('seasons', id);
  return season ? migrateSeason(season) : undefined;
}

export async function putSeason(season: Season): Promise<void> {
  const db = await getDb();
  await db.put('seasons', season);
}

export async function deleteSeasonLocal(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('seasons', id);
}

// ---------------------------------------------------------------------------
// local_seasons（未登录时的本地试玩占位数据，永不同步）
// ---------------------------------------------------------------------------
export async function listLocalSeasons(): Promise<Season[]> {
  const db = await getDb();
  const all = await db.getAll('local_seasons');
  return all.map(migrateSeason);
}

export async function getLocalSeason(id: string): Promise<Season | undefined> {
  const db = await getDb();
  const season = await db.get('local_seasons', id);
  return season ? migrateSeason(season) : undefined;
}

export async function putLocalSeason(season: Season): Promise<void> {
  const db = await getDb();
  await db.put('local_seasons', season);
}

// ---------------------------------------------------------------------------
// outbox
// ---------------------------------------------------------------------------
export async function addOutboxEntry(entry: OutboxEntry): Promise<void> {
  const db = await getDb();
  await db.put('outbox', entry);
}

export async function listPendingOutbox(): Promise<OutboxEntry[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex('outbox', 'by-status', 'pending');
  return all.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function listFailedOutbox(): Promise<OutboxEntry[]> {
  const db = await getDb();
  return db.getAllFromIndex('outbox', 'by-status', 'failed');
}

export async function updateOutboxEntry(entry: OutboxEntry): Promise<void> {
  const db = await getDb();
  await db.put('outbox', entry);
}

export async function removeOutboxEntry(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('outbox', id);
}

export async function countOutbox(): Promise<{ pending: number; failed: number }> {
  const [pending, failed] = await Promise.all([listPendingOutbox(), listFailedOutbox()]);
  return { pending: pending.length, failed: failed.length };
}

// ---------------------------------------------------------------------------
// houseguest_pool（房客库：跨赛季持久保存的房客档案，纯本地，不走云同步）
// ---------------------------------------------------------------------------
export async function listHouseguestProfiles(): Promise<HouseguestProfile[]> {
  const db = await getDb();
  const all = await db.getAll('houseguest_pool');
  return all.map(migrateHouseguestProfile).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getHouseguestProfile(id: string): Promise<HouseguestProfile | undefined> {
  const db = await getDb();
  const profile = await db.get('houseguest_pool', id);
  return profile ? migrateHouseguestProfile(profile) : undefined;
}

export async function putHouseguestProfile(profile: HouseguestProfile): Promise<void> {
  const db = await getDb();
  await db.put('houseguest_pool', profile);
}

export async function deleteHouseguestProfile(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('houseguest_pool', id);
}

/** 本地写入 + outbox 入队，合并在一个 IndexedDB 事务里，保证两者要么都成功要么都不发生。 */
export async function writeSeasonAndEnqueue(season: Season, op: 'insert' | 'update' | 'delete'): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['seasons', 'outbox'], 'readwrite');

  if (op === 'delete') {
    await tx.objectStore('seasons').delete(season.id);
  } else {
    await tx.objectStore('seasons').put(season);
  }

  const entry: OutboxEntry = {
    id: crypto.randomUUID(),
    table: 'seasons',
    op,
    payload: season,
    created_at: new Date().toISOString(),
    retry_count: 0,
    last_error: null,
    status: 'pending',
  };
  await tx.objectStore('outbox').put(entry);

  await tx.done;
}
