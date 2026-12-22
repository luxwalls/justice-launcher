//! Minecraft install + launch logic.
//!
//! Uses the official Mojang version manifest and public loader endpoints:
//!   - Vanilla:  piston-meta.mojang.com (manifest, version JSON, client, libraries, assets)
//!   - Fabric:   meta.fabricmc.net loader profile + maven.fabricmc.net libraries
//!   - Forge:    maven.minecraftforge.net installer (run with Java)
//!   - NeoForge: maven.neoforged.net installer (run with Java)

use crate::{emit_stage, Instance, Profile, Settings};
use futures::stream::{self, StreamExt};
use serde_json::Value;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

const MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const RESOURCES_URL: &str = "https://resources.download.minecraft.net";
const DEFAULT_LIBRARY_URL: &str = "https://libraries.minecraft.net/";
const FABRIC_META: &str = "https://meta.fabricmc.net/v2/versions/loader";
const FORGE_MAVEN: &str = "https://maven.minecraftforge.net/net/minecraftforge/forge";
const NEOFORGE_MAVEN: &str = "https://maven.neoforged.net/releases/net/neoforged/neoforge";

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

fn http() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("JusticeLauncher/0.1.0")
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))
}

async fn get_json(client: &reqwest::Client, url: &str) -> Result<Value, String> {
    let res = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Network error for {url}: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("{url} returned HTTP {}", res.status()));
    }
    res.json::<Value>()
        .await
        .map_err(|e| format!("Bad JSON from {url}: {e}"))
}

async fn download_to(client: &reqwest::Client, url: &str, path: &Path) -> Result<(), String> {
    if let Ok(meta) = tokio::fs::metadata(path).await {
        if meta.len() > 0 {
            return Ok(());
        }
    }
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Cannot create {}: {e}", parent.display()))?;
    }
    let res = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Network error for {url}: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("{url} returned HTTP {}", res.status()));
    }
    let bytes = res
        .bytes()
        .await
        .map_err(|e| format!("Download failed for {url}: {e}"))?;
    tokio::fs::write(path, &bytes)
        .await
        .map_err(|e| format!("Cannot write {}: {e}", path.display()))
}

fn current_os() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    }
}

/// "group:artifact:version[:classifier]" -> relative maven path.
pub fn maven_path(name: &str) -> String {
    let parts: Vec<&str> = name.split(':').collect();
    if parts.len() < 3 {
        return name.to_string();
    }
    let group = parts[0].replace('.', "/");
    let (artifact, version) = (parts[1], parts[2]);
    match parts.get(3) {
        Some(classifier) => {
            format!("{group}/{artifact}/{version}/{artifact}-{version}-{classifier}.jar")
        }
        None => format!("{group}/{artifact}/{version}/{artifact}-{version}.jar"),
    }
}

fn rule_matches(rule: &Value) -> bool {
    if let Some(os) = rule.get("os") {
        if let Some(name) = os.get("name").and_then(|v| v.as_str()) {
            if name != current_os() {
                return false;
            }
        }
        if let Some(arch) = os.get("arch").and_then(|v| v.as_str()) {
            let ok = if arch == "x86" {
                cfg!(target_arch = "x86")
            } else {
                !cfg!(target_arch = "x86")
            };
            if !ok {
                return false;
            }
        }
    }
    // Rules that depend on launcher features (demo mode, custom resolution, ...) are off.
    if rule.get("features").is_some() {
        return false;
    }
    true
}

fn rules_allow(item: &Value) -> bool {
    match item.get("rules").and_then(|r| r.as_array()) {
        None => true,
        Some(rules) => {
            let mut allow = false;
            for r in rules {
                if rule_matches(r) {
                    allow = r["action"].as_str() == Some("allow");
                }
            }
            allow
        }
    }
}

pub fn lib_allowed(lib: &Value) -> bool {
    rules_allow(lib)
}

fn read_version_json(root: &Path, id: &str) -> Result<Value, String> {
    let path = root.join("versions").join(id).join(format!("{id}.json"));
    let text = fs::read_to_string(&path)
        .map_err(|e| format!("Missing version file {}: {e}", path.display()))?;
    serde_json::from_str(&text).map_err(|e| format!("Bad version JSON {}: {e}", path.display()))
}

fn find_installed_version(root: &Path, prefix: &str) -> Option<String> {
    let dir = root.join("versions");
    let entries = fs::read_dir(&dir).ok()?;
    let mut names: Vec<String> = entries
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| n.starts_with(prefix) && dir.join(n).join(format!("{n}.json")).exists())
        .collect();
    names.sort();
    names.pop()
}

/// Java that ships next to the launcher (Linux bundle): <app dir>/runtime/bin/java.
fn bundled_java() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let bin = if cfg!(windows) { "java.exe" } else { "java" };
    let java = dir.join("runtime").join("bin").join(bin);
    if java.exists() {
        Some(java)
    } else {
        None
    }
}

/// Pick the Java to use: custom path, then bundled runtime, then "java" on PATH.
fn resolve_java(java_path: &str) -> String {
    let custom = java_path.trim();
    if !custom.is_empty() {
        custom.to_string()
    } else if let Some(bundled) = bundled_java() {
        bundled.to_string_lossy().to_string()
    } else {
        "java".to_string()
    }
}

fn java_program(settings: &Settings) -> String {
    resolve_java(&settings.java_path)
}

/* ------------------------------------------------------------------ */
/* Library + natives helpers                                           */
/* ------------------------------------------------------------------ */

async fn download_library(
    client: &reqwest::Client,
    lib: &Value,
    libraries_dir: &Path,
) -> Result<(), String> {
    let artifact = lib.pointer("/downloads/artifact");
    let rel = match artifact.and_then(|a| a["path"].as_str()) {
        Some(p) => p.to_string(),
        None => match lib["name"].as_str() {
            Some(n) => maven_path(n),
            None => return Ok(()),
        },
    };
    let url = match artifact.and_then(|a| a["url"].as_str()) {
        Some(u) if !u.is_empty() => u.to_string(),
        _ => format!(
            "{}{}",
            lib["url"].as_str().unwrap_or(DEFAULT_LIBRARY_URL),
            rel
        ),
    };
    download_to(client, &url, &libraries_dir.join(&rel)).await
}

fn extract_natives(jar_path: &Path, natives_dir: &Path) -> Result<(), String> {
    let file = fs::File::open(jar_path).map_err(|e| format!("Cannot open {}: {e}", jar_path.display()))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("Bad native archive: {e}"))?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
        if name.starts_with("META-INF") || entry.is_dir() {
            continue;
        }
        let Some(file_name) = Path::new(&name).file_name() else {
            continue;
        };
        let out_path = natives_dir.join(file_name);
        let mut buf = Vec::new();
        entry.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        fs::write(&out_path, &buf).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Old-style version JSONs ship native libraries as classifiers.
async fn download_natives(
    client: &reqwest::Client,
    lib: &Value,
    libraries_dir: &Path,
    natives_dir: &Path,
) -> Result<(), String> {
    let Some(key) = lib
        .pointer(&format!("/natives/{}", current_os()))
        .and_then(|v| v.as_str())
    else {
        return Ok(());
    };
    let key = key.replace(
        "${arch}",
        if cfg!(target_pointer_width = "64") {
            "64"
        } else {
            "32"
        },
    );
    let Some(classifier) = lib.pointer(&format!("/downloads/classifiers/{key}")) else {
        return Ok(());
    };
    let (Some(rel), Some(url)) = (
        classifier["path"].as_str(),
        classifier["url"].as_str(),
    ) else {
        return Ok(());
    };
    let jar = libraries_dir.join(rel);
    download_to(client, url, &jar).await?;
    extract_natives(&jar, natives_dir)
}

/* ------------------------------------------------------------------ */
/* Install                                                             */
/* ------------------------------------------------------------------ */

pub async fn install(
    app: &AppHandle,
    instances_root: &Path,
    inst: &Instance,
    java_path: &str,
) -> Result<(), String> {
    let id = inst.id.clone();
    install_with_progress(instances_root, inst, java_path, |label, detail, progress| {
        emit_stage(app, &id, label, detail, progress)
    })
    .await
}

/// Installs an instance and reports progress to a callback instead of the UI event bus.
pub async fn install_with_progress<F>(
    instances_root: &Path,
    inst: &Instance,
    java_path: &str,
    mut progress: F,
) -> Result<(), String>
where
    F: FnMut(&str, &str, f64),
{
    let id = inst.id.as_str();
    let mc = inst.mc_version.as_str();
    let root = instances_root.join(id);
    let client = http()?;

    let versions_dir = root.join("versions");
    let libraries_dir = root.join("libraries");
    let assets_dir = root.join("assets");
    let natives_dir = root.join("natives");
    tokio::fs::create_dir_all(&natives_dir)
        .await
        .map_err(|e| format!("Cannot create the instance folder: {e}"))?;

    // 1. Resolve the version in the Mojang manifest.
    progress("Resolve version", mc, 3.0);
    let manifest = get_json(&client, MANIFEST_URL).await?;
    let version_url = manifest["versions"]
        .as_array()
        .and_then(|arr| arr.iter().find(|v| v["id"].as_str() == Some(mc)))
        .and_then(|v| v["url"].as_str())
        .map(String::from)
        .ok_or_else(|| format!("Minecraft {mc} is not in the Mojang manifest"))?;
    let vjson = get_json(&client, &version_url).await?;

    // Save the vanilla version JSON (loaders inherit from it).
    let mc_dir = versions_dir.join(mc);
    tokio::fs::create_dir_all(&mc_dir)
        .await
        .map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(&vjson).map_err(|e| e.to_string())?;
    tokio::fs::write(mc_dir.join(format!("{mc}.json")), text)
        .await
        .map_err(|e| e.to_string())?;

    // 2. Client jar.
    progress("Download client", &format!("{mc}.jar"), 8.0);
    if let Some(url) = vjson
        .pointer("/downloads/client/url")
        .and_then(|v| v.as_str())
    {
        download_to(&client, url, &mc_dir.join(format!("{mc}.jar"))).await?;
    }

    // 3. Libraries (+ natives for old versions).
    let libs = vjson["libraries"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let total = libs.len().max(1);
    for (i, lib) in libs.iter().enumerate() {
        if lib_allowed(lib) {
            download_library(&client, lib, &libraries_dir).await?;
            download_natives(&client, lib, &libraries_dir, &natives_dir).await?;
        }
        if i % 8 == 0 || i + 1 == libs.len() {
            let p = 12.0 + 46.0 * ((i + 1) as f64 / total as f64);
            progress("Download libraries", &format!("{}/{}", i + 1, total), p);
        }
    }

    // 4. Assets.
    progress("Download assets", "asset index", 59.0);
    if let Some(ai_url) = vjson
        .pointer("/assetIndex/url")
        .and_then(|v| v.as_str())
    {
        let ai = get_json(&client, ai_url).await?;
        let index_id = ai["id"]
            .as_str()
            .or_else(|| vjson.pointer("/assetIndex/id").and_then(|v| v.as_str()))
            .unwrap_or("legacy")
            .to_string();
        let index_dir = assets_dir.join("indexes");
        tokio::fs::create_dir_all(&index_dir)
            .await
            .map_err(|e| e.to_string())?;
        let index_text = serde_json::to_string(&ai).map_err(|e| e.to_string())?;
        tokio::fs::write(index_dir.join(format!("{index_id}.json")), index_text)
            .await
            .map_err(|e| e.to_string())?;

        let hashes: Vec<String> = ai["objects"]
            .as_object()
            .map(|m| {
                m.values()
                    .filter_map(|o| o["hash"].as_str().map(String::from))
                    .collect()
            })
            .unwrap_or_default();
        let total_a = hashes.len().max(1);
        for (ci, chunk) in hashes.chunks(48).enumerate() {
            let results = stream::iter(chunk.iter().cloned())
                .map(|hash| {
                    let client = client.clone();
                    let objects = assets_dir.join("objects");
                    async move {
                        if hash.len() < 2 {
                            return Ok(());
                        }
                        let (dir, rest) = hash.split_at(2);
                        let url = format!("{RESOURCES_URL}/{dir}/{hash}");
                        download_to(&client, &url, &objects.join(dir).join(&hash)).await?;
                        let _ = rest;
                        Ok::<(), String>(())
                    }
                })
                .buffer_unordered(16)
                .collect::<Vec<Result<(), String>>>()
                .await;
            if let Some(Err(e)) = results.into_iter().find(|r| r.is_err()) {
                return Err(e);
            }
            let done = ((ci + 1) * 48).min(total_a);
            progress(
                "Download assets",
                &format!("{done} / {total_a} files"),
                60.0 + 27.0 * (done as f64 / total_a as f64),
            );
        }
    }

    // 5. Mod loader.
    match inst.loader.as_str() {
        "fabric" => {
            let lv = inst
                .loader_version
                .clone()
                .ok_or_else(|| "This instance has no Fabric version".to_string())?;
            progress("Install Fabric", &format!("Fabric {lv}"), 90.0);
            let url = format!("{FABRIC_META}/{mc}/{lv}/profile/json");
            let pj = get_json(&client, &url).await?;
            let fid = pj["id"]
                .as_str()
                .ok_or_else(|| "Fabric returned a profile without an id".to_string())?
                .to_string();
            let fdir = versions_dir.join(&fid);
            tokio::fs::create_dir_all(&fdir)
                .await
                .map_err(|e| e.to_string())?;
            let text = serde_json::to_string_pretty(&pj).map_err(|e| e.to_string())?;
            tokio::fs::write(fdir.join(format!("{fid}.json")), text)
                .await
                .map_err(|e| e.to_string())?;
            for lib in pj["libraries"].as_array().cloned().unwrap_or_default() {
                if lib_allowed(&lib) {
                    download_library(&client, &lib, &libraries_dir).await?;
                }
            }
        }
        "forge" | "neoforge" => {
            let lv = inst
                .loader_version
                .clone()
                .ok_or_else(|| "This instance has no loader version".to_string())?;
            let is_forge = inst.loader == "forge";
            let (url, jar_name) = if is_forge {
                (
                    format!("{FORGE_MAVEN}/{mc}-{lv}/forge-{mc}-{lv}-installer.jar"),
                    format!("forge-{mc}-{lv}-installer.jar"),
                )
            } else {
                (
                    format!("{NEOFORGE_MAVEN}/{lv}/neoforge-{lv}-installer.jar"),
                    format!("neoforge-{lv}-installer.jar"),
                )
            };
            progress(
                "Download loader installer",
                &format!("{} {lv}", inst.loader),
                90.0,
            );
            let installer = root.join("installers").join(&jar_name);
            download_to(&client, &url, &installer).await?;

            // Forge and NeoForge installers refuse to run without this file.
            let profiles = root.join("launcher_profiles.json");
            if !profiles.exists() {
                tokio::fs::write(&profiles, r#"{"profiles":{},"selectedProfile":""}"#)
                    .await
                    .map_err(|e| e.to_string())?;
            }

            progress(
                "Run loader installer",
                &format!("{} {lv}", inst.loader),
                95.0,
            );
            let java = resolve_java(java_path);
            let output = tokio::process::Command::new(&java)
                .arg("-jar")
                .arg(&installer)
                .arg("--installClient")
                .arg(&root)
                .current_dir(&root)
                .output()
                .await
                .map_err(|e| {
                    format!(
                        "Could not start Java ({java}): {e}. Install Java 17 or newer, or set the Java path in Settings."
                    )
                })?;
            if !output.status.success() {
                let combined = format!(
                    "{}\n{}",
                    String::from_utf8_lossy(&output.stdout),
                    String::from_utf8_lossy(&output.stderr)
                );
                let lines: Vec<&str> = combined
                    .lines()
                    .filter(|l| !l.trim().is_empty())
                    .collect();
                let tail = lines
                    .iter()
                    .rev()
                    .take(5)
                    .rev()
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(" | ");
                return Err(format!("The loader installer failed: {tail}"));
            }
            let exact = find_installed_version(&root, &format!("{mc}-forge-{lv}"));
            let any = find_installed_version(&root, &format!("{mc}-forge"));
            let neoforge = find_installed_version(&root, "neoforge-");
            let found = if is_forge {
                exact.or(any)
            } else {
                neoforge
            };
            if found.is_none() {
                return Err(
                    "The installer finished but no launcher profile was found.".to_string(),
                );
            }
        }
        _ => {}
    }

    progress("Finalize", "verifying files", 99.0);
    Ok(())
}

/* ------------------------------------------------------------------ */
/* Launch                                                              */
/* ------------------------------------------------------------------ */

fn eval_arg(item: &Value) -> Vec<String> {
    if !rules_allow(item) {
        return Vec::new();
    }
    match item.get("value") {
        Some(Value::String(s)) => vec![s.clone()],
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(|v| v.as_str().map(String::from))
            .collect(),
        _ => item
            .as_str()
            .map(|s| vec![s.to_string()])
            .unwrap_or_default(),
    }
}

fn offline_uuid(name: &str) -> String {
    use sha1::{Digest, Sha1};
    let mut hasher = Sha1::new();
    hasher.update(format!("OfflinePlayer:{name}").as_bytes());
    let digest = hasher.finalize();
    let mut bytes = [0u8; 16];
    bytes.copy_from_slice(&digest[..16]);
    bytes[6] = (bytes[6] & 0x0f) | 0x30;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let simple = hex::encode(bytes);
    format!(
        "{}-{}-{}-{}-{}",
        &simple[0..8],
        &simple[8..12],
        &simple[12..16],
        &simple[16..20],
        &simple[20..32]
    )
}

/// Builds the Java command line for an installed instance.
pub fn prepare_launch(
    instances_root: &Path,
    inst: &Instance,
    settings: &Settings,
    profile: &Profile,
) -> Result<(String, Vec<String>, PathBuf), String> {
    let root = instances_root.join(&inst.id);
    let mc = inst.mc_version.as_str();
    let parent = read_version_json(&root, mc)?;

    // Loader version JSON (inherits from the vanilla one).
    let child: Option<Value> = match inst.loader.as_str() {
        "fabric" => {
            let lv = inst
                .loader_version
                .clone()
                .ok_or_else(|| "Missing Fabric version".to_string())?;
            Some(read_version_json(&root, &format!("fabric-loader-{lv}-{mc}"))?)
        }
        "forge" => {
            let lv = inst.loader_version.clone().unwrap_or_default();
            let vid = find_installed_version(&root, &format!("{mc}-forge-{lv}"))
                .or_else(|| find_installed_version(&root, &format!("{mc}-forge")))
                .ok_or_else(|| {
                    "Forge is not installed for this instance. Install it again.".to_string()
                })?;
            Some(read_version_json(&root, &vid)?)
        }
        "neoforge" => {
            let vid = find_installed_version(&root, "neoforge-").ok_or_else(|| {
                "NeoForge is not installed for this instance. Install it again.".to_string()
            })?;
            Some(read_version_json(&root, &vid)?)
        }
        _ => None,
    };

    let libraries_dir = root.join("libraries");
    let natives_dir = root.join("natives");
    let assets_dir = root.join("assets");

    let mut libs: Vec<Value> = parent["libraries"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut main_class = parent["mainClass"].as_str().unwrap_or("").to_string();
    if let Some(cj) = &child {
        if let Some(arr) = cj["libraries"].as_array() {
            libs.extend(arr.iter().cloned());
        }
        if let Some(mc_class) = cj["mainClass"].as_str() {
            main_class = mc_class.to_string();
        }
    }
    if main_class.is_empty() {
        return Err("The version JSON has no main class.".to_string());
    }

    let mut classpath_entries: Vec<String> = Vec::new();
    for lib in &libs {
        if !lib_allowed(lib) {
            continue;
        }
        let rel = match lib
            .pointer("/downloads/artifact/path")
            .and_then(|v| v.as_str())
        {
            Some(p) => p.to_string(),
            None => match lib["name"].as_str() {
                Some(n) => maven_path(n),
                None => continue,
            },
        };
        let full = libraries_dir.join(&rel);
        if full.exists() {
            classpath_entries.push(full.to_string_lossy().to_string());
        }
    }
    let client_jar = root
        .join("versions")
        .join(mc)
        .join(format!("{mc}.jar"));
    if client_jar.exists() {
        classpath_entries.push(client_jar.to_string_lossy().to_string());
    }
    let sep = if cfg!(target_os = "windows") { ";" } else { ":" };
    let classpath = classpath_entries.join(sep);

    let assets_index_name = parent
        .pointer("/assetIndex/id")
        .and_then(|v| v.as_str())
        .or_else(|| parent["assets"].as_str())
        .unwrap_or("legacy")
        .to_string();
    let version_type = parent["type"].as_str().unwrap_or("release").to_string();
    let uuid = offline_uuid(&profile.name);

    let mut rep: Vec<(&str, String)> = vec![
        ("${auth_player_name}", profile.name.clone()),
        ("${auth_uuid}", uuid),
        ("${auth_access_token}", "0".to_string()),
        ("${auth_session}", "0".to_string()),
        ("${version_name}", mc.to_string()),
        ("${game_directory}", root.to_string_lossy().to_string()),
        ("${assets_root}", assets_dir.to_string_lossy().to_string()),
        ("${game_assets}", assets_dir.to_string_lossy().to_string()),
        ("${assets_index_name}", assets_index_name),
        ("${version_type}", version_type),
        ("${user_type}", "legacy".to_string()),
        ("${natives_directory}", natives_dir.to_string_lossy().to_string()),
        ("${launcher_name}", "JusticeLauncher".to_string()),
        ("${launcher_version}", "0.1.0".to_string()),
        ("${classpath}", classpath.clone()),
        ("${library_directory}", libraries_dir.to_string_lossy().to_string()),
        ("${classpath_separator}", sep.to_string()),
        ("${auth_xuid}", "0".to_string()),
        ("${clientid}", "0".to_string()),
        ("${resolution_width}", "854".to_string()),
        ("${resolution_height}", "480".to_string()),
    ];
    // Longest keys first: ${classpath_separator} must not be eaten by ${classpath}.
    rep.sort_by(|a, b| b.0.len().cmp(&a.0.len()));
    let subst = |s: &str| -> String {
        let mut out = s.to_string();
        for (k, v) in &rep {
            out = out.replace(k, v);
        }
        out
    };

    // JVM arguments from both JSONs. We add the classpath ourselves, but keep
    // every other game argument (native folders, module exports, ...).
    let skip_raw = |raw: &str| raw == "-cp" || raw == "-classpath" || raw == "${classpath}";
    let mut jvm_args: Vec<String> = Vec::new();
    let mut has_library_path = false;
    for source in std::iter::once(&parent).chain(child.iter()) {
        if let Some(arr) = source.pointer("/arguments/jvm").and_then(|v| v.as_array()) {
            for a in arr {
                for s in eval_arg(a) {
                    if skip_raw(&s) {
                        continue;
                    }
                    let value = subst(&s);
                    if value.starts_with("-Djava.library.path=") {
                        has_library_path = true;
                    }
                    jvm_args.push(value);
                }
            }
        }
    }
    // Old version JSONs list no JVM arguments; give them the natives folder.
    if !has_library_path {
        jvm_args.push(format!(
            "-Djava.library.path={}",
            natives_dir.to_string_lossy()
        ));
    }
    jvm_args.push("-cp".to_string());
    jvm_args.push(classpath);

    // Game arguments.
    let mut game_args: Vec<String> = Vec::new();
    if let Some(arr) = parent
        .pointer("/arguments/game")
        .and_then(|v| v.as_array())
    {
        for a in arr {
            for s in eval_arg(a) {
                game_args.push(subst(&s));
            }
        }
    }
    if let Some(legacy) = parent["minecraftArguments"].as_str() {
        for s in legacy.split_whitespace() {
            game_args.push(subst(s));
        }
    }

    let mut args = jvm_args;
    args.push(main_class);
    args.extend(game_args);

    Ok((java_program(settings), args, root))
}
