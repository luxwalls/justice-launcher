//! Manual probe for the install + launch pipeline.
//!
//! Example:
//!   cargo run --example probe -- --root /tmp/jl-test --mc 1.21.4 --loader vanilla
//!   cargo run --example probe -- --root /tmp/jl-test --mc 1.21.4 --loader fabric \
//!       --loader-version 0.16.10 --launch 6

use justice_launcher_lib::install::install_with_progress;
use justice_launcher_lib::minecraft::prepare_launch;
use justice_launcher_lib::{Instance, Profile, Settings};
use std::fs::{self, File};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::{Duration, Instant};

fn arg(args: &[String], flag: &str) -> Option<String> {
    args.iter()
        .position(|a| a == flag)
        .and_then(|i| args.get(i + 1))
        .cloned()
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let root = PathBuf::from(arg(&args, "--root").unwrap_or_else(|| "/tmp/jl-probe".into()));
    let id = arg(&args, "--id").unwrap_or_else(|| "probe".into());
    let mc = arg(&args, "--mc").unwrap_or_else(|| "1.21.4".into());
    let loader = arg(&args, "--loader").unwrap_or_else(|| "vanilla".into());
    let loader_version = arg(&args, "--loader-version");
    let name = arg(&args, "--name").unwrap_or_else(|| format!("{mc} {loader}"));
    let profile_name = arg(&args, "--profile-name").unwrap_or_else(|| "ProbePlayer".into());
    let launch_secs: u64 = arg(&args, "--launch")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    let timeout_secs: u64 = arg(&args, "--timeout")
        .and_then(|v| v.parse().ok())
        .unwrap_or(180);
    let hold_secs: u64 = arg(&args, "--hold")
        .and_then(|v| v.parse().ok())
        .unwrap_or(5);
    let java = arg(&args, "--java").unwrap_or_else(|| "java".into());

    let inst = Instance {
        id: id.clone(),
        name,
        mc_version: mc.clone(),
        loader: loader.clone(),
        loader_version: loader_version.clone(),
        created_at: 0,
        last_played: None,
        installed: false,
        ram_mb: None,
        playtime_sec: 0,
    };
    let settings = Settings {
        java_path: java.clone(),
        ..Default::default()
    };
    let profile = Profile {
        name: profile_name,
        ..Default::default()
    };

    fs::create_dir_all(&root).expect("create root");
    println!("INSTALL_START mc={mc} loader={loader} loader_version={loader_version:?} root={}", root.display());

    let install_start = Instant::now();
    let mut last_stage = String::new();
    let mut stage_count = 0usize;
    let result = install_with_progress(&root, &inst, &java, 16, Arc::new(AtomicBool::new(false)), |label, detail, progress| {
        stage_count += 1;
        let line = format!("{progress:.1}% {label}: {detail}");
        if line != last_stage {
            println!("[stage] {line}");
            last_stage = line;
        }
    })
    .await;

    if let Err(e) = result {
        eprintln!("INSTALL_ERROR: {e}");
        std::process::exit(1);
    }
    println!(
        "INSTALL_OK elapsed={:.1}s stages={stage_count}",
        install_start.elapsed().as_secs_f64()
    );

    if launch_secs == 0 {
        return;
    }

    let (program, cmd_args, cwd) = match prepare_launch(&root, &inst, &settings, &profile, None, None) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("PREPARE_ERROR: {e}");
            std::process::exit(1);
        }
    };

    let out_dir = root.join(&id);
    let cmd_file = out_dir.join("launch-command.txt");
    let mut cmd_text = format!("{} (cwd {})\n{}", program, cwd.display(), program);
    for a in &cmd_args {
        cmd_text.push(' ');
        cmd_text.push_str(a);
    }
    fs::write(&cmd_file, &cmd_text).expect("write command file");
    println!(
        "LAUNCH_PREPARED program={program} args={} main_class={} command_file={}",
        cmd_args.len(),
        cmd_args
            .iter()
            .find(|a| a.contains("fabric") || a == &"net.minecraft.client.main.Main")
            .cloned()
            .unwrap_or_else(|| "?".into()),
        cmd_file.display()
    );

    let log_path = out_dir.join("launch.log");
    let log = File::create(&log_path).expect("create launch log");
    let err_log = log.try_clone().expect("clone log handle");
    let mut cmd = Command::new(&program);
    cmd.args(&cmd_args)
        .current_dir(&cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(err_log));
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("SPAWN_ERROR: {e}");
            std::process::exit(1);
        }
    };
    println!("LAUNCH_SPAWNED pid={}", child.id());

    let start = Instant::now();
    let mut marker: Option<&str> = None;
    let mut early_exit: Option<String> = None;
    loop {
        if let Ok(Some(status)) = child.try_wait() {
            early_exit = Some(format!("{status}"));
            break;
        }
        let text = fs::read_to_string(&log_path).unwrap_or_default();
        if text.contains("Created: ") {
            marker = Some("Created: ");
            break;
        }
        if text.contains("Sound engine started") {
            marker = Some("Sound engine started");
            break;
        }
        if start.elapsed() > Duration::from_secs(timeout_secs) {
            break;
        }
        std::thread::sleep(Duration::from_millis(500));
    }

    let log_text = fs::read_to_string(&log_path).unwrap_or_default();
    let lines: Vec<&str> = log_text.lines().collect();
    let tail = &lines[lines.len().saturating_sub(25)..];
    println!("--- launch log tail ---");
    for line in tail {
        println!("{line}");
    }
    println!("--- end launch log tail ---");

    match (marker, early_exit) {
        (Some(m), _) => {
            println!(
                "LAUNCH_OK marker={m:?} after={:.1}s pid={}",
                start.elapsed().as_secs_f64(),
                child.id()
            );
            std::thread::sleep(Duration::from_secs(hold_secs));
            let _ = child.kill();
            let _ = child.wait();
            println!("LAUNCH_STOPPED by probe");
        }
        (None, Some(status)) => {
            eprintln!(
                "LAUNCH_FAILED game exited before a ready marker after {:.1}s: {status}",
                start.elapsed().as_secs_f64()
            );
            std::process::exit(2);
        }
        (None, None) => {
            println!(
                "LAUNCH_TIMEOUT no ready marker after {:.1}s; log={}",
                start.elapsed().as_secs_f64(),
                log_path.display()
            );
            let _ = child.kill();
            let _ = child.wait();
            std::process::exit(3);
        }
    }
}

