//! Streamable HTTP MCP server for agent-native evaluation execution and upload.

use std::{collections::BTreeMap, sync::Arc};

use poem::{
    Endpoint, EndpointExt, Request, Response,
    endpoint::TowerCompatExt,
    error::ResponseError,
    http::{HeaderValue, StatusCode, header, request::Parts},
};
use rmcp::{
    Json, ServerHandler,
    handler::server::{router::tool::ToolRouter, tool::Extension, wrapper::Parameters},
    schemars::{self, JsonSchema},
    tool, tool_handler, tool_router,
    transport::streamable_http_server::{
        StreamableHttpServerConfig, StreamableHttpService, session::never::NeverSessionManager,
    },
};
use serde::{Deserialize, Serialize};

use crate::{
    auth::fetch_user_by_id,
    instances::{
        self, AcceptanceResultItem, SubmitInstancePayload, UpdateTierReq,
        create_instance_internal, fetch_instance_detail, fetch_topic_instances,
        parse_instance_reference, update_instance_tier_internal,
    },
    mcp_tokens::bearer_owner,
    state::AppState,
    topics::{
        self, AcceptanceCriterion, AcceptanceCriterionInput, CreateTopicReq, ListTopicsQuery,
    },
};

const MAX_MCP_REQUEST_BYTES: usize = 32 * 1024 * 1024;

struct EvalHubMcp {
    state: AppState,
    tool_router: ToolRouter<Self>,
}

#[derive(Clone)]
struct AuthUser {
    id: String,
}

impl AuthUser {
    fn from_request(parts: &Parts) -> Option<&str> {
        parts.extensions.get::<Self>().map(|u| u.id.as_str())
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
struct ListTopicsArgs {
    /// Optional search keyword across title, summary, prompt, and tags.
    q: Option<String>,
    /// Optional category filter, e.g. `game_dev`, `shader`, `frontend`, `algorithm`, `fullstack`.
    category: Option<String>,
    /// Maximum topics to return (1-50, defaults to 20).
    limit: Option<i64>,
}

#[derive(Debug, Serialize, JsonSchema)]
struct TopicSummaryMcp {
    id: String,
    slug: String,
    title: String,
    summary: String,
    category: String,
    tags: Vec<String>,
    instance_count: i64,
    topic_page: String,
}

#[derive(Debug, Serialize, JsonSchema)]
struct ListTopicsResult {
    items: Vec<TopicSummaryMcp>,
    total: i64,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct GetTopicArgs {
    /// Topic slug or UUID.
    topic_slug_or_id: String,
}

#[derive(Debug, Serialize, JsonSchema)]
struct RankedInstanceMcp {
    id: String,
    title: String,
    harness: String,
    llm_model: String,
    status: String,
    tier: String,
    tier_note: String,
    duration_ms: i64,
    total_tokens: i64,
    artifact_size_bytes: i64,
    acceptance_passed: i64,
    acceptance_total: i64,
    instance_page: String,
}

#[derive(Debug, Serialize, JsonSchema)]
struct TopicDetailMcp {
    id: String,
    slug: String,
    title: String,
    summary: String,
    prompt: String,
    acceptance_criteria: Vec<AcceptanceCriterion>,
    category: String,
    tags: Vec<String>,
    instances: Vec<RankedInstanceMcp>,
    topic_page: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct CreateTopicArgs {
    /// Topic title (1-100 chars).
    title: String,
    /// Full evaluation prompt given to coding agents (1-30,000 chars).
    prompt: String,
    /// Optional custom URL slug (auto-generated from title if omitted).
    slug: Option<String>,
    /// Optional short summary (up to 280 chars).
    summary: Option<String>,
    /// Optional category, e.g. `game_dev`, `shader`, `frontend`, `algorithm`, `fullstack`, `general`.
    category: Option<String>,
    /// Optional tags (up to 5).
    tags: Option<Vec<String>>,
    /// Optional structured acceptance criteria checklist.
    acceptance_criteria: Option<Vec<AcceptanceCriterionInput>>,
}

#[derive(Debug, Serialize, JsonSchema)]
struct CreatedTopicMcp {
    id: String,
    slug: String,
    title: String,
    summary: String,
    prompt: String,
    acceptance_criteria: Vec<AcceptanceCriterion>,
    category: String,
    tags: Vec<String>,
    topic_page: String,
    topic_url: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct GetEvalTaskArgs {
    /// Full copied instance URL (e.g. `http://127.0.0.1:5173/instances/<id>?token=sub_...`) or bare instance UUID.
    instance_url_or_id: String,
}

#[derive(Debug, Serialize, JsonSchema)]
struct EvalTaskSpec {
    instance_id: String,
    topic_slug: String,
    topic_title: String,
    prompt: String,
    acceptance_criteria: Vec<AcceptanceCriterion>,
    current_harness: String,
    current_llm_model: String,
    current_status: String,
    submit_token_detected: bool,
    instance_page: String,
    upload_instructions: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct CreateEvalInstanceArgs {
    /// Topic slug or UUID under which to create this evaluation instance.
    topic_slug_or_id: String,
    /// Harness / coding agent name, e.g. `Claude Code`, `Codex`, `Cursor`, `Antigravity`.
    harness: String,
    /// LLM model name, e.g. `Claude Opus 4.6`, `GPT-5.4`, `Gemini 3.1 Pro`.
    llm_model: String,
    /// Optional custom label for this run.
    title: Option<String>,
}

#[derive(Debug, Serialize, JsonSchema)]
struct CreatedEvalInstanceMcp {
    instance_id: String,
    topic_slug: String,
    topic_title: String,
    prompt: String,
    acceptance_criteria: Vec<AcceptanceCriterion>,
    submit_token: String,
    instance_page: String,
    agent_link: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct SubmitEvalResultArgs {
    /// Full copied instance URL (including `?token=...` if present) or bare instance UUID.
    instance_url_or_id: String,
    /// Optional per-instance submit token (not needed if embedded in `instance_url_or_id` or using owner's Bearer token).
    submit_token: Option<String>,
    /// Optional run display title.
    title: Option<String>,
    /// Harness / coding agent name used during execution.
    harness: Option<String>,
    /// LLM model name used during execution.
    llm_model: Option<String>,
    /// Total elapsed wall-clock time in milliseconds.
    duration_ms: Option<i64>,
    /// Prompt / input tokens consumed.
    input_tokens: Option<i64>,
    /// Completion / output tokens consumed.
    output_tokens: Option<i64>,
    /// Cached / prompt-cache tokens.
    cached_tokens: Option<i64>,
    /// Total tokens consumed (defaults to input_tokens + output_tokens).
    total_tokens: Option<i64>,
    /// Optional estimated cost in USD.
    cost_usd: Option<f64>,
    /// Total artifact size in bytes (auto-calculated from uploaded source + report if omitted).
    artifact_size_bytes: Option<i64>,
    /// Concise summary of implementation, self-test results, and known caveats.
    summary: Option<String>,
    /// Per-criterion acceptance verification results.
    acceptance_results: Option<Vec<AcceptanceResultItem>>,
    /// Complete execution trajectory as JSON array of steps, JSONL, or markdown log.
    trajectory: Option<String>,
    /// Complete source code map: `{ "relative/path.ext": "file content" }`. Mutually exclusive with `source_zip_base64`.
    source_files: Option<BTreeMap<String, String>>,
    /// Standard Base64-encoded ZIP of complete source code. Mutually exclusive with `source_files`.
    source_zip_base64: Option<String>,
    /// Self-contained HTML evaluation report or playable HTML artifact. Mutually exclusive with `report_zip_base64`.
    html_report: Option<String>,
    /// Standard Base64-encoded ZIP of multi-file HTML report (must contain `index.html`). Mutually exclusive with `html_report`.
    report_zip_base64: Option<String>,
}

#[derive(Debug, Serialize, JsonSchema)]
struct SubmittedInstanceMcp {
    instance_id: String,
    topic_slug: String,
    title: String,
    harness: String,
    llm_model: String,
    status: String,
    tier: String,
    duration_ms: i64,
    total_tokens: i64,
    artifact_size_bytes: i64,
    acceptance_passed: i64,
    acceptance_total: i64,
    trajectory_steps: i64,
    source_file_count: i64,
    report_url: Option<String>,
    instance_page: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct UpdateInstanceTierArgs {
    /// Full instance URL or bare instance UUID.
    instance_url_or_id: String,
    /// Target tier: `hang` (夯), `dingji` (顶级), `renshangren` (人上人), `npc` (NPC), `lawanle` (拉完了), or `unranked` (待评级).
    tier: String,
    /// Optional 0-based ordering rank within the target tier (keeps current rank if omitted).
    tier_rank: Option<i64>,
    /// Optional referee note / justification for this placement (up to 400 chars).
    tier_note: Option<String>,
}

#[derive(Debug, Serialize, JsonSchema)]
struct UpdatedInstanceTierMcp {
    instance_id: String,
    topic_slug: String,
    title: String,
    harness: String,
    llm_model: String,
    tier: String,
    tier_rank: i64,
    tier_note: String,
    instance_page: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct GetInstanceArgs {
    /// Full instance URL or bare instance UUID.
    instance_url_or_id: String,
}

#[derive(Debug, Serialize, JsonSchema)]
struct InstanceInspectMcp {
    instance_id: String,
    topic_slug: String,
    topic_title: String,
    title: String,
    harness: String,
    llm_model: String,
    status: String,
    tier: String,
    tier_note: String,
    duration_ms: i64,
    input_tokens: i64,
    output_tokens: i64,
    cached_tokens: i64,
    total_tokens: i64,
    cost_usd: Option<f64>,
    artifact_size_bytes: i64,
    summary: String,
    acceptance_results: Vec<AcceptanceResultItem>,
    trajectory_steps: i64,
    source_files: Vec<String>,
    report_url: Option<String>,
    instance_page: String,
}

#[tool_router]
impl EvalHubMcp {
    #[tool(annotations(read_only_hint = true))]
    /// List or search LLM evaluation topics on the platform.
    async fn list_topics(
        &self,
        Parameters(args): Parameters<ListTopicsArgs>,
    ) -> Result<Json<ListTopicsResult>, String> {
        let query = ListTopicsQuery {
            q: args.q,
            category: args.category,
            limit: args.limit.or(Some(20)),
            ..Default::default()
        };
        let res = topics::query_topics(&self.state, query, None)
            .await
            .map_err(|e| e.to_string())?;
        Ok(Json(ListTopicsResult {
            items: res
                .items
                .into_iter()
                .map(|t| TopicSummaryMcp {
                    topic_page: format!("/t/{}", t.slug),
                    id: t.id,
                    slug: t.slug,
                    title: t.title,
                    summary: t.summary,
                    category: t.category,
                    tags: t.tags,
                    instance_count: t.instance_count,
                })
                .collect(),
            total: res.total,
        }))
    }

    #[tool(annotations(read_only_hint = true))]
    /// Get a topic's full prompt, acceptance criteria, and current "从夯到拉" tier list.
    async fn get_topic(
        &self,
        Parameters(args): Parameters<GetTopicArgs>,
    ) -> Result<Json<TopicDetailMcp>, String> {
        let topic = topics::fetch_topic_by_slug_or_id(&self.state, &args.topic_slug_or_id, None)
            .await
            .map_err(|e| e.to_string())?;
        let instances = fetch_topic_instances(&self.state, &topic.id, None)
            .await
            .map_err(|e| e.to_string())?;
        Ok(Json(TopicDetailMcp {
            topic_page: format!("/t/{}", topic.slug),
            id: topic.id,
            slug: topic.slug,
            title: topic.title,
            summary: topic.summary,
            prompt: topic.prompt,
            acceptance_criteria: topic.acceptance_criteria,
            category: topic.category,
            tags: topic.tags,
            instances: instances
                .into_iter()
                .map(|i| RankedInstanceMcp {
                    instance_page: format!("/instances/{}", i.id),
                    id: i.id,
                    title: i.title,
                    harness: i.harness,
                    llm_model: i.llm_model,
                    status: i.status,
                    tier: i.tier,
                    tier_note: i.tier_note,
                    duration_ms: i.duration_ms,
                    total_tokens: i.total_tokens,
                    artifact_size_bytes: i.artifact_size_bytes,
                    acceptance_passed: i.acceptance_passed,
                    acceptance_total: i.acceptance_total,
                })
                .collect(),
        }))
    }

    #[tool(annotations(
        read_only_hint = false,
        destructive_hint = false,
        idempotent_hint = false,
        open_world_hint = false
    ))]
    /// Create a new LLM evaluation topic with title, prompt, optional summary, category, tags, and acceptance criteria.
    async fn create_topic(
        &self,
        Parameters(args): Parameters<CreateTopicArgs>,
        Extension(parts): Extension<Parts>,
    ) -> Result<Json<CreatedTopicMcp>, String> {
        let user_id = AuthUser::from_request(&parts);
        let slug = topics::create_topic_internal(
            &self.state,
            user_id,
            None,
            CreateTopicReq {
                title: args.title,
                slug: args.slug,
                summary: args.summary,
                prompt: args.prompt,
                category: args.category,
                tags: args.tags,
                acceptance_criteria: args.acceptance_criteria,
                guest_nickname: None,
            },
        )
        .await
        .map_err(|e| e.to_string())?;
        let topic = topics::fetch_topic_by_slug_or_id(&self.state, &slug, None)
            .await
            .map_err(|e| e.to_string())?;
        let topic_page = format!("/t/{}", topic.slug);
        let base = self.state.cfg.public_base_url.trim_end_matches('/');
        let topic_url = format!("{base}{topic_page}");

        Ok(Json(CreatedTopicMcp {
            id: topic.id,
            slug: topic.slug,
            title: topic.title,
            summary: topic.summary,
            prompt: topic.prompt,
            acceptance_criteria: topic.acceptance_criteria,
            category: topic.category,
            tags: topic.tags,
            topic_page,
            topic_url,
        }))
    }

    #[tool(annotations(read_only_hint = true))]
    /// Fetch an evaluation task directly from a copied instance link or UUID, returning the exact prompt, acceptance criteria, and submission instructions.
    async fn get_eval_task(
        &self,
        Parameters(args): Parameters<GetEvalTaskArgs>,
    ) -> Result<Json<EvalTaskSpec>, String> {
        let (instance_id, url_token) =
            parse_instance_reference(&args.instance_url_or_id).map_err(|e| e.to_string())?;
        let detail = fetch_instance_detail(&self.state, &instance_id, None)
            .await
            .map_err(|e| e.to_string())?;
        let topic = topics::fetch_topic_by_slug_or_id(&self.state, &detail.item.topic_id, None)
            .await
            .map_err(|e| e.to_string())?;

        Ok(Json(EvalTaskSpec {
            instance_id: detail.item.id.clone(),
            topic_slug: topic.slug,
            topic_title: topic.title,
            prompt: topic.prompt,
            acceptance_criteria: topic.acceptance_criteria,
            current_harness: detail.item.harness,
            current_llm_model: detail.item.llm_model,
            current_status: detail.item.status,
            submit_token_detected: url_token.is_some(),
            instance_page: format!("/instances/{}", detail.item.id),
            upload_instructions: "请先根据本主题的评测目标与提示词，自主制定 3-6 条客观可验证的验收标准，独立完成实现并逐项自测。完成后调用 submit_eval_result 并传入同一个 instance_url_or_id（保留 ?token=...），一并上传 duration_ms、input_tokens、output_tokens、trajectory、由你制定并验证后的 acceptance_results、source_files（或 source_zip_base64）以及 html_report（单文件可交互 HTML 报告或展示页）。".to_owned(),
        }))
    }

    #[tool(annotations(
        read_only_hint = false,
        destructive_hint = false,
        idempotent_hint = false,
        open_world_hint = false
    ))]
    /// Create a new evaluation instance under a topic and return its submit token and task prompt.
    async fn create_eval_instance(
        &self,
        Parameters(args): Parameters<CreateEvalInstanceArgs>,
        Extension(parts): Extension<Parts>,
    ) -> Result<Json<CreatedEvalInstanceMcp>, String> {
        let user_id = AuthUser::from_request(&parts);
        let topic = topics::fetch_topic_by_slug_or_id(&self.state, &args.topic_slug_or_id, None)
            .await
            .map_err(|e| e.to_string())?;
        let (instance_id, submit_token) = create_instance_internal(
            &self.state,
            &topic.id,
            user_id,
            None,
            &args.harness,
            &args.llm_model,
            args.title.as_deref(),
            None,
        )
        .await
        .map_err(|e| e.to_string())?;

        let instance_page = format!("/instances/{instance_id}");
        let base = self.state.cfg.public_base_url.trim_end_matches('/');
        let agent_link = format!("{base}{instance_page}?token={submit_token}");

        Ok(Json(CreatedEvalInstanceMcp {
            instance_id,
            topic_slug: topic.slug,
            topic_title: topic.title,
            prompt: topic.prompt,
            acceptance_criteria: topic.acceptance_criteria,
            submit_token,
            instance_page,
            agent_link,
        }))
    }

    #[tool(annotations(
        read_only_hint = false,
        destructive_hint = false,
        idempotent_hint = true,
        open_world_hint = false
    ))]
    /// Upload complete evaluation results (duration, tokens, trajectory, acceptance checklist, full source code, and HTML report) back to an instance using its copied link or ID.
    async fn submit_eval_result(
        &self,
        Parameters(args): Parameters<SubmitEvalResultArgs>,
        Extension(parts): Extension<Parts>,
    ) -> Result<Json<SubmittedInstanceMcp>, String> {
        let (instance_id, url_token) =
            parse_instance_reference(&args.instance_url_or_id).map_err(|e| e.to_string())?;
        let bearer_user = AuthUser::from_request(&parts);
        let effective_token = args.submit_token.or(url_token);

        let payload = SubmitInstancePayload {
            submit_token: effective_token.clone(),
            title: args.title,
            harness: args.harness,
            llm_model: args.llm_model,
            duration_ms: args.duration_ms,
            input_tokens: args.input_tokens,
            output_tokens: args.output_tokens,
            cached_tokens: args.cached_tokens,
            total_tokens: args.total_tokens,
            cost_usd: args.cost_usd,
            artifact_size_bytes: args.artifact_size_bytes,
            summary: args.summary,
            acceptance_results: args.acceptance_results,
            trajectory: args.trajectory,
            source_files: args.source_files,
            source_zip_base64: args.source_zip_base64,
            html_report: args.html_report,
            report_zip_base64: args.report_zip_base64,
        };

        let detail = instances::apply_submission(
            &self.state,
            &instance_id,
            None,
            bearer_user,
            effective_token.as_deref(),
            payload,
        )
        .await
        .map_err(|e| e.to_string())?;

        Ok(Json(SubmittedInstanceMcp {
            instance_page: format!("/instances/{}", detail.item.id),
            instance_id: detail.item.id,
            topic_slug: detail.item.topic_slug,
            title: detail.item.title,
            harness: detail.item.harness,
            llm_model: detail.item.llm_model,
            status: detail.item.status,
            tier: detail.item.tier,
            duration_ms: detail.item.duration_ms,
            total_tokens: detail.item.total_tokens,
            artifact_size_bytes: detail.item.artifact_size_bytes,
            acceptance_passed: detail.item.acceptance_passed,
            acceptance_total: detail.item.acceptance_total,
            trajectory_steps: detail.item.trajectory_steps,
            source_file_count: detail.item.source_file_count,
            report_url: detail.item.report_url,
        }))
    }

    #[tool(annotations(
        read_only_hint = false,
        destructive_hint = false,
        idempotent_hint = true,
        open_world_hint = false
    ))]
    /// Update an evaluation instance's "从夯到拉" tier placement, rank, and referee note (requires admin/founder Bearer token).
    async fn update_instance_tier(
        &self,
        Parameters(args): Parameters<UpdateInstanceTierArgs>,
        Extension(parts): Extension<Parts>,
    ) -> Result<Json<UpdatedInstanceTierMcp>, String> {
        let user_id = AuthUser::from_request(&parts).ok_or_else(|| {
            "需要管理员 Bearer Token（请在个人配置生成令牌并配置 Authorization: Bearer <token>）"
                .to_owned()
        })?;
        let user = fetch_user_by_id(&self.state, user_id)
            .await
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "令牌对应用户不存在".to_owned())?;
        if !user.is_admin && !user.is_founder {
            return Err("仅管理员或创建者可调整评级".to_owned());
        }

        let (instance_id, _) =
            parse_instance_reference(&args.instance_url_or_id).map_err(|e| e.to_string())?;
        let detail = update_instance_tier_internal(
            &self.state,
            user,
            &instance_id,
            UpdateTierReq {
                tier: args.tier,
                tier_rank: args.tier_rank,
                tier_note: args.tier_note,
            },
        )
        .await
        .map_err(|e| e.to_string())?;

        Ok(Json(UpdatedInstanceTierMcp {
            instance_page: format!("/instances/{}", detail.item.id),
            instance_id: detail.item.id,
            topic_slug: detail.item.topic_slug,
            title: detail.item.title,
            harness: detail.item.harness,
            llm_model: detail.item.llm_model,
            tier: detail.item.tier,
            tier_rank: detail.item.tier_rank,
            tier_note: detail.item.tier_note,
        }))
    }

    #[tool(annotations(read_only_hint = true))]
    /// Inspect an evaluation instance's telemetry, tier placement, acceptance checklist, and source file list.
    async fn get_instance(
        &self,
        Parameters(args): Parameters<GetInstanceArgs>,
    ) -> Result<Json<InstanceInspectMcp>, String> {
        let (instance_id, _) =
            parse_instance_reference(&args.instance_url_or_id).map_err(|e| e.to_string())?;
        let detail = fetch_instance_detail(&self.state, &instance_id, None)
            .await
            .map_err(|e| e.to_string())?;
        Ok(Json(InstanceInspectMcp {
            instance_page: format!("/instances/{}", detail.item.id),
            instance_id: detail.item.id,
            topic_slug: detail.item.topic_slug,
            topic_title: detail.item.topic_title,
            title: detail.item.title,
            harness: detail.item.harness,
            llm_model: detail.item.llm_model,
            status: detail.item.status,
            tier: detail.item.tier,
            tier_note: detail.item.tier_note,
            duration_ms: detail.item.duration_ms,
            input_tokens: detail.item.input_tokens,
            output_tokens: detail.item.output_tokens,
            cached_tokens: detail.item.cached_tokens,
            total_tokens: detail.item.total_tokens,
            cost_usd: detail.item.cost_usd,
            artifact_size_bytes: detail.item.artifact_size_bytes,
            summary: detail.item.summary,
            acceptance_results: detail.item.acceptance_results,
            trajectory_steps: detail.item.trajectory_steps,
            source_files: detail.source_files.into_iter().map(|f| f.path).collect(),
            report_url: detail.item.report_url,
        }))
    }
}

#[tool_handler(
    router = self.tool_router,
    name = "game-dev-eval-hub",
    instructions = "LLM Evaluation Tier-List Hub MCP server. Supports creating topics (create_topic), creating instances (create_eval_instance), fetching tasks from copied instance URLs (get_eval_task), submitting full evaluation artifacts (submit_eval_result), inspecting topics/instances (list_topics, get_topic, get_instance), and updating tier placements as an authenticated admin/founder (update_instance_tier)."
)]
impl ServerHandler for EvalHubMcp {}

pub(crate) fn endpoint(
    state: AppState,
    public_host: Option<&str>,
) -> impl Endpoint<Output = Response> + use<> {
    let mut config = StreamableHttpServerConfig::default()
        .with_legacy_session_mode(false)
        .with_json_response(true)
        .enforce_origin_validation()
        .with_max_request_body_bytes(MAX_MCP_REQUEST_BYTES);
    if let Some(host) = public_host.map(str::trim).filter(|host| !host.is_empty()) {
        config.allowed_hosts.push(host.to_owned());
    }

    let server = Arc::new(EvalHubMcp {
        state: state.clone(),
        tool_router: EvalHubMcp::tool_router(),
    });
    let service = StreamableHttpService::new(
        move || Ok(Arc::clone(&server)),
        Arc::new(NeverSessionManager::default()),
        config,
    )
    .compat();

    service.around(move |inner, mut req: Request| {
        let db = state.db.clone();
        async move {
            match bearer_owner(&db, &req).await {
                Ok(Some(id)) => {
                    req.headers_mut().remove(header::AUTHORIZATION);
                    req.extensions_mut().insert(AuthUser { id });
                    inner.call(req).await
                }
                Ok(None) => inner.call(req).await,
                Err(err) => {
                    let mut response = err.as_response();
                    if response.status() == StatusCode::UNAUTHORIZED {
                        response.headers_mut().insert(
                            header::WWW_AUTHENTICATE,
                            HeaderValue::from_static(
                                "Bearer realm=\"game-dev-eval-hub\", error=\"invalid_token\"",
                            ),
                        );
                    }
                    Ok(response)
                }
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use poem::http::Method;
    use serde_json::{Value, json};
    use sqlx::sqlite::SqlitePoolOptions;

    use super::*;
    use crate::state::AppConfig;

    #[tokio::test]
    async fn mcp_lists_all_eval_tools() {
        let dir = tempfile::tempdir().unwrap();
        let pool = SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let state = AppState {
            db: pool,
            http: reqwest::Client::new(),
            cfg: Arc::new(AppConfig {
                data_dir: dir.path().to_path_buf(),
                frontend_dir: dir.path().join("frontend"),
                cookie_secure: false,
                public_base_url: "http://127.0.0.1:5173".to_owned(),
            }),
        };

        let ep = endpoint(state, None);
        let req = Request::builder()
            .uri("/mcp".parse().unwrap())
            .method(Method::POST)
            .header("host", "127.0.0.1:8080")
            .header("accept", "application/json, text/event-stream")
            .header("content-type", "application/json")
            .header("mcp-protocol-version", "2025-11-25")
            .body(json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).to_string());

        let resp = ep.call(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let body: Value = resp.into_body().into_json().await.unwrap();
        let tools = body["result"]["tools"].as_array().unwrap();
        let mut names: Vec<_> = tools.iter().filter_map(|t| t["name"].as_str()).collect();
        names.sort_unstable();
        assert_eq!(
            names,
            vec![
                "create_eval_instance",
                "create_topic",
                "get_eval_task",
                "get_instance",
                "get_topic",
                "list_topics",
                "submit_eval_result",
                "update_instance_tier"
            ]
        );
    }

    #[tokio::test]
    async fn mcp_update_instance_tier_requires_admin_and_logs_change() {
        use crate::auth::hash_token;

        let dir = tempfile::tempdir().unwrap();
        let pool = SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();

        let now = chrono::Utc::now().to_rfc3339();
        let expires = (chrono::Utc::now() + chrono::Duration::days(30)).to_rfc3339();
        let admin_id = "u-admin";
        let member_id = "u-member";
        let admin_tok = format!("geh_{}", "a".repeat(64));
        let member_tok = format!("geh_{}", "b".repeat(64));

        sqlx::query(
            "INSERT INTO users (id, username, display_name, password_hash, avatar_hue, is_admin, is_founder, created_at)
             VALUES (?1, 'founder', 'Founder', 'h', 200, 1, 1, ?2),
                    (?3, 'member', 'Member', 'h', 120, 0, 0, ?2)",
        )
        .bind(admin_id)
        .bind(&now)
        .bind(member_id)
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO mcp_tokens (id, user_id, name, token_hash, expires_at, created_at)
             VALUES ('t1', ?1, 'a', ?2, ?3, ?4),
                    ('t2', ?5, 'm', ?6, ?3, ?4)",
        )
        .bind(admin_id)
        .bind(hash_token(&admin_tok))
        .bind(&expires)
        .bind(&now)
        .bind(member_id)
        .bind(hash_token(&member_tok))
        .execute(&pool)
        .await
        .unwrap();

        let state = AppState {
            db: pool.clone(),
            http: reqwest::Client::new(),
            cfg: Arc::new(AppConfig {
                data_dir: dir.path().to_path_buf(),
                frontend_dir: dir.path().join("frontend"),
                cookie_secure: false,
                public_base_url: "https://eval.example.com".to_owned(),
            }),
        };

        let slug = topics::create_topic_internal(
            &state,
            Some(admin_id),
            None,
            CreateTopicReq {
                title: "Tier Test".into(),
                slug: Some("tier-test".into()),
                summary: None,
                prompt: "Prompt".into(),
                category: None,
                tags: None,
                acceptance_criteria: None,
                guest_nickname: None,
            },
        )
        .await
        .unwrap();
        let topic = topics::fetch_topic_by_slug_or_id(&state, &slug, None)
            .await
            .unwrap();
        let (inst_id, _) = create_instance_internal(
            &state,
            &topic.id,
            Some(admin_id),
            None,
            "Codex",
            "Model-X",
            None,
            None,
        )
        .await
        .unwrap();

        let ep = endpoint(state, None);
        let call_tier = |bearer: Option<&str>| {
            let mut b = Request::builder()
                .uri("/mcp".parse().unwrap())
                .method(Method::POST)
                .header("host", "127.0.0.1:8080")
                .header("accept", "application/json, text/event-stream")
                .header("content-type", "application/json")
                .header("mcp-protocol-version", "2025-11-25");
            if let Some(tok) = bearer {
                b = b.header("authorization", format!("Bearer {tok}"));
            }
            b.body(
                json!({
                    "jsonrpc": "2.0",
                    "id": 3,
                    "method": "tools/call",
                    "params": {
                        "name": "update_instance_tier",
                        "arguments": {
                            "instance_url_or_id": inst_id,
                            "tier": "hang",
                            "tier_rank": 1,
                            "tier_note": "Solid result"
                        }
                    }
                })
                .to_string(),
            )
        };

        // 1. Unauthenticated fails
        let r1 = ep.call(call_tier(None)).await.unwrap();
        let b1: Value = r1.into_body().into_json().await.unwrap();
        assert!(
            b1["error"].is_object() || b1["result"]["isError"] == Value::Bool(true),
            "expected unauthenticated error, got: {b1}"
        );

        // 2. Non-admin fails
        let r2 = ep.call(call_tier(Some(&member_tok))).await.unwrap();
        let b2: Value = r2.into_body().into_json().await.unwrap();
        assert!(
            b2["error"].is_object() || b2["result"]["isError"] == Value::Bool(true),
            "expected non-admin error, got: {b2}"
        );

        // 3. Admin succeeds & writes tier_change_logs
        let r3 = ep.call(call_tier(Some(&admin_tok))).await.unwrap();
        let b3: Value = r3.into_body().into_json().await.unwrap();
        assert_eq!(b3["result"]["isError"], Value::Bool(false), "got: {b3}");
        assert_eq!(b3["result"]["structuredContent"]["tier"], "hang");
        assert_eq!(b3["result"]["structuredContent"]["tier_note"], "Solid result");

        let log_cnt: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM tier_change_logs")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(log_cnt, 1);
    }

    #[tokio::test]
    async fn mcp_creates_topic() {
        let dir = tempfile::tempdir().unwrap();
        let pool = SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let state = AppState {
            db: pool,
            http: reqwest::Client::new(),
            cfg: Arc::new(AppConfig {
                data_dir: dir.path().to_path_buf(),
                frontend_dir: dir.path().join("frontend"),
                cookie_secure: false,
                public_base_url: "https://eval.example.com".to_owned(),
            }),
        };

        let ep = endpoint(state, None);
        let req = Request::builder()
            .uri("/mcp".parse().unwrap())
            .method(Method::POST)
            .header("host", "127.0.0.1:8080")
            .header("accept", "application/json, text/event-stream")
            .header("content-type", "application/json")
            .header("mcp-protocol-version", "2025-11-25")
            .body(
                json!({
                    "jsonrpc": "2.0",
                    "id": 2,
                    "method": "tools/call",
                    "params": {
                        "name": "create_topic",
                        "arguments": {
                            "title": "3D Cloth Simulation",
                            "slug": "cloth-sim",
                            "summary": "Real-time PBD cloth benchmark",
                            "prompt": "Build a WebGL2 PBD cloth simulation.",
                            "category": "shader",
                            "tags": ["WebGL2", "Physics"],
                            "acceptance_criteria": [
                                {"title": "60 FPS simulation", "weight": 50}
                            ]
                        }
                    }
                })
                .to_string(),
            );

        let resp = ep.call(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let body: Value = resp.into_body().into_json().await.unwrap();
        assert_eq!(body["result"]["isError"], Value::Bool(false));
        let structured = &body["result"]["structuredContent"];
        assert_eq!(structured["slug"], "cloth-sim");
        assert_eq!(structured["topic_url"], "https://eval.example.com/t/cloth-sim");
        assert_eq!(structured["acceptance_criteria"][0]["title"], "60 FPS simulation");
    }
}
