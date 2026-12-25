import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useSync } from '../lib/sync/useSync';

export function SettingsPage() {
  const { status, user, signOut } = useAuth();
  const navigate = useNavigate();
  const { status: syncStatus, syncNow } = useSync();

  return (
    <div className="mx-auto max-w-md px-4 py-6">
      <h1 className="mb-4 text-xl font-bold">设置</h1>

      <section className="mb-6 rounded-xl bg-white/5 px-4 py-4">
        <h2 className="mb-3 text-sm font-semibold text-white/70">同步状态</h2>
        <div className="mb-3 grid grid-cols-2 gap-3 text-sm">
          <Row label="网络" value={syncStatus.isOnline ? '在线' : '离线'} />
          <Row label="待同步" value={String(syncStatus.pendingCount)} />
          <Row label="失败" value={String(syncStatus.failedCount)} />
          <Row label="上次同步" value={syncStatus.lastSyncedAt ? new Date(syncStatus.lastSyncedAt).toLocaleTimeString() : '—'} />
        </div>
        {syncStatus.lastError && <p className="mb-3 text-xs text-red-400">最近错误：{syncStatus.lastError}</p>}
        <button
          onClick={() => void syncNow()}
          disabled={syncStatus.isSyncing || status !== 'authenticated'}
          className="min-h-11 w-full rounded-lg bg-brand-accent px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          {syncStatus.isSyncing ? '同步中…' : '立即同步'}
        </button>
        {status !== 'authenticated' && (
          <p className="mt-2 text-xs text-white/50">登录后才能同步到云端，当前是本地模式</p>
        )}
      </section>

      <section className="rounded-xl bg-white/5 px-4 py-4">
        <h2 className="mb-3 text-sm font-semibold text-white/70">账号</h2>
        {status === 'authenticated' ? (
          <>
            <p className="mb-3 text-sm">{user?.email}</p>
            <button
              onClick={() => void signOut()}
              className="min-h-11 w-full rounded-lg bg-white/10 px-4 py-2 text-sm font-medium"
            >
              登出
            </button>
          </>
        ) : (
          <>
            <p className="mb-3 text-sm text-white/60">当前是本地模式，数据仅保存在本设备</p>
            <button
              onClick={() => navigate('/login')}
              className="min-h-11 w-full rounded-lg bg-brand-accent px-4 py-2 text-sm font-medium"
            >
              登录 / 注册
            </button>
          </>
        )}
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-white/50">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}
