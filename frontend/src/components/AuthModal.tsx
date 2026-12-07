import { useEffect, useRef, useState } from 'react';
import { api, type GuestPublic, type MeResp } from '../api';
import { BrandSeal } from './Navbar';

interface AuthModalProps {
  initialMode: 'login' | 'register';
  guest: GuestPublic | null;
  onClose: () => void;
  onSuccess: (res: MeResp) => void;
}

export function AuthModal({ initialMode, guest, onClose, onSuccess }: AuthModalProps) {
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

  function fillDemoAdmin() {
    setMode('login');
    setUsername('admin');
    setPassword('admin123');
    setError(null);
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

        <div className="mb-5 flex items-center gap-3 pr-12">
          <BrandSeal className="size-8" />
          <div>
            <h2 id="auth-modal-title" className="text-base font-bold text-ink">
              {mode === 'login' ? '登录实测账号' : '注册并绑定游客记录'}
            </h2>
            <p className="text-xs text-ink-3">
              游客可直接建题、跑实例和点评，登录或注册后自动归档到个人名下。
            </p>
          </div>
        </div>

        {guest && guestTotal > 0 && (
          <div className="mb-4 rounded-md border border-warn-border bg-warn-bg px-3.5 py-2.5 text-xs leading-5 text-warn-ink">
            当前游客 <strong className="text-ink">{guest.nickname}</strong> 名下共有{' '}
            <span className="font-mono-num font-bold text-ink">{guestTotal}</span> 条未绑定记录（
            {guest.topic_count} 主题 / {guest.instance_count} 实例 / {guest.comment_count}{' '}
            评论），完成下方操作后将自动迁移到该账号。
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

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3.5 text-xs text-ink-3">
          <span>需要管理员权限拖拽调整分级？</span>
          <button
            type="button"
            onClick={fillDemoAdmin}
            className="font-semibold text-accent-soft-ink hover:underline"
          >
            填入本地管理员 (admin)
          </button>
        </div>
      </div>
    </dialog>
  );
}
