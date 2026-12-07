use chrono::Utc;
use poem::{
    handler,
    http::StatusCode,
    web::{Data, Json, Path as PathParam, Query, cookie::CookieJar},
};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

use crate::{
    auth::{current_actor_opt, resolve_or_create_actor},
    error::{AppError, AppResult},
    state::AppState,
    topics::{AuthorBadge, make_author_badge},
};

const MAX_COMMENT_CHARS: usize = 2000;

#[derive(Debug, Clone, Serialize)]
pub struct CommentItem {
    pub id: String,
    pub topic_id: String,
    pub instance_id: Option<String>,
    pub instance_label: Option<String>,
    pub target_tier: Option<String>,
    pub stance: String,
    pub body: String,
    pub author: AuthorBadge,
    pub can_delete: bool,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct ListCommentsQuery {
    pub instance_id: Option<String>,
    pub scope: Option<String>, // "all" | "topic" | "tier"
}

#[derive(Debug, Deserialize)]
pub struct CreateCommentReq {
    pub instance_id: Option<String>,
    pub stance: Option<String>,
    pub body: String,
    pub guest_nickname: Option<String>,
}

#[derive(FromRow)]
struct CommentRow {
    id: String,
    topic_id: String,
    instance_id: Option<String>,
    instance_harness: Option<String>,
    instance_llm: Option<String>,
    target_tier: Option<String>,
    stance: String,
    body: String,
    author_user_id: Option<String>,
    author_guest_id: Option<String>,
    created_at: String,
    user_username: Option<String>,
    user_display_name: Option<String>,
    user_avatar_hue: Option<i64>,
    user_avatar_file: Option<String>,
    user_is_admin: Option<bool>,
    user_is_founder: Option<bool>,
    guest_nickname: Option<String>,
    guest_avatar_hue: Option<i64>,
}

#[handler]
pub async fn list_comments(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(slug): PathParam<String>,
    Query(query): Query<ListCommentsQuery>,
) -> AppResult<Json<Vec<CommentItem>>> {
    let topic_id: String =
        sqlx::query_scalar("SELECT id FROM eval_topics WHERE slug = ?1 OR id = ?1")
            .bind(&slug)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::not_found("评测主题不存在"))?;

    let actor = current_actor_opt(state, jar).await?;

    let rows = sqlx::query_as::<_, CommentRow>(
        "SELECT c.id, c.topic_id, c.instance_id,
                i.harness AS instance_harness, i.llm_model AS instance_llm,
                c.target_tier, c.stance, c.body, c.author_user_id, c.author_guest_id, c.created_at,
                u.username AS user_username, u.display_name AS user_display_name,
                u.avatar_hue AS user_avatar_hue, u.avatar_file AS user_avatar_file,
                u.is_admin AS user_is_admin, u.is_founder AS user_is_founder,
                g.nickname AS guest_nickname, g.avatar_hue AS guest_avatar_hue
         FROM comments c
         LEFT JOIN eval_instances i ON i.id = c.instance_id
         LEFT JOIN users u ON u.id = c.author_user_id
         LEFT JOIN guest_sessions g ON g.id = c.author_guest_id
         WHERE c.topic_id = ?1
         ORDER BY c.created_at DESC
         LIMIT 200",
    )
    .bind(&topic_id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .filter(|r| {
            if let Some(ref filter_inst) = query.instance_id {
                return r.instance_id.as_deref() == Some(filter_inst.as_str());
            }
            match query.scope.as_deref() {
                Some("topic") => r.instance_id.is_none(),
                Some("tier") => r.instance_id.is_some(),
                _ => true,
            }
        })
        .map(|r| {
            let can_delete = actor
                .as_ref()
                .map(|a| a.owns(r.author_user_id.as_deref(), r.author_guest_id.as_deref()))
                .unwrap_or(false);
            let instance_label = match (r.instance_llm, r.instance_harness) {
                (Some(llm), Some(h)) => Some(format!("{llm} @ {h}")),
                _ => None,
            };
            CommentItem {
                id: r.id,
                topic_id: r.topic_id,
                instance_id: r.instance_id,
                instance_label,
                target_tier: r.target_tier,
                stance: r.stance,
                body: r.body,
                author: make_author_badge(
                    r.user_username,
                    r.user_display_name,
                    r.user_avatar_hue,
                    r.user_avatar_file,
                    r.user_is_admin,
                    r.user_is_founder,
                    r.guest_nickname,
                    r.guest_avatar_hue,
                ),
                can_delete,
                created_at: r.created_at,
            }
        })
        .collect();

    Ok(Json(items))
}

#[handler]
pub async fn create_comment(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(slug): PathParam<String>,
    Json(req): Json<CreateCommentReq>,
) -> AppResult<(StatusCode, Json<CommentItem>)> {
    let body = req.body.trim();
    if body.is_empty() || body.chars().count() > MAX_COMMENT_CHARS {
        return Err(AppError::bad_request(format!(
            "评论内容须为 1–{MAX_COMMENT_CHARS} 个字符"
        )));
    }

    let topic_id: String =
        sqlx::query_scalar("SELECT id FROM eval_topics WHERE slug = ?1 OR id = ?1")
            .bind(&slug)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::not_found("评测主题不存在"))?;

    let (instance_id, target_tier, instance_label) = if let Some(ref iid) = req.instance_id {
        #[derive(FromRow)]
        struct InstMeta {
            id: String,
            tier: String,
            harness: String,
            llm_model: String,
        }
        let inst = sqlx::query_as::<_, InstMeta>(
            "SELECT id, tier, harness, llm_model FROM eval_instances WHERE id = ?1 AND topic_id = ?2",
        )
        .bind(iid.trim())
        .bind(&topic_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::not_found("要评论的评测实例不存在"))?;
        (
            Some(inst.id),
            Some(inst.tier),
            Some(format!("{} @ {}", inst.llm_model, inst.harness)),
        )
    } else {
        (None, None, None)
    };

    let stance = match req.stance.as_deref() {
        Some("agree") if instance_id.is_some() => "agree",
        Some("overrated") if instance_id.is_some() => "overrated",
        Some("underrated") if instance_id.is_some() => "underrated",
        _ => "neutral",
    };

    let actor = resolve_or_create_actor(state, jar, req.guest_nickname.as_deref()).await?;
    let id = Uuid::new_v4().to_string();
    let created_at = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO comments (
            id, topic_id, instance_id, target_tier, stance, body, author_user_id, author_guest_id, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
    )
    .bind(&id)
    .bind(&topic_id)
    .bind(&instance_id)
    .bind(&target_tier)
    .bind(stance)
    .bind(body)
    .bind(actor.user_id())
    .bind(actor.guest_id())
    .bind(&created_at)
    .execute(&state.db)
    .await?;

    let author = match &actor {
        crate::auth::Actor::User(u) => AuthorBadge {
            name: u.display_name.clone(),
            username: Some(u.username.clone()),
            avatar_hue: u.avatar_hue,
            avatar_url: u.avatar_url.clone(),
            is_guest: false,
            is_admin: u.is_admin,
            is_founder: u.is_founder,
        },
        crate::auth::Actor::Guest {
            nickname,
            avatar_hue,
            ..
        } => AuthorBadge {
            name: nickname.clone(),
            username: None,
            avatar_hue: *avatar_hue,
            avatar_url: None,
            is_guest: true,
            is_admin: false,
            is_founder: false,
        },
    };

    Ok((
        StatusCode::CREATED,
        Json(CommentItem {
            id,
            topic_id,
            instance_id,
            instance_label,
            target_tier,
            stance: stance.to_owned(),
            body: body.to_owned(),
            author,
            can_delete: true,
            created_at,
        }),
    ))
}

#[handler]
pub async fn delete_comment(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    PathParam(id): PathParam<String>,
) -> AppResult<StatusCode> {
    let actor = current_actor_opt(state, jar)
        .await?
        .ok_or_else(|| AppError::unauthorized("无权删除该评论"))?;

    #[derive(FromRow)]
    struct OwnerRow {
        author_user_id: Option<String>,
        author_guest_id: Option<String>,
    }

    let row = sqlx::query_as::<_, OwnerRow>(
        "SELECT author_user_id, author_guest_id FROM comments WHERE id = ?1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::not_found("评论不存在"))?;

    if !actor.owns(row.author_user_id.as_deref(), row.author_guest_id.as_deref()) {
        return Err(AppError::forbidden("仅评论作者或管理员可删除"));
    }

    sqlx::query("DELETE FROM comments WHERE id = ?1")
        .bind(&id)
        .execute(&state.db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}
