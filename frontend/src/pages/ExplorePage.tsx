import { useEffect, useState } from 'react';
import { api, formatRelativeTime, type TopicCard } from '../api';
import { CATEGORIES, categoryLabel, getTierMeta, RANKED_TIERS } from '../tiers';

interface ExplorePageProps {
  searchQuery: string;
  refreshKey: number;
  onOpenTopic: (slug: string) => void;
  onOpenInstance: (id: string) => void;
  onOpenCreateTopic: () => void;
  onOpenMcpGuide: () => void;
}

const SORTS = [
  { id: 'recent', label: '最近更新' },
  { id: 'instances', label: '实例最多' },
  { id: 'comments', label: '讨论最热' },
] as const;

export function ExplorePage({
  searchQuery,
  refreshKey,
  onOpenTopic,
  onOpenInstance,
  onOpenCreateTopic,
  onOpenMcpGuide,
}: ExplorePageProps) {
  const [category, setCategory] = useState<string>('all');
  const [sort, setSort] = useState<string>('recent');
  const [topics, setTopics] = useState<TopicCard[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      api
        .listTopics({
          q: searchQuery.trim() || undefined,
          category,
          sort,
          limit: 48,
        })
        .then((res) => {
          if (cancelled) return;
          setTopics(res.items);
          setTotal(res.total);
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : '加载评测主题失败');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, searchQuery ? 160 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, category, sort, refreshKey, retryCount]);

  const featured = topics[0] ?? null;

  return (
    <main className="mx-auto max-w-[1200px] px-4 pb-20 pt-7 sm:px-6 lg:pt-9">
      {/* Hero + Live Compact Tier Preview (Scheme C layout) */}
      <section
        aria-labelledby="hub-hero-title"
        className="grid gap-8 border-b border-line pb-9 lg:grid-cols-12 lg:items-start"
      >
        <div className="min-w-0 lg:col-span-5">
          <h1
            id="hub-hero-title"
            className="font-display text-3xl font-bold leading-[1.2] text-ink sm:text-[2rem]"
          >
            从夯到拉，用真实产物评测 LLM 与 Agent
          </h1>

          <p className="mt-3.5 max-w-[46ch] text-sm leading-7 text-ink-2">
            围绕统一提示词与验收标准，使用任意 Harness 与大模型提交实测实例。完整保留耗时、Token、执行轨迹、源码与沙盒 HTML 报告；复制实例链接交给 MCP Agent 即可自动回传，游客免登录直接上手。
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenCreateTopic}
              className="inline-flex min-h-10 items-center rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
            >
              新建评测主题
            </button>
            <button
              type="button"
              onClick={onOpenMcpGuide}
              className="inline-flex min-h-10 items-center rounded-md border border-line bg-surface px-4 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
            >
              查看 MCP 配置
            </button>
          </div>

          <dl className="mt-7 flex flex-wrap gap-8 border-t border-line pt-4 text-xs">
            <div>
              <dt className="text-ink-3">公开主题</dt>
              <dd className="mt-1 font-mono-num text-base font-bold text-ink">
                {loading ? '...' : total}
              </dd>
            </div>
            <div>
              <dt className="text-ink-3">分级方式</dt>
              <dd className="mt-1 text-base font-bold text-ink">5 档定级</dd>
            </div>
            <div>
              <dt className="text-ink-3">协议支持</dt>
              <dd className="mt-1 font-mono-num text-base font-bold text-ink">HTTP MCP</dd>
            </div>
          </dl>
        </div>

        {/* Live Featured Tier Sheet */}
        <div className="min-w-0 lg:col-span-7">
          {featured ? (
            <div className="overflow-hidden rounded-md border border-line bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-subtle px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => onOpenTopic(featured.slug)}
                  className="min-w-0 flex-1 text-left text-xs font-bold text-ink hover:underline"
                >
                  <span className="block truncate">{featured.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenTopic(featured.slug)}
                  className="shrink-0 text-xs font-medium text-ink-2 transition-colors hover:text-ink"
                >
                  打开完整榜单
                </button>
              </div>

              <div className="divide-y divide-line">
                {RANKED_TIERS.map((tier) => {
                  const matched = featured.top_instances.filter((i) => i.tier === tier.id);
                  const count =
                    featured.tier_counts[tier.id as keyof typeof featured.tier_counts] ?? 0;
                  return (
                    <div
                      key={tier.id}
                      className="grid grid-cols-[68px_minmax(0,1fr)] items-stretch sm:grid-cols-[76px_minmax(0,1fr)]"
                    >
                      <div
                        className={`flex items-center justify-center border-r border-line px-2 py-2.5 text-xs font-bold ${tier.stampClass}`}
                      >
                        {tier.label}
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-2 bg-surface px-3 py-2">
                        {matched.length > 0 ? (
                          matched.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => onOpenInstance(m.id)}
                              className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded border border-line bg-bg px-2.5 py-1 text-xs font-semibold text-ink transition-colors hover:border-line-strong hover:bg-subtle"
                            >
                              <span className="truncate">{m.llm_model}</span>
                              <span className="hidden font-mono-num text-[11px] font-normal text-ink-3 sm:inline">
                                {m.harness}
                              </span>
                            </button>
                          ))
                        ) : (
                          <span className="text-xs text-ink-3">
                            {count > 0 ? `${count} 个上榜实例` : '暂无上榜'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex min-h-[220px] items-center justify-center rounded-md border border-dashed border-line bg-surface p-6 text-sm text-ink-3">
              {loading ? '正在读取实测档案...' : '暂无评测主题，点击左侧按钮创建第一道题目。'}
            </div>
          )}
        </div>
      </section>

      {/* Topic Directory */}
      <section aria-labelledby="topics-index-heading" className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="topics-index-heading" className="text-lg font-bold text-ink">
            全部评测主题
          </h2>

          <div className="flex flex-wrap items-center gap-1.5">
            {SORTS.map((s) => {
              const active = sort === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSort(s.id)}
                  className={`min-h-8 rounded-md border px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'border-transparent bg-accent-soft font-semibold text-accent-soft-ink'
                      : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div
          role="group"
          aria-label="按领域筛选"
          className="mt-3 flex flex-wrap gap-1.5"
        >
          {CATEGORIES.map((c) => {
            const active = category === c.id;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(c.id)}
                className={`min-h-8 rounded-md border px-3 text-xs font-medium transition-colors ${
                  active
                    ? 'border-transparent bg-accent-soft font-semibold text-accent-soft-ink'
                    : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        {/* Topic List */}
        {error ? (
          <div className="mt-5 rounded-md border border-err-border bg-err-bg p-6 text-center">
            <p role="alert" className="text-sm font-semibold text-err-ink">
              {error}
            </p>
            <button
              type="button"
              onClick={() => setRetryCount((n) => n + 1)}
              className="mt-3 min-h-10 rounded-md border border-line bg-surface px-4 text-xs font-semibold text-ink"
            >
              重新加载目录
            </button>
          </div>
        ) : loading ? (
          <div role="status" className="mt-4 space-y-2">
            <span className="sr-only">正在加载评测主题列表...</span>
            {Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="h-24 rounded-md border border-line bg-surface/60"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : topics.length === 0 ? (
          <div className="mt-5 rounded-md border border-dashed border-line bg-surface px-6 py-14 text-center">
            <h3 className="text-base font-bold text-ink">没有找到匹配的评测主题</h3>
            <p className="mt-1.5 text-xs text-ink-3">
              更换搜索词或领域筛选，或者立即新建一道评测主题。
            </p>
            <button
              type="button"
              onClick={onOpenCreateTopic}
              className="mt-4 min-h-10 rounded-md bg-accent px-5 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              新建评测主题
            </button>
          </div>
        ) : (
          <ol className="mt-4 space-y-2.5">
            {topics.map((topic) => (
              <li
                key={topic.id}
                className="grid gap-4 rounded-md border border-line bg-surface px-5 py-4 transition-colors hover:border-line-strong lg:grid-cols-12 lg:items-center"
              >
                <div className="min-w-0 lg:col-span-5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
                    <span className="font-medium text-ink-2">{categoryLabel(topic.category)}</span>
                    <span>·</span>
                    <span>
                      {topic.author.name}
                      {topic.author.is_guest ? ' (游客)' : ''}
                    </span>
                    <span className="font-mono-num">{formatRelativeTime(topic.updated_at)}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenTopic(topic.slug)}
                    className="mt-1.5 block w-full text-left"
                  >
                    <h3 className="text-[15px] font-bold leading-snug text-ink hover:underline">
                      {topic.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-ink-2">
                      {topic.summary || topic.prompt_preview}
                    </p>
                  </button>
                </div>

                {/* Top Model Pills */}
                <div className="min-w-0 lg:col-span-4">
                  <div className="flex flex-wrap gap-1.5">
                    {topic.top_instances.slice(0, 3).map((inst) => {
                      const tm = getTierMeta(inst.tier);
                      return (
                        <button
                          key={inst.id}
                          type="button"
                          onClick={() => onOpenInstance(inst.id)}
                          className={`inline-flex min-h-7 max-w-full items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-85 ${tm.pillClass}`}
                        >
                          <span>{tm.label} ·</span>
                          <span className="truncate">{inst.llm_model}</span>
                        </button>
                      );
                    })}
                    {topic.top_instances.length === 0 && (
                      <span className="text-xs text-ink-3">暂无实测实例</span>
                    )}
                  </div>
                </div>

                {/* Counts + Action */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 lg:col-span-3 lg:justify-end lg:border-t-0 lg:pt-0">
                  <div className="flex items-center gap-4 font-mono-num text-xs text-ink-3">
                    <span>
                      <strong className="text-ink">{topic.instance_count}</strong> 实例
                    </span>
                    <span>
                      <strong className="text-ink">{topic.comment_count}</strong> 讨论
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenTopic(topic.slug)}
                    className="min-h-8 rounded-md border border-line bg-bg px-3.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
                  >
                    看榜
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
