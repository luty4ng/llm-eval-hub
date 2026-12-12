import { useEffect, useState, type FormEvent } from 'react';
import { api, type AcceptanceResultItem, type InstanceDetail } from '../api';

const fieldClass = 'grid min-w-0 gap-1.5 text-xs font-medium text-ink-2';
const inputClass = 'min-h-10 w-full rounded-md border border-line bg-subtle px-3 py-2 text-sm text-ink focus:border-line-strong focus:outline-none';
const cardClass = 'space-y-4 rounded-md border border-line bg-surface p-4 sm:p-5';
const buttonClass = 'min-h-9 rounded-md border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-subtle disabled:opacity-50';
const telemetry = [
  { name: 'duration_ms', label: '耗时（秒）', step: '0.001' },
  { name: 'input_tokens', label: '输入 Tokens', step: '1' },
  { name: 'output_tokens', label: '输出 Tokens', step: '1' },
  { name: 'cached_tokens', label: '缓存 Tokens', step: '1' },
  { name: 'total_tokens', label: '总 Tokens', step: '1' },
  { name: 'cost_usd', label: '费用（USD）', step: 'any' },
  { name: 'artifact_size_bytes', label: '产物大小（字节）', step: '1' },
] as const;

function InstanceEditor({ instance, onSaved }: {
  instance: InstanceDetail;
  onSaved: (detail: InstanceDetail) => void;
}) {
  const [checklist, setChecklist] = useState(instance.acceptance_results);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function changeItem(index: number, patch: Partial<AcceptanceResultItem>) {
    setChecklist((items) => items.map((item, i) => i === index ? { ...item, ...patch } : item));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    fields.set('expected_updated_at', instance.updated_at);

    for (const name of ['title', 'harness', 'llm_model', 'summary'] as const) {
      const value = String(fields.get(name) ?? '').trim();
      if (value === instance[name]) fields.delete(name);
      else fields.set(name, value);
    }
    for (const { name } of telemetry) {
      const raw = String(fields.get(name) ?? '').trim();
      fields.delete(name);
      if (name === 'cost_usd' && !raw) {
        if (instance.cost_usd !== null) fields.set('clear_cost', 'true');
        continue;
      }
      const value = name === 'duration_ms' ? Math.round(Number(raw) * 1000) : Number(raw);
      if (value !== instance[name]) fields.set(name, String(value));
    }
    for (const name of ['report_file', 'source_file', 'trajectory_file']) {
      const file = fields.get(name);
      if (!(file instanceof File) || !file.name) fields.delete(name);
    }
    if (checklist !== instance.acceptance_results) {
      fields.set('acceptance_results', JSON.stringify(checklist.map((item) => ({
        ...item,
        title: item.title.trim(),
        note: item.note.trim(),
      }))));
    }
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.editInstance(instance.id, fields));
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存评测失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save}>
      <fieldset disabled={busy} className="space-y-4" aria-label="编辑评测内容">
        <section className={cardClass}>
          <h2 className="text-sm font-bold">基本信息</h2>
          <label className={fieldClass}>
            标题
            <input className={inputClass} name="title" defaultValue={instance.title} required maxLength={100} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={fieldClass}>
              Harness
              <input className={inputClass} name="harness" defaultValue={instance.harness} required maxLength={64} />
            </label>
            <label className={fieldClass}>
              模型
              <input className={inputClass} name="llm_model" defaultValue={instance.llm_model} required maxLength={80} />
            </label>
          </div>
          <label className={fieldClass}>
            评测描述
            <textarea className={inputClass} name="summary" defaultValue={instance.summary} maxLength={2000} rows={4} />
          </label>
        </section>

        <section className={cardClass}>
          <h2 className="text-sm font-bold">运行数据</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {telemetry.map(({ name, label, step }) => (
              <label key={name} className={fieldClass}>
                {label}
                <input
                  className={inputClass}
                  name={name}
                  type="number"
                  min="0"
                  step={step}
                  required={name !== 'cost_usd'}
                  defaultValue={name === 'duration_ms' ? instance.duration_ms / 1000 : (instance[name] ?? '')}
                />
              </label>
            ))}
          </div>
        </section>

        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">验收结果</h2>
            <button type="button" className={buttonClass}
              onClick={() => setChecklist((items) => [...items, { title: '', passed: false, score: null, note: '' }])}>
              添加验收项
            </button>
          </div>
          {checklist.length === 0 && <p className="text-xs text-ink-3">暂无验收项。</p>}
          {checklist.map((item, index) => (
            <fieldset key={index} className="space-y-2 rounded-md border border-line px-3 pb-3">
              <legend className="px-1 text-xs font-semibold text-ink-2">验收项 {index + 1}</legend>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
                <label className={fieldClass}>
                  检查内容
                  <input className={inputClass} value={item.title} required
                    onChange={(event) => changeItem(index, { title: event.target.value })} />
                </label>
                <label className={fieldClass}>
                  分数
                  <input className={inputClass} type="number" step="any" value={item.score ?? ''}
                    onChange={(event) => changeItem(index, { score: event.target.value ? Number(event.target.value) : null })} />
                </label>
              </div>
              <label className={fieldClass}>
                备注
                <input className={inputClass} value={item.note}
                  onChange={(event) => changeItem(index, { note: event.target.value })} />
              </label>
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs font-medium text-ink-2">
                  <input type="checkbox" checked={item.passed} onChange={(event) => changeItem(index, { passed: event.target.checked })} />
                  通过
                </label>
                <button type="button" className={buttonClass} aria-label={'移除验收项 ' + (index + 1)}
                  onClick={() => setChecklist((items) => items.filter((_, i) => i !== index))}>
                  移除
                </button>
              </div>
            </fieldset>
          ))}
        </section>

        <section className={cardClass}>
          <h2 className="text-sm font-bold">评测产物</h2>
          <p className="text-xs text-ink-2">选择新文件可替换原有产物，留空保留当前文件。</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { name: 'report_file', label: 'HTML 报告', present: Boolean(instance.report_url), accept: '.html,.htm,.zip' },
              { name: 'source_file', label: '源码', present: instance.has_source },
              { name: 'trajectory_file', label: '运行轨迹', present: instance.has_trajectory, accept: '.json,.jsonl,.txt,.log' },
            ].map(({ name, label, present, accept }) => (
              <label key={name} className={fieldClass}>
                {label} · {present ? '已上传' : '未上传'}
                <input className={inputClass} type="file" name={name} accept={accept} />
              </label>
            ))}
          </div>
        </section>

        {error && <p role="alert" className="text-sm text-err-ink">{error}</p>}
        <button type="submit" className="min-h-10 rounded-md bg-accent px-5 text-sm font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50">
          {busy ? '正在保存…' : '保存评测'}
        </button>
      </fieldset>
    </form>
  );
}

export function EditInstancePage({ id, onNavigate }: { id: string; onNavigate: (path: string) => void }) {
  const [instance, setInstance] = useState<InstanceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let cancelled = false;
    api.getInstance(id).then(
      (data) => {
        if (cancelled) return;
        if (data.can_edit) setInstance(data);
        else setError('仅评测创建者可编辑。');
      },
      (err: Error) => { if (!cancelled) setError(err.message); },
    );
    return () => { cancelled = true; };
  }, [id]);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-20 pt-6 sm:px-6">
      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" className={buttonClass} onClick={() => onNavigate('/dashboard')}>返回个人看板</button>
        <button type="button" className={buttonClass} onClick={() => onNavigate('/instances/' + encodeURIComponent(id))}>查看评测</button>
      </div>
      <h1 className="font-display text-2xl font-bold">编辑评测</h1>
      <div className="mt-4 space-y-3">
        {error ? <p role="alert" className="text-sm text-err-ink">{error}</p> : instance ? (
          <>
            <p className="break-words text-sm text-ink-2">{instance.topic_title}</p>
            {saved && <p role="status" className="text-sm text-ok-ink">评测已保存。</p>}
            <InstanceEditor key={instance.updated_at} instance={instance} onSaved={(detail) => {
              setInstance(detail);
              setSaved(true);
            }} />
          </>
        ) : <p role="status" className="text-sm text-ink-2">正在加载评测…</p>}
      </div>
    </main>
  );
}
