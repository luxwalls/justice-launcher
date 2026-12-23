//! Wardrobe: saves the chosen skin + cape and syncs them into an instance so
//! the optional "Justice Wardrobe" Fabric mod can show the cape in game.
//!
//! Files:
//!   <data dir>/wardrobe/skin.png, cape.png, meta.json
//!   <instance>/justice-wardrobe/skin.png, cape.png
//!   <instance>/config/justice-wardrobe.json   (read by the mod)
//!   <instance>/mods/justice-wardrobe-<mc>.jar (when bundled and for Fabric)

use crate::Instance;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct WardrobePayload {
    #[serde(default)]
    pub skin_png_b64: Option<String>,
    #[serde(default)]
    pub cape_png_b64: Option<String>,
    #[serde(default)]
    pub slim: bool,
    #[serde(default)]
    pub cape_id: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
struct WardrobeMeta {
    #[serde(default)]
    slim: bool,
    #[serde(default)]
    cape_id: Option<String>,
    #[serde(default)]
    has_skin: bool,
    #[serde(default)]
    has_cape: bool,
}

fn wardrobe_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("wardrobe")
}

fn decode_png(input: &str) -> Result<Vec<u8>, String> {
    let raw = input
        .split_once("base64,")
        .map(|(_, b)| b)
        .unwrap_or(input)
        .trim();
    base64::engine::general_purpose::STANDARD
        .decode(raw)
        .map_err(|e| format!("Bad image data: {e}"))
}

fn write_or_remove(path: &Path, data: Option<Vec<u8>>) -> Result<bool, String> {
    match data {
        Some(bytes) if !bytes.is_empty() => {
            fs::write(path, bytes).map_err(|e| format!("Cannot write {}: {e}", path.display()))?;
            Ok(true)
        }
        _ => {
            let _ = fs::remove_file(path);
            Ok(false)
        }
    }
}

/// Save the wardrobe files from the UI. Called when the profile is applied.
#[tauri::command]
pub fn save_wardrobe(
    state: State<'_, crate::AppState>,
    payload: WardrobePayload,
) -> Result<(), String> {
    let dir = wardrobe_dir(&state.data_dir);
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create the wardrobe folder: {e}"))?;
    let skin = payload.skin_png_b64.as_deref().map(decode_png).transpose()?;
    let cape = payload.cape_png_b64.as_deref().map(decode_png).transpose()?;
    let has_skin = write_or_remove(&dir.join("skin.png"), skin)?;
    let has_cape = write_or_remove(&dir.join("cape.png"), cape)?;
    let meta = WardrobeMeta {
        slim: payload.slim,
        cape_id: payload.cape_id,
        has_skin,
        has_cape,
    };
    let text = serde_json::to_string_pretty(&meta).map_err(|e| e.to_string())?;
    fs::write(dir.join("meta.json"), text).map_err(|e| e.to_string())?;
    Ok(())
}

fn read_meta(data_dir: &Path) -> WardrobeMeta {
    fs::read_to_string(wardrobe_dir(data_dir).join("meta.json"))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn copy_if_exists(from: &Path, to: &Path) -> bool {
    if !from.exists() {
        let _ = fs::remove_file(to);
        return false;
    }
    match fs::read(from) {
        Ok(bytes) => fs::write(to, bytes).is_ok(),
        Err(_) => false,
    }
}

/// Find a bundled `justice-wardrobe-<mc>.jar` next to the app or in dev folders.
fn find_mod_jar(app: &AppHandle, mc: &str) -> Option<PathBuf> {
    let wanted = format!("justice-wardrobe-{mc}.jar");
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(res) = app.path().resource_dir() {
        dirs.push(res.join("resources").join("wardrobe"));
        dirs.push(res.join("wardrobe"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            dirs.push(dir.join("resources").join("wardrobe"));
            dirs.push(dir.join("wardrobe"));
        }
    }
    dirs.push(PathBuf::from("resources").join("wardrobe"));
    dirs.push(PathBuf::from("src-tauri").join("resources").join("wardrobe"));
    for dir in dirs {
        let exact = dir.join(&wanted);
        if exact.exists() {
            return Some(exact);
        }
    }
    None
}

/// Copy the bundled wardrobe mod into a Fabric instance (when the jar matches
/// the instance's Minecraft version).
pub fn ensure_mod(app: &AppHandle, root: &Path, inst: &Instance) -> bool {
    if inst.loader != "fabric" {
        return false;
    }
    let Some(src) = find_mod_jar(app, &inst.mc_version) else {
        return false;
    };
    let mods = root.join("mods");
    if fs::create_dir_all(&mods).is_err() {
        return false;
    }
    // Remove stale copies for other Minecraft versions.
    if let Ok(entries) = fs::read_dir(&mods) {
        for entry in entries.filter_map(|e| e.ok()) {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("justice-wardrobe") && name.ends_with(".jar") {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    fs::copy(&src, mods.join(src.file_name().unwrap_or_default())).is_ok()
}

/// Write the wardrobe files and config into the instance folder.
pub fn sync_to_instance(app: &AppHandle, data_dir: &Path, root: &Path, inst: &Instance) {
    let src_dir = wardrobe_dir(data_dir);
    let meta = read_meta(data_dir);
    let out = root.join("justice-wardrobe");
    if fs::create_dir_all(&out).is_err() {
        return;
    }
    let has_skin = copy_if_exists(&src_dir.join("skin.png"), &out.join("skin.png"));
    let has_cape = copy_if_exists(&src_dir.join("cape.png"), &out.join("cape.png"));

    let cfg_dir = root.join("config");
    let _ = fs::create_dir_all(&cfg_dir);
    let cfg = serde_json::json!({
        "enabled": has_skin || has_cape,
        "skin": if has_skin { Some("justice-wardrobe/skin.png") } else { None },
        "cape": if has_cape { Some("justice-wardrobe/cape.png") } else { None },
        "slim": meta.slim,
        "capeId": meta.cape_id,
    });
    if let Ok(text) = serde_json::to_string_pretty(&cfg) {
        let _ = fs::write(cfg_dir.join("justice-wardrobe.json"), text);
    }

    ensure_mod(app, root, inst);
}
