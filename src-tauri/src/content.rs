//! Modrinth content bridge: install files from Modrinth into an instance and
//! list / enable / disable / remove installed content.
//!
//! The browser handles the Modrinth search (plain HTTPS). This module writes
//! the downloaded files into the right instance folder.

use crate::download::Downloader;
use crate::{instances_root, AppState};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

/// Hosts that mod / resource pack downloads may come from.
const ALLOWED_HOSTS: [&str; 8] = [
    "cdn.modrinth.com",
    "cdn-raw.modrinth.com",
    "github.com",
    "objects.githubusercontent.com",
    "raw.githubusercontent.com",
    "edge.forgecdn.net",
    "mediafilez.forgecdn.net",
    "maven.minecraftforge.net",
];

fn kind_dir(kind: &str) -> Result<&'static str, String> {
    match kind {
        "mods" => Ok("mods"),
        "resourcepacks" => Ok("resourcepacks"),
        "shaderpacks" => Ok("shaderpacks"),
        _ => Err(format!("Unknown content kind: {kind}")),
    }
}

fn safe_name(name: &str) -> Result<&str, String> {
    if name.is_empty()
        || name.len() > 200
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
        || name.starts_with('.')
    {
        return Err(format!("Bad file name: {name}"));
    }
    Ok(name)
}

fn check_url(url: &str) -> Result<(), String> {
    let rest = url
        .strip_prefix("https://")
        .ok_or_else(|| "Only https downloads are allowed".to_string())?;
    let host = rest
        .split('/')
        .next()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("");
    if ALLOWED_HOSTS.contains(&host) {
        Ok(())
    } else {
        Err(format!("Downloads from {host} are not allowed"))
    }
}

fn instance_root(state: &AppState, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || id.contains('/') || id.contains('\\') || id.contains("..") {
        return Err("Bad instance id".to_string());
    }
    Ok(instances_root(state).join(id))
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ContentFile {
    /// Name without the `.disabled` suffix.
    pub name: String,
    pub enabled: bool,
    pub size: u64,
    pub kind: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct InstanceContent {
    pub mods: Vec<ContentFile>,
    pub resourcepacks: Vec<ContentFile>,
    pub shaderpacks: Vec<ContentFile>,
}

/// Progress message for the Mods page (separate from the install job bus).
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ContentEvent {
    pub instance_id: String,
    pub kind: String,
    pub name: String,
    /// "start" | "done" | "error"
    pub phase: &'static str,
    pub message: Option<String>,
}

fn scan_dir(root: &Path, kind: &'static str) -> Vec<ContentFile> {
    let dir = root.join(kind);
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return out;
    };
    for entry in entries.filter_map(|e| e.ok()) {
        let raw = entry.file_name().to_string_lossy().to_string();
        if raw.starts_with('.') || raw.ends_with(".part") || raw.contains(".part") {
            continue;
        }
        let (name, enabled) = match raw.strip_suffix(".disabled") {
            Some(base) => (base.to_string(), false),
            None => (raw.clone(), true),
        };
        if name.is_empty() {
            continue;
        }
        let size = entry
            .metadata()
            .map(|m| if m.is_dir() { 0 } else { m.len() })
            .unwrap_or(0);
        out.push(ContentFile {
            name,
            enabled,
            size,
            kind: kind.to_string(),
        });
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

#[tauri::command]
pub fn list_content(state: State<'_, AppState>, id: String) -> Result<InstanceContent, String> {
    let root = instance_root(&state, &id)?;
    Ok(InstanceContent {
        mods: scan_dir(&root, "mods"),
        resourcepacks: scan_dir(&root, "resourcepacks"),
        shaderpacks: scan_dir(&root, "shaderpacks"),
    })
}

#[tauri::command]
pub fn toggle_content(
    state: State<'_, AppState>,
    id: String,
    kind: String,
    name: String,
    enabled: bool,
) -> Result<(), String> {
    let root = instance_root(&state, &id)?;
    let dir = root.join(kind_dir(&kind)?);
    let name = safe_name(&name)?;
    let plain = dir.join(name);
    let off = dir.join(format!("{name}.disabled"));
    let (from, to) = if enabled { (off, plain) } else { (plain, off) };
    if from.exists() {
        std::fs::rename(&from, &to).map_err(|e| format!("Could not rename {name}: {e}"))?;
    } else if to.exists() {
        // Already in the wanted state.
    } else {
        return Err(format!("{name} was not found"));
    }
    Ok(())
}

#[tauri::command]
pub fn delete_content(
    state: State<'_, AppState>,
    id: String,
    kind: String,
    name: String,
) -> Result<(), String> {
    let root = instance_root(&state, &id)?;
    let dir = root.join(kind_dir(&kind)?);
    let name = safe_name(&name)?;
    for candidate in [dir.join(name), dir.join(format!("{name}.disabled"))] {
        if candidate.is_dir() {
            std::fs::remove_dir_all(&candidate)
                .map_err(|e| format!("Could not remove {name}: {e}"))?;
        } else if candidate.exists() {
            std::fs::remove_file(&candidate).map_err(|e| format!("Could not remove {name}: {e}"))?;
        }
    }
    Ok(())
}

/// Download a Modrinth file into the instance's mods / resourcepacks / shaderpacks folder.
#[tauri::command]
pub async fn install_content(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    url: String,
    kind: String,
    filename: String,
    sha1: Option<String>,
) -> Result<(), String> {
    let root = instance_root(&state, &id)?;
    let dir_name = kind_dir(&kind)?;
    let filename = safe_name(&filename)?.to_string();
    check_url(&url)?;

    let emit = |phase: &'static str, message: Option<String>| {
        let _ = app.emit(
            "content-job",
            ContentEvent {
                instance_id: id.clone(),
                kind: kind.clone(),
                name: filename.clone(),
                phase,
                message,
            },
        );
    };

    let dir = root.join(dir_name);
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("Cannot create the {dir_name} folder: {e}"))?;

    emit("start", None);
    let dl = Downloader::new(Arc::new(AtomicBool::new(false)), 4)?;
    let dest = dir.join(&filename);
    match dl.file(&url, &dest, sha1.as_deref(), None).await {
        Ok(()) => {
            emit("done", None);
            Ok(())
        }
        Err(e) => {
            emit("error", Some(e.clone()));
            Err(e)
        }
    }
}
