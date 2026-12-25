import { useSync } from '../lib/sync/useSync';

export function OfflineBanner() {
  const { status } = useSync();
  if (status.isOnline) return null;

  return (
    <div className="sticky top-0 z-50 w-full bg-yellow-600/90 px-4 py-2 text-center text-xs font-medium text-white">
      当前离线，数据已保存到本地，联网后会自动同步
    </div>
  );
}
