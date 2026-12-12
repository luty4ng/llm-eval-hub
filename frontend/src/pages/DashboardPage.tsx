import { useEffect, useState } from 'react';
import { api, formatRelativeTime, type MyInstancesPage } from '../api';

const buttonClass = 'min-h-9 rounded-md border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-subtle disabled:opacity-50';

export function DashboardPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<MyInstancesPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.listMyInstances(page).then(
      (data) => { if (!cancelled) setResult(data); },
      (err: Error) => { if (!cancelled) setError(err.message); },
    );
    return () => { cancelled = true; };
  }, [page]);

  function goToPage(nextPage: number) {
    setResult(null);
    setError(null);
    setPage(nextPage);
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-20 pt-6 sm:px-6">
      <h1 className="font-display text-2xl font-bold text-ink">个人看板</h1>
      <section aria-labelledby="my-instances-heading" className="mt-5 overflow-hidden rounded-md border border-line bg-surface">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
          <h2 id="my-instances-heading" className="text-sm font-bold text-ink">我的评测</h2>
          {result && <span className="text-xs text-ink-3">共 {result.total} 条</span>}
        </div>
        {error ? (
          <p role="alert" className="p-4 text-sm text-err-ink">{error}</p>
        ) : !result ? (
          <p role="status" className="p-4 text-sm text-ink-2">正在加载我的评测…</p>
        ) : result.items.length === 0 ? (
          <div className="space-y-3 p-5">
            <p className="text-sm text-ink-2">你还没有创建评测。</p>
            <button type="button" onClick={() => onNavigate('/')} className={buttonClass}>浏览评测主题</button>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {result.items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onNavigate('/instances/' + encodeURIComponent(item.id))}
                    className="break-words text-left text-sm font-bold text-ink hover:underline"
                  >
                    {item.title}
                  </button>
                  <p className="mt-1 break-words text-xs text-ink-2">
                    {item.topic_title} · {item.llm_model} · {item.harness}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-3">
                    {item.status === 'submitted' ? '已提交' : '待提交'} · {formatRelativeTime(item.updated_at)}更新
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={'编辑 ' + item.title}
                  onClick={() => onNavigate('/instances/' + encodeURIComponent(item.id) + '/edit')}
                  className={buttonClass}
                >
                  编辑
                </button>
              </li>
            ))}
          </ul>
        )}
        {result && result.page_count > 1 && (
          <nav aria-label="评测分页" className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
            <button type="button" className={buttonClass} disabled={result.page === 1}
              onClick={() => goToPage(result.page - 1)}>上一页</button>
            <span className="text-xs text-ink-2">{result.page} / {result.page_count}</span>
            <button type="button" className={buttonClass} disabled={result.page === result.page_count}
              onClick={() => goToPage(result.page + 1)}>下一页</button>
          </nav>
        )}
      </section>
    </main>
  );
}
