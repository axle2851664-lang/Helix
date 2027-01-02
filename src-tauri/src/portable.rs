//! Taking Victor with you on a removable disk.
//!
//! The one thing this module refuses to do is decide what goes. It lists the
//! disks that are actually removable, copies exactly what it is handed, and
//! writes a manifest saying what arrived. Choosing is done on the other side,
//! in front of the user, because "what should leave this machine" is not a
//! question a file-copying routine is qualified to answer.
//!
//! Three refusals are enforced here rather than trusted from the caller:
//!
//!   - **Only a removable disk.** A copy aimed at `C:\` is a mistake with no
//!     good outcome: it would write a second Victor over the user's real one.
//!     The destination is checked against the list of removable mounts rather
//!     than against a pattern in the path.
//!   - **Only inside a folder Victor owns.** Everything is written under a
//!     single `Victor` directory on the disk, so nothing outside it is touched
//!     and removing the copy is deleting one folder.
//!   - **No credential, ever.** This module has no access to the token file
//!     and no parameter that could name it. That is not a rule it checks; it
//!     is a capability it does not have.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde::Serialize;
use sysinfo::Disks;

/// A disk the user could reasonably carry away.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemovableDrive {
    /// What the OS calls it, or the mount point when it has no name.
    pub name: String,
    pub mount_point: String,
    pub free_bytes: u64,
    pub total_bytes: u64,
    /// True when Victor appears to already be on this disk.
    pub has_victor: bool,
}

/// The folder Victor writes into. One name, in one place, used by every path
/// this module builds - so "where did it put things" has a single answer.
pub const FOLDER: &str = "Victor";


/// The data file's name, inside that folder.
pub const DATA_FILE: &str = "data.victor.json";

/// Where each piece goes on the disk.
///
/// Pure, so the layout is testable without a disk present. Every path is
/// built by joining onto the root rather than by formatting a string, which
/// is what keeps a mount point with a space or a trailing slash from
/// producing something that is not a path at all.
pub fn layout(mount: &Path) -> (PathBuf, PathBuf, PathBuf) {
    let root = mount.join(FOLDER);
    let data = root.join(DATA_FILE);
    let manifest = root.join("what-is-here.txt");
    (root, data, manifest)
}

/// List the disks worth offering.
///
/// Removable only. A fixed disk is not a thing you put in your pocket, and
/// offering one turns a portable copy into an accidental second install.
#[tauri::command]
pub fn portable_drives() -> Vec<RemovableDrive> {
    let disks = Disks::new_with_refreshed_list();

    disks
        .list()
        .iter()
        .filter(|disk| disk.is_removable())
        .map(|disk| {
            let mount = disk.mount_point().to_path_buf();
            let name = disk.name().to_string_lossy().to_string();
            let (root, _, _) = layout(&mount);

            RemovableDrive {
                name: if name.trim().is_empty() {
                    mount.to_string_lossy().to_string()
                } else {
                    name
                },
                mount_point: mount.to_string_lossy().to_string(),
                free_bytes: disk.available_space(),
                total_bytes: disk.total_space(),
                has_victor: root.exists(),
            }
        })
        .collect()
}

/// Is this mount point one of the disks we would offer?
///
/// Compared against the live list rather than sniffed from the path. A path
/// test would be a guess about drive letters, and a wrong guess here writes
/// Victor somewhere it was never meant to go.
pub fn is_removable(mount: &str) -> bool {
    portable_drives()
        .iter()
        .any(|drive| drive.mount_point.eq_ignore_ascii_case(mount))
}

/// What is a part of the program, and goes with it.
///
/// A list of what may go, and not of what may not. The folder that a program is in can
/// have a file of keys beside it, which is where Victor looks for them, and everything
/// that was made on the way to building him: many gigabytes, none of it any use on
/// another computer. Copying the whole of it took all of that along.
fn belongs(name: &str, program: &str) -> bool {
    let name = name.to_lowercase();
    name == program.to_lowercase() || name.ends_with(".dll") || name == "resources" || name == "licence.txt" || name == "license.txt"
}
/// The program that can be carried: the one that is running, or where that is the one for
/// developing, which cannot run without its own computer, the finished one beside it.
fn program(running: &Path, developing: bool) -> Result<PathBuf, String> {
    if !developing { return Ok(running.to_path_buf()); }
    let name = running.file_name().ok_or("The running program has no name.")?;
    let finished = running.parent().and_then(Path::parent).map(|target| target.join("release").join(name)).filter(|path| path.is_file());
    finished.ok_or_else(|| "The Victor that is running is the one for developing, and it only works on this computer. Build a finished one once, with: npm run tauri:build. Then come back here.".to_string())
}
/// How far it is, for whoever is watching: bytes done, and bytes in all.
static DONE: AtomicU64 = AtomicU64::new(0);
static ALL: AtomicU64 = AtomicU64::new(0);

fn size_of(path: &Path) -> u64 {
    let Ok(about) = path.symlink_metadata() else { return 0 };
    if about.is_symlink() { 0 } else if about.is_dir() { std::fs::read_dir(path).into_iter().flatten().flatten().map(|one| size_of(&one.path())).sum() } else { about.len() }
}
/// Links are left out and never followed: what one points at could be anything on the computer.
fn copy_one(from: &Path, to: &Path) -> Result<u64, String> {
    let about = from.symlink_metadata().map_err(|error| format!("Cannot read {from:?}: {error}"))?;
    if about.is_symlink() { return Ok(0); }
    if about.is_dir() {
        std::fs::create_dir_all(to).map_err(|error| format!("Cannot create {to:?}: {error}"))?;
        let mut written = 0;
        for one in std::fs::read_dir(from).map_err(|error| format!("Cannot read {from:?}: {error}"))?.flatten() { written += copy_one(&one.path(), &to.join(one.file_name()))?; }
        return Ok(written);
    }
    let mut source = std::fs::File::open(from).map_err(|error| format!("Cannot read {from:?}: {error}"))?;
    let mut target = std::fs::File::create(to).map_err(|error| format!("Cannot write {to:?}: {error}"))?;
    let mut piece = vec![0u8; 1 << 20];
    let mut written = 0u64;
    loop {
        let many = source.read(&mut piece).map_err(|error| format!("Cannot read {from:?}: {error}"))?;
        if many == 0 { break; }
        target.write_all(&piece[..many]).map_err(|error| format!("The disk stopped taking it: {error}"))?;
        written += many as u64;
        DONE.fetch_add(many as u64, Ordering::Relaxed);
    }
    // On the disk itself, and not only on its way there, so that it can be taken out.
    target.sync_all().map_err(|error| format!("The disk stopped taking it: {error}"))?;
    Ok(written)
}
fn write_small(path: &Path, text: &str) -> Result<u64, String> {
    let mut file = std::fs::File::create(path).map_err(|error| format!("Cannot write {path:?}: {error}"))?;
    file.write_all(text.as_bytes()).and_then(|_| file.sync_all()).map_err(|error| format!("The disk stopped taking it: {error}"))?;
    Ok(text.len() as u64)
}

/// Whether there is a program to take along, and how large it is.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Carried { pub build: String, pub bytes: u64, /// When it was built, in milliseconds.
    pub built: Option<u64>, /// Why there is none.
    pub why: Option<String> }
#[tauri::command]
pub async fn portable_program() -> Carried {
    let build = crate::stick::this_build();
    let other = build.clone();
    crate::offload::off_thread_or(move || {
        let found = std::env::current_exe().map_err(|error| error.to_string()).and_then(|running| program(&running, cfg!(debug_assertions)));
        match found {
            Ok(path) => Carried { build, bytes: parts(&path).iter().map(|one| size_of(one)).sum(), built: path.metadata().ok().and_then(|about| about.modified().ok()).and_then(|at| at.duration_since(std::time::UNIX_EPOCH).ok()).map(|at| at.as_millis() as u64), why: None },
            Err(why) => Carried { build, bytes: 0, built: None, why: Some(why) },
        }
    }, Carried { build: other, bytes: 0, built: None, why: Some("I could not look for it.".into()) }).await
}
fn parts(program: &Path) -> Vec<PathBuf> {
    let name = program.file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_default();
    program.parent().and_then(|folder| std::fs::read_dir(folder).ok()).into_iter().flatten().flatten().filter(|one| belongs(&one.file_name().to_string_lossy(), &name)).map(|one| one.path()).collect()
}
#[tauri::command]
pub fn portable_progress() -> (u64, u64) { (DONE.load(Ordering::Relaxed), ALL.load(Ordering::Relaxed)) }

/// What was written, reported back so the interface can say so exactly.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableResult {
    pub folder: String,
    pub bytes_written: u64,
    pub wrote_app: bool,
    pub wrote_data: bool,
}

/// Write the chosen things to the disk.
///
/// `data` is already-serialised text from the archive the user agreed to -
/// this command does not build it, read the store, or know what is in it. The
/// manifest is written last, so a folder containing one always contains a
/// finished copy.
///
/// On a thread of its own. A few hundred megabytes onto a slow disk takes minutes, and for
/// all of them the window did not answer.
#[tauri::command]
pub async fn portable_write(mount_point: String, data: Option<String>, include_app: bool, manifest: String) -> Result<PortableResult, String> {
    crate::offload::off_thread(move || {
        if !is_removable(&mount_point) {
            return Err(format!("{mount_point} is not a removable disk. Victor only writes a portable copy to a disk you can take with you, so a copy can never be written over your real installation."));
        }
        if data.is_none() && !include_app { return Err("Nothing was selected, so there is nothing to write.".into()); }
        write_copy(Path::new(&mount_point), data.as_deref(), if include_app { Some(program(&std::env::current_exe().map_err(|error| format!("Cannot locate the running program: {error}"))?, cfg!(debug_assertions))?) } else { None }.as_deref(), &manifest)
    }).await
}
fn write_copy(mount: &Path, data: Option<&str>, program: Option<&Path>, manifest: &str) -> Result<PortableResult, String> {
    let (root, data_path, manifest_path) = layout(mount);
    std::fs::create_dir_all(&root).map_err(|error| format!("Cannot create {root:?}: {error}"))?;
    let parts = program.map(parts).unwrap_or_default();
    DONE.store(0, Ordering::Relaxed);
    ALL.store(parts.iter().map(|one| size_of(one)).sum::<u64>() + data.map_or(0, |text| text.len() as u64), Ordering::Relaxed);
    // Gone while it is being written, so that half a copy never has the note that says it is a whole one.
    let _ = std::fs::remove_file(&manifest_path);
    let mut bytes_written = 0u64;
    if program.is_some() {
        // Beside those for other kinds of computer, and not in place of them.
        let to = root.join("app").join(crate::stick::this_build());
        std::fs::create_dir_all(&to).map_err(|error| format!("Cannot create {to:?}: {error}"))?;
        for one in &parts { if let Some(name) = one.file_name() { bytes_written += copy_one(one, &to.join(name))?; } }
        bytes_written += write_small(&root.join("Start Victor.cmd"), crate::stick::START_WINDOWS)?;
        bytes_written += write_small(&root.join("start-victor.sh"), crate::stick::START_OTHERS)?;
        #[cfg(unix)]
        { use std::os::unix::fs::PermissionsExt; let _ = std::fs::set_permissions(root.join("start-victor.sh"), std::fs::Permissions::from_mode(0o755)); }
    }
    if let Some(text) = data { bytes_written += write_small(&data_path, text)?; DONE.fetch_add(text.len() as u64, Ordering::Relaxed); }
    write_small(&manifest_path, manifest)?;
    Ok(PortableResult { folder: root.to_string_lossy().to_string(), bytes_written, wrote_app: program.is_some(), wrote_data: data.is_some() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_keys_beside_the_program_stay_at_home() {
        let root = std::env::temp_dir().join(format!("victor-carry-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (from, disk) = (root.join("target/release"), root.join("disk"));
        for folder in ["deps", "build", "incremental", "resources"] { std::fs::create_dir_all(from.join(folder)).unwrap(); }
        std::fs::create_dir_all(&disk).unwrap();
        for (name, text) in [("victor.exe", "program"), ("WebView2Loader.dll", "dll"), (".env", "MISTRAL_API_KEY=secret"), (".env.local", "secret"), ("env.txt", "secret"), ("deps/a.rlib", "much"), ("resources/icon.png", "icon"), ("victor.pdb", "much"), ("google-tokens.json", "secret")] { std::fs::write(from.join(name), text).unwrap(); }
        let done = write_copy(&disk, Some("{}"), Some(&from.join("victor.exe")), "note").unwrap();
        let to = disk.join("Victor/app").join(crate::stick::this_build());
        let mut there: Vec<String> = std::fs::read_dir(&to).unwrap().flatten().map(|one| one.file_name().to_string_lossy().to_string()).collect();
        there.sort();
        assert_eq!(there, ["WebView2Loader.dll", "resources", "victor.exe"]);
        assert!(done.wrote_app && done.wrote_data && disk.join("Victor/Start Victor.cmd").is_file() && disk.join("Victor/start-victor.sh").is_file());
        assert_eq!(portable_progress().0, portable_progress().1);
        // And nowhere on it, under any name.
        fn all(path: &Path, out: &mut String) { for one in std::fs::read_dir(path).unwrap().flatten() { if one.path().is_dir() { all(&one.path(), out) } else { out.push_str(&std::fs::read_to_string(one.path()).unwrap_or_default()) } } }
        let mut text = String::new();
        all(&disk, &mut text);
        assert!(!text.contains("secret"));
        // Put on again, without the program: what was there for a computer stays.
        write_copy(&disk, Some("{\"new\":1}"), None, "note").unwrap();
        assert!(to.join("victor.exe").is_file());
        let _ = std::fs::remove_dir_all(&root);
    }
    #[test]
    fn the_one_for_developing_is_never_taken() {
        let root = std::env::temp_dir().join(format!("victor-dev-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("debug")).unwrap();
        let running = root.join("debug/victor.exe");
        assert!(program(&running, true).unwrap_err().contains("tauri:build"));
        assert_eq!(program(&running, false).unwrap(), running);
        std::fs::create_dir_all(root.join("release")).unwrap();
        std::fs::write(root.join("release/victor.exe"), "x").unwrap();
        assert_eq!(program(&running, true).unwrap(), root.join("release/victor.exe"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn everything_lands_under_one_folder() {
        let (root, data, manifest) = layout(Path::new("E:\\"));

        assert!(root.ends_with(FOLDER));
        assert!(data.starts_with(&root));
        assert!(manifest.starts_with(&root));
    }

    /// A mount point with a space, or without a trailing separator, still
    /// produces a real path - which joining does and formatting does not.
    #[test]
    fn an_awkward_mount_point_still_produces_a_path() {
        for mount in ["/media/My Stick", "/media/My Stick/", "E:", "E:\\"] {
            let (root, data, _) = layout(Path::new(mount));
            assert!(root.ends_with(FOLDER), "{mount}");
            assert_eq!(data.file_name().unwrap(), DATA_FILE, "{mount}");
            assert!(data.starts_with(&root), "{mount}");
        }
    }

    /// A stick written before the rename is no longer looked for.
    ///
    /// The readers for `Havoc` and `Helix` folders are gone, so a drive that
    /// still carries one is treated as a drive with nothing on it: `layout`
    /// points at the Victor folder and the copy starts fresh beside the old
    /// one. Nothing is deleted - the old folder stays exactly where it is -
    /// but Victor will not read it. Asserted rather than assumed, because
    /// "reports an old stick as empty" is the cost of the strip and should
    /// fail loudly here if it ever becomes something worse.
    #[test]
    fn an_old_stick_is_ignored_rather_than_read() {
        let base = std::env::temp_dir().join(format!("victor-old-{}", std::process::id()));
        let old = base.join("Helix");
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("data.helix.json"), b"{}").unwrap();

        let (root, data, _) = layout(&base);
        assert_eq!(root, base.join(FOLDER), "the old folder is not adopted");
        assert_eq!(data.file_name().unwrap(), DATA_FILE);
        assert!(old.exists(), "and the old folder is left untouched");

        std::fs::remove_dir_all(&base).ok();
    }

    /// A clean drive gets the new names, because nothing is there to disagree.
    #[test]
    fn a_clean_drive_gets_the_new_names() {
        let base = std::env::temp_dir().join(format!("victor-clean-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();

        let (root, data, _) = layout(&base);
        assert_eq!(root, base.join(FOLDER));
        assert_eq!(data.file_name().unwrap(), DATA_FILE);

        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn the_data_file_is_never_written_outside_the_folder() {
        let (root, data, manifest) = layout(Path::new("/media/stick"));
        assert_eq!(data.parent().unwrap(), root);
        assert_eq!(manifest.parent().unwrap(), root);
    }
}
