use chrono::{Duration, Utc};
use poem::{
    IntoResponse, Request, Response, handler,
    http::{HeaderValue, StatusCode, header},
    web::{Data, Json, Path, cookie::CookieJar},
};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, SqlitePool};
use uuid::Uuid;

use crate::{
    auth::{hash_token, random_hex, require_user},
    error::{AppError, AppResult},
    state::AppState,
};

const TOKEN_PREFIX: &str = "geh_";
const TOKEN_BYTES: usize = 32;

#[derive(Serialize, FromRow)]
pub(crate) struct McpToken {
    id: String,
    name: String,
    expires_at: String,
    created_at: String,
}

#[derive(Deserialize)]
pub(crate) struct CreateToken {
    name: String,
}

pub(crate) async fn bearer_owner(db: &SqlitePool, req: &Request) -> AppResult<Option<String>> {
    let Some(header) = req.headers().get(header::AUTHORIZATION) else {
        return Ok(None);
    };
    let invalid = || AppError::unauthorized("无效、已过期或已撤销的 MCP 令牌");
    let (scheme, token) = header
        .to_str()
        .ok()
        .and_then(|value| value.split_once(' '))
        .ok_or_else(invalid)?;
    if !scheme.eq_ignore_ascii_case("Bearer")
        || !token.strip_prefix(TOKEN_PREFIX).is_some_and(|secret| {
            secret.len() == TOKEN_BYTES * 2 && secret.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
    {
        return Err(invalid());
    }

    let now = Utc::now().to_rfc3339();
    sqlx::query_scalar::<_, String>(
        "SELECT user_id FROM mcp_tokens WHERE token_hash = ?1 AND expires_at > ?2",
    )
    .bind(hash_token(token))
    .bind(&now)
    .fetch_optional(db)
    .await?
    .map(Some)
    .ok_or_else(invalid)
}

#[handler]
pub(crate) async fn list(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
) -> AppResult<Json<Vec<McpToken>>> {
    let user = require_user(state, jar).await?;
    let tokens = sqlx::query_as::<_, McpToken>(
        "SELECT id, name, expires_at, created_at FROM mcp_tokens WHERE user_id = ?1 ORDER BY created_at DESC",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(tokens))
}

#[handler]
pub(crate) async fn create(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Json(req): Json<CreateToken>,
) -> AppResult<Response> {
    let user = require_user(state, jar).await?;
    let name = req.name.trim();
    if name.is_empty() || name.chars().count() > 60 {
        return Err(AppError::bad_request("令牌名称须为 1–60 个字符"));
    }

    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM mcp_tokens WHERE user_id = ?1")
        .bind(&user.id)
        .fetch_one(&state.db)
        .await?;
    if count >= 20 {
        return Err(AppError::conflict("每个账号最多保留 20 个 MCP 令牌，请先撤销旧令牌"));
    }

    let token = format!("{TOKEN_PREFIX}{}", random_hex(TOKEN_BYTES));
    let id = Uuid::new_v4().to_string();
    let now = Utc::now();
    let created_at = now.to_rfc3339();
    let expires_at = (now + Duration::days(90)).to_rfc3339();

    sqlx::query(
        "INSERT INTO mcp_tokens (id, user_id, name, token_hash, expires_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    )
    .bind(&id)
    .bind(&user.id)
    .bind(name)
    .bind(hash_token(&token))
    .bind(&expires_at)
    .bind(&created_at)
    .execute(&state.db)
    .await?;

    let info = McpToken {
        id,
        name: name.to_owned(),
        expires_at,
        created_at,
    };

    let mut response = (
        StatusCode::CREATED,
        Json(serde_json::json!({ "info": info, "token": token })),
    )
        .into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(response)
}

#[handler]
pub(crate) async fn revoke(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Path(id): Path<String>,
) -> AppResult<StatusCode> {
    let user = require_user(state, jar).await?;
    let deleted = sqlx::query("DELETE FROM mcp_tokens WHERE id = ?1 AND user_id = ?2")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(AppError::not_found("MCP 令牌不存在"));
    }
    Ok(StatusCode::NO_CONTENT)
}
