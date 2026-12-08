import { useEffect, useState, type FormEvent } from 'react';
import { api, type AdminSettings, type AdminUserRow, type UserPublic } from '../api';
import { GitHubIcon } from '../components/AuthModal';
import { InfoTip } from '../components/InfoTip';
import { Avatar } from '../components/Navbar';

interface AdminPageProps {
  user: UserPublic;
  onNavigate: (path: string) => void;
  onSettingsSaved: () => void;
}

function Toggle({
  id,
  checked,
  onChange,
  label,
  hint,
}: {
  id: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-md border border-line bg-bg px-4 py-3">
      <div>
        <label htmlFor={id} className="block cursor-pointer text-xs font-semibold text-ink">
          {label}
        </label>
        <p className="mt-0.5 text-[11px] text-ink-3">{hint}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
          checked ? 'border-accent bg-accent' : 'border-line-strong bg-subtle'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5.5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}

export function AdminPage({ user, onNavigate, onSettingsSaved }: AdminPageProps) {
  const [tab, setTab] = useState<'users' | 'github'>('users');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [allowReg, setAllowReg] = useState(true);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [clearSecret, setClearSecret] = useState(false);
  const [callbackUrl, setCallbackUrl] = useState('');
  const [allowedOrg, setAllowedOrg] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [copiedCb, setCopiedCb] = useState(false);

  useEffect(() => {
    Promise.all([api.listAdminUsers(), api.getAdminSettings()])
      .then(([list, s]) => {
        setUsers(list);
        setSettings(s);
        setEnabled(s.github_oauth_enabled);
        setAllowReg(s.github_allow_registration);
        setClientId(s.github_client_id);
        setCallbackUrl(s.github_callback_url);
        setAllowedOrg(s.github_allowed_org);
      })
      .catch((err) => setError(err instanceof Error ? err.message : '加载管理配置失败'))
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

  async function saveSettings(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.updateAdminSettings({
        github_oauth_enabled: enabled,
        github_allow_registration: allowReg,
        github_client_id: clientId.trim(),
        github_client_secret: clientSecret.trim() || undefined,
        clear_github_client_secret: clearSecret || undefined,
        github_callback_url: callbackUrl.trim(),
        github_allowed_org: allowedOrg.trim(),
      });
      setSettings(updated);
      setClientSecret('');
      setClearSecret(false);
      setNotice('GitHub OAuth 配置已保存并立即生效');
      onSettingsSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存配置失败');
    } finally {
      setSavingSettings(false);
    }
  }

  const effectiveCallback = callbackUrl.trim() || settings?.suggested_callback_url || '';

  function copyCallback() {
    if (!effectiveCallback) return;
    navigator.clipboard?.writeText(effectiveCallback).then(() => {
      setCopiedCb(true);
      setTimeout(() => setCopiedCb(false), 1600);
    });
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="font-display text-2xl font-bold text-ink">管理员站点配置</h1>
          <InfoTip
            text="创建者与管理员均可授予他人管理员权限及配置 GitHub 登录；仅创建者可撤销管理员权限"
            align="left"
          />
        </div>
        {settings && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${
              settings.github_oauth_enabled
                ? 'border-ok-border bg-ok-bg text-ok-ink'
                : 'border-line bg-surface text-ink-3'
            }`}
          >
            <GitHubIcon className="h-3.5 w-3.5" />
            <span>GitHub 登录：{settings.github_oauth_enabled ? '已启用' : '未启用'}</span>
          </span>
        )}
      </div>

      <nav aria-label="管理分类" className="mt-5 flex flex-wrap gap-2">
        {(
          [
            { id: 'users', label: '用户与权限' },
            { id: 'github', label: 'GitHub 登录' },
          ] as const
        ).map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => {
              setTab(id);
              setError(null);
              setNotice(null);
            }}
            className={`min-h-9 rounded-md border px-3.5 text-xs font-semibold transition-colors ${
              tab === id
                ? 'border-accent bg-accent-soft text-accent-soft-ink'
                : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-err-border bg-err-bg px-4 py-2.5 text-xs font-medium text-err-ink"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mt-4 rounded-md border border-ok-border bg-ok-bg px-4 py-2.5 text-xs font-medium text-ok-ink"
        >
          {notice}
        </p>
      )}

      {loading ? (
        <div className="mt-5 rounded-md border border-line bg-surface p-8 text-center text-sm text-ink-3">
          正在加载管理配置...
        </div>
      ) : tab === 'users' ? (
        <div className="mt-5 overflow-hidden rounded-md border border-line bg-surface">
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
                <li
                  key={u.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div className="flex items-center gap-3">
                    <Avatar
                      name={u.display_name}
                      hue={u.avatar_hue}
                      src={u.avatar_url}
                      size="sm"
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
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
                        {u.github_login && (
                          <a
                            href={`https://github.com/${encodeURIComponent(u.github_login)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-line bg-bg px-1.5 py-0.5 font-mono-num text-[11px] font-medium text-ink-2 hover:border-line-strong hover:text-ink"
                          >
                            <GitHubIcon className="h-3 w-3" />
                            <span>{u.github_login}</span>
                          </a>
                        )}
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
        </div>
      ) : (
        <form
          onSubmit={saveSettings}
          className="mt-5 space-y-5 rounded-md border border-line bg-surface p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
              <GitHubIcon className="h-4 w-4 text-accent-soft-ink" />
              <span>GitHub OAuth 快速登录与注册配置</span>
            </h2>
            <a
              href="https://github.com/settings/developers"
              target="_blank"
              rel="noreferrer"
              className="text-xs font-semibold text-accent-soft-ink hover:underline"
            >
              前往 GitHub Developer Settings →
            </a>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Toggle
              id="toggle-gh-enabled"
              checked={enabled}
              onChange={setEnabled}
              label="开启 GitHub 快速登录"
              hint="开启后登录弹窗将显示「使用 GitHub 快速登录 / 注册」入口"
            />
            <Toggle
              id="toggle-gh-reg"
              checked={allowReg}
              onChange={setAllowReg}
              label="允许 GitHub 自动注册"
              hint="关闭时仅已绑定 GitHub 的站内账号可快捷登录"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="gh-client-id" className="mb-1.5 block text-xs font-semibold text-ink">
                GitHub Client ID
              </label>
              <input
                id="gh-client-id"
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="Ov23li..."
                className="h-10 w-full rounded-md border border-line bg-subtle px-3 font-mono-num text-xs text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="gh-client-secret"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                GitHub Client Secret
              </label>
              <input
                id="gh-client-secret"
                type="password"
                value={clientSecret}
                onChange={(e) => {
                  setClientSecret(e.target.value);
                  if (e.target.value) setClearSecret(false);
                }}
                placeholder={
                  settings?.has_github_client_secret
                    ? `已保存 (${settings.github_client_secret_hint})，留空保持不变`
                    : '粘贴 GitHub OAuth App 的 Client Secret'
                }
                className="h-10 w-full rounded-md border border-line bg-subtle px-3 font-mono-num text-xs text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
              />
              {settings?.has_github_client_secret && (
                <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-ink-3">
                  <input
                    type="checkbox"
                    checked={clearSecret}
                    onChange={(e) => setClearSecret(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>清空已保存的 Client Secret</span>
                </label>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor="gh-callback" className="text-xs font-semibold text-ink">
                  Authorization Callback URL（留空自动推导）
                </label>
                {effectiveCallback && (
                  <button
                    type="button"
                    onClick={copyCallback}
                    className="text-[11px] font-semibold text-accent-soft-ink hover:underline"
                  >
                    {copiedCb ? '已复制' : '复制回调地址'}
                  </button>
                )}
              </div>
              <input
                id="gh-callback"
                type="text"
                value={callbackUrl}
                onChange={(e) => setCallbackUrl(e.target.value)}
                placeholder={settings?.suggested_callback_url || 'https://example.com/api/auth/github/callback'}
                className="h-10 w-full rounded-md border border-line bg-subtle px-3 font-mono-num text-xs text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-ink-3">
                在 GitHub OAuth App 中填写：<code className="font-mono-num text-ink-2">{effectiveCallback}</code>
              </p>
            </div>

            <div>
              <label htmlFor="gh-org" className="mb-1.5 block text-xs font-semibold text-ink">
                限制 GitHub 组织（选填）
              </label>
              <input
                id="gh-org"
                type="text"
                value={allowedOrg}
                onChange={(e) => setAllowedOrg(e.target.value)}
                placeholder="留空则不限制任何 GitHub 用户"
                className="h-10 w-full rounded-md border border-line bg-subtle px-3 font-mono-num text-xs text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-ink-3">
                填写组织名后，仅该组织成员可通过 GitHub 登录（会申请 read:org 权限）。
              </p>
            </div>
          </div>

          <div className="flex justify-end border-t border-line pt-4">
            <button
              type="submit"
              disabled={savingSettings}
              className="min-h-10 rounded-md bg-accent px-5 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-55"
            >
              {savingSettings ? '保存中...' : '保存配置'}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
