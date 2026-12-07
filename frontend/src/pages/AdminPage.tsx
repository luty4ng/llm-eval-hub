import { useEffect, useState } from 'react';
import { api, type AdminUserRow, type UserPublic } from '../api';
import { InfoTip } from '../components/InfoTip';
import { Avatar } from '../components/Navbar';

interface AdminPageProps {
  user: UserPublic;
  onNavigate: (path: string) => void;
}

export function AdminPage({ user, onNavigate }: AdminPageProps) {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    api
      .listAdminUsers()
      .then(setUsers)
      .catch((err) => setError(err instanceof Error ? err.message : '加载用户列表失败'))
      .finally(() => setLoading(false));
  }, []);

  async function toggleAdmin(target: AdminUserRow) {
    setBusyId(target.id);
    setError(null);
    try {
      await api.updateUserRole(target.id, !target.is_admin);
      setUsers((prev) =>
        prev.map((u) => (u.id === target.id ? { ...u, is_admin: !u.is_admin } : u)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新权限失败');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-4 pb-20 pt-6 sm:px-6">
      <button
        type="button"
        onClick={() => onNavigate('/')}
        className="mb-4 inline-flex min-h-9 items-center rounded-md border border-line bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
      >
        返回主题目录
      </button>

      <div className="flex items-center gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">管理员与裁判权限</h1>
        <InfoTip
          text="创建者与管理员均可授予他人管理员权限及调整榜单排位；仅创建者可撤销管理员权限"
          align="left"
        />
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-err-border bg-err-bg px-4 py-2.5 text-xs font-medium text-err-ink"
        >
          {error}
        </p>
      )}

      <div className="mt-5 overflow-hidden rounded-md border border-line bg-surface">
        {loading ? (
          <p className="p-8 text-center text-sm text-ink-3">正在加载用户列表...</p>
        ) : (
          <ul className="divide-y divide-line">
            {users.map((u) => {
              const isSelf = u.id === user.id;
              const canRevoke = user.is_founder && !u.is_founder && !isSelf;
              const disabled =
                busyId === u.id || isSelf || u.is_founder || (u.is_admin && !canRevoke);
              const buttonLabel = isSelf
                ? '当前登录账号'
                : u.is_founder
                  ? '创建者'
                  : u.is_admin
                    ? user.is_founder
                      ? '撤销管理员'
                      : '仅创建者可撤销'
                    : '授予管理员';

              return (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div className="flex items-center gap-3">
                    <Avatar name={u.display_name} hue={u.avatar_hue} src={u.avatar_url} size="sm" />
                    <div>
                      <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                        <span>{u.display_name}</span>
                        {u.is_founder ? (
                          <span className="rounded bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-ink">
                            创建者
                          </span>
                        ) : u.is_admin ? (
                          <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent-soft-ink">
                            管理员 / 裁判
                          </span>
                        ) : null}
                      </div>
                      <div className="font-mono-num text-xs text-ink-3">
                        @{u.username} · {u.topic_count} 主题 · {u.instance_count} 实例
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleAdmin(u)}
                    className={`min-h-9 rounded-md border px-3.5 text-xs font-semibold transition-colors disabled:opacity-45 ${
                      u.is_admin && canRevoke
                        ? 'border-err-border bg-err-bg text-err-ink hover:opacity-90'
                        : 'border-line bg-subtle text-ink hover:border-line-strong'
                    }`}
                  >
                    {buttonLabel}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
