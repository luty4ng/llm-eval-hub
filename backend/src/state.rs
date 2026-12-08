use std::{path::PathBuf, sync::Arc};

use sqlx::SqlitePool;

#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
    pub http: reqwest::Client,
    pub cfg: Arc<AppConfig>,
}

pub struct AppConfig {
    pub data_dir: PathBuf,
    pub frontend_dir: PathBuf,
    pub cookie_secure: bool,
    pub public_base_url: String,
}

impl AppState {
    pub fn reports_dir(&self) -> PathBuf {
        self.cfg.data_dir.join("reports")
    }

    pub fn sources_dir(&self) -> PathBuf {
        self.cfg.data_dir.join("sources")
    }

    pub fn trajectories_dir(&self) -> PathBuf {
        self.cfg.data_dir.join("trajectories")
    }

    pub fn avatars_dir(&self) -> PathBuf {
        self.cfg.data_dir.join("avatars")
    }
}
