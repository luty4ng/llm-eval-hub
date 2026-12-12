import { ArrowLeft, ArrowUpRight, Check, Save, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export const editorField = 'grid min-w-0 gap-2 text-sm font-medium text-ink-2';
export const editorInput = 'min-h-11 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent';
export const editorSection = 'scroll-mt-36 space-y-5 rounded-xl border border-line bg-surface p-5 outline-none sm:p-6';
export const editorButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3.5 text-sm font-semibold text-ink hover:border-line-strong hover:bg-subtle disabled:opacity-50';

type Section = { id: string; label: string; Icon: LucideIcon };
type Feedback = { kind: 'saved' | 'error'; message: string };

export function EvaluationEditor({ title, subject, status, backPath, detailPath, detailLabel,
  formId, saveLabel, busy, feedback, sections, children, onNavigate,
}: {
  title: string;
  subject?: string;
  status?: string;
  backPath: string;
  detailPath: string;
  detailLabel: string;
  formId?: string;
  saveLabel: string;
  busy?: boolean;
  feedback?: Feedback | null;
  sections: Section[];
  children: ReactNode;
  onNavigate: (path: string) => void;
}) {
  return (
    <main className="mx-auto w-full max-w-[1200px] px-4 pb-16 pt-5 sm:px-6 sm:pt-8">
      <button
        type="button"
        className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-ink-2 hover:text-ink"
        onClick={() => onNavigate(backPath)}
      >
        <ArrowLeft size={16} aria-hidden="true" /> 返回评测看板
      </button>
      <header className="my-4 sm:my-5">
        <h1 className="text-3xl font-bold tracking-tight text-ink">{title}</h1>
        {subject && <p className="mt-2 max-w-prose break-words text-sm leading-relaxed text-ink-2">{subject}</p>}
      </header>

      <div className="sticky top-0 z-10 -mx-1 flex min-h-16 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-y border-line bg-bg px-1 py-2 [@media(min-width:48rem)_and_(min-height:32rem)]:top-[59px]">
        <div className={'flex min-w-0 flex-1 items-center gap-2 text-sm' + (
          feedback?.kind === 'error' ? ' order-last basis-full py-1 sm:order-first sm:basis-0 sm:py-0' : ''
        )}>
          {feedback ? (
            <p role={feedback.kind === 'error' ? 'alert' : 'status'}
              className={feedback.kind === 'error' ? 'break-words text-err-ink' : 'flex items-center gap-1.5 text-ok-ink'}>
              {feedback.kind === 'saved' && <Check size={16} className="shrink-0" aria-hidden="true" />}
              {feedback.message}
            </p>
          ) : status ? <span className="text-ink-2">{status}</span> : null}
        </div>
        <div className="ml-auto flex shrink-0 gap-2">
          <button type="button" className={editorButton} onClick={() => onNavigate(detailPath)}>
            {detailLabel} <ArrowUpRight size={14} aria-hidden="true" />
          </button>
          {formId && (
            <button type="submit" form={formId} disabled={busy}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-bold text-accent-ink hover:bg-accent-hover disabled:opacity-50">
              <Save size={16} aria-hidden="true" /> {busy ? '保存中…' : saveLabel}
            </button>
          )}
        </div>
      </div>

      <div className={'mt-5 grid min-w-0 gap-5 ' + (sections.length ? 'lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8' : '')}>
        {sections.length > 0 && (
          <nav aria-label="编辑分区"
            className="grid grid-cols-[repeat(auto-fit,minmax(4rem,1fr))] gap-1 self-start sm:flex sm:flex-wrap sm:gap-x-2 lg:sticky lg:top-36 lg:flex-col">
            {sections.map(({ id, label, Icon }) => (
              <button key={id} type="button"
                className="inline-flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-md px-1 text-center text-xs font-medium text-ink-2 hover:bg-subtle hover:text-ink sm:flex-row sm:justify-start sm:gap-2 sm:px-2.5 sm:text-sm"
                onClick={() => {
                  const section = document.getElementById(id);
                  section?.focus({ preventScroll: true });
                  section?.scrollIntoView({ block: 'start' });
                }}>
                <Icon size={16} className="shrink-0 text-ink-3" aria-hidden="true" /> {label}
              </button>
            ))}
          </nav>
        )}
        {children}
      </div>
    </main>
  );
}
