import { useCallback, useEffect, useRef, useState } from 'react';
import { flush } from './syncEngine';
import { getCounts } from './outbox';

export interface SyncStatus {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface UseSyncResult {
  status: SyncStatus;
  syncNow: () => Promise<void>;
}

export function useSync(): UseSyncResult {
  const [status, setStatus] = useState<SyncStatus>({
    isOnline: navigator.onLine,
    isSyncing: false,
    pendingCount: 0,
    failedCount: 0,
    lastSyncedAt: null,
    lastError: null,
  });
  const mounted = useRef(true);

  const refreshCounts = useCallback(async () => {
    const counts = await getCounts();
    if (!mounted.current) return;
    setStatus((s) => ({ ...s, pendingCount: counts.pending, failedCount: counts.failed }));
  }, []);

  const syncNow = useCallback(async () => {
    setStatus((s) => ({ ...s, isSyncing: true }));
    try {
      const result = await flush();
      if (!mounted.current) return;
      setStatus((s) => ({
        ...s,
        isSyncing: false,
        lastSyncedAt: new Date().toISOString(),
        lastError: result.lastError,
      }));
    } catch (err) {
      if (!mounted.current) return;
      setStatus((s) => ({
        ...s,
        isSyncing: false,
        lastError: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      await refreshCounts();
    }
  }, [refreshCounts]);

  useEffect(() => {
    mounted.current = true;
    void refreshCounts();

    const handleOnline = () => {
      setStatus((s) => ({ ...s, isOnline: true }));
      void syncNow();
    };
    const handleOffline = () => setStatus((s) => ({ ...s, isOnline: false }));

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      mounted.current = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshCounts, syncNow]);

  return { status, syncNow };
}
