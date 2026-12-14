import { ClipboardList, FileText, Plus, Shapes, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type AcceptanceCriterion, type TopicDetail, type TopicUpdate } from '../api';
import { TOPIC_CATEGORIES, categoryLabel } from '../categories';
import { EvaluationEditor, editorButton, editorField, editorInput, editorSection } from '../components/EvaluationEditor';

const sections = [
  { id: 'topic-basics', label: '主题资料', Icon: Shapes },
  { id: 'topic-prompt', label: '评测提示词', Icon: FileText },
  { id: 'topic-criteria', label: '验收标准', Icon: ClipboardList },
];

type Navigate = (path: string) => void;

function TopicEditor({ topic, saved, onSaved, onNavigate }: {
  topic: TopicDetail;
  saved: boolean;
  onSaved: (topic: TopicDetail) => void;
  onNavigate: Navigate;
}) {
  const [criteria, setCriteria] = useState(topic.acceptance_criteria);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function setCriterion(index: number, change: Partial<AcceptanceCriterion>) {
    setCriteria((items) => items.map((item, i) => i === index ? { ...item, ...change } : item));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const changes: TopicUpdate = { expected_updated_at: topic.updated_at };
    for (const name of ['title', 'summary', 'prompt', 'category'] as const) {
      const value = String(fields.get(name) ?? '').trim();
      if (value !== topic[name]) changes[name] = value;
    }
    const tags = String(fields.get('tags') ?? '').split(/[,，、]/)
      .map((tag) => tag.trim().replace(/^#+/, '').trim()).filter(Boolean);
    const uniqueTags = [...new Set(tags)];
    if (uniqueTags.length > 5 || uniqueTags.some((tag) => Array.from(tag).length > 24)) {
      setError('最多填写 5 个标签，每个标签最多 24 个字符。');
      return;
    }
    if (uniqueTags.join(',') !== topic.tags.join(',')) changes.tags = uniqueTags;
    if (criteria !== topic.acceptance_criteria) {
      const cleaned = criteria.map((criterion) => ({
        ...criterion,
        title: criterion.title.trim(),
        description: criterion.description.trim(),
      }));
      if (cleaned.some((criterion) => !criterion.title)) {
        setError('请填写每一条验收标准的标题。');
        return;
      }
      changes.acceptance_criteria = cleaned;
    }
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.updateTopic(topic.slug, changes));
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存主题失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <EvaluationEditor title="编辑主题" subject={topic.title} status={dirty ? '修改尚未保存' : undefined}
      backPath="/dashboard/topics" detailPath={'/t/' + encodeURIComponent(topic.slug)} detailLabel="查看主题"
      formId="edit-topic-form" saveLabel="保存主题" busy={busy} sections={sections} onNavigate={onNavigate}
      feedback={error ? { kind: 'error', message: error } : saved && !dirty ? { kind: 'saved', message: '主题已保存。' } : null}>
      <form id="edit-topic-form" className="min-w-0" onSubmit={save}
        onChange={() => { setDirty(true); setError(null); }}>
        <fieldset disabled={busy} className="min-w-0 space-y-4" aria-label="编辑主题内容">
          <section id="topic-basics" tabIndex={-1} className={editorSection}>
            <h2 className="text-lg font-bold tracking-tight text-ink">主题资料</h2>
            <label className={editorField}>
              主题标题
              <input className={editorInput} name="title" defaultValue={topic.title} required maxLength={100} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={editorField}>
                分类
                <select className={editorInput} name="category" defaultValue={topic.category} required>
                  {TOPIC_CATEGORIES.map((category) => (
                    <option key={category.id} value={category.id}>{category.label}</option>
                  ))}
                  {!TOPIC_CATEGORIES.some((category) => category.id === topic.category) && (
                    <option value={topic.category}>{categoryLabel(topic.category)}</option>
                  )}
                </select>
              </label>
              <div className={editorField}>
                <label htmlFor="topic-tags">标签</label>
                <input className={editorInput} id="topic-tags" name="tags" defaultValue={topic.tags.join('，')}
                  placeholder="用逗号分隔" aria-describedby="topic-tags-help" />
                <p id="topic-tags-help" className="text-xs font-normal text-ink-3">最多 5 个标签。</p>
              </div>
            </div>
            <div className={editorField}>
              <label htmlFor="topic-summary">主题简介</label>
              <textarea className={editorInput} id="topic-summary" name="summary" defaultValue={topic.summary} rows={3} maxLength={280} />
            </div>
          </section>

          <section id="topic-prompt" tabIndex={-1} className={editorSection}>
            <h2 className="text-lg font-bold tracking-tight text-ink">评测提示词</h2>
            <textarea className={editorInput + ' min-h-48 resize-y leading-relaxed'} name="prompt" aria-label="评测提示词"
              defaultValue={topic.prompt} required maxLength={30000} rows={9} />
          </section>

          <section id="topic-criteria" tabIndex={-1} className={editorSection}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold tracking-tight text-ink">验收标准</h2>
              <button type="button" className={editorButton} disabled={criteria.length >= 30} onClick={() => {
                setDirty(true);
                setCriteria((items) => [...items, { id: 'c-' + crypto.randomUUID(), title: '', description: '', weight: 1 }]);
              }}>
                <Plus size={16} aria-hidden="true" /> 添加标准
              </button>
            </div>
            {criteria.length === 0 && <p className="text-sm text-ink-3">还没有验收标准。</p>}
            {criteria.map((criterion, index) => (
              <fieldset key={criterion.id + ':' + index} className="min-w-0 space-y-3 border-t border-line pt-3">
                <legend className="pr-2 text-xs font-semibold text-ink-3">标准 {index + 1}</legend>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_6.5rem]">
                  <label className={editorField}>
                    标准标题
                    <input className={editorInput} required maxLength={120} value={criterion.title}
                      onChange={(event) => setCriterion(index, { title: event.target.value })} />
                  </label>
                  <label className={editorField}>
                    权重
                    <input className={editorInput} required type="number" min={1} max={100} step={1} value={criterion.weight || ''}
                      onChange={(event) => setCriterion(index, { weight: Number(event.target.value) })} />
                  </label>
                </div>
                <label className={editorField}>
                  核对说明
                  <input className={editorInput} maxLength={400} value={criterion.description}
                    onChange={(event) => setCriterion(index, { description: event.target.value })} />
                </label>
                <button type="button" className={editorButton} aria-label={'移除标准 ' + (index + 1)} onClick={() => {
                  setDirty(true);
                  setCriteria((items) => items.filter((_, i) => i !== index));
                }}>
                  <Trash2 size={15} aria-hidden="true" /> 移除
                </button>
              </fieldset>
            ))}
          </section>
        </fieldset>
      </form>
    </EvaluationEditor>
  );
}

export function EditTopicPage({ slug, onNavigate }: { slug: string; onNavigate: Navigate }) {
  const [topic, setTopic] = useState<TopicDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let active = true;
    api.getTopic(slug).then(
      (detail) => {
        if (!active) return;
        if (detail.is_owner) setTopic(detail);
        else setError('仅主题创建者或管理员可编辑。');
      },
      (err: Error) => { if (active) setError(err.message); },
    );
    return () => { active = false; };
  }, [slug]);

  if (topic) {
    return <TopicEditor key={topic.updated_at} topic={topic} saved={saved} onNavigate={onNavigate}
      onSaved={(detail) => { setTopic(detail); setSaved(true); }} />;
  }
  return (
    <EvaluationEditor title="编辑主题" backPath="/dashboard/topics" detailPath={'/t/' + encodeURIComponent(slug)}
      detailLabel="查看主题" saveLabel="保存主题" sections={[]} onNavigate={onNavigate}>
      {error ? <p role="alert" className="text-sm text-err-ink">{error}</p>
        : <p role="status" className="text-sm text-ink-2">正在加载评测主题…</p>}
    </EvaluationEditor>
  );
}
