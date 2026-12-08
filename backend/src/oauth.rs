use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::Utc;
use poem::{
    Request, Response, handler,
    http::{StatusCode, header},
    web::{
        Data, Json, Query,
        cookie::{Cookie, CookieJar, SameSite},
    },
};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::FromRow;
use url::Url;
use uuid::Uuid;

use crate::{
    auth::{
        UserPublic, bind_guest_to_user, create_session, fetch_user_by_id, require_admin,
        require_user, session_hash, verify_password,
    },
    error::{AppError, AppResult},
    state::AppState,
};

const OAUTH_STATE_COOKIE: &str = "geh_oauth_state";
const OAUTH_STATE_TTL_SECS: u64 = 600;

#[derive(Debug, Clone, FromRow)]
struct SiteSettingsRow {
    github_oauth_enabled: bool,
    github_allow_registration: bool,
    github_client_id: String,
    github_client_secret: String,
    github_callback_url: String,
    github_allowed_org: String,
    updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct PublicAuthConfig {
    pub github_enabled: bool,
    pub github_allow_registration: bool,
    pub github_allowed_org: String,
}

#[derive(Debug, Serialize)]
pub struct AdminSettingsResp {
    pub github_oauth_enabled: bool,
    pub github_allow_registration: bool,
    pub github_client_id: String,
    pub has_github_client_secret: bool,
    pub github_client_secret_hint: String,
    pub github_callback_url: String,
    pub github_allowed_org: String,
    pub suggested_callback_url: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateAdminSettingsReq {
    pub github_oauth_enabled: bool,
    pub github_allow_registration: bool,
    pub github_client_id: String,
    pub github_client_secret: Option<String>,
    pub clear_github_client_secret: Option<bool>,
    pub github_callback_url: String,
    pub github_allowed_org: String,
}

#[derive(Debug, Deserialize)]
pub struct GithubCallbackQuery {
    pub code: Option<String>,
    pub state: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ConfirmPasswordReq {
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct GithubLinkResp {
    pub url: String,
}

#[derive(Debug, Deserialize)]
struct GithubTokenResp {
    access_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GithubUserResp {
    id: i64,
    login: String,
    name: Option<String>,
    bio: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GithubOrgResp {
    login: String,
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "snake_case")]
enum GithubFlow {
    #[default]
    Login,
    Link,
}

impl GithubFlow {
    fn name(self) -> &'static str {
        match self {
            Self::Login => "login",
            Self::Link => "link",
        }
    }

    fn return_path(self) -> &'static str {
        match self {
            Self::Login => "/",
            Self::Link => "/settings",
        }
    }
}

async fn load_settings(state: &AppState) -> AppResult<SiteSettingsRow> {
    let row = sqlx::query_as::<_, SiteSettingsRow>(
        "SELECT github_oauth_enabled, github_allow_registration, github_client_id,
                github_client_secret, github_callback_url, github_allowed_org, updated_at
         FROM site_settings WHERE id = 1",
    )
    .fetch_one(&state.db)
    .await?;
    Ok(row)
}

fn settings_ready(settings: &SiteSettingsRow) -> bool {
    settings.github_oauth_enabled
        && !settings.github_client_id.trim().is_empty()
        && !settings.github_client_secret.trim().is_empty()
}

fn mask_secret(secret: &str) -> String {
    let len = secret.len();
    if len == 0 {
        return String::new();
    }
    if len <= 6 {
        return "••••••".to_owned();
    }
    format!("{}••••{}", &secret[..3], &secret[len - 3..])
}

fn derive_callback_url(state: &AppState, req: &Request) -> String {
    let public_base = state.cfg.public_base_url.trim().trim_end_matches('/');
    if !public_base.is_empty() && !public_base.contains("127.0.0.1:5173") {
        return format!("{public_base}/api/auth/github/callback");
    }
    let proto = req
        .headers()
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .filter(|s| matches!(*s, "http" | "https"))
        .unwrap_or("https");
    let host = req
        .headers()
        .get("x-forwarded-host")
        .or_else(|| req.headers().get(header::HOST))
        .and_then(|v| v.to_str().ok())
        .unwrap_or("127.0.0.1:8080");
    format!("{proto}://{host}/api/auth/github/callback")
}

fn effective_callback_url(state: &AppState, settings: &SiteSettingsRow, req: &Request) -> String {
    let configured = settings.github_callback_url.trim();
    if configured.is_empty() {
        derive_callback_url(state, req)
    } else {
        configured.to_owned()
    }
}

fn redirect_with_query(path: &str, key: &str, value: &str) -> Response {
    let mut url = Url::parse("http://local.invalid").expect("static base url");
    url.set_path(path);
    url.query_pairs_mut().append_pair(key, value);
    let location = match url.query() {
        Some(q) => format!("{}?{q}", url.path()),
        None => url.path().to_owned(),
    };
    Response::builder()
        .status(StatusCode::FOUND)
        .header(header::LOCATION, location)
        .header(header::REFERRER_POLICY, "no-referrer")
        .finish()
}

fn redirect_to(location: &str) -> Response {
    Response::builder()
        .status(StatusCode::FOUND)
        .header(header::LOCATION, location)
        .header(header::REFERRER_POLICY, "no-referrer")
        .finish()
}

pub fn sanitize_github_username(login: &str) -> String {
    let mut out = String::new();
    for ch in login.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            out.push(ch.to_ascii_lowercase());
        }
        if out.len() >= 20 {
            break;
        }
    }
    let trimmed = out.trim_matches('-').to_owned();
    if trimmed.len() >= 3 {
        trimmed
    } else if trimmed.is_empty() {
        "gh_user".to_owned()
    } else {
        format!("gh_{trimmed}")
    }
}

async fn allocate_unique_username(state: &AppState, base: &str) -> AppResult<String> {
    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE username = ?1")
        .bind(base)
        .fetch_one(&state.db)
        .await?;
    if exists == 0 {
        return Ok(base.to_owned());
    }
    let prefix = &base[..base.len().min(17)];
    for _ in 0..8 {
        let suffix = &Uuid::new_v4().simple().to_string()[..5];
        let candidate = format!("{prefix}_{suffix}");
        let taken: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE username = ?1")
            .bind(&candidate)
            .fetch_one(&state.db)
            .await?;
        if taken == 0 {
            return Ok(candidate);
        }
    }
    Ok(format!("gh_{}", &Uuid::new_v4().simple().to_string()[..10]))
}

#[handler]
pub async fn public_auth_config(Data(state): Data<&AppState>) -> AppResult<Json<PublicAuthConfig>> {
    let s = load_settings(state).await?;
    Ok(Json(PublicAuthConfig {
        github_enabled: settings_ready(&s),
        github_allow_registration: s.github_allow_registration,
        github_allowed_org: s.github_allowed_org,
    }))
}

#[handler]
pub async fn get_admin_settings(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    req: &Request,
) -> AppResult<Json<AdminSettingsResp>> {
    require_admin(state, jar).await?;
    let s = load_settings(state).await?;
    Ok(Json(AdminSettingsResp {
        github_oauth_enabled: s.github_oauth_enabled,
        github_allow_registration: s.github_allow_registration,
        github_client_id: s.github_client_id,
        has_github_client_secret: !s.github_client_secret.is_empty(),
        github_client_secret_hint: mask_secret(&s.github_client_secret),
        github_callback_url: s.github_callback_url,
        github_allowed_org: s.github_allowed_org,
        suggested_callback_url: derive_callback_url(state, req),
        updated_at: s.updated_at,
    }))
}

#[handler]
pub async fn update_admin_settings(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    req_http: &Request,
    Json(req): Json<UpdateAdminSettingsReq>,
) -> AppResult<Json<AdminSettingsResp>> {
    require_admin(state, jar).await?;
    let current = load_settings(state).await?;

    let client_id = req.github_client_id.trim().to_owned();
    let callback_url = req.github_callback_url.trim().to_owned();
    let allowed_org = req.github_allowed_org.trim().to_owned();

    if !callback_url.is_empty() {
        let parsed = Url::parse(&callback_url)
            .map_err(|_| AppError::bad_request("回调地址格式不正确，请输入完整 http(s):// URL"))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(AppError::bad_request(
                "回调地址必须以 http:// 或 https:// 开头",
            ));
        }
    }

    if !allowed_org.is_empty()
        && !allowed_org
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(AppError::bad_request(
            "GitHub 组织名称只能包含字母、数字、- 和 _",
        ));
    }

    let client_secret = if req.clear_github_client_secret == Some(true) {
        String::new()
    } else if let Some(ref incoming) = req.github_client_secret {
        let trimmed = incoming.trim();
        if trimmed.is_empty() {
            current.github_client_secret
        } else {
            trimmed.to_owned()
        }
    } else {
        current.github_client_secret
    };

    if req.github_oauth_enabled && (client_id.is_empty() || client_secret.is_empty()) {
        return Err(AppError::bad_request(
            "开启 GitHub 登录前，请先填写 Client ID 和 Client Secret",
        ));
    }

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "UPDATE site_settings
         SET github_oauth_enabled = ?1,
             github_allow_registration = ?2,
             github_client_id = ?3,
             github_client_secret = ?4,
             github_callback_url = ?5,
             github_allowed_org = ?6,
             updated_at = ?7
         WHERE id = 1",
    )
    .bind(req.github_oauth_enabled)
    .bind(req.github_allow_registration)
    .bind(&client_id)
    .bind(&client_secret)
    .bind(&callback_url)
    .bind(&allowed_org)
    .bind(&now)
    .execute(&state.db)
    .await?;

    let updated = load_settings(state).await?;
    Ok(Json(AdminSettingsResp {
        github_oauth_enabled: updated.github_oauth_enabled,
        github_allow_registration: updated.github_allow_registration,
        github_client_id: updated.github_client_id,
        has_github_client_secret: !updated.github_client_secret.is_empty(),
        github_client_secret_hint: mask_secret(&updated.github_client_secret),
        github_callback_url: updated.github_callback_url,
        github_allowed_org: updated.github_allowed_org,
        suggested_callback_url: derive_callback_url(state, req_http),
        updated_at: updated.updated_at,
    }))
}

fn github_authorization(
    state: &AppState,
    jar: &CookieJar,
    req: &Request,
    settings: &SiteSettingsRow,
    flow: GithubFlow,
    initiating_session: &str,
) -> Url {
    let mut raw_state = [0u8; 16];
    let mut raw_verifier = [0u8; 32];
    let mut rng = rand::thread_rng();
    rng.fill_bytes(&mut raw_state);
    rng.fill_bytes(&mut raw_verifier);
    let oauth_state = hex::encode(raw_state);
    let verifier = URL_SAFE_NO_PAD.encode(raw_verifier);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));

    let mut cookie = Cookie::new_with_str(
        OAUTH_STATE_COOKIE,
        format!(
            "{oauth_state}:{verifier}:{}:{initiating_session}",
            flow.name()
        ),
    );
    cookie.set_http_only(true);
    cookie.set_same_site(SameSite::Lax);
    cookie.set_path("/api");
    cookie.set_max_age(std::time::Duration::from_secs(OAUTH_STATE_TTL_SECS));
    if state.cfg.cookie_secure {
        cookie.set_secure(true);
    }
    jar.add(cookie);

    let scope = if settings.github_allowed_org.trim().is_empty() {
        "read:user"
    } else {
        "read:user read:org"
    };
    let mut authorize = Url::parse("https://github.com/login/oauth/authorize")
        .expect("static github authorize url");
    authorize
        .query_pairs_mut()
        .append_pair("client_id", settings.github_client_id.trim())
        .append_pair("redirect_uri", &effective_callback_url(state, settings, req))
        .append_pair("scope", scope)
        .append_pair("state", &oauth_state)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256");
    authorize
}

async fn confirm_password(state: &AppState, user_id: &str, password: String) -> AppResult<String> {
    let hash: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id = ?1")
        .bind(user_id)
        .fetch_one(&state.db)
        .await?;
    if hash.trim().is_empty() {
        return Err(AppError::bad_request("当前账号通过 GitHub 创建，未设置站内密码"));
    }
    if !verify_password(password, hash.clone()).await? {
        return Err(AppError::unauthorized("当前密码不正确"));
    }
    Ok(hash)
}

#[handler]
pub async fn github_start(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    req: &Request,
) -> AppResult<Response> {
    let settings = load_settings(state).await?;
    if !settings_ready(&settings) {
        return Ok(redirect_with_query(
            "/",
            "auth_error",
            "管理员尚未配置 GitHub 登录",
        ));
    }
    let url = github_authorization(state, jar, req, &settings, GithubFlow::Login, "");
    Ok(redirect_to(url.as_str()))
}

#[handler]
pub async fn github_link(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    req: &Request,
    Json(body): Json<ConfirmPasswordReq>,
) -> AppResult<Json<GithubLinkResp>> {
    let user = require_user(state, jar).await?;
    if user.github_login.is_some() {
        return Err(AppError::conflict("当前账号已绑定 GitHub"));
    }
    let settings = load_settings(state).await?;
    if !settings_ready(&settings) {
        return Err(AppError::bad_request("管理员尚未配置 GitHub 登录"));
    }
    confirm_password(state, &user.id, body.password).await?;
    let url = github_authorization(
        state,
        jar,
        req,
        &settings,
        GithubFlow::Link,
        &session_hash(jar)?,
    );
    Ok(Json(GithubLinkResp { url: url.into() }))
}

#[handler]
pub async fn unlink_github(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    Json(req): Json<ConfirmPasswordReq>,
) -> AppResult<Json<UserPublic>> {
    let user = require_user(state, jar).await?;
    let _token_hash = session_hash(jar)?;
    confirm_password(state, &user.id, req.password).await?;

    sqlx::query("UPDATE users SET github_id = NULL, github_login = NULL WHERE id = ?1")
        .bind(&user.id)
        .execute(&state.db)
        .await?;

    let updated = fetch_user_by_id(state, &user.id)
        .await?
        .ok_or_else(|| AppError::not_found("用户不存在"))?;
    tracing::info!(event = "github_unlinked", user_id = %user.id);
    Ok(Json(updated))
}

#[handler]
pub async fn github_callback(
    Data(state): Data<&AppState>,
    jar: &CookieJar,
    req: &Request,
    Query(query): Query<GithubCallbackQuery>,
) -> Response {
    let cookie = jar.get(OAUTH_STATE_COOKIE);
    let mut cleared = Cookie::new_with_str(OAUTH_STATE_COOKIE, "");
    cleared.set_http_only(true);
    cleared.set_same_site(SameSite::Lax);
    cleared.set_path("/api");
    cleared.set_max_age(std::time::Duration::from_secs(0));
    if state.cfg.cookie_secure {
        cleared.set_secure(true);
    }
    jar.add(cleared);

    let mut values = cookie
        .as_ref()
        .map(|c| c.value_str())
        .unwrap_or("")
        .split(':');
    let expected_state = values.next().filter(|s| !s.is_empty());
    let verifier = values.next();
    let flow = match values.next() {
        Some("link") => GithubFlow::Link,
        _ => GithubFlow::Login,
    };
    let expected_session = values.next().filter(|s| !s.is_empty());
    let failure = |err: &str| redirect_with_query(flow.return_path(), "auth_error", err);

    if query.error.is_some() {
        return failure("GitHub 授权取消或失败");
    }
    let (Some(code), Some(got_state), Some(want_state), Some(verifier)) =
        (query.code, query.state, expected_state, verifier)
    else {
        return failure("GitHub 授权状态已过期，请重试");
    };
    if got_state != want_state || code.is_empty() {
        return failure("GitHub 授权校验失败，请重试");
    }

    let result: AppResult<Response> = async {
        let current = match flow {
            GithubFlow::Login => None,
            GithubFlow::Link => {
                let current_hash = session_hash(jar)?;
                if expected_session != Some(current_hash.as_str()) {
                    return Err(AppError::forbidden(
                        "登录会话已变更，请重新开始 GitHub 授权",
                    ));
                }
                Some(require_user(state, jar).await?)
            }
        };
        let settings = load_settings(state).await?;
        if !settings_ready(&settings) {
            return Err(AppError::bad_request("GitHub 登录当前未启用"));
        }
        let cb_url = effective_callback_url(state, &settings, req);
        let gh_user = github_identity(state, &settings, &cb_url, &code, verifier).await?;

        match (flow, current) {
            (GithubFlow::Link, Some(user)) => {
                let res = sqlx::query(
                    "UPDATE users SET github_id = ?1, github_login = ?2
                     WHERE id = ?3 AND github_id IS NULL",
                )
                .bind(gh_user.id)
                .bind(&gh_user.login)
                .bind(&user.id)
                .execute(&state.db)
                .await
                .map_err(|err| match err {
                    sqlx::Error::Database(ref db) if db.is_unique_violation() => {
                        AppError::conflict("该 GitHub 账号已绑定到其他用户")
                    }
                    _ => err.into(),
                })?;
                if res.rows_affected() == 0 {
                    return Err(AppError::conflict("当前账号已绑定 GitHub"));
                }
                tracing::info!(event = "github_linked", user_id = %user.id);
                Ok(redirect_with_query("/settings", "auth_ok", "GitHub 已绑定"))
            }
            (GithubFlow::Login, None) => github_login(state, jar, settings, gh_user).await,
            _ => Err(AppError::forbidden("GitHub 授权状态已变更")),
        }
    }
    .await;

    match result {
        Ok(response) => response,
        Err(err) => {
            tracing::warn!(event = "github_oauth_failed", flow = flow.name(), error = %err);
            failure(&err.to_string())
        }
    }
}

async fn github_identity(
    state: &AppState,
    settings: &SiteSettingsRow,
    callback_url: &str,
    code: &str,
    verifier: &str,
) -> AppResult<GithubUserResp> {
    let token_resp = state
        .http
        .post("https://github.com/login/oauth/access_token")
        .header(header::ACCEPT.as_str(), "application/json")
        .form(&[
            ("client_id", settings.github_client_id.trim()),
            ("client_secret", settings.github_client_secret.trim()),
            ("code", code.trim()),
            ("redirect_uri", callback_url),
            ("code_verifier", verifier),
        ])
        .send()
        .await
        .map_err(|e| {
            tracing::error!("github token exchange failed: {e}");
            AppError::bad_request("无法连接 GitHub 令牌服务")
        })?
        .json::<GithubTokenResp>()
        .await
        .map_err(|e| {
            tracing::error!("github token parse failed: {e}");
            AppError::bad_request("解析 GitHub 令牌响应失败")
        })?;

    let Some(access_token) = token_resp.access_token.filter(|t| !t.is_empty()) else {
        return Err(AppError::bad_request("GitHub 授权失败，请重试"));
    };

    let gh_user = state
        .http
        .get("https://api.github.com/user")
        .header(header::USER_AGENT.as_str(), "llm-eval-hub")
        .header(header::ACCEPT.as_str(), "application/vnd.github+json")
        .bearer_auth(&access_token)
        .send()
        .await
        .map_err(|e| {
            tracing::error!("github user fetch failed: {e}");
            AppError::bad_request("无法读取 GitHub 用户信息")
        })?
        .error_for_status()
        .map_err(|_| AppError::bad_request("GitHub 用户信息请求被拒绝"))?
        .json::<GithubUserResp>()
        .await
        .map_err(|e| {
            tracing::error!("github user parse failed: {e}");
            AppError::bad_request("解析 GitHub 用户信息失败")
        })?;

    let allowed_org = settings.github_allowed_org.trim();
    if !allowed_org.is_empty() {
        let orgs = state
            .http
            .get("https://api.github.com/user/orgs?per_page=100")
            .header(header::USER_AGENT.as_str(), "llm-eval-hub")
            .header(header::ACCEPT.as_str(), "application/vnd.github+json")
            .bearer_auth(&access_token)
            .send()
            .await
            .map_err(|e| {
                tracing::error!("github orgs fetch failed: {e}");
                AppError::bad_request("无法校验 GitHub 组织成员身份")
            })?
            .error_for_status()
            .map_err(|_| AppError::bad_request("读取 GitHub 组织列表被拒绝"))?
            .json::<Vec<GithubOrgResp>>()
            .await
            .map_err(|_| AppError::bad_request("解析 GitHub 组织列表失败"))?;

        let is_member = orgs
            .iter()
            .any(|o| o.login.eq_ignore_ascii_case(allowed_org));
        if !is_member {
            return Err(AppError::forbidden(format!(
                "当前站点仅允许 GitHub 组织 {allowed_org} 的成员登录"
            )));
        }
    }

    Ok(gh_user)
}

async fn github_login(
    state: &AppState,
    jar: &CookieJar,
    settings: SiteSettingsRow,
    gh_user: GithubUserResp,
) -> AppResult<Response> {
    if let Some(user_id) =
        sqlx::query_scalar::<_, String>("SELECT id FROM users WHERE github_id = ?1")
            .bind(gh_user.id)
            .fetch_optional(&state.db)
            .await?
    {
        sqlx::query("UPDATE users SET github_login = ?1 WHERE id = ?2")
            .bind(&gh_user.login)
            .bind(&user_id)
            .execute(&state.db)
            .await?;
        create_session(state, jar, &user_id).await?;
        let claimed = bind_guest_to_user(state, jar, &user_id).await?;
        if claimed > 0 {
            return Ok(redirect_with_query(
                "/",
                "auth_ok",
                &format!("已通过 GitHub 登录，并自动绑定 {claimed} 条游客记录"),
            ));
        }
        return Ok(redirect_to("/"));
    }

    if !settings.github_allow_registration {
        return Ok(redirect_with_query(
            "/",
            "auth_error",
            "管理员已关闭 GitHub 自动注册，请先登录已有账号后再绑定 GitHub",
        ));
    }

    let base_username = sanitize_github_username(&gh_user.login);
    let username = allocate_unique_username(state, &base_username).await?;
    let display_name: String = gh_user
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&gh_user.login)
        .chars()
        .take(40)
        .collect();
    let bio: String = gh_user
        .bio
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .chars()
        .take(280)
        .collect();
    let user_id = Uuid::new_v4().to_string();
    let avatar_hue = (rand::random::<u16>() % 360) as i64;
    let created_at = Utc::now().to_rfc3339();

    let admin_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE is_admin = 1 OR is_founder = 1")
            .fetch_one(&state.db)
            .await?;
    let is_admin = admin_count == 0;
    let is_founder = admin_count == 0;

    sqlx::query(
        "INSERT INTO users (
            id, username, display_name, password_hash, bio, avatar_hue,
            is_admin, is_founder, github_id, github_login, created_at
         ) VALUES (?1, ?2, ?3, '', ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
    )
    .bind(&user_id)
    .bind(&username)
    .bind(&display_name)
    .bind(&bio)
    .bind(avatar_hue)
    .bind(is_admin)
    .bind(is_founder)
    .bind(gh_user.id)
    .bind(&gh_user.login)
    .bind(&created_at)
    .execute(&state.db)
    .await?;

    create_session(state, jar, &user_id).await?;
    let claimed = bind_guest_to_user(state, jar, &user_id).await?;
    if claimed > 0 {
        return Ok(redirect_with_query(
            "/",
            "auth_ok",
            &format!("欢迎 {display_name}！已通过 GitHub 注册并自动绑定 {claimed} 条游客记录"),
        ));
    }
    Ok(redirect_with_query(
        "/",
        "auth_ok",
        &format!("欢迎 {display_name}，已通过 GitHub 完成注册并登录"),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_github_logins() {
        assert_eq!(sanitize_github_username("Luty4ng"), "luty4ng");
        assert_eq!(sanitize_github_username("-ab-"), "gh_ab");
        assert_eq!(sanitize_github_username("a"), "gh_a");
        assert_eq!(
            sanitize_github_username("Very-Long-GitHub-Username-12345"),
            "very-long-github-use"
        );
    }

    #[test]
    fn masks_secrets_safely() {
        assert_eq!(mask_secret(""), "");
        assert_eq!(mask_secret("1234"), "••••••");
        assert_eq!(mask_secret("abcdef123456xyz"), "abc••••xyz");
    }
}
