//! Robust, resumable, parallel file downloader.
//!
//! Fixes the "network error" install failures:
//!  - streams to a `.part` file and resumes with HTTP Range after a drop
//!  - retries with backoff, so one lost connection does not kill an install
//!  - checks SHA-1 / size so damaged or half-written files are replaced
//!  - runs many file downloads at once and splits big files across several
//!    connections (uses more of the connection speed)
//!  - stops promptly when the cancel flag is set

use futures::stream::{self, StreamExt};
use reqwest::header::{CONTENT_RANGE, RANGE};
use reqwest::StatusCode;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::AsyncWriteExt;
use tokio::time::timeout;

/// Error text used for a user-requested stop. Callers compare with `==`.
pub const CANCELLED: &str = "__cancelled__";
pub const USER_AGENT: &str = "JusticeLauncher/0.1.0";

const MAX_ATTEMPTS: u32 = 8;
const STALL: Duration = Duration::from_secs(45);
const MULTI_PART_MIN: u64 = 6 * 1024 * 1024;
const MULTI_PART_MAX: u64 = 256 * 1024 * 1024;
const NO_RANGE: &str = "__no_range__";

#[derive(Clone, Debug)]
pub struct FileItem {
    pub url: String,
    pub dest: PathBuf,
    pub sha1: Option<String>,
    pub size: Option<u64>,
}

impl FileItem {
    pub fn new(url: impl Into<String>, dest: PathBuf) -> Self {
        Self {
            url: url.into(),
            dest,
            sha1: None,
            size: None,
        }
    }

    pub fn with_sha1(mut self, sha1: Option<String>) -> Self {
        self.sha1 = sha1.filter(|s| !s.is_empty());
        self
    }

    pub fn with_size(mut self, size: Option<u64>) -> Self {
        self.size = size.filter(|s| *s > 0);
        self
    }
}

pub struct Downloader {
    pub client: reqwest::Client,
    pub cancel: Arc<AtomicBool>,
    /// Parallel file downloads.
    pub threads: usize,
    /// Connections used for one large file.
    pub parts: usize,
}

impl Downloader {
    pub fn new(cancel: Arc<AtomicBool>, threads: u32) -> Result<Self, String> {
        let threads = threads.clamp(2, 64) as usize;
        let parts = (threads / 4).clamp(1, 8);
        let client = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .pool_max_idle_per_host(64)
            .pool_idle_timeout(Duration::from_secs(90))
            .tcp_nodelay(true)
            .tcp_keepalive(Duration::from_secs(30))
            .http2_keep_alive_interval(Duration::from_secs(20))
            .http2_keep_alive_while_idle(true)
            .connect_timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| format!("HTTP client error: {e}"))?;
        Ok(Self {
            client,
            cancel,
            threads,
            parts,
        })
    }

    pub fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    pub fn check(&self) -> Result<(), String> {
        if self.cancelled() {
            Err(CANCELLED.to_string())
        } else {
            Ok(())
        }
    }

    /// Pause between retries. Wakes early when the user cancels.
    async fn backoff(&self, attempt: u32) {
        let base = 350u64
            .saturating_mul(1u64 << attempt.min(5))
            .min(6000);
        let jitter = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| (d.subsec_nanos() as u64) % 300)
            .unwrap_or(0);
        let mut left = base + jitter;
        while left > 0 {
            if self.cancelled() {
                return;
            }
            let step = left.min(100);
            tokio::time::sleep(Duration::from_millis(step)).await;
            left -= step;
        }
    }

    /// Download `url` to `dest`. Safe to call again after a crash or cancel:
    /// a valid file is kept, a partial `.part` file is resumed.
    pub async fn file(
        &self,
        url: &str,
        dest: &Path,
        sha1: Option<&str>,
        size: Option<u64>,
    ) -> Result<(), String> {
        self.check()?;
        if let Some(parent) = dest.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| format!("Cannot create {}: {e}", parent.display()))?;
        }

        // Keep an existing file only when it is complete and intact.
        if let Ok(meta) = tokio::fs::metadata(dest).await {
            if meta.is_file() && meta.len() > 0 {
                let len = meta.len();
                let size_ok = match size {
                    Some(s) if s > 0 => s == len,
                    _ => true,
                };
                if size_ok {
                    match sha1 {
                        Some(want) if !want.is_empty() => {
                            let ok = sha1_of(dest)
                                .await
                                .map(|got| got.eq_ignore_ascii_case(want))
                                .unwrap_or(false);
                            if ok {
                                return Ok(());
                            }
                            let _ = tokio::fs::remove_file(dest).await;
                            cleanup_parts(dest).await;
                        }
                        _ => return Ok(()),
                    }
                } else {
                    let _ = tokio::fs::remove_file(dest).await;
                }
            }
        }

        let mut last_err = String::from("Download failed");
        // Two passes: the second one starts from scratch after a checksum error.
        for _pass in 0..2 {
            self.check()?;
            let result = match size {
                Some(total)
                    if total >= MULTI_PART_MIN
                        && total <= MULTI_PART_MAX
                        && self.parts > 1 =>
                {
                    match self.multi_part(url, dest, sha1, total).await {
                        Ok(()) => Ok(()),
                        Err(e) if e == CANCELLED => return Err(e),
                        Err(e) if e == NO_RANGE => self.single(url, dest, sha1, size).await,
                        Err(_) => self.single(url, dest, sha1, size).await,
                    }
                }
                _ => self.single(url, dest, sha1, size).await,
            };
            match result {
                Ok(()) => return Ok(()),
                Err(e) if e == CANCELLED => return Err(e),
                Err(e) => last_err = e,
            }
        }
        Err(last_err)
    }

    /// Download many files in parallel. Returns the first real error, or
    /// `CANCELLED` if the user stopped the job.
    pub async fn many<F>(
        &self,
        items: Vec<FileItem>,
        concurrency: usize,
        on_done: F,
    ) -> Result<(), String>
    where
        F: FnMut(usize, usize) + Send,
    {
        self.check()?;
        let total = items.len();
        if total == 0 {
            return Ok(());
        }
        let done = Arc::new(AtomicUsize::new(0));
        let cb = Arc::new(Mutex::new(on_done));
        let conc = concurrency.clamp(1, 64);
        let results = stream::iter(items.into_iter().map(|it| {
            let done = done.clone();
            let cb = cb.clone();
            async move {
                let r = self
                    .file(&it.url, &it.dest, it.sha1.as_deref(), it.size)
                    .await;
                if r.is_ok() {
                    let n = done.fetch_add(1, Ordering::Relaxed) + 1;
                    if let Ok(mut f) = cb.lock() {
                        f(n, total);
                    }
                }
                r
            }
        }))
        .buffer_unordered(conc)
        .collect::<Vec<Result<(), String>>>()
        .await;

        let mut first_err: Option<String> = None;
        for r in results {
            if let Err(e) = r {
                if e == CANCELLED {
                    return Err(e);
                }
                if first_err.is_none() {
                    first_err = Some(e);
                }
            }
        }
        match first_err {
            Some(e) => Err(e),
            None => Ok(()),
        }
    }

    /* ------------------------- single connection ------------------------- */

    async fn single(
        &self,
        url: &str,
        dest: &Path,
        sha1: Option<&str>,
        size: Option<u64>,
    ) -> Result<(), String> {
        let part = with_suffix(dest, ".part");
        let mut attempt: u32 = 0;
        loop {
            self.check()?;
            let have = tokio::fs::metadata(&part)
                .await
                .map(|m| m.len())
                .unwrap_or(0);
            if let Some(total) = size {
                if total > 0 && have > total {
                    let _ = tokio::fs::remove_file(&part).await;
                    continue;
                }
                if total > 0 && have == total {
                    break;
                }
            }

            let mut req = self.client.get(url);
            if have > 0 {
                req = req.header(RANGE, format!("bytes={have}-"));
            }
            let res = match timeout(STALL, req.send()).await {
                Ok(Ok(r)) => r,
                Ok(Err(e)) => {
                    attempt += 1;
                    if attempt >= MAX_ATTEMPTS {
                        return Err(format!("Network error for {url}: {e}"));
                    }
                    self.backoff(attempt).await;
                    continue;
                }
                Err(_) => {
                    attempt += 1;
                    if attempt >= MAX_ATTEMPTS {
                        return Err(format!("Connection timeout for {url}"));
                    }
                    self.backoff(attempt).await;
                    continue;
                }
            };

            let status = res.status();
            if status == StatusCode::RANGE_NOT_SATISFIABLE {
                // The part file is already at (or past) the end.
                break;
            }
            if !status.is_success() {
                attempt += 1;
                if attempt >= MAX_ATTEMPTS {
                    return Err(format!("{url} returned HTTP {status}"));
                }
                self.backoff(attempt).await;
                continue;
            }

            let append = have > 0 && status == StatusCode::PARTIAL_CONTENT;
            let mut file = if append {
                tokio::fs::OpenOptions::new()
                    .append(true)
                    .open(&part)
                    .await
                    .map_err(|e| format!("Cannot write {}: {e}", part.display()))?
            } else {
                tokio::fs::File::create(&part)
                    .await
                    .map_err(|e| format!("Cannot write {}: {e}", part.display()))?
            };

            let mut res = res;
            let mut failed: Option<String> = None;
            loop {
                if self.cancelled() {
                    let _ = file.flush().await;
                    return Err(CANCELLED.to_string());
                }
                match timeout(STALL, res.chunk()).await {
                    Ok(Ok(Some(chunk))) => {
                        file.write_all(&chunk)
                            .await
                            .map_err(|e| format!("Cannot write {}: {e}", part.display()))?;
                    }
                    Ok(Ok(None)) => break,
                    Ok(Err(e)) => {
                        failed = Some(e.to_string());
                        break;
                    }
                    Err(_) => {
                        failed = Some("connection stalled".to_string());
                        break;
                    }
                }
            }
            let _ = file.flush().await;
            drop(file);

            if let Some(msg) = failed {
                attempt += 1;
                if attempt >= MAX_ATTEMPTS {
                    return Err(format!("Download failed for {url}: {msg}"));
                }
                self.backoff(attempt).await;
                continue;
            }

            let have = tokio::fs::metadata(&part)
                .await
                .map(|m| m.len())
                .unwrap_or(0);
            if let Some(total) = size {
                if total > 0 && have < total {
                    attempt += 1;
                    if attempt >= MAX_ATTEMPTS {
                        return Err(format!("Incomplete download for {url}"));
                    }
                    self.backoff(attempt).await;
                    continue;
                }
            }
            break;
        }
        finalize(&part, dest, sha1, size).await
    }

    /* ------------------------- several connections ---------------------- */

    async fn multi_part(
        &self,
        url: &str,
        dest: &Path,
        sha1: Option<&str>,
        size: u64,
    ) -> Result<(), String> {
        // Small probe: does the server support byte ranges?
        let probe = match timeout(
            STALL,
            self.client.get(url).header(RANGE, "bytes=0-0").send(),
        )
        .await
        {
            Ok(Ok(r)) => r,
            _ => return Err(NO_RANGE.to_string()),
        };
        if probe.status() != StatusCode::PARTIAL_CONTENT {
            return Err(NO_RANGE.to_string());
        }
        let total = probe
            .headers()
            .get(CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.rsplit('/').next())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(size);
        if total < MULTI_PART_MIN {
            return Err(NO_RANGE.to_string());
        }
        let by_size = (total / (1024 * 1024)).max(1) as usize;
        let count = self.parts.min(by_size).max(1);
        if count < 2 {
            return Err(NO_RANGE.to_string());
        }
        let chunk = total.div_ceil(count as u64);
        let mut futs = Vec::new();
        for i in 0..count as u64 {
            let start = i * chunk;
            if start >= total {
                break;
            }
            let end = (((i + 1) * chunk).saturating_sub(1)).min(total - 1);
            let part = with_suffix(dest, &format!(".part{i}"));
            futs.push(self.fetch_range(url, part, start, end));
        }
        for r in futures::future::join_all(futs).await {
            r?;
        }

        // Join the parts into one file.
        self.check()?;
        let stitch = with_suffix(dest, ".part");
        let mut out = tokio::fs::File::create(&stitch)
            .await
            .map_err(|e| format!("Cannot write {}: {e}", stitch.display()))?;
        for i in 0..count as u64 {
            let part = with_suffix(dest, &format!(".part{i}"));
            let mut data = tokio::fs::read(&part)
                .await
                .map_err(|e| format!("Cannot read {}: {e}", part.display()))?;
            if data.len() as u64 > chunk {
                data.truncate(chunk as usize);
            }
            out.write_all(&data)
                .await
                .map_err(|e| format!("Cannot write {}: {e}", stitch.display()))?;
            let _ = tokio::fs::remove_file(&part).await;
        }
        let _ = out.flush().await;
        drop(out);
        finalize(&stitch, dest, sha1, Some(total)).await
    }

    async fn fetch_range(
        &self,
        url: &str,
        part: PathBuf,
        start: u64,
        end: u64,
    ) -> Result<(), String> {
        let part = part.as_path();
        let want = end - start + 1;
        let mut attempt: u32 = 0;
        loop {
            self.check()?;
            let have = tokio::fs::metadata(part)
                .await
                .map(|m| m.len())
                .unwrap_or(0);
            if have == want {
                return Ok(());
            }
            if have > want {
                let _ = tokio::fs::remove_file(part).await;
            }
            let have = have.min(want);
            let range = format!("bytes={}-{}", start + have, end);
            let res = match timeout(
                STALL,
                self.client.get(url).header(RANGE, range).send(),
            )
            .await
            {
                Ok(Ok(r)) => r,
                Ok(Err(e)) => {
                    attempt += 1;
                    if attempt >= MAX_ATTEMPTS {
                        return Err(format!("Network error for {url}: {e}"));
                    }
                    self.backoff(attempt).await;
                    continue;
                }
                Err(_) => {
                    attempt += 1;
                    if attempt >= MAX_ATTEMPTS {
                        return Err(format!("Connection timeout for {url}"));
                    }
                    self.backoff(attempt).await;
                    continue;
                }
            };
            if res.status() != StatusCode::PARTIAL_CONTENT {
                attempt += 1;
                if attempt >= MAX_ATTEMPTS {
                    return Err(format!("{url} returned HTTP {}", res.status()));
                }
                self.backoff(attempt).await;
                continue;
            }
            let mut file = if have > 0 {
                tokio::fs::OpenOptions::new()
                    .append(true)
                    .open(part)
                    .await
                    .map_err(|e| format!("Cannot write {}: {e}", part.display()))?
            } else {
                tokio::fs::File::create(part)
                    .await
                    .map_err(|e| format!("Cannot write {}: {e}", part.display()))?
            };
            let mut res = res;
            let mut failed: Option<String> = None;
            loop {
                if self.cancelled() {
                    let _ = file.flush().await;
                    return Err(CANCELLED.to_string());
                }
                match timeout(STALL, res.chunk()).await {
                    Ok(Ok(Some(chunk))) => {
                        file.write_all(&chunk)
                            .await
                            .map_err(|e| format!("Cannot write {}: {e}", part.display()))?;
                        let len = file.metadata().await.map(|m| m.len()).unwrap_or(0);
                        if len >= want {
                            break;
                        }
                    }
                    Ok(Ok(None)) => break,
                    Ok(Err(e)) => {
                        failed = Some(e.to_string());
                        break;
                    }
                    Err(_) => {
                        failed = Some("connection stalled".to_string());
                        break;
                    }
                }
            }
            let _ = file.flush().await;
            drop(file);

            if let Some(msg) = failed {
                attempt += 1;
                if attempt >= MAX_ATTEMPTS {
                    return Err(format!("Download failed for {url}: {msg}"));
                }
                self.backoff(attempt).await;
                continue;
            }
            let have = tokio::fs::metadata(part)
                .await
                .map(|m| m.len())
                .unwrap_or(0);
            if have >= want {
                return Ok(());
            }
            attempt += 1;
            if attempt >= MAX_ATTEMPTS {
                return Err(format!("Incomplete download for {url}"));
            }
            self.backoff(attempt).await;
        }
    }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

async fn sha1_of(path: &Path) -> Option<String> {
    use sha1::{Digest, Sha1};
    let bytes = tokio::fs::read(path).await.ok()?;
    let mut h = Sha1::new();
    h.update(&bytes);
    Some(hex::encode(h.finalize()))
}

fn with_suffix(dest: &Path, suffix: &str) -> PathBuf {
    let mut name = dest.as_os_str().to_os_string();
    name.push(suffix);
    PathBuf::from(name)
}

async fn cleanup_parts(dest: &Path) {
    let _ = tokio::fs::remove_file(with_suffix(dest, ".part")).await;
    for i in 0..16 {
        let _ = tokio::fs::remove_file(with_suffix(dest, &format!(".part{i}"))).await;
    }
}

async fn finalize(
    part: &Path,
    dest: &Path,
    sha1: Option<&str>,
    size: Option<u64>,
) -> Result<(), String> {
    let len = tokio::fs::metadata(part)
        .await
        .map(|m| m.len())
        .unwrap_or(0);
    if let Some(s) = size {
        if s > 0 && len != s {
            let _ = tokio::fs::remove_file(part).await;
            return Err(format!(
                "Size mismatch for {}: got {len} bytes, expected {s}",
                dest.display()
            ));
        }
    }
    if let Some(want) = sha1 {
        if !want.is_empty() {
            let got = sha1_of(part).await.unwrap_or_default();
            if !got.eq_ignore_ascii_case(want) {
                let _ = tokio::fs::remove_file(part).await;
                return Err(format!("Checksum mismatch for {}", dest.display()));
            }
        }
    }
    if tokio::fs::rename(part, dest).await.is_err() {
        // Windows refuses to rename over an existing file.
        let _ = tokio::fs::remove_file(dest).await;
        tokio::fs::rename(part, dest)
            .await
            .map_err(|e| format!("Cannot write {}: {e}", dest.display()))?;
    }
    Ok(())
}

/// Fetch the expected SHA-1 from a maven `.sha1` sibling file. Optional.
pub async fn fetch_sha1(client: &reqwest::Client, url: &str) -> Option<String> {
    let res = timeout(STALL, client.get(format!("{url}.sha1")).send())
        .await
        .ok()?
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let text = res.text().await.ok()?;
    let first = text.split_whitespace().next().unwrap_or("").trim().to_lowercase();
    if first.len() == 40 && first.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(first)
    } else {
        None
    }
}
