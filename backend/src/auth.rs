use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString, rand_core::OsRng},
};
use chrono::{Duration, Utc};
use poem::{
    handler,
    http::StatusCode,
    web::{
        Data, Json, Path,
        cookie::{Cookie, CookieJar, SameSite},
    },
};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{FromRow, SqlitePool};
use uuid::Uuid;

use crate::{
    error::{AppError, AppResult},
    state::AppState,
};

const SESSION_COOKIE: &str = "geh_session";
const GUEST_COOKIE: &str = "geh_guest";
const SESSION_TTL_DAYS: i64 = 30;
const GUEST_TTL_DAYS: i64 = 90;

#[derive(Debug, Clone, Serialize, FromRow)]
pub struct UserPublic {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub bio: String,
    pub avatar_hue: i64,
    pub is_admin: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GuestPublic {
    pub id: String,
    pub nickname: String,
    pub avatar_hue: i64,
    pub topic_count: i64,
    pub instance_count: i64,
    pub comment_count: i64,
}

#[derive(Debug, Clone)]
pub enum Actor {
    User(UserPublic),
    Guest {
        id: String,
        nickname: String,
        avatar_hue: i64,
    },
}

impl Actor {
    pub fn user_id(&self) -> Option<&str> {
        match self {
            Actor::User(u) => Some(&u.id),
            Actor::Guest { .. } => None,
        }
    }

    pub fn guest_id(&self) -> Option<&str> {
        match self {
            Actor::Guest { id, .. } => Some(id),
            Actor::User(_) => None,
        }
    }

    pub fn owns(&self, author_user_id: Option<&str>, author_guest_id: Option<&str>) -> bool {
        match self {
            Actor::User(u) => u.is_admin || author_user_id == Some(u.id.as_str()),
            Actor::Guest { id, .. } => author_guest_id == Some(id.as_str()),
        }
    }
}

#[derive(Debug, Serialize)]
pub struct MeResp {
    pub user: Option<UserPublic>,
    pub guest: Option<GuestPublic>,
    pub claimed_count: i64,
}

#[derive(Debug, Deserialize)]
pub struct RegisterReq {
    pub username: String,
    pub display_name: Option<String>,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct LoginReq {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateMeReq {
    pub display_name: Option<String>,
    pub bio: Option<String>,
    pub avatar_hue: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateGuestReq {
    pub nickname: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateRoleReq {
    pub is_admin: bool,
}

#[derive(Debug, Serialize, FromRow)]
pub struct AdminUserRow {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub avatar_hue: i64,
    pub is_admin: bool,
    pub created_at: String,
    pub topic_count: i64,
    pub instance_count: i64,
}

pub fn normalize_username(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim().to_ascii_lowercase();
    let valid_len = (3..=24).contains(&trimmed.len());
    let valid_chars = trimmed
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-');
    if !valid_len || !valid_chars || trimmed.starts_with('-') || trimmed.ends_with('-') {
        return Err(AppError::bad_request(
            "用户名须为 3–24 位小写字母、数字、下划线或连字符，且不能以连字符开头或结尾",
        ));
    }
    Ok(trimmed)
}

pub async fn hash_password(password: String) -> AppResult<String> {
    tokio::task::spawn_blocking(move || {
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map(|h| h.to_string())
            .map_err(|e| AppError::internal(format!("hash password: {e}")))
    })
    .await
    .map_err(AppError::internal)?
}

pub async fn verify_password(password: String, hash: String) -> AppResult<bool> {
    tokio::task::spawn_blocking(move || {
        let parsed = PasswordHash::new(&hash)
            .map_err(|e| AppError::internal(format!("parse password hash: {e}")))?;
        Ok(Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok())
    })
    .await
    .map_err(AppError::internal)?
}

pub(crate) fn hash_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex::encode(hasher.finalize())
}

pub(crate) fn random_hex(bytes_len: usize) -> String {
    let mut raw = vec![0u8; bytes_len];
    rand::thread_rng().fill_bytes(&mut raw);
    hex::encode(raw)
}

fn make_cookie(name: &str, value: String, ttl_days: i64, secure: bool) -> Cookie {
    let mut cookie = Cookie::new_with_str(name, value);
    cookie.set_http_only(true);
    cookie.set_same_site(SameSite::Lax);
    cookie.set_path("/api");
    cookie.set_max_age(std::time::Duration::from_secs(
        (ttl_days.max(0) * 86400) as u64,
    ));
    if secure {
        cookie.set_secure(true);
    }
    cookie
}

pub(crate) async fn create_session(
    state: &AppState,
    jar: &CookieJar,
    user_id: &str,
) -> AppResult<()> {
    let token = random_hex(32);
    let token_hash = hash_token(&token);
    let now = Utc::now();
    let expires_at = (now + Duration::days(SESSION_TTL_DAYS)).to_rfc3339();
    let created_at = now.to_rfc3339();

    sqlx::query(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)",
    )
    .bind(&token_hash)
    .bind(user_id)
    .bind(&expires_at)
    .bind(&created_at)
    .execute(&state.db)
    .await?;

    jar.add(make_cookie(
        SESSION_COOKIE,
        token,
        SESSION_TTL_DAYS,
        state.cfg.cookie_secure,
    ));
    Ok(())
}

fn clear_cookie(state: &AppState, jar: &CookieJar, name: &str) {
    let mut cookie = Cookie::new_with_str(name, "");
    cookie.set_http_only(true);
    cookie.set_same_site(SameSite::Lax);
    cookie.set_path("/api");
    cookie.set_max_age(std::time::Duration::from_secs(0));
    if state.cfg.cookie_secure {
        cookie.set_secure(true);
    }
    jar.add(cookie);
}

pub async fn current_user_opt(state: &AppState, jar: &CookieJar) -> AppResult<Option<UserPublic>> {
    let Some(cookie) = jar.get(SESSION_COOKIE) else {
        return Ok(None);
    };
    let token_hash = hash_token(cookie.value_str());
    let now = Utc::now().to_rfc3339();
    let user = sqlx::query_as::<_, UserPublic>(
        "SELECT u.id, u.username, u.display_name, u.bio, u.avatar_hue, u.is_admin, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?1 AND s.expires_at > ?2",
    )
    .bind(&token_hash)
    .bind(&now)
    .fetch_optional(&state.db)
    .await?;
    Ok(user)
}

#[derive(FromRow)]
struct GuestRow {
    id: String,
    nickname: String,
    avatar_hue: i64,
    claimed_by_user_id: Option<String>,
}

pub async fn current_guest_opt(state: &AppState, jar: &CookieJar) -> AppResult<Option<GuestPublic>> {
    let Some(cookie) = jar.get(GUEST_COOKIE) else {
        return Ok(None);
    };
    let token_hash = hash_token(cookie.value_str());
    let row = sqlx::query_as::<_, GuestRow>(
        "SELECT id, nickname, avatar_hue, claimed_by_user_id
         FROM guest_sessions WHERE token_hash = ?1",
    )
    .bind(&token_hash)
    .fetch_optional(&state.db)
    .await?;

    let Some(row) = row else {
        return Ok(None);
    };
    if row.claimed_by_user_id.is_some() {
        return Ok(None);
    }

    let topic_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM eval_topics WHERE author_guest_id = ?1 AND author_user_id IS NULL",
    )
    .bind(&row.id)
    .fetch_one(&state.db)
    .await?;
    let instance_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM eval_instances WHERE author_guest_id = ?1 AND author_user_id IS NULL",
    )
    .bind(&row.id)
    .fetch_one(&state.db)
    .await?;
    let comment_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM comments WHERE author_guest_id = ?1 AND author_user_id IS NULL",
    )
    .bind(&row.id)
    .fetch_one(&state.db)
    .await?;

    Ok(Some(GuestPublic {
        id: row.id,
        nickname: row.nickname,
        avatar_hue: row.avatar_hue,
        topic_count,
        instance_count,
        comment_count,
    }))
}

/// Returns the authenticated user, or ensures a persistent HttpOnly guest session exists.
pub async fn resolve_or_create_actor(
    state: &AppState,
    jar: &CookieJar,
    preferred_nickname: Option<&str>,
) -> AppResult<Actor> {
    if let Some(user) = current_user_opt(state, jar).await? {
        return Ok(Actor::User(user));
    }
    if let Some(guest) = current_guest_opt(state, jar).await? {
        if let Some(nick) = preferred_nickname.map(str::trim).filter(|s| !s.is_empty())
            && nick.chars().count() <= 32
            && nick != guest.nickname
        {
            sqlx::query("UPDATE guest_sessions SET nickname = ?1 WHERE id = ?2")
                .bind(nick)
                .bind(&guest.id)
                .execute(&state.db)
                .await?;
            return Ok(Actor::Guest {
                id: guest.id,
                nickname: nick.to_owned(),
                avatar_hue: guest.avatar_hue,
            });
        }
        return Ok(Actor::Guest {
            id: guest.id,
            nickname: guest.nickname,
            avatar_hue: guest.avatar_hue,
        });
    }

    let id = Uuid::new_v4().to_string();
    let token = random_hex(24);
    let token_hash = hash_token(&token);
    let suffix = &id[..4];
    let nickname = preferred_nickname
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 32)
        .map(str::to_owned)
        .unwrap_or_else(|| format!("游客_{suffix}"));
    let avatar_hue = (rand::random::<u16>() % 360) as i64;
    let created_at = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO guest_sessions (id, token_hash, nickname, avatar_hue, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
    )
    .bind(&id)
    .bind(&token_hash)
    .bind(&nickname)
    .bind(avatar_hue)
    .bind(&created_at)
    .execute(&state.db)
    .await?;

    jar.add(make_cookie(
        GUEST_COOKIE,
        token,
        GUEST_TTL_DAYS,
        state.cfg.cookie_secure,
    ));

    Ok(Actor::Guest {
        id,
        nickname,
        avatar_hue,
    })
}

pub async fn current_actor_opt(state: &AppState, jar: &CookieJar) -> AppResult<Option<Actor>> {
    if let Some(user) = current_user_opt(state, jar).await? {
        return Ok(Some(Actor::User(user)));
    }
    if let Some(guest) = current_guest_opt(state, jar).await? {
        return Ok(Some(Actor::Guest {
            id: guest.id,
            nickname: guest.nickname,
            avatar_hue: guest.avatar_hue,
        }));
    }
    Ok(None)
}

/// Migrates all guest-created topics, instances, and comments in the current guest cookie to `user_id`.
pub async fn bind_guest_to_user(
    state: &AppState,
    jar: &CookieJar,
    user_id: &str,
) -> AppResult<i64> {
    let Some(cookie) = jar.get(GUEST_COOKIE) else {
        return Ok(0);
    };
    let token_hash = hash_token(cookie.value_str());
    let guest = sqlx::query_as::<_, GuestRow>(
        "SELECT id, nickname, avatar_hue, claimed_by_user_id
         FROM guest_sessions WHERE token_hash = ?1",
    )
    .bind(&token_hash)
    .fetch_optional(&state.db)
    .await?;

    let Some(guest) = guest else {
        clear_cookie(state, jar, GUEST_COOKIE);
        return Ok(0);
    };
    if guest.claimed_by_user_id.is_some() {
        clear_cookie(state, jar, GUEST_COOKIE);
        return Ok(0);
    }

    let mut tx = state.db.begin().await?;
    let r1 = sqlx::query(
        "UPDATE eval_topics SET author_user_id = ?1, author_guest_id = NULL
         WHERE author_guest_id = ?2 AND author_user_id IS NULL",
    )
    .bind(user_id)
    .bind(&guest.id)
    .execute(&mut *tx)
    .await?;
    let r2 = sqlx::query(
        "UPDATE eval_instances SET author_user_id = ?1, author_guest_id = NULL
         WHERE author_guest_id = ?2 AND author_user_id IS NULL",
    )
    .bind(user_id)
    .bind(&guest.id)
    .execute(&mut *tx)
    .await?;
    let r3 = sqlx::query(
        "UPDATE comments SET author_user_id = ?1, author_guest_id = NULL
         WHERE author_guest_id = ?2 AND author_user_id IS NULL",
    )
    .bind(user_id)
    .bind(&guest.id)
    .execute(&mut *tx)
    .await?;
    sqlx::query("UPDATE guest_sessions SET claimed_by_user_id = ?1 WHERE id = ?2")
        .bind(user_id)
        .bind(&guest.id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    clear_cookie(state, jar, GUEST_COOKIE);
    Ok((r1.rows_affected() + r2.rows_affected() + r3.rows_affected()) as i64)
}

pub async fn require_user(state: &AppState, jar: &CookieJar) -> AppResult<UserPublic> {
    current_user_opt(state, jar)
        .await?
        .ok_or_else(|| AppError::unauthorized("请先登录账号"))
}

pub async fn require_admin(state: &AppState, jar: &CookieJar) -> AppResult<UserPublic> {
    let user = require_user(state, jar).await?;
    if !user.is_admin {
        return Err(AppError::forbidden("仅管理员可执行此操作"));
    }
    Ok(user)
}

pub async fn promote_env_admins(db: &SqlitePool, raw_list: &str) -> anyhow::Result<()> {
    for name in raw_list
        .split(',')
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
    {
        sqlx::query("UPDATE users SET is_admin = 1 WHERE username = ?1")
            .bind(name)
            .execute(db)
            .await?;
    }
    Ok(())
}

#[handler]
pub async fn register(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Json(req): Json<RegisterReq>,
) -> AppResult<Json<MeResp>> {
    let username = normalize_username(&req.username)?;
    if req.password.len() < 6 || req.password.len() > 128 {
        return Err(AppError::bad_request("密码长度须为 6–128 位"));
    }
    let display_name = req
        .display_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&username)
        .to_owned();
    if display_name.chars().count() > 40 {
        return Err(AppError::bad_request("昵称最多 40 个字符"));
    }

    let password_hash = hash_password(req.password).await?;
    let user_id = Uuid::new_v4().to_string();
    let avatar_hue = (rand::random::<u16>() % 360) as i64;
    let created_at = Utc::now().to_rfc3339();

    let admin_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE is_admin = 1")
        .fetch_one(&state.db)
        .await?;
    let is_admin = admin_count == 0;

    sqlx::query(
        "INSERT INTO users (id, username, display_name, password_hash, avatar_hue, is_admin, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    )
    .bind(&user_id)
    .bind(&username)
    .bind(&display_name)
    .bind(&password_hash)
    .bind(avatar_hue)
    .bind(is_admin)
    .bind(&created_at)
    .execute(&state.db)
    .await
    .map_err(|e| match e {
        sqlx::Error::Database(ref db_err) if db_err.is_unique_violation() => {
            AppError::conflict("该用户名已被占用")
        }
        other => AppError::from(other),
    })?;

    create_session(state, jar, &user_id).await?;
    let claimed_count = bind_guest_to_user(state, jar, &user_id).await?;

    let user = UserPublic {
        id: user_id,
        username,
        display_name,
        bio: String::new(),
        avatar_hue,
        is_admin,
        created_at,
    };

    Ok(Json(MeResp {
        user: Some(user),
        guest: None,
        claimed_count,
    }))
}

#[handler]
pub async fn login(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Json(req): Json<LoginReq>,
) -> AppResult<Json<MeResp>> {
    let username = req.username.trim().to_ascii_lowercase();
    if username.is_empty() || req.password.is_empty() {
        return Err(AppError::bad_request("请输入用户名和密码"));
    }

    #[derive(FromRow)]
    struct LoginRow {
        #[sqlx(flatten)]
        user: UserPublic,
        password_hash: String,
    }

    let row = sqlx::query_as::<_, LoginRow>(
        "SELECT id, username, display_name, bio, avatar_hue, is_admin, created_at, password_hash
         FROM users WHERE username = ?1",
    )
    .bind(&username)
    .fetch_optional(&state.db)
    .await?;

    let invalid = || AppError::unauthorized("用户名或密码不正确");
    let Some(LoginRow {
        user,
        password_hash,
    }) = row
    else {
        return Err(invalid());
    };
    if !verify_password(req.password, password_hash).await? {
        return Err(invalid());
    }

    create_session(state, jar, &user.id).await?;
    let claimed_count = bind_guest_to_user(state, jar, &user.id).await?;

    Ok(Json(MeResp {
        user: Some(user),
        guest: None,
        claimed_count,
    }))
}

#[handler]
pub async fn logout(Data(state): Data<&AppState>, jar: &CookieJar) -> AppResult<Json<MeResp>> {
    if let Some(cookie) = jar.get(SESSION_COOKIE) {
        let token_hash = hash_token(cookie.value_str());
        sqlx::query("DELETE FROM sessions WHERE token_hash = ?1")
            .bind(&token_hash)
            .execute(&state.db)
            .await?;
    }
    clear_cookie(state, jar, SESSION_COOKIE);
    let guest = current_guest_opt(state, jar).await?;
    Ok(Json(MeResp {
        user: None,
        guest,
        claimed_count: 0,
    }))
}

#[handler]
pub async fn me(Data(state): Data<&AppState>, jar: &CookieJar) -> AppResult<Json<MeResp>> {
    let user = current_user_opt(state, jar).await?;
    let guest = if user.is_none() {
        current_guest_opt(state, jar).await?
    } else {
        None
    };
    Ok(Json(MeResp {
        user,
        guest,
        claimed_count: 0,
    }))
}

#[handler]
pub async fn update_me(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Json(req): Json<UpdateMeReq>,
) -> AppResult<Json<MeResp>> {
    let user = require_user(state, jar).await?;
    let display_name = match req.display_name {
        Some(v) => {
            let trimmed = v.trim();
            if trimmed.is_empty() || trimmed.chars().count() > 40 {
                return Err(AppError::bad_request("昵称须为 1–40 个字符"));
            }
            trimmed.to_owned()
        }
        None => user.display_name.clone(),
    };
    let bio = match req.bio {
        Some(v) => {
            let trimmed = v.trim();
            if trimmed.chars().count() > 280 {
                return Err(AppError::bad_request("个人简介最多 280 个字符"));
            }
            trimmed.to_owned()
        }
        None => user.bio.clone(),
    };
    let avatar_hue = req
        .avatar_hue
        .map(|h| h.rem_euclid(360))
        .unwrap_or(user.avatar_hue);

    sqlx::query("UPDATE users SET display_name = ?1, bio = ?2, avatar_hue = ?3 WHERE id = ?4")
        .bind(&display_name)
        .bind(&bio)
        .bind(avatar_hue)
        .bind(&user.id)
        .execute(&state.db)
        .await?;

    Ok(Json(MeResp {
        user: Some(UserPublic {
            display_name,
            bio,
            avatar_hue,
            ..user
        }),
        guest: None,
        claimed_count: 0,
    }))
}

#[handler]
pub async fn update_guest(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Json(req): Json<UpdateGuestReq>,
) -> AppResult<Json<MeResp>> {
    let nickname = req.nickname.trim();
    if nickname.is_empty() || nickname.chars().count() > 32 {
        return Err(AppError::bad_request("游客昵称须为 1–32 个字符"));
    }
    let _ = resolve_or_create_actor(state, jar, Some(nickname)).await?;
    let user = current_user_opt(state, jar).await?;
    let guest = if user.is_none() {
        current_guest_opt(state, jar).await?
    } else {
        None
    };
    Ok(Json(MeResp {
        user,
        guest,
        claimed_count: 0,
    }))
}

#[handler]
pub async fn claim_guest(Data(state): Data<&AppState>, jar: &CookieJar) -> AppResult<Json<MeResp>> {
    let user = require_user(state, jar).await?;
    let claimed_count = bind_guest_to_user(state, jar, &user.id).await?;
    Ok(Json(MeResp {
        user: Some(user),
        guest: None,
        claimed_count,
    }))
}

#[handler]
pub async fn list_admin_users(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
) -> AppResult<Json<Vec<AdminUserRow>>> {
    let _admin = require_admin(state, jar).await?;
    let users = sqlx::query_as::<_, AdminUserRow>(
        "SELECT u.id, u.username, u.display_name, u.avatar_hue, u.is_admin, u.created_at,
                (SELECT COUNT(*) FROM eval_topics t WHERE t.author_user_id = u.id) AS topic_count,
                (SELECT COUNT(*) FROM eval_instances i WHERE i.author_user_id = u.id) AS instance_count
         FROM users u
         ORDER BY u.is_admin DESC, u.created_at ASC",
    )
    .fetch_all(&state.db)
    .await?;
    Ok(Json(users))
}

#[handler]
pub async fn update_user_role(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Path(target_id): Path<String>,
    Json(req): Json<UpdateRoleReq>,
) -> AppResult<StatusCode> {
    let admin = require_admin(state, jar).await?;
    if admin.id == target_id && !req.is_admin {
        return Err(AppError::bad_request("不能取消当前登录管理员自身的权限"));
    }
    let res = sqlx::query("UPDATE users SET is_admin = ?1 WHERE id = ?2")
        .bind(req.is_admin)
        .bind(&target_id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::not_found("目标用户不存在"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_usernames() {
        assert_eq!(normalize_username(" Demo_Dev ").unwrap(), "demo_dev");
        assert!(normalize_username("ab").is_err());
        assert!(normalize_username("-bad").is_err());
        assert!(normalize_username("bad/slash").is_err());
    }

    #[tokio::test]
    async fn hashes_and_verifies_passwords() {
        let hash = hash_password("evalhub123".into()).await.unwrap();
        assert!(verify_password("evalhub123".into(), hash.clone()).await.unwrap());
        assert!(!verify_password("wrong".into(), hash).await.unwrap());
    }
}
