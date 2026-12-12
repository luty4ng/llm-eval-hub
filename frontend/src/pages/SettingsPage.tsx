import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { api, type McpTokenInfo, type PublicAuthConfig, type UserPublic } from '../api';
import { GitHubIcon } from '../components/AuthModal';
import { InfoTip } from '../components/InfoTip';
import { Avatar } from '../components/Navbar';
import {
  ACCENT_PRESETS,
  DEFAULT_THEME,
  normalizeHex,
  resolveAccentTokens,
  type ThemeConfig,
} from '../theme';

interface SettingsPageProps {
  user: UserPublic | null;
  authConfig: PublicAuthConfig;
  themeConfig: ThemeConfig;
  onUpdateTheme: (patch: Partial<ThemeConfig>) => void;
  onNavigate: (path: string) => void;
  onUserUpdated: (user: UserPublic) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

function PasswordSettings({ user }: { user: UserPublic }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function changePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const fields = new FormData(form);
    const currentPassword = String(fields.get('current_password') ?? '');
    const newPassword = String(fields.get('new_password') ?? '');
    if (newPassword !== fields.get('confirm_password')) {
      setMessage({ kind: 'error', text: '两次输入的新密码不一致' });
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      await api.changePassword({ current_password: currentPassword, new_password: newPassword });
      form.reset();
      setMessage({ kind: 'ok', text: '密码已修改，其他设备需要重新登录。' });
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : '修改密码失败' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-md border border-line bg-surface p-5" aria-labelledby="password-heading">
      <h2 id="password-heading" className="text-base font-bold text-ink">修改密码</h2>
      {user.has_password ? (
        <form onSubmit={changePassword}>
          <fieldset disabled={busy} className="mt-3 grid gap-3">
            <input name="username" autoComplete="username" value={user.username} readOnly hidden />
            {[
              ['current_password', '当前密码', 'current-password'],
              ['new_password', '新密码', 'new-password'],
              ['confirm_password', '确认新密码', 'new-password'],
            ].map(([name, label, autoComplete]) => (
              <label key={name} className="grid gap-1 text-xs font-medium text-ink-2">
                {label}
                <input
                  name={name}
                  type="password"
                  autoComplete={autoComplete}
                  required
                  className="h-9 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink focus:border-line-strong focus:outline-none"
                />
              </label>
            ))}
            <button
              type="submit"
              className="min-h-9 justify-self-start rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              {busy ? '修改中...' : '修改密码'}
            </button>
          </fieldset>
          {message && (
            <p
              role={message.kind === 'error' ? 'alert' : 'status'}
              className={`mt-2 text-xs font-medium ${message.kind === 'error' ? 'text-err-ink' : 'text-ok-ink'}`}
            >
              {message.text}
            </p>
          )}
        </form>
      ) : (
        <p className="mt-2 text-xs text-ink-2">此账号使用 GitHub 登录，尚未设置站内密码。</p>
      )}
    </section>
  );
}

export function SettingsPage({
  user,
  authConfig,
  themeConfig,
  onUpdateTheme,
  onNavigate,
  onUserUpdated,
  onOpenAuth,
}: SettingsPageProps) {
  const [customHexDraft, setCustomHexDraft] = useState(themeConfig.customHex);
  const [displayName, setDisplayName] = useState(user?.display_name ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [hue, setHue] = useState(user?.avatar_hue ?? 38);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarErr, setAvatarErr] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [githubPassword, setGithubPassword] = useState('');
  const [githubBusy, setGithubBusy] = useState(false);
  const [githubMsg, setGithubMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const [tokens, setTokens] = useState<McpTokenInfo[]>([]);
  const [tokenName, setTokenName] = useState('');
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [tokenErr, setTokenErr] = useState<string | null>(null);

  useEffect(() => {
    setCustomHexDraft(themeConfig.customHex);
  }, [themeConfig.customHex]);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.display_name);
    setBio(user.bio);
    setHue(user.avatar_hue);
    api.listMcpTokens().then(setTokens).catch(() => {});
  }, [user]);

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const res = await api.updateMe({
        display_name: displayName.trim(),
        bio: bio.trim(),
        avatar_hue: hue,
      });
      if (res.user) onUserUpdated(res.user);
      setProfileMsg('个人资料已更新');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    if (file.size > 2 * 1024 * 1024) {
      setAvatarErr('头像图片不能超过 2 MB');
      return;
    }
    setAvatarBusy(true);
    setAvatarErr(null);
    setProfileMsg(null);
    try {
      const res = await api.uploadAvatar(file);
      if (res.user) onUserUpdated(res.user);
      setProfileMsg('头像已更新');
    } catch (err) {
      setAvatarErr(err instanceof Error ? err.message : '上传头像失败');
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleRemoveAvatar() {
    if (!user || !user.avatar_url) return;
    setAvatarBusy(true);
    setAvatarErr(null);
    setProfileMsg(null);
    try {
      const res = await api.deleteAvatar();
      if (res.user) onUserUpdated(res.user);
      setProfileMsg('已恢复默认头像');
    } catch (err) {
      setAvatarErr(err instanceof Error ? err.message : '恢复默认头像失败');
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleGithubBinding(e: FormEvent) {
    e.preventDefault();
    if (!user || githubBusy) return;
    setGithubBusy(true);
    setGithubMsg(null);
    try {
      if (user.github_login) {
        const updated = await api.unlinkGithub(githubPassword);
        onUserUpdated(updated);
        setGithubPassword('');
        setGithubMsg({ kind: 'ok', text: '已解绑 GitHub 账号' });
      } else {
        const { url } = await api.linkGithub(githubPassword);
        window.location.assign(url);
        return;
      }
    } catch (err) {
      setGithubMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : '操作失败',
      });
    } finally {
      setGithubBusy(false);
    }
  }

  async function createToken(e: FormEvent) {
    e.preventDefault();
    if (!user || !tokenName.trim() || tokenBusy) return;
    setTokenBusy(true);
    setTokenErr(null);
    try {
      const res = await api.createMcpToken(tokenName.trim());
      setTokens((prev) => [res.info, ...prev]);
      setNewToken(res.token);
      setTokenName('');
    } catch (err) {
      setTokenErr(err instanceof Error ? err.message : '生成令牌失败');
    } finally {
      setTokenBusy(false);
    }
  }

  async function revokeToken(id: string) {
    if (!user || tokenBusy) return;
    setTokenBusy(true);
    try {
      await api.revokeMcpToken(id);
      setTokens((prev) => prev.filter((t) => t.id !== id));
    } finally {
      setTokenBusy(false);
    }
  }

  function copyNewToken() {
    if (!newToken) return;
    navigator.clipboard?.writeText(newToken).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  }

  function applyCustomHex(raw: string) {
    const valid = normalizeHex(raw, themeConfig.customHex);
    setCustomHexDraft(valid);
    onUpdateTheme({ accent: 'custom', customHex: valid });
  }

  const activeTokens = resolveAccentTokens(themeConfig);

  return (
    <main className="mx-auto max-w-4xl px-4 pb-20 pt-6 sm:px-6">
      <button
        type="button"
        onClick={() => onNavigate('/')}
        className="mb-4 inline-flex min-h-9 items-center rounded-md border border-line bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
      >
        返回主题目录
      </button>

      <h1 className="font-display text-2xl font-bold text-ink">个人配置</h1>

      {/* Appearance & Accent Settings (Available for both Guests and Logged-in Users) */}
      <section
        aria-labelledby="appearance-heading"
        className="mt-5 rounded-md border border-line bg-surface p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3.5">
          <div className="flex items-center gap-2">
            <h2 id="appearance-heading" className="text-base font-bold text-ink">
              外观与主题色
            </h2>
            <InfoTip text="设置保存在本地浏览器，即时生效" align="left" />
          </div>
          <button
            type="button"
            onClick={() => onUpdateTheme(DEFAULT_THEME)}
            className="min-h-8 shrink-0 rounded-md border border-line bg-subtle px-3 text-xs font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
          >
            恢复默认
          </button>
        </div>

        {/* Light / Dark Mode Switch */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-semibold text-ink">明暗模式</div>
          <div className="inline-flex rounded-md border border-line bg-subtle p-0.5">
            {(
              [
                ['dark', '深色'],
                ['light', '浅色'],
              ] as const
            ).map(([modeId, label]) => {
              const active = themeConfig.mode === modeId;
              return (
                <button
                  key={modeId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateTheme({ mode: modeId })}
                  className={`min-h-8 rounded px-4 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-accent text-accent-ink'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Accent Presets */}
        <div className="mt-4">
          <div className="mb-2 text-xs font-semibold text-ink">主题色</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {ACCENT_PRESETS.map((preset) => {
              const active = themeConfig.accent === preset.id;
              const palette = themeConfig.mode === 'dark' ? preset.dark : preset.light;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateTheme({ accent: preset.id })}
                  className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'border-accent bg-accent-soft'
                      : 'border-line bg-bg hover:border-line-strong'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 rounded-sm border border-black/15"
                      style={{ backgroundColor: palette.accent }}
                    />
                    <span className="text-xs font-semibold text-ink">{preset.name}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Hex Picker + Live Preview */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-bg p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="custom-accent-hex"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink"
            >
              <span>自定义色</span>
              <InfoTip text="自动适配深浅模式对比度" align="left" />
            </label>
            <input
              type="color"
              aria-label="选择自定义主题色"
              value={normalizeHex(customHexDraft, themeConfig.customHex)}
              onChange={(e) => applyCustomHex(e.target.value)}
              className="h-8 w-10 rounded border border-line bg-surface p-0.5"
            />
            <input
              id="custom-accent-hex"
              type="text"
              value={customHexDraft}
              onChange={(e) => setCustomHexDraft(e.target.value)}
              onBlur={() => {
                if (/^#?[0-9a-fA-F]{6}$/.test(customHexDraft.trim())) {
                  applyCustomHex(customHexDraft);
                }
              }}
              placeholder="#6EA0E8"
              className="h-8 w-24 rounded-md border border-line bg-surface px-2 font-mono-num text-xs text-ink"
            />
            <button
              type="button"
              onClick={() => applyCustomHex(customHexDraft)}
              className="min-h-8 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
            >
              应用
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-accent px-2.5 py-1 text-xs font-semibold text-accent-ink">
              主按钮
            </span>
            <span className="rounded bg-[var(--t1-bg)] px-2.5 py-1 text-xs font-bold text-[var(--t1-ink)]">
              夯
            </span>
            <span className="rounded bg-accent-soft px-2 py-1 font-mono-num text-[11px] font-semibold text-accent-soft-ink">
              {activeTokens.accent}
            </span>
          </div>
        </div>
      </section>

      {/* Account Profile & MCP Tokens */}
      {user ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={saveProfile}
            className="space-y-4 rounded-md border border-line bg-surface p-5 lg:col-span-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
              <div className="flex items-center gap-3">
                <Avatar
                  name={displayName || user.username}
                  hue={hue}
                  src={user.avatar_url}
                  size="lg"
                />
                <div>
                  <div className="flex items-center gap-2 text-base font-bold text-ink">
                    <span>{displayName || user.username}</span>
                    {user.is_founder ? (
                      <span className="rounded bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-ink">
                        创建者
                      </span>
                    ) : user.is_admin ? (
                      <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent-soft-ink">
                        管理员
                      </span>
                    ) : null}
                  </div>
                  <div className="font-mono-num text-xs text-ink-3">@{user.username}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => avatarInputRef.current?.click()}
                  className="min-h-8 rounded-md border border-line bg-bg px-2.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle disabled:opacity-50"
                >
                  {avatarBusy ? '上传中...' : '上传头像'}
                </button>
                {user.avatar_url && (
                  <button
                    type="button"
                    disabled={avatarBusy}
                    onClick={handleRemoveAvatar}
                    className="min-h-8 rounded-md border border-line bg-bg px-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
                  >
                    恢复默认
                  </button>
                )}
              </div>
            </div>
            <p className="-mt-2 text-[11px] text-ink-3">
              支持 PNG / JPG / WebP / GIF，最大 2 MB；未上传自定义头像时将使用下方头像色相。
            </p>
            {avatarErr && (
              <p role="alert" className="text-xs font-medium text-err-ink">
                {avatarErr}
              </p>
            )}

            <div>
              <label htmlFor="set-name" className="mb-1.5 block text-xs font-semibold text-ink">
                展示昵称
              </label>
              <input
                id="set-name"
                type="text"
                required
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink focus:border-line-strong focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="set-bio" className="mb-1.5 block text-xs font-semibold text-ink">
                个人简介
              </label>
              <textarea
                id="set-bio"
                rows={3}
                maxLength={280}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="block w-full rounded-md border border-line bg-subtle p-3 text-xs text-ink focus:border-line-strong focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="set-hue"
                className="mb-1.5 flex items-center justify-between text-xs font-semibold text-ink"
              >
                <span>头像色相</span>
                <span className="font-mono-num text-ink-3">{hue}°</span>
              </label>
              <input
                id="set-hue"
                type="range"
                min={0}
                max={359}
                value={hue}
                onChange={(e) => setHue(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            {profileMsg && <p className="text-xs font-semibold text-ok-ink">{profileMsg}</p>}

            <button
              type="submit"
              disabled={savingProfile}
              className="min-h-10 w-full rounded-md bg-accent text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-55"
            >
              {savingProfile ? '保存中...' : '保存资料'}
            </button>
          </form>

          <div className="space-y-6 lg:col-span-7">
            <PasswordSettings key={user.id} user={user} />
            {(authConfig.github_enabled || user.github_login) && (
              <section className="rounded-md border border-line bg-surface p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-bold text-ink">
                    <GitHubIcon className="h-4 w-4 text-ink-2" />
                    <span>GitHub 账号绑定</span>
                  </h2>
                  {user.github_login ? (
                    <a
                      href={`https://github.com/${encodeURIComponent(user.github_login)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded border border-ok-border bg-ok-bg px-2 py-0.5 font-mono-num text-xs font-semibold text-ok-ink hover:underline"
                    >
                      已绑定 @{user.github_login}
                    </a>
                  ) : (
                    <span className="text-xs text-ink-3">未绑定</span>
                  )}
                </div>

                <form onSubmit={handleGithubBinding} className="mt-3 flex flex-wrap gap-2">
                  <label htmlFor="gh-confirm-pw" className="sr-only">
                    当前站内密码
                  </label>
                  <input
                    id="gh-confirm-pw"
                    type="password"
                    required
                    value={githubPassword}
                    onChange={(e) => setGithubPassword(e.target.value)}
                    placeholder="输入当前站内密码以确认"
                    className="h-9 min-w-[200px] flex-1 rounded-md border border-line bg-subtle px-3 text-xs text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={githubBusy || !githubPassword}
                    className={`min-h-9 rounded-md border px-3.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      user.github_login
                        ? 'border-err-border bg-err-bg text-err-ink hover:opacity-90'
                        : 'border-line-strong bg-bg text-ink hover:bg-subtle'
                    }`}
                  >
                    {githubBusy
                      ? '处理中...'
                      : user.github_login
                        ? '解除绑定'
                        : '绑定 GitHub'}
                  </button>
                </form>

                {githubMsg && (
                  <p
                    role={githubMsg.kind === 'error' ? 'alert' : 'status'}
                    className={`mt-2 text-xs font-medium ${
                      githubMsg.kind === 'error' ? 'text-err-ink' : 'text-ok-ink'
                    }`}
                  >
                    {githubMsg.text}
                  </p>
                )}
              </section>
            )}

            <section className="rounded-md border border-line bg-surface p-5">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-ink">MCP Bearer 令牌</h2>
              <InfoTip
                text="请求头配置 Authorization: Bearer <令牌>，Agent 创建的实例将直接归属当前账号（有效期 90 天）"
                align="left"
              />
            </div>

            <form onSubmit={createToken} className="mt-4 flex flex-wrap gap-2">
              <label htmlFor="token-name" className="sr-only">
                令牌备注名称
              </label>
              <input
                id="token-name"
                type="text"
                required
                maxLength={60}
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder="令牌备注，例如：本地 Claude Code"
                className="h-10 min-w-[200px] flex-1 rounded-md border border-line bg-subtle px-3 text-xs text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
              />
              <button
                type="submit"
                disabled={tokenBusy || !tokenName.trim()}
                className="min-h-10 rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-50"
              >
                生成令牌
              </button>
            </form>

            {tokenErr && <p className="mt-2 text-xs font-medium text-err-ink">{tokenErr}</p>}

            {newToken && (
              <div className="mt-4 rounded-md border border-ok-border bg-ok-bg p-3.5">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-ok-ink">
                  <span>请立即复制保存（明文仅展示一次）</span>
                  <button
                    type="button"
                    onClick={copyNewToken}
                    className="min-h-8 rounded border border-line bg-surface px-2.5 text-xs font-semibold text-ink"
                  >
                    {copied ? '已复制' : '复制令牌'}
                  </button>
                </div>
                <code className="mt-2 block break-all font-mono-num text-xs font-semibold text-ink">
                  {newToken}
                </code>
              </div>
            )}

            <div className="mt-5">
              {tokens.length === 0 ? (
                <p className="rounded-md border border-dashed border-line bg-bg py-6 text-center text-xs text-ink-3">
                  暂无已创建的 MCP 令牌。
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {tokens.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                      <div>
                        <div className="font-semibold text-ink">{t.name}</div>
                        <div className="font-mono-num text-[11px] text-ink-3">
                          过期时间：{new Date(t.expires_at).toLocaleDateString('zh-CN')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => revokeToken(t.id)}
                        disabled={tokenBusy}
                        className="min-h-9 rounded-md border border-err-border bg-err-bg px-3 font-semibold text-err-ink transition-colors hover:opacity-90"
                      >
                        撤销
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            </section>
          </div>
        </div>
      ) : (
        <section className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-md border border-line bg-surface px-5 py-4">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-ink">账号资料与 MCP 令牌</h2>
            <InfoTip text="登录后可自定义昵称、绑定游客记录并生成 90 天 MCP 令牌" align="left" />
          </div>
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="min-h-9 rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            登录 / 注册
          </button>
        </section>
      )}
    </main>
  );
}
