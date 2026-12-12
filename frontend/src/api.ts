import type { CommentStance, TierId } from './tiers';

export interface UserPublic {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_hue: number;
  avatar_url: string | null;
  is_admin: boolean;
  is_founder: boolean;
  github_login: string | null;
  has_password: boolean;
  created_at: string;
}

export interface PublicAuthConfig {
  github_enabled: boolean;
  github_allow_registration: boolean;
  github_allowed_org: string;
}

export interface AdminSettings {
  github_oauth_enabled: boolean;
  github_allow_registration: boolean;
  github_client_id: string;
  has_github_client_secret: boolean;
  github_client_secret_hint: string;
  github_callback_url: string;
  github_allowed_org: string;
  suggested_callback_url: string;
  updated_at: string;
}

export interface GuestPublic {
  id: string;
  nickname: string;
  avatar_hue: number;
  topic_count: number;
  instance_count: number;
  comment_count: number;
}

export interface MeResp {
  user: UserPublic | null;
  guest: GuestPublic | null;
  claimed_count: number;
}

export interface AuthorBadge {
  name: string;
  username: string | null;
  avatar_hue: number;
  avatar_url: string | null;
  is_guest: boolean;
  is_admin: boolean;
  is_founder: boolean;
}

export interface AcceptanceCriterion {
  id: string;
  title: string;
  description: string;
  weight: number;
}

export interface AcceptanceResultItem {
  title: string;
  passed: boolean;
  score?: number | null;
  note: string;
}

export interface TierCounts {
  hang: number;
  dingji: number;
  renshangren: number;
  npc: number;
  lawanle: number;
  unranked: number;
}

export interface TierSummaryItem {
  id: string;
  harness: string;
  llm_model: string;
  tier: TierId;
  status: 'pending' | 'submitted';
}

export interface TopicCard {
  id: string;
  slug: string;
  title: string;
  summary: string;
  prompt_preview: string;
  category: string;
  tags: string[];
  criteria_count: number;
  instance_count: number;
  submitted_count: number;
  comment_count: number;
  tier_counts: TierCounts;
  top_instances: TierSummaryItem[];
  author: AuthorBadge;
  is_owner: boolean;
  created_at: string;
  updated_at: string;
}

export interface TopicDetail {
  id: string;
  slug: string;
  title: string;
  summary: string;
  prompt: string;
  acceptance_criteria: AcceptanceCriterion[];
  category: string;
  tags: string[];
  author: AuthorBadge;
  is_owner: boolean;
  instance_count: number;
  comment_count: number;
  created_at: string;
  updated_at: string;
}

export interface StanceSummary {
  agree: number;
  overrated: number;
  underrated: number;
}

export interface InstanceItem {
  id: string;
  topic_id: string;
  topic_slug: string;
  topic_title: string;
  title: string;
  harness: string;
  llm_model: string;
  status: 'pending' | 'submitted';
  tier: TierId;
  tier_rank: number;
  tier_note: string;
  tier_updated_at: string | null;
  duration_ms: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  total_tokens: number;
  cost_usd: number | null;
  artifact_size_bytes: number;
  summary: string;
  acceptance_results: AcceptanceResultItem[];
  acceptance_passed: number;
  acceptance_total: number;
  has_trajectory: boolean;
  trajectory_steps: number;
  has_source: boolean;
  source_file_count: number;
  source_size_bytes: number;
  report_url: string | null;
  report_size_bytes: number;
  comment_count: number;
  stances: StanceSummary;
  author: AuthorBadge;
  is_owner: boolean;
  can_edit: boolean;
  submit_token?: string;
  created_at: string;
  updated_at: string;
}

export interface SourceFileEntry {
  path: string;
  size_bytes: number;
  is_text: boolean;
}

export interface InstanceDetail extends InstanceItem {
  source_files: SourceFileEntry[];
}

export interface DashboardPageData<T> {
  items: T[];
  page: number;
  page_count: number;
  total: number;
}

export type DashboardInstance = Pick<InstanceItem,
  'id' | 'title' | 'topic_title' | 'harness' | 'llm_model' | 'status' | 'summary' | 'duration_ms' | 'total_tokens' | 'updated_at'
>;
export type DashboardTopic = Pick<TopicDetail, 'slug' | 'title' | 'summary' | 'category' | 'instance_count' | 'updated_at'>;
export type TopicUpdate = Partial<Pick<TopicDetail, 'title' | 'summary' | 'prompt' | 'category' | 'tags' | 'acceptance_criteria'>> & {
  expected_updated_at: string;
};

export interface ModelTaskEntry {
  instance_id: string;
  topic_slug: string;
  topic_title: string;
  harness: string;
  tier: TierId;
  status: 'pending' | 'submitted';
  duration_ms: number;
  total_tokens: number;
  artifact_size_bytes: number;
  acceptance_passed: number;
  acceptance_total: number;
  tier_note: string;
  summary: string;
  report_url: string | null;
  updated_at: string;
}

export interface ModelOverviewItem {
  llm_model: string;
  harnesses: string[];
  total_runs: number;
  ranked_runs: number;
  tier_counts: TopicCard['tier_counts'];
  avg_score: number;
  avg_duration_ms: number;
  avg_total_tokens: number;
  acceptance_passed: number;
  acceptance_total: number;
  entries: ModelTaskEntry[];
}

export interface TierLogItem {
  id: string;
  instance_id: string;
  instance_label: string;
  from_tier: TierId;
  to_tier: TierId;
  from_rank: number;
  to_rank: number;
  reason: string;
  operator_name: string;
  created_at: string;
}

export interface CommentItem {
  id: string;
  topic_id: string;
  instance_id: string | null;
  instance_label: string | null;
  target_tier: TierId | null;
  stance: CommentStance;
  body: string;
  author: AuthorBadge;
  can_delete: boolean;
  created_at: string;
}

export interface McpTokenInfo {
  id: string;
  name: string;
  expires_at: string;
  created_at: string;
}

export interface TierLogsPageResp {
  items: TierLogItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface AdminUserRow {
  id: string;
  username: string;
  display_name: string;
  avatar_hue: number;
  avatar_url: string | null;
  is_admin: boolean;
  is_founder: boolean;
  github_login: string | null;
  created_at: string;
  topic_count: number;
  instance_count: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `请求失败 (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  authConfig: () => request<PublicAuthConfig>('/api/auth/config'),
  me: () => request<MeResp>('/api/auth/me'),
  register: (body: { username: string; display_name?: string; password: string }) =>
    request<MeResp>('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  login: (body: { username: string; password: string }) =>
    request<MeResp>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  logout: () => request<MeResp>('/api/auth/logout', { method: 'POST' }),
  updateMe: (body: { display_name?: string; bio?: string; avatar_hue?: number }) =>
    request<MeResp>('/api/auth/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  changePassword: (body: { current_password: string; new_password: string }) =>
    request<void>('/api/auth/me/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append('avatar', file);
    return request<MeResp>('/api/auth/me/avatar', {
      method: 'POST',
      body: form,
    });
  },
  deleteAvatar: () => request<MeResp>('/api/auth/me/avatar', { method: 'DELETE' }),
  updateGuest: (nickname: string) =>
    request<MeResp>('/api/auth/guest', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname }),
    }),
  claimGuest: () => request<MeResp>('/api/auth/claim-guest', { method: 'POST' }),
  linkGithub: (password: string) =>
    request<{ url: string }>('/api/auth/github/link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }),
  unlinkGithub: (password: string) =>
    request<UserPublic>('/api/auth/github/link', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }),

  listMcpTokens: () => request<McpTokenInfo[]>('/api/auth/mcp-tokens'),
  createMcpToken: (name: string) =>
    request<{ info: McpTokenInfo; token: string }>('/api/auth/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }),
  revokeMcpToken: (id: string) =>
    request<void>(`/api/auth/mcp-tokens/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getAdminSettings: () => request<AdminSettings>('/api/admin/settings'),
  updateAdminSettings: (body: {
    github_oauth_enabled: boolean;
    github_allow_registration: boolean;
    github_client_id: string;
    github_client_secret?: string;
    clear_github_client_secret?: boolean;
    github_callback_url: string;
    github_allowed_org: string;
  }) =>
    request<AdminSettings>('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  listAdminUsers: () => request<AdminUserRow[]>('/api/admin/users'),
  updateUserRole: (id: string, is_admin: boolean) =>
    request<void>(`/api/admin/users/${encodeURIComponent(id)}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_admin }),
    }),

  listTopics: (params: { q?: string; category?: string; sort?: string; limit?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.category && params.category !== 'all') sp.set('category', params.category);
    if (params.sort) sp.set('sort', params.sort);
    if (params.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return request<{ items: TopicCard[]; total: number }>(`/api/topics${qs ? `?${qs}` : ''}`);
  },
  getTopic: (slug: string) => request<TopicDetail>(`/api/topics/${encodeURIComponent(slug)}`),
  updateTopic: (slug: string, changes: TopicUpdate) =>
    request<TopicDetail>(`/api/topics/${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
    }),
  createTopic: (body: {
    title: string;
    slug?: string;
    summary?: string;
    prompt: string;
    category?: string;
    tags?: string[];
    acceptance_criteria?: { title: string; description: string; weight: number }[];
    guest_nickname?: string;
  }) =>
    request<TopicDetail>('/api/topics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteTopic: (slug: string) =>
    request<void>(`/api/topics/${encodeURIComponent(slug)}`, { method: 'DELETE' }),

  listTopicInstances: (slug: string) =>
    request<InstanceItem[]>(`/api/topics/${encodeURIComponent(slug)}/instances`),
  listMyInstances: (page: number) => request<DashboardPageData<DashboardInstance>>(`/api/auth/me/instances?page=${page}`),
  listMyTopics: (page: number) => request<DashboardPageData<DashboardTopic>>(`/api/auth/me/topics?page=${page}`),
  createInstance: (
    slug: string,
    body: {
      title?: string;
      harness: string;
      llm_model: string;
      summary?: string;
      guest_nickname?: string;
    },
  ) =>
    request<InstanceDetail>(`/api/topics/${encodeURIComponent(slug)}/instances`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  getInstance: (id: string) => request<InstanceDetail>(`/api/instances/${encodeURIComponent(id)}`),
  editInstance: (id: string, form: FormData) =>
    request<InstanceDetail>(`/api/instances/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: form,
    }),
  deleteInstance: (id: string) =>
    request<void>(`/api/instances/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  uploadInstanceMultipart: (id: string, form: FormData) =>
    request<InstanceDetail>(`/api/instances/${encodeURIComponent(id)}/upload`, {
      method: 'POST',
      body: form,
    }),
  submitInstanceJson: (id: string, body: Record<string, unknown>) =>
    request<InstanceDetail>(`/api/instances/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateInstanceTier: (id: string, body: { tier: TierId; tier_rank?: number; tier_note?: string }) =>
    request<InstanceDetail>(`/api/instances/${encodeURIComponent(id)}/tier`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  reorderTopicTiers: (
    slug: string,
    placements: { instance_id: string; tier: TierId; tier_rank: number; tier_note?: string }[],
  ) =>
    request<InstanceItem[]>(`/api/topics/${encodeURIComponent(slug)}/tiers`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ placements }),
    }),
  listTopicTierLogs: (slug: string, page = 1, pageSize = 10) =>
    request<TierLogsPageResp>(
      `/api/topics/${encodeURIComponent(slug)}/tier-logs?page=${page}&page_size=${pageSize}`,
    ),
  listModelsOverview: () => request<ModelOverviewItem[]>('/api/models'),

  getTrajectory: async (id: string): Promise<string> => {
    const res = await fetch(`/api/instances/${encodeURIComponent(id)}/trajectory`, {
      credentials: 'include',
    });
    if (!res.ok) throw new Error('轨迹加载失败');
    return res.text();
  },
  getSourceFile: (id: string, path: string) =>
    request<{ path: string; content: string }>(
      `/api/instances/${encodeURIComponent(id)}/source-file?path=${encodeURIComponent(path)}`,
    ),

  listComments: (slug: string, params: { instance_id?: string; scope?: 'all' | 'topic' | 'tier' } = {}) => {
    const sp = new URLSearchParams();
    if (params.instance_id) sp.set('instance_id', params.instance_id);
    if (params.scope) sp.set('scope', params.scope);
    const qs = sp.toString();
    return request<CommentItem[]>(
      `/api/topics/${encodeURIComponent(slug)}/comments${qs ? `?${qs}` : ''}`,
    );
  },
  createComment: (
    slug: string,
    body: {
      instance_id?: string;
      stance?: CommentStance;
      body: string;
      guest_nickname?: string;
    },
  ) =>
    request<CommentItem>(`/api/topics/${encodeURIComponent(slug)}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteComment: (id: string) =>
    request<void>(`/api/comments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function formatDuration(ms: number): string {
  if (!ms || ms <= 0) return '暂无';
  if (ms < 1000) return `${ms} ms`;
  const totalSec = ms / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(1)}s`;
  const m = Math.floor(totalSec / 60);
  const s = Math.round(totalSec % 60);
  return `${m}m ${s.toString().padStart(2, '0')}s`;
}

export function formatTokens(n: number): string {
  if (!n || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff) || diff < 0) return '刚刚';
  const min = Math.floor(diff / 60_000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day} 天前`;
  return new Date(iso).toLocaleDateString('zh-CN');
}

export function buildAgentInstanceUrl(instanceId: string, submitToken?: string): string {
  const base = window.location.origin;
  return submitToken
    ? `${base}/instances/${instanceId}?token=${encodeURIComponent(submitToken)}`
    : `${base}/instances/${instanceId}`;
}

export function buildAgentOneClickPrompt(
  instanceId: string,
  topicTitle: string,
  submitToken?: string,
): string {
  const url = buildAgentInstanceUrl(instanceId, submitToken);
  return `请使用 llm-eval-hub MCP 完成以下评测任务并上传全量结果：
1. 调用 get_eval_task(instance_url_or_id="${url}") 获取《${topicTitle}》的评测目标与提示词；
2. 由你根据任务目标自主制定客观可验证的验收清单（3-6 条），独立完成实现与逐项自检，并记录真实耗时(duration_ms)、Token 消耗、完整轨迹(trajectory)、验收清单及结果(acceptance_results)、完整源码(source_files / source_zip_base64)与可交互 HTML 报告(html_report)；
3. 调用 submit_eval_result(instance_url_or_id="${url}", ...) 将结果回传到平台。`;
}
