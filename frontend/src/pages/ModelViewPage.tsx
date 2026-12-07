import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  formatBytes,
  formatDuration,
  formatTokens,
  type ModelOverviewItem,
} from '../api';
import { InstancePreview } from '../components/InstancePreview';
import { getTierMeta, RANKED_TIERS } from '../tiers';

interface ModelViewPageProps {
  selectedModel: string | null;
  searchQuery: string;
  refreshKey: number;
  onSelectModel: (modelName: string | null) => void;
  onOpenTopic: (slug: string) => void;
  onOpenInstance: (id: string) => void;
}

export function ModelViewPage({
  selectedModel,
  searchQuery,
  refreshKey,
  onSelectModel,
  onOpenTopic,
  onOpenInstance,
}: ModelViewPageProps) {
  const [models, setModels] = useState<ModelOverviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const tabRailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .listModelsOverview()
      .then((list) => {
        if (!cancelled) setModels(list);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '加载模型数据失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.llm_model.toLowerCase().includes(q) ||
        m.harnesses.some((h) => h.toLowerCase().includes(q)) ||
        m.entries.some((e) => e.topic_title.toLowerCase().includes(q)),
    );
  }, [models, searchQuery]);

  const activeModel = useMemo(() => {
    if (!selectedModel) return null;
    return (
      filteredModels.find(
        (m) => m.llm_model.toLowerCase() === selectedModel.toLowerCase(),
      ) ?? null
    );
  }, [filteredModels, selectedModel]);

  const updateScrollEdges = useCallback(() => {
    const el = tabRailRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = tabRailRef.current;
    if (!el) return;
    updateScrollEdges();

    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (delta === 0) return;
      e.preventDefault();
      el.scrollLeft += delta;
      updateScrollEdges();
    };
    const onScroll = () => updateScrollEdges();
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', updateScrollEdges);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', updateScrollEdges);
    };
  }, [filteredModels.length, updateScrollEdges]);

  function nudgeTabs(direction: -1 | 1) {
    tabRailRef.current?.scrollBy({ left: direction * 260, behavior: 'smooth' });
  }

  return (
    <main className="mx-auto max-w-[1200px] px-4 pb-20 pt-4 sm:px-6">
      {/* Centered Wheel-Scrollable Model Tabs */}
      <section aria-label="模型切换">
        <div className="relative flex items-center gap-1.5">
          {canScrollLeft && (
            <button
              type="button"
              aria-label="向左滚动模型"
              onClick={() => nudgeTabs(-1)}
              className="inline-flex h-10 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-sm font-bold text-ink-2 hover:border-line-strong hover:text-ink"
            >
              ‹
            </button>
          )}

          <div
            ref={tabRailRef}
            role="tablist"
            aria-label="模型列表"
            data-model-tab-rail="true"
            className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center overflow-x-auto py-0.5"
          >
            <div className="mx-auto flex flex-nowrap items-center gap-2">
              <button
                role="tab"
                type="button"
                aria-selected={!activeModel}
                onClick={() => onSelectModel(null)}
                className={`inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border px-3.5 text-xs font-semibold transition-colors ${
                  !activeModel
                    ? 'border-accent bg-accent-soft text-accent-soft-ink'
                    : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                }`}
              >
                <span>全部模型</span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono-num text-[10px] font-semibold ${
                    !activeModel ? 'bg-accent text-accent-ink' : 'bg-subtle text-ink-3'
                  }`}
                >
                  {filteredModels.length}
                </span>
              </button>

              {filteredModels.map((m) => {
                const active = activeModel?.llm_model === m.llm_model;
                return (
                  <button
                    key={m.llm_model}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => onSelectModel(m.llm_model)}
                    className={`inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border px-3.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-accent bg-accent-soft text-accent-soft-ink'
                        : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    <span>{m.llm_model}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono-num text-[10px] font-semibold ${
                        active ? 'bg-accent text-accent-ink' : 'bg-subtle text-ink-3'
                      }`}
                    >
                      {m.total_runs}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {canScrollRight && (
            <button
              type="button"
              aria-label="向右滚动模型"
              onClick={() => nudgeTabs(1)}
              className="inline-flex h-10 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-sm font-bold text-ink-2 hover:border-line-strong hover:text-ink"
            >
              ›
            </button>
          )}
        </div>
      </section>

      <div className="mt-4">
        {error ? (
          <div className="rounded-md border border-err-border bg-err-bg p-6 text-center text-sm font-semibold text-err-ink">
            {error}
          </div>
        ) : loading ? (
          <div role="status" className="rounded-md border border-line bg-surface p-10 text-center text-xs text-ink-3">
            加载中...
          </div>
        ) : filteredModels.length === 0 ? (
          <div className="rounded-md border border-dashed border-line bg-surface p-12 text-center text-xs text-ink-3">
            暂无模型评测记录
          </div>
        ) : !activeModel ? (
          /* All Models Cross-Task Overview Table */
          <section className="overflow-hidden rounded-md border border-line bg-surface">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-subtle/60 text-ink-3">
                    <th className="px-4 py-3 font-semibold">模型</th>
                    <th className="px-4 py-3 font-semibold">各档位战绩</th>
                    <th className="px-4 py-3 font-semibold">参与任务</th>
                    <th className="px-4 py-3 font-semibold">验收通过</th>
                    <th className="px-4 py-3 font-semibold">平均耗时</th>
                    <th className="px-4 py-3 font-semibold">平均 Token</th>
                    <th className="px-4 py-3 text-right font-semibold">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredModels.map((m) => (
                    <tr
                      key={m.llm_model}
                      className="transition-colors hover:bg-subtle/40"
                    >
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => onSelectModel(m.llm_model)}
                          className="text-left"
                        >
                          <div className="text-sm font-bold text-ink hover:underline">
                            {m.llm_model}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {m.harnesses.map((h) => (
                              <span
                                key={h}
                                className="rounded bg-subtle px-1.5 py-0.5 font-mono-num text-[10px] text-ink-2"
                              >
                                {h}
                              </span>
                            ))}
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap gap-1.5">
                          {RANKED_TIERS.map((t) => {
                            const count =
                              m.tier_counts[t.id as keyof typeof m.tier_counts] ?? 0;
                            if (count === 0) return null;
                            return (
                              <span
                                key={t.id}
                                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${t.pillClass}`}
                              >
                                <span>{t.label}</span>
                                <span className="font-mono-num">{count}</span>
                              </span>
                            );
                          })}
                          {m.tier_counts.unranked > 0 && (
                            <span className="rounded border border-line bg-bg px-2 py-0.5 font-mono-num text-[11px] text-ink-3">
                              待评级 {m.tier_counts.unranked}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono-num font-semibold text-ink">
                        {m.total_runs}
                      </td>
                      <td className="px-4 py-3.5 font-mono-num">
                        <span
                          className={
                            m.acceptance_total > 0 && m.acceptance_passed === m.acceptance_total
                              ? 'font-semibold text-ok-ink'
                              : 'font-semibold text-ink'
                          }
                        >
                          {m.acceptance_total > 0
                            ? `${m.acceptance_passed}/${m.acceptance_total}`
                            : '-'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono-num text-ink-2">
                        {formatDuration(m.avg_duration_ms)}
                      </td>
                      <td className="px-4 py-3.5 font-mono-num text-ink-2">
                        {formatTokens(m.avg_total_tokens)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectModel(m.llm_model)}
                          className="min-h-8 rounded-md border border-line bg-bg px-3 text-xs font-medium text-ink hover:border-line-strong hover:bg-subtle"
                        >
                          查看全部任务
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          /* Single Model Cross-Task Detail View */
          <div className="space-y-4">
            <section className="rounded-md border border-line bg-surface p-4 sm:p-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-lg font-bold text-ink">{activeModel.llm_model}</h1>
                    {activeModel.harnesses.map((h) => (
                      <span
                        key={h}
                        className="rounded bg-subtle px-2 py-0.5 font-mono-num text-[11px] text-ink-2"
                      >
                        {h}
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {RANKED_TIERS.map((t) => {
                      const cnt =
                        activeModel.tier_counts[t.id as keyof typeof activeModel.tier_counts] ?? 0;
                      if (cnt === 0) return null;
                      return (
                        <span
                          key={t.id}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${t.pillClass}`}
                        >
                          <span>{t.label}</span>
                          <span className="font-mono-num">{cnt}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>

                <dl className="flex flex-wrap gap-6 font-mono-num text-xs">
                  <div>
                    <dt className="text-[11px] text-ink-3">任务数</dt>
                    <dd className="mt-0.5 text-sm font-bold text-ink">{activeModel.total_runs}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-3">总验收</dt>
                    <dd className="mt-0.5 text-sm font-bold text-ink">
                      {activeModel.acceptance_total > 0
                        ? `${activeModel.acceptance_passed}/${activeModel.acceptance_total}`
                        : '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-3">平均耗时</dt>
                    <dd className="mt-0.5 text-sm font-bold text-ink">
                      {formatDuration(activeModel.avg_duration_ms)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-3">平均 Token</dt>
                    <dd className="mt-0.5 text-sm font-bold text-ink">
                      {formatTokens(activeModel.avg_total_tokens)}
                    </dd>
                  </div>
                </dl>
              </div>
            </section>

            {/* Cross-Task Instance Cards */}
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {activeModel.entries.map((entry) => {
                const tm = getTierMeta(entry.tier);
                const previewLine = entry.tier_note || entry.summary;
                return (
                  <article
                    key={entry.instance_id}
                    className="flex flex-col rounded-md border border-line bg-surface p-3 transition-colors hover:border-line-strong"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenInstance(entry.instance_id)}
                      aria-label={`查看 ${entry.topic_title} 实例`}
                      className="block w-full text-left"
                    >
                      <InstancePreview
                        reportUrl={entry.report_url}
                        title={entry.topic_title}
                        pending={entry.status === 'pending'}
                      />
                    </button>

                    <div className="mt-2.5 flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenTopic(entry.topic_slug)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-sm font-bold text-ink hover:underline">
                          {entry.topic_title}
                        </div>
                        <div className="mt-0.5 font-mono-num text-[11px] text-ink-3">
                          {entry.harness}
                        </div>
                      </button>

                      <span
                        className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-bold ${tm.pillClass}`}
                      >
                        {tm.label}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenInstance(entry.instance_id)}
                      className="mt-2.5 grid grid-cols-4 gap-1 rounded border border-line/70 bg-subtle px-2 py-1.5 text-left font-mono-num text-[11px] transition-colors hover:border-line-strong"
                    >
                      <span className="min-w-0">
                        <span className="block text-[10px] text-ink-3">验收</span>
                        <strong
                          className={
                            entry.acceptance_total > 0 &&
                            entry.acceptance_passed === entry.acceptance_total
                              ? 'text-ok-ink'
                              : 'text-ink'
                          }
                        >
                          {entry.acceptance_total > 0
                            ? `${entry.acceptance_passed}/${entry.acceptance_total}`
                            : '-'}
                        </strong>
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[10px] text-ink-3">耗时</span>
                        <strong className="text-ink">{formatDuration(entry.duration_ms)}</strong>
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[10px] text-ink-3">Token</span>
                        <strong className="text-ink">{formatTokens(entry.total_tokens)}</strong>
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[10px] text-ink-3">产物</span>
                        <strong className="text-ink">
                          {formatBytes(entry.artifact_size_bytes)}
                        </strong>
                      </span>
                    </button>

                    {previewLine && (
                      <p title={previewLine} className="mt-2 truncate text-xs text-ink-2">
                        {previewLine}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
