import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  buildAgentInstanceUrl,
  buildAgentOneClickPrompt,
  formatBytes,
  formatDuration,
  formatRelativeTime,
  formatTokens,
  type GuestPublic,
  type InstanceDetail,
  type UserPublic,
} from '../api';
import { ALL_TIERS, getTierMeta, type TierId } from '../tiers';
import { CommentsPanel } from '../components/CommentsPanel';
import { InfoTip } from '../components/InfoTip';
import { Avatar } from '../components/Navbar';

interface InstancePageProps {
  instanceId: string;
  user: UserPublic | null;
  guest: GuestPublic | null;
  refreshKey: number;
  onNavigate: (path: string) => void;
  onOpenMcpGuide: () => void;
  onActorMayHaveChanged: () => void;
}

type EvidenceTab = 'report' | 'source' | 'trajectory' | 'acceptance';

interface ParsedStep {
  step: number;
  kind: string;
  tool?: string;
  title: string;
  detail: string;
  duration_ms?: number;
  tokens?: number;
  timestamp?: string;
}

function parseTrajectory(raw: string): { steps: ParsedStep[]; isStructured: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { steps: [], isStructured: false };
  try {
    const parsed = JSON.parse(trimmed);
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.steps)
        ? parsed.steps
        : Array.isArray(parsed?.events)
          ? parsed.events
          : null;
    if (arr) {
      const steps: ParsedStep[] = arr.map((item: Record<string, unknown>, idx: number) => ({
        step: typeof item.step === 'number' ? item.step : idx + 1,
        kind: String(item.kind ?? item.type ?? item.role ?? 'event'),
        tool: item.tool ? String(item.tool) : undefined,
        title: String(item.title ?? item.summary ?? item.tool ?? item.type ?? `Step ${idx + 1}`),
        detail:
          typeof item.detail === 'string'
            ? item.detail
            : typeof item.content === 'string'
              ? item.content
              : JSON.stringify(item, null, 2),
        duration_ms: typeof item.duration_ms === 'number' ? item.duration_ms : undefined,
        tokens: typeof item.tokens === 'number' ? item.tokens : undefined,
        timestamp: typeof item.timestamp === 'string' ? item.timestamp : undefined,
      }));
      return { steps, isStructured: true };
    }
  } catch {
    const lines = trimmed.split('\n').filter((l) => l.trim().length > 0);
    const steps: ParsedStep[] = [];
    let jsonOk = true;
    for (let i = 0; i < lines.length; i++) {
      try {
        const obj = JSON.parse(lines[i]);
        steps.push({
          step: i + 1,
          kind: String(obj.kind ?? obj.type ?? obj.role ?? 'event'),
          tool: obj.tool ? String(obj.tool) : undefined,
          title: String(obj.title ?? obj.tool ?? obj.type ?? `Event ${i + 1}`),
          detail:
            typeof obj.detail === 'string'
              ? obj.detail
              : typeof obj.content === 'string'
                ? obj.content
                : JSON.stringify(obj, null, 2),
          duration_ms: typeof obj.duration_ms === 'number' ? obj.duration_ms : undefined,
          tokens: typeof obj.tokens === 'number' ? obj.tokens : undefined,
        });
      } catch {
        jsonOk = false;
        break;
      }
    }
    if (jsonOk && steps.length > 0) return { steps, isStructured: true };
  }
  return { steps: [], isStructured: false };
}

export function InstancePage({
  instanceId,
  user,
  guest,
  refreshKey,
  onNavigate,
  onOpenMcpGuide,
  onActorMayHaveChanged,
}: InstancePageProps) {
  const [instance, setInstance] = useState<InstanceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<EvidenceTab>('report');
  const [iframeKey, setIframeKey] = useState(0);
  const [theater, setTheater] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>('');
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [trajectoryRaw, setTrajectoryRaw] = useState<string | null>(null);
  const [trajFilter, setTrajFilter] = useState<string>('all');
  const [trajRawMode, setTrajRawMode] = useState(false);

  const [showTierPanel, setShowTierPanel] = useState(false);
  const [tierDraft, setTierDraft] = useState<TierId>('unranked');
  const [tierNoteDraft, setTierNoteDraft] = useState('');
  const [savingTier, setSavingTier] = useState(false);

  const [showUploadForm, setShowUploadForm] = useState(false);
  const [upDurationSec, setUpDurationSec] = useState('');
  const [upInputTok, setUpInputTok] = useState('');
  const [upOutputTok, setUpOutputTok] = useState('');
  const [upSummary, setUpSummary] = useState('');
  const [upReportFile, setUpReportFile] = useState<File | null>(null);
  const [upSourceFile, setUpSourceFile] = useState<File | null>(null);
  const [upTrajFile, setUpTrajFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);

  const urlToken = useMemo(() => {
    const sp = new URLSearchParams(window.location.search);
    return sp.get('token') || undefined;
  }, []);

  const loadInstance = useCallback(async () => {
    setError(null);
    try {
      const detail = await api.getInstance(instanceId);
      setInstance(detail);
      setTierDraft(detail.tier);
      setTierNoteDraft(detail.tier_note);
      if (detail.source_files.length > 0 && !selectedFile) {
        const firstText =
          detail.source_files.find((f) => f.is_text) ?? detail.source_files[0];
        setSelectedFile(firstText.path);
      }
      if (!detail.report_url && detail.source_files.length > 0) {
        setActiveTab('source');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载评测实例失败');
    } finally {
      setLoading(false);
    }
  }, [instanceId, selectedFile]);

  useEffect(() => {
    setLoading(true);
    void loadInstance();
  }, [loadInstance, refreshKey]);

  useEffect(() => {
    if (activeTab !== 'source' || !selectedFile || !instance?.has_source) return;
    let cancelled = false;
    setFileLoading(true);
    setFileError(null);
    api
      .getSourceFile(instance.id, selectedFile)
      .then((res) => {
        if (!cancelled) setFileContent(res.content);
      })
      .catch((err) => {
        if (!cancelled) setFileError(err instanceof Error ? err.message : '读取源码失败');
      })
      .finally(() => {
        if (!cancelled) setFileLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedFile, instance?.id, instance?.has_source]);

  useEffect(() => {
    if (activeTab !== 'trajectory' || !instance?.has_trajectory || trajectoryRaw !== null) return;
    let cancelled = false;
    api
      .getTrajectory(instance.id)
      .then((text) => {
        if (!cancelled) setTrajectoryRaw(text);
      })
      .catch(() => {
        if (!cancelled) setTrajectoryRaw('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, instance?.id, instance?.has_trajectory, trajectoryRaw]);

  const parsedTraj = useMemo(() => parseTrajectory(trajectoryRaw ?? ''), [trajectoryRaw]);

  function copy(key: string, text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
    });
  }

  async function handleSaveTier() {
    if (!instance || savingTier) return;
    setSavingTier(true);
    try {
      const updated = await api.updateInstanceTier(instance.id, {
        tier: tierDraft,
        tier_note: tierNoteDraft,
      });
      setInstance(updated);
      setShowTierPanel(false);
    } finally {
      setSavingTier(false);
    }
  }

  async function handleManualUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!instance || uploading) return;
    setUploading(true);
    setUploadErr(null);
    try {
      const fd = new FormData();
      const effectiveTok = instance.submit_token || urlToken;
      if (effectiveTok) fd.set('submit_token', effectiveTok);
      if (upDurationSec.trim()) {
        fd.set('duration_ms', String(Math.round(Number(upDurationSec) * 1000)));
      }
      if (upInputTok.trim()) fd.set('input_tokens', upInputTok.trim());
      if (upOutputTok.trim()) fd.set('output_tokens', upOutputTok.trim());
      if (upSummary.trim()) fd.set('summary', upSummary.trim());
      if (upReportFile) fd.set('report_file', upReportFile);
      if (upSourceFile) fd.set('source_file', upSourceFile);
      if (upTrajFile) fd.set('trajectory_file', upTrajFile);
      const updated = await api.uploadInstanceMultipart(instance.id, fd);
      setInstance(updated);
      setTrajectoryRaw(null);
      setShowUploadForm(false);
      if (updated.report_url) setActiveTab('report');
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : '上传失败');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete() {
    if (!instance) return;
    if (!window.confirm('确定永久删除该评测实例及其产物吗？')) return;
    await api.deleteInstance(instance.id);
    onNavigate(`/t/${instance.topic_slug}`);
  }

  if (loading && !instance) {
    return (
      <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
        <p role="status" className="text-sm text-ink-3">
          正在加载实例档案...
        </p>
      </main>
    );
  }

  if (error || !instance) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {error || '未找到该评测实例'}
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="mt-4 min-h-10 rounded-md border border-line bg-surface px-5 text-sm font-medium text-ink"
        >
          返回首页
        </button>
      </main>
    );
  }

  const tierMeta = getTierMeta(instance.tier);
  const isAdmin = Boolean(user?.is_admin);
  const effectiveToken = instance.submit_token || urlToken;
  const agentUrl = buildAgentInstanceUrl(instance.id, effectiveToken);
  const agentPrompt = buildAgentOneClickPrompt(instance.id, instance.topic_title, effectiveToken);

  const filteredSteps = parsedTraj.steps.filter((s) =>
    trajFilter === 'all' ? true : s.kind.toLowerCase().includes(trajFilter),
  );

  return (
    <main
      className={`mx-auto px-4 pb-20 pt-5 sm:px-6 ${theater ? 'max-w-[1440px]' : 'max-w-[1200px]'}`}
    >
      {/* Top Breadcrumb Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onNavigate(`/t/${instance.topic_slug}`)}
          className="min-h-9 rounded-md border border-line bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
        >
          返回《{instance.topic_title}》榜单
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {instance.can_edit && (
            <button
              type="button"
              onClick={() => onNavigate('/instances/' + encodeURIComponent(instance.id) + '/edit')}
              className="min-h-9 rounded-md bg-accent px-3.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              编辑评测
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowTierPanel((v) => !v)}
              className="min-h-9 rounded-md border border-accent/40 bg-accent-soft px-3.5 text-xs font-semibold text-accent-soft-ink hover:opacity-90"
            >
              调整从夯到拉
            </button>
          )}
          {(instance.is_owner || Boolean(urlToken)) && (
            <button
              type="button"
              onClick={() => setShowUploadForm((v) => !v)}
              className="min-h-9 rounded-md border border-line bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
            >
              手动上传 / 更新产物
            </button>
          )}
          {instance.is_owner && (
            <button
              type="button"
              onClick={handleDelete}
              className="min-h-9 rounded-md border border-err-border bg-err-bg px-3 text-xs font-semibold text-err-ink hover:opacity-90"
            >
              删除实例
            </button>
          )}
        </div>
      </div>

      {/* Dossier Header + 7-Column Telemetry Ledger */}
      <section className="overflow-hidden rounded-md border border-line bg-surface">
        <div className="grid grid-cols-1 sm:grid-cols-[128px_minmax(0,1fr)]">
          <div
            className={`flex flex-row items-center justify-between gap-2 border-b border-line px-5 py-4 sm:flex-col sm:justify-center sm:border-b-0 sm:border-r sm:px-3 sm:py-6 sm:text-center ${tierMeta.stampClass}`}
          >
            <div className="text-2xl font-bold sm:text-3xl">{tierMeta.label}</div>
            <div className="text-[11px] opacity-85">{tierMeta.subtitle}</div>
          </div>

          <div className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded bg-subtle px-2 py-0.5 font-mono-num font-semibold text-ink-2">
                    {instance.llm_model}
                  </span>
                  <span className="rounded bg-subtle px-2 py-0.5 font-mono-num font-semibold text-ink-2">
                    {instance.harness}
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 font-semibold ${
                      instance.status === 'submitted'
                        ? 'border-ok-border bg-ok-bg text-ok-ink'
                        : 'border-warn-border bg-warn-bg text-warn-ink'
                    }`}
                  >
                    {instance.status === 'submitted' ? '已提交全量证据' : '待 Agent 回传'}
                  </span>
                  <span className="font-mono-num text-ink-3">
                    更新于 {formatRelativeTime(instance.updated_at)}
                  </span>
                </div>

                <h1 className="mt-2 font-display text-2xl font-bold text-ink sm:text-[1.75rem]">
                  {instance.title || instance.llm_model}
                </h1>
                {instance.summary && (
                  <p className="mt-1.5 max-w-[70ch] text-sm leading-6 text-ink-2">
                    {instance.summary}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2.5 border-l border-line pl-4 text-xs text-ink-3">
                <Avatar
                  name={instance.author.name}
                  hue={instance.author.avatar_hue}
                  src={instance.author.avatar_url}
                  size="sm"
                />
                <div>
                  <div className="font-semibold text-ink">
                    {instance.author.name}
                    {instance.author.is_guest ? ' (游客)' : ''}
                  </div>
                  <div>评测提交者</div>
                </div>
              </div>
            </div>

            {instance.tier_note && (
              <div className="mt-4 rounded-md border border-line bg-bg px-3.5 py-2.5 text-xs leading-6 text-ink-2">
                <strong className="mr-2 text-accent-soft-ink">裁判评级理由：</strong>
                {instance.tier_note}
              </div>
            )}
          </div>
        </div>

        {/* Ruled Telemetry Ledger */}
        <div className="grid grid-cols-2 divide-y divide-line border-t border-line bg-subtle/60 sm:grid-cols-3 sm:divide-y-0 lg:grid-cols-7">
          <div className="px-4 py-3 sm:border-r sm:border-line">
            <div className="text-[11px] text-ink-3">运行耗时</div>
            <div className="mt-1 font-mono-num text-base font-bold text-ink">
              {formatDuration(instance.duration_ms)}
            </div>
          </div>
          <div className="px-4 py-3 sm:border-r sm:border-line lg:col-span-2">
            <div className="text-[11px] text-ink-3">Token 消耗与估算成本</div>
            <div className="mt-1 font-mono-num text-base font-bold text-ink">
              {formatTokens(instance.total_tokens)}
              {instance.cost_usd != null && (
                <span className="ml-2 text-xs font-semibold text-accent-soft-ink">
                  ${instance.cost_usd.toFixed(2)}
                </span>
              )}
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] text-ink-3">
              In {formatTokens(instance.input_tokens)} / Out {formatTokens(instance.output_tokens)}
              {instance.cached_tokens > 0 ? ` / Cache ${formatTokens(instance.cached_tokens)}` : ''}
            </div>
          </div>
          <div className="px-4 py-3 sm:border-r sm:border-line">
            <div className="text-[11px] text-ink-3">产物大小</div>
            <div className="mt-1 font-mono-num text-base font-bold text-ink">
              {formatBytes(instance.artifact_size_bytes)}
            </div>
          </div>
          <div className="px-4 py-3 sm:border-r sm:border-line">
            <div className="text-[11px] text-ink-3">验收通过</div>
            <div className="mt-1 font-mono-num text-base font-bold text-ink">
              {instance.acceptance_total > 0
                ? `${instance.acceptance_passed} / ${instance.acceptance_total}`
                : '暂无'}
            </div>
          </div>
          <div className="px-4 py-3 sm:border-r sm:border-line">
            <div className="text-[11px] text-ink-3">完整轨迹</div>
            <div className="mt-1 font-mono-num text-base font-bold text-ink">
              {instance.has_trajectory ? `${instance.trajectory_steps} 步` : '未上传'}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] text-ink-3">完整源码</div>
            <div className="mt-1 font-mono-num text-base font-bold text-ink">
              {instance.has_source ? `${instance.source_file_count} 文件` : '未上传'}
            </div>
          </div>
        </div>
      </section>

      {/* One-Click MCP Agent Bar */}
      <section className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-surface px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-ink">
          <span>MCP 一键评测</span>
          <InfoTip
            text={
              effectiveToken
                ? '链接已含上传口令，发给已接入 MCP 的 Agent 即可自动拉题并回传结果'
                : '复制公开链接可读取题目；如需自动回传，请用创建者身份访问或新建实例'
            }
            align="left"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => copy('link', agentUrl)}
            className="min-h-9 rounded-md border border-line bg-bg px-3 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle"
          >
            {copiedKey === 'link' ? '已复制链接' : '复制实例链接'}
          </button>
          <button
            type="button"
            onClick={() => copy('prompt', agentPrompt)}
            className="min-h-9 rounded-md bg-accent px-3.5 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            {copiedKey === 'prompt' ? '已复制指令' : '复制给 Agent'}
          </button>
          <button
            type="button"
            onClick={onOpenMcpGuide}
            className="min-h-9 px-2 text-xs font-semibold text-accent-soft-ink hover:underline"
          >
            MCP
          </button>
        </div>
      </section>

      {/* Admin Inline Tier Adjustment Panel */}
      {isAdmin && showTierPanel && (
        <section className="mt-4 rounded-md border border-accent/50 bg-surface p-4">
          <div className="text-sm font-bold text-ink">管理员分级调整</div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-6">
            {ALL_TIERS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tierDraft === t.id}
                onClick={() => setTierDraft(t.id)}
                className={`min-h-10 rounded-md border px-3 text-center text-xs font-bold transition-colors ${
                  tierDraft === t.id
                    ? 'border-accent ring-2 ring-accent ' + t.stampClass
                    : 'border-line bg-bg text-ink hover:border-line-strong'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <label htmlFor="inline-tier-note" className="sr-only">
              裁判评级理由
            </label>
            <input
              id="inline-tier-note"
              type="text"
              value={tierNoteDraft}
              onChange={(e) => setTierNoteDraft(e.target.value)}
              placeholder="输入裁判评级理由..."
              className="h-10 flex-1 rounded-md border border-line bg-subtle px-3 text-xs text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSaveTier}
              disabled={savingTier}
              className="min-h-10 rounded-md bg-accent px-5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-55"
            >
              {savingTier ? '保存中...' : '保存分级'}
            </button>
          </div>
        </section>
      )}

      {/* Manual Upload Form */}
      {showUploadForm && (
        <form
          onSubmit={handleManualUpload}
          className="mt-4 space-y-3 rounded-md border border-line bg-surface p-4"
        >
          <div className="text-sm font-bold text-ink">手动上传或覆盖评测产物</div>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="number"
              step="0.1"
              aria-label="耗时（秒）"
              placeholder="耗时（秒）"
              value={upDurationSec}
              onChange={(e) => setUpDurationSec(e.target.value)}
              className="h-10 rounded-md border border-line bg-subtle px-3 font-mono-num text-xs text-ink placeholder:text-ink-3"
            />
            <input
              type="number"
              aria-label="Input Tokens"
              placeholder="Input Tokens"
              value={upInputTok}
              onChange={(e) => setUpInputTok(e.target.value)}
              className="h-10 rounded-md border border-line bg-subtle px-3 font-mono-num text-xs text-ink placeholder:text-ink-3"
            />
            <input
              type="number"
              aria-label="Output Tokens"
              placeholder="Output Tokens"
              value={upOutputTok}
              onChange={(e) => setUpOutputTok(e.target.value)}
              className="h-10 rounded-md border border-line bg-subtle px-3 font-mono-num text-xs text-ink placeholder:text-ink-3"
            />
          </div>
          <input
            type="text"
            aria-label="本次评测总结"
            placeholder="本次评测总结（选填）"
            value={upSummary}
            onChange={(e) => setUpSummary(e.target.value)}
            className="h-10 w-full rounded-md border border-line bg-subtle px-3 text-xs text-ink placeholder:text-ink-3"
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="rounded-md border border-dashed border-line bg-bg p-3 text-xs hover:border-line-strong">
              <div className="font-semibold text-ink">HTML 报告 (.html/.zip)</div>
              <div className="mt-1 truncate text-[11px] text-ink-3">
                {upReportFile ? upReportFile.name : '点击选择文件'}
              </div>
              <input
                type="file"
                accept=".html,.htm,.zip"
                className="sr-only"
                onChange={(e) => setUpReportFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <label className="rounded-md border border-dashed border-line bg-bg p-3 text-xs hover:border-line-strong">
              <div className="font-semibold text-ink">完整源码 (.zip/单文件)</div>
              <div className="mt-1 truncate text-[11px] text-ink-3">
                {upSourceFile ? upSourceFile.name : '点击选择文件'}
              </div>
              <input
                type="file"
                className="sr-only"
                onChange={(e) => setUpSourceFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <label className="rounded-md border border-dashed border-line bg-bg p-3 text-xs hover:border-line-strong">
              <div className="font-semibold text-ink">完整轨迹 (.json/.jsonl)</div>
              <div className="mt-1 truncate text-[11px] text-ink-3">
                {upTrajFile ? upTrajFile.name : '点击选择文件'}
              </div>
              <input
                type="file"
                accept=".json,.jsonl,.txt,.log"
                className="sr-only"
                onChange={(e) => setUpTrajFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
          {uploadErr && <p className="text-xs font-medium text-err-ink">{uploadErr}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowUploadForm(false)}
              className="min-h-9 rounded-md border border-line bg-bg px-4 text-xs font-medium text-ink"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="min-h-9 rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-55"
            >
              {uploading ? '上传中...' : '提交更新'}
            </button>
          </div>
        </form>
      )}

      {/* Evidence Workbench Tabs */}
      <section className="mt-7 overflow-hidden rounded-md border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-subtle/50 px-3 py-2">
          <div role="tablist" aria-label="评测证据标签" className="flex flex-wrap gap-1">
            {(
              [
                ['report', 'HTML 交互报告'],
                ['source', `完整源码 (${instance.source_file_count})`],
                ['trajectory', `完整轨迹 (${instance.trajectory_steps})`],
                ['acceptance', `验收标准 (${instance.acceptance_passed}/${instance.acceptance_total})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={activeTab === id}
                onClick={() => setActiveTab(id)}
                className={`min-h-9 rounded-md px-3.5 text-xs font-semibold transition-colors ${
                  activeTab === id
                    ? 'bg-accent-soft text-accent-soft-ink'
                    : 'text-ink-2 hover:bg-subtle hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'report' && instance.report_url && (
              <>
                <button
                  type="button"
                  onClick={() => setIframeKey((k) => k + 1)}
                  className="min-h-8 rounded-md border border-line bg-surface px-3 text-xs font-medium text-ink hover:border-line-strong"
                >
                  重载报告
                </button>
                <button
                  type="button"
                  onClick={() => setTheater((t) => !t)}
                  className="hidden min-h-8 rounded-md border border-line bg-surface px-3 text-xs font-medium text-ink hover:border-line-strong lg:inline-flex lg:items-center"
                >
                  {theater ? '标准宽度' : '宽屏查看'}
                </button>
                <button
                  type="button"
                  onClick={() => stageRef.current?.requestFullscreen().catch(() => {})}
                  className="min-h-8 rounded-md bg-accent px-3 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
                >
                  全屏预览
                </button>
              </>
            )}

            {activeTab === 'source' && instance.has_source && (
              <a
                href={`/api/instances/${encodeURIComponent(instance.id)}/source.zip`}
                className="inline-flex min-h-8 items-center rounded-md bg-accent px-3.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
              >
                下载完整源码 (.zip / {formatBytes(instance.source_size_bytes)})
              </a>
            )}
          </div>
        </div>

        {/* Tab 1: Sandboxed HTML Report */}
        {activeTab === 'report' && (
          <div className="p-3">
            {instance.report_url ? (
              <div
                ref={stageRef}
                className="report-stage overflow-hidden rounded border border-line bg-[#0D0E11]"
              >
                <iframe
                  key={`${instance.id}-${iframeKey}`}
                  src={instance.report_url}
                  title={`${instance.llm_model} HTML 评测报告`}
                  width={1200}
                  height={560}
                  sandbox="allow-scripts allow-forms allow-downloads allow-pointer-lock"
                  allow="fullscreen; gamepad"
                  className={`block w-full border-0 ${
                    theater ? 'h-[78dvh]' : 'h-[560px] max-h-[76dvh]'
                  }`}
                />
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-ink-3">暂无 HTML 交互报告</div>
            )}
          </div>
        )}

        {/* Tab 2: Source Code Browser */}
        {activeTab === 'source' && (
          <div>
            {instance.source_files.length === 0 ? (
              <div className="p-12 text-center text-sm text-ink-3">尚未上传源码文件。</div>
            ) : (
              <div className="grid min-h-[460px] lg:grid-cols-[260px_minmax(0,1fr)]">
                <aside className="border-b border-line bg-bg p-3 lg:border-b-0 lg:border-r">
                  <div className="mb-2 px-2 text-xs font-semibold text-ink-2">
                    源码文件 ({instance.source_files.length})
                  </div>
                  <ul className="max-h-[480px] space-y-1 overflow-y-auto">
                    {instance.source_files.map((f) => {
                      const active = selectedFile === f.path;
                      return (
                        <li key={f.path}>
                          <button
                            type="button"
                            onClick={() => setSelectedFile(f.path)}
                            className={`flex min-h-9 w-full items-center justify-between gap-2 rounded px-2.5 text-left text-xs transition-colors ${
                              active
                                ? 'bg-accent-soft font-semibold text-accent-soft-ink'
                                : 'text-ink-2 hover:bg-subtle hover:text-ink'
                            }`}
                          >
                            <span className="truncate font-mono-num">{f.path}</span>
                            <span className="shrink-0 font-mono-num text-[10px] opacity-75">
                              {formatBytes(f.size_bytes)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </aside>

                <div className="flex min-w-0 flex-col bg-surface">
                  <div className="flex items-center justify-between gap-2 border-b border-line bg-subtle/40 px-4 py-2.5 text-xs">
                    <span className="truncate font-mono-num font-semibold text-ink">
                      {selectedFile}
                    </span>
                    {fileContent && (
                      <button
                        type="button"
                        onClick={() => copy('code', fileContent)}
                        className="min-h-8 rounded border border-line bg-surface px-2.5 text-xs font-medium text-ink hover:border-line-strong"
                      >
                        {copiedKey === 'code' ? '已复制源码' : '复制代码'}
                      </button>
                    )}
                  </div>
                  <div className="max-h-[520px] flex-1 overflow-auto p-4">
                    {fileLoading ? (
                      <p className="text-xs text-ink-3">正在读取文件内容...</p>
                    ) : fileError ? (
                      <p className="text-xs font-medium text-err-ink">{fileError}</p>
                    ) : (
                      <pre className="font-mono-num text-xs leading-6 text-ink-2">
                        <code>{fileContent}</code>
                      </pre>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Trajectory Inspector */}
        {activeTab === 'trajectory' && (
          <div className="p-4 sm:p-5">
            {!instance.has_trajectory ? (
              <p className="py-10 text-center text-sm text-ink-3">该实例尚未上传执行轨迹。</p>
            ) : trajectoryRaw === null ? (
              <p className="py-10 text-center text-sm text-ink-3">正在读取轨迹记录...</p>
            ) : (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['all', '全部步骤'],
                        ['thought', '思考'],
                        ['tool_call', '工具调用'],
                        ['tool_result', '执行结果'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={trajFilter === id}
                        onClick={() => setTrajFilter(id)}
                        className={`min-h-8 rounded-md border px-3 text-xs font-medium transition-colors ${
                          trajFilter === id
                            ? 'border-transparent bg-accent-soft font-semibold text-accent-soft-ink'
                            : 'border-line bg-bg text-ink-2 hover:border-line-strong hover:text-ink'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTrajRawMode((v) => !v)}
                      className="min-h-8 rounded-md border border-line bg-bg px-3 text-xs font-medium text-ink hover:border-line-strong"
                    >
                      {trajRawMode ? '切换步骤视图' : '查看原始 JSON'}
                    </button>
                    <a
                      href={`/api/instances/${encodeURIComponent(instance.id)}/trajectory`}
                      download={`trajectory-${instance.id.slice(0, 8)}.json`}
                      className="inline-flex min-h-8 items-center rounded-md border border-line bg-subtle px-3 text-xs font-medium text-ink hover:border-line-strong"
                    >
                      下载轨迹
                    </a>
                  </div>
                </div>

                {trajRawMode || !parsedTraj.isStructured ? (
                  <pre className="max-h-[520px] overflow-auto rounded-md border border-line bg-bg p-4 font-mono-num text-xs leading-6 text-ink-2">
                    <code>{trajectoryRaw}</code>
                  </pre>
                ) : (
                  <ol className="divide-y divide-line overflow-hidden rounded-md border border-line">
                    {filteredSteps.map((s) => (
                      <li key={s.step} className="bg-bg p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-accent-soft px-2 py-0.5 font-mono-num text-xs font-bold text-accent-soft-ink">
                              #{s.step}
                            </span>
                            <span className="rounded border border-line bg-surface px-2 py-0.5 font-mono-num text-[11px] text-ink-3">
                              {s.tool ? `${s.kind} / ${s.tool}` : s.kind}
                            </span>
                            <span className="text-sm font-semibold text-ink">{s.title}</span>
                          </div>
                          <div className="flex items-center gap-3 font-mono-num text-xs text-ink-3">
                            {s.duration_ms != null && <span>{formatDuration(s.duration_ms)}</span>}
                            {s.tokens != null && <span>{formatTokens(s.tokens)} tok</span>}
                          </div>
                        </div>
                        <pre className="mt-2 whitespace-pre-wrap font-mono-num text-xs leading-5 text-ink-2">
                          {s.detail}
                        </pre>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Acceptance Checklist (AI-generated per target) */}
        {activeTab === 'acceptance' && (
          <div className="p-4 sm:p-5">
            {instance.acceptance_results.length === 0 ? (
              <p className="py-10 text-center text-xs text-ink-3">暂无验收记录</p>
            ) : (
              <ul className="divide-y divide-line">
                {instance.acceptance_results.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex flex-wrap items-start justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded border px-2 py-0.5 text-xs font-semibold ${
                            item.passed
                              ? 'border-ok-border bg-ok-bg text-ok-ink'
                              : 'border-err-border bg-err-bg text-err-ink'
                          }`}
                        >
                          {item.passed ? '通过' : '未通过'}
                        </span>
                        <span className="text-sm font-semibold text-ink">{item.title}</span>
                      </div>
                      {item.note && (
                        <p className="mt-1.5 text-xs leading-5 text-ink-3">{item.note}</p>
                      )}
                    </div>
                    {item.score != null && (
                      <span className="shrink-0 rounded border border-line bg-subtle px-2.5 py-1 font-mono-num text-xs font-semibold text-ink">
                        {item.score} 分
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Instance-Specific Tier Grading Comments */}
      <div className="mt-8">
        <CommentsPanel
          topicSlug={instance.topic_slug}
          instances={[instance]}
          lockedInstance={instance}
          user={user}
          guest={guest}
          refreshKey={refreshKey}
          onCommentChanged={() => {
            void loadInstance();
            onActorMayHaveChanged();
          }}
        />
      </div>
    </main>
  );
}
