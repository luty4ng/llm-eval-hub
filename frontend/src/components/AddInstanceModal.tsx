import { useEffect, useRef, useState } from 'react';
import {
  api,
  buildAgentInstanceUrl,
  buildAgentOneClickPrompt,
  type AcceptanceCriterion,
  type GuestPublic,
  type InstanceDetail,
  type UserPublic,
} from '../api';
import { HARNESS_PRESETS, MODEL_PRESETS } from '../tiers';

interface AddInstanceModalProps {
  topicSlug: string;
  topicTitle: string;
  criteria: AcceptanceCriterion[];
  user: UserPublic | null;
  guest: GuestPublic | null;
  onClose: () => void;
  onCreated: (instance: InstanceDetail) => void;
  onOpenInstance: (id: string) => void;
}

export function AddInstanceModal({
  topicSlug,
  topicTitle,
  criteria,
  user,
  guest,
  onClose,
  onCreated,
  onOpenInstance,
}: AddInstanceModalProps) {
  const [mode, setMode] = useState<'agent' | 'manual'>('agent');
  const [harness, setHarness] = useState('Claude Code');
  const [llmModel, setLlmModel] = useState('Claude Opus 4.6');
  const [title, setTitle] = useState('');
  const [guestNickname, setGuestNickname] = useState(guest?.nickname ?? '');

  const [durationSec, setDurationSec] = useState('');
  const [inputTokens, setInputTokens] = useState('');
  const [outputTokens, setOutputTokens] = useState('');
  const [cachedTokens, setCachedTokens] = useState('');
  const [costUsd, setCostUsd] = useState('');
  const [summary, setSummary] = useState('');
  const [reportFile, setReportFile] = useState<File | null>(null);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [trajectoryFile, setTrajectoryFile] = useState<File | null>(null);
  const [checks, setChecks] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(criteria.map((c) => [c.id, true])),
  );

  const [created, setCreated] = useState<InstanceDetail | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialogRef.current;
    d?.showModal();
    return () => d?.close();
  }, []);

  function dismiss() {
    dialogRef.current?.close();
    onClose();
  }

  function copy(key: string, text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const inst = await api.createInstance(topicSlug, {
        harness: harness.trim(),
        llm_model: llmModel.trim(),
        title: title.trim() || undefined,
        summary: summary.trim() || undefined,
        guest_nickname: !user && guestNickname.trim() ? guestNickname.trim() : undefined,
      });

      if (mode === 'manual') {
        const fd = new FormData();
        if (inst.submit_token) fd.set('submit_token', inst.submit_token);
        fd.set('harness', harness.trim());
        fd.set('llm_model', llmModel.trim());
        if (title.trim()) fd.set('title', title.trim());
        if (summary.trim()) fd.set('summary', summary.trim());
        if (durationSec.trim()) {
          fd.set('duration_ms', String(Math.max(0, Math.round((Number(durationSec) || 0) * 1000))));
        }
        if (inputTokens.trim()) fd.set('input_tokens', String(Math.max(0, parseInt(inputTokens, 10) || 0)));
        if (outputTokens.trim()) fd.set('output_tokens', String(Math.max(0, parseInt(outputTokens, 10) || 0)));
        if (cachedTokens.trim()) fd.set('cached_tokens', String(Math.max(0, parseInt(cachedTokens, 10) || 0)));
        if (costUsd.trim()) fd.set('cost_usd', costUsd.trim());
        if (criteria.length > 0) {
          const acc = criteria.map((c) => ({
            title: c.title,
            passed: Boolean(checks[c.id]),
            score: checks[c.id] ? c.weight : 0,
            note: checks[c.id] ? '提交自检通过' : '未通过',
          }));
          fd.set('acceptance_results', JSON.stringify(acc));
        }
        if (reportFile) fd.set('report_file', reportFile);
        if (sourceFile) fd.set('source_file', sourceFile);
        if (trajectoryFile) fd.set('trajectory_file', trajectoryFile);

        const submitted = await api.uploadInstanceMultipart(inst.id, fd);
        onCreated(submitted);
        dismiss();
        onOpenInstance(submitted.id);
        return;
      }

      onCreated(inst);
      setCreated(inst);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建实例失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="add-instance-title"
      className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-md border border-line-strong bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) dismiss();
      }}
      onMouseDown={(e) => {
        if (!busy && e.target === e.currentTarget) dismiss();
      }}
    >
      <div className="relative p-5 sm:p-6">
        <button
          type="button"
          onClick={dismiss}
          disabled={busy}
          aria-label="关闭添加实例窗口"
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-bg text-sm font-bold text-ink-2 hover:border-line-strong hover:text-ink"
        >
          ×
        </button>

        {created ? (
          <div>
            <div className="pr-12">
              <span className="inline-block rounded border border-ok-border bg-ok-bg px-2 py-0.5 text-xs font-semibold text-ok-ink">
                实例已建档
              </span>
              <h2 id="add-instance-title" className="mt-2 text-lg font-bold text-ink">
                复制实例链接交给你的 Agent
              </h2>
              <p className="mt-1 text-xs text-ink-3">
                {created.llm_model} @ {created.harness}。链接内置专属上传口令，游客也能免登录回传结果。
              </p>
            </div>

            <div className="mt-5 space-y-3.5">
              <div className="rounded-md border border-line bg-bg p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">专属实例任务链接</span>
                  <button
                    type="button"
                    onClick={() =>
                      copy('url', buildAgentInstanceUrl(created.id, created.submit_token))
                    }
                    className="min-h-8 rounded-md bg-accent px-3 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
                  >
                    {copiedKey === 'url' ? '已复制链接' : '复制实例链接'}
                  </button>
                </div>
                <code className="mt-2 block break-all rounded border border-line bg-surface p-2.5 font-mono-num text-xs text-ink">
                  {buildAgentInstanceUrl(created.id, created.submit_token)}
                </code>
              </div>

              <div className="rounded-md border border-line bg-bg p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">一键发给 Agent 的任务指令</span>
                  <button
                    type="button"
                    onClick={() =>
                      copy(
                        'prompt',
                        buildAgentOneClickPrompt(created.id, topicTitle, created.submit_token),
                      )
                    }
                    className="min-h-8 rounded-md border border-line bg-surface px-3 text-xs font-semibold text-ink hover:border-line-strong hover:bg-subtle"
                  >
                    {copiedKey === 'prompt' ? '已复制指令' : '复制一键指令'}
                  </button>
                </div>
                <pre className="mt-2 whitespace-pre-wrap rounded border border-line bg-surface p-2.5 font-mono-num text-xs leading-5 text-ink-2">
                  {buildAgentOneClickPrompt(created.id, topicTitle, created.submit_token)}
                </pre>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={dismiss}
                className="min-h-10 rounded-md border border-line bg-bg px-4 text-xs font-medium text-ink hover:border-line-strong"
              >
                留在榜单
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = created.id;
                  dismiss();
                  onOpenInstance(id);
                }}
                className="min-h-10 rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
              >
                打开实例详情
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="pr-12">
              <h2 id="add-instance-title" className="text-lg font-bold text-ink">
                添加实测实例
              </h2>
              <p className="mt-1 text-xs text-ink-3">
                支持任意 Harness 与大模型。推荐先生成 MCP 链接交由 Agent 自动跑题回传，或直接手动上传本地产物。
              </p>
            </div>

            <div className="mt-4 grid grid-cols-2 rounded-md border border-line bg-bg p-0.5">
              <button
                type="button"
                aria-pressed={mode === 'agent'}
                onClick={() => setMode('agent')}
                className={`min-h-10 rounded px-2 text-xs font-semibold transition-colors ${
                  mode === 'agent'
                    ? 'bg-accent text-accent-ink'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                生成 MCP 链接（推荐）
              </button>
              <button
                type="button"
                aria-pressed={mode === 'manual'}
                onClick={() => setMode('manual')}
                className={`min-h-10 rounded px-2 text-xs font-semibold transition-colors ${
                  mode === 'manual'
                    ? 'bg-accent text-accent-ink'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                手动上传评测产物
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="inst-harness" className="mb-1.5 block text-xs font-semibold text-ink">
                  Agent Harness *
                </label>
                <input
                  id="inst-harness"
                  type="text"
                  required
                  maxLength={64}
                  value={harness}
                  onChange={(e) => setHarness(e.target.value)}
                  placeholder="例如 Claude Code / Codex / Cursor / 自研脚手架"
                  className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {HARNESS_PRESETS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setHarness(h)}
                      className={`min-h-7 rounded border px-2.5 text-xs font-medium transition-colors ${
                        harness === h
                          ? 'border-transparent bg-accent-soft font-semibold text-accent-soft-ink'
                          : 'border-line bg-bg text-ink-2 hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="inst-model" className="mb-1.5 block text-xs font-semibold text-ink">
                  LLM 模型 *
                </label>
                <input
                  id="inst-model"
                  type="text"
                  required
                  maxLength={80}
                  value={llmModel}
                  onChange={(e) => setLlmModel(e.target.value)}
                  placeholder="例如 Claude Opus 4.6 / GPT-5.4 / Gemini 3.1 Pro"
                  className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {MODEL_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setLlmModel(m)}
                      className={`min-h-7 rounded border px-2.5 text-xs font-medium transition-colors ${
                        llmModel === m
                          ? 'border-transparent bg-accent-soft font-semibold text-accent-soft-ink'
                          : 'border-line bg-bg text-ink-2 hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="inst-title" className="mb-1.5 block text-xs font-semibold text-ink">
                  自定义运行标签（选填）
                </label>
                <input
                  id="inst-title"
                  type="text"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`${llmModel || 'Model'} @ ${harness || 'Harness'}`}
                  className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-sm text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
                />
              </div>

              {mode === 'manual' && (
                <div className="space-y-4 border-t border-line pt-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <div>
                      <label htmlFor="m-dur" className="mb-1 block text-[11px] font-medium text-ink-3">
                        耗时 (秒)
                      </label>
                      <input
                        id="m-dur"
                        type="number"
                        step="0.1"
                        min="0"
                        placeholder="0"
                        value={durationSec}
                        onChange={(e) => setDurationSec(e.target.value)}
                        className="h-9 w-full rounded-md border border-line bg-subtle px-2.5 font-mono-num text-xs text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="m-in" className="mb-1 block text-[11px] font-medium text-ink-3">
                        Input Token
                      </label>
                      <input
                        id="m-in"
                        type="number"
                        min="0"
                        placeholder="0"
                        value={inputTokens}
                        onChange={(e) => setInputTokens(e.target.value)}
                        className="h-9 w-full rounded-md border border-line bg-subtle px-2.5 font-mono-num text-xs text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="m-out" className="mb-1 block text-[11px] font-medium text-ink-3">
                        Output Token
                      </label>
                      <input
                        id="m-out"
                        type="number"
                        min="0"
                        placeholder="0"
                        value={outputTokens}
                        onChange={(e) => setOutputTokens(e.target.value)}
                        className="h-9 w-full rounded-md border border-line bg-subtle px-2.5 font-mono-num text-xs text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="m-cache" className="mb-1 block text-[11px] font-medium text-ink-3">
                        Cached Token
                      </label>
                      <input
                        id="m-cache"
                        type="number"
                        min="0"
                        placeholder="0"
                        value={cachedTokens}
                        onChange={(e) => setCachedTokens(e.target.value)}
                        className="h-9 w-full rounded-md border border-line bg-subtle px-2.5 font-mono-num text-xs text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="m-cost" className="mb-1 block text-[11px] font-medium text-ink-3">
                        成本 (USD)
                      </label>
                      <input
                        id="m-cost"
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={costUsd}
                        onChange={(e) => setCostUsd(e.target.value)}
                        className="h-9 w-full rounded-md border border-line bg-subtle px-2.5 font-mono-num text-xs text-ink"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="m-sum" className="mb-1 block text-xs font-semibold text-ink">
                      实测简评 / 自测说明
                    </label>
                    <textarea
                      id="m-sum"
                      rows={2}
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      placeholder="记录本次运行的完成度、主要亮点或已知缺陷"
                      className="block w-full rounded-md border border-line bg-subtle p-2.5 text-xs text-ink placeholder:text-ink-3"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="flex min-h-[76px] flex-col justify-between rounded-md border border-dashed border-line bg-bg p-3 text-xs hover:border-line-strong">
                      <span className="font-semibold text-ink">HTML 报告 (.html / .zip)</span>
                      <span className="truncate text-[11px] text-ink-3">
                        {reportFile ? reportFile.name : '点击上传沙盒预览报告'}
                      </span>
                      <input
                        type="file"
                        accept=".html,.htm,.zip"
                        className="sr-only"
                        onChange={(e) => setReportFile(e.target.files?.[0] ?? null)}
                      />
                    </label>

                    <label className="flex min-h-[76px] flex-col justify-between rounded-md border border-dashed border-line bg-bg p-3 text-xs hover:border-line-strong">
                      <span className="font-semibold text-ink">完整源码 (.zip / 单文件)</span>
                      <span className="truncate text-[11px] text-ink-3">
                        {sourceFile ? sourceFile.name : '点击上传源码包'}
                      </span>
                      <input
                        type="file"
                        className="sr-only"
                        onChange={(e) => setSourceFile(e.target.files?.[0] ?? null)}
                      />
                    </label>

                    <label className="flex min-h-[76px] flex-col justify-between rounded-md border border-dashed border-line bg-bg p-3 text-xs hover:border-line-strong">
                      <span className="font-semibold text-ink">完整轨迹 (.json / .jsonl)</span>
                      <span className="truncate text-[11px] text-ink-3">
                        {trajectoryFile ? trajectoryFile.name : '点击上传执行轨迹'}
                      </span>
                      <input
                        type="file"
                        accept=".json,.jsonl,.txt,.log"
                        className="sr-only"
                        onChange={(e) => setTrajectoryFile(e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>

                  {criteria.length > 0 && (
                    <div>
                      <div className="mb-1.5 text-xs font-semibold text-ink">验收标准勾选</div>
                      <div className="space-y-1.5">
                        {criteria.map((c) => (
                          <label
                            key={c.id}
                            className="flex min-h-9 items-center gap-2.5 rounded-md border border-line bg-bg px-3 py-1.5 text-xs text-ink"
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(checks[c.id])}
                              onChange={(e) =>
                                setChecks((prev) => ({ ...prev, [c.id]: e.target.checked }))
                              }
                              className="h-4 w-4 accent-[var(--accent)]"
                            />
                            <span className="flex-1">{c.title}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!user && (
                <div className="rounded-md border border-line bg-bg p-3">
                  <label htmlFor="inst-guest-nick" className="mb-1 block text-xs font-semibold text-ink">
                    游客署名（免登录即可添加，后续登录或注册自动归属）
                  </label>
                  <input
                    id="inst-guest-nick"
                    type="text"
                    maxLength={32}
                    value={guestNickname}
                    onChange={(e) => setGuestNickname(e.target.value)}
                    placeholder="留空将自动分配游客编号"
                    className="h-9 w-full rounded-md border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-3"
                  />
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="rounded-md border border-err-border bg-err-bg px-3 py-2 text-xs font-medium text-err-ink"
                >
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
                <button
                  type="button"
                  onClick={dismiss}
                  disabled={busy}
                  className="min-h-10 rounded-md border border-line bg-bg px-4 text-xs font-medium text-ink hover:border-line-strong"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-10 rounded-md bg-accent px-5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-55"
                >
                  {busy
                    ? '正在创建...'
                    : mode === 'agent'
                      ? '生成实例链接'
                      : '创建并上传产物'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
