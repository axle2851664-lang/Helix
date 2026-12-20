//! The Victor desktop shell.
//!
//! This exists to provide the three things a browser genuinely cannot, and
//! deliberately nothing else. Every command below is a capability the web
//! build reports as unavailable, with a reason naming this shell.
//!
//! 1. **Real volume statistics.** A browser reports an origin quota, which is
//!    an allowance the browser may revise and is not free disk space. The
//!    storage screen has been careful never to present one as the other; this
//!    is what lets it finally report the real thing.
//!
//! 2. **Requests to outside origins.** A page with `connect-src 'self'`
//!    cannot reach a mail server, a tile server or a model provider. Requests
//!    made here happen outside the page.
//!
//! 3. **Somewhere to hold a credential.** A token in a web build sits in the
//!    page where anyone can read it. Held here, it never reaches the browser
//!    context at all.
//!
//! What this shell must not become is a general escape hatch. It exposes named
//! commands with narrow shapes, not a filesystem or a shell. The standing rule
//! that Victor never writes outside its own folders survives the move only if
//! this file refuses to offer the means.

mod computer;
mod credits;
mod env_file;
mod keys;
mod migrate;
mod google;
mod web;
mod inference;
mod listen;
mod tailscale;
mod voice;
mod portable;
mod vault;

use serde::Serialize;
use sysinfo::Disks;

/// Volume figures for the disk Victor lives on.
///
/// Mirrors the `VolumeStats` shape the TypeScript side already uses, including
/// `source`, which tells the interface whether it is looking at a real volume
/// or a browser's quota. That field existed long before this shell did,
/// precisely so this day would not require the storage screen to change.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeStats {
    pub free_bytes: u64,
    pub total_bytes: u64,
    pub used_by_victor_bytes: u64,
    /// Always "volume" from here. A browser answers "origin-quota".
    pub source: String,
}

/// The volume containing a given path.
///
/// Picks the mount point with the longest match, because on Windows several
/// disks can be listed and a naive first match reports the wrong one. Returns
/// `None` rather than guessing when nothing matches - an invented figure here
/// would be worse than no figure, since the whole point of this command is to
/// stop reporting a quota as a disk.
#[tauri::command]
fn volume_stats(path: String) -> Option<VolumeStats> {
    let disks = Disks::new_with_refreshed_list();

    let mut best: Option<(&sysinfo::Disk, usize)> = None;
    for disk in disks.list() {
        let mount = disk.mount_point().to_string_lossy().to_string();
        if path.to_lowercase().starts_with(&mount.to_lowercase()) {
            let length = mount.len();
            if best.map_or(true, |(_, current)| length > current) {
                best = Some((disk, length));
            }
        }
    }

    best.map(|(disk, _)| VolumeStats {
        free_bytes: disk.available_space(),
        total_bytes: disk.total_space(),
        // Victor's own footprint is measured on the TypeScript side, which
        // knows what belongs to it. Reporting the disk's used space here would
        // answer a different question than the one being asked.
        used_by_victor_bytes: 0,
        source: "volume".to_string(),
    })
}

/// Total physical memory, in bytes.
///
/// A browser can offer at best a coarse, capped hint, which is why the
/// hardware profile carries `memory_is_approximate`. From here it is a real
/// reading.
#[tauri::command]
fn total_memory() -> u64 {
    let mut system = sysinfo::System::new();
    system.refresh_memory();
    system.total_memory()
}

/// Memory actually free right now, in bytes.
///
/// This is the figure that decides whether a model will run, and it is not the
/// same question as how much the machine has. A 7B needing five gigabytes on a
/// machine with under three free does not fail - it swaps, and appears to have
/// hung. Measured here rather than assumed from a fixed reserve, because the
/// reserve was wrong: on this machine it guessed 4.8 GB usable where 2.3 GB
/// was actually free.
#[tauri::command]
fn available_memory() -> u64 {
    let mut system = sysinfo::System::new();
    system.refresh_memory();
    system.available_memory()
}

/// Confirms to the front end that it is genuinely running inside the shell.
///
/// The web build detects Tauri by probing for its globals, and a probe can be
/// wrong. This makes the answer something the shell states rather than
/// something the page infers.
#[tauri::command]
fn shell_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// The directory Victor is installed in.
///
/// PathManager has always documented its root as "resolved by the host at
/// runtime" and the browser has none to give, so the shell is the only thing
/// that can answer. Returns None rather than a guess if the executable's own
/// location cannot be determined: an invented root would put the user's data
/// somewhere neither they nor Victor expects.
#[tauri::command]
fn install_root() -> Option<String> {
    std::env::current_exe()
        .ok()?
        .parent()
        .map(|parent| parent.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Before anything reads a key. Every credential is read with
    // `std::env::var` at the moment it is needed, so this only has to happen
    // once and only has to happen first. A variable already in the
    // environment always wins - see env_file.
    // Before the web view exists, because the web view's storage is inside the
    // directory this moves. See migrate.rs for what it guarantees.
    migrate::profile();

    env_file::load();

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            volume_stats,
            total_memory,
            available_memory,
            shell_version,
            install_root,
            inference::configured_inference_providers,
            inference::inference_request,
            inference::inference_stream,
            google::google_status,
            google::google_connect,
            google::google_disconnect,
            google::google_request,
            web::web_fetch,
            portable::portable_drives,
            portable::portable_write,
            web::configured_web_providers,
            listen::start_phone_listener,
            listen::phone_reply,
            vault::vault_documents,
            env_file::env_file_report,
            migrate::profile_migration,
            computer::computer_programs,
            computer::computer_lock,
            computer::computer_launch,
            computer::computer_reveal,
            computer::computer_focus_window,
            credits::credit_slots,
            credits::reset_credit_slots,
            keys::key_status,
            keys::save_key,
            keys::forget_key,
            voice::elevenlabs_configured,
            voice::elevenlabs_voices,
            voice::elevenlabs_transcribe,
            voice::elevenlabs_speak,
            tailscale::tailscale_address
        ])
        .run(tauri::generate_context!())
        .expect("error while running Victor");
}
