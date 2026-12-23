pub mod auth;
pub mod content;
pub mod download;
pub mod install;
pub mod minecraft;
pub mod wardrobe;

use install::install as install_minecraft;
use install::is_cancelled;
use minecraft::prepare_launch;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

/* ------------------------------------------------------------------ */
/* Data types (camelCase JSON to match the React frontend)             */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub mc_version: String,
    #[serde(default = "default_loader")]
    pub loader: String,
    #[serde(default)]
    pub loader_version: Option<String>,
    #[serde(default)]
    pub created_at: u64,
    #[serde(default)]
    pub last_played: Option<u64>,
    #[serde(default)]
    pub installed: bool,
    #[serde(default)]
    pub ram_mb: Option<u32>,
    #[serde(default)]
    pub playtime_sec: u64,
}

fn default_loader() -> String {
    "vanilla".to_string()
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CreateInstanceInput {
    #[serde(default)]
    pub name: String,
    pub mc_version: String,
    #[serde(default = "default_loader")]
    pub loader: String,
    #[serde(default)]
    pub loader_version: Option<String>,
}

fn default_ram() -> u32 {
    2048
}
fn default_true() -> bool {
    true
}
fn default_primary() -> String {
    "#7c3aed".to_string()
}
fn default_accent() -> String {
    "#8b5cf6".to_string()
}
fn default_threads() -> u32 {
    16
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default = "default_ram")]
    pub ram_mb: u32,
    #[serde(default)]
    pub java_path: String,
    #[serde(default)]
    pub game_dir: String,
    /// Main theme color (backgrounds, aurora, brand).
    #[serde(default = "default_primary")]
    pub primary: String,
    /// Secondary theme color (highlight, buttons, glow).
    #[serde(default = "default_accent")]
    pub accent: String,
    #[serde(default)]
    pub show_snapshots: bool,
    #[serde(default = "default_true")]
    pub keep_open: bool,
    /// Parallel download connections.
    #[serde(default = "default_threads")]
    pub download_threads: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            ram_mb: default_ram(),
            java_path: String::new(),
            game_dir: String::new(),
            primary: default_primary(),
            accent: default_accent(),
            show_snapshots: false,
            keep_open: true,
            download_threads: default_threads(),
        }
    }
}

fn default_profile_name() -> String {
    "Player".to_string()
}
fn default_profile_model() -> String {
    "classic".to_string()
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    #[serde(default = "default_profile_name")]
    pub name: String,
    #[serde(default = "default_profile_model")]
    pub model: String,
    #[serde(default)]
    pub skin_data_url: Option<String>,
    #[serde(default)]
    pub cape_id: Option<String>,
}

impl Default for Profile {
    fn default() -> Self {
        Self {
            name: default_profile_name(),
            model: default_profile_model(),
            skin_data_url: None,
            cape_id: None,
        }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct JobEvent {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instance_id: Option<String>,
    #[serde(rename = "type")]
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<i32>,
}

pub struct AppState {
    pub data_dir: PathBuf,
    pub instances: Mutex<Vec<Instance>>,
    pub settings: Mutex<Settings>,
    pub profile: Mutex<Profile>,
    pub running: Mutex<HashMap<String, Child>>,
    /// Cancel flags for running installs, keyed by instance id.
    pub installs: Mutex<HashMap<String, Arc<AtomicBool>>>,
    /// Start time (ms) of running games, keyed by instance id.
    pub started_at: Mutex<HashMap<String, u64>>,
    /// Saved accounts (Microsoft, Ely.by, guest) and the active one.
    pub accounts: Mutex<auth::AccountStore>,
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn save_json<T: Serialize>(path: &Path, value: &T) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(value) {
        let _ = fs::write(path, text);
    }
}

fn load_json<T: serde::de::DeserializeOwned + Default>(path: &Path) -> T {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn emit(app: &AppHandle, ev: JobEvent) {
    let _ = app.emit("job", ev);
}

pub fn emit_stage(app: &AppHandle, id: &str, label: &str, detail: &str, progress: f64) {
    emit(
        app,
        JobEvent {
            instance_id: Some(id.to_string()),
            kind: "stage",
            label: Some(label.to_string()),
            detail: Some(detail.to_string()),
            progress: Some(progress),
            line: None,
            message: None,
            code: None,
        },
    );
}

pub fn emit_error(app: &AppHandle, id: &str, message: &str) {
    emit(
        app,
        JobEvent {
            instance_id: Some(id.to_string()),
            kind: "error",
            label: None,
            detail: None,
            progress: None,
            line: None,
            message: Some(message.to_string()),
            code: None,
        },
    );
}

/// Base folder that holds every instance. Uses the custom game directory when set.
pub(crate) fn instances_root(state: &AppState) -> PathBuf {
    let custom = state
        .settings
        .lock()
        .map(|s| s.game_dir.trim().to_string())
        .unwrap_or_default();
    if custom.is_empty() {
        state.data_dir.join("instances")
    } else {
        PathBuf::from(custom).join("instances")
    }
}

/* ------------------------------------------------------------------ */
/* Commands: instances                                                 */
/* ------------------------------------------------------------------ */

#[tauri::command]
fn list_instances(state: State<'_, AppState>) -> Result<Vec<Instance>, String> {
    let list = state
        .instances
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    Ok(list.clone())
}

#[tauri::command]
fn create_instance(
    state: State<'_, AppState>,
    input: CreateInstanceInput,
) -> Result<Instance, String> {
    let name = input.name.trim().to_string();
    let inst = Instance {
        id: uuid::Uuid::new_v4().to_string(),
        name: if name.is_empty() {
            format!("{} {}", input.mc_version, input.loader)
        } else {
            name
        },
        mc_version: input.mc_version,
        loader: input.loader,
        loader_version: input.loader_version,
        created_at: now_ms(),
        last_played: None,
        installed: false,
        ram_mb: None,
        playtime_sec: 0,
    };
    let mut list = state
        .instances
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    list.insert(0, inst.clone());
    save_json(&state.data_dir.join("instances.json"), &*list);
    Ok(inst)
}

#[tauri::command]
fn update_instance(
    state: State<'_, AppState>,
    id: String,
    patch: Value,
) -> Result<Instance, String> {
    let mut list = state
        .instances
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    let idx = list
        .iter()
        .position(|i| i.id == id)
        .ok_or_else(|| "Instance not found".to_string())?;
    let mut merged = serde_json::to_value(&list[idx]).map_err(|e| e.to_string())?;
    if let (Some(obj), Some(patch_obj)) = (merged.as_object_mut(), patch.as_object()) {
        for (k, v) in patch_obj {
            obj.insert(k.clone(), v.clone());
        }
    }
    let updated: Instance = serde_json::from_value(merged).map_err(|e| e.to_string())?;
    list[idx] = updated.clone();
    save_json(&state.data_dir.join("instances.json"), &*list);
    Ok(updated)
}

#[tauri::command]
fn delete_instance(state: State<'_, AppState>, id: String) -> Result<(), String> {
    // Stop a running game first.
    {
        let mut running = state
            .running
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        if let Some(mut child) = running.remove(&id) {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    if let Ok(mut installs) = state.installs.lock() {
        installs.remove(&id);
    }
    {
        let mut list = state
            .instances
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        let before = list.len();
        list.retain(|i| i.id != id);
        if list.len() == before {
            return Err("Instance not found".to_string());
        }
        save_json(&state.data_dir.join("instances.json"), &*list);
    }
    let root = instances_root(&state).join(&id);
    if root.exists() {
        fs::remove_dir_all(&root).map_err(|e| format!("Could not remove game files: {e}"))?;
    }
    Ok(())
}

/* ------------------------------------------------------------------ */
/* Commands: settings + profile                                        */
/* ------------------------------------------------------------------ */

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Result<Settings, String> {
    let s = state
        .settings
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    Ok(s.clone())
}

#[tauri::command]
fn save_settings(state: State<'_, AppState>, settings: Settings) -> Result<(), String> {
    let mut s = state
        .settings
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    *s = settings;
    save_json(&state.data_dir.join("settings.json"), &*s);
    Ok(())
}

#[tauri::command]
fn get_profile(state: State<'_, AppState>) -> Result<Profile, String> {
    let p = state
        .profile
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    Ok(p.clone())
}

#[tauri::command]
fn save_profile(state: State<'_, AppState>, profile: Profile) -> Result<(), String> {
    let mut p = state
        .profile
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    *p = profile;
    save_json(&state.data_dir.join("profile.json"), &*p);
    Ok(())
}

/* ------------------------------------------------------------------ */
/* Commands: install + launch                                          */
/* ------------------------------------------------------------------ */

#[tauri::command]
async fn install_instance(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    // Copy what we need, then release the locks before any await.
    let inst = {
        let list = state
            .instances
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        list.iter()
            .find(|i| i.id == id)
            .cloned()
            .ok_or_else(|| "Instance not found".to_string())?
    };
    if state
        .running
        .lock()
        .map(|r| r.contains_key(&id))
        .unwrap_or(false)
    {
        return Err("This instance is running. Close the game first.".to_string());
    }
    if state
        .installs
        .lock()
        .map(|i| i.contains_key(&id))
        .unwrap_or(false)
    {
        return Err("This instance is already installing.".to_string());
    }
    let (java, threads) = state
        .settings
        .lock()
        .map(|s| (s.java_path.clone(), s.download_threads))
        .unwrap_or((String::new(), 16));
    let root = instances_root(&state);

    let token = Arc::new(AtomicBool::new(false));
    {
        let mut installs = state
            .installs
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        installs.insert(id.clone(), token.clone());
    }

    let result = install_minecraft(&app, &root, &inst, &java, threads, token).await;

    if let Ok(mut installs) = state.installs.lock() {
        installs.remove(&id);
    }

    match result {
        Ok(()) => {
            {
                let mut list = state
                    .instances
                    .lock()
                    .map_err(|_| "State lock failed".to_string())?;
                if let Some(i) = list.iter_mut().find(|i| i.id == id) {
                    i.installed = true;
                }
                save_json(&state.data_dir.join("instances.json"), &*list);
            }
            // Keep the wardrobe mod / files in sync for Fabric instances.
            let data_dir = state.data_dir.clone();
            wardrobe::ensure_mod(&app, &root.join(&id), &inst);
            wardrobe::sync_to_instance(&app, &data_dir, &root.join(&id), &inst);
            emit(
                &app,
                JobEvent {
                    instance_id: Some(id),
                    kind: "done",
                    label: None,
                    detail: None,
                    progress: Some(100.0),
                    line: None,
                    message: Some("Instance is ready to play.".to_string()),
                    code: None,
                },
            );
            Ok(())
        }
        Err(e) if is_cancelled(&e) => {
            emit(
                &app,
                JobEvent {
                    instance_id: Some(id),
                    kind: "cancelled",
                    label: None,
                    detail: None,
                    progress: None,
                    line: None,
                    message: Some("Install cancelled. Downloaded files are kept for next time.".to_string()),
                    code: None,
                },
            );
            Ok(())
        }
        Err(e) => {
            emit_error(&app, &id, &e);
            Err(e)
        }
    }
}

#[tauri::command]
fn cancel_install(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    let installs = state
        .installs
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    match installs.get(&id) {
        Some(flag) => {
            flag.store(true, Ordering::Relaxed);
            Ok(true)
        }
        None => Ok(false),
    }
}

#[tauri::command]
async fn launch_instance(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    let inst = {
        let list = state
            .instances
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        list.iter()
            .find(|i| i.id == id)
            .cloned()
            .ok_or_else(|| "Instance not found".to_string())?
    };
    if !inst.installed {
        return Err("This instance is not installed yet.".to_string());
    }
    {
        let mut running = state
            .running
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        if let Some(child) = running.get_mut(&id) {
            if matches!(child.try_wait(), Ok(None)) {
                return Err("This instance is already running.".to_string());
            }
            running.remove(&id);
        }
    }

    let settings = state
        .settings
        .lock()
        .map(|s| s.clone())
        .unwrap_or_default();
    let profile = state
        .profile
        .lock()
        .map(|p| p.clone())
        .unwrap_or_default();
    let root = instances_root(&state);
    let data_dir = state.data_dir.clone();

    emit_stage(&app, &id, "Launch", "checking the account session", 6.0);

    // Active account: renew the session first when it is old or empty.
    let mut account = state
        .accounts
        .lock()
        .ok()
        .and_then(|s| s.active().cloned());
    if let Some(acc) = account.as_mut() {
        auth::ensure_fresh(acc).await?;
        if let Ok(mut store) = state.accounts.lock() {
            if let Some(slot) = store.accounts.iter_mut().find(|a| a.id == acc.id) {
                *slot = acc.clone();
                auth::save_store(&data_dir, &store);
            }
        }
    }

    // Ely.by needs authlib-injector as a Java agent.
    let injector = match account.as_ref().map(|a| a.kind.as_str()) {
        Some("elyby") => {
            emit_stage(&app, &id, "Launch", "preparing Ely.by session", 8.0);
            Some(auth::ensure_injector(&data_dir).await?)
        }
        _ => None,
    };

    emit_stage(&app, &id, "Launch", "building the classpath", 10.0);
    let (program, args, cwd) = prepare_launch(
        &root,
        &inst,
        &settings,
        &profile,
        account.as_ref(),
        injector.as_deref(),
    )?;

    // Put the chosen skin + cape (and the wardrobe mod) into the game folder.
    wardrobe::sync_to_instance(&app, &data_dir, &cwd, &inst);

    let mut cmd = std::process::Command::new(&program);
    cmd.args(&args).current_dir(&cwd);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let child = cmd.spawn().map_err(|e| {
        format!(
            "Could not start Java ({program}): {e}. Install Java 17 or newer, or set the Java path in Settings."
        )
    })?;

    {
        let mut running = state
            .running
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        running.insert(id.clone(), child);
    }
    if let Ok(mut started) = state.started_at.lock() {
        started.insert(id.clone(), now_ms());
    }

    emit(
        &app,
        JobEvent {
            instance_id: Some(id.clone()),
            kind: "running",
            label: None,
            detail: None,
            progress: None,
            line: None,
            message: None,
            code: None,
        },
    );

    // Watch the game process and report its exit code.
    let app_handle = app.clone();
    let watch_id = id.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(600));
        let exit_code: Option<i32> = {
            let state = app_handle.state::<AppState>();
            let mut running = match state.running.lock() {
                Ok(g) => g,
                Err(_) => break,
            };
            match running.get_mut(&watch_id) {
                Some(child) => match child.try_wait() {
                    Ok(Some(status)) => {
                        running.remove(&watch_id);
                        Some(status.code().unwrap_or(-1))
                    }
                    Ok(None) => None,
                    Err(_) => {
                        running.remove(&watch_id);
                        Some(-1)
                    }
                },
                None => break,
            }
        };
        if let Some(code) = exit_code {
            // Add the session length to the instance playtime.
            {
                let state = app_handle.state::<AppState>();
                let started = state
                    .started_at
                    .lock()
                    .ok()
                    .and_then(|mut m| m.remove(&watch_id));
                if let Some(start) = started {
                    let secs = now_ms().saturating_sub(start) / 1000;
                    if let Ok(mut list) = state.instances.lock() {
                        if let Some(i) = list.iter_mut().find(|i| i.id == watch_id) {
                            i.playtime_sec = i.playtime_sec.saturating_add(secs);
                            i.last_played = Some(now_ms());
                        }
                        save_json(&state.data_dir.join("instances.json"), &*list);
                    }
                }
            }
            emit(
                &app_handle,
                JobEvent {
                    instance_id: Some(watch_id.clone()),
                    kind: "exit",
                    label: None,
                    detail: None,
                    progress: None,
                    line: None,
                    message: None,
                    code: Some(code),
                },
            );
            break;
        }
    });

    Ok(())
}

/* ------------------------------------------------------------------ */
/* Commands: instance overview + folder                                */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WorldInfo {
    pub name: String,
    pub folder: String,
    pub size_bytes: u64,
    pub modified: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct InstanceOverview {
    pub root: String,
    pub worlds: Vec<WorldInfo>,
    pub mods: usize,
    pub resourcepacks: usize,
    pub shaderpacks: usize,
    pub screenshots: usize,
    pub size_bytes: u64,
}

fn dir_size(path: &Path, budget: &mut usize) -> u64 {
    if *budget == 0 {
        return 0;
    }
    *budget -= 1;
    let Ok(meta) = fs::symlink_metadata(path) else {
        return 0;
    };
    if meta.is_file() {
        return meta.len();
    }
    if !meta.is_dir() {
        return 0;
    }
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.filter_map(|e| e.ok()) {
            if *budget == 0 {
                break;
            }
            let child = entry.path();
            if let Ok(m) = fs::symlink_metadata(&child) {
                if m.is_dir() {
                    total = total.saturating_add(dir_size(&child, budget));
                } else {
                    *budget = budget.saturating_sub(1);
                    total = total.saturating_add(m.len());
                }
            }
        }
    }
    total
}

fn count_files(dir: &Path) -> usize {
    fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(|e| e.ok())
                .filter(|e| {
                    let n = e.file_name().to_string_lossy().to_string();
                    !n.starts_with('.') && !n.ends_with(".disabled") && !n.ends_with(".part")
                })
                .count()
        })
        .unwrap_or(0)
}

fn file_mtime(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[tauri::command]
async fn get_instance_overview(
    state: State<'_, AppState>,
    id: String,
) -> Result<InstanceOverview, String> {
    let root = instances_root(&state).join(&id);
    let root_str = root.to_string_lossy().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let mut worlds: Vec<WorldInfo> = Vec::new();
        if let Ok(entries) = fs::read_dir(root.join("saves")) {
            for entry in entries.filter_map(|e| e.ok()) {
                let dir = entry.path();
                if !dir.is_dir() || !dir.join("level.dat").exists() {
                    continue;
                }
                let folder = entry.file_name().to_string_lossy().to_string();
                let mut budget = 20_000usize;
                let size_bytes = dir_size(&dir, &mut budget);
                worlds.push(WorldInfo {
                    name: folder.clone(),
                    folder,
                    size_bytes,
                    modified: file_mtime(&dir.join("level.dat")),
                });
            }
        }
        worlds.sort_by(|a, b| b.modified.cmp(&a.modified));
        worlds.truncate(12);

        let mut budget = 60_000usize;
        let size_bytes = if root.exists() {
            dir_size(&root, &mut budget)
        } else {
            0
        };

        InstanceOverview {
            root: root_str,
            worlds,
            mods: count_files(&root.join("mods")),
            resourcepacks: count_files(&root.join("resourcepacks")),
            shaderpacks: count_files(&root.join("shaderpacks")),
            screenshots: count_files(&root.join("screenshots")),
            size_bytes,
        }
    })
    .await
    .map_err(|e| format!("Overview failed: {e}"))
}

#[tauri::command]
fn open_instance_folder(
    state: State<'_, AppState>,
    id: String,
    sub: Option<String>,
) -> Result<(), String> {
    let root = instances_root(&state).join(&id);
    let sub = sub.unwrap_or_default();
    let allowed = ["", "mods", "saves", "resourcepacks", "shaderpacks", "screenshots"];
    if !allowed.contains(&sub.as_str()) {
        return Err("Unknown folder".to_string());
    }
    let target = if sub.is_empty() {
        root.clone()
    } else {
        root.join(&sub)
    };
    let _ = fs::create_dir_all(&target);
    let target = if target.exists() { target } else { root };
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("explorer");
        c.arg(&target);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(&target);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&target);
        c
    };
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open the folder: {e}"))
}

/// Open a web link in the user's default browser (sign-in pages).
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Only web links can be opened.".to_string());
    }
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("explorer");
        c.arg(&url);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(&url);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&url);
        c
    };
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open the browser: {e}"))
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("justice-launcher-data"));
            let _ = fs::create_dir_all(&data_dir);
            let instances: Vec<Instance> = load_json(&data_dir.join("instances.json"));
            let settings: Settings = load_json(&data_dir.join("settings.json"));
            let profile: Profile = load_json(&data_dir.join("profile.json"));
            let accounts = auth::load_store(&data_dir);
            app.manage(AppState {
                data_dir,
                instances: Mutex::new(instances),
                settings: Mutex::new(settings),
                profile: Mutex::new(profile),
                running: Mutex::new(HashMap::new()),
                installs: Mutex::new(HashMap::new()),
                started_at: Mutex::new(HashMap::new()),
                accounts: Mutex::new(accounts),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_instances,
            create_instance,
            update_instance,
            delete_instance,
            get_settings,
            save_settings,
            get_profile,
            save_profile,
            install_instance,
            cancel_install,
            launch_instance,
            get_instance_overview,
            open_instance_folder,
            content::list_content,
            content::toggle_content,
            content::delete_content,
            content::install_content,
            wardrobe::save_wardrobe,
            open_url,
            auth::get_accounts,
            auth::set_active_account,
            auth::remove_account,
            auth::microsoft_start_login,
            auth::microsoft_poll_login,
            auth::microsoft_refresh_account,
            auth::elyby_login,
            auth::elyby_refresh_account,
            auth::guest_login
        ])
        .run(tauri::generate_context!())
        .expect("error while running Justice Launcher");
}
