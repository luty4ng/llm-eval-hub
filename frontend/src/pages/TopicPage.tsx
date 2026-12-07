import { useCallback, useEffect, useState } from 'react';
import {
  api,
  formatRelativeTime,
  type GuestPublic,
  type InstanceItem,
  type TopicDetail,
  type UserPublic,
} from '../api';
import { categoryLabel, type TierId } from '../tiers';
import { AddInstanceModal } from '../components/AddInstanceModal';
import { CommentsPanel } from '../components/CommentsPanel';
import { Avatar } from '../components/Navbar';
import { TierBoard } from '../components/TierBoard';

interface TopicPageProps {
  slug: string;
  user: UserPublic | null;
  guest: GuestPublic | null;
  refreshKey: number;
  onNavigate: (path: string) => void;
  onOpenMcpGuide: () => void;
  onActorMayHaveChanged: () => void;
}

export function TopicPage({
  slug,
  user,
  guest,
  refreshKey,
  onNavigate,
  onOpenMcpGuide,
  onActorMayHaveChanged,
}: TopicPageProps) {
  const [topic, setTopic] = useState<TopicDetail | null>(null);
  const [instances, setInstances] = useState<InstanceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tierFeedback, setTierFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showAddInstance, setShowAddInstance] = useState(false);
  const [commentTarget, setCommentTarget] = useState<InstanceItem | null>(null);
  const [localRefresh, setLocalRefresh] = useState(0);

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
    if (!window.confirm(`确定永久删除评测主题「${topic.title}」及其下全部实例与评论吗？`)) return;
    await api.deleteTopic(topic.slug);
    onNavigate('/');
  }

  function copyPrompt() {
    if (!topic) return;
    navigator.clipboard?.writeText(topic.prompt).then(() => {
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    });
  }

  function handleCommentInstance(inst: InstanceItem) {
    setCommentTarget(inst);
    document.getElementById('comments-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (loading && !topic) {
    return (
      <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
        <p role="status" className="text-sm text-ink-3">
          正在加载评测主题与从夯到拉榜单...
        </p>
      </main>
    );
  }

  if (error || !topic) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {error || '未找到该评测主题'}
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="mt-4 min-h-10 rounded-md border border-line bg-surface px-5 text-sm font-medium text-ink"
        >
          返回主题目录
        </button>
      </main>
    );
  }

  const isAdmin = Boolean(user?.is_admin);

  return (
    <main className="mx-auto max-w-[1200px] px-4 pb-20 pt-5 sm:px-6">
      {/* Top Action Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="min-h-9 rounded-md border border-line bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
        >
          返回全部主题
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copyPrompt}
            className="min-h-9 rounded-md border border-line bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
          >
            {copiedPrompt ? '已复制提示词' : '复制提示词'}
          </button>

          <button
            type="button"
            onClick={onOpenMcpGuide}
            className="min-h-9 rounded-md border border-line bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
          >
            MCP 配置
          </button>

          <button
            type="button"
            onClick={() => setShowAddInstance(true)}
            className="min-h-9 rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            添加评测实例
          </button>

          {topic.is_owner && (
            <button
              type="button"
              onClick={handleDeleteTopic}
              className="min-h-9 rounded-md border border-err-border bg-err-bg px-3 text-xs font-semibold text-err-ink hover:opacity-90"
            >
              删除主题
            </button>
          )}
        </div>
      </div>

      {/* Topic Header Card */}
      <section className="rounded-md border border-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
              <span className="rounded bg-subtle px-2 py-0.5 font-semibold text-ink-2">
                {categoryLabel(topic.category)}
              </span>
              {topic.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded border border-line bg-bg px-2 py-0.5 text-[11px] text-ink-3"
                >
                  #{tag}
                </span>
              ))}
            </div>

            <h1 className="mt-2.5 font-display text-2xl font-bold leading-tight text-ink sm:text-[1.75rem]">
              {topic.title}
            </h1>
            {topic.summary && (
              <p className="mt-2 max-w-[70ch] text-sm leading-6 text-ink-2">{topic.summary}</p>
            )}
          </div>

          <div className="flex items-center gap-2.5 border-l border-line pl-4 text-xs text-ink-3">
            <Avatar name={topic.author.name} hue={topic.author.avatar_hue} size="sm" />
            <div>
              <div className="font-semibold text-ink">
                {topic.author.name}
                {topic.author.is_guest && (
                  <span className="ml-1.5 rounded bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-3">
                    游客
                  </span>
                )}
              </div>
              <div className="font-mono-num">更新于 {formatRelativeTime(topic.updated_at)}</div>
            </div>
          </div>
        </div>

        {/* Prompt & Acceptance Criteria Accordion */}
        <div className="mt-5 border-t border-line pt-4">
          <button
            type="button"
            aria-expanded={promptExpanded}
            onClick={() => setPromptExpanded((v) => !v)}
            className="flex min-h-10 w-full items-center justify-between gap-2 rounded-md border border-line bg-bg px-4 py-2 text-left text-xs font-semibold text-ink transition-colors hover:border-line-strong"
          >
            <span>标准评测提示词与验收标准（{topic.acceptance_criteria.length} 项）</span>
            <span className="text-accent-soft-ink">
              {promptExpanded ? '收起正文' : '展开查看完整 Prompt'}
            </span>
          </button>

          {promptExpanded && (
            <div className="mt-3 grid gap-4 lg:grid-cols-12">
              <div className="rounded-md border border-line bg-bg p-4 lg:col-span-7">
                <div className="mb-2 flex items-center justify-between border-b border-line pb-2">
                  <span className="text-xs font-semibold text-ink">任务提示词 (Prompt)</span>
                  <button
                    type="button"
                    onClick={copyPrompt}
                    className="text-xs font-semibold text-accent-soft-ink hover:underline"
                  >
                    {copiedPrompt ? '已复制' : '复制全文'}
                  </button>
                </div>
                <pre className="whitespace-pre-wrap font-mono-num text-xs leading-6 text-ink-2">
                  {topic.prompt}
                </pre>
              </div>

              <div className="rounded-md border border-line bg-bg p-4 lg:col-span-5">
                <div className="mb-2 border-b border-line pb-2 text-xs font-semibold text-ink">
                  默认验收标准清单
                </div>
                {topic.acceptance_criteria.length === 0 ? (
                  <p className="text-xs text-ink-3">该主题未预设结构化验收项。</p>
                ) : (
                  <ol className="space-y-2.5">
                    {topic.acceptance_criteria.map((c, idx) => (
                      <li key={c.id} className="text-xs">
                        <div className="flex items-start justify-between gap-2 font-semibold text-ink">
                          <span>
                            {idx + 1}. {c.title}
                          </span>
                          <span className="shrink-0 rounded border border-line bg-surface px-1.5 py-0.5 font-mono-num text-[11px] text-ink-2">
                            {c.weight} 分
                          </span>
                        </div>
                        {c.description && (
                          <p className="mt-0.5 leading-5 text-ink-3">{c.description}</p>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Tier Board Heading */}
      <div className="mb-3 mt-7 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h2 className="text-lg font-bold text-ink">从夯到拉分级榜</h2>
          <span className="font-mono-num text-xs text-ink-3">共 {instances.length} 个实测实例</span>
        </div>

        <div
          className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
            isAdmin
              ? 'border-accent/40 bg-accent-soft text-accent-soft-ink'
              : 'border-line bg-surface text-ink-3'
          }`}
        >
          {isAdmin
            ? '管理员拖拽模式已启用：直接拖动卡片跨档调整或同档排序，也可点击「调级」补充理由'
            : '分级默认由管理员维护；任意用户（含游客）可点击卡片「点评」针对分级发表观点'}
        </div>
      </div>

      {tierFeedback && (
        <div
          role={tierFeedback.kind === 'error' ? 'alert' : 'status'}
          className={`mb-3 flex items-center justify-between gap-3 rounded-md border px-3.5 py-2 text-xs font-medium ${
            tierFeedback.kind === 'error'
              ? 'border-err-border bg-err-bg text-err-ink'
              : 'border-ok-border bg-ok-bg text-ok-ink'
          }`}
        >
          <span>{tierFeedback.text}</span>
          <button
            type="button"
            onClick={() => setTierFeedback(null)}
            aria-label="关闭排位提示"
            className="inline-flex h-6 w-6 items-center justify-center rounded font-bold"
          >
            ×
          </button>
        </div>
      )}

      {/* Tier Board */}
      <TierBoard
        topicTitle={topic.title}
        instances={instances}
        isAdmin={isAdmin}
        onOpenInstance={(id) => onNavigate(`/instances/${id}`)}
        onCommentInstance={handleCommentInstance}
        onAdminUpdateTier={handleAdminUpdateTier}
        onAdminReorderTiers={handleAdminReorderTiers}
      />

      {/* Comments Section */}
      <div className="mt-8">
        <CommentsPanel
          topicSlug={topic.slug}
          instances={instances}
          selectedTargetInstance={commentTarget}
          onClearTargetInstance={() => setCommentTarget(null)}
          user={user}
          guest={guest}
          refreshKey={refreshKey + localRefresh}
          onCommentChanged={() => {
            setLocalRefresh((n) => n + 1);
            onActorMayHaveChanged();
          }}
          onOpenInstance={(id) => onNavigate(`/instances/${id}`)}
        />
      </div>

      {showAddInstance && (
        <AddInstanceModal
          topicSlug={topic.slug}
          topicTitle={topic.title}
          criteria={topic.acceptance_criteria}
          user={user}
          guest={guest}
          onClose={() => setShowAddInstance(false)}
          onCreated={() => {
            setLocalRefresh((n) => n + 1);
            onActorMayHaveChanged();
          }}
          onOpenInstance={(id) => onNavigate(`/instances/${id}`)}
        />
      )}
    </main>
  );
}
