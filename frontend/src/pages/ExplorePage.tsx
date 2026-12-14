import { ListFilter } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type GuestPublic, type TopicCard, type UserPublic } from '../api';
import { TOPIC_CATEGORIES } from '../categories';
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
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() =>
    TOPIC_CATEGORIES.map((category) => category.id),
  );
  const [filterOpen, setFilterOpen] = useState(false);

  const tabRailRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);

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

  const allCategoriesSelected = selectedCategories.length === TOPIC_CATEGORIES.length;
  const visibleTopics = allCategoriesSelected
    ? topics
    : topics.filter((topic) => selectedCategories.includes(topic.category));

  const activeSlug =
    selectedSlug && visibleTopics.some((t) => t.slug === selectedSlug)
      ? selectedSlug
      : (visibleTopics[0]?.slug ?? (allCategoriesSelected ? (selectedSlug ?? null) : null));

  useEffect(() => {
    if (!filterOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [filterOpen]);

  function toggleCategory(id: string) {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return TOPIC_CATEGORIES.map((category) => category.id).filter((cid) => next.has(cid));
    });
  }

  function selectAllCategories() {
    setSelectedCategories(TOPIC_CATEGORIES.map((category) => category.id));
  }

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
  }, [visibleTopics.length, updateScrollEdges]);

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
              {visibleTopics.map((topic) => {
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

          <div ref={filterRef} className="relative shrink-0">
            <button
              type="button"
              aria-label={
                allCategoriesSelected
                  ? '按分类筛选主题'
                  : `按分类筛选主题（已选 ${selectedCategories.length}/${TOPIC_CATEGORIES.length}）`
              }
              title="按分类筛选主题"
              aria-haspopup="true"
              aria-expanded={filterOpen}
              aria-controls="topic-category-filter"
              onClick={() => setFilterOpen((open) => !open)}
              className={`relative inline-flex h-10 w-9 items-center justify-center rounded-md border transition-colors ${
                allCategoriesSelected
                  ? 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                  : 'border-accent bg-accent-soft text-accent-soft-ink'
              }`}
            >
              <ListFilter size={16} aria-hidden="true" />
              {!allCategoriesSelected && (
                <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-mono-num text-[9px] font-bold leading-none text-accent-ink">
                  {selectedCategories.length}
                </span>
              )}
            </button>

            {filterOpen && (
              <div
                id="topic-category-filter"
                role="group"
                aria-label="按分类筛选主题"
                className="absolute right-0 top-full z-30 mt-1.5 w-44 rounded-md border border-line-strong bg-surface p-1.5 shadow-xl"
              >
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-xs font-semibold text-ink">分类筛选</span>
                  <button
                    type="button"
                    onClick={selectAllCategories}
                    disabled={allCategoriesSelected}
                    className="text-[11px] font-medium text-accent-soft-ink hover:underline disabled:cursor-default disabled:text-ink-3 disabled:no-underline"
                  >
                    全选
                  </button>
                </div>
                {TOPIC_CATEGORIES.map((category) => {
                  const checked = selectedCategories.includes(category.id);
                  return (
                    <label
                      key={category.id}
                      className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 text-xs font-medium text-ink transition-colors hover:bg-subtle"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCategory(category.id)}
                        className="h-4 w-4 cursor-pointer accent-[var(--accent)]"
                      />
                      <span>{category.label}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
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
              {topics.length > 0 && !allCategoriesSelected
                ? '当前筛选下无主题'
                : searchQuery.trim()
                  ? '无匹配主题'
                  : '暂无评测主题'}
            </h2>
            {topics.length > 0 && !allCategoriesSelected ? (
              <button
                type="button"
                onClick={selectAllCategories}
                className="mt-4 min-h-9 rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
              >
                重置筛选
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenCreateTopic}
                className="mt-4 min-h-9 rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
              >
                新建评测主题
              </button>
            )}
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
