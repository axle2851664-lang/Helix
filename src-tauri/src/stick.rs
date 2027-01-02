//! Victor, running from a disk that somebody carries about.
//!
//! On somebody else's computer he leaves nothing behind and takes nothing that is not
//! his: what he keeps goes on the disk, keys are held only until he is closed, and he
//! does not sign in to Google or start with Windows there.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;

/// The note that a finished copy always has.
const NOTE: &str = "what-is-here.txt";

/// Which kind of computer a build is for: "windows-x64".
pub fn build_name(system: &str, chip: &str) -> String {
    let chip = match chip { "x86_64" => "x64", "aarch64" => "arm64", other => other };
    let system = if system == "macos" { "mac" } else { system };
    format!("{system}-{chip}")
}
pub fn this_build() -> String { build_name(std::env::consts::OS, std::env::consts::ARCH) }

/// The folder on the disk, where the program is at `Victor/app/<build>/victor` in a finished copy. Nowhere else is taken for one.
fn home_of(program: &Path) -> Option<PathBuf> {
    let build = program.parent()?;
    let app = build.parent()?;
    let root = app.parent()?;
    (app.file_name()? == "app" && root.file_name()? == crate::portable::FOLDER && root.join(NOTE).is_file()).then(|| root.to_path_buf())
}
pub fn home() -> Option<&'static PathBuf> {
    static HOME: OnceLock<Option<PathBuf>> = OnceLock::new();
    HOME.get_or_init(|| home_of(&std::env::current_exe().ok()?)).as_ref()
}
/// First of all, and before there is a window or a second thread, since what the window keeps is decided when it is made.
pub fn prepare() {
    let Some(root) = home() else { return };
    let kept = root.join("home");
    let _ = std::fs::create_dir_all(&kept);
    for (name, folder) in [("WEBVIEW2_USER_DATA_FOLDER", "web"), ("XDG_DATA_HOME", "data"), ("XDG_CACHE_HOME", "cache")] {
        if name.starts_with("XDG") && cfg!(windows) { continue; }
        std::env::set_var(name, kept.join(folder));
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stick {
    pub folder: String,
    /// When what was brought along was written, in milliseconds. None where nothing was.
    pub brought: Option<u64>,
}
/// None where Victor is on a computer of his own.
#[tauri::command]
pub fn stick_home() -> Option<Stick> {
    let root = home()?;
    let brought = std::fs::metadata(root.join(crate::portable::DATA_FILE)).ok().and_then(|about| about.modified().ok()).and_then(|at| at.duration_since(std::time::UNIX_EPOCH).ok()).map(|at| at.as_millis() as u64);
    Some(Stick { folder: root.to_string_lossy().to_string(), brought })
}
/// What was brought along, as it was written. Only ever this one file, and only when run from the disk.
#[tauri::command]
pub async fn stick_data() -> Result<String, String> {
    let root = home().ok_or("Victor is not running from a disk.")?;
    crate::offload::off_thread(move || std::fs::read_to_string(root.join(crate::portable::DATA_FILE)).map_err(|error| format!("It could not be read: {error}"))).await
}

/// What sort of computer this is, for saying, and for choosing what will run on it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Machine {
    pub name: Option<String>,
    pub system: String,
    pub chip: String,
    pub build: String,
    pub cores: usize,
    pub memory: u64,
}
#[tauri::command]
pub async fn machine_about() -> Result<Machine, String> {
    crate::offload::off_thread(|| {
        let mut all = sysinfo::System::new();
        all.refresh_memory();
        all.refresh_cpu_all();
        let chip = all.cpus().first().map(|one| one.brand().trim().to_string()).filter(|one| !one.is_empty()).unwrap_or_else(|| std::env::consts::ARCH.to_string());
        Ok(Machine { name: maker(), system: sysinfo::System::long_os_version().unwrap_or_else(|| std::env::consts::OS.to_string()), chip, build: this_build(), cores: all.cpus().len(), memory: all.total_memory() })
    }).await
}
/// "Dell Inc. XPS 13 9310", as whoever made it wrote in it.
#[cfg(target_os = "windows")]
fn maker() -> Option<String> {
    use windows::core::w;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
    let read = |name: windows::core::PCWSTR| -> Option<String> {
        let mut text = [0u16; 128];
        let mut size = (text.len() * 2) as u32;
        let done = unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, w!("HARDWARE\\DESCRIPTION\\System\\BIOS"), name, RRF_RT_REG_SZ, None, Some(text.as_mut_ptr().cast()), Some(&mut size)) };
        if done.is_err() { return None; }
        let long = (size as usize / 2).saturating_sub(1).min(text.len());
        let said = String::from_utf16_lossy(&text[..long]).trim().to_string();
        (!said.is_empty() && !said.to_lowercase().contains("to be filled")).then_some(said)
    };
    named(read(w!("SystemManufacturer")), read(w!("SystemProductName")))
}
#[cfg(not(target_os = "windows"))]
fn maker() -> Option<String> {
    let read = |name: &str| std::fs::read_to_string(format!("/sys/devices/virtual/dmi/id/{name}")).ok().map(|said| said.trim().to_string()).filter(|said| !said.is_empty());
    named(read("sys_vendor"), read("product_name"))
}
fn named(maker: Option<String>, model: Option<String>) -> Option<String> {
    match (maker, model) {
        (Some(maker), Some(model)) if model.to_lowercase().starts_with(&maker.to_lowercase()) => Some(model),
        (Some(maker), Some(model)) => Some(format!("{maker} {model}")),
        (one, other) => one.or(other),
    }
}

/// Everything written is on the disk, nothing has it open, and Windows is told to let go of it.
#[tauri::command]
pub async fn stick_eject(mount_point: String) -> Result<(), String> {
    if !crate::portable::is_removable(&mount_point) { return Err("That is not a disk that can be taken out.".into()); }
    if home().is_some_and(|root| root.starts_with(&mount_point)) { return Err("Victor is running from that disk. Close him first, and then take it out.".into()); }
    crate::offload::off_thread(move || eject(&mount_point)).await
}
#[cfg(target_os = "windows")]
fn eject(mount: &str) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, GENERIC_READ, GENERIC_WRITE};
    use windows::Win32::Storage::FileSystem::{CreateFileW, FlushFileBuffers, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
    use windows::Win32::System::IO::DeviceIoControl;
    /// From winioctl.h: lock it, put it away, and let it out.
    const LOCK: u32 = 0x0009_0018;
    const DISMOUNT: u32 = 0x0009_0020;
    const LET_OUT: u32 = 0x002D_4808;
    let letter = mount.chars().next().filter(|one| one.is_ascii_alphabetic()).ok_or("I can only let go of a disk that has a letter.")?;
    let path: Vec<u16> = format!("\\\\.\\{letter}:").encode_utf16().chain([0]).collect();
    unsafe {
        let disk = CreateFileW(PCWSTR(path.as_ptr()), GENERIC_READ.0 | GENERIC_WRITE.0, FILE_SHARE_READ | FILE_SHARE_WRITE, None, OPEN_EXISTING, FILE_FLAGS_AND_ATTRIBUTES(0), None).map_err(|_| "Windows would not let me at that disk. Use its own Eject.".to_string())?;
        let _ = FlushFileBuffers(disk);
        let tell = |what: u32| DeviceIoControl(disk, what, None, 0, None, 0, None, None).is_ok();
        let mut locked = false;
        for _ in 0..10 { if tell(LOCK) { locked = true; break; } std::thread::sleep(std::time::Duration::from_millis(300)); }
        let done = if !locked { Err("Something still has a file open on it. Close whatever that is, and try again.".to_string()) } else if tell(DISMOUNT) && tell(LET_OUT) { Ok(()) } else { Err("Everything is written, but Windows would not let go of it. Use its own Eject.".to_string()) };
        let _ = CloseHandle(disk);
        done
    }
}
#[cfg(not(target_os = "windows"))]
fn eject(_: &str) -> Result<(), String> { Err("Everything is written. Use this computer's own Eject before you take it out.".into()) }

/// What is double-clicked. It looks at the computer and starts the one that is for it.
pub const START_WINDOWS: &str = "@echo off\r\nrem Starts the Victor that is for this computer.\r\nsetlocal\r\nset \"HERE=%~dp0\"\r\nset \"CHIP=x64\"\r\nif /I \"%PROCESSOR_ARCHITECTURE%\"==\"ARM64\" set \"CHIP=arm64\"\r\nif /I \"%PROCESSOR_ARCHITEW6432%\"==\"ARM64\" set \"CHIP=arm64\"\r\nset \"APP=%HERE%app\\windows-%CHIP%\\victor.exe\"\r\nrem Windows on an ARM chip can run the other one too.\r\nif not exist \"%APP%\" set \"APP=%HERE%app\\windows-x64\\victor.exe\"\r\nif exist \"%APP%\" (\r\n  start \"\" \"%APP%\"\r\n  exit /b 0\r\n)\r\necho.\r\necho There is no Victor for Windows on this disk.\r\necho Put one on it from a Windows computer that has him: Take It With You, Victor itself.\r\necho.\r\npause\r\n";
pub const START_OTHERS: &str = "#!/bin/sh\n# Starts the Victor that is for this computer.\nhere=$(CDPATH= cd -- \"$(dirname -- \"$0\")\" && pwd)\ncase \"$(uname -s)\" in\n  Darwin) system=mac ;;\n  Linux) system=linux ;;\n  *) system=unknown ;;\nesac\ncase \"$(uname -m)\" in\n  x86_64|amd64) chip=x64 ;;\n  arm64|aarch64) chip=arm64 ;;\n  *) chip=unknown ;;\nesac\napp=\"$here/app/$system-$chip/victor\"\nif [ -f \"$app\" ]; then\n  # Some disks cannot remember that a file may be run, so it is run from a copy if it has to be.\n  if [ ! -x \"$app\" ]; then chmod +x \"$app\" 2>/dev/null || true; fi\n  if [ -x \"$app\" ]; then exec \"$app\" \"$@\"; fi\n  echo \"This disk is set so that nothing on it may be run. Copy the Victor folder to this computer and start it there.\" >&2\n  exit 1\nfi\necho \"There is no Victor for $system-$chip on this disk.\" >&2\necho \"Put one on it from such a computer that has him: Take It With You, Victor itself.\" >&2\nexit 1\n";

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn it_is_known_by_where_it_is_and_by_its_note() {
        let disk = std::env::temp_dir().join(format!("victor-stick-{}", std::process::id()));
        let root = disk.join("Victor");
        let program = root.join("app").join("windows-x64").join("victor.exe");
        std::fs::create_dir_all(program.parent().unwrap()).unwrap();
        assert_eq!(home_of(&program), None);
        std::fs::write(root.join(NOTE), "x").unwrap();
        assert_eq!(home_of(&program), Some(root.clone()));
        assert_eq!(home_of(&disk.join("Helix/src-tauri/target/debug/victor.exe")), None);
        let _ = std::fs::remove_dir_all(disk);
    }
    #[test]
    fn builds_are_called_as_the_starters_look_for_them() {
        for (system, chip, name) in [("windows", "x86_64", "windows-x64"), ("windows", "aarch64", "windows-arm64"), ("macos", "aarch64", "mac-arm64"), ("linux", "x86_64", "linux-x64")] { assert_eq!(build_name(system, chip), name); }
        assert!(START_WINDOWS.contains("app\\windows-%CHIP%\\victor.exe") && START_OTHERS.contains("app/$system-$chip/victor"));
    }
    #[test]
    fn a_computer_is_named_once() {
        assert_eq!(named(Some("Dell Inc.".into()), Some("XPS 13".into())).as_deref(), Some("Dell Inc. XPS 13"));
        assert_eq!(named(Some("HP".into()), Some("HP Pavilion".into())).as_deref(), Some("HP Pavilion"));
        assert_eq!(named(None, None), None);
    }
}
