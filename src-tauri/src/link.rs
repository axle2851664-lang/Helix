//! Starting the tailnet helper that lives inside Victor.
//!
//! `tailscale.rs` next door asks an *installed* Tailscale where this machine
//! is. This module is the other answer to the same problem: Victor carries
//! his own, so there is nothing to install.
//!
//! WHY A CHILD PROCESS RATHER THAN A LIBRARY. Tailscale's C library cannot be
//! built for Windows - its shim passes sockets from Go to C with `SCM_RIGHTS`
//! over a Unix socket, which Windows has no equivalent of, and that is the
//! mechanism it is built around rather than a detail at its edge. tsnet itself
//! is pure Go and cross-compiles cleanly, so the helper is one more file in
//! Victor's own folder, started and stopped with him. Nothing to install,
//! nothing to sign into separately, no service and no second icon.
//!
//! WHAT THIS MODULE REFUSES TO DO.
//!
//! **It does not take an auth key.** Sign-in is interactive: the helper prints
//! a URL, Victor shows it, the machine is approved once. There is no code here
//! that reads, stores or passes a credential, which is the strongest form of
//! "no secret was leaked".
//!
//! **It does not parse anything but its own helper's output.** One JSON object
//! per line, each a small fixed shape, and a line that does not fit is
//! dropped rather than guessed at.
//!
//! **It does not keep the child alive after Victor.** The handle is held here
//! and killed on shutdown; a tailnet node outliving the application it belongs
//! to is a machine on your private network that nothing on screen accounts for.

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

/// The port the helper listens on, on the tailnet.
const TAILNET_PORT: u16 = 8422;

/// One line of the helper's status, as it prints it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkStatus {
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auth_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

static CHILD: OnceLock<Mutex<Option<Child>>> = OnceLock::new();
static LATEST: OnceLock<Mutex<LinkStatus>> = OnceLock::new();

fn child() -> &'static Mutex<Option<Child>> {
    CHILD.get_or_init(|| Mutex::new(None))
}

fn latest() -> &'static Mutex<LinkStatus> {
    LATEST.get_or_init(|| Mutex::new(LinkStatus::default()))
}

/// Where the helper lives, beside Victor's own executable.
fn helper_path(app: &AppHandle) -> Result<PathBuf, String> {
    let name = if cfg!(windows) { "victor-link.exe" } else { "victor-link" };

    if let Ok(dir) = app.path().resource_dir() {
        let candidate = dir.join(name);
        if candidate.exists() {
            return Ok(candidate);
        }
    }

    let beside = std::env::current_exe()
        .map_err(|error| format!("Could not find Victor's own folder: {error}"))?
        .parent()
        .map(|dir| dir.join(name))
        .ok_or_else(|| "Victor's own folder has no parent.".to_string())?;

    if beside.exists() {
        return Ok(beside);
    }

    /*
       Said as a fact about this build, not as a fault of the machine.

       A missing helper means Victor was packaged without it. Telling
       someone to check their network, or offering a retry, would send
       them looking for a problem that is not on their side.
    */
    Err("This build of Victor does not include the tailnet helper.".to_string())
}

/// Start the helper, if it is not already running.
#[tauri::command]
pub fn link_start(app: AppHandle, local_port: u16) -> Result<LinkStatus, String> {
    if local_port == 0 {
        return Err("Victor's own listener is not running yet.".to_string());
    }

    let mut held = child().lock().map_err(|_| "The link is in a bad state.".to_string())?;
    if held.is_some() {
        return Ok(latest().lock().map(|s| s.clone()).unwrap_or_default());
    }

    let helper = helper_path(&app)?;
    let state_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not find Victor's data folder: {error}"))?
        .join("tailnet");
    std::fs::create_dir_all(&state_dir)
        .map_err(|error| format!("Could not make the link's folder: {error}"))?;

    let mut spawned = Command::new(helper)
        .arg("-state")
        .arg(&state_dir)
        .arg("-local-port")
        .arg(local_port.to_string())
        .arg("-tailnet-port")
        .arg(TAILNET_PORT.to_string())
        .stdout(Stdio::piped())
        // Tailscale's own logging goes to stderr and is not for the person
        // reading Victor's status; it is discarded rather than shown.
        .stderr(Stdio::null())
        .stdin(Stdio::null())
        .spawn()
        .map_err(|error| format!("Could not start the tailnet helper: {error}"))?;

    if let Some(out) = spawned.stdout.take() {
        let app = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                // A line that is not one of ours is dropped, not guessed at.
                let Ok(status) = serde_json::from_str::<LinkStatus>(&line) else {
                    continue;
                };
                if let Ok(mut slot) = latest().lock() {
                    *slot = status.clone();
                }
                let _ = app.emit("victor://link-status", status);
            }
        });
    }

    *held = Some(spawned);

    let starting = LinkStatus { state: "starting".to_string(), ..Default::default() };
    if let Ok(mut slot) = latest().lock() {
        *slot = starting.clone();
    }
    Ok(starting)
}

/// What the helper last said.
#[tauri::command]
pub fn link_status() -> LinkStatus {
    latest().lock().map(|s| s.clone()).unwrap_or_default()
}

/// Stop the helper and leave the tailnet.
#[tauri::command]
pub fn link_stop() -> Result<(), String> {
    let mut held = child().lock().map_err(|_| "The link is in a bad state.".to_string())?;
    if let Some(mut process) = held.take() {
        let _ = process.kill();
        let _ = process.wait();
    }
    if let Ok(mut slot) = latest().lock() {
        *slot = LinkStatus { state: "stopped".to_string(), ..Default::default() };
    }
    Ok(())
}

/// Called on shutdown. A tailnet node must not outlive Victor.
pub fn shutdown() {
    let _ = link_stop();
}
