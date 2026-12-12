import { useEffect, useRef, useState } from 'react';
import type { GuestPublic, UserPublic } from '../api';
import type { ThemeMode } from '../theme';

interface NavbarProps {
  user: UserPublic | null;
  guest: GuestPublic | null;
  activeView: 'topics' | 'models' | 'dashboard' | 'other';
  themeMode: ThemeMode;
  onToggleThemeMode: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNavigate: (path: string) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenCreateTopic: () => void;
  onOpenMcpGuide: () => void;
  onLogout: () => void;
}

/** Custom emblem centered on the character "夯" with subtle top tier bar */
export function BrandSeal({ className = 'size-9' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`${className} relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-accent/60 bg-accent-soft text-accent-soft-ink`}
    >
      <span className="absolute inset-x-0 top-0 h-[3px] bg-accent" />
      <span className="mt-[1px] font-display text-[17px] font-extrabold leading-none tracking-tight">
        夯
      </span>
    </span>
  );
}

export function Avatar({
  name,
  hue,
  src,
  size = 'sm',
}: {
  name: string;
  hue: number;
  src?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const sizeCls =
    size === 'xs'
      ? 'h-6 w-6 text-[11px]'
      : size === 'sm'
        ? 'h-8 w-8 text-xs'
        : size === 'md'
          ? 'h-9 w-9 text-sm'
          : 'h-14 w-14 text-lg';

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeCls} shrink-0 rounded-md border border-line object-cover`}
      />
    );
  }

  const letter = (Array.from(name.trim())[0] || '?').toUpperCase();
  const safeHue = ((hue % 360) + 360) % 360;
  return (
    <span
      aria-hidden="true"
      className={`${sizeCls} inline-flex shrink-0 items-center justify-center rounded-md font-semibold text-white`}
      style={{
        backgroundColor: `hsl(${safeHue}, 36%, 36%)`,
      }}
    >
      {letter}
    </span>
  );
}

function ThemeModeIcon({ mode }: { mode: ThemeMode }) {
  if (mode === 'dark') {
    return (
      <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" className="h-4 w-4">
        <circle cx="9" cy="9" r="3.6" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M9 1.8V3.4M9 14.6V16.2M1.8 9H3.4M14.6 9H16.2M3.9 3.9L5.05 5.05M12.95 12.95L14.1 14.1M14.1 3.9L12.95 5.05M5.05 12.95L3.9 14.1"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" className="h-4 w-4">
      <path
        d="M14.2 11.4A5.7 5.7 0 0 1 6.6 3.8a5.8 5.8 0 1 0 7.6 7.6Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Navbar({
  user,
  guest,
  activeView,
  themeMode,
  onToggleThemeMode,
  searchQuery,
  onSearchChange,
  onNavigate,
  onOpenAuth,
  onOpenCreateTopic,
  onOpenMcpGuide,
  onLogout,
}: NavbarProps) {
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const menuItem =
    'flex min-h-9 w-full items-center justify-between rounded px-3 text-left text-xs font-medium text-ink transition-colors hover:bg-subtle';

  function closeMenu() {
    if (accountMenu.current) accountMenu.current.open = false;
  }

  function goAccount(path: string) {
    closeMenu();
    setMobileMenuOpen(false);
    onNavigate(path);
  }

  const guestTotal = guest ? guest.topic_count + guest.instance_count + guest.comment_count : 0;
  const nextModeLabel = themeMode === 'dark' ? '浅色' : '深色';

  return (
    <header className="top-0 z-40 border-b border-line bg-surface [@media(min-width:48rem)_and_(min-height:32rem)]:sticky">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:h-[58px] lg:py-0">
        {/* Left: "夯" Emblem + Tagline + View Switch */}
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            aria-label="从夯到拉，大模型测评 首页"
            onClick={() => {
              setMobileMenuOpen(false);
              onNavigate('/');
            }}
            className="flex min-h-10 items-center gap-2.5 rounded-md pr-1 text-left transition-opacity hover:opacity-85"
          >
            <BrandSeal className="size-8" />
            <span className="hidden text-sm font-bold tracking-tight text-ink sm:inline">
              从夯到拉，大模型测评
            </span>
          </button>

          <div
            role="group"
            aria-label="视图切换"
            className="inline-flex rounded-md border border-line bg-bg p-0.5"
          >
            <button
              type="button"
              aria-pressed={activeView === 'topics'}
              onClick={() => {
                setMobileMenuOpen(false);
                onNavigate('/');
              }}
              className={`min-h-8 rounded px-2.5 text-xs font-semibold transition-colors sm:px-3 ${
                activeView === 'topics'
                  ? 'bg-accent-soft text-accent-soft-ink'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              主题视图
            </button>
            <button
              type="button"
              aria-pressed={activeView === 'models'}
              onClick={() => {
                setMobileMenuOpen(false);
                onNavigate('/models');
              }}
              className={`min-h-8 rounded px-2.5 text-xs font-semibold transition-colors sm:px-3 ${
                activeView === 'models'
                  ? 'bg-accent-soft text-accent-soft-ink'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              模型视图
            </button>
            {user && (
              <button type="button" aria-pressed={activeView === 'dashboard'} onClick={() => goAccount('/dashboard')}
                className={`hidden min-h-8 rounded px-3 text-xs font-semibold transition-colors xl:inline-flex xl:items-center ${activeView === 'dashboard'
                  ? 'bg-accent-soft text-accent-soft-ink' : 'text-ink-2 hover:text-ink'}`}>
                评测看板
              </button>
            )}
          </div>
        </div>

        {/* Center Search */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
          }}
          role="search"
          className="hidden max-w-sm flex-1 md:block"
        >
          <label htmlFor="desktop-search" className="sr-only">
            {activeView === 'models' ? '搜索模型或任务' : '搜索评测主题'}
          </label>
          <div className="relative">
            <svg
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
            >
              <circle cx="7" cy="7" r="4.8" stroke="currentColor" strokeWidth="1.5" />
              <path d="M10.8 10.8L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <input
              id="desktop-search"
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={activeView === 'models' ? '搜索模型、Harness 或任务' : '搜索评测主题或提示词'}
              className="h-9 w-full rounded-md border border-line bg-subtle pl-8 pr-3 text-xs text-ink placeholder:text-ink-3 transition-colors focus:border-line-strong focus:outline-none"
            />
          </div>
        </form>

        {/* Desktop Right Actions */}
        <nav aria-label="主导航" className="hidden shrink-0 items-center gap-2 md:flex">
          <button
            type="button"
            onClick={onOpenMcpGuide}
            className="inline-flex h-9 items-center rounded-md border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
          >
            MCP
          </button>

          <button
            type="button"
            onClick={onOpenCreateTopic}
            className="inline-flex h-9 items-center rounded-md bg-accent px-3.5 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            新建主题
          </button>

          {/* Theme Mode Icon Button (left of Avatar) */}
          <button
            type="button"
            onClick={onToggleThemeMode}
            aria-label={`切换到${nextModeLabel}模式`}
            title={`切换到${nextModeLabel}模式`}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-surface text-ink-2 transition-colors hover:border-line-strong hover:bg-subtle hover:text-ink"
          >
            <ThemeModeIcon mode={themeMode} />
          </button>

          {user ? (
            <details
              ref={accountMenu}
              className="relative"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.currentTarget.open = false;
                  e.currentTarget.querySelector('summary')?.focus();
                }
              }}
            >
              <summary
                aria-label="账号菜单"
                title={user.display_name}
                className="flex h-9 w-9 list-none items-center justify-center rounded-md border border-line bg-surface transition-colors hover:border-line-strong [&::-webkit-details-marker]:hidden"
              >
                <Avatar name={user.display_name} hue={user.avatar_hue} src={user.avatar_url} size="sm" />
              </summary>
              <div className="absolute right-0 top-full mt-1.5 w-40 rounded-md border border-line-strong bg-surface p-1 shadow-lg">
                {user.is_admin && (
                  <button type="button" className={menuItem} onClick={() => goAccount('/admin')}>
                    <span>管理员配置</span>
                  </button>
                )}
                <button type="button" className={menuItem} onClick={() => goAccount('/settings')}>
                  <span>个人配置</span>
                </button>
                <button type="button" className={menuItem} onClick={() => goAccount('/dashboard')}>
                  <span>评测看板</span>
                </button>
                <div className="my-1 border-t border-line" />
                <button
                  type="button"
                  className={menuItem}
                  onClick={() => {
                    closeMenu();
                    onLogout();
                  }}
                >
                  <span>退出登录</span>
                </button>
              </div>
            </details>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigate('/settings')}
                className="inline-flex h-9 items-center rounded-md border border-line bg-surface px-3 text-xs font-medium text-ink-2 transition-colors hover:border-line-strong hover:bg-subtle hover:text-ink"
              >
                个人配置
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth(guestTotal > 0 ? 'register' : 'login')}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong bg-subtle px-3 text-xs font-semibold text-ink transition-colors hover:bg-surface-hover"
              >
                {guestTotal > 0 ? (
                  <>
                    <span>绑定记录</span>
                    <span className="rounded bg-accent px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-accent-ink">
                      {guestTotal}
                    </span>
                  </>
                ) : (
                  <span>登录</span>
                )}
              </button>
            </>
          )}
        </nav>

        {/* Mobile Controls */}
        <div className="flex items-center gap-1.5 md:hidden">
          <button
            type="button"
            onClick={onToggleThemeMode}
            aria-label={`切换到${nextModeLabel}模式`}
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md border border-line bg-surface text-ink"
          >
            <ThemeModeIcon mode={themeMode} />
          </button>
          <button
            type="button"
            onClick={onOpenCreateTopic}
            className="inline-flex min-h-10 items-center rounded-md bg-accent px-2.5 text-xs font-semibold text-accent-ink"
          >
            新建
          </button>
          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="inline-flex min-h-10 items-center rounded-md border border-line bg-surface px-2.5 text-xs font-semibold text-ink"
          >
            {mobileMenuOpen ? '关闭' : '菜单'}
          </button>
        </div>
      </div>

      {/* Dedicated Mobile Reflow Drawer */}
      {mobileMenuOpen && (
        <div id="mobile-nav-drawer" className="border-t border-line bg-bg px-4 py-3 md:hidden">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setMobileMenuOpen(false);
            }}
            role="search"
            className="mb-3"
          >
            <input
              id="mobile-search"
              type="search"
              aria-label="搜索"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={activeView === 'models' ? '搜索模型、Harness 或任务' : '搜索评测主题或提示词'}
              className="h-10 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink placeholder:text-ink-3"
            />
          </form>

          <div className="grid gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenMcpGuide();
              }}
              className="flex min-h-10 w-full items-center justify-between rounded-md border border-line bg-surface px-3.5 text-sm font-medium text-ink"
            >
              <span>MCP</span>
              <span className="font-mono-num text-xs text-ink-3">/mcp</span>
            </button>

            <button
              type="button"
              onClick={() => goAccount('/settings')}
              className="flex min-h-10 w-full items-center justify-between rounded-md border border-line bg-surface px-3.5 text-sm font-medium text-ink"
            >
              <span>个人配置</span>
            </button>

            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => goAccount('/dashboard')}
                  className="flex min-h-10 w-full items-center justify-between rounded-md border border-line bg-surface px-3.5 text-sm font-medium text-ink"
                >
                  评测看板
                </button>
                {user.is_admin && (
                  <button
                    type="button"
                    onClick={() => goAccount('/admin')}
                    className="flex min-h-10 w-full items-center justify-between rounded-md border border-line bg-surface px-3.5 text-sm font-medium text-ink"
                  >
                    <span>管理员配置</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onLogout();
                  }}
                  className="flex min-h-10 w-full items-center justify-center rounded-md border border-line-strong bg-subtle px-3.5 text-sm font-semibold text-ink"
                >
                  退出登录
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth(guestTotal > 0 ? 'register' : 'login');
                }}
                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-md bg-accent px-3.5 text-sm font-semibold text-accent-ink"
              >
                <span>{guestTotal > 0 ? `绑定游客记录 (${guestTotal})` : '登录'}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
