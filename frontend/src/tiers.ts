export type TierId = 'hang' | 'dingji' | 'renshangren' | 'npc' | 'lawanle' | 'unranked';

export interface TierMeta {
  id: TierId;
  label: string;
  shortLabel: string;
  subtitle: string;
  stampClass: string;
  rowTint: string;
  pillClass: string;
  borderHover: string;
}

export const RANKED_TIERS: TierMeta[] = [
  {
    id: 'hang',
    label: '夯',
    shortLabel: '夯',
    subtitle: '断层领先',
    stampClass: 'bg-[var(--t1-bg)] text-[var(--t1-ink)]',
    rowTint: 'bg-surface',
    pillClass: 'border-transparent bg-[var(--t1-bg)] text-[var(--t1-ink)]',
    borderHover: 'hover:border-accent',
  },
  {
    id: 'dingji',
    label: '顶级',
    shortLabel: '顶',
    subtitle: '硬实力扎实',
    stampClass: 'bg-[var(--t2-bg)] text-[var(--t2-ink)]',
    rowTint: 'bg-surface',
    pillClass: 'border-line bg-[var(--t2-bg)] text-[var(--t2-ink)]',
    borderHover: 'hover:border-line-strong',
  },
  {
    id: 'renshangren',
    label: '人上人',
    shortLabel: '人',
    subtitle: '稳健靠谱',
    stampClass: 'bg-[var(--t3-bg)] text-[var(--t3-ink)]',
    rowTint: 'bg-surface',
    pillClass: 'border-line bg-[var(--t3-bg)] text-[var(--t3-ink)]',
    borderHover: 'hover:border-line-strong',
  },
  {
    id: 'npc',
    label: 'NPC',
    shortLabel: 'N',
    subtitle: '中规中矩',
    stampClass: 'bg-[var(--t4-bg)] text-[var(--t4-ink)]',
    rowTint: 'bg-surface',
    pillClass: 'border-line bg-[var(--t4-bg)] text-[var(--t4-ink)]',
    borderHover: 'hover:border-line-strong',
  },
  {
    id: 'lawanle',
    label: '拉完了',
    shortLabel: '拉',
    subtitle: '难以验收',
    stampClass: 'bg-[var(--t5-bg)] text-[var(--t5-ink)]',
    rowTint: 'bg-surface',
    pillClass: 'border-line bg-[var(--t5-bg)] text-[var(--t5-ink)]',
    borderHover: 'hover:border-line-strong',
  },
];

export const UNRANKED_TIER: TierMeta = {
  id: 'unranked',
  label: '待评级',
  shortLabel: '待',
  subtitle: '待管理员定级',
  stampClass: 'bg-[var(--tu-bg)] text-[var(--tu-ink)]',
  rowTint: 'bg-surface',
  pillClass: 'border-line bg-[var(--tu-bg)] text-[var(--tu-ink)]',
  borderHover: 'hover:border-line-strong',
};

export const ALL_TIERS: TierMeta[] = [...RANKED_TIERS, UNRANKED_TIER];

export function getTierMeta(tier: string): TierMeta {
  return ALL_TIERS.find((t) => t.id === tier) ?? UNRANKED_TIER;
}

export const CATEGORIES = [
  { id: 'all', label: '全部领域' },
  { id: 'game_dev', label: '游戏开发' },
  { id: 'shader', label: '图形与 Shader' },
  { id: 'frontend', label: '前端交互' },
  { id: 'algorithm', label: '算法可视化' },
  { id: 'fullstack', label: '全栈工程' },
  { id: 'other', label: '综合能力' },
] as const;

export function categoryLabel(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id;
}

export const HARNESS_PRESETS = [
  'Claude Code',
  'Codex',
  'Antigravity',
  'Cursor',
  'Windsurf',
  'Aider',
  'OpenHands',
  'Cline',
];

export const MODEL_PRESETS = [
  'Claude Opus 4.6',
  'Claude Sonnet 4.5',
  'GPT-5.4',
  'Gemini 3.1 Pro',
  'DeepSeek-R1',
  'Qwen3-Coder',
  'o3-pro',
];

export type CommentStance = 'neutral' | 'agree' | 'overrated' | 'underrated';

export const STANCE_META: Record<
  CommentStance,
  { label: string; badgeClass: string; activeClass: string }
> = {
  neutral: {
    label: '一般讨论',
    badgeClass: 'border-line bg-subtle text-ink-2',
    activeClass: 'border-accent bg-accent text-accent-ink',
  },
  agree: {
    label: '同意评级',
    badgeClass: 'border-ok-border bg-ok-bg text-ok-ink',
    activeClass: 'border-ok-border bg-ok-bg text-ok-ink ring-1 ring-ok-ink',
  },
  overrated: {
    label: '给高了',
    badgeClass: 'border-err-border bg-err-bg text-err-ink',
    activeClass: 'border-err-border bg-err-bg text-err-ink ring-1 ring-err-ink',
  },
  underrated: {
    label: '给低了',
    badgeClass: 'border-warn-border bg-warn-bg text-warn-ink',
    activeClass: 'border-warn-border bg-warn-bg text-warn-ink ring-1 ring-warn-ink',
  },
};
