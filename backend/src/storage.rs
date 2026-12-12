use std::{
    collections::BTreeMap,
    fs,
    io::{self, Cursor, Read, Write},
    path::{Component, Path, PathBuf},
};

use serde::Serialize;
use uuid::Uuid;
use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};

use crate::error::{AppError, AppResult};

pub const MAX_HTML_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_ZIP_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_UNCOMPRESSED_BYTES: u64 = 120 * 1024 * 1024;
pub const MAX_ZIP_FILES: usize = 1000;
pub const MAX_TRAJECTORY_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_INLINE_SOURCE_FILE_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug, Serialize)]
pub struct SourceFileEntry {
    pub path: String,
    pub size_bytes: u64,
    pub is_text: bool,
}

#[derive(Debug)]
pub struct SavedBundle {
    pub bundle_id: String,
    pub entry_file: Option<String>,
    pub file_count: i64,
    pub total_bytes: i64,
}

pub fn sanitize_rel_path(raw: &str) -> Option<PathBuf> {
    if raw.contains('\\') || raw.contains('\0') {
        return None;
    }
    let trimmed = raw.trim_start_matches('/').trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    let mut clean = PathBuf::new();
    for component in Path::new(trimmed).components() {
        match component {
            Component::Normal(seg) => {
                let s = seg.to_str()?;
                if s.is_empty() || s == "." || s == ".." {
                    return None;
                }
                clean.push(seg);
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if clean.as_os_str().is_empty() {
        return None;
    }
    Some(clean)
}

pub fn save_single_html_report(reports_dir: &Path, html: &[u8]) -> AppResult<SavedBundle> {
    if html.is_empty() {
        return Err(AppError::bad_request("HTML 报告内容不能为空"));
    }
    if html.len() > MAX_HTML_BYTES {
        return Err(AppError::bad_request("HTML 报告超过 32 MiB 上限"));
    }
    let bundle_id = Uuid::new_v4().to_string();
    let dir = reports_dir.join(&bundle_id);
    fs::create_dir_all(&dir)?;
    fs::write(dir.join("index.html"), html)?;
    Ok(SavedBundle {
        bundle_id,
        entry_file: Some("index.html".to_owned()),
        file_count: 1,
        total_bytes: html.len() as i64,
    })
}

pub fn save_zip_bundle(
    parent_dir: &Path,
    zip_bytes: &[u8],
    require_html_entry: bool,
    keep_archive: bool,
) -> AppResult<SavedBundle> {
    if zip_bytes.is_empty() {
        return Err(AppError::bad_request("ZIP 压缩包不能为空"));
    }
    if zip_bytes.len() > MAX_ZIP_BYTES {
        return Err(AppError::bad_request("ZIP 压缩包超过 64 MiB 上限"));
    }

    let bundle_id = Uuid::new_v4().to_string();
    let dest_dir = parent_dir.join(&bundle_id);
    fs::create_dir_all(&dest_dir)?;

    let extract_res = (|| -> AppResult<(Option<String>, i64, i64)> {
        let mut archive = ZipArchive::new(Cursor::new(zip_bytes))
            .map_err(|_| AppError::bad_request("无法解析 ZIP 压缩包，请检查文件格式"))?;
        if archive.len() > MAX_ZIP_FILES {
            return Err(AppError::bad_request("ZIP 文件数量超过 1000 个上限"));
        }

        let mut total_bytes: u64 = 0;
        let mut file_count: i64 = 0;
        let mut html_candidates: Vec<String> = Vec::new();

        for idx in 0..archive.len() {
            let mut entry = archive
                .by_index(idx)
                .map_err(|_| AppError::bad_request("ZIP 条目损坏"))?;
            if entry.is_dir() {
                continue;
            }
            if entry.is_symlink() {
                return Err(AppError::bad_request("出于安全考虑，ZIP 不允许包含符号链接"));
            }

            let raw_name = entry.name().replace('\\', "/");
            if raw_name.starts_with("__MACOSX/") || raw_name.ends_with("/.DS_Store") || raw_name == ".DS_Store" {
                continue;
            }
            let rel = sanitize_rel_path(&raw_name)
                .ok_or_else(|| AppError::bad_request("ZIP 包含非法或越界路径"))?;
            let out_path = dest_dir.join(&rel);
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)?;
            }

            let mut out = fs::File::create(&out_path)?;
            let mut buf = [0u8; 64 * 1024];
            loop {
                let n = entry.read(&mut buf)?;
                if n == 0 {
                    break;
                }
                total_bytes = total_bytes.saturating_add(n as u64);
                if total_bytes > MAX_UNCOMPRESSED_BYTES {
                    return Err(AppError::bad_request("ZIP 解压体积超过 120 MiB 上限"));
                }
                out.write_all(&buf[..n])?;
            }
            file_count += 1;

            let rel_str = rel.to_string_lossy().replace('\\', "/");
            let lower = rel_str.to_ascii_lowercase();
            if lower.ends_with(".html") || lower.ends_with(".htm") {
                html_candidates.push(rel_str);
            }
        }

        if file_count == 0 {
            return Err(AppError::bad_request("ZIP 中没有有效文件"));
        }

        let entry_file = pick_html_entry(&html_candidates);
        if require_html_entry && entry_file.is_none() {
            return Err(AppError::bad_request("HTML 报告包必须包含 index.html 或 .html 入口文件"));
        }

        Ok((entry_file, file_count, total_bytes as i64))
    })();

    match extract_res {
        Ok((entry_file, file_count, total_bytes)) => {
            if keep_archive {
                fs::write(parent_dir.join(format!("{bundle_id}.zip")), zip_bytes)?;
            }
            Ok(SavedBundle {
                bundle_id,
                entry_file,
                file_count,
                total_bytes,
            })
        }
        Err(err) => {
            let _ = fs::remove_dir_all(&dest_dir);
            Err(err)
        }
    }
}

pub fn save_inline_source_files(
    sources_dir: &Path,
    files: &BTreeMap<String, String>,
) -> AppResult<SavedBundle> {
    if files.is_empty() {
        return Err(AppError::bad_request("源码文件集合不能为空"));
    }
    if files.len() > MAX_ZIP_FILES {
        return Err(AppError::bad_request("源码文件数量超过 1000 个上限"));
    }

    let bundle_id = Uuid::new_v4().to_string();
    let dest_dir = sources_dir.join(&bundle_id);
    fs::create_dir_all(&dest_dir)?;

    let write_res = (|| -> AppResult<(i64, i64)> {
        let zip_path = sources_dir.join(format!("{bundle_id}.zip"));
        let zip_file = fs::File::create(&zip_path)?;
        let mut zip = ZipWriter::new(zip_file);
        let options = SimpleFileOptions::default();

        let mut total_bytes: u64 = 0;
        let mut file_count: i64 = 0;

        for (raw_path, content) in files {
            let rel = sanitize_rel_path(raw_path)
                .ok_or_else(|| AppError::bad_request(format!("非法源码路径: {raw_path}")))?;
            let bytes = content.as_bytes();
            if bytes.len() > MAX_INLINE_SOURCE_FILE_BYTES {
                return Err(AppError::bad_request(format!("单文件超过 4 MiB 上限: {raw_path}")));
            }
            total_bytes = total_bytes.saturating_add(bytes.len() as u64);
            if total_bytes > MAX_UNCOMPRESSED_BYTES {
                return Err(AppError::bad_request("源码总大小超过 120 MiB 上限"));
            }

            let out_path = dest_dir.join(&rel);
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::write(&out_path, bytes)?;

            let zip_name = rel.to_string_lossy().replace('\\', "/");
            zip.start_file(zip_name, options)
                .map_err(|e| AppError::internal(format!("zip start_file: {e}")))?;
            zip.write_all(bytes)?;
            file_count += 1;
        }
        zip.finish()
            .map_err(|e| AppError::internal(format!("zip finish: {e}")))?;

        Ok((file_count, total_bytes as i64))
    })();

    match write_res {
        Ok((file_count, total_bytes)) => Ok(SavedBundle {
            bundle_id,
            entry_file: None,
            file_count,
            total_bytes,
        }),
        Err(err) => {
            let _ = fs::remove_dir_all(&dest_dir);
            let _ = fs::remove_file(sources_dir.join(format!("{bundle_id}.zip")));
            Err(err)
        }
    }
}

pub fn list_bundle_files(bundle_dir: &Path) -> AppResult<Vec<SourceFileEntry>> {
    let mut entries = Vec::new();
    if !bundle_dir.is_dir() {
        return Ok(entries);
    }
    collect_files(bundle_dir, bundle_dir, &mut entries)?;
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(entries)
}

fn collect_files(root: &Path, dir: &Path, out: &mut Vec<SourceFileEntry>) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let meta = entry.metadata()?;
        if meta.is_dir() {
            collect_files(root, &path, out)?;
        } else if meta.is_file() {
            if let Ok(rel) = path.strip_prefix(root) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                out.push(SourceFileEntry {
                    is_text: looks_like_text(&rel_str),
                    path: rel_str,
                    size_bytes: meta.len(),
                });
            }
        }
    }
    Ok(())
}

fn looks_like_text(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    let text_exts = [
        ".rs", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".jsonl", ".html", ".htm",
        ".css", ".scss", ".md", ".txt", ".toml", ".yaml", ".yml", ".xml", ".svg", ".py", ".cs",
        ".cpp", ".c", ".h", ".hpp", ".glsl", ".hlsl", ".wgsl", ".shader", ".sh", ".ps1", ".sql",
        ".lua", ".go", ".java", ".kt", ".swift", ".vue", ".svelte", ".env", ".gitignore",
    ];
    if text_exts.iter().any(|ext| lower.ends_with(ext)) {
        return true;
    }
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    matches!(name, "dockerfile" | "makefile" | "readme" | "license")
}

pub fn read_bundle_text_file(bundle_dir: &Path, raw_rel: &str) -> AppResult<String> {
    let rel = sanitize_rel_path(raw_rel).ok_or_else(|| AppError::bad_request("非法文件路径"))?;
    let target = bundle_dir.join(rel);
    if !target.is_file() {
        return Err(AppError::not_found("源码文件不存在"));
    }
    let meta = fs::metadata(&target)?;
    if meta.len() > 2 * 1024 * 1024 {
        return Err(AppError::bad_request("文件超过 2 MiB，请下载源码包查看"));
    }
    let bytes = fs::read(&target)?;
    String::from_utf8(bytes)
        .map_err(|_| AppError::bad_request("该文件为二进制文件，暂不支持文本预览，请下载源码包查看"))
}

fn pick_html_entry(candidates: &[String]) -> Option<String> {
    if candidates.is_empty() {
        return None;
    }
    if let Some(exact) = candidates
        .iter()
        .find(|p| p.eq_ignore_ascii_case("index.html") || p.eq_ignore_ascii_case("report.html"))
    {
        return Some(exact.clone());
    }
    let mut sorted = candidates.to_vec();
    sorted.sort_by_key(|p| {
        let depth = p.matches('/').count();
        let is_index = p.to_ascii_lowercase().ends_with("/index.html") || p.eq_ignore_ascii_case("index.html");
        (depth, !is_index, p.len())
    });
    sorted.into_iter().next()
}

pub fn save_trajectory(trajectories_dir: &Path, instance_id: &str, content: &str) -> AppResult<(String, i64)> {
    let bytes = content.as_bytes();
    if bytes.len() > MAX_TRAJECTORY_BYTES {
        return Err(AppError::bad_request("轨迹文件超过 32 MiB 上限"));
    }
    let filename = format!("{instance_id}-{}.json", Uuid::new_v4());
    let path = trajectories_dir.join(&filename);
    fs::write(&path, bytes)?;
    let steps = count_trajectory_steps(content);
    Ok((filename, steps))
}

pub fn count_trajectory_steps(content: &str) -> i64 {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return 0;
    }
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
        if let Some(arr) = val.as_array() {
            return arr.len() as i64;
        }
        if let Some(arr) = val.get("steps").and_then(|v| v.as_array()) {
            return arr.len() as i64;
        }
        if let Some(arr) = val.get("events").and_then(|v| v.as_array()) {
            return arr.len() as i64;
        }
        return 1;
    }
    // JSONL or plain text lines
    trimmed.lines().filter(|l| !l.trim().is_empty()).count() as i64
}

pub fn content_type_for_static(path: &Path) -> String {
    let mime = mime_guess::from_path(path)
        .first_or_octet_stream()
        .essence_str()
        .to_owned();
    if mime == "text/html" {
        "text/html; charset=utf-8".to_owned()
    } else if mime == "application/javascript" || mime == "text/javascript" {
        "text/javascript; charset=utf-8".to_owned()
    } else if mime == "text/css" {
        "text/css; charset=utf-8".to_owned()
    } else {
        mime
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal() {
        assert!(sanitize_rel_path("../secret.txt").is_none());
        assert!(sanitize_rel_path("a/../../b").is_none());
        assert!(sanitize_rel_path("/etc/passwd").is_some()); // leading slash stripped safely to relative "etc/passwd"
        assert!(sanitize_rel_path("a\\b").is_none());
        assert_eq!(
            sanitize_rel_path("src/main.rs").unwrap(),
            PathBuf::from("src/main.rs")
        );
    }

    #[test]
    fn zip_slip_is_rejected() {
        let tmp = tempfile::tempdir().unwrap();
        let mut cursor = Cursor::new(Vec::new());
        {
            let mut zip = ZipWriter::new(&mut cursor);
            zip.start_file("../evil.html", SimpleFileOptions::default())
                .unwrap();
            zip.write_all(b"boom").unwrap();
            zip.finish().unwrap();
        }
        let err = save_zip_bundle(tmp.path(), &cursor.into_inner(), true, false);
        assert!(err.is_err());
    }
}
