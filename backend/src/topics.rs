use std::collections::HashSet;

use chrono::Utc;
use poem::{
    handler,
    http::StatusCode,
    web::{Data, Json, Path as PathParam, Query, cookie::CookieJar},
};
use rmcp::schemars::{self, JsonSchema};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

use crate::{
    auth::{Actor, avatar_url_from_file, current_actor_opt, require_user, resolve_or_create_actor},
    error::{AppError, AppResult},
    state::AppState,
};

pub const TOPIC_CATEGORIES: [&str; 4] = ["tech_test", "modeling_test", "ui_test", "game"];
pub const DEFAULT_TOPIC_CATEGORY: &str = "tech_test";

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct AcceptanceCriterion {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_weight")]
    pub weight: i32,
}

fn default_weight() -> i32 {
    1
}

#[derive(Debug, Clone, Serialize)]
pub struct AuthorBadge {
    pub name: String,
    pub username: Option<String>,
    pub avatar_hue: i64,
    pub avatar_url: Option<String>,
    pub is_guest: bool,
    pub is_admin: bool,
    pub is_founder: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct TierSummaryItem {
    pub id: String,
    pub harness: String,
    pub llm_model: String,
    pub tier: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TopicCard {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub prompt_preview: String,
    pub category: String,
    pub tags: Vec<String>,
    pub criteria_count: usize,
    pub instance_count: i64,
    pub submitted_count: i64,
    pub comment_count: i64,
    pub tier_counts: TierCounts,
    pub top_instances: Vec<TierSummaryItem>,
    pub author: AuthorBadge,
    pub is_owner: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct TierCounts {
    pub hang: i64,
    pub dingji: i64,
    pub renshangren: i64,
    pub npc: i64,
    pub lawanle: i64,
    pub unranked: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct TopicDetail {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub prompt: String,
    pub acceptance_criteria: Vec<AcceptanceCriterion>,
    pub category: String,
    pub tags: Vec<String>,
    pub author: AuthorBadge,
    pub is_owner: bool,
    pub instance_count: i64,
    pub comment_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct TopicsListResp {
    pub items: Vec<TopicCard>,
    pub total: i64,
}

#[derive(Debug, Default, Deserialize)]
pub struct ListTopicsQuery {
    pub q: Option<String>,
    pub category: Option<String>,
    pub sort: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct CreateTopicReq {
    pub title: String,
    pub slug: Option<String>,
    pub summary: Option<String>,
    pub prompt: String,
    pub category: Option<String>,
    pub tags: Option<Vec<String>>,
    pub acceptance_criteria: Option<Vec<AcceptanceCriterionInput>>,
    pub guest_nickname: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct UpdateTopicReq {
    /// Version returned by get_topic or list_my_topics. Include it to detect stale edits.
    pub expected_updated_at: Option<String>,
    pub title: Option<String>,
    pub summary: Option<String>,
    pub prompt: Option<String>,
    /// One of `tech_test` (技术测试), `modeling_test` (建模测试), `ui_test` (UI测试), `game` (游戏).
    pub category: Option<String>,
    pub tags: Option<Vec<String>>,
    pub acceptance_criteria: Option<Vec<AcceptanceCriterionInput>>,
}

#[derive(FromRow, Serialize, JsonSchema)]
pub struct MyTopic {
    slug: String,
    title: String,
    summary: String,
    category: String,
    instance_count: i64,
    updated_at: String,
}

#[derive(Deserialize)]
pub struct MyTopicsQuery {
    page: Option<i64>,
}

#[derive(Serialize, JsonSchema)]
pub struct MyTopicsPage {
    items: Vec<MyTopic>,
    page: i64,
    page_count: i64,
    total: i64,
}

#[derive(Debug, Deserialize, Clone, JsonSchema)]
pub struct AcceptanceCriterionInput {
    /// Optional criterion ID (defaults to `c1`, `c2`, ...).
    pub id: Option<String>,
    /// Concise acceptance criterion title (up to 120 chars).
    pub title: String,
    /// Optional detailed verification description (up to 400 chars).
    #[serde(default)]
    pub description: String,
    /// Optional relative weight (1-100, defaults to 1).
    #[serde(default = "default_weight")]
    pub weight: i32,
}

#[derive(FromRow)]
struct TopicRow {
    id: String,
    slug: String,
    title: String,
    summary: String,
    prompt: String,
    acceptance_criteria: String,
    category: String,
    tags: String,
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

#[allow(clippy::too_many_arguments)]
pub fn make_author_badge(
    user_username: Option<String>,
    user_display_name: Option<String>,
    user_avatar_hue: Option<i64>,
    user_avatar_file: Option<String>,
    user_is_admin: Option<bool>,
    user_is_founder: Option<bool>,
    guest_nickname: Option<String>,
    guest_avatar_hue: Option<i64>,
) -> AuthorBadge {
    if let Some(display_name) = user_display_name {
        AuthorBadge {
            name: display_name,
            username: user_username,
            avatar_hue: user_avatar_hue.unwrap_or(265),
            avatar_url: avatar_url_from_file(user_avatar_file.as_deref()),
            is_guest: false,
            is_admin: user_is_admin.unwrap_or(false),
            is_founder: user_is_founder.unwrap_or(false),
        }
    } else if let Some(nick) = guest_nickname {
        AuthorBadge {
            name: nick,
            username: None,
            avatar_hue: guest_avatar_hue.unwrap_or(210),
            avatar_url: None,
            is_guest: true,
            is_admin: false,
            is_founder: false,
        }
    } else {
        AuthorBadge {
            name: "匿名评测员".to_owned(),
            username: None,
            avatar_hue: 220,
            avatar_url: None,
            is_guest: true,
            is_admin: false,
            is_founder: false,
        }
    }
}

pub fn slugify(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if (ch == '-' || ch == '_' || ch.is_whitespace()) && !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    let trimmed = out.trim_matches('-').to_owned();
    if trimmed.len() >= 3 {
        trimmed.chars().take(48).collect()
    } else {
        format!("topic-{}", &Uuid::new_v4().to_string()[..8])
    }
}

fn normalize_category(raw: Option<&str>) -> AppResult<String> {
    let category = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_TOPIC_CATEGORY);
    if TOPIC_CATEGORIES.contains(&category) {
        Ok(category.to_owned())
    } else {
        Err(AppError::bad_request(
            "主题分类须为 tech_test、modeling_test、ui_test、game 之一",
        ))
    }
}

fn normalize_tags(tags: Option<Vec<String>>) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(list) = tags {
        for raw in list {
            let t = raw.trim().trim_start_matches('#').to_owned();
            if !t.is_empty() && t.chars().count() <= 24 && !out.contains(&t) {
                out.push(t);
                if out.len() >= 5 {
                    break;
                }
            }
        }
    }
    out
}

fn normalize_criteria(
    items: Option<Vec<AcceptanceCriterionInput>>,
) -> Vec<AcceptanceCriterion> {
    let mut out = Vec::new();
    if let Some(list) = items {
        let reserved: HashSet<String> = list
            .iter()
            .filter_map(|item| item.id.as_deref().map(str::trim))
            .filter(|id| !id.is_empty())
            .map(str::to_owned)
            .collect();
        let mut used = HashSet::new();
        let mut next_id = 1;
        for item in list {
            let title = item.title.trim().to_owned();
            if title.is_empty() {
                continue;
            }
            let id = item
                .id
                .map(|s| s.trim().to_owned())
                .filter(|id| !id.is_empty() && !used.contains(id))
                .unwrap_or_else(|| {
                    loop {
                        let id = format!("c{next_id}");
                        next_id += 1;
                        if !reserved.contains(&id) && !used.contains(&id) {
                            break id;
                        }
                    }
                });
            used.insert(id.clone());
            out.push(AcceptanceCriterion {
                id,
                title: title.chars().take(120).collect(),
                description: item.description.trim().chars().take(400).collect(),
                weight: item.weight.clamp(1, 100),
            });
            if out.len() >= 30 {
                break;
            }
        }
    }
    out
}

pub async fn query_topics(
    state: &AppState,
    q: ListTopicsQuery,
    actor: Option<&Actor>,
) -> AppResult<TopicsListResp> {
    let rows = sqlx::query_as::<_, TopicRow>(
        "SELECT t.id, t.slug, t.title, t.summary, t.prompt, t.acceptance_criteria, t.category, t.tags,
                t.author_user_id, t.author_guest_id, t.created_at, t.updated_at,
                u.username AS user_username, u.display_name AS user_display_name,
                u.avatar_hue AS user_avatar_hue, u.avatar_file AS user_avatar_file,
                u.is_admin AS user_is_admin, u.is_founder AS user_is_founder,
                g.nickname AS guest_nickname, g.avatar_hue AS guest_avatar_hue
         FROM eval_topics t
         LEFT JOIN users u ON u.id = t.author_user_id
         LEFT JOIN guest_sessions g ON g.id = t.author_guest_id
         ORDER BY t.updated_at DESC",
    )
    .fetch_all(&state.db)
    .await?;

    let search = q.q.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(str::to_lowercase);
    let category = q.category.as_deref().map(str::trim).filter(|s| !s.is_empty() && *s != "all");

    let mut cards = Vec::new();
    for row in rows {
        if let Some(cat) = category
            && row.category != cat
        {
            continue;
        }
        let tags: Vec<String> = serde_json::from_str(&row.tags).unwrap_or_default();
        if let Some(ref needle) = search {
            let hay = format!(
                "{} {} {} {} {}",
                row.title,
                row.summary,
                row.prompt,
                tags.join(" "),
                row.user_display_name
                    .as_deref()
                    .or(row.guest_nickname.as_deref())
                    .unwrap_or("")
            )
            .to_lowercase();
            if !hay.contains(needle) {
                continue;
            }
        }

        let criteria: Vec<AcceptanceCriterion> =
            serde_json::from_str(&row.acceptance_criteria).unwrap_or_default();

        #[derive(FromRow)]
        struct InstBrief {
            id: String,
            harness: String,
            llm_model: String,
            tier: String,
            status: String,
        }

        let insts = sqlx::query_as::<_, InstBrief>(
            "SELECT id, harness, llm_model, tier, status
             FROM eval_instances
             WHERE topic_id = ?1
             ORDER BY
               CASE tier
                 WHEN 'hang' THEN 1
                 WHEN 'dingji' THEN 2
                 WHEN 'renshangren' THEN 3
                 WHEN 'npc' THEN 4
                 WHEN 'lawanle' THEN 5
                 ELSE 6
               END ASC,
               tier_rank ASC,
               updated_at DESC",
        )
        .bind(&row.id)
        .fetch_all(&state.db)
        .await?;

        let mut tier_counts = TierCounts::default();
        let mut submitted_count = 0i64;
        for inst in &insts {
            if inst.status == "submitted" {
                submitted_count += 1;
            }
            match inst.tier.as_str() {
                "hang" => tier_counts.hang += 1,
                "dingji" => tier_counts.dingji += 1,
                "renshangren" => tier_counts.renshangren += 1,
                "npc" => tier_counts.npc += 1,
                "lawanle" => tier_counts.lawanle += 1,
                _ => tier_counts.unranked += 1,
            }
        }

        let comment_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM comments WHERE topic_id = ?1")
                .bind(&row.id)
                .fetch_one(&state.db)
                .await?;

        let top_instances = insts
            .iter()
            .take(8)
            .map(|i| TierSummaryItem {
                id: i.id.clone(),
                harness: i.harness.clone(),
                llm_model: i.llm_model.clone(),
                tier: i.tier.clone(),
                status: i.status.clone(),
            })
            .collect();

        let is_owner = actor
            .map(|a| a.owns(row.author_user_id.as_deref(), row.author_guest_id.as_deref()))
            .unwrap_or(false);

        let prompt_preview: String = row.prompt.chars().take(180).collect();

        cards.push(TopicCard {
            id: row.id,
            slug: row.slug,
            title: row.title,
            summary: row.summary,
            prompt_preview,
            category: row.category,
            tags,
            criteria_count: criteria.len(),
            instance_count: insts.len() as i64,
            submitted_count,
            comment_count,
            tier_counts,
            top_instances,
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
            created_at: row.created_at,
            updated_at: row.updated_at,
        });
    }

    match q.sort.as_deref() {
        Some("instances") => cards.sort_by(|a, b| {
            b.instance_count
                .cmp(&a.instance_count)
                .then_with(|| b.updated_at.cmp(&a.updated_at))
        }),
        Some("comments") => cards.sort_by(|a, b| {
            b.comment_count
                .cmp(&a.comment_count)
                .then_with(|| b.updated_at.cmp(&a.updated_at))
        }),
        _ => cards.sort_by(|a, b| b.updated_at.cmp(&a.updated_at)),
    }

    let total = cards.len() as i64;
    let offset = q.offset.unwrap_or(0).max(0) as usize;
    let limit = q.limit.unwrap_or(30).clamp(1, 100) as usize;
    let items = cards.into_iter().skip(offset).take(limit).collect();

    Ok(TopicsListResp { items, total })
}

pub async fn fetch_topic_by_slug_or_id(
    state: &AppState,
    key: &str,
    actor: Option<&Actor>,
) -> AppResult<TopicDetail> {
    let row = sqlx::query_as::<_, TopicRow>(
        "SELECT t.id, t.slug, t.title, t.summary, t.prompt, t.acceptance_criteria, t.category, t.tags,
                t.author_user_id, t.author_guest_id, t.created_at, t.updated_at,
                u.username AS user_username, u.display_name AS user_display_name,
                u.avatar_hue AS user_avatar_hue, u.avatar_file AS user_avatar_file,
                u.is_admin AS user_is_admin, u.is_founder AS user_is_founder,
                g.nickname AS guest_nickname, g.avatar_hue AS guest_avatar_hue
         FROM eval_topics t
         LEFT JOIN users u ON u.id = t.author_user_id
         LEFT JOIN guest_sessions g ON g.id = t.author_guest_id
         WHERE t.slug = ?1 OR t.id = ?1",
    )
    .bind(key.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::not_found("评测主题不存在"))?;

    let instance_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM eval_instances WHERE topic_id = ?1")
            .bind(&row.id)
            .fetch_one(&state.db)
            .await?;
    let comment_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM comments WHERE topic_id = ?1")
            .bind(&row.id)
            .fetch_one(&state.db)
            .await?;

    let criteria: Vec<AcceptanceCriterion> =
        serde_json::from_str(&row.acceptance_criteria).unwrap_or_default();
    let tags: Vec<String> = serde_json::from_str(&row.tags).unwrap_or_default();
    let is_owner = actor
        .map(|a| a.owns(row.author_user_id.as_deref(), row.author_guest_id.as_deref()))
        .unwrap_or(false);

    Ok(TopicDetail {
        id: row.id,
        slug: row.slug,
        title: row.title,
        summary: row.summary,
        prompt: row.prompt,
        acceptance_criteria: criteria,
        category: row.category,
        tags,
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
        instance_count,
        comment_count,
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}

#[handler]
pub async fn list_topics(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Query(query): Query<ListTopicsQuery>,
) -> AppResult<Json<TopicsListResp>> {
    let actor = current_actor_opt(state, jar).await?;
    let resp = query_topics(state, query, actor.as_ref()).await?;
    Ok(Json(resp))
}

#[handler]
pub async fn get_topic(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(slug): PathParam<String>,
) -> AppResult<Json<TopicDetail>> {
    let actor = current_actor_opt(state, jar).await?;
    let topic = fetch_topic_by_slug_or_id(state, &slug, actor.as_ref()).await?;
    Ok(Json(topic))
}

#[handler]
pub async fn list_my_topics(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Query(query): Query<MyTopicsQuery>,
) -> AppResult<Json<MyTopicsPage>> {
    let user = require_user(state, jar).await?;
    Ok(Json(
        list_my_topics_for_user(state, &user.id, query.page).await?,
    ))
}

pub async fn list_my_topics_for_user(
    state: &AppState,
    user_id: &str,
    requested_page: Option<i64>,
) -> AppResult<MyTopicsPage> {
    const PAGE_SIZE: i64 = 24;
    let total: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM eval_topics WHERE author_user_id = ?1")
            .bind(user_id)
            .fetch_one(&state.db)
            .await?;
    let page_count = ((total + PAGE_SIZE - 1) / PAGE_SIZE).max(1);
    let page = requested_page.unwrap_or(1).clamp(1, page_count);
    let items = sqlx::query_as::<_, MyTopic>(
        "SELECT t.slug, t.title, t.summary, t.category, t.updated_at,
                (SELECT COUNT(*) FROM eval_instances i WHERE i.topic_id = t.id) AS instance_count
         FROM eval_topics t WHERE t.author_user_id = ?1
         ORDER BY t.created_at DESC, t.id DESC LIMIT ?2 OFFSET ?3",
    )
    .bind(user_id)
    .bind(PAGE_SIZE)
    .bind((page - 1) * PAGE_SIZE)
    .fetch_all(&state.db)
    .await?;
    Ok(MyTopicsPage {
        items,
        page,
        page_count,
        total,
    })
}

pub async fn create_topic_internal(
    state: &AppState,
    user_id: Option<&str>,
    guest_id: Option<&str>,
    req: CreateTopicReq,
) -> AppResult<String> {
    let title = req.title.trim();
    if title.is_empty() || title.chars().count() > 100 {
        return Err(AppError::bad_request("主题标题须为 1–100 个字符"));
    }
    let prompt = req.prompt.trim();
    if prompt.is_empty() || prompt.chars().count() > 30_000 {
        return Err(AppError::bad_request("评测提示词不能为空且不超过 30,000 字"));
    }
    let summary = req.summary.as_deref().unwrap_or("").trim();
    if summary.chars().count() > 280 {
        return Err(AppError::bad_request("主题简介最多 280 个字符"));
    }

    let id = Uuid::new_v4().to_string();
    let base_slug = req
        .slug
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(slugify)
        .unwrap_or_else(|| slugify(title));

    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM eval_topics WHERE slug = ?1")
        .bind(&base_slug)
        .fetch_one(&state.db)
        .await?;
    let slug = if exists > 0 {
        format!("{base_slug}-{}", &id[..4])
    } else {
        base_slug
    };

    let category = normalize_category(req.category.as_deref())?;
    let tags = normalize_tags(req.tags);
    let criteria = normalize_criteria(req.acceptance_criteria);
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO eval_topics (
            id, slug, title, summary, prompt, acceptance_criteria, category, tags,
            author_user_id, author_guest_id, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
    )
    .bind(&id)
    .bind(&slug)
    .bind(title)
    .bind(summary)
    .bind(prompt)
    .bind(serde_json::to_string(&criteria).unwrap_or_else(|_| "[]".to_owned()))
    .bind(&category)
    .bind(serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_owned()))
    .bind(user_id)
    .bind(guest_id)
    .bind(&now)
    .bind(&now)
    .execute(&state.db)
    .await?;

    Ok(slug)
}

#[handler]
pub async fn create_topic(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Json(req): Json<CreateTopicReq>,
) -> AppResult<(StatusCode, Json<TopicDetail>)> {
    let actor = resolve_or_create_actor(state, jar, req.guest_nickname.as_deref()).await?;
    let slug = create_topic_internal(state, actor.user_id(), actor.guest_id(), req).await?;
    let detail = fetch_topic_by_slug_or_id(state, &slug, Some(&actor)).await?;
    Ok((StatusCode::CREATED, Json(detail)))
}

#[handler]
pub async fn update_topic(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(slug): PathParam<String>,
    Json(req): Json<UpdateTopicReq>,
) -> AppResult<Json<TopicDetail>> {
    let actor = current_actor_opt(state, jar)
        .await?
        .ok_or_else(|| AppError::unauthorized("无权编辑此评测主题"))?;
    Ok(Json(
        update_topic_for_actor(state, &slug, &actor, req).await?,
    ))
}

pub async fn update_topic_for_actor(
    state: &AppState,
    slug_or_id: &str,
    actor: &Actor,
    req: UpdateTopicReq,
) -> AppResult<TopicDetail> {
    #[derive(FromRow)]
    struct OwnerRow {
        id: String,
        slug: String,
        title: String,
        summary: String,
        prompt: String,
        acceptance_criteria: String,
        category: String,
        tags: String,
        author_user_id: Option<String>,
        author_guest_id: Option<String>,
        updated_at: String,
    }

    let row = sqlx::query_as::<_, OwnerRow>(
        "SELECT id, slug, title, summary, prompt, acceptance_criteria, category, tags,
                author_user_id, author_guest_id, updated_at
         FROM eval_topics WHERE slug = ?1 OR id = ?1",
    )
    .bind(slug_or_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::not_found("评测主题不存在"))?;

    if !actor.owns(row.author_user_id.as_deref(), row.author_guest_id.as_deref()) {
        return Err(AppError::forbidden("仅主题创建者或管理员可编辑"));
    }
    if req
        .expected_updated_at
        .as_deref()
        .is_some_and(|version| version != row.updated_at)
    {
        return Err(AppError::conflict("主题已更新，请刷新后重新编辑"));
    }

    let title = match req.title {
        Some(v) => {
            let t = v.trim();
            if t.is_empty() || t.chars().count() > 100 {
                return Err(AppError::bad_request("主题标题须为 1–100 个字符"));
            }
            t.to_owned()
        }
        None => row.title,
    };
    let summary = match req.summary {
        Some(v) => {
            let t = v.trim();
            if t.chars().count() > 280 {
                return Err(AppError::bad_request("主题简介最多 280 个字符"));
            }
            t.to_owned()
        }
        None => row.summary,
    };
    let prompt = match req.prompt {
        Some(v) => {
            let t = v.trim();
            if t.is_empty() || t.chars().count() > 30_000 {
                return Err(AppError::bad_request("评测提示词不能为空且不超过 30,000 字"));
            }
            t.to_owned()
        }
        None => row.prompt,
    };
    let category = match req.category.as_deref().map(str::trim) {
        Some(value) if !value.is_empty() => normalize_category(Some(value))?,
        _ => row.category,
    };
    let tags = match req.tags {
        Some(v) => serde_json::to_string(&normalize_tags(Some(v))).unwrap_or_else(|_| "[]".to_owned()),
        None => row.tags,
    };
    let acceptance_criteria = match req.acceptance_criteria {
        Some(v) => {
            serde_json::to_string(&normalize_criteria(Some(v))).unwrap_or_else(|_| "[]".to_owned())
        }
        None => row.acceptance_criteria,
    };
    let now = Utc::now().to_rfc3339();

    let result = sqlx::query(
        "UPDATE eval_topics
         SET title = ?1, summary = ?2, prompt = ?3, acceptance_criteria = ?4, category = ?5, tags = ?6, updated_at = ?7
         WHERE id = ?8 AND updated_at = ?9",
    )
    .bind(&title)
    .bind(&summary)
    .bind(&prompt)
    .bind(&acceptance_criteria)
    .bind(&category)
    .bind(&tags)
    .bind(&now)
    .bind(&row.id)
    .bind(&row.updated_at)
    .execute(&state.db)
    .await?;

    if result.rows_affected() == 0 {
        return Err(AppError::conflict("主题已更新，请刷新后重新编辑"));
    }
    fetch_topic_by_slug_or_id(state, &row.slug, Some(actor)).await
}

#[handler]
pub async fn delete_topic(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(slug): PathParam<String>,
) -> AppResult<StatusCode> {
    let actor = current_actor_opt(state, jar)
        .await?
        .ok_or_else(|| AppError::unauthorized("无权删除此评测主题"))?;

    #[derive(FromRow)]
    struct OwnerRow {
        id: String,
        author_user_id: Option<String>,
        author_guest_id: Option<String>,
    }

    let row = sqlx::query_as::<_, OwnerRow>(
        "SELECT id, author_user_id, author_guest_id FROM eval_topics WHERE slug = ?1 OR id = ?1",
    )
    .bind(&slug)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::not_found("评测主题不存在"))?;

    if !actor.owns(row.author_user_id.as_deref(), row.author_guest_id.as_deref()) {
        return Err(AppError::forbidden("仅主题创建者或管理员可删除"));
    }

    sqlx::query("DELETE FROM eval_topics WHERE id = ?1")
        .bind(&row.id)
        .execute(&state.db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}
