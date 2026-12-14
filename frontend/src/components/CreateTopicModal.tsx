import { useEffect, useRef, useState } from 'react';
import { api, type GuestPublic, type TopicDetail, type UserPublic } from '../api';
import { DEFAULT_TOPIC_CATEGORY, TOPIC_CATEGORIES, type TopicCategory } from '../categories';
import { InfoTip } from './InfoTip';

interface CreateTopicModalProps {
  user: UserPublic | null;
  guest: GuestPublic | null;
  onClose: () => void;
  onCreated: (topic: TopicDetail) => void;
}

export function CreateTopicModal({ user, guest, onClose, onCreated }: CreateTopicModalProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TopicCategory>(DEFAULT_TOPIC_CATEGORY);
  const [prompt, setPrompt] = useState('');
  const [guestNickname, setGuestNickname] = useState(guest?.nickname ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialogRef.current;
    d?.showModal();
    return () => d?.close();
  }, []);

  function dismiss() {
    dialogRef.current?.close();
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const topic = await api.createTopic({
        title: title.trim(),
        category,
        prompt: prompt.trim(),
        guest_nickname: !user && guestNickname.trim() ? guestNickname.trim() : undefined,
      });
      onCreated(topic);
      dismiss();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建主题失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="create-topic-title"
      className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-md border border-line-strong bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) dismiss();
      }}
      onMouseDown={(e) => {
        if (!busy && e.target === e.currentTarget) dismiss();
      }}
    >
      <form onSubmit={handleSubmit} className="relative p-5 sm:p-6">
        <button
          type="button"
          onClick={dismiss}
          disabled={busy}
          aria-label="关闭新建主题窗口"
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-bg text-sm font-bold text-ink-2 hover:border-line-strong hover:text-ink"
        >
          ×
        </button>

        <h2 id="create-topic-title" className="pr-12 text-lg font-bold text-ink">
          新建评测主题
        </h2>

        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor="topic-title" className="mb-1.5 block text-xs font-semibold text-ink">
              主题标题 *
            </label>
            <input
              id="topic-title"
              type="text"
              required
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：单文件物理弹珠台游戏与音效合成"
              className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="topic-category" className="mb-1.5 block text-xs font-semibold text-ink">
              分类
            </label>
            <select
              id="topic-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as TopicCategory)}
              className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink focus:border-line-strong focus:outline-none"
            >
              {TOPIC_CATEGORIES.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="topic-prompt"
              className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-ink"
            >
              <span>Prompt *</span>
              <InfoTip text="无需手写验收项，Agent 通过 MCP 拉取目标后将自动制定并自检" align="left" />
            </label>
            <textarea
              id="topic-prompt"
              required
              rows={8}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="输入发给 Agent / LLM 的评测目标与提示词"
              className="block w-full resize-y rounded-md border border-line bg-subtle p-3 font-mono-num text-xs leading-6 text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
            />
          </div>

          {!user && (
            <div>
              <label
                htmlFor="topic-guest-nick"
                className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-ink"
              >
                <span>游客昵称</span>
                <InfoTip text="免登录直接创建，后续登录后自动绑定到个人账号" align="left" />
              </label>
              <input
                id="topic-guest-nick"
                type="text"
                maxLength={32}
                value={guestNickname}
                onChange={(e) => setGuestNickname(e.target.value)}
                placeholder="选填，留空自动分配"
                className="h-9 w-full rounded-md border border-line bg-subtle px-3 text-xs text-ink placeholder:text-ink-3"
              />
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-md border border-err-border bg-err-bg px-3 py-2 text-xs font-medium text-err-ink"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={dismiss}
              disabled={busy}
              className="min-h-10 rounded-md border border-line bg-bg px-4 text-xs font-medium text-ink hover:border-line-strong"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-10 rounded-md bg-accent px-5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-55"
            >
              {busy ? '发布中...' : '发布'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
