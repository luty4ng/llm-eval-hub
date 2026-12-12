import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type GuestPublic, type TopicCard, type UserPublic } from '../api';
import { TopicWorkspace } from '../components/TopicWorkspace';

interface ExplorePageProps {
  selectedSlug: string | null;
  searchQuery: string;
  refreshKey: number;
  user: UserPublic | null;
  guest: GuestPublic | null;
  onSelectTopic: (slug: string) => void;
  onOpenInstance: (id: string) => void;
  onEditTopic: (slug: string) => void;
  onOpenCreateTopic: () => void;
  onActorMayHaveChanged: () => void;
  onToast: (message: string) => void;
}

export function ExplorePage({
  selectedSlug,
  searchQuery,
  refreshKey,
  user,
  guest,
  onSelectTopic,
  onOpenInstance,
  onEditTopic,
  onOpenCreateTopic,
  onActorMayHaveChanged,
  onToast,
}: ExplorePageProps) {
  const [topics, setTopics] = useState<TopicCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [listBump, setListBump] = useState(0);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const tabRailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      api
        .listTopics({
          q: searchQuery.trim() || undefined,
          sort: 'recent',
          limit: 60,
        })
        .then((res) => {
          if (cancelled) return;
          setTopics(res.items);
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
  }, [searchQuery, refreshKey, retryCount, listBump]);

  const activeSlug =
    selectedSlug && topics.some((t) => t.slug === selectedSlug)
      ? selectedSlug
      : (topics[0]?.slug ?? selectedSlug ?? null);

  const updateScrollEdges = useCallback(() => {
    const el = tabRailRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  // Native non-passive wheel listener: vertical wheel scrolls topic tabs horizontally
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
  }, [topics.length, updateScrollEdges]);

  // Keep active tab visible inside scroll rail
  useEffect(() => {
    const el = tabRailRef.current;
    if (!el || !activeSlug) return;
    const activeBtn = el.querySelector<HTMLButtonElement>(
      `button[data-topic-slug="${CSS.escape(activeSlug)}"]`,
    );
    activeBtn?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeSlug]);

  function nudgeTabs(direction: -1 | 1) {
    const el = tabRailRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 280, behavior: 'smooth' });
  }

  return (
    <main className="mx-auto max-w-[1200px] px-4 pb-20 pt-4 sm:px-6">
      {/* Centered Horizontal Wheel-Scrollable Topic Tabs */}
      <section aria-label="评测主题切换">
        <div className="relative flex items-center gap-1.5">
          {canScrollLeft && (
            <button
              type="button"
              aria-label="向左滚动主题"
              onClick={() => nudgeTabs(-1)}
              className="inline-flex h-10 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-sm font-bold text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
            >
              ‹
            </button>
          )}

          <div
            ref={tabRailRef}
            role="tablist"
            aria-label="评测主题列表"
            data-topic-tab-rail="true"
            className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center overflow-x-auto py-0.5"
          >
            <div className="mx-auto flex flex-nowrap items-center gap-2">
              {topics.map((topic) => {
                const active = topic.slug === activeSlug;
                return (
                  <button
                    key={topic.id}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    data-topic-slug={topic.slug}
                    onClick={() => onSelectTopic(topic.slug)}
                    className={`inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border px-3.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-accent bg-accent-soft text-accent-soft-ink'
                        : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    <span>{topic.title}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono-num text-[10px] font-semibold ${
                        active ? 'bg-accent text-accent-ink' : 'bg-subtle text-ink-3'
                      }`}
                    >
                      {topic.instance_count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {canScrollRight && (
            <button
              type="button"
              aria-label="向右滚动主题"
              onClick={() => nudgeTabs(1)}
              className="inline-flex h-10 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-sm font-bold text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
            >
              ›
            </button>
          )}
        </div>
      </section>

      {/* Active Topic TierBoard & Comments */}
      <div className="mt-4">
        {error ? (
          <div className="rounded-md border border-err-border bg-err-bg p-6 text-center">
            <p role="alert" className="text-sm font-semibold text-err-ink">
              {error}
            </p>
            <button
              type="button"
              onClick={() => setRetryCount((n) => n + 1)}
              className="mt-3 min-h-9 rounded-md border border-line bg-surface px-4 text-xs font-semibold text-ink"
            >
              重试
            </button>
          </div>
        ) : loading && topics.length === 0 ? (
          <div
            role="status"
            className="rounded-md border border-line bg-surface p-10 text-center text-xs text-ink-3"
          >
            加载中...
          </div>
        ) : !activeSlug ? (
          <div className="rounded-md border border-dashed border-line bg-surface px-6 py-14 text-center">
            <h2 className="text-sm font-bold text-ink">
              {searchQuery.trim() ? '无匹配主题' : '暂无评测主题'}
            </h2>
            <button
              type="button"
              onClick={onOpenCreateTopic}
              className="mt-4 min-h-9 rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              新建评测主题
            </button>
          </div>
        ) : (
          <TopicWorkspace
            key={activeSlug}
            slug={activeSlug}
            user={user}
            guest={guest}
            refreshKey={refreshKey}
            onOpenInstance={onOpenInstance}
            onEditTopic={onEditTopic}
            onTopicDeleted={(deletedSlug) => {
              const remaining = topics.filter((t) => t.slug !== deletedSlug);
              setTopics(remaining);
              setListBump((n) => n + 1);
              if (remaining[0]) onSelectTopic(remaining[0].slug);
            }}
            onTopicDataChanged={() => setListBump((n) => n + 1)}
            onActorMayHaveChanged={onActorMayHaveChanged}
            onToast={onToast}
          />
        )}
      </div>
    </main>
  );
}
