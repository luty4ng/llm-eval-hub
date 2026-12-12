mod auth;
mod comments;
mod error;
mod instances;
mod mcp;
mod mcp_tokens;
mod oauth;
mod seed;
mod state;
mod storage;
mod topics;

use std::{env, path::PathBuf, sync::Arc, time::Duration};

use anyhow::Result;
use poem::{
    Endpoint, EndpointExt, Request, Response, Route, Server, delete, get, handler,
    http::{StatusCode, header},
    listener::TcpListener,
    middleware::CookieJarManager,
    patch, post, put,
    web::{Data, Json},
};
use serde_json::json;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use tracing_subscriber::EnvFilter;

use crate::{
    state::{AppConfig, AppState},
    storage::content_type_for_static,
};

#[handler]
async fn health(Data(state): Data<&AppState>) -> (StatusCode, Json<serde_json::Value>) {
    match sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.db)
        .await
    {
        Ok(_) => (
            StatusCode::OK,
            Json(json!({
                "status": "ok",
                "version": env::var("APP_RELEASE_TAG").unwrap_or_else(|_| "dev".into()),
                "revision": env::var("APP_REVISION").unwrap_or_else(|_| "unknown".into()),
            })),
        ),
        Err(_) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "status": "db_unavailable" })),
        ),
    }
}

#[handler]
async fn serve_spa(Data(state): Data<&AppState>, req: &Request) -> Response {
    let raw_path = req.uri().path().trim_start_matches('/');
    let dist = &state.cfg.frontend_dir;

    if !raw_path.is_empty() && !raw_path.contains("..") && !raw_path.contains('\\') {
        let candidate = dist.join(raw_path);
        if candidate.is_file()
            && let Ok(bytes) = tokio::fs::read(&candidate).await
        {
            let cache = if raw_path.starts_with("assets/") {
                "public, max-age=31536000, immutable"
            } else {
                "public, max-age=300"
            };
            return Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, content_type_for_static(&candidate))
                .header(header::CACHE_CONTROL, cache)
                .body(bytes);
        }
    }

    match tokio::fs::read(dist.join("index.html")).await {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .header(header::CACHE_CONTROL, "no-cache")
            .body(bytes),
        Err(_) => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body("frontend not built yet — run Vite dev server or `npm run build`"),
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    let port: u16 = env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8080);

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let data_dir = PathBuf::from(env::var("DATA_DIR").unwrap_or_else(|_| "./data".into()));
    let frontend_dir =
        PathBuf::from(env::var("FRONTEND_DIR").unwrap_or_else(|_| "../frontend/dist".into()));
    let cookie_secure = env::var("COOKIE_SECURE")
        .map(|v| matches!(v.as_str(), "1" | "true" | "TRUE"))
        .unwrap_or(false);
    let public_base_url = env::var("PUBLIC_BASE_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:5173".to_owned());

    std::fs::create_dir_all(data_dir.join("reports"))?;
    std::fs::create_dir_all(data_dir.join("sources"))?;
    std::fs::create_dir_all(data_dir.join("trajectories"))?;
    std::fs::create_dir_all(data_dir.join("avatars"))?;

    let db_path = data_dir.join("eval_hub.db");
    let connect_opts = SqliteConnectOptions::new()
        .filename(&db_path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true);

    let db = SqlitePoolOptions::new()
        .max_connections(8)
        .connect_with(connect_opts)
        .await?;

    sqlx::migrate!("./migrations").run(&db).await?;

    if let Ok(admin_list) = env::var("ADMIN_USERNAMES") {
        auth::promote_env_admins(&db, &admin_list).await?;
    }
    if let Ok(founder_name) = env::var("FOUNDER_USERNAME") {
        auth::promote_env_founder(&db, &founder_name).await?;
    }

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()?;

    let state = AppState {
        db,
        http,
        cfg: Arc::new(AppConfig {
            data_dir,
            frontend_dir,
            cookie_secure,
            public_base_url,
        }),
    };

    seed::seed_if_empty(&state).await?;

    let app = Route::new()
        .at(
            "/mcp",
            mcp::endpoint(state.clone(), env::var("MCP_ALLOWED_HOST").ok().as_deref()),
        )
        .at("/api/health", get(health))
        // Auth & Guest Binding
        .at("/api/auth/config", get(oauth::public_auth_config))
        .at("/api/auth/github/start", get(oauth::github_start))
        .at("/api/auth/github/callback", get(oauth::github_callback))
        .at(
            "/api/auth/github/link",
            post(oauth::github_link).delete(oauth::unlink_github),
        )
        .at("/api/auth/register", post(auth::register))
        .at("/api/auth/login", post(auth::login))
        .at("/api/auth/logout", post(auth::logout))
        .at("/api/auth/me", get(auth::me).patch(auth::update_me))
        .at("/api/auth/me/password", put(auth::change_password))
        .at("/api/auth/me/instances", get(instances::list_my_instances))
        .at("/api/auth/me/topics", get(topics::list_my_topics))
        .at(
            "/api/auth/me/avatar",
            post(auth::upload_avatar).delete(auth::delete_avatar),
        )
        .at("/api/avatars/:file", get(auth::serve_avatar))
        .at("/api/auth/guest", patch(auth::update_guest))
        .at("/api/auth/claim-guest", post(auth::claim_guest))
        .at("/api/auth/mcp-tokens", get(mcp_tokens::list).post(mcp_tokens::create))
        .at("/api/auth/mcp-tokens/:id", delete(mcp_tokens::revoke))
        // Admin
        .at(
            "/api/admin/settings",
            get(oauth::get_admin_settings).put(oauth::update_admin_settings),
        )
        .at("/api/admin/users", get(auth::list_admin_users))
        .at("/api/admin/users/:id/role", patch(auth::update_user_role))
        // Topics
        .at("/api/topics", get(topics::list_topics).post(topics::create_topic))
        .at(
            "/api/topics/:slug",
            get(topics::get_topic)
                .patch(topics::update_topic)
                .delete(topics::delete_topic),
        )
        // Models Overview
        .at("/api/models", get(instances::list_models_overview))
        // Instances & Tier List
        .at(
            "/api/topics/:slug/instances",
            get(instances::list_topic_instances).post(instances::create_instance),
        )
        .at("/api/topics/:slug/tiers", patch(instances::reorder_topic_tiers))
        .at(
            "/api/topics/:slug/tier-logs",
            get(instances::list_topic_tier_logs),
        )
        .at(
            "/api/instances/:id",
            get(instances::get_instance)
                .patch(instances::edit_instance)
                .delete(instances::delete_instance),
        )
        .at(
            "/api/instances/:id/submit",
            post(instances::submit_instance_json),
        )
        .at(
            "/api/instances/:id/upload",
            post(instances::submit_instance_multipart),
        )
        .at(
            "/api/instances/:id/tier",
            patch(instances::update_instance_tier),
        )
        .at(
            "/api/instances/:id/trajectory",
            get(instances::get_trajectory),
        )
        .at(
            "/api/instances/:id/source-file",
            get(instances::get_source_file),
        )
        .at(
            "/api/instances/:id/source.zip",
            get(instances::download_source_zip),
        )
        // Comments (topic discussion + per-tier grading comments)
        .at(
            "/api/topics/:slug/comments",
            get(comments::list_comments).post(comments::create_comment),
        )
        .at("/api/comments/:id", delete(comments::delete_comment))
        // Sandboxed HTML report files
        .at("/report-files/:bundle_id/*path", get(instances::serve_report_file))
        // SPA fallback
        .at("/", get(serve_spa))
        .at("/*path", get(serve_spa))
        .with(CookieJarManager::new())
        .around(|endpoint, req| async move {
            let method = req.method().clone();
            let path = req.uri().path().to_owned();
            let started = std::time::Instant::now();
            let result = endpoint.call(req).await;
            let status = match &result {
                Ok(response) => response.status(),
                Err(error) => error.status(),
            };
            tracing::info!(
                event = "http_response",
                %method,
                %path,
                %status,
                elapsed_ms = started.elapsed().as_millis()
            );
            result
        })
        .data(state);

    let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_owned());
    let addr = format!("{host}:{port}");
    tracing::info!("game-dev-eval-hub listening on http://{addr}");
    Server::new(TcpListener::bind(&addr))
        .run_with_graceful_shutdown(
            app,
            async {
                let ctrl_c = async {
                    let _ = tokio::signal::ctrl_c().await;
                };
                #[cfg(unix)]
                let terminate = async {
                    if let Ok(mut sig) =
                        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                    {
                        sig.recv().await;
                    }
                };
                #[cfg(not(unix))]
                let terminate = std::future::pending::<()>();

                tokio::select! {
                    _ = ctrl_c => {},
                    _ = terminate => {},
                }
            },
            Some(Duration::from_secs(5)),
        )
        .await?;
    Ok(())
}
