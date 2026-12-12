use std::{collections::BTreeMap, path::PathBuf};

use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::Utc;
use poem::{
    Request, Response, handler,
    http::{StatusCode, header},
    web::{Data, Json, Multipart, Path as PathParam, Query, cookie::CookieJar},
};
use rmcp::schemars::{self, JsonSchema};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

use crate::{
    auth::{
        Actor, UserPublic, current_actor_opt, hash_token, random_hex, require_admin, require_user,
        resolve_or_create_actor,
    },
    error::{AppError, AppResult},
    mcp_tokens::bearer_owner,
    state::AppState,
    storage::{
        SourceFileEntry, content_type_for_static, list_bundle_files, read_bundle_text_file,
        sanitize_rel_path, save_inline_source_files, save_single_html_report, save_trajectory,
        save_zip_bundle,
    },
    topics::{AuthorBadge, TierCounts, make_author_badge},
};

pub const VALID_TIERS: &[&str] = &[
    "hang",
    "dingji",
    "renshangren",
    "npc",
    "lawanle",
    "unranked",
];

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct AcceptanceResultItem {
    pub title: String,
    pub passed: bool,
    #[serde(default)]
    pub score: Option<f64>,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct StanceSummary {
    pub agree: i64,
    pub overrated: i64,
    pub underrated: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct InstanceItem {
    pub id: String,
    pub topic_id: String,
    pub topic_slug: String,
    pub topic_title: String,
    pub title: String,
    pub harness: String,
    pub llm_model: String,
    pub status: String,
    pub tier: String,
    pub tier_rank: i64,
    pub tier_note: String,
    pub tier_updated_at: Option<String>,
    pub duration_ms: i64,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cached_tokens: i64,
    pub total_tokens: i64,
    pub cost_usd: Option<f64>,
    pub artifact_size_bytes: i64,
    pub summary: String,
    pub acceptance_results: Vec<AcceptanceResultItem>,
    pub acceptance_passed: i64,
    pub acceptance_total: i64,
    pub has_trajectory: bool,
    pub trajectory_steps: i64,
    pub has_source: bool,
    pub source_file_count: i64,
    pub source_size_bytes: i64,
    pub report_url: Option<String>,
    pub report_size_bytes: i64,
    pub comment_count: i64,
    pub stances: StanceSummary,
    pub author: AuthorBadge,
    pub is_owner: bool,
    pub can_edit: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub submit_token: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct InstanceDetail {
    #[serde(flatten)]
    pub item: InstanceItem,
    pub source_files: Vec<SourceFileEntry>,
}

#[derive(FromRow, Serialize, JsonSchema)]
pub struct MyInstance {
    id: String,
    title: String,
    topic_title: String,
    harness: String,
    llm_model: String,
    status: String,
    summary: String,
    duration_ms: i64,
    total_tokens: i64,
    updated_at: String,
}

#[derive(Deserialize)]
pub struct MyInstancesQuery {
    page: Option<i64>,
}

#[derive(Serialize, JsonSchema)]
pub struct MyInstancesPage {
    items: Vec<MyInstance>,
    page: i64,
    page_count: i64,
    total: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreateInstanceReq {
    pub title: Option<String>,
    pub harness: String,
    pub llm_model: String,
    pub summary: Option<String>,
    pub guest_nickname: Option<String>,
    /// Optional immediate submission payload
    pub submission: Option<SubmitInstancePayload>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct SubmitInstancePayload {
    /// Optional per-instance submit token (extracted automatically if passed via copied URL).
    pub submit_token: Option<String>,
    #[serde(flatten)]
    pub changes: InstanceChanges,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct InstanceChanges {
    /// Optional display title for this evaluation run.
    pub title: Option<String>,
    /// Coding agent / harness name, e.g. `Claude Code`, `Codex`, `Cursor`, `Antigravity`.
    pub harness: Option<String>,
    /// Model name, e.g. `Claude Opus 4.6`, `GPT-5.4`, `Gemini 3.1 Pro`.
    pub llm_model: Option<String>,
    /// Total elapsed duration in milliseconds.
    pub duration_ms: Option<i64>,
    /// Prompt / input tokens consumed.
    pub input_tokens: Option<i64>,
    /// Completion / output tokens consumed.
    pub output_tokens: Option<i64>,
    /// Cached / prompt-cache tokens.
    pub cached_tokens: Option<i64>,
    /// Total tokens consumed (auto-calculated from input + output if omitted).
    pub total_tokens: Option<i64>,
    /// Optional estimated cost in USD.
    pub cost_usd: Option<f64>,
    /// Total artifact size in bytes (auto-calculated from uploaded report/source if omitted).
    pub artifact_size_bytes: Option<i64>,
    /// Brief evaluation summary or self-check report.
    pub summary: Option<String>,
    /// Structured acceptance checklist results.
    pub acceptance_results: Option<Vec<AcceptanceResultItem>>,
    /// Full agent execution trajectory (JSON array, JSONL, or text).
    pub trajectory: Option<String>,
    /// Complete source code as a map of relative path -> file content.
    pub source_files: Option<BTreeMap<String, String>>,
    /// Base64-encoded ZIP archive of complete source code (mutually exclusive with source_files).
    pub source_zip_base64: Option<String>,
    /// Single-file HTML evaluation report or interactive demo HTML.
    pub html_report: Option<String>,
    /// Base64-encoded ZIP bundle for multi-file HTML report (mutually exclusive with html_report).
    pub report_zip_base64: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateTierReq {
    pub tier: String,
    pub tier_rank: Option<i64>,
    pub tier_note: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ReorderTiersReq {
    pub placements: Vec<TierPlacement>,
}

#[derive(Debug, Deserialize)]
pub struct TierPlacement {
    pub instance_id: String,
    pub tier: String,
    pub tier_rank: i64,
    pub tier_note: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SourceFileQuery {
    pub path: String,
}

#[derive(FromRow)]
struct InstanceRow {
    id: String,
    topic_id: String,
    topic_slug: String,
    topic_title: String,
    title: String,
    harness: String,
    llm_model: String,
    status: String,
    tier: String,
    tier_rank: i64,
    tier_note: String,
    tier_updated_at: Option<String>,
    submit_token_plain: String,
    duration_ms: i64,
    input_tokens: i64,
    output_tokens: i64,
    cached_tokens: i64,
    total_tokens: i64,
    cost_usd: Option<f64>,
    artifact_size_bytes: i64,
    summary: String,
    acceptance_results: String,
    acceptance_passed: i64,
    acceptance_total: i64,
    trajectory_file: Option<String>,
    trajectory_steps: i64,
    source_bundle_id: Option<String>,
    source_file_count: i64,
    source_size_bytes: i64,
    report_bundle_id: Option<String>,
    report_entry_file: Option<String>,
    report_size_bytes: i64,
    author_user_id: Option<String>,
    author_guest_id: Option<String>,
    created_at: String,
    updated_at: String,
    user_username: Option<String>,
    user_display_name: Option<String>,
    user_avatar_hue: Option<i64>,
    user_avatar_file: Option<String>,
    user_is_admin: Option<bool>,
    user_is_founder: Option<bool>,
    guest_nickname: Option<String>,
    guest_avatar_hue: Option<i64>,
}

/// Parses an instance ID or a full copied URL such as:
/// - `http://127.0.0.1:5173/instances/<id>?token=<submit_token>`
/// - `http://127.0.0.1:5173/t/<slug>/instances/<id>?token=<submit_token>`
/// - `<id>`
pub fn parse_instance_reference(raw: &str) -> AppResult<(String, Option<String>)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::bad_request("请提供实例 ID 或实例链接"));
    }

    if let Ok(parsed) = url::Url::parse(trimmed) {
        let token = parsed
            .query_pairs()
            .find(|(k, _)| k == "token" || k == "submit_token")
            .map(|(_, v)| v.into_owned())
            .filter(|s| !s.is_empty());
        let segments: Vec<&str> = parsed
            .path_segments()
            .map(|s| s.filter(|seg| !seg.is_empty()).collect())
            .unwrap_or_default();
        if let Some(pos) = segments.iter().position(|s| *s == "instances")
            && let Some(id) = segments.get(pos + 1)
        {
            return Ok(((*id).to_owned(), token));
        }
        if let Some(last) = segments.last() {
            return Ok(((*last).to_owned(), token));
        }
    }

    // Also support path-only `/instances/<id>?token=...`
    if let Some((path_part, query_part)) = trimmed.split_once('?') {
        let token = url::form_urlencoded::parse(query_part.as_bytes())
            .find(|(k, _)| k == "token" || k == "submit_token")
            .map(|(_, v)| v.into_owned())
            .filter(|s| !s.is_empty());
        let id = path_part
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or(path_part)
            .to_owned();
        if !id.is_empty() {
            return Ok((id, token));
        }
    }

    let id = trimmed
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or(trimmed)
        .to_owned();
    Ok((id, None))
}

fn validate_tier(tier: &str) -> AppResult<&str> {
    let normalized = tier.trim().to_ascii_lowercase();
    VALID_TIERS
        .iter()
        .copied()
        .find(|t| *t == normalized)
        .ok_or_else(|| {
            AppError::bad_request(
                "无效的分级，可选值：hang（夯）/ dingji（顶级）/ renshangren（人上人）/ npc（NPC）/ lawanle（拉完了）/ unranked（待评级）",
            )
        })
}

fn make_report_url(bundle_id: Option<&str>, entry: Option<&str>) -> Option<String> {
    let id = bundle_id?;
    let entry = entry?;
    let encoded = url::form_urlencoded::byte_serialize(entry.as_bytes())
        .collect::<String>()
        .replace('+', "%20");
    Some(format!("/report-files/{id}/{encoded}"))
}

async fn hydrate_instance(
    state: &AppState,
    row: InstanceRow,
    actor: Option<&Actor>,
) -> AppResult<InstanceItem> {
    let comment_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM comments WHERE instance_id = ?1")
            .bind(&row.id)
            .fetch_one(&state.db)
            .await?;

    #[derive(FromRow)]
    struct StanceRow {
        stance: String,
        cnt: i64,
    }
    let stance_rows = sqlx::query_as::<_, StanceRow>(
        "SELECT stance, COUNT(*) AS cnt FROM comments WHERE instance_id = ?1 GROUP BY stance",
    )
    .bind(&row.id)
    .fetch_all(&state.db)
    .await?;

    let mut stances = StanceSummary::default();
    for s in stance_rows {
        match s.stance.as_str() {
            "agree" => stances.agree = s.cnt,
            "overrated" => stances.overrated = s.cnt,
            "underrated" => stances.underrated = s.cnt,
            _ => {}
        }
    }

    let acceptance_results: Vec<AcceptanceResultItem> =
        serde_json::from_str(&row.acceptance_results).unwrap_or_default();

    let is_owner = actor
        .map(|a| a.owns(row.author_user_id.as_deref(), row.author_guest_id.as_deref()))
        .unwrap_or(false);
    let can_edit = actor
        .and_then(Actor::user_id)
        .is_some_and(|id| row.author_user_id.as_deref() == Some(id));

    let report_url = make_report_url(
        row.report_bundle_id.as_deref(),
        row.report_entry_file.as_deref(),
    );

    Ok(InstanceItem {
        id: row.id,
        topic_id: row.topic_id,
        topic_slug: row.topic_slug,
        topic_title: row.topic_title,
        title: row.title,
        harness: row.harness,
        llm_model: row.llm_model,
        status: row.status,
        tier: row.tier,
        tier_rank: row.tier_rank,
        tier_note: row.tier_note,
        tier_updated_at: row.tier_updated_at,
        duration_ms: row.duration_ms,
        input_tokens: row.input_tokens,
        output_tokens: row.output_tokens,
        cached_tokens: row.cached_tokens,
        total_tokens: row.total_tokens,
        cost_usd: row.cost_usd,
        artifact_size_bytes: row.artifact_size_bytes,
        summary: row.summary,
        acceptance_results,
        acceptance_passed: row.acceptance_passed,
        acceptance_total: row.acceptance_total,
        has_trajectory: row.trajectory_file.is_some(),
        trajectory_steps: row.trajectory_steps,
        has_source: row.source_bundle_id.is_some(),
        source_file_count: row.source_file_count,
        source_size_bytes: row.source_size_bytes,
        report_url,
        report_size_bytes: row.report_size_bytes,
        comment_count,
        stances,
        author: make_author_badge(
            row.user_username,
            row.user_display_name,
            row.user_avatar_hue,
            row.user_avatar_file,
            row.user_is_admin,
            row.user_is_founder,
            row.guest_nickname,
            row.guest_avatar_hue,
        ),
        is_owner,
        can_edit,
        submit_token: is_owner.then_some(row.submit_token_plain),
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}

const INSTANCE_SELECT: &str = "
    SELECT i.id, i.topic_id, t.slug AS topic_slug, t.title AS topic_title,
           i.title, i.harness, i.llm_model, i.status, i.tier, i.tier_rank, i.tier_note, i.tier_updated_at,
           i.submit_token_plain, i.duration_ms, i.input_tokens, i.output_tokens, i.cached_tokens, i.total_tokens,
           i.cost_usd, i.artifact_size_bytes, i.summary, i.acceptance_results, i.acceptance_passed, i.acceptance_total,
           i.trajectory_file, i.trajectory_steps, i.source_bundle_id, i.source_file_count, i.source_size_bytes,
           i.report_bundle_id, i.report_entry_file, i.report_size_bytes,
           i.author_user_id, i.author_guest_id, i.created_at, i.updated_at,
           u.username AS user_username, u.display_name AS user_display_name,
           u.avatar_hue AS user_avatar_hue, u.avatar_file AS user_avatar_file,
           u.is_admin AS user_is_admin, u.is_founder AS user_is_founder,
           g.nickname AS guest_nickname, g.avatar_hue AS guest_avatar_hue
    FROM eval_instances i
    JOIN eval_topics t ON t.id = i.topic_id
    LEFT JOIN users u ON u.id = i.author_user_id
    LEFT JOIN guest_sessions g ON g.id = i.author_guest_id
";

pub async fn fetch_topic_instances(
    state: &AppState,
    topic_key: &str,
    actor: Option<&Actor>,
) -> AppResult<Vec<InstanceItem>> {
    let sql = format!(
        "{INSTANCE_SELECT}
         WHERE t.slug = ?1 OR t.id = ?1
         ORDER BY
           CASE i.tier
             WHEN 'hang' THEN 1
             WHEN 'dingji' THEN 2
             WHEN 'renshangren' THEN 3
             WHEN 'npc' THEN 4
             WHEN 'lawanle' THEN 5
             ELSE 6
           END ASC,
           i.tier_rank ASC,
           i.updated_at DESC"
    );
    let rows = sqlx::query_as::<_, InstanceRow>(&sql)
        .bind(topic_key.trim())
        .fetch_all(&state.db)
        .await?;

    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        out.push(hydrate_instance(state, row, actor).await?);
    }
    Ok(out)
}

pub async fn fetch_instance_detail(
    state: &AppState,
    id: &str,
    actor: Option<&Actor>,
) -> AppResult<InstanceDetail> {
    let sql = format!("{INSTANCE_SELECT} WHERE i.id = ?1");
    let row = sqlx::query_as::<_, InstanceRow>(&sql)
        .bind(id.trim())
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::not_found("评测实例不存在"))?;

    let source_files = if let Some(ref bundle_id) = row.source_bundle_id {
        list_bundle_files(&state.sources_dir().join(bundle_id))?
    } else {
        Vec::new()
    };

    let item = hydrate_instance(state, row, actor).await?;
    Ok(InstanceDetail { item, source_files })
}

pub async fn create_instance_internal(
    state: &AppState,
    topic_key: &str,
    author_user_id: Option<&str>,
    author_guest_id: Option<&str>,
    harness: &str,
    llm_model: &str,
    title: Option<&str>,
    summary: Option<&str>,
) -> AppResult<(String, String)> {
    let harness = harness.trim();
    let llm_model = llm_model.trim();
    if harness.is_empty() || harness.chars().count() > 64 {
        return Err(AppError::bad_request("Harness 名称须为 1–64 个字符"));
    }
    if llm_model.is_empty() || llm_model.chars().count() > 80 {
        return Err(AppError::bad_request("LLM 模型名称须为 1–80 个字符"));
    }

    let topic_id: String =
        sqlx::query_scalar("SELECT id FROM eval_topics WHERE slug = ?1 OR id = ?1")
            .bind(topic_key.trim())
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::not_found("评测主题不存在"))?;

    let title = title
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(100).collect::<String>())
        .unwrap_or_else(|| format!("{llm_model} @ {harness}"));
    let summary = summary
        .map(str::trim)
        .unwrap_or("")
        .chars()
        .take(600)
        .collect::<String>();

    let id = Uuid::new_v4().to_string();
    let submit_token = format!("sub_{}", random_hex(20));
    let submit_token_hash = hash_token(&submit_token);
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO eval_instances (
            id, topic_id, title, harness, llm_model, status, tier, tier_rank, tier_note,
            submit_token_hash, submit_token_plain, summary,
            author_user_id, author_guest_id, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, 'pending', 'unranked', 0, '', ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
    )
    .bind(&id)
    .bind(&topic_id)
    .bind(&title)
    .bind(harness)
    .bind(llm_model)
    .bind(&submit_token_hash)
    .bind(&submit_token)
    .bind(&summary)
    .bind(author_user_id)
    .bind(author_guest_id)
    .bind(&now)
    .bind(&now)
    .execute(&state.db)
    .await?;

    sqlx::query("UPDATE eval_topics SET updated_at = ?1 WHERE id = ?2")
        .bind(&now)
        .bind(&topic_id)
        .execute(&state.db)
        .await?;

    Ok((id, submit_token))
}

#[derive(FromRow)]
struct AuthCheckRow {
    id: String,
    topic_id: String,
    title: String,
    harness: String,
    llm_model: String,
    updated_at: String,
    submit_token_hash: String,
    duration_ms: i64,
    input_tokens: i64,
    output_tokens: i64,
    cached_tokens: i64,
    total_tokens: i64,
    cost_usd: Option<f64>,
    artifact_size_bytes: i64,
    summary: String,
    acceptance_results: String,
    acceptance_passed: i64,
    acceptance_total: i64,
    trajectory_file: Option<String>,
    trajectory_steps: i64,
    source_bundle_id: Option<String>,
    source_file_count: i64,
    source_size_bytes: i64,
    report_bundle_id: Option<String>,
    report_entry_file: Option<String>,
    report_size_bytes: i64,
    author_user_id: Option<String>,
    author_guest_id: Option<String>,
}

async fn load_submission_row(state: &AppState, instance_id: &str) -> AppResult<AuthCheckRow> {
    sqlx::query_as::<_, AuthCheckRow>(
        "SELECT id, topic_id, title, harness, llm_model, submit_token_hash, updated_at,
                duration_ms, input_tokens, output_tokens, cached_tokens, total_tokens,
                cost_usd, artifact_size_bytes, summary, acceptance_results, acceptance_passed, acceptance_total,
                trajectory_file, trajectory_steps, source_bundle_id, source_file_count, source_size_bytes,
                report_bundle_id, report_entry_file, report_size_bytes,
                author_user_id, author_guest_id
         FROM eval_instances WHERE id = ?1",
    )
    .bind(instance_id.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::not_found("评测实例不存在"))
}

pub async fn apply_submission(
    state: &AppState,
    instance_id: &str,
    actor: Option<&Actor>,
    bearer_user_id: Option<&str>,
    submit_token: Option<&str>,
    payload: SubmitInstancePayload,
) -> AppResult<InstanceDetail> {
    let row = load_submission_row(state, instance_id).await?;
    let token_from_payload = submit_token
        .or(payload.submit_token.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let authorized = actor
        .map(|a| a.owns(row.author_user_id.as_deref(), row.author_guest_id.as_deref()))
        .unwrap_or(false)
        || bearer_user_id.is_some_and(|uid| row.author_user_id.as_deref() == Some(uid))
        || token_from_payload.is_some_and(|t| hash_token(t) == row.submit_token_hash);

    if !authorized {
        return Err(AppError::forbidden(
            "无权提交此实例的结果：请使用包含有效 submit_token 的实例链接，或使用实例创建者账号的 MCP 令牌",
        ));
    }

    save_instance(state, row, actor, payload.changes, None).await
}

struct InstanceEdit<'a> {
    author_id: &'a str,
    clear_cost: bool,
}

// New files are disposable until the database points to them.
#[derive(Default)]
struct UncommittedArtifacts {
    trajectory: Option<PathBuf>,
    source: Option<PathBuf>,
    report: Option<PathBuf>,
}

impl Drop for UncommittedArtifacts {
    fn drop(&mut self) {
        if let Some(path) = self.trajectory.take() {
            let _ = std::fs::remove_file(path);
        }
        if let Some(path) = self.source.take() {
            let _ = std::fs::remove_file(path.with_extension("zip"));
            let _ = std::fs::remove_dir_all(path);
        }
        if let Some(path) = self.report.take() {
            let _ = std::fs::remove_dir_all(path);
        }
    }
}

async fn save_instance(
    state: &AppState,
    row: AuthCheckRow,
    actor: Option<&Actor>,
    payload: InstanceChanges,
    edit: Option<InstanceEdit<'_>>,
) -> AppResult<InstanceDetail> {
    if payload.source_files.is_some() && payload.source_zip_base64.is_some() {
        return Err(AppError::bad_request(
            "source_files 与 source_zip_base64 不能同时提供",
        ));
    }
    if payload.html_report.is_some() && payload.report_zip_base64.is_some() {
        return Err(AppError::bad_request(
            "html_report 与 report_zip_base64 不能同时提供",
        ));
    }

    let harness = payload
        .harness
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(64).collect::<String>())
        .unwrap_or(row.harness);
    let llm_model = payload
        .llm_model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(80).collect::<String>())
        .unwrap_or(row.llm_model);
    let title = payload
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(100).collect::<String>())
        .unwrap_or(row.title);
    let summary = payload
        .summary
        .as_deref()
        .map(str::trim)
        .map(|s| s.chars().take(2000).collect::<String>())
        .unwrap_or(row.summary);

    let duration_ms = payload.duration_ms.unwrap_or(row.duration_ms).max(0);
    let input_tokens = payload.input_tokens.unwrap_or(row.input_tokens).max(0);
    let output_tokens = payload.output_tokens.unwrap_or(row.output_tokens).max(0);
    let cached_tokens = payload.cached_tokens.unwrap_or(row.cached_tokens).max(0);
    let total_tokens = payload
        .total_tokens
        .unwrap_or_else(|| {
            if payload.input_tokens.is_some() || payload.output_tokens.is_some() {
                input_tokens.saturating_add(output_tokens)
            } else {
                row.total_tokens
            }
        })
        .max(0);
    let cost_usd = if edit.as_ref().is_some_and(|edit| edit.clear_cost) {
        None
    } else {
        payload.cost_usd.or(row.cost_usd)
    };

    let (acceptance_results_json, acceptance_passed, acceptance_total) =
        if let Some(items) = payload.acceptance_results {
            let passed = items.iter().filter(|i| i.passed).count() as i64;
            let total = items.len() as i64;
            let json = serde_json::to_string(&items).unwrap_or_else(|_| "[]".to_owned());
            (json, passed, total)
        } else {
            (
                row.acceptance_results,
                row.acceptance_passed,
                row.acceptance_total,
            )
        };

    let mut new_artifacts = UncommittedArtifacts::default();
    let mut obsolete_trajectory = None;
    let (trajectory_file, trajectory_steps) = if let Some(traj) = payload.trajectory {
        let dir = state.trajectories_dir();
        let id_clone = row.id.clone();
        let (file, steps) = tokio::task::spawn_blocking(move || save_trajectory(&dir, &id_clone, &traj))
            .await
            .map_err(AppError::internal)??;
        new_artifacts.trajectory = Some(state.trajectories_dir().join(&file));
        obsolete_trajectory = row.trajectory_file;
        (Some(file), steps)
    } else {
        (row.trajectory_file, row.trajectory_steps)
    };

    let (source_bundle_id, source_file_count, source_size_bytes) = if let Some(files) =
        payload.source_files
    {
        let dir = state.sources_dir();
        let saved = tokio::task::spawn_blocking(move || save_inline_source_files(&dir, &files))
            .await
            .map_err(AppError::internal)??;
        new_artifacts.source = Some(state.sources_dir().join(&saved.bundle_id));
        (Some(saved.bundle_id), saved.file_count, saved.total_bytes)
    } else if let Some(zip_b64) = payload.source_zip_base64 {
        let bytes = STANDARD
            .decode(zip_b64.trim())
            .map_err(|_| AppError::bad_request("source_zip_base64 不是合法的 Base64"))?;
        let dir = state.sources_dir();
        let saved = tokio::task::spawn_blocking(move || save_zip_bundle(&dir, &bytes, false, true))
            .await
            .map_err(AppError::internal)??;
        new_artifacts.source = Some(state.sources_dir().join(&saved.bundle_id));
        (Some(saved.bundle_id), saved.file_count, saved.total_bytes)
    } else {
        (
            row.source_bundle_id,
            row.source_file_count,
            row.source_size_bytes,
        )
    };

    let (report_bundle_id, report_entry_file, report_size_bytes) = if let Some(html) =
        payload.html_report
    {
        let dir = state.reports_dir();
        let saved =
            tokio::task::spawn_blocking(move || save_single_html_report(&dir, html.as_bytes()))
                .await
                .map_err(AppError::internal)??;
        new_artifacts.report = Some(state.reports_dir().join(&saved.bundle_id));
        (Some(saved.bundle_id), saved.entry_file, saved.total_bytes)
    } else if let Some(zip_b64) = payload.report_zip_base64 {
        let bytes = STANDARD
            .decode(zip_b64.trim())
            .map_err(|_| AppError::bad_request("report_zip_base64 不是合法的 Base64"))?;
        let dir = state.reports_dir();
        let saved = tokio::task::spawn_blocking(move || save_zip_bundle(&dir, &bytes, true, false))
            .await
            .map_err(AppError::internal)??;
        new_artifacts.report = Some(state.reports_dir().join(&saved.bundle_id));
        (Some(saved.bundle_id), saved.entry_file, saved.total_bytes)
    } else {
        (
            row.report_bundle_id,
            row.report_entry_file,
            row.report_size_bytes,
        )
    };

    let artifact_size_bytes = payload
        .artifact_size_bytes
        .unwrap_or_else(|| {
            if edit.is_some() && new_artifacts.source.is_none() && new_artifacts.report.is_none() {
                return row.artifact_size_bytes;
            }
            let computed = source_size_bytes.saturating_add(report_size_bytes);
            if computed > 0 {
                computed
            } else {
                row.artifact_size_bytes
            }
        })
        .max(0);

    let now = Utc::now().to_rfc3339();
    let mut tx = state.db.begin().await?;
    let result = sqlx::query(
        "UPDATE eval_instances SET
            title = ?1, harness = ?2, llm_model = ?3,
            status = CASE WHEN ?26 IS NULL THEN 'submitted' ELSE status END,
            duration_ms = ?4, input_tokens = ?5, output_tokens = ?6, cached_tokens = ?7, total_tokens = ?8,
            cost_usd = ?9, artifact_size_bytes = ?10, summary = ?11,
            acceptance_results = ?12, acceptance_passed = ?13, acceptance_total = ?14,
            trajectory_file = ?15, trajectory_steps = ?16,
            source_bundle_id = ?17, source_file_count = ?18, source_size_bytes = ?19,
            report_bundle_id = ?20, report_entry_file = ?21, report_size_bytes = ?22,
            updated_at = ?23
         WHERE id = ?24 AND updated_at = ?25 AND (?26 IS NULL OR author_user_id = ?26)",
    )
    .bind(&title)
    .bind(&harness)
    .bind(&llm_model)
    .bind(duration_ms)
    .bind(input_tokens)
    .bind(output_tokens)
    .bind(cached_tokens)
    .bind(total_tokens)
    .bind(cost_usd)
    .bind(artifact_size_bytes)
    .bind(&summary)
    .bind(&acceptance_results_json)
    .bind(acceptance_passed)
    .bind(acceptance_total)
    .bind(&trajectory_file)
    .bind(trajectory_steps)
    .bind(&source_bundle_id)
    .bind(source_file_count)
    .bind(source_size_bytes)
    .bind(&report_bundle_id)
    .bind(&report_entry_file)
    .bind(report_size_bytes)
    .bind(&now)
    .bind(&row.id)
    .bind(&row.updated_at)
    .bind(edit.as_ref().map(|edit| edit.author_id))
    .execute(&mut *tx)
    .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::conflict("评测已更新，请刷新后重新编辑"));
    }

    sqlx::query("UPDATE eval_topics SET updated_at = ?1 WHERE id = ?2")
        .bind(&now)
        .bind(&row.topic_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    new_artifacts.trajectory = None;
    new_artifacts.source = None;
    new_artifacts.report = None;
    if let Some(file) = obsolete_trajectory {
        let _ = tokio::fs::remove_file(state.trajectories_dir().join(file)).await;
    }

    fetch_instance_detail(state, &row.id, actor).await
}

#[handler]
pub async fn list_my_instances(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Query(query): Query<MyInstancesQuery>,
) -> AppResult<Json<MyInstancesPage>> {
    let user = require_user(state, jar).await?;
    Ok(Json(
        list_my_instances_for_user(state, &user.id, query.page).await?,
    ))
}

pub async fn list_my_instances_for_user(
    state: &AppState,
    user_id: &str,
    requested_page: Option<i64>,
) -> AppResult<MyInstancesPage> {
    const PAGE_SIZE: i64 = 24;
    let total: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM eval_instances WHERE author_user_id = ?1")
            .bind(user_id)
            .fetch_one(&state.db)
            .await?;
    let page_count = ((total + PAGE_SIZE - 1) / PAGE_SIZE).max(1);
    let page = requested_page.unwrap_or(1).clamp(1, page_count);
    let items = sqlx::query_as::<_, MyInstance>(
        "SELECT i.id, i.title, t.title AS topic_title, i.harness, i.llm_model, i.status,
                i.summary, i.duration_ms, i.total_tokens, i.updated_at
         FROM eval_instances i
         JOIN eval_topics t ON t.id = i.topic_id
         WHERE i.author_user_id = ?1
         ORDER BY i.created_at DESC, i.id DESC LIMIT ?2 OFFSET ?3",
    )
    .bind(user_id)
    .bind(PAGE_SIZE)
    .bind((page - 1) * PAGE_SIZE)
    .fetch_all(&state.db)
    .await?;
    Ok(MyInstancesPage {
        items,
        page,
        page_count,
        total,
    })
}

#[handler]
pub async fn list_topic_instances(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(slug): PathParam<String>,
) -> AppResult<Json<Vec<InstanceItem>>> {
    let actor = current_actor_opt(state, jar).await?;
    let list = fetch_topic_instances(state, &slug, actor.as_ref()).await?;
    Ok(Json(list))
}

#[handler]
pub async fn create_instance(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(slug): PathParam<String>,
    Json(req): Json<CreateInstanceReq>,
) -> AppResult<(StatusCode, Json<InstanceDetail>)> {
    let actor = resolve_or_create_actor(state, jar, req.guest_nickname.as_deref()).await?;
    let (id, submit_token) = create_instance_internal(
        state,
        &slug,
        actor.user_id(),
        actor.guest_id(),
        &req.harness,
        &req.llm_model,
        req.title.as_deref(),
        req.summary.as_deref(),
    )
    .await?;

    let detail = if let Some(submission) = req.submission {
        apply_submission(
            state,
            &id,
            Some(&actor),
            None,
            Some(&submit_token),
            submission,
        )
        .await?
    } else {
        fetch_instance_detail(state, &id, Some(&actor)).await?
    };

    Ok((StatusCode::CREATED, Json(detail)))
}

#[handler]
pub async fn get_instance(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(id): PathParam<String>,
) -> AppResult<Json<InstanceDetail>> {
    let actor = current_actor_opt(state, jar).await?;
    let detail = fetch_instance_detail(state, &id, actor.as_ref()).await?;
    Ok(Json(detail))
}

#[handler]
pub async fn submit_instance_json(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    req: &Request,
    PathParam(id): PathParam<String>,
    Json(payload): Json<SubmitInstancePayload>,
) -> AppResult<Json<InstanceDetail>> {
    let actor = current_actor_opt(state, jar).await?;
    let bearer_user = bearer_owner(&state.db, req).await?;
    let header_token = req
        .headers()
        .get("x-submit-token")
        .and_then(|v| v.to_str().ok());
    let detail = apply_submission(
        state,
        &id,
        actor.as_ref(),
        bearer_user.as_deref(),
        header_token,
        payload,
    )
    .await?;
    Ok(Json(detail))
}

#[handler]
pub async fn submit_instance_multipart(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    req: &Request,
    PathParam(id): PathParam<String>,
    multipart: Multipart,
) -> AppResult<Json<InstanceDetail>> {
    let actor = current_actor_opt(state, jar).await?;
    let bearer_user = bearer_owner(&state.db, req).await?;
    let header_token = req
        .headers()
        .get("x-submit-token")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let form = read_submission_form(multipart, false).await?;
    let detail = apply_submission(
        state,
        &id,
        actor.as_ref(),
        bearer_user.as_deref(),
        header_token.as_deref(),
        form.payload,
    )
    .await?;
    Ok(Json(detail))
}

#[handler]
pub async fn edit_instance(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(id): PathParam<String>,
    multipart: Multipart,
) -> AppResult<Json<InstanceDetail>> {
    let user = require_user(state, jar).await?;
    let row = load_owned_instance_for_edit(state, &id, &user.id).await?;
    let SubmissionForm {
        payload,
        expected_updated_at,
        clear_cost,
    } = read_submission_form(multipart, true).await?;
    let expected_updated_at = expected_updated_at
        .ok_or_else(|| AppError::bad_request("缺少评测版本，请刷新后重新编辑"))?;
    let detail = apply_owned_edit(
        state,
        row,
        user,
        &expected_updated_at,
        payload.changes,
        clear_cost,
    )
    .await?;
    Ok(Json(detail))
}

async fn load_owned_instance_for_edit(
    state: &AppState,
    id: &str,
    user_id: &str,
) -> AppResult<AuthCheckRow> {
    let row = load_submission_row(state, id).await?;
    if row.author_user_id.as_deref() != Some(user_id) {
        return Err(AppError::forbidden("仅评测创建者可编辑"));
    }
    Ok(row)
}

pub async fn edit_instance_for_user(
    state: &AppState,
    id: &str,
    user: UserPublic,
    expected_updated_at: &str,
    changes: InstanceChanges,
    clear_cost: bool,
) -> AppResult<InstanceDetail> {
    let row = load_owned_instance_for_edit(state, id, &user.id).await?;
    apply_owned_edit(state, row, user, expected_updated_at, changes, clear_cost).await
}

async fn apply_owned_edit(
    state: &AppState,
    row: AuthCheckRow,
    user: UserPublic,
    expected_updated_at: &str,
    payload: InstanceChanges,
    clear_cost: bool,
) -> AppResult<InstanceDetail> {
    if expected_updated_at != row.updated_at {
        return Err(AppError::conflict("评测已更新，请刷新后重新编辑"));
    }
    for (value, label, limit) in [
        (payload.title.as_deref(), "标题", 100),
        (payload.harness.as_deref(), "Harness", 64),
        (payload.llm_model.as_deref(), "模型", 80),
    ] {
        if value.is_some_and(|text| {
            let text = text.trim();
            text.is_empty() || text.chars().count() > limit
        }) {
            return Err(AppError::bad_request(format!(
                "{label}须为 1–{limit} 个字符"
            )));
        }
    }
    if payload
        .summary
        .as_deref()
        .is_some_and(|text| text.trim().chars().count() > 2000)
    {
        return Err(AppError::bad_request("评测描述最多 2000 个字符"));
    }
    if payload
        .acceptance_results
        .as_ref()
        .is_some_and(|items| items.iter().any(|item| item.title.trim().is_empty()))
    {
        return Err(AppError::bad_request("验收项内容不能为空"));
    }
    if [
        payload.duration_ms,
        payload.input_tokens,
        payload.output_tokens,
        payload.cached_tokens,
        payload.total_tokens,
        payload.artifact_size_bytes,
    ]
    .into_iter()
    .flatten()
    .any(|value| value < 0)
    {
        return Err(AppError::bad_request("运行数据须为非负整数"));
    }
    if payload
        .cost_usd
        .is_some_and(|cost| !cost.is_finite() || cost < 0.0)
    {
        return Err(AppError::bad_request("费用须为非负数字"));
    }
    let actor = Actor::User(user.clone());
    save_instance(
        state,
        row,
        Some(&actor),
        payload,
        Some(InstanceEdit {
            author_id: &user.id,
            clear_cost,
        }),
    )
    .await
}

#[derive(Default)]
struct SubmissionForm {
    payload: SubmitInstancePayload,
    expected_updated_at: Option<String>,
    clear_cost: bool,
}

async fn read_submission_form(
    mut multipart: Multipart,
    editing: bool,
) -> AppResult<SubmissionForm> {
    let mut form = SubmissionForm::default();
    let payload = &mut form.payload.changes;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::bad_request(format!("读取上传表单失败: {e}")))?
    {
        let name = field.name().unwrap_or("").to_owned();
        let filename = field.file_name().unwrap_or("").to_ascii_lowercase();
        match name.as_str() {
            "submit_token" => {
                form.payload.submit_token = Some(field.text().await.unwrap_or_default())
            }
            "expected_updated_at" if editing => form.expected_updated_at = field.text().await.ok(),
            "clear_cost" if editing => {
                form.clear_cost = field.text().await.ok().as_deref() == Some("true")
            }
            "title" => payload.title = Some(field.text().await.unwrap_or_default()),
            "harness" => payload.harness = Some(field.text().await.unwrap_or_default()),
            "llm_model" => payload.llm_model = Some(field.text().await.unwrap_or_default()),
            "summary" => payload.summary = Some(field.text().await.unwrap_or_default()),
            "duration_ms"
            | "input_tokens"
            | "output_tokens"
            | "cached_tokens"
            | "total_tokens"
            | "artifact_size_bytes" => {
                let value: Option<i64> =
                    field.text().await.ok().and_then(|v| v.trim().parse().ok());
                if editing && !value.is_some_and(|v| v >= 0) {
                    return Err(AppError::bad_request(format!("{name} 须为非负整数")));
                }
                match name.as_str() {
                    "duration_ms" => payload.duration_ms = value,
                    "input_tokens" => payload.input_tokens = value,
                    "output_tokens" => payload.output_tokens = value,
                    "cached_tokens" => payload.cached_tokens = value,
                    "total_tokens" => payload.total_tokens = value,
                    _ => payload.artifact_size_bytes = value,
                }
            }
            "cost_usd" => {
                let value: Option<f64> =
                    field.text().await.ok().and_then(|v| v.trim().parse().ok());
                if editing && !value.is_some_and(|v| v.is_finite() && v >= 0.0) {
                    return Err(AppError::bad_request("费用须为非负数字"));
                }
                payload.cost_usd = value;
            }
            "acceptance_results" => {
                let text = field.text().await.unwrap_or_default();
                if !text.trim().is_empty() {
                    let parsed: Vec<AcceptanceResultItem> = serde_json::from_str(&text)
                        .map_err(|_| AppError::bad_request("acceptance_results 须为合法 JSON 数组"))?;
                    payload.acceptance_results = Some(parsed);
                }
            }
            "trajectory" | "trajectory_file" => {
                let text = match field.text().await {
                    Ok(text) => text,
                    Err(_) if editing => return Err(AppError::bad_request("无法读取轨迹文件")),
                    Err(_) => String::new(),
                };
                if editing && text.trim().is_empty() {
                    return Err(AppError::bad_request("轨迹文件不能为空"));
                }
                if !text.trim().is_empty() {
                    payload.trajectory = Some(text);
                }
            }
            "report_file" | "html_report" => {
                let bytes = field
                    .bytes()
                    .await
                    .map_err(|_| AppError::bad_request("读取报告文件失败"))?;
                if editing && bytes.is_empty() {
                    return Err(AppError::bad_request("报告文件不能为空"));
                }
                if !bytes.is_empty() {
                    if filename.ends_with(".zip") {
                        payload.report_zip_base64 = Some(STANDARD.encode(&bytes));
                    } else {
                        let html = String::from_utf8(bytes)
                            .map_err(|_| AppError::bad_request("HTML 报告须为 UTF-8 文本或 ZIP 包"))?;
                        payload.html_report = Some(html);
                    }
                }
            }
            "source_file" | "source_zip" => {
                let bytes = field
                    .bytes()
                    .await
                    .map_err(|_| AppError::bad_request("读取源码文件失败"))?;
                if editing && bytes.is_empty() {
                    return Err(AppError::bad_request("源码文件不能为空"));
                }
                if !bytes.is_empty() {
                    if filename.ends_with(".zip") {
                        payload.source_zip_base64 = Some(STANDARD.encode(&bytes));
                    } else {
                        let content = String::from_utf8(bytes)
                            .map_err(|_| AppError::bad_request("单文件源码须为 UTF-8 文本，多文件请打包 ZIP"))?;
                        let fname = if filename.is_empty() {
                            "source.txt".to_owned()
                        } else {
                            filename
                        };
                        let mut map = BTreeMap::new();
                        map.insert(fname, content);
                        payload.source_files = Some(map);
                    }
                }
            }
            _ => {}
        }
    }

    Ok(form)
}

#[derive(Debug, Clone, Serialize)]
pub struct TierLogItem {
    pub id: String,
    pub instance_id: String,
    pub instance_label: String,
    pub from_tier: String,
    pub to_tier: String,
    pub from_rank: i64,
    pub to_rank: i64,
    pub reason: String,
    pub operator_name: String,
    pub created_at: String,
}

#[derive(FromRow)]
struct TierSnapshotRow {
    id: String,
    topic_id: String,
    llm_model: String,
    harness: String,
    tier: String,
    tier_rank: i64,
    tier_note: String,
}

#[derive(FromRow)]
struct TierLogRow {
    id: String,
    instance_id: String,
    instance_label: String,
    from_tier: String,
    to_tier: String,
    from_rank: i64,
    to_rank: i64,
    reason: String,
    operator_name: String,
    created_at: String,
}

const MAX_TIER_LOGS_PER_TOPIC: i64 = 300;

#[derive(Debug, Default, Deserialize)]
pub struct ListTierLogsQuery {
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct TierLogsPageResp {
    pub items: Vec<TierLogItem>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
    pub total_pages: i64,
}

async fn prune_topic_tier_logs<'e, E>(executor: E, topic_id: &str) -> Result<(), sqlx::Error>
where
    E: sqlx::Executor<'e, Database = sqlx::Sqlite>,
{
    sqlx::query(
        "DELETE FROM tier_change_logs
         WHERE topic_id = ?1
           AND id NOT IN (
               SELECT id FROM tier_change_logs
               WHERE topic_id = ?1
               ORDER BY created_at DESC, rowid DESC
               LIMIT ?2
           )",
    )
    .bind(topic_id)
    .bind(MAX_TIER_LOGS_PER_TOPIC)
    .execute(executor)
    .await?;
    Ok(())
}

#[handler]
pub async fn list_topic_tier_logs(
    Data(state): Data<&AppState>,
    PathParam(slug): PathParam<String>,
    Query(query): Query<ListTierLogsQuery>,
) -> AppResult<Json<TierLogsPageResp>> {
    let topic_id: String =
        sqlx::query_scalar("SELECT id FROM eval_topics WHERE slug = ?1 OR id = ?1")
            .bind(&slug)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::not_found("评测主题不存在"))?;

    let page_size = query.page_size.unwrap_or(10).clamp(1, 50);
    let total: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM tier_change_logs WHERE topic_id = ?1")
            .bind(&topic_id)
            .fetch_one(&state.db)
            .await?;
    let total_pages = ((total + page_size - 1) / page_size).max(1);
    let page = query.page.unwrap_or(1).clamp(1, total_pages);
    let offset = (page - 1) * page_size;

    let rows = sqlx::query_as::<_, TierLogRow>(
        "SELECT l.id, l.instance_id, l.instance_label, l.from_tier, l.to_tier,
                l.from_rank, l.to_rank, l.reason, u.display_name AS operator_name, l.created_at
         FROM tier_change_logs l
         JOIN users u ON u.id = l.operator_user_id
         WHERE l.topic_id = ?1
         ORDER BY l.created_at DESC, l.rowid DESC
         LIMIT ?2 OFFSET ?3",
    )
    .bind(&topic_id)
    .bind(page_size)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| TierLogItem {
            id: r.id,
            instance_id: r.instance_id,
            instance_label: r.instance_label,
            from_tier: r.from_tier,
            to_tier: r.to_tier,
            from_rank: r.from_rank,
            to_rank: r.to_rank,
            reason: r.reason,
            operator_name: r.operator_name,
            created_at: r.created_at,
        })
        .collect();

    Ok(Json(TierLogsPageResp {
        items,
        total,
        page,
        page_size,
        total_pages,
    }))
}

pub async fn update_instance_tier_internal(
    state: &AppState,
    admin: UserPublic,
    id: &str,
    req: UpdateTierReq,
) -> AppResult<InstanceDetail> {
    let tier = validate_tier(&req.tier)?;
    let tier_note = req
        .tier_note
        .as_deref()
        .map(str::trim)
        .map(|s| s.chars().take(400).collect::<String>());
    let now = Utc::now().to_rfc3339();

    let prev = sqlx::query_as::<_, TierSnapshotRow>(
        "SELECT id, topic_id, llm_model, harness, tier, tier_rank, tier_note
         FROM eval_instances WHERE id = ?1",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::not_found("评测实例不存在"))?;

    let rank = req.tier_rank.unwrap_or(prev.tier_rank);
    let next_note = tier_note.clone().unwrap_or_else(|| prev.tier_note.clone());

    if let Some(note) = &tier_note {
        sqlx::query(
            "UPDATE eval_instances
             SET tier = ?1, tier_rank = ?2, tier_note = ?3, tier_updated_by = ?4, tier_updated_at = ?5, updated_at = ?5
             WHERE id = ?6",
        )
        .bind(tier)
        .bind(rank)
        .bind(note)
        .bind(&admin.id)
        .bind(&now)
        .bind(id)
        .execute(&state.db)
        .await?;
    } else {
        sqlx::query(
            "UPDATE eval_instances
             SET tier = ?1, tier_rank = ?2, tier_updated_by = ?3, tier_updated_at = ?4, updated_at = ?4
             WHERE id = ?5",
        )
        .bind(tier)
        .bind(rank)
        .bind(&admin.id)
        .bind(&now)
        .bind(id)
        .execute(&state.db)
        .await?;
    }

    if prev.tier != tier || prev.tier_rank != rank || prev.tier_note != next_note {
        let label = format!("{} @ {}", prev.llm_model, prev.harness);
        let log_reason = if prev.tier_note != next_note {
            next_note
        } else {
            String::new()
        };
        sqlx::query(
            "INSERT INTO tier_change_logs (
                id, topic_id, instance_id, instance_label, from_tier, to_tier,
                from_rank, to_rank, reason, operator_user_id, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&prev.topic_id)
        .bind(&prev.id)
        .bind(&label)
        .bind(&prev.tier)
        .bind(tier)
        .bind(prev.tier_rank)
        .bind(rank)
        .bind(&log_reason)
        .bind(&admin.id)
        .bind(&now)
        .execute(&state.db)
        .await?;
        prune_topic_tier_logs(&state.db, &prev.topic_id).await?;
    }

    let actor = Actor::User(admin);
    fetch_instance_detail(state, id, Some(&actor)).await
}

#[handler]
pub async fn update_instance_tier(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(id): PathParam<String>,
    Json(req): Json<UpdateTierReq>,
) -> AppResult<Json<InstanceDetail>> {
    let admin = require_admin(state, jar).await?;
    let detail = update_instance_tier_internal(state, admin, &id, req).await?;
    Ok(Json(detail))
}

#[handler]
pub async fn reorder_topic_tiers(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(slug): PathParam<String>,
    Json(req): Json<ReorderTiersReq>,
) -> AppResult<Json<Vec<InstanceItem>>> {
    let admin = require_admin(state, jar).await?;
    let topic_id: String =
        sqlx::query_scalar("SELECT id FROM eval_topics WHERE slug = ?1 OR id = ?1")
            .bind(&slug)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::not_found("评测主题不存在"))?;

    let snapshots: Vec<TierSnapshotRow> = sqlx::query_as(
        "SELECT id, topic_id, llm_model, harness, tier, tier_rank, tier_note
         FROM eval_instances WHERE topic_id = ?1",
    )
    .bind(&topic_id)
    .fetch_all(&state.db)
    .await?;
    let prev_map: BTreeMap<String, TierSnapshotRow> =
        snapshots.into_iter().map(|s| (s.id.clone(), s)).collect();

    let now = Utc::now().to_rfc3339();
    let mut tx = state.db.begin().await?;
    let mut tier_changes: Vec<(&TierSnapshotRow, String, i64, String)> = Vec::new();
    let mut rank_only_changes: Vec<(&TierSnapshotRow, String, i64)> = Vec::new();

    for p in req.placements {
        let tier = validate_tier(&p.tier)?.to_owned();
        let note_clean = p
            .tier_note
            .as_deref()
            .map(|n| n.trim().chars().take(400).collect::<String>());

        if let Some(note) = &note_clean {
            sqlx::query(
                "UPDATE eval_instances
                 SET tier = ?1, tier_rank = ?2, tier_note = ?3, tier_updated_by = ?4, tier_updated_at = ?5, updated_at = ?5
                 WHERE id = ?6 AND topic_id = ?7",
            )
            .bind(&tier)
            .bind(p.tier_rank)
            .bind(note)
            .bind(&admin.id)
            .bind(&now)
            .bind(&p.instance_id)
            .bind(&topic_id)
            .execute(&mut *tx)
            .await?;
        } else {
            sqlx::query(
                "UPDATE eval_instances
                 SET tier = ?1, tier_rank = ?2, tier_updated_by = ?3, tier_updated_at = ?4, updated_at = ?4
                 WHERE id = ?5 AND topic_id = ?6",
            )
            .bind(&tier)
            .bind(p.tier_rank)
            .bind(&admin.id)
            .bind(&now)
            .bind(&p.instance_id)
            .bind(&topic_id)
            .execute(&mut *tx)
            .await?;
        }

        if let Some(prev) = prev_map.get(&p.instance_id) {
            let note_changed = note_clean
                .as_ref()
                .map(|n| n != &prev.tier_note)
                .unwrap_or(false);
            if prev.tier != tier || note_changed {
                tier_changes.push((
                    prev,
                    tier,
                    p.tier_rank,
                    if note_changed {
                        note_clean.unwrap_or_default()
                    } else {
                        String::new()
                    },
                ));
            } else if prev.tier_rank != p.tier_rank {
                rank_only_changes.push((prev, tier, p.tier_rank));
            }
        }
    }

    if !tier_changes.is_empty() {
        for (prev, new_tier, new_rank, reason) in tier_changes {
            let label = format!("{} @ {}", prev.llm_model, prev.harness);
            sqlx::query(
                "INSERT INTO tier_change_logs (
                    id, topic_id, instance_id, instance_label, from_tier, to_tier,
                    from_rank, to_rank, reason, operator_user_id, created_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            )
            .bind(Uuid::new_v4().to_string())
            .bind(&topic_id)
            .bind(&prev.id)
            .bind(&label)
            .bind(&prev.tier)
            .bind(new_tier)
            .bind(prev.tier_rank)
            .bind(new_rank)
            .bind(&reason)
            .bind(&admin.id)
            .bind(&now)
            .execute(&mut *tx)
            .await?;
        }
    } else if let Some((prev, new_tier, new_rank)) = rank_only_changes.first() {
        let label = format!("{} @ {}", prev.llm_model, prev.harness);
        sqlx::query(
            "INSERT INTO tier_change_logs (
                id, topic_id, instance_id, instance_label, from_tier, to_tier,
                from_rank, to_rank, reason, operator_user_id, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, '', ?9, ?10)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&topic_id)
        .bind(&prev.id)
        .bind(&label)
        .bind(&prev.tier)
        .bind(new_tier)
        .bind(prev.tier_rank)
        .bind(*new_rank)
        .bind(&admin.id)
        .bind(&now)
        .execute(&mut *tx)
        .await?;
    }

    prune_topic_tier_logs(&mut *tx, &topic_id).await?;
    tx.commit().await?;

    let actor = Actor::User(admin);
    let list = fetch_topic_instances(state, &topic_id, Some(&actor)).await?;
    Ok(Json(list))
}

#[handler]
pub async fn get_trajectory(
    Data(state): Data<&AppState>,
    PathParam(id): PathParam<String>,
) -> AppResult<Response> {
    let file: Option<String> =
        sqlx::query_scalar("SELECT trajectory_file FROM eval_instances WHERE id = ?1")
            .bind(&id)
            .fetch_optional(&state.db)
            .await?
            .flatten();
    let Some(filename) = file else {
        return Err(AppError::not_found("该实例尚未上传轨迹"));
    };
    let rel = sanitize_rel_path(&filename).ok_or_else(|| AppError::not_found("轨迹文件无效"))?;
    let bytes = tokio::fs::read(state.trajectories_dir().join(rel))
        .await
        .map_err(|_| AppError::not_found("轨迹文件不存在"))?;

    Ok(Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header("X-Content-Type-Options", "nosniff")
        .body(bytes))
}

#[handler]
pub async fn get_source_file(
    Data(state): Data<&AppState>,
    PathParam(id): PathParam<String>,
    Query(query): Query<SourceFileQuery>,
) -> AppResult<Json<serde_json::Value>> {
    let bundle_id: Option<String> =
        sqlx::query_scalar("SELECT source_bundle_id FROM eval_instances WHERE id = ?1")
            .bind(&id)
            .fetch_optional(&state.db)
            .await?
            .flatten();
    let Some(bundle_id) = bundle_id else {
        return Err(AppError::not_found("该实例尚未上传源码"));
    };
    let dir = state.sources_dir().join(&bundle_id);
    let path = query.path.clone();
    let content = tokio::task::spawn_blocking(move || read_bundle_text_file(&dir, &path))
        .await
        .map_err(AppError::internal)??;
    Ok(Json(serde_json::json!({
        "path": query.path,
        "content": content,
    })))
}

#[handler]
pub async fn download_source_zip(
    Data(state): Data<&AppState>,
    PathParam(id): PathParam<String>,
) -> AppResult<Response> {
    let bundle_id: Option<String> =
        sqlx::query_scalar("SELECT source_bundle_id FROM eval_instances WHERE id = ?1")
            .bind(&id)
            .fetch_optional(&state.db)
            .await?
            .flatten();
    let Some(bundle_id) = bundle_id else {
        return Err(AppError::not_found("该实例尚未上传源码包"));
    };
    let zip_path = state.sources_dir().join(format!("{bundle_id}.zip"));
    let bytes = tokio::fs::read(&zip_path)
        .await
        .map_err(|_| AppError::not_found("源码压缩包不存在"))?;
    Ok(Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/zip")
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"instance-{}-source.zip\"", &id[..id.len().min(8)]),
        )
        .body(bytes))
}

#[handler]
pub async fn serve_report_file(
    Data(state): Data<&AppState>,
    PathParam((bundle_id, rel_path)): PathParam<(String, String)>,
) -> Response {
    let Some(clean_bundle) = sanitize_rel_path(&bundle_id) else {
        return Response::builder().status(StatusCode::NOT_FOUND).finish();
    };
    let Some(clean_rel) = sanitize_rel_path(&rel_path) else {
        return Response::builder().status(StatusCode::NOT_FOUND).finish();
    };
    let target = state.reports_dir().join(clean_bundle).join(clean_rel);
    if !target.is_file() {
        return Response::builder().status(StatusCode::NOT_FOUND).finish();
    }
    match tokio::fs::read(&target).await {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, content_type_for_static(&target))
            .header("X-Content-Type-Options", "nosniff")
            .header(header::CACHE_CONTROL, "public, max-age=300")
            .body(bytes),
        Err(_) => Response::builder().status(StatusCode::NOT_FOUND).finish(),
    }
}

#[handler]
pub async fn delete_instance(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(id): PathParam<String>,
) -> AppResult<StatusCode> {
    let actor = current_actor_opt(state, jar)
        .await?
        .ok_or_else(|| AppError::unauthorized("无权删除此评测实例"))?;

    #[derive(FromRow)]
    struct OwnerRow {
        author_user_id: Option<String>,
        author_guest_id: Option<String>,
    }

    let row = sqlx::query_as::<_, OwnerRow>(
        "SELECT author_user_id, author_guest_id FROM eval_instances WHERE id = ?1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::not_found("评测实例不存在"))?;

    if !actor.owns(row.author_user_id.as_deref(), row.author_guest_id.as_deref()) {
        return Err(AppError::forbidden("仅实例创建者或管理员可删除"));
    }

    sqlx::query("DELETE FROM eval_instances WHERE id = ?1")
        .bind(&id)
        .execute(&state.db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Clone, Serialize)]
pub struct ModelTaskEntry {
    pub instance_id: String,
    pub topic_slug: String,
    pub topic_title: String,
    pub harness: String,
    pub tier: String,
    pub status: String,
    pub duration_ms: i64,
    pub total_tokens: i64,
    pub artifact_size_bytes: i64,
    pub acceptance_passed: i64,
    pub acceptance_total: i64,
    pub tier_note: String,
    pub summary: String,
    pub report_url: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModelOverviewItem {
    pub llm_model: String,
    pub harnesses: Vec<String>,
    pub total_runs: i64,
    pub ranked_runs: i64,
    pub tier_counts: TierCounts,
    pub avg_score: f64,
    pub avg_duration_ms: i64,
    pub avg_total_tokens: i64,
    pub acceptance_passed: i64,
    pub acceptance_total: i64,
    pub entries: Vec<ModelTaskEntry>,
}

#[derive(FromRow)]
struct ModelInstanceRow {
    id: String,
    topic_slug: String,
    topic_title: String,
    harness: String,
    llm_model: String,
    status: String,
    tier: String,
    tier_note: String,
    summary: String,
    duration_ms: i64,
    total_tokens: i64,
    artifact_size_bytes: i64,
    acceptance_passed: i64,
    acceptance_total: i64,
    report_bundle_id: Option<String>,
    report_entry_file: Option<String>,
    updated_at: String,
}

#[handler]
pub async fn list_models_overview(
    Data(state): Data<&AppState>,
) -> AppResult<Json<Vec<ModelOverviewItem>>> {
    let rows: Vec<ModelInstanceRow> = sqlx::query_as(
        "SELECT i.id, t.slug AS topic_slug, t.title AS topic_title,
                i.harness, i.llm_model, i.status, i.tier, i.tier_note, i.summary,
                i.duration_ms, i.total_tokens, i.artifact_size_bytes,
                i.acceptance_passed, i.acceptance_total,
                i.report_bundle_id, i.report_entry_file, i.updated_at
         FROM eval_instances i
         JOIN eval_topics t ON t.id = i.topic_id
         ORDER BY i.updated_at DESC",
    )
    .fetch_all(&state.db)
    .await?;

    struct Accum {
        llm_model: String,
        harnesses: Vec<String>,
        tier_counts: TierCounts,
        ranked_runs: i64,
        score_sum: f64,
        dur_sum: i64,
        dur_cnt: i64,
        tok_sum: i64,
        tok_cnt: i64,
        acc_passed: i64,
        acc_total: i64,
        entries: Vec<ModelTaskEntry>,
    }

    let mut map: BTreeMap<String, Accum> = BTreeMap::new();
    for r in rows {
        let key = r.llm_model.trim().to_ascii_lowercase();
        let entry_acc = map.entry(key).or_insert_with(|| Accum {
            llm_model: r.llm_model.trim().to_owned(),
            harnesses: Vec::new(),
            tier_counts: TierCounts::default(),
            ranked_runs: 0,
            score_sum: 0.0,
            dur_sum: 0,
            dur_cnt: 0,
            tok_sum: 0,
            tok_cnt: 0,
            acc_passed: 0,
            acc_total: 0,
            entries: Vec::new(),
        });

        if !entry_acc.harnesses.iter().any(|h| h == &r.harness) {
            entry_acc.harnesses.push(r.harness.clone());
        }
        match r.tier.as_str() {
            "hang" => {
                entry_acc.tier_counts.hang += 1;
                entry_acc.ranked_runs += 1;
                entry_acc.score_sum += 5.0;
            }
            "dingji" => {
                entry_acc.tier_counts.dingji += 1;
                entry_acc.ranked_runs += 1;
                entry_acc.score_sum += 4.0;
            }
            "renshangren" => {
                entry_acc.tier_counts.renshangren += 1;
                entry_acc.ranked_runs += 1;
                entry_acc.score_sum += 3.0;
            }
            "npc" => {
                entry_acc.tier_counts.npc += 1;
                entry_acc.ranked_runs += 1;
                entry_acc.score_sum += 2.0;
            }
            "lawanle" => {
                entry_acc.tier_counts.lawanle += 1;
                entry_acc.ranked_runs += 1;
                entry_acc.score_sum += 1.0;
            }
            _ => {
                entry_acc.tier_counts.unranked += 1;
            }
        }
        if r.duration_ms > 0 {
            entry_acc.dur_sum += r.duration_ms;
            entry_acc.dur_cnt += 1;
        }
        if r.total_tokens > 0 {
            entry_acc.tok_sum += r.total_tokens;
            entry_acc.tok_cnt += 1;
        }
        entry_acc.acc_passed += r.acceptance_passed;
        entry_acc.acc_total += r.acceptance_total;

        let report_url = match (r.report_bundle_id, r.report_entry_file) {
            (Some(bundle), Some(entry)) => Some(format!("/report-files/{bundle}/{entry}")),
            _ => None,
        };
        entry_acc.entries.push(ModelTaskEntry {
            instance_id: r.id,
            topic_slug: r.topic_slug,
            topic_title: r.topic_title,
            harness: r.harness,
            tier: r.tier,
            status: r.status,
            duration_ms: r.duration_ms,
            total_tokens: r.total_tokens,
            artifact_size_bytes: r.artifact_size_bytes,
            acceptance_passed: r.acceptance_passed,
            acceptance_total: r.acceptance_total,
            tier_note: r.tier_note,
            summary: r.summary,
            report_url,
            updated_at: r.updated_at,
        });
    }

    let tier_order = |t: &str| -> u8 {
        match t {
            "hang" => 0,
            "dingji" => 1,
            "renshangren" => 2,
            "npc" => 3,
            "lawanle" => 4,
            _ => 5,
        }
    };

    let mut out: Vec<ModelOverviewItem> = map
        .into_values()
        .map(|mut a| {
            a.entries.sort_by(|x, y| {
                tier_order(&x.tier)
                    .cmp(&tier_order(&y.tier))
                    .then_with(|| y.updated_at.cmp(&x.updated_at))
            });
            let total_runs = a.entries.len() as i64;
            let avg_score = if a.ranked_runs > 0 {
                (a.score_sum / a.ranked_runs as f64 * 10.0).round() / 10.0
            } else {
                0.0
            };
            ModelOverviewItem {
                llm_model: a.llm_model,
                harnesses: a.harnesses,
                total_runs,
                ranked_runs: a.ranked_runs,
                tier_counts: a.tier_counts,
                avg_score,
                avg_duration_ms: if a.dur_cnt > 0 { a.dur_sum / a.dur_cnt } else { 0 },
                avg_total_tokens: if a.tok_cnt > 0 { a.tok_sum / a.tok_cnt } else { 0 },
                acceptance_passed: a.acc_passed,
                acceptance_total: a.acc_total,
                entries: a.entries,
            }
        })
        .collect();

    out.sort_by(|a, b| {
        b.avg_score
            .partial_cmp(&a.avg_score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| b.total_runs.cmp(&a.total_runs))
            .then_with(|| a.llm_model.cmp(&b.llm_model))
    });

    Ok(Json(out))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_instance_urls_and_ids() {
        let (id, tok) = parse_instance_reference(
            "http://127.0.0.1:5173/instances/abc-123?token=sub_deadbeef",
        )
        .unwrap();
        assert_eq!(id, "abc-123");
        assert_eq!(tok.as_deref(), Some("sub_deadbeef"));

        let (id2, tok2) =
            parse_instance_reference("http://localhost:5173/t/neon-snake/instances/xyz-999").unwrap();
        assert_eq!(id2, "xyz-999");
        assert!(tok2.is_none());

        let (id3, tok3) = parse_instance_reference("plain-uuid-001").unwrap();
        assert_eq!(id3, "plain-uuid-001");
        assert!(tok3.is_none());
    }
}
