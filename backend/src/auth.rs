use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString, rand_core::OsRng},
};
use chrono::{Duration, Utc};
use poem::{
    Response, handler,
    http::{StatusCode, header},
    web::{
        Data, Json, Multipart, Path,
        cookie::{Cookie, CookieJar, SameSite},
    },
};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{FromRow, SqliteExecutor, SqlitePool};
use uuid::Uuid;

use crate::{
    error::{AppError, AppResult},
    state::AppState,
};

const SESSION_COOKIE: &str = "geh_session";
const GUEST_COOKIE: &str = "geh_guest";
const SESSION_TTL_DAYS: i64 = 30;
const GUEST_TTL_DAYS: i64 = 90;
const MAX_AVATAR_BYTES: usize = 2 * 1024 * 1024;

pub fn avatar_url_from_file(file: Option<&str>) -> Option<String> {
    file.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("/api/avatars/{s}"))
}

fn detect_image_format(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.len() >= 8 && bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(("png", "image/png"))
    } else if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        Some(("jpg", "image/jpeg"))
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(("webp", "image/webp"))
    } else if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        Some(("gif", "image/gif"))
    } else {
        None
    }
}

#[derive(Debug, Clone, Serialize, FromRow)]
pub struct UserPublic {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub bio: String,
    pub avatar_hue: i64,
    pub avatar_url: Option<String>,
    pub is_admin: bool,
    pub is_founder: bool,
    pub github_login: Option<String>,
    pub has_password: bool,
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
            Actor::User(u) => u.is_admin || u.is_founder || author_user_id == Some(u.id.as_str()),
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

#[derive(Deserialize)]
pub struct ChangePasswordReq {
    pub current_password: String,
    pub new_password: String,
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
    pub avatar_url: Option<String>,
    pub is_admin: bool,
    pub is_founder: bool,
    pub github_login: Option<String>,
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

fn validate_password_length(password: &str) -> AppResult<()> {
    if !(6..=128).contains(&password.len()) {
        return Err(AppError::bad_request("密码长度须为 6–128 位"));
    }
    Ok(())
}

pub(crate) async fn confirm_password(
    state: &AppState,
    user_id: &str,
    password: String,
) -> AppResult<String> {
    let hash: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id = ?1")
        .bind(user_id)
        .fetch_one(&state.db)
        .await?;
    if hash.trim().is_empty() {
        return Err(AppError::bad_request(
            "当前账号通过 GitHub 创建，未设置站内密码",
        ));
    }
    if !verify_password(password, hash.clone()).await? {
        return Err(AppError::unauthorized("当前密码不正确"));
    }
    Ok(hash)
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
    let token = insert_session(&state.db, user_id, None).await?;
    set_session_cookie(state, jar, token);
    Ok(())
}

async fn insert_session<'e>(
    executor: impl SqliteExecutor<'e>,
    user_id: &str,
    expected_password_hash: Option<&str>,
) -> AppResult<String> {
    let token = random_hex(32);
    let token_hash = hash_token(&token);
    let now = Utc::now();
    let expires_at = (now + Duration::days(SESSION_TTL_DAYS)).to_rfc3339();
    let created_at = now.to_rfc3339();

    let inserted = sqlx::query(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
         SELECT ?1, id, ?3, ?4 FROM users
         WHERE id = ?2 AND (?5 IS NULL OR password_hash = ?5)",
    )
    .bind(&token_hash)
    .bind(user_id)
    .bind(&expires_at)
    .bind(&created_at)
    .bind(expected_password_hash)
    .execute(executor)
    .await?;
    if inserted.rows_affected() == 0 {
        return Err(AppError::unauthorized("用户名或密码不正确"));
    }
    Ok(token)
}

fn set_session_cookie(state: &AppState, jar: &CookieJar, token: String) {
    jar.add(make_cookie(
        SESSION_COOKIE,
        token,
        SESSION_TTL_DAYS,
        state.cfg.cookie_secure,
    ));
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

pub(crate) fn session_hash(jar: &CookieJar) -> AppResult<String> {
    let cookie = jar
        .get(SESSION_COOKIE)
        .ok_or_else(|| AppError::unauthorized("请先登录账号"))?;
    Ok(hash_token(cookie.value_str()))
}

pub async fn fetch_user_by_id(state: &AppState, user_id: &str) -> AppResult<Option<UserPublic>> {
    let user = sqlx::query_as::<_, UserPublic>(
        "SELECT id, username, display_name, bio, avatar_hue,
                CASE WHEN avatar_file IS NOT NULL AND avatar_file != '' THEN '/api/avatars/' || avatar_file ELSE NULL END AS avatar_url,
                is_admin, is_founder, github_login, trim(password_hash) != '' AS has_password, created_at
         FROM users
         WHERE id = ?1",
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await?;
    Ok(user)
}

pub async fn current_user_opt(state: &AppState, jar: &CookieJar) -> AppResult<Option<UserPublic>> {
    let Some(cookie) = jar.get(SESSION_COOKIE) else {
        return Ok(None);
    };
    let token_hash = hash_token(cookie.value_str());
    let now = Utc::now().to_rfc3339();
    let user = sqlx::query_as::<_, UserPublic>(
        "SELECT u.id, u.username, u.display_name, u.bio, u.avatar_hue,
                CASE WHEN u.avatar_file IS NOT NULL AND u.avatar_file != '' THEN '/api/avatars/' || u.avatar_file ELSE NULL END AS avatar_url,
                u.is_admin, u.is_founder, u.github_login, trim(u.password_hash) != '' AS has_password, u.created_at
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
    if !user.is_admin && !user.is_founder {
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

pub async fn promote_env_founder(db: &SqlitePool, raw_name: &str) -> anyhow::Result<()> {
    let name = raw_name.trim().to_ascii_lowercase();
    if !name.is_empty() {
        sqlx::query("UPDATE users SET is_admin = 1, is_founder = 1 WHERE username = ?1")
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
    validate_password_length(&req.password)?;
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

    let admin_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE is_admin = 1 OR is_founder = 1")
        .fetch_one(&state.db)
        .await?;
    let is_admin = admin_count == 0;
    let is_founder = admin_count == 0;

    sqlx::query(
        "INSERT INTO users (id, username, display_name, password_hash, avatar_hue, is_admin, is_founder, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
    )
    .bind(&user_id)
    .bind(&username)
    .bind(&display_name)
    .bind(&password_hash)
    .bind(avatar_hue)
    .bind(is_admin)
    .bind(is_founder)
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
        avatar_url: None,
        is_admin,
        is_founder,
        github_login: None,
        has_password: true,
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
        "SELECT id, username, display_name, bio, avatar_hue,
                CASE WHEN avatar_file IS NOT NULL AND avatar_file != '' THEN '/api/avatars/' || avatar_file ELSE NULL END AS avatar_url,
                is_admin, is_founder, github_login, trim(password_hash) != '' AS has_password,
                created_at, password_hash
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
    if password_hash.trim().is_empty() {
        return Err(AppError::unauthorized(
            "该账号通过 GitHub 创建且未设置站内密码，请使用 GitHub 登录",
        ));
    }
    if !verify_password(req.password, password_hash.clone()).await? {
        return Err(invalid());
    }

    let token = insert_session(&state.db, &user.id, Some(&password_hash)).await?;
    set_session_cookie(state, jar, token);
    let claimed_count = bind_guest_to_user(state, jar, &user.id).await?;

    Ok(Json(MeResp {
        user: Some(user),
        guest: None,
        claimed_count,
    }))
}

#[handler]
pub async fn change_password(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Json(req): Json<ChangePasswordReq>,
) -> AppResult<StatusCode> {
    let user = require_user(state, jar).await?;
    validate_password_length(&req.new_password)?;
    let old_hash = confirm_password(state, &user.id, req.current_password).await?;
    let new_hash = hash_password(req.new_password).await?;
    let token_hash = session_hash(jar)?;

    let mut tx = state.db.begin().await?;
    let updated = sqlx::query(
        "UPDATE users SET password_hash = ?1
         WHERE id = ?2 AND password_hash = ?3
           AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?4 AND user_id = ?2 AND expires_at > ?5)",
    )
    .bind(&new_hash)
    .bind(&user.id)
    .bind(&old_hash)
    .bind(&token_hash)
    .bind(Utc::now().to_rfc3339())
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(AppError::unauthorized("登录状态已失效，请重新登录"));
    }

    sqlx::query("DELETE FROM sessions WHERE user_id = ?1")
        .bind(&user.id)
        .execute(&mut *tx)
        .await?;
    let token = insert_session(&mut *tx, &user.id, None).await?;
    tx.commit().await?;
    set_session_cookie(state, jar, token);

    Ok(StatusCode::NO_CONTENT)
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
pub async fn upload_avatar(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    mut multipart: Multipart,
) -> AppResult<Json<MeResp>> {
    let user = require_user(state, jar).await?;
    let mut image_bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::bad_request(format!("上传数据解析失败: {e}")))?
    {
        let is_avatar = field.name() == Some("avatar");
        if is_avatar || image_bytes.is_none() {
            let bytes = field
                .bytes()
                .await
                .map_err(|e| AppError::bad_request(format!("读取头像文件失败: {e}")))?;
            if bytes.is_empty() {
                return Err(AppError::bad_request("头像文件不能为空"));
            }
            if bytes.len() > MAX_AVATAR_BYTES {
                return Err(AppError::new(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "头像文件不能超过 2 MB",
                ));
            }
            image_bytes = Some(bytes);
            if is_avatar {
                break;
            }
        }
    }

    let bytes = image_bytes.ok_or_else(|| AppError::bad_request("请选择要上传的头像图片"))?;
    let (ext, _mime) = detect_image_format(&bytes)
        .ok_or_else(|| AppError::bad_request("仅支持 PNG、JPG、WebP 或 GIF 格式图片"))?;

    let prev_file: Option<String> =
        sqlx::query_scalar("SELECT avatar_file FROM users WHERE id = ?1")
            .bind(&user.id)
            .fetch_optional(&state.db)
            .await?
            .flatten();

    let filename = format!("{}-{}.{}", user.id, random_hex(6), ext);
    let dest = state.avatars_dir().join(&filename);
    tokio::fs::create_dir_all(state.avatars_dir())
        .await
        .map_err(AppError::internal)?;
    tokio::fs::write(&dest, &bytes)
        .await
        .map_err(AppError::internal)?;

    sqlx::query("UPDATE users SET avatar_file = ?1 WHERE id = ?2")
        .bind(&filename)
        .bind(&user.id)
        .execute(&state.db)
        .await?;

    if let Some(old) = prev_file.filter(|f| !f.is_empty() && f != &filename) {
        let _ = tokio::fs::remove_file(state.avatars_dir().join(old)).await;
    }

    Ok(Json(MeResp {
        user: Some(UserPublic {
            avatar_url: avatar_url_from_file(Some(&filename)),
            ..user
        }),
        guest: None,
        claimed_count: 0,
    }))
}

#[handler]
pub async fn delete_avatar(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
) -> AppResult<Json<MeResp>> {
    let user = require_user(state, jar).await?;
    let prev_file: Option<String> =
        sqlx::query_scalar("SELECT avatar_file FROM users WHERE id = ?1")
            .bind(&user.id)
            .fetch_optional(&state.db)
            .await?
            .flatten();

    sqlx::query("UPDATE users SET avatar_file = NULL WHERE id = ?1")
        .bind(&user.id)
        .execute(&state.db)
        .await?;

    if let Some(old) = prev_file.filter(|f| !f.is_empty()) {
        let _ = tokio::fs::remove_file(state.avatars_dir().join(old)).await;
    }

    Ok(Json(MeResp {
        user: Some(UserPublic {
            avatar_url: None,
            ..user
        }),
        guest: None,
        claimed_count: 0,
    }))
}

#[handler]
pub async fn serve_avatar(
    Data(state): Data<&AppState>,
    Path(file): Path<String>,
) -> AppResult<Response> {
    if file.is_empty()
        || file.len() > 120
        || file.contains("..")
        || !file
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
    {
        return Err(AppError::not_found("头像不存在"));
    }

    let content_type = match file.rsplit('.').next().map(str::to_ascii_lowercase).as_deref() {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        _ => return Err(AppError::not_found("头像不存在")),
    };

    let path = state.avatars_dir().join(&file);
    let bytes = tokio::fs::read(&path)
        .await
        .map_err(|_| AppError::not_found("头像不存在"))?;

    Ok(Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(bytes))
}

#[handler]
pub async fn list_admin_users(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
) -> AppResult<Json<Vec<AdminUserRow>>> {
    let _admin = require_admin(state, jar).await?;
    let users = sqlx::query_as::<_, AdminUserRow>(
        "SELECT u.id, u.username, u.display_name, u.avatar_hue,
                CASE WHEN u.avatar_file IS NOT NULL AND u.avatar_file != '' THEN '/api/avatars/' || u.avatar_file ELSE NULL END AS avatar_url,
                u.is_admin, u.is_founder, u.github_login, u.created_at,
                (SELECT COUNT(*) FROM eval_topics t WHERE t.author_user_id = u.id) AS topic_count,
                (SELECT COUNT(*) FROM eval_instances i WHERE i.author_user_id = u.id) AS instance_count
         FROM users u
         ORDER BY u.is_founder DESC, u.is_admin DESC, u.created_at ASC",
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
    let actor = require_admin(state, jar).await?;

    #[derive(FromRow)]
    struct TargetRoleRow {
        is_founder: bool,
    }

    let target = sqlx::query_as::<_, TargetRoleRow>(
        "SELECT is_founder FROM users WHERE id = ?1",
    )
    .bind(&target_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::not_found("目标用户不存在"))?;

    if !req.is_admin {
        if !actor.is_founder {
            return Err(AppError::forbidden("仅创建者可撤销管理员权限"));
        }
        if target.is_founder {
            return Err(AppError::bad_request("不能撤销创建者的权限"));
        }
        if actor.id == target_id {
            return Err(AppError::bad_request("不能取消当前登录账号自身的权限"));
        }
    }

    sqlx::query("UPDATE users SET is_admin = ?1 WHERE id = ?2")
        .bind(req.is_admin)
        .bind(&target_id)
        .execute(&state.db)
        .await?;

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

    #[test]
    fn detects_allowed_avatar_formats() {
        assert_eq!(
            detect_image_format(b"\x89PNG\r\n\x1a\nxxxx"),
            Some(("png", "image/png"))
        );
        assert_eq!(
            detect_image_format(&[0xFF, 0xD8, 0xFF, 0xE0]),
            Some(("jpg", "image/jpeg"))
        );
        assert_eq!(
            detect_image_format(b"RIFF\x00\x00\x00\x00WEBP"),
            Some(("webp", "image/webp"))
        );
        assert_eq!(
            detect_image_format(b"GIF89a"),
            Some(("gif", "image/gif"))
        );
        assert_eq!(detect_image_format(b"<svg></svg>"), None);
    }
}
