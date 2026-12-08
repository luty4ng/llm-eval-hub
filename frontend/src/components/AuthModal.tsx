import { useEffect, useRef, useState } from 'react';
import { api, type GuestPublic, type MeResp, type PublicAuthConfig } from '../api';
import { InfoTip } from './InfoTip';
import { BrandSeal } from './Navbar';

interface AuthModalProps {
  initialMode: 'login' | 'register';
  authConfig: PublicAuthConfig;
  guest: GuestPublic | null;
  onClose: () => void;
  onSuccess: (res: MeResp) => void;
}

export function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

export function AuthModal({ initialMode, authConfig, guest, onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const guestTotal = guest ? guest.topic_count + guest.instance_count + guest.comment_count : 0;

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    inputRef.current?.focus();
    return () => dialog?.close();
  }, []);

  function dismiss() {
    dialogRef.current?.close();
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const resp =
        mode === 'register'
          ? await api.register({
              username,
              display_name: displayName.trim() || undefined,
              password,
            })
          : await api.login({ username, password });
      onSuccess(resp);
      dismiss();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请检查输入后重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="auth-modal-title"
      className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-md border border-line-strong bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) dismiss();
      }}
      onMouseDown={(e) => {
        if (!busy && e.target === e.currentTarget) dismiss();
      }}
    >
      <div className="relative p-5 sm:p-6">
        <button
          type="button"
          onClick={dismiss}
          disabled={busy}
          aria-label="关闭登录窗口"
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-bg text-sm font-bold text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
        >
          ×
        </button>

        <div className="mb-5 flex items-center gap-2.5 pr-12">
          <BrandSeal className="size-7" />
          <h2 id="auth-modal-title" className="text-base font-bold text-ink">
            {mode === 'login' ? '登录账号' : '注册账号'}
          </h2>
          <InfoTip text="登录或注册后将自动绑定此前游客身份下创建的全部记录" align="left" />
        </div>

        {guest && guestTotal > 0 && (
          <div className="mb-4 rounded-md border border-warn-border bg-warn-bg px-3.5 py-2.5 text-xs leading-5 text-warn-ink">
            当前游客 <strong className="text-ink">{guest.nickname}</strong> 名下共有{' '}
            <span className="font-mono-num font-bold text-ink">{guestTotal}</span> 条未绑定记录（
            {guest.topic_count} 主题 / {guest.instance_count} 实例 / {guest.comment_count}{' '}
            评论），完成下方操作后将自动迁移到该账号。
          </div>
        )}

        {authConfig.github_enabled && (
          <div className="mb-5">
            <a
              href="/api/auth/github/start"
              className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-md border border-line-strong bg-bg px-4 text-xs font-semibold text-ink transition-colors hover:border-accent hover:bg-subtle"
            >
              <GitHubIcon className="h-4 w-4" />
              <span>
                {authConfig.github_allow_registration
                  ? '使用 GitHub 快速登录 / 注册'
                  : '使用已绑定的 GitHub 登录'}
              </span>
            </a>
            {authConfig.github_allowed_org && (
              <p className="mt-1.5 text-center text-[11px] text-ink-3">
                限 GitHub 组织 @{authConfig.github_allowed_org} 成员使用
              </p>
            )}
            <div className="mt-4 flex items-center gap-3 text-[11px] text-ink-3">
              <span className="h-px flex-1 bg-line" />
              <span>或使用站内账号密码</span>
              <span className="h-px flex-1 bg-line" />
            </div>
          </div>
        )}

        <div className="mb-5 grid grid-cols-2 rounded-md border border-line bg-bg p-0.5">
          {(['login', 'register'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              disabled={busy}
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={`min-h-10 rounded text-xs font-semibold transition-colors ${
                mode === m
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              {m === 'login' ? '账号登录' : '注册账号'}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="auth-username" className="mb-1.5 block text-xs font-semibold text-ink">
              用户名
            </label>
            <input
              ref={inputRef}
              id="auth-username"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="3-24 位小写字母、数字或下划线"
              className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label htmlFor="auth-display" className="mb-1.5 block text-xs font-semibold text-ink">
                展示昵称（选填）
              </label>
              <input
                id="auth-display"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={guest ? `留空则沿用 ${guest.nickname}` : '留空则默认使用用户名'}
                className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-password" className="mb-1.5 block text-xs font-semibold text-ink">
              密码
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 6 位字符"
              className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-md border border-err-border bg-err-bg px-3 py-2 text-xs font-medium text-err-ink"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="min-h-10 w-full rounded-md bg-accent text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-55"
          >
            {busy ? '正在提交...' : mode === 'login' ? '登录账号' : '创建账号并绑定记录'}
          </button>
        </form>
      </div>
    </dialog>
  );
}
