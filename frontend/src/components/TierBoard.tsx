import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  formatBytes,
  formatDuration,
  formatTokens,
  type InstanceItem,
} from '../api';
import { ALL_TIERS, getTierMeta, RANKED_TIERS, UNRANKED_TIER, type TierId } from '../tiers';
import { InfoTip } from './InfoTip';
import { InstancePreview } from './InstancePreview';

interface TierBoardProps {
  instances: InstanceItem[];
  isAdmin: boolean;
  onOpenInstance: (id: string) => void;
  onAdminUpdateTier: (
    instanceId: string,
    tier: TierId,
    tierNote?: string,
  ) => Promise<void>;
  onAdminReorderTiers: (
    placements: { instance_id: string; tier: TierId; tier_rank: number }[],
    summaryText: string,
  ) => Promise<void>;
}

export function TierBoard({
  instances,
  isAdmin,
  onOpenInstance,
  onAdminUpdateTier,
  onAdminReorderTiers,
}: TierBoardProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverTier, setDragOverTier] = useState<TierId | null>(null);
  const [dragOverCardId, setDragOverCardId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);

  const [editing, setEditing] = useState<InstanceItem | null>(null);
  const [editTier, setEditTier] = useState<TierId>('unranked');
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);

  const dragPointerYRef = useRef<number | null>(null);

  // Smooth edge auto-scroll & wheel scroll while dragging a card
  useEffect(() => {
    if (!draggingId) {
      dragPointerYRef.current = null;
      return;
    }

    const EDGE_PX = 120;
    const MIN_SPEED = 5;
    const MAX_SPEED = 22;
    let rafId = 0;

    const tick = () => {
      const y = dragPointerYRef.current;
      if (y !== null) {
        const vh = window.innerHeight;
        if (y < EDGE_PX) {
          const ratio = Math.min(1, (EDGE_PX - y) / EDGE_PX);
          window.scrollBy({ top: -Math.round(MIN_SPEED + ratio * (MAX_SPEED - MIN_SPEED)), behavior: 'instant' });
        } else if (y > vh - EDGE_PX) {
          const ratio = Math.min(1, (y - (vh - EDGE_PX)) / EDGE_PX);
          window.scrollBy({ top: Math.round(MIN_SPEED + ratio * (MAX_SPEED - MIN_SPEED)), behavior: 'instant' });
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const onWindowDragOver = (e: globalThis.DragEvent) => {
      e.preventDefault();
      if (e.clientY > 0 || e.clientX > 0) {
        dragPointerYRef.current = e.clientY;
      }
    };

    const onWindowWheel = (e: WheelEvent) => {
      if (e.deltaY !== 0) {
        window.scrollBy({ top: e.deltaY, behavior: 'instant' });
      }
    };

    const stopScroll = () => {
      dragPointerYRef.current = null;
    };

    rafId = window.requestAnimationFrame(tick);
    window.addEventListener('dragover', onWindowDragOver);
    window.addEventListener('wheel', onWindowWheel, { passive: true });
    window.addEventListener('drop', stopScroll);
    window.addEventListener('dragend', stopScroll);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('dragover', onWindowDragOver);
      window.removeEventListener('wheel', onWindowWheel);
      window.removeEventListener('drop', stopScroll);
      window.removeEventListener('dragend', stopScroll);
    };
  }, [draggingId]);

  const grouped = new Map<TierId, InstanceItem[]>();
  for (const t of ALL_TIERS) grouped.set(t.id, []);
  for (const inst of instances) {
    const bucket = grouped.get(inst.tier) ?? grouped.get('unranked')!;
    bucket.push(inst);
  }
  for (const bucket of grouped.values()) {
    bucket.sort((a, b) => a.tier_rank - b.tier_rank);
  }

  function openEditor(inst: InstanceItem) {
    setEditing(inst);
    setEditTier(inst.tier);
    setEditNote(inst.tier_note);
  }

  async function saveEditor() {
    if (!editing || saving) return;
    setSaving(true);
    try {
      await onAdminUpdateTier(editing.id, editTier, editNote);
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  function clearDragState() {
    setDraggingId(null);
    setDragOverTier(null);
    setDragOverCardId(null);
  }

  function getDraggedId(e: DragEvent): string | null {
    return draggingId || e.dataTransfer.getData('text/plain') || null;
  }

  async function commitDrop(
    draggedId: string,
    targetTier: TierId,
    beforeInstanceId?: string,
  ) {
    clearDragState();
    if (!isAdmin || reordering) return;
    const dragged = instances.find((i) => i.id === draggedId);
    if (!dragged) return;
    if (beforeInstanceId === dragged.id) return;

    const sourceTier = dragged.tier;
    const sourceList = (grouped.get(sourceTier) ?? []).filter((i) => i.id !== dragged.id);
    const targetBase =
      sourceTier === targetTier
        ? [...sourceList]
        : [...(grouped.get(targetTier) ?? [])];

    let insertIndex = targetBase.length;
    if (beforeInstanceId) {
      const idx = targetBase.findIndex((i) => i.id === beforeInstanceId);
      if (idx >= 0) insertIndex = idx;
    }

    targetBase.splice(insertIndex, 0, { ...dragged, tier: targetTier });

    if (sourceTier === targetTier) {
      const oldOrder = (grouped.get(sourceTier) ?? []).map((i) => i.id);
      const newOrder = targetBase.map((i) => i.id);
      if (oldOrder.length === newOrder.length && oldOrder.every((id, i) => id === newOrder[i])) {
        return;
      }
    }

    const placements: { instance_id: string; tier: TierId; tier_rank: number }[] = [];
    targetBase.forEach((item, index) => {
      placements.push({ instance_id: item.id, tier: targetTier, tier_rank: index });
    });
    if (sourceTier !== targetTier) {
      sourceList.forEach((item, index) => {
        placements.push({ instance_id: item.id, tier: sourceTier, tier_rank: index });
      });
    }

    const tierLabel = getTierMeta(targetTier).label;
    const summaryText =
      sourceTier === targetTier
        ? `已调整「${tierLabel}」内 ${dragged.llm_model} 顺序`
        : `已将 ${dragged.llm_model} 移至「${tierLabel}」`;

    setReordering(true);
    try {
      await onAdminReorderTiers(placements, summaryText);
    } finally {
      setReordering(false);
    }
  }

  function renderInstanceCard(inst: InstanceItem, tierId: TierId, tierBorderHover: string) {
    const isPending = inst.status === 'pending';
    const passText =
      inst.acceptance_total > 0
        ? `${inst.acceptance_passed}/${inst.acceptance_total}`
        : isPending
          ? '待传'
          : '-';
    const isDropBefore = dragOverCardId === inst.id && draggingId !== inst.id;
    const previewLine = inst.tier_note || inst.summary;

    return (
      <article
        key={inst.id}
        data-instance-id={inst.id}
        data-tier={tierId}
        draggable={isAdmin}
        onDragStart={(e) => {
          if (!isAdmin) return;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', inst.id);
          setDraggingId(inst.id);
        }}
        onDragOver={(e) => {
          if (!isAdmin) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'move';
          setDragOverTier(tierId);
          if (draggingId !== inst.id) {
            setDragOverCardId(inst.id);
          }
        }}
        onDrop={(e) => {
          if (!isAdmin) return;
          e.preventDefault();
          e.stopPropagation();
          const id = getDraggedId(e);
          if (id) void commitDrop(id, tierId, inst.id);
        }}
        onDragEnd={clearDragState}
        className={`relative flex w-full min-w-0 flex-col rounded-md border bg-surface p-3 transition-all sm:w-[272px] ${
          isDropBefore
            ? 'border-accent ring-2 ring-accent/50'
            : `border-line ${tierBorderHover}`
        } ${isAdmin ? 'cursor-grab active:cursor-grabbing' : ''} ${
          draggingId === inst.id ? 'scale-[0.98] opacity-40' : ''
        }`}
      >
        {/* Preview Thumbnail */}
        <button
          type="button"
          onClick={() => onOpenInstance(inst.id)}
          aria-label={`查看 ${inst.llm_model} 评测详情`}
          className="block w-full text-left"
        >
          <InstancePreview
            reportUrl={inst.report_url}
            title={inst.llm_model}
            pending={isPending}
          />
        </button>

        {/* Title Row */}
        <div className="mt-2.5 flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-1.5">
            {isAdmin && (
              <span
                aria-hidden="true"
                title="拖动调整排位"
                className="mt-0.5 inline-flex shrink-0 select-none flex-col gap-[3px] rounded p-0.5 text-ink-3"
              >
                <span className="flex gap-[3px]">
                  <span className="h-[3px] w-[3px] rounded-full bg-current" />
                  <span className="h-[3px] w-[3px] rounded-full bg-current" />
                </span>
                <span className="flex gap-[3px]">
                  <span className="h-[3px] w-[3px] rounded-full bg-current" />
                  <span className="h-[3px] w-[3px] rounded-full bg-current" />
                </span>
                <span className="flex gap-[3px]">
                  <span className="h-[3px] w-[3px] rounded-full bg-current" />
                  <span className="h-[3px] w-[3px] rounded-full bg-current" />
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={() => onOpenInstance(inst.id)}
              className="min-w-0 flex-1 text-left"
            >
              <div className="truncate text-sm font-bold text-ink hover:underline">
                {inst.llm_model}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className="truncate rounded bg-subtle px-1.5 py-0.5 font-mono-num text-[11px] font-medium text-ink-2">
                  {inst.harness}
                </span>
                {isPending && (
                  <span className="shrink-0 rounded border border-warn-border bg-warn-bg px-1.5 py-0.5 text-[10px] font-medium text-warn-ink">
                    待回传
                  </span>
                )}
              </div>
            </button>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => openEditor(inst)}
              className="min-h-7 shrink-0 rounded border border-line bg-bg px-2 text-[11px] font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
            >
              调级
            </button>
          )}
        </div>

        {/* Compact Telemetry */}
        <button
          type="button"
          onClick={() => onOpenInstance(inst.id)}
          className="mt-2.5 grid grid-cols-4 gap-1 rounded border border-line/70 bg-subtle px-2 py-1.5 text-left font-mono-num text-[11px] transition-colors hover:border-line-strong"
        >
          <span className="min-w-0">
            <span className="block text-[10px] text-ink-3">验收</span>
            <strong
              className={
                inst.acceptance_total > 0 && inst.acceptance_passed === inst.acceptance_total
                  ? 'text-ok-ink'
                  : 'text-ink'
              }
            >
              {passText}
            </strong>
          </span>
          <span className="min-w-0">
            <span className="block text-[10px] text-ink-3">耗时</span>
            <strong className="text-ink">{formatDuration(inst.duration_ms)}</strong>
          </span>
          <span className="min-w-0">
            <span className="block text-[10px] text-ink-3">Token</span>
            <strong className="text-ink">{formatTokens(inst.total_tokens)}</strong>
          </span>
          <span className="min-w-0">
            <span className="block text-[10px] text-ink-3">产物</span>
            <strong className="text-ink">{formatBytes(inst.artifact_size_bytes)}</strong>
          </span>
        </button>

        {/* Single-Line Summary */}
        {previewLine && (
          <p
            title={previewLine}
            className="mt-2 truncate text-xs text-ink-2"
          >
            {previewLine}
          </p>
        )}
      </article>
    );
  }

  const unrankedItems = grouped.get('unranked') ?? [];

  return (
    <section aria-label="从夯到拉实测排位板" className="space-y-4">
      <div className="overflow-hidden rounded-md border border-line bg-surface">
        {RANKED_TIERS.map((tier) => {
          const items = grouped.get(tier.id) ?? [];
          const isOver = dragOverTier === tier.id;
          return (
            <div
              key={tier.id}
              data-tier-lane={tier.id}
              onDragOver={(e) => {
                if (!isAdmin) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverTier !== tier.id) setDragOverTier(tier.id);
                if (dragOverCardId) setDragOverCardId(null);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  if (dragOverTier === tier.id) setDragOverTier(null);
                  setDragOverCardId(null);
                }
              }}
              onDrop={(e) => {
                if (!isAdmin) return;
                e.preventDefault();
                const id = getDraggedId(e);
                if (id) void commitDrop(id, tier.id);
              }}
              className={`grid grid-cols-1 border-b border-line last:border-b-0 sm:grid-cols-[104px_minmax(0,1fr)] transition-colors ${
                isOver ? 'bg-accent-soft/45 ring-2 ring-inset ring-accent' : ''
              }`}
            >
              {/* Tier Label Column */}
              <div
                className={`flex flex-row items-center justify-between gap-2 border-b border-line px-4 py-2.5 sm:flex-col sm:justify-center sm:border-b-0 sm:border-r sm:px-2.5 sm:py-4 sm:text-center ${tier.stampClass}`}
              >
                <div className="text-lg font-bold tracking-tight sm:text-xl">{tier.label}</div>
                <span className="rounded bg-black/15 px-2 py-0.5 font-mono-num text-[11px] font-semibold">
                  {items.length}
                </span>
              </div>

              {/* Instances Lane */}
              <div className={`min-h-[104px] p-3 ${isOver ? '' : tier.rowTint}`}>
                {items.length === 0 ? (
                  <div
                    className={`flex h-full min-h-[80px] items-center justify-center rounded-md border border-dashed text-xs transition-colors ${
                      isOver
                        ? 'border-accent bg-accent-soft/50 font-semibold text-accent-soft-ink'
                        : 'border-line text-ink-3'
                    }`}
                  >
                    {isOver ? `松开移入「${tier.label}」` : isAdmin ? '拖入此档' : '暂无'}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    {items.map((inst) => renderInstanceCard(inst, tier.id, tier.borderHover))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Unranked Pool */}
      {(unrankedItems.length > 0 || isAdmin) && (
        <div
          data-tier-lane="unranked"
          onDragOver={(e) => {
            if (!isAdmin) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (dragOverTier !== 'unranked') setDragOverTier('unranked');
            if (dragOverCardId) setDragOverCardId(null);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              if (dragOverTier === 'unranked') setDragOverTier(null);
              setDragOverCardId(null);
            }
          }}
          onDrop={(e) => {
            if (!isAdmin) return;
            e.preventDefault();
            const id = getDraggedId(e);
            if (id) void commitDrop(id, 'unranked');
          }}
          className={`rounded-md border p-3.5 transition-colors ${
            dragOverTier === 'unranked'
              ? 'border-accent bg-accent-soft/45 ring-2 ring-accent'
              : 'border-line bg-subtle/60'
          }`}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded border border-line bg-surface px-2.5 py-0.5 text-xs font-bold text-ink">
                {UNRANKED_TIER.label}
              </span>
              <InfoTip
                text="新提交或待回传实例先进入此池，管理员可直接拖入上方五档"
                align="left"
              />
            </div>
            <span className="font-mono-num text-xs text-ink-3">{unrankedItems.length}</span>
          </div>

          {unrankedItems.length === 0 ? (
            <p className="py-2 text-center text-xs text-ink-3">
              {dragOverTier === 'unranked' ? '松开移回待评级' : '暂无'}
            </p>
          ) : (
            <div className="flex flex-wrap gap-3">
              {unrankedItems.map((inst) =>
                renderInstanceCard(inst, 'unranked', UNRANKED_TIER.borderHover),
              )}
            </div>
          )}
        </div>
      )}

      {/* Admin Quick Tier & Note Dialog */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="tier-edit-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(e) => {
            if (!saving && e.target === e.currentTarget) setEditing(null);
          }}
        >
          <div className="w-full max-w-lg rounded-md border border-line-strong bg-surface p-5 text-ink shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="tier-edit-title" className="text-base font-bold text-ink">
                  调整分级
                </h3>
                <p className="mt-0.5 text-xs text-ink-3">
                  {editing.llm_model} @ {editing.harness}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="关闭调级窗口"
                className="inline-flex h-8 w-8 items-center justify-center rounded border border-line bg-bg text-sm font-bold text-ink-2 hover:border-line-strong hover:text-ink"
              >
                ×
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2">
              {ALL_TIERS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={editTier === t.id}
                  onClick={() => setEditTier(t.id)}
                  className={`min-h-12 rounded-md border px-3 py-2 text-center text-sm font-bold transition-colors ${
                    editTier === t.id
                      ? 'border-accent ring-2 ring-accent ' + t.stampClass
                      : 'border-line bg-bg text-ink hover:border-line-strong'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="mt-4">
              <label htmlFor="tier-note-input" className="mb-1.5 block text-xs font-semibold text-ink">
                评级理由
              </label>
              <textarea
                id="tier-note-input"
                rows={3}
                maxLength={400}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="选填评级依据"
                className="block w-full rounded-md border border-line bg-subtle p-3 text-xs leading-5 text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
              />
            </div>

            <div className="mt-4 flex justify-end gap-2 border-t border-line pt-3.5">
              <button
                type="button"
                onClick={() => setEditing(null)}
                disabled={saving}
                className="min-h-9 rounded-md border border-line bg-bg px-4 text-xs font-medium text-ink hover:border-line-strong"
              >
                取消
              </button>
              <button
                type="button"
                onClick={saveEditor}
                disabled={saving}
                className="min-h-9 rounded-md bg-accent px-4 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-55"
              >
                {saving ? '保存中...' : '确认'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
