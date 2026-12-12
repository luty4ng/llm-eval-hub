import {
  ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Clock3,
  FolderOpen, Layers3, LayoutGrid, PencilLine,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  api, formatDuration, formatRelativeTime, formatTokens,
  type DashboardInstance, type DashboardPageData, type DashboardTopic,
} from '../api';

export type DashboardView = 'instances' | 'topics';
type Navigate = (path: string) => void;
type PageResult =
  | { view: 'instances'; data: DashboardPageData<DashboardInstance> }
  | { view: 'topics'; data: DashboardPageData<DashboardTopic> };

const control = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-line px-3 text-sm font-semibold text-ink transition-colors hover:border-line-strong hover:bg-subtle disabled:pointer-events-none disabled:opacity-45';
const grid = 'grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3';
const card = 'flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-surface px-5 pt-5 transition-colors hover:border-line-strong focus-within:border-line-strong';
const labels: Record<string, string> = {
  general: '通用', game_dev: '游戏开发', shader: '着色器', frontend: '前端',
  algorithm: '算法', fullstack: '全栈', tooling: '开发工具',
};

function CardActions({ path, title, updatedAt, onNavigate }: {
  path: string; title: string; updatedAt: string; onNavigate: Navigate;
}) {
  return (
    <div className="mt-auto flex min-h-16 items-center justify-between gap-2 border-t border-line">
      <time dateTime={updatedAt} className="flex min-w-0 items-center gap-1.5 text-xs text-ink-3">
        <Clock3 size={14} aria-hidden="true" />
        <span className="truncate">更新于 {formatRelativeTime(updatedAt)}</span>
      </time>
      <button
        type="button"
        onClick={() => onNavigate(path + '/edit')}
        aria-label={'编辑 ' + title}
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold text-accent-soft-ink hover:bg-accent-soft"
      >
        <PencilLine size={15} aria-hidden="true" /> 编辑
      </button>
    </div>
  );
}

function InstanceCard({ item, onNavigate }: { item: DashboardInstance; onNavigate: Navigate }) {
  const path = '/instances/' + encodeURIComponent(item.id);
  const submitted = item.status === 'submitted';
  return (
    <article className={card}>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-ink-2">
          <FolderOpen size={15} className="shrink-0" aria-hidden="true" />
          <span className="truncate" title={item.topic_title}>{item.topic_title}</span>
        </p>
        <span className={'shrink-0 rounded px-2 py-1 text-xs font-medium ' + (submitted ? 'bg-ok-bg text-ok-ink' : 'bg-warn-bg text-warn-ink')}>
          {submitted ? '已提交' : '待提交'}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-base font-bold leading-snug text-ink">
          <button type="button" onClick={() => onNavigate(path)}
            className="flex w-full items-start gap-2 rounded-sm py-0.5 text-left underline-offset-4 hover:underline">
            <span className="flex-1 [overflow-wrap:anywhere]">{item.title}</span>
            <ArrowUpRight size={16} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
          </button>
        </h2>
        <p className="mt-2 break-words text-sm text-ink-2">{item.llm_model} <span className="text-ink-3">· {item.harness}</span></p>
        {item.summary && <p className="mt-3 line-clamp-2 break-words text-sm leading-relaxed text-ink-3">{item.summary}</p>}
      </div>
      {submitted && (
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-medium">
          <div className="flex items-baseline gap-1.5">
            <dt className="text-ink-3">耗时</dt><dd className="font-mono-num text-ink">{formatDuration(item.duration_ms)}</dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="text-ink-3">Tokens</dt><dd className="font-mono-num text-ink">{formatTokens(item.total_tokens)}</dd>
          </div>
        </dl>
      )}
      <CardActions path={path} title={item.title} updatedAt={item.updated_at} onNavigate={onNavigate} />
    </article>
  );
}

function TopicCard({ item, onNavigate }: { item: DashboardTopic; onNavigate: Navigate }) {
  const path = '/t/' + encodeURIComponent(item.slug);
  return (
    <article className={card}>
      <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-2">
        <span className="flex min-w-0 items-center gap-1.5">
          <Layers3 size={15} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{labels[item.category] ?? item.category}</span>
        </span>
        <span className="shrink-0 font-mono-num">{item.instance_count} 条评测</span>
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-base font-bold leading-snug text-ink">
          <button type="button" onClick={() => onNavigate(path)}
            className="flex w-full items-start gap-2 rounded-sm py-0.5 text-left underline-offset-4 hover:underline">
            <span className="flex-1 [overflow-wrap:anywhere]">{item.title}</span>
            <ArrowUpRight size={16} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
          </button>
        </h2>
        {item.summary && <p className="mt-3 line-clamp-2 break-words text-sm leading-relaxed text-ink-2">{item.summary}</p>}
      </div>
      <CardActions path={path} title={item.title} updatedAt={item.updated_at} onNavigate={onNavigate} />
    </article>
  );
}

export function DashboardPage({ view, onNavigate, onCreateTopic }: {
  view: DashboardView; onNavigate: Navigate; onCreateTopic: () => void;
}) {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<PageResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    const request: Promise<PageResult> = view === 'instances'
      ? api.listMyInstances(page).then((data) => ({ view, data }))
      : api.listMyTopics(page).then((data) => ({ view, data }));
    request.then(
      (data) => { if (!stale) setResult(data); },
      (err: Error) => { if (!stale) setError(err.message); },
    );
    return () => { stale = true; };
  }, [view, page, attempt]);

  function goToPage(nextPage: number) {
    setResult(null);
    setError(null);
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  const data = result?.data;
  const isInstances = view === 'instances';
  return (
    <main className="mx-auto w-full max-w-[1200px] px-4 pb-16 pt-7 sm:px-6 sm:pt-10">
      <h1 className="text-3xl font-bold tracking-tight text-ink">评测看板</h1>
      <div className="mt-5 flex flex-wrap items-end justify-between gap-x-4 border-b border-line">
        <nav aria-label="评测看板视图" className="flex gap-3 sm:gap-5">
          {[
            { value: 'instances', label: '评测实例', path: '/dashboard', Icon: LayoutGrid },
            { value: 'topics', label: '我的主题', path: '/dashboard/topics', Icon: Layers3 },
          ].map(({ value, label, path, Icon }) => (
            <button
              key={value} type="button" aria-current={view === value ? 'page' : undefined}
              onClick={() => onNavigate(path)}
              className={'-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-1 text-sm font-semibold transition-colors ' + (
                value === view ? 'border-accent text-accent-soft-ink' : 'border-transparent text-ink-2 hover:text-ink'
              )}
            >
              <Icon size={16} aria-hidden="true" /> {label}
            </button>
          ))}
        </nav>
        {data && <p className="pb-3 text-xs tabular-nums text-ink-3">共 {data.total} 条</p>}
      </div>

      <section className="mt-5" aria-label={isInstances ? '我的评测实例' : '我的主题列表'}>
        {error ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-err-border bg-err-bg p-5">
            <p role="alert" className="text-sm text-err-ink">{error}</p>
            <button type="button" className={control} onClick={() => { setError(null); setAttempt((n) => n + 1); }}>重新加载</button>
          </div>
        ) : !result ? (
          <div role="status" className={grid}>
            <span className="sr-only">正在加载…</span>
            {[0, 1, 2].map((slot) => (
              <div key={slot} aria-hidden="true" className="space-y-4 rounded-xl border border-line bg-surface p-5">
                <div className="h-3 w-24 rounded bg-subtle" />
                <div className="h-5 w-4/5 rounded bg-subtle" />
                <div className="h-3 w-3/5 rounded bg-subtle" />
                <div className="border-t border-line pt-4"><div className="h-3 w-20 rounded bg-subtle" /></div>
              </div>
            ))}
          </div>
        ) : !result.data.items.length ? (
          <div className="rounded-xl border border-line bg-surface px-5 py-10 text-center sm:py-14">
            <FolderOpen size={28} className="mx-auto mb-4 text-ink-3" aria-hidden="true" />
            <h2 className="text-base font-bold text-ink">{isInstances ? '还没有评测实例' : '还没有创建主题'}</h2>
            <p className="mt-2 text-sm text-ink-2">{isInstances ? '先选择一个主题，再添加评测实例。' : '创建主题后，就可以在这里维护提示词和验收标准。'}</p>
            <button type="button" className={control + ' mt-4'} onClick={isInstances ? () => onNavigate('/') : onCreateTopic}>
              {isInstances ? '浏览评测主题' : '新建主题'} <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className={grid}>
            {result.view === 'instances'
              ? result.data.items.map((item) => <InstanceCard key={item.id} item={item} onNavigate={onNavigate} />)
              : result.data.items.map((item) => <TopicCard key={item.slug} item={item} onNavigate={onNavigate} />)}
          </div>
        )}
        {data && data.page_count > 1 && (
          <nav aria-label="评测看板分页" className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button type="button" className={control} disabled={data.page === 1} onClick={() => goToPage(data.page - 1)}>
              <ChevronLeft size={16} aria-hidden="true" /> 上一页
            </button>
            <span className="px-1 text-sm tabular-nums text-ink-2">{data.page} / {data.page_count}</span>
            <button type="button" className={control} disabled={data.page === data.page_count} onClick={() => goToPage(data.page + 1)}>
              下一页 <ChevronRight size={16} aria-hidden="true" />
            </button>
          </nav>
        )}
      </section>
    </main>
  );
}
