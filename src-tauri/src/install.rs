//! Install pipeline.
//!
//! Resolves the version JSON, then downloads the client, libraries, natives,
//! assets and loader files with the robust parallel downloader in
//! `download.rs`. Reports progress to a callback or the UI event bus, and
//! stops early when the cancel flag is set.

use crate::download::{fetch_sha1, Downloader, FileItem, CANCELLED};
use crate::minecraft::*;
use crate::{emit_stage, Instance};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use tauri::AppHandle;

/// Build the download item for a library artifact, when it has one.
pub fn library_item(lib: &Value, libraries_dir: &Path) -> Option<FileItem> {
    let artifact = lib.pointer("/downloads/artifact");
    let rel = match artifact.and_then(|a| a["path"].as_str()) {
        Some(p) => p.to_string(),
        None => match lib["name"].as_str() {
            Some(n) => maven_path(n),
            None => return None,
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
    if url.ends_with('/') {
        return None;
    }
    let sha1 = artifact
        .and_then(|a| a["sha1"].as_str())
        .map(String::from)
        .or_else(|| lib["sha1"].as_str().map(String::from));
    let size = artifact
        .and_then(|a| a["size"].as_u64())
        .or_else(|| lib["size"].as_u64());
    Some(FileItem::new(url, libraries_dir.join(rel)).with_sha1(sha1).with_size(size))
}

/// Old-style version JSONs ship native libraries as classifiers.
pub fn native_items(lib: &Value, libraries_dir: &Path) -> Vec<FileItem> {
    let Some(key) = lib
        .pointer(&format!("/natives/{}", current_os()))
        .and_then(|v| v.as_str())
    else {
        return Vec::new();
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
        return Vec::new();
    };
    let (Some(rel), Some(url)) = (
        classifier["path"].as_str(),
        classifier["url"].as_str(),
    ) else {
        return Vec::new();
    };
    vec![FileItem::new(url, libraries_dir.join(rel))
        .with_sha1(classifier["sha1"].as_str().map(String::from))
        .with_size(classifier["size"].as_u64())]
}

pub async fn install(
    app: &AppHandle,
    instances_root: &Path,
    inst: &Instance,
    java_path: &str,
    threads: u32,
    cancel: Arc<AtomicBool>,
) -> Result<(), String> {
    let id = inst.id.clone();
    install_with_progress(instances_root, inst, java_path, threads, cancel, |label, detail, progress| {
        emit_stage(app, &id, label, detail, progress)
    })
    .await
}

/// Installs an instance and reports progress to a callback instead of the UI event bus.
pub async fn install_with_progress<F>(
    instances_root: &Path,
    inst: &Instance,
    java_path: &str,
    threads: u32,
    cancel: Arc<AtomicBool>,
    mut progress: F,
) -> Result<(), String>
where
    F: FnMut(&str, &str, f64) + Send,
{
    let mc = inst.mc_version.as_str();
    let root = instances_root.join(&inst.id);
    let meta = http()?;
    let dl = Downloader::new(cancel.clone(), threads)?;

    let versions_dir = root.join("versions");
    let libraries_dir = root.join("libraries");
    let assets_dir = root.join("assets");
    let natives_dir = root.join("natives");
    tokio::fs::create_dir_all(&natives_dir)
        .await
        .map_err(|e| format!("Cannot create the instance folder: {e}"))?;

    // 1. Resolve the version in the Mojang manifest.
    progress("Resolve version", mc, 3.0);
    let manifest = get_json(&meta, MANIFEST_URL).await?;
    let version_url = manifest["versions"]
        .as_array()
        .and_then(|arr| arr.iter().find(|v| v["id"].as_str() == Some(mc)))
        .and_then(|v| v["url"].as_str())
        .map(String::from)
        .ok_or_else(|| format!("Minecraft {mc} is not in the Mojang manifest"))?;
    let vjson = get_json(&meta, &version_url).await?;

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
    dl.check()?;
    progress("Download client", &format!("{mc}.jar"), 8.0);
    if let Some(c) = vjson.pointer("/downloads/client") {
        if let Some(url) = c["url"].as_str() {
            dl.file(
                url,
                &mc_dir.join(format!("{mc}.jar")),
                c["sha1"].as_str(),
                c["size"].as_u64(),
            )
            .await?;
        }
    }

    // 3. Libraries (+ natives for old versions).
    dl.check()?;
    let libs = vjson["libraries"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut lib_items: Vec<FileItem> = Vec::new();
    let mut native_jars: Vec<PathBuf> = Vec::new();
    for lib in &libs {
        if !lib_allowed(lib) {
            continue;
        }
        if let Some(it) = library_item(lib, &libraries_dir) {
            lib_items.push(it);
        }
        for it in native_items(lib, &libraries_dir) {
            native_jars.push(it.dest.clone());
            lib_items.push(it);
        }
    }
    progress(
        "Download libraries",
        &format!("0 / {} files", lib_items.len()),
        12.0,
    );
    dl.many(lib_items, dl.threads, |done, total| {
        let p = 12.0 + 46.0 * (done as f64 / total.max(1) as f64);
        progress(
            "Download libraries",
            &format!("{done} / {total} files"),
            p,
        );
    })
    .await?;

    dl.check()?;
    for jar in &native_jars {
        if jar.exists() {
            extract_natives(jar, &natives_dir)?;
        }
    }

    // 4. Assets.
    dl.check()?;
    progress("Download assets", "asset index", 59.0);
    if let Some(ai_url) = vjson.pointer("/assetIndex/url").and_then(|v| v.as_str()) {
        let ai = get_json(&meta, ai_url).await?;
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

        let objects_dir = assets_dir.join("objects");
        let mut items: Vec<FileItem> = Vec::new();
        if let Some(map) = ai["objects"].as_object() {
            for obj in map.values() {
                let Some(hash) = obj["hash"].as_str() else {
                    continue;
                };
                if hash.len() < 2 {
                    continue;
                }
                let (dir, _) = hash.split_at(2);
                items.push(
                    FileItem::new(
                        format!("{RESOURCES_URL}/{dir}/{hash}"),
                        objects_dir.join(dir).join(hash),
                    )
                    .with_sha1(Some(hash.to_string()))
                    .with_size(obj["size"].as_u64()),
                );
            }
        }
        let concurrency = dl.threads.saturating_mul(2).clamp(8, 48);
        progress(
            "Download assets",
            &format!("0 / {} files", items.len()),
            60.0,
        );
        dl.many(items, concurrency, |done, total| {
            let p = 60.0 + 27.0 * (done as f64 / total.max(1) as f64);
            progress(
                "Download assets",
                &format!("{done} / {total} files"),
                p,
            );
        })
        .await?;
    }

    // 5. Mod loader.
    dl.check()?;
    match inst.loader.as_str() {
        "fabric" => {
            let lv = inst
                .loader_version
                .clone()
                .ok_or_else(|| "This instance has no Fabric version".to_string())?;
            progress("Install Fabric", &format!("Fabric {lv}"), 90.0);
            let url = format!("{FABRIC_META}/{mc}/{lv}/profile/json");
            let pj = get_json(&meta, &url).await?;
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

            let flibs: Vec<FileItem> = pj["libraries"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .iter()
                .filter(|l| lib_allowed(l))
                .filter_map(|l| library_item(l, &libraries_dir))
                .collect();
            progress(
                "Install Fabric",
                &format!("0 / {} libraries", flibs.len()),
                91.0,
            );
            dl.many(flibs, dl.threads, |done, total| {
                let p = 91.0 + 6.0 * (done as f64 / total.max(1) as f64);
                progress(
                    "Install Fabric",
                    &format!("{done} / {total} libraries"),
                    p,
                );
            })
            .await?;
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
            let sha1 = fetch_sha1(&meta, &url).await;
            dl.file(&url, &installer, sha1.as_deref(), None).await?;

            // Forge and NeoForge installers refuse to run without this file.
            let profiles = root.join("launcher_profiles.json");
            if !profiles.exists() {
                tokio::fs::write(&profiles, r#"{"profiles":{},"selectedProfile":""}"#)
                    .await
                    .map_err(|e| e.to_string())?;
            }

            dl.check()?;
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

    dl.check()?;
    progress("Finalize", "verifying files", 99.0);
    Ok(())
}

/// Marker so callers can tell a cancel apart from a real failure.
pub fn is_cancelled(err: &str) -> bool {
    err == CANCELLED
}
