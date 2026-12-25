import { useSync } from '../lib/sync/useSync';

export function SyncStatusBadge() {
  const { status } = useSync();

  let label = '已同步';
  let color = 'bg-green-600';

  if (!status.isOnline) {
    label = '离线';
    color = 'bg-gray-500';
  } else if (status.isSyncing) {
    label = '同步中…';
    color = 'bg-blue-600';
  } else if (status.failedCount > 0) {
    label = `${status.failedCount} 条失败`;
    color = 'bg-red-600';
  } else if (status.pendingCount > 0) {
    label = `${status.pendingCount} 条待同步`;
    color = 'bg-yellow-600';
  }

  return <span className={`rounded-full ${color} px-2.5 py-1 text-xs font-medium text-white`}>{label}</span>;
}
