import { useEffect, useRef, useState } from 'react';
import { api, type GuestPublic, type TopicDetail, type UserPublic } from '../api';
import { CATEGORIES } from '../tiers';

interface CreateTopicModalProps {
  user: UserPublic | null;
  guest: GuestPublic | null;
  onClose: () => void;
  onCreated: (topic: TopicDetail) => void;
}

interface CriterionDraft {
  title: string;
  description: string;
  weight: number;
}

export function CreateTopicModal({ user, guest, onClose, onCreated }: CreateTopicModalProps) {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [prompt, setPrompt] = useState('');
  const [category, setCategory] = useState('game_dev');
  const [tagsRaw, setTagsRaw] = useState('');
  const [guestNickname, setGuestNickname] = useState(guest?.nickname ?? '');
  const [criteria, setCriteria] = useState<CriterionDraft[]>([
    { title: '核心功能完整可运行且零运行时报错', description: '按提示词完成全部主要功能与边界处理。', weight: 40 },
    { title: '代码结构清晰与交互体验打磨', description: '界面视觉清晰、交互流畅、响应及时。', weight: 30 },
    { title: '提供完整可验证 HTML 报告与自测记录', description: '包含自包含 HTML 报告与验收说明。', weight: 30 },
  ]);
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

  function updateCriterion(index: number, patch: Partial<CriterionDraft>) {
    setCriteria((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const tags = tagsRaw
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const validCriteria = criteria
        .map((c) => ({
          title: c.title.trim(),
          description: c.description.trim(),
          weight: Number(c.weight) || 10,
        }))
        .filter((c) => c.title.length > 0);

      const topic = await api.createTopic({
        title: title.trim(),
        summary: summary.trim() || undefined,
        prompt: prompt.trim(),
        category,
        tags,
        acceptance_criteria: validCriteria,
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

        <div className="pr-12">
          <h2 id="create-topic-title" className="text-lg font-bold text-ink">
            新建评测主题
          </h2>
          <p className="mt-1 text-xs text-ink-3">
            录入主题标题、统一提示词与验收标准，发布后所有人都能添加任意 Harness 与 LLM 实例参与排位。
          </p>
        </div>

        <div className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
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
                所属领域
              </label>
              <select
                id="topic-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink focus:border-line-strong focus:outline-none"
              >
                {CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="topic-summary" className="mb-1.5 block text-xs font-semibold text-ink">
                考察重点（选填）
              </label>
              <input
                id="topic-summary"
                type="text"
                maxLength={280}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="简述这道题主要拉开哪些模型差距"
                className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="topic-tags" className="mb-1.5 block text-xs font-semibold text-ink">
                标签（逗号或空格分隔，最多 5 个）
              </label>
              <input
                id="topic-tags"
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="Canvas 2D, 物理引擎, 单文件"
                className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="topic-prompt" className="mb-1.5 block text-xs font-semibold text-ink">
              标准评测提示词 (Prompt) *
            </label>
            <textarea
              id="topic-prompt"
              required
              rows={6}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="输入发给 Coding Agent 或 LLM 的完整任务提示词。Agent 通过 MCP 拉题时将原样拿到此文本。"
              className="block w-full resize-y rounded-md border border-line bg-subtle p-3 font-mono-num text-xs leading-6 text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-ink">默认验收标准清单</span>
              <button
                type="button"
                onClick={() =>
                  setCriteria((prev) => [...prev, { title: '', description: '', weight: 20 }])
                }
                className="text-xs font-semibold text-accent-soft-ink hover:underline"
              >
                + 新增验收项
              </button>
            </div>
            <div className="space-y-2">
              {criteria.map((c, idx) => (
                <div
                  key={idx}
                  className="grid gap-2 rounded-md border border-line bg-bg p-2.5 sm:grid-cols-12"
                >
                  <input
                    type="text"
                    value={c.title}
                    onChange={(e) => updateCriterion(idx, { title: e.target.value })}
                    placeholder={`验收项 ${idx + 1} 标题`}
                    aria-label={`验收项 ${idx + 1} 标题`}
                    className="h-9 rounded border border-line bg-surface px-2.5 text-xs text-ink placeholder:text-ink-3 sm:col-span-5"
                  />
                  <input
                    type="text"
                    value={c.description}
                    onChange={(e) => updateCriterion(idx, { description: e.target.value })}
                    placeholder="细则说明（选填）"
                    aria-label={`验收项 ${idx + 1} 说明`}
                    className="h-9 rounded border border-line bg-surface px-2.5 text-xs text-ink placeholder:text-ink-3 sm:col-span-5"
                  />
                  <div className="flex items-center gap-1.5 sm:col-span-2">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={c.weight}
                      onChange={(e) => updateCriterion(idx, { weight: Number(e.target.value) })}
                      aria-label={`验收项 ${idx + 1} 权重分`}
                      className="h-9 w-full rounded border border-line bg-surface px-2 font-mono-num text-xs text-ink"
                    />
                    <button
                      type="button"
                      onClick={() => setCriteria((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`删除验收项 ${idx + 1}`}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded border border-line bg-surface text-xs font-bold text-ink-3 hover:border-err-border hover:text-err-ink"
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {!user && (
            <div className="rounded-md border border-line bg-bg p-3">
              <label htmlFor="topic-guest-nick" className="mb-1 block text-xs font-semibold text-ink">
                游客署名（免登录即可创建，后续登录或注册自动归属到你的账号）
              </label>
              <input
                id="topic-guest-nick"
                type="text"
                maxLength={32}
                value={guestNickname}
                onChange={(e) => setGuestNickname(e.target.value)}
                placeholder="留空将自动分配游客编号"
                className="h-9 w-full rounded-md border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-3"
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
              {busy ? '正在发布...' : '发布评测主题'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
