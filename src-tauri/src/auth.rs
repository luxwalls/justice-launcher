//! Accounts: Microsoft (premium), Ely.by (free) and guest (offline).
//!
//! - Microsoft: device-code OAuth on the `consumers` tenant, then the Xbox
//!   Live -> XSTS -> Minecraft services chain. The refresh token renews the
//!   session without a new sign-in.
//! - Ely.by: Yggdrasil-style `/auth/authenticate` on authserver.ely.by. The
//!   game starts with authlib-injector so skins, capes and online servers work.
//! - Guest: username only, offline UUID, no password.
//!
//! Accounts live in `<data dir>/accounts.json`. Passwords are never saved.
//! The file holds session tokens, so on Linux/macOS it gets mode 0600.

use crate::minecraft::{http, offline_uuid};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

/// Public client id for the Microsoft device-code flow (the same one the
/// Prism Launcher project registers for Minecraft sign-in). Change it here if
/// you register your own Azure app.
pub const MS_CLIENT_ID: &str = "c36a9fb6-4f2a-41ff-90bd-ae7cc92031eb";
const MS_SCOPE: &str = "XboxLive.signin offline_access";
const MS_DEVICE_CODE_URL: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode";
const MS_TOKEN_URL: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token";
const XBL_URL: &str = "https://user.auth.xboxlive.com/user/authenticate";
const XSTS_URL: &str = "https://xsts.auth.xboxlive.com/xsts/authorize";
const MC_LOGIN_URL: &str = "https://api.minecraftservices.com/authentication/login_with_xbox";
const MC_PROFILE_URL: &str = "https://api.minecraftservices.com/minecraft/profile";

const ELY_BASE: &str = "https://authserver.ely.by";
/// authlib-injector API root for Ely.by (also accepts the short alias `ely.by`).
pub const ELY_AUTHLIB_URL: &str = "https://authserver.ely.by/api/authlib-injector";
const AUTHLIB_INJECTOR_VERSION: &str = "1.2.8";
const AUTHLIB_INJECTOR_URL: &str = "https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.8/authlib-injector-1.2.8.jar";

/* ------------------------------------------------------------------ */
/* Data types                                                          */
/* ------------------------------------------------------------------ */

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// One saved account. `kind` is "microsoft", "elyby" or "guest".
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub uuid: String,
    #[serde(default)]
    pub access_token: String,
    /// Microsoft refresh token.
    #[serde(default)]
    pub refresh_token: String,
    /// Ely.by launcher token.
    #[serde(default)]
    pub client_token: String,
    #[serde(default)]
    pub xuid: Option<String>,
    /// Minecraft token expiry in ms since epoch (Microsoft only).
    #[serde(default)]
    pub expires_at: u64,
    #[serde(default)]
    pub skin: Option<String>,
    #[serde(default)]
    pub cape: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountStore {
    #[serde(default)]
    pub active_id: Option<String>,
    #[serde(default)]
    pub accounts: Vec<Account>,
}

impl AccountStore {
    pub fn active(&self) -> Option<&Account> {
        let id = self.active_id.as_ref()?;
        self.accounts.iter().find(|a| &a.id == id)
    }

    fn upsert(&mut self, account: Account, make_active: bool) {
        let id = account.id.clone();
        match self.accounts.iter_mut().find(|a| a.id == id) {
            Some(slot) => {
                let old_refresh = slot.refresh_token.clone();
                let old_client = slot.client_token.clone();
                *slot = account;
                if slot.refresh_token.is_empty() {
                    slot.refresh_token = old_refresh;
                }
                if slot.client_token.is_empty() {
                    slot.client_token = old_client;
                }
            }
            None => self.accounts.push(account),
        }
        if make_active {
            self.active_id = Some(id);
        }
    }
}

pub fn load_store(data_dir: &Path) -> AccountStore {
    fs::read_to_string(data_dir.join("accounts.json"))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save_store(data_dir: &Path, store: &AccountStore) {
    let path = data_dir.join("accounts.json");
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(store) {
        let _ = fs::write(&path, text);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
        }
    }
}

fn remember(state: &State<'_, crate::AppState>, account: Account) -> Result<Account, String> {
    let mut store = state
        .accounts
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    store.upsert(account.clone(), true);
    save_store(&state.data_dir, &store);
    Ok(account)
}

fn dash_uuid(raw: &str) -> String {
    let s: String = raw
        .chars()
        .filter(|c| c.is_ascii_hexdigit())
        .collect::<String>()
        .to_lowercase();
    if s.len() != 32 {
        return raw.to_string();
    }
    format!(
        "{}-{}-{}-{}-{}",
        &s[0..8],
        &s[8..12],
        &s[12..16],
        &s[16..20],
        &s[20..32]
    )
}

/* ------------------------------------------------------------------ */
/* Microsoft sign-in (device code)                                     */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub interval: u64,
    pub expires_in: u64,
}

/// Step 1: ask Microsoft for a device code to show in the launcher.
#[tauri::command]
pub async fn microsoft_start_login() -> Result<DeviceCode, String> {
    let client = http()?;
    let res = client
        .post(MS_DEVICE_CODE_URL)
        .form(&[("client_id", MS_CLIENT_ID), ("scope", MS_SCOPE)])
        .send()
        .await
        .map_err(|e| format!("Could not reach Microsoft sign-in: {e}"))?;
    let status = res.status();
    let body = res.text().await.unwrap_or_default();
    let v: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
    if !status.is_success() {
        let msg = v["error_description"]
            .as_str()
            .or_else(|| v["error"].as_str())
            .unwrap_or("Microsoft sign-in is not available now.");
        return Err(format!("Microsoft sign-in failed: {msg}"));
    }
    let device_code = v["device_code"].as_str().unwrap_or("").to_string();
    let user_code = v["user_code"].as_str().unwrap_or("").to_string();
    if device_code.is_empty() || user_code.is_empty() {
        return Err("Microsoft sign-in returned an empty code. Try again.".into());
    }
    Ok(DeviceCode {
        device_code,
        user_code,
        verification_uri: v["verification_uri"]
            .as_str()
            .unwrap_or("https://www.microsoft.com/link")
            .to_string(),
        interval: v["interval"].as_u64().unwrap_or(5).max(1),
        expires_in: v["expires_in"].as_u64().unwrap_or(900),
    })
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PollResult {
    /// "pending", "slow_down" or "done".
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account: Option<Account>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub interval: Option<u64>,
}

/// Step 2: one poll of the token endpoint. The UI calls this on a timer until
/// it gets `done`. On success the account is saved and becomes active.
#[tauri::command]
pub async fn microsoft_poll_login(
    state: State<'_, crate::AppState>,
    device_code: String,
) -> Result<PollResult, String> {
    let client = http()?;
    let res = client
        .post(MS_TOKEN_URL)
        .form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("client_id", MS_CLIENT_ID),
            ("device_code", device_code.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Could not reach Microsoft sign-in: {e}"))?;
    let status = res.status();
    let v: Value = res.json().await.unwrap_or(Value::Null);

    if let Some(token) = v["access_token"].as_str() {
        let refresh = v["refresh_token"].as_str().unwrap_or("").to_string();
        let account = finish_microsoft(&client, token, &refresh).await?;
        let saved = remember(&state, account)?;
        return Ok(PollResult {
            status: "done".into(),
            account: Some(saved),
            interval: None,
        });
    }

    match v["error"].as_str().unwrap_or("") {
        "authorization_pending" => Ok(PollResult {
            status: "pending".into(),
            account: None,
            interval: None,
        }),
        "slow_down" => Ok(PollResult {
            status: "slow_down".into(),
            account: None,
            interval: Some(10),
        }),
        "expired_token" | "bad_verification_code" => {
            Err("The sign-in code expired. Start again.".into())
        }
        "authorization_declined" | "access_declined" | "access_denied" => {
            Err("Microsoft sign-in was declined.".into())
        }
        _ => {
            let desc = v["error_description"].as_str().unwrap_or("");
            if desc.is_empty() {
                Err(format!(
                    "Microsoft sign-in failed (HTTP {status}). Try again."
                ))
            } else {
                Err(format!("Microsoft sign-in failed: {desc}"))
            }
        }
    }
}

fn xbox_error(v: &Value, prefix: &str) -> String {
    let code = v["XErr"].as_i64().unwrap_or(0);
    match code {
        2148916233 => {
            "This Microsoft account has no Xbox profile. Sign in once at xbox.com, then try again."
                .to_string()
        }
        2148916238 => {
            "This is a child account. A parent must add it to a Microsoft family first."
                .to_string()
        }
        2148916227 => "This Xbox account is banned.".to_string(),
        2148916235 => "Xbox Live is not available in this region.".to_string(),
        _ => format!("{prefix} (error {code}). Try again."),
    }
}

/// Xbox Live -> XSTS -> Minecraft login -> profile -> saved Account.
async fn finish_microsoft(
    client: &reqwest::Client,
    ms_token: &str,
    ms_refresh: &str,
) -> Result<Account, String> {
    // 1. Xbox Live
    let xbl_res = client
        .post(XBL_URL)
        .json(&json!({
            "Properties": {
                "AuthMethod": "RPS",
                "SiteName": "user.auth.xboxlive.com",
                "RpsTicket": format!("d={ms_token}"),
            },
            "RelyingParty": "http://auth.xboxlive.com",
            "TokenType": "JWT",
        }))
        .send()
        .await
        .map_err(|e| format!("Could not reach Xbox Live: {e}"))?;
    let xbl_status = xbl_res.status();
    let xbl: Value = xbl_res.json().await.unwrap_or(Value::Null);
    if !xbl_status.is_success() {
        return Err(xbox_error(&xbl, "Xbox Live sign-in failed"));
    }
    let xbl_token = xbl["Token"].as_str().unwrap_or("").to_string();
    let uhs = xbl
        .pointer("/DisplayClaims/xui/0/uhs")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if xbl_token.is_empty() || uhs.is_empty() {
        return Err("Xbox Live returned an unexpected answer. Try again.".into());
    }

    // 2. XSTS (RETAIL sandbox, Minecraft relying party)
    let xsts_res = client
        .post(XSTS_URL)
        .json(&json!({
            "Properties": { "SandboxId": "RETAIL", "UserTokens": [xbl_token] },
            "RelyingParty": "rp://api.minecraftservices.com/",
            "TokenType": "JWT",
        }))
        .send()
        .await
        .map_err(|e| format!("Could not reach Xbox Live: {e}"))?;
    let xsts_status = xsts_res.status();
    let xsts: Value = xsts_res.json().await.unwrap_or(Value::Null);
    if !xsts_status.is_success() {
        return Err(xbox_error(&xsts, "Xbox Live sign-in failed"));
    }
    let xsts_token = xsts["Token"].as_str().unwrap_or("").to_string();
    if xsts_token.is_empty() {
        return Err("Xbox Live returned an unexpected answer. Try again.".into());
    }
    let xid = xsts
        .pointer("/DisplayClaims/xui/0/xid")
        .and_then(|v| v.as_str())
        .map(String::from);

    // 3. Minecraft services
    let mc_res = client
        .post(MC_LOGIN_URL)
        .json(&json!({ "identityToken": format!("XBL3.0 x={uhs};{xsts_token}") }))
        .send()
        .await
        .map_err(|e| format!("Could not reach Minecraft services: {e}"))?;
    let mc_status = mc_res.status();
    let mc: Value = mc_res.json().await.unwrap_or(Value::Null);
    if !mc_status.is_success() {
        if mc_status.as_u16() == 403 {
            return Err("Minecraft services rejected the sign-in (HTTP 403). Try again later.".into());
        }
        return Err(format!(
            "Minecraft login failed (HTTP {mc_status}). Try again."
        ));
    }
    let access = mc["access_token"].as_str().unwrap_or("").to_string();
    if access.is_empty() {
        return Err("Minecraft login returned no session. Try again.".into());
    }
    let expires_in = mc["expires_in"].as_u64().unwrap_or(3600);

    // 4. Profile (also proves that the account owns Java Edition)
    let prof_res = client
        .get(MC_PROFILE_URL)
        .bearer_auth(&access)
        .send()
        .await
        .map_err(|e| format!("Could not reach Minecraft services: {e}"))?;
    if prof_res.status().as_u16() == 404 {
        return Err("This account does not own Minecraft: Java Edition.".into());
    }
    if !prof_res.status().is_success() {
        return Err(format!(
            "Could not read the Minecraft profile (HTTP {}).",
            prof_res.status()
        ));
    }
    let prof: Value = prof_res.json().await.unwrap_or(Value::Null);
    let raw_id = prof["id"].as_str().unwrap_or("");
    let name = prof["name"].as_str().unwrap_or("").to_string();
    if raw_id.is_empty() || name.is_empty() {
        return Err("The Minecraft profile is empty. Try again.".into());
    }
    let uuid = dash_uuid(raw_id);
    let skin = prof["skins"]
        .as_array()
        .and_then(|arr| {
            arr.iter()
                .find(|s| s["state"].as_str() == Some("ACTIVE"))
                .or_else(|| arr.first())
        })
        .and_then(|s| s["url"].as_str())
        .map(String::from);
    let cape = prof["capes"]
        .as_array()
        .and_then(|arr| {
            arr.iter()
                .find(|c| c["state"].as_str() != Some("INACTIVE"))
                .or_else(|| arr.first())
        })
        .and_then(|c| c["url"].as_str())
        .map(String::from);

    Ok(Account {
        id: format!("microsoft:{uuid}"),
        kind: "microsoft".into(),
        name,
        uuid,
        access_token: access,
        refresh_token: ms_refresh.to_string(),
        client_token: String::new(),
        xuid: xid,
        expires_at: now_ms().saturating_add(expires_in.saturating_mul(1000)),
        skin,
        cape,
    })
}

async fn refresh_microsoft(
    client: &reqwest::Client,
    account: &Account,
) -> Result<Account, String> {
    if account.refresh_token.is_empty() {
        return Err("Session expired. Sign in with Microsoft again.".into());
    }
    let res = client
        .post(MS_TOKEN_URL)
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", MS_CLIENT_ID),
            ("refresh_token", account.refresh_token.as_str()),
            ("scope", MS_SCOPE),
        ])
        .send()
        .await
        .map_err(|e| format!("Could not reach Microsoft sign-in: {e}"))?;
    let v: Value = res.json().await.unwrap_or(Value::Null);
    let Some(token) = v["access_token"].as_str() else {
        return Err("Microsoft session expired. Sign in again.".into());
    };
    let new_refresh = v["refresh_token"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| account.refresh_token.clone());
    finish_microsoft(client, token, &new_refresh).await
}

/// Force a fresh Minecraft session for a saved Microsoft account.
#[tauri::command]
pub async fn microsoft_refresh_account(
    state: State<'_, crate::AppState>,
    id: String,
) -> Result<Account, String> {
    let account = {
        let store = state
            .accounts
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        store
            .accounts
            .iter()
            .find(|a| a.id == id)
            .cloned()
            .ok_or_else(|| "Account not found.".to_string())?
    };
    if account.kind != "microsoft" {
        return Err("This account is not a Microsoft account.".into());
    }
    let client = http()?;
    let next = refresh_microsoft(&client, &account).await?;
    remember(&state, next)
}

/* ------------------------------------------------------------------ */
/* Ely.by sign-in (free accounts)                                      */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ElyLoginResult {
    pub needs_two_factor: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account: Option<Account>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

fn ely_message(v: &Value) -> String {
    v["errorMessage"]
        .as_str()
        .or_else(|| v["error"].as_str())
        .unwrap_or("")
        .to_string()
}

fn existing_client_token(state: &State<'_, crate::AppState>) -> String {
    state
        .accounts
        .lock()
        .ok()
        .and_then(|s| {
            s.accounts
                .iter()
                .find(|a| a.kind == "elyby" && !a.client_token.is_empty())
                .map(|a| a.client_token.clone())
        })
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string())
}

/// Sign in with an Ely.by email (or nickname) and password. If the account
/// uses two-factor authentication the first answer has `needsTwoFactor: true`;
/// call again with the same details plus `twoFactor`.
#[tauri::command]
pub async fn elyby_login(
    state: State<'_, crate::AppState>,
    username: String,
    password: String,
    two_factor: Option<String>,
) -> Result<ElyLoginResult, String> {
    let username = username.trim().to_string();
    if username.is_empty() || password.is_empty() {
        return Err("Enter your Ely.by email (or nickname) and password.".into());
    }
    let code = two_factor.unwrap_or_default().trim().to_string();
    let full_password = if code.is_empty() {
        password.clone()
    } else {
        format!("{password}:{code}")
    };
    let client_token = existing_client_token(&state);
    let client = http()?;
    let res = client
        .post(format!("{ELY_BASE}/auth/authenticate"))
        .json(&json!({
            "username": username,
            "password": full_password,
            "clientToken": client_token,
            "agent": { "name": "Minecraft", "version": 1 },
            "requestUser": true,
        }))
        .send()
        .await
        .map_err(|e| format!("Could not reach Ely.by: {e}"))?;
    let status = res.status();
    let v: Value = res.json().await.unwrap_or(Value::Null);

    if !status.is_success() {
        let msg = ely_message(&v);
        let low = msg.to_lowercase();
        if low.contains("two factor") || low.contains("two-factor") || low.contains("2fa") {
            return Ok(ElyLoginResult {
                needs_two_factor: true,
                account: None,
                message: Some(
                    "This account has two-factor authentication. Enter the 6-digit code from your authenticator app."
                        .into(),
                ),
            });
        }
        if low.contains("invalid credentials")
            || low.contains("invalid username")
            || low.contains("invalid email")
        {
            let text = if code.is_empty() {
                "Wrong email/nickname or password."
            } else {
                "Wrong two-factor code or password."
            };
            return Err(format!("{text} Check your Ely.by details and try again."));
        }
        return Err(format!(
            "Ely.by sign-in failed: {}",
            if msg.is_empty() {
                format!("HTTP {status}")
            } else {
                msg
            }
        ));
    }

    let access = v["accessToken"].as_str().unwrap_or("").to_string();
    let raw_id = v
        .pointer("/selectedProfile/id")
        .and_then(|x| x.as_str())
        .or_else(|| v.pointer("/availableProfiles/0/id").and_then(|x| x.as_str()))
        .unwrap_or("")
        .to_string();
    let name = v
        .pointer("/selectedProfile/name")
        .and_then(|x| x.as_str())
        .or_else(|| {
            v.pointer("/availableProfiles/0/name")
                .and_then(|x| x.as_str())
        })
        .unwrap_or("")
        .to_string();
    if access.is_empty() || raw_id.is_empty() || name.is_empty() {
        return Err("Ely.by returned an unexpected answer. Try again.".into());
    }
    let uuid = dash_uuid(&raw_id);
    let account = Account {
        id: format!("elyby:{uuid}"),
        kind: "elyby".into(),
        name,
        uuid,
        access_token: access,
        refresh_token: String::new(),
        client_token: v["clientToken"]
            .as_str()
            .unwrap_or(client_token.as_str())
            .to_string(),
        xuid: None,
        expires_at: 0,
        skin: None,
        cape: None,
    };
    let saved = remember(&state, account)?;
    Ok(ElyLoginResult {
        needs_two_factor: false,
        account: Some(saved),
        message: None,
    })
}

async fn refresh_ely(client: &reqwest::Client, account: &Account) -> Result<Account, String> {
    let res = client
        .post(format!("{ELY_BASE}/auth/refresh"))
        .json(&json!({
            "accessToken": account.access_token,
            "clientToken": account.client_token,
            "requestUser": true,
        }))
        .send()
        .await
        .map_err(|e| format!("Could not reach Ely.by: {e}"))?;
    let v: Value = res.json().await.unwrap_or(Value::Null);
    let Some(token) = v["accessToken"].as_str() else {
        return Err("Ely.by session expired. Sign in with Ely.by again.".into());
    };
    let mut next = account.clone();
    next.access_token = token.to_string();
    if let Some(name) = v.pointer("/selectedProfile/name").and_then(|x| x.as_str()) {
        next.name = name.to_string();
    }
    Ok(next)
}

async fn ely_token_valid(client: &reqwest::Client, token: &str) -> bool {
    match client
        .post(format!("{ELY_BASE}/auth/validate"))
        .json(&json!({ "accessToken": token }))
        .send()
        .await
    {
        Ok(res) => res.status().is_success(),
        // Network trouble: keep the current token and let the game try.
        Err(_) => true,
    }
}

/// Force a fresh Ely.by session (refresh the saved access token).
#[tauri::command]
pub async fn elyby_refresh_account(
    state: State<'_, crate::AppState>,
    id: String,
) -> Result<Account, String> {
    let account = {
        let store = state
            .accounts
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        store
            .accounts
            .iter()
            .find(|a| a.id == id)
            .cloned()
            .ok_or_else(|| "Account not found.".to_string())?
    };
    if account.kind != "elyby" {
        return Err("This account is not an Ely.by account.".into());
    }
    let client = http()?;
    let next = refresh_ely(&client, &account).await?;
    remember(&state, next)
}

/* ------------------------------------------------------------------ */
/* Guest account (username only)                                       */
/* ------------------------------------------------------------------ */

#[tauri::command]
pub fn guest_login(state: State<'_, crate::AppState>, username: String) -> Result<Account, String> {
    let name = username.trim().to_string();
    if !(3..=16).contains(&name.len()) {
        return Err("Use 3 to 16 characters for the guest name.".into());
    }
    if !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("Use only letters, numbers and _ for the guest name.".into());
    }
    let uuid = offline_uuid(&name);
    let account = Account {
        id: format!("guest:{uuid}"),
        kind: "guest".into(),
        name,
        uuid,
        access_token: String::new(),
        refresh_token: String::new(),
        client_token: String::new(),
        xuid: None,
        expires_at: 0,
        skin: None,
        cape: None,
    };
    remember(&state, account)
}

/* ------------------------------------------------------------------ */
/* Account list commands                                               */
/* ------------------------------------------------------------------ */

#[tauri::command]
pub fn get_accounts(state: State<'_, crate::AppState>) -> Result<AccountStore, String> {
    let store = state
        .accounts
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    Ok(store.clone())
}

#[tauri::command]
pub fn set_active_account(
    state: State<'_, crate::AppState>,
    id: String,
) -> Result<AccountStore, String> {
    let mut store = state
        .accounts
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    if !store.accounts.iter().any(|a| a.id == id) {
        return Err("Account not found.".to_string());
    }
    store.active_id = Some(id);
    save_store(&state.data_dir, &store);
    Ok(store.clone())
}

#[tauri::command]
pub fn remove_account(state: State<'_, crate::AppState>, id: String) -> Result<AccountStore, String> {
    let mut store = state
        .accounts
        .lock()
        .map_err(|_| "State lock failed".to_string())?;
    // Best effort: tell Ely.by to drop this session token.
    if let Some(acc) = store.accounts.iter().find(|a| a.id == id) {
        if acc.kind == "elyby" && !acc.access_token.is_empty() {
            let token = acc.access_token.clone();
            let client_token = acc.client_token.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(client) = http() {
                    let _ = client
                        .post(format!("{ELY_BASE}/auth/invalidate"))
                        .json(&json!({ "accessToken": token, "clientToken": client_token }))
                        .send()
                        .await;
                }
            });
        }
    }
    store.accounts.retain(|a| a.id != id);
    if store.active_id.as_deref() == Some(id.as_str()) {
        store.active_id = store.accounts.first().map(|a| a.id.clone());
    }
    save_store(&state.data_dir, &store);
    Ok(store.clone())
}

/* ------------------------------------------------------------------ */
/* Launch helpers                                                      */
/* ------------------------------------------------------------------ */

/// Renew the session when it is missing or old. Returns an error that the UI
/// can show, instead of starting the game with a dead token.
pub async fn ensure_fresh(account: &mut Account) -> Result<(), String> {
    let client = http()?;
    match account.kind.as_str() {
        "microsoft" => {
            if account.access_token.is_empty() || account.expires_at <= now_ms() + 120_000 {
                let next = refresh_microsoft(&client, account).await?;
                *account = next;
            }
        }
        "elyby" => {
            if account.access_token.is_empty()
                || !ely_token_valid(&client, &account.access_token).await
            {
                let next = refresh_ely(&client, account).await?;
                *account = next;
            }
        }
        _ => {}
    }
    Ok(())
}

/// Download authlib-injector once. The game needs it for Ely.by sessions,
/// skins and online servers.
pub async fn ensure_injector(data_dir: &Path) -> Result<PathBuf, String> {
    let dir = data_dir.join("meta");
    let path = dir.join(format!("authlib-injector-{AUTHLIB_INJECTOR_VERSION}.jar"));
    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() > 50_000 {
            return Ok(path);
        }
    }
    let _ = fs::create_dir_all(&dir);
    let client = http()?;
    let res = client
        .get(AUTHLIB_INJECTOR_URL)
        .send()
        .await
        .map_err(|e| format!("Could not download authlib-injector (needed for Ely.by): {e}"))?;
    if !res.status().is_success() {
        return Err(format!(
            "Could not download authlib-injector (HTTP {}). Check your internet and try again.",
            res.status()
        ));
    }
    let bytes = res
        .bytes()
        .await
        .map_err(|e| format!("Could not download authlib-injector: {e}"))?;
    if bytes.len() < 50_000 || &bytes[..2] != b"PK" {
        return Err("The authlib-injector download was not valid. Try again.".into());
    }
    let tmp = path.with_extension("jar.part");
    fs::write(&tmp, &bytes).map_err(|e| format!("Could not save authlib-injector: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Could not save authlib-injector: {e}"))?;
    Ok(path)
}
