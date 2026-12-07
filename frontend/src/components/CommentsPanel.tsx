import { useEffect, useState, type FormEvent } from 'react';
import {
  api,
  formatRelativeTime,
  type CommentItem,
  type GuestPublic,
  type InstanceItem,
  type UserPublic,
} from '../api';
import { getTierMeta, STANCE_META, type CommentStance } from '../tiers';
import { Avatar } from './Navbar';

interface CommentsPanelProps {
  topicSlug: string;
  instances: InstanceItem[];
  lockedInstance?: InstanceItem | null;
  selectedTargetInstance?: InstanceItem | null;
  onClearTargetInstance?: () => void;
  user: UserPublic | null;
  guest: GuestPublic | null;
  refreshKey: number;
  onCommentChanged?: () => void;
  onOpenInstance?: (id: string) => void;
}

export function CommentsPanel({
  topicSlug,
  instances,
  lockedInstance = null,
  selectedTargetInstance = null,
  onClearTargetInstance,
  user,
  guest,
  refreshKey,
  onCommentChanged,
  onOpenInstance,
}: CommentsPanelProps) {
  const [scope, setScope] = useState<'all' | 'tier' | 'topic'>('all');
  const [comments, setComments] = useState<CommentItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string>(lockedInstance?.id ?? selectedTargetInstance?.id ?? '');
  const [stance, setStance] = useState<CommentStance>(
    lockedInstance || selectedTargetInstance ? 'agree' : 'neutral',
  );
  const [body, setBody] = useState('');
  const [guestNick, setGuestNick] = useState(guest?.nickname ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (lockedInstance) {
      setTargetId(lockedInstance.id);
      setStance('agree');
    } else if (selectedTargetInstance) {
      setTargetId(selectedTargetInstance.id);
      setStance('agree');
    }
  }, [lockedInstance, selectedTargetInstance]);

  useEffect(() => {
    if (guest?.nickname && !guestNick) {
      setGuestNick(guest.nickname);
    }
  }, [guest?.nickname, guestNick]);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    api
      .listComments(
        topicSlug,
        lockedInstance ? { instance_id: lockedInstance.id } : { scope },
      )
      .then((list) => {
        if (!cancelled) setComments(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setComments([]);
          setLoadError(err instanceof Error ? err.message : '加载评论失败');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [topicSlug, lockedInstance, scope, refreshKey]);

  const activeTarget =
    lockedInstance ?? instances.find((i) => i.id === targetId) ?? null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createComment(topicSlug, {
        instance_id: activeTarget?.id,
        stance: activeTarget ? stance : 'neutral',
        body: trimmed,
        guest_nickname: !user && guestNick.trim() ? guestNick.trim() : undefined,
      });
      setComments((prev) => [created, ...(prev ?? [])]);
      setBody('');
      onCommentChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : '发表评论失败');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      await api.deleteComment(id);
      setComments((prev) => prev?.filter((c) => c.id !== id) ?? null);
      onCommentChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除评论失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      id="comments-section"
      aria-labelledby="comments-heading"
      className="rounded-md border border-line bg-surface p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3.5">
        <div>
          <h2 id="comments-heading" className="text-base font-bold text-ink">
            {lockedInstance ? '针对该分级结果的点评' : '分级点评与主题讨论区'}
          </h2>
          {comments && (
            <p className="mt-0.5 font-mono-num text-xs text-ink-3">共 {comments.length} 条记录</p>
          )}
        </div>

        {!lockedInstance && (
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-line bg-bg p-0.5">
            {(
              [
                ['all', '全部'],
                ['tier', '分级点评'],
                ['topic', '主题讨论'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={scope === id}
                onClick={() => setScope(id)}
                className={`min-h-8 rounded px-3 text-xs font-medium transition-colors ${
                  scope === id
                    ? 'bg-accent-soft font-semibold text-accent-soft-ink'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Composer */}
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        {!lockedInstance && instances.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="comment-target-select" className="text-xs font-semibold text-ink-2">
              点评对象：
            </label>
            <select
              id="comment-target-select"
              value={targetId}
              onChange={(e) => {
                const next = e.target.value;
                setTargetId(next);
                setStance(next ? 'agree' : 'neutral');
                if (!next) onClearTargetInstance?.();
              }}
              className="h-9 max-w-full rounded-md border border-line bg-subtle px-2.5 text-xs font-medium text-ink focus:border-line-strong focus:outline-none"
            >
              <option value="">主题综合评论区</option>
              {instances.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  [{getTierMeta(inst.tier).label}] {inst.llm_model} @ {inst.harness}
                </option>
              ))}
            </select>
            {activeTarget && (
              <button
                type="button"
                onClick={() => {
                  setTargetId('');
                  setStance('neutral');
                  onClearTargetInstance?.();
                }}
                className="min-h-8 rounded-md border border-line bg-bg px-2.5 text-xs font-medium text-ink-2 hover:border-line-strong hover:text-ink"
              >
                切回综合区
              </button>
            )}
          </div>
        )}

        {activeTarget && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-bg px-3 py-2.5">
            <span
              className={`rounded border px-2 py-0.5 text-xs font-semibold ${getTierMeta(activeTarget.tier).pillClass}`}
            >
              当前分级：{getTierMeta(activeTarget.tier).label}
            </span>
            <span className="text-xs font-semibold text-ink">
              {activeTarget.llm_model} @ {activeTarget.harness}
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              {(['agree', 'overrated', 'underrated', 'neutral'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={stance === s}
                  onClick={() => setStance(s)}
                  className={`min-h-8 rounded border px-2.5 text-xs font-semibold transition-colors ${
                    stance === s
                      ? STANCE_META[s].activeClass
                      : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                  }`}
                >
                  {STANCE_META[s].label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <label htmlFor="comment-textarea" className="sr-only">
            评论内容
          </label>
          <textarea
            id="comment-textarea"
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              activeTarget
                ? `点评 ${activeTarget.llm_model} (${getTierMeta(activeTarget.tier).label})...`
                : '发表评论...'
            }
            className="block w-full resize-y rounded-md border border-line bg-subtle px-3 py-2.5 text-sm leading-6 text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {!user ? (
            <div className="flex items-center gap-2">
              <label htmlFor="comment-guest-nick" className="text-xs font-medium text-ink-3">
                游客署名：
              </label>
              <input
                id="comment-guest-nick"
                type="text"
                maxLength={32}
                value={guestNick}
                onChange={(e) => setGuestNick(e.target.value)}
                placeholder="选填昵称"
                className="h-9 w-40 rounded-md border border-line bg-subtle px-2.5 text-xs text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
              />
            </div>
          ) : (
            <span className="text-xs text-ink-3">
              当前身份：<strong className="text-ink">{user.display_name}</strong>
            </span>
          )}

          <button
            type="submit"
            disabled={busy || body.trim().length === 0}
            className="min-h-10 rounded-md bg-accent px-5 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-50"
          >
            {busy ? '正在提交...' : activeTarget ? '发表分级点评' : '发表评论'}
          </button>
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-err-ink">
            {error}
          </p>
        )}
      </form>

      {/* Comment List */}
      <div className="mt-5">
        {loadError ? (
          <p
            role="alert"
            className="rounded-md border border-err-border bg-err-bg p-3 text-xs text-err-ink"
          >
            {loadError}
          </p>
        ) : comments === null ? (
          <p role="status" className="py-6 text-sm text-ink-3">
            正在读取讨论记录...
          </p>
        ) : comments.length === 0 ? (
          <p className="rounded-md border border-dashed border-line bg-bg py-6 text-center text-xs text-ink-3">
            暂无评论
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {comments.map((c) => {
              const tierMeta = c.target_tier ? getTierMeta(c.target_tier) : null;
              return (
                <li key={c.id} className="py-4 first:pt-2 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Avatar
                      name={c.author.name}
                      hue={c.author.avatar_hue}
                      src={c.author.avatar_url}
                      size="xs"
                    />
                    <span className="text-sm font-semibold text-ink">{c.author.name}</span>
                    {c.author.is_founder ? (
                      <span className="rounded bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-ink">
                        创建者
                      </span>
                    ) : c.author.is_admin ? (
                      <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent-soft-ink">
                        管理员
                      </span>
                    ) : null}
                    {c.author.is_guest && (
                      <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] font-medium text-ink-3">
                        游客
                      </span>
                    )}

                    {c.instance_label && tierMeta && (
                      <button
                        type="button"
                        onClick={() => c.instance_id && onOpenInstance?.(c.instance_id)}
                        className={`inline-flex min-h-6 items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-semibold transition-opacity hover:opacity-85 ${tierMeta.pillClass}`}
                      >
                        <span>评 @{tierMeta.label}</span>
                        <span>{c.instance_label}</span>
                      </button>
                    )}

                    {c.stance !== 'neutral' && (
                      <span
                        className={`rounded border px-2 py-0.5 text-xs font-semibold ${STANCE_META[c.stance].badgeClass}`}
                      >
                        {STANCE_META[c.stance].label}
                      </span>
                    )}

                    <time dateTime={c.created_at} className="font-mono-num text-xs text-ink-3">
                      {formatRelativeTime(c.created_at)}
                    </time>

                    {c.can_delete && (
                      <button
                        type="button"
                        onClick={() => handleDelete(c.id)}
                        disabled={busy}
                        className="ml-auto min-h-7 rounded border border-transparent px-2 text-xs font-medium text-ink-3 hover:border-err-border hover:text-err-ink"
                      >
                        删除
                      </button>
                    )}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap pl-8 text-sm leading-6 text-ink-2">
                    {c.body}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
