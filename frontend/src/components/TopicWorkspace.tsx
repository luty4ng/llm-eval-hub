import { useCallback, useEffect, useState } from 'react';
import {
  api,
  formatRelativeTime,
  type GuestPublic,
  type InstanceItem,
  type TierLogsPageResp,
  type TopicDetail,
  type UserPublic,
} from '../api';
import { categoryLabel } from '../categories';
import { getTierMeta, type TierId } from '../tiers';
import { AddInstanceModal } from './AddInstanceModal';
import { CommentsPanel } from './CommentsPanel';
import { InfoTip } from './InfoTip';
import { Avatar } from './Navbar';
import { TierBoard } from './TierBoard';

interface TopicWorkspaceProps {
  slug: string;
  user: UserPublic | null;
  guest: GuestPublic | null;
  refreshKey: number;
  onOpenInstance: (id: string) => void;
  onEditTopic: (slug: string) => void;
  onTopicDeleted: (slug: string) => void;
  onTopicDataChanged: () => void;
  onActorMayHaveChanged: () => void;
  onToast: (message: string) => void;
}

export function TopicWorkspace({
  slug,
  user,
  guest,
  refreshKey,
  onOpenInstance,
  onEditTopic,
  onTopicDeleted,
  onTopicDataChanged,
  onActorMayHaveChanged,
  onToast,
}: TopicWorkspaceProps) {
  const [topic, setTopic] = useState<TopicDetail | null>(null);
  const [instances, setInstances] = useState<InstanceItem[]>([]);
  const [tierLogsPage, setTierLogsPage] = useState<TierLogsPageResp>({
    items: [],
    total: 0,
    page: 1,
    page_size: 10,
    total_pages: 1,
  });
  const [logsLoading, setLogsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tierFeedback, setTierFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [showPromptModal, setShowPromptModal] = useState(false);
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [showAddInstance, setShowAddInstance] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);

  useEffect(() => {
    setShowPromptModal(false);
    setShowLogsModal(false);
    setTierFeedback(null);
  }, [slug]);

  useEffect(() => {
    if (!showPromptModal && !showLogsModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowPromptModal(false);
        setShowLogsModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showPromptModal, showLogsModal]);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [t, list] = await Promise.all([
        api.getTopic(slug),
        api.listTopicInstances(slug),
      ]);
      setTopic(t);
      setInstances(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载评测主题失败');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  const loadTierLogs = useCallback(
    async (page: number) => {
      setLogsLoading(true);
      try {
        const res = await api.listTopicTierLogs(slug, page, 10);
        setTierLogsPage(res);
      } catch {
        // Keep previous state on transient network failure
      } finally {
        setLogsLoading(false);
      }
    },
    [slug],
  );

  useEffect(() => {
    setLoading(true);
    void loadData();
  }, [loadData, refreshKey, localRefresh]);

  async function handleAdminUpdateTier(instanceId: string, tier: TierId, tierNote?: string) {
    setTierFeedback(null);
    try {
      await api.updateInstanceTier(instanceId, {
        tier,
        tier_note: tierNote,
      });
      const list = await api.listTopicInstances(slug);
      setInstances(list);
      if (showLogsModal) void loadTierLogs(1);
    } catch (err) {
      setTierFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : '更新分级失败',
      });
      throw err;
    }
  }

  async function handleAdminReorderTiers(
    placements: { instance_id: string; tier: TierId; tier_rank: number }[],
    summaryText: string,
  ) {
    const previous = instances;
    const map = new Map(placements.map((p) => [p.instance_id, p]));
    setTierFeedback(null);
    setInstances((prev) =>
      prev.map((item) => {
        const p = map.get(item.id);
        return p ? { ...item, tier: p.tier, tier_rank: p.tier_rank } : item;
      }),
    );

    try {
      const updated = await api.reorderTopicTiers(slug, placements);
      setInstances(updated);
      if (showLogsModal) void loadTierLogs(1);
      setTierFeedback({ kind: 'ok', text: summaryText });
    } catch (err) {
      setInstances(previous);
      setTierFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : '拖拽保存失败，已恢复原排位',
      });
    }
  }

  async function handleDeleteTopic() {
    if (!topic) return;
    if (!window.confirm(`确定永久删除「${topic.title}」及其下全部实例与评论吗？`)) return;
    await api.deleteTopic(topic.slug);
    onTopicDeleted(topic.slug);
  }

  function copyPrompt() {
    if (!topic) return;
    const write = navigator.clipboard?.writeText(topic.prompt);
    if (write) {
      write.then(() => onToast('提示词已复制到剪贴板')).catch(() => onToast('提示词已复制'));
    } else {
      onToast('提示词已复制到剪贴板');
    }
  }

  function openLogsModal() {
    setShowLogsModal(true);
    void loadTierLogs(1);
  }

  if (loading && (!topic || topic.slug !== slug)) {
    return (
      <div role="status" className="rounded-md border border-line bg-surface p-8 text-center text-xs text-ink-3">
        加载中...
      </div>
    );
  }

  if (error || !topic) {
    return (
      <div className="rounded-md border border-err-border bg-err-bg p-6 text-center">
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {error || '未找到该评测主题'}
        </p>
      </div>
    );
  }

  const isAdmin = Boolean(user?.is_admin);

  return (
    <div className="space-y-4">
      {/* Compact Topic Action Bar */}
      <section className="rounded-md border border-line bg-surface px-4 py-3 sm:px-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-bold leading-snug text-ink sm:text-lg">{topic.title}</h1>
              <span className="inline-flex items-center rounded border border-line bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-ink-2">
                {categoryLabel(topic.category)}
              </span>
              {isAdmin && (
                <span className="inline-flex items-center gap-1 rounded bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-soft-ink">
                  拖拽调级
                  <InfoTip text="拖动卡片可跨档或同档排序，拖到上下边缘或滚动滚轮可自动滑动" align="left" />
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
              <Avatar
                name={topic.author.name}
                hue={topic.author.avatar_hue}
                src={topic.author.avatar_url}
                size="xs"
              />
              <span className="font-medium text-ink-2">
                {topic.author.name}
                {topic.author.is_guest ? ' (游客)' : ''}
              </span>
              <span>·</span>
              <span className="font-mono-num">{formatRelativeTime(topic.updated_at)}</span>
            </div>
          </div>

          {/* Right Actions: 提示词 (icon), 日志 (icon), 添加, 删除 */}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              aria-label="提示词"
              title="提示词"
              onClick={() => setShowPromptModal(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-bg text-ink-2 transition-colors hover:border-line-strong hover:bg-subtle hover:text-ink"
            >
              <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" className="h-4 w-4">
                <path
                  d="M4.2 2.8h6.2l3.4 3.4v9a1 1 0 0 1-1 1H4.2a1 1 0 0 1-1-1V3.8a1 1 0 0 1 1-1Z"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
                <path
                  d="M10.2 2.8v3.6h3.6M5.8 9.2h6.4M5.8 12.2h4.2"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </button>

            <button
              type="button"
              aria-label="排位日志"
              title="排位日志"
              onClick={openLogsModal}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-bg text-ink-2 transition-colors hover:border-line-strong hover:bg-subtle hover:text-ink"
            >
              <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" className="h-4 w-4">
                <circle cx="9" cy="9" r="6.3" stroke="currentColor" strokeWidth="1.4" />
                <path
                  d="M9 5.5V9.2l2.4 1.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <button
              type="button"
              onClick={() => setShowAddInstance(true)}
              className="min-h-9 rounded-md bg-accent px-3.5 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
            >
              添加
            </button>

            {topic.is_owner && (
              <>
                <button type="button" onClick={() => onEditTopic(topic.slug)}
                  className="min-h-9 rounded-md border border-line bg-bg px-3 text-xs font-semibold text-ink hover:border-line-strong hover:bg-subtle">
                  编辑主题
                </button>
                <button
                  type="button"
                  onClick={handleDeleteTopic}
                  className="min-h-9 rounded-md border border-err-border bg-err-bg px-3 text-xs font-semibold text-err-ink hover:opacity-90"
                >
                  删除
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {tierFeedback && (
        <div
          role={tierFeedback.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-2 rounded-md border px-3.5 py-2 text-xs font-medium ${
            tierFeedback.kind === 'error'
              ? 'border-err-border bg-err-bg text-err-ink'
              : 'border-ok-border bg-ok-bg text-ok-ink'
          }`}
        >
          <span>{tierFeedback.text}</span>
          <button
            type="button"
            onClick={() => setTierFeedback(null)}
            aria-label="关闭提示"
            className="inline-flex h-5 w-5 items-center justify-center rounded font-bold"
          >
            ×
          </button>
        </div>
      )}

      {/* Tier Board */}
      <TierBoard
        instances={instances}
        isAdmin={isAdmin}
        onOpenInstance={onOpenInstance}
        onAdminUpdateTier={handleAdminUpdateTier}
        onAdminReorderTiers={handleAdminReorderTiers}
      />

      {/* Comments Section */}
      <CommentsPanel
        topicSlug={topic.slug}
        instances={instances}
        user={user}
        guest={guest}
        refreshKey={refreshKey + localRefresh}
        onCommentChanged={() => {
          setLocalRefresh((n) => n + 1);
          onTopicDataChanged();
          onActorMayHaveChanged();
        }}
        onOpenInstance={onOpenInstance}
      />

      {/* Prompt Modal */}
      {showPromptModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="prompt-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowPromptModal(false);
          }}
        >
          <div className="flex max-h-[82dvh] w-full max-w-2xl flex-col rounded-md border border-line-strong bg-surface p-5 text-ink shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <h2 id="prompt-modal-title" className="text-base font-bold text-ink">
                  提示词
                </h2>
                <InfoTip text="验收清单由 AI 根据目标自动制定并随结果回传" align="left" />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyPrompt}
                  className="min-h-8 rounded-md bg-accent px-3 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
                >
                  复制
                </button>
                <button
                  type="button"
                  onClick={() => setShowPromptModal(false)}
                  aria-label="关闭提示词窗口"
                  className="inline-flex h-8 w-8 items-center justify-center rounded border border-line bg-bg text-sm font-bold text-ink-2 hover:border-line-strong hover:text-ink"
                >
                  ×
                </button>
              </div>
            </div>
            <div className="mt-3 overflow-y-auto rounded-md border border-line bg-bg p-4">
              <pre className="whitespace-pre-wrap font-mono-num text-xs leading-6 text-ink-2">
                {topic.prompt}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Tier Change Log Modal */}
      {showLogsModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="tier-logs-modal-title"
          data-tier-log-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowLogsModal(false);
          }}
        >
          <div className="flex max-h-[80dvh] w-full max-w-2xl flex-col rounded-md border border-line-strong bg-surface p-5 text-ink shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <h2 id="tier-logs-modal-title" className="text-base font-bold text-ink">
                  排位日志
                </h2>
                <span className="font-mono-num text-xs text-ink-3">
                  共 {tierLogsPage.total} 条 · 最多保留 300 条
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowLogsModal(false)}
                aria-label="关闭日志窗口"
                className="inline-flex h-8 w-8 items-center justify-center rounded border border-line bg-bg text-sm font-bold text-ink-2 hover:border-line-strong hover:text-ink"
              >
                ×
              </button>
            </div>

            <div className="mt-3 overflow-y-auto">
              {logsLoading && tierLogsPage.items.length === 0 ? (
                <p className="py-10 text-center text-xs text-ink-3">加载中...</p>
              ) : tierLogsPage.items.length === 0 ? (
                <p className="py-10 text-center text-xs text-ink-3">暂无排位变动记录</p>
              ) : (
                <ul className="divide-y divide-line">
                  {tierLogsPage.items.map((log) => {
                    const fromMeta = getTierMeta(log.from_tier);
                    const toMeta = getTierMeta(log.to_tier);
                    const sameTier = log.from_tier === log.to_tier;
                    return (
                      <li
                        key={log.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs first:pt-1 last:pb-0"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setShowLogsModal(false);
                              onOpenInstance(log.instance_id);
                            }}
                            className="font-semibold text-ink hover:underline"
                          >
                            {log.instance_label}
                          </button>
                          {sameTier ? (
                            <>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${toMeta.pillClass}`}
                              >
                                {toMeta.label}
                              </span>
                              {log.from_rank !== log.to_rank && (
                                <span className="font-mono-num text-[11px] text-ink-2">
                                  #{log.from_rank + 1} → #{log.to_rank + 1}
                                </span>
                              )}
                            </>
                          ) : (
                            <>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${fromMeta.pillClass}`}
                              >
                                {fromMeta.label}
                              </span>
                              <span className="text-ink-3">→</span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${toMeta.pillClass}`}
                              >
                                {toMeta.label}
                              </span>
                            </>
                          )}
                          {log.reason && (
                            <span className="truncate text-ink-2" title={log.reason}>
                              · {log.reason}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-[11px] text-ink-3">
                          <span>{log.operator_name}</span>
                          <time
                            dateTime={log.created_at}
                            title={new Date(log.created_at).toLocaleString('zh-CN')}
                            className="font-mono-num"
                          >
                            {formatRelativeTime(log.created_at)}
                          </time>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {tierLogsPage.total > 0 && (
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3 text-xs">
                <span className="font-mono-num text-ink-3">
                  第 {tierLogsPage.page} / {tierLogsPage.total_pages} 页（每页 {tierLogsPage.page_size} 条）
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={logsLoading || tierLogsPage.page <= 1}
                    onClick={() => void loadTierLogs(tierLogsPage.page - 1)}
                    className="min-h-8 rounded border border-line bg-bg px-3 font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle disabled:opacity-40"
                  >
                    上一页
                  </button>
                  <button
                    type="button"
                    disabled={logsLoading || tierLogsPage.page >= tierLogsPage.total_pages}
                    onClick={() => void loadTierLogs(tierLogsPage.page + 1)}
                    className="min-h-8 rounded border border-line bg-bg px-3 font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle disabled:opacity-40"
                  >
                    下一页
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {showAddInstance && (
        <AddInstanceModal
          topicSlug={topic.slug}
          topicTitle={topic.title}
          user={user}
          guest={guest}
          onClose={() => setShowAddInstance(false)}
          onCreated={() => {
            setLocalRefresh((n) => n + 1);
            onTopicDataChanged();
            onActorMayHaveChanged();
          }}
          onOpenInstance={onOpenInstance}
        />
      )}
    </div>
  );
}
