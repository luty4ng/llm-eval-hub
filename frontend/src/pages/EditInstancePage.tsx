import { Activity, ClipboardCheck, Files, PencilLine } from 'lucide-react';
import { EvaluationEditor, editorButton, editorField, editorInput, editorSection } from '../components/EvaluationEditor';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type AcceptanceResultItem, type InstanceDetail } from '../api';

const sections = [
  { id: 'instance-basics', label: '基本信息', Icon: PencilLine },
  { id: 'instance-metrics', label: '运行数据', Icon: Activity },
  { id: 'instance-checklist', label: '验收结果', Icon: ClipboardCheck },
  { id: 'instance-files', label: '评测产物', Icon: Files },
];
const telemetry = [
  { name: 'duration_ms', label: '耗时（秒）', step: '0.001' },
  { name: 'input_tokens', label: '输入 Tokens', step: '1' },
  { name: 'output_tokens', label: '输出 Tokens', step: '1' },
  { name: 'cached_tokens', label: '缓存 Tokens', step: '1' },
  { name: 'total_tokens', label: '总 Tokens', step: '1' },
  { name: 'cost_usd', label: '费用（USD）', step: 'any' },
  { name: 'artifact_size_bytes', label: '产物大小（字节）', step: '1' },
] as const;

function InstanceEditor({ instance, saved, onSaved, onNavigate }: {
  instance: InstanceDetail;
  saved: boolean;
  onSaved: (detail: InstanceDetail) => void;
  onNavigate: (path: string) => void;
}) {
  const [checklist, setChecklist] = useState(instance.acceptance_results);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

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
    <EvaluationEditor
      title="编辑评测"
      subject={instance.title === instance.topic_title ? instance.title : instance.title + ' · ' + instance.topic_title}
      status={dirty ? '修改尚未保存' : instance.status === 'submitted' ? '已提交' : '待提交'}
      backPath="/dashboard"
      detailPath={'/instances/' + encodeURIComponent(instance.id)}
      detailLabel="查看评测"
      formId="edit-instance-form"
      saveLabel="保存评测"
      busy={busy}
      feedback={error ? { kind: 'error', message: error } : saved && !dirty ? { kind: 'saved', message: '评测已保存。' } : null}
      sections={sections}
      onNavigate={onNavigate}
    >
      <form id="edit-instance-form" className="min-w-0" onSubmit={save} onChange={() => { setDirty(true); setError(null); }}>
        <fieldset disabled={busy} className="space-y-4" aria-label="编辑评测内容">
          <section id="instance-basics" tabIndex={-1} className={editorSection}>
            <h2 className="text-lg font-bold tracking-tight text-ink">基本信息</h2>
            <label className={editorField}>
              标题
              <input className={editorInput} name="title" defaultValue={instance.title} required maxLength={100} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={editorField}>
                Harness
                <input className={editorInput} name="harness" defaultValue={instance.harness} required maxLength={64} />
              </label>
              <label className={editorField}>
                模型
                <input className={editorInput} name="llm_model" defaultValue={instance.llm_model} required maxLength={80} />
              </label>
            </div>
            <div className={editorField}>
              <label htmlFor="instance-summary">评测描述</label>
              <textarea id="instance-summary" className={editorInput} name="summary" defaultValue={instance.summary} maxLength={2000} rows={4} />
            </div>
          </section>

          <section id="instance-metrics" tabIndex={-1} className={editorSection}>
            <h2 className="text-lg font-bold tracking-tight text-ink">运行数据</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {telemetry.map(({ name, label, step }) => (
                <label key={name} className={editorField}>
                  {label}
                  <input
                    className={editorInput}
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

          <section id="instance-checklist" tabIndex={-1} className={editorSection}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold tracking-tight text-ink">验收结果</h2>
              <button type="button" className={editorButton}
                onClick={() => { setDirty(true); setChecklist((items) => [...items, { title: '', passed: false, score: null, note: '' }]); }}>
                添加验收项
              </button>
            </div>
            {checklist.length === 0 && <p className="text-xs text-ink-3">暂无验收项。</p>}
            {checklist.map((item, index) => (
              <fieldset key={index} className="min-w-0 space-y-3 border-t border-line pt-3">
                <legend className="px-1 text-xs font-semibold text-ink-2">验收项 {index + 1}</legend>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
                  <label className={editorField}>
                    检查内容
                    <input className={editorInput} value={item.title} required
                      onChange={(event) => changeItem(index, { title: event.target.value })} />
                  </label>
                  <label className={editorField}>
                    分数
                    <input className={editorInput} type="number" step="any" value={item.score ?? ''}
                      onChange={(event) => changeItem(index, { score: event.target.value ? Number(event.target.value) : null })} />
                  </label>
                </div>
                <label className={editorField}>
                  备注
                  <input className={editorInput} value={item.note}
                    onChange={(event) => changeItem(index, { note: event.target.value })} />
                </label>
                <div className="flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-xs font-medium text-ink-2">
                    <input type="checkbox" checked={item.passed} onChange={(event) => changeItem(index, { passed: event.target.checked })} />
                    通过
                  </label>
                  <button type="button" className={editorButton} aria-label={'移除验收项 ' + (index + 1)}
                    onClick={() => { setDirty(true); setChecklist((items) => items.filter((_, i) => i !== index)); }}>
                    移除
                  </button>
                </div>
              </fieldset>
            ))}
          </section>

          <section id="instance-files" tabIndex={-1} className={editorSection}>
            <h2 className="text-lg font-bold tracking-tight text-ink">评测产物</h2>
            <p className="text-xs text-ink-2">选择新文件可替换原有产物，留空保留当前文件。</p>
            <div className="divide-y divide-line">
              {[
                { name: 'report_file', label: 'HTML 报告', present: Boolean(instance.report_url), accept: '.html,.htm,.zip' },
                { name: 'source_file', label: '源码', present: instance.has_source },
                { name: 'trajectory_file', label: '运行轨迹', present: instance.has_trajectory, accept: '.json,.jsonl,.txt,.log' },
              ].map(({ name, label, present, accept }) => (
                <label key={name} className="grid min-w-0 items-center gap-2 py-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
                  <span className="grid gap-0.5 text-sm font-semibold text-ink">{label}
                    <span className="text-xs font-medium text-ink-3">{present ? '已上传' : '未上传'}</span>
                  </span>
                  <input className="min-h-11 min-w-0 w-full rounded-lg border border-line bg-bg text-sm text-ink-2 file:mr-3 file:min-h-11 file:cursor-pointer file:border-r file:border-line file:bg-subtle file:px-3 file:text-sm file:font-semibold file:text-ink hover:file:bg-surface-hover"
                    type="file" name={name} accept={accept} />
                </label>
              ))}
            </div>
          </section>

        </fieldset>
      </form>
    </EvaluationEditor>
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

  if (instance) {
    return <InstanceEditor key={instance.updated_at} instance={instance} saved={saved} onNavigate={onNavigate}
      onSaved={(detail) => {
        setInstance(detail);
        setSaved(true);
      }} />;
  }
  return (
    <EvaluationEditor title="编辑评测" backPath="/dashboard" detailPath={'/instances/' + encodeURIComponent(id)}
      detailLabel="查看评测" saveLabel="保存评测" sections={[]} onNavigate={onNavigate}>
      {error ? <p role="alert" className="text-sm text-err-ink">{error}</p>
        : <p role="status" className="text-sm text-ink-2">正在加载评测…</p>}
    </EvaluationEditor>
  );
}
