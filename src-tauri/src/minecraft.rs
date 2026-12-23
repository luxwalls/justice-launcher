//! Minecraft metadata helpers + launch command builder.
//!
//! The install pipeline lives in `install.rs`. This file keeps the parts
//! that are shared by install and launch: URLs, version rules, Java lookup,
//! library paths, native extraction and the Java command line.
//!
//! Uses the official Mojang version manifest and public loader endpoints:
//!   - Vanilla:  piston-meta.mojang.com (manifest, version JSON, client, libraries, assets)
//!   - Fabric:   meta.fabricmc.net loader profile + maven.fabricmc.net libraries
//!   - Forge:    maven.minecraftforge.net installer (run with Java)
//!   - NeoForge: maven.neoforged.net installer (run with Java)

use crate::auth::Account;
use crate::{Instance, Profile, Settings};
use serde_json::Value;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
pub const RESOURCES_URL: &str = "https://resources.download.minecraft.net";
pub const DEFAULT_LIBRARY_URL: &str = "https://libraries.minecraft.net/";
pub const FABRIC_META: &str = "https://meta.fabricmc.net/v2/versions/loader";
pub const FORGE_MAVEN: &str = "https://maven.minecraftforge.net/net/minecraftforge/forge";
pub const NEOFORGE_MAVEN: &str = "https://maven.neoforged.net/releases/net/neoforged/neoforge";

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

/// Client for small metadata files (manifests, version JSONs).
pub fn http() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(crate::download::USER_AGENT)
        .connect_timeout(Duration::from_secs(20))
        .pool_max_idle_per_host(8)
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))
}

/// GET a JSON document, with a few quick retries for flaky connections.
pub async fn get_json(client: &reqwest::Client, url: &str) -> Result<Value, String> {
    let mut last = String::from("Network error");
    for attempt in 0..5u32 {
        match client.get(url).send().await {
            Ok(res) if res.status().is_success() => {
                return res
                    .json::<Value>()
                    .await
                    .map_err(|e| format!("Bad JSON from {url}: {e}"));
            }
            Ok(res) => last = format!("{url} returned HTTP {}", res.status()),
            Err(e) => last = format!("Network error for {url}: {e}"),
        }
        tokio::time::sleep(Duration::from_millis(400 * (attempt as u64 + 1))).await;
    }
    Err(last)
}

pub fn current_os() -> &'static str {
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

pub fn read_version_json(root: &Path, id: &str) -> Result<Value, String> {
    let path = root.join("versions").join(id).join(format!("{id}.json"));
    let text = fs::read_to_string(&path)
        .map_err(|e| format!("Missing version file {}: {e}", path.display()))?;
    serde_json::from_str(&text).map_err(|e| format!("Bad version JSON {}: {e}", path.display()))
}

pub fn find_installed_version(root: &Path, prefix: &str) -> Option<String> {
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
pub fn resolve_java(java_path: &str) -> String {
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

/// Unzip native libraries (old-style version JSONs) into the natives folder.
pub fn extract_natives(jar_path: &Path, natives_dir: &Path) -> Result<(), String> {
    let file =
        fs::File::open(jar_path).map_err(|e| format!("Cannot open {}: {e}", jar_path.display()))?;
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

pub fn offline_uuid(name: &str) -> String {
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
///
/// `account` is the signed-in account (Microsoft, Ely.by or guest). When it is
/// `None` the launcher falls back to an offline profile with the saved name.
/// `injector_jar` adds authlib-injector for Ely.by sessions.
pub fn prepare_launch(
    instances_root: &Path,
    inst: &Instance,
    settings: &Settings,
    profile: &Profile,
    account: Option<&Account>,
    injector_jar: Option<&Path>,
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

    // Player identity: the active account wins; otherwise offline profile.
    let (player_name, uuid, token, user_type, xuid) = match account {
        Some(acc) if !acc.name.is_empty() => {
            let kind = match acc.kind.as_str() {
                "microsoft" => "msa",
                "elyby" => "mojang",
                _ => "legacy",
            };
            let token = if acc.access_token.is_empty() {
                "0".to_string()
            } else {
                acc.access_token.clone()
            };
            let uuid = if acc.uuid.is_empty() {
                offline_uuid(&acc.name)
            } else {
                acc.uuid.clone()
            };
            let xuid = acc.xuid.clone().unwrap_or_else(|| "0".to_string());
            (acc.name.clone(), uuid, token, kind.to_string(), xuid)
        }
        _ => (
            profile.name.clone(),
            offline_uuid(&profile.name),
            "0".to_string(),
            "legacy".to_string(),
            "0".to_string(),
        ),
    };

    let mut rep: Vec<(&str, String)> = vec![
        ("${auth_player_name}", player_name),
        ("${auth_uuid}", uuid),
        ("${auth_access_token}", token.clone()),
        ("${auth_session}", token),
        ("${version_name}", mc.to_string()),
        ("${game_directory}", root.to_string_lossy().to_string()),
        ("${assets_root}", assets_dir.to_string_lossy().to_string()),
        ("${game_assets}", assets_dir.to_string_lossy().to_string()),
        ("${assets_index_name}", assets_index_name),
        ("${version_type}", version_type),
        ("${user_type}", user_type),
        ("${natives_directory}", natives_dir.to_string_lossy().to_string()),
        ("${launcher_name}", "JusticeLauncher".to_string()),
        ("${launcher_version}", "0.1.0".to_string()),
        ("${classpath}", classpath.clone()),
        ("${library_directory}", libraries_dir.to_string_lossy().to_string()),
        ("${classpath_separator}", sep.to_string()),
        ("${auth_xuid}", xuid),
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
    // authlib-injector: makes the game talk to Ely.by for auth, skins and capes.
    if let Some(jar) = injector_jar {
        jvm_args.insert(
            0,
            format!("-javaagent:{}={}", jar.to_string_lossy(), crate::auth::ELY_AUTHLIB_URL),
        );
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
