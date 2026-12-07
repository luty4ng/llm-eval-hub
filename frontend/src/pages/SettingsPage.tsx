import { useEffect, useState, type FormEvent } from 'react';
import { api, type McpTokenInfo, type UserPublic } from '../api';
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
  themeConfig: ThemeConfig;
  onUpdateTheme: (patch: Partial<ThemeConfig>) => void;
  onNavigate: (path: string) => void;
  onUserUpdated: (user: UserPublic) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

export function SettingsPage({
  user,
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
      <p className="mt-1 text-xs text-ink-3">
        管理界面深浅模式、自定义强调主题色{user ? '，以及账号资料与 MCP Bearer 令牌' : ''}。
      </p>

      {/* Appearance & Accent Settings (Available for both Guests and Logged-in Users) */}
      <section
        aria-labelledby="appearance-heading"
        className="mt-5 rounded-md border border-line bg-surface p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <h2 id="appearance-heading" className="text-base font-bold text-ink">
              界面外观与主题色
            </h2>
            <p className="mt-1 text-xs text-ink-3">
              深色与浅色共享同一套低噪中性灰底色，仅「夯」档位、主按钮与选中态使用你指定的主题强调色，设置立即生效并保存在本地浏览器。
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateTheme(DEFAULT_THEME)}
            className="min-h-9 shrink-0 rounded-md border border-line bg-subtle px-3 text-xs font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
          >
            恢复默认
          </button>
        </div>

        {/* Light / Dark Mode Switch */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-ink">明暗模式</div>
            <div className="mt-0.5 text-xs text-ink-3">
              也可随时通过页面顶部导航栏一键切换。
            </div>
          </div>
          <div className="inline-flex rounded-md border border-line bg-subtle p-0.5">
            {(
              [
                ['dark', '哑光深色'],
                ['light', '极简浅色'],
              ] as const
            ).map(([modeId, label]) => {
              const active = themeConfig.mode === modeId;
              return (
                <button
                  key={modeId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateTheme({ mode: modeId })}
                  className={`min-h-9 rounded px-4 text-xs font-semibold transition-colors ${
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
        <div className="mt-5">
          <div className="mb-2.5 text-xs font-semibold text-ink">主题强调色预设</div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {ACCENT_PRESETS.map((preset) => {
              const active = themeConfig.accent === preset.id;
              const palette = themeConfig.mode === 'dark' ? preset.dark : preset.light;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateTheme({ accent: preset.id })}
                  className={`flex flex-col items-start rounded-md border p-3 text-left transition-colors ${
                    active
                      ? 'border-accent bg-accent-soft'
                      : 'border-line bg-bg hover:border-line-strong'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-4 w-4 rounded-sm border border-black/15"
                        style={{ backgroundColor: palette.accent }}
                      />
                      <span className="text-xs font-semibold text-ink">{preset.name}</span>
                    </span>
                    {active && (
                      <span className="font-mono-num text-[10px] font-bold text-accent-soft-ink">
                        已选
                      </span>
                    )}
                  </div>
                  <span className="mt-1.5 text-[11px] leading-4 text-ink-3">{preset.desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Hex Picker + Live Preview */}
        <div className="mt-4 grid gap-4 rounded-md border border-line bg-bg p-3.5 sm:grid-cols-12 sm:items-center">
          <div className="sm:col-span-7">
            <label htmlFor="custom-accent-hex" className="block text-xs font-semibold text-ink">
              自定义主题色（自动适配深浅色 WCAG 对比度）
            </label>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="color"
                aria-label="选择自定义主题色"
                value={normalizeHex(customHexDraft, themeConfig.customHex)}
                onChange={(e) => applyCustomHex(e.target.value)}
                className="h-9 w-11 rounded border border-line bg-surface p-0.5"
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
                placeholder="#D49B42"
                className="h-9 w-28 rounded-md border border-line bg-surface px-2.5 font-mono-num text-xs text-ink"
              />
              <button
                type="button"
                onClick={() => applyCustomHex(customHexDraft)}
                className="min-h-9 rounded-md border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
              >
                应用自定义色
              </button>
            </div>
          </div>

          <div className="sm:col-span-5">
            <div className="text-[11px] text-ink-3">实时生效预览</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="rounded bg-accent px-2.5 py-1 text-xs font-semibold text-accent-ink">
                主按钮
              </span>
              <span className="rounded bg-[var(--t1-bg)] px-2.5 py-1 text-xs font-bold text-[var(--t1-ink)]">
                夯 · 断层领先
              </span>
              <span className="rounded bg-accent-soft px-2 py-1 font-mono-num text-[11px] font-semibold text-accent-soft-ink">
                {activeTokens.accent}
              </span>
            </div>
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
            <div className="flex items-center gap-3 border-b border-line pb-4">
              <Avatar name={displayName || user.username} hue={hue} size="lg" />
              <div>
                <div className="text-base font-bold text-ink">{displayName || user.username}</div>
                <div className="font-mono-num text-xs text-ink-3">@{user.username}</div>
              </div>
            </div>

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

          <section className="rounded-md border border-line bg-surface p-5 lg:col-span-7">
            <h2 className="text-base font-bold text-ink">个人 MCP Bearer 令牌</h2>
            <p className="mt-1 text-xs leading-5 text-ink-2">
              在 MCP 客户端请求头中配置{' '}
              <code className="font-mono-num font-semibold text-ink">
                Authorization: Bearer &lt;令牌&gt;
              </code>
              ，Agent 创建的实例将直接归属到当前账号名下（有效期 90 天）。
            </p>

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
      ) : (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-md border border-line bg-surface p-5">
          <div>
            <h2 className="text-sm font-bold text-ink">账号资料与 MCP 个人令牌</h2>
            <p className="mt-1 text-xs text-ink-3">
              当前处于游客模式。登录后可自定义头像昵称、绑定游客期间创建的评测记录，并生成 90 天 MCP 令牌。
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="min-h-10 rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            登录 / 注册
          </button>
        </section>
      )}
    </main>
  );
}
