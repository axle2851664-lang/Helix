//! Putting files in the Recycle Bin.
//!
//! The one thing in the shell that takes a file away, and the reasons it may:
//!
//! - **It can be got back.** Never deleted outright. A drive with no Recycle Bin
//!   is refused, and where a file is too large for it Windows itself asks.
//! - **Only where Victor was pointed.** The same check as reading: the real path,
//!   after links are followed, inside a folder the person gave him.
//! - **Files, one by one.** Not a folder, whose contents nobody has looked at.
//!
//! Asking first is done before this is reached, by `files.recycle`, every time.

use std::path::{Path, PathBuf};

use serde::Serialize;

const MOST: usize = 200;

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Recycled {
    /// Those that are gone from where they were.
    pub done: Vec<String>,
    /// And those that are not, each with why.
    pub left: Vec<(String, String)>,
}

/// Whether it may be taken away, and where it really is.
fn allowed(path: &str, roots: &[PathBuf]) -> Result<PathBuf, String> {
    let given = Path::new(path);
    let itself = std::fs::symlink_metadata(given).map_err(|_| "It is not there any more.".to_string())?;
    if itself.is_dir() {
        return Err("That is a folder. I only delete files.".into());
    }
    if !itself.is_file() {
        return Err("That is a shortcut to somewhere else, not a file.".into());
    }
    let real = given.canonicalize().map_err(|error| format!("I could not find it: {error}"))?;
    let inside = roots.iter().any(|root| root.canonicalize().map(|root| real.starts_with(&root)).unwrap_or(false));
    if !inside {
        return Err("It is not in a folder you have given me.".into());
    }
    Ok(real)
}

fn recycle(paths: Vec<String>, roots: Vec<String>) -> Recycled {
    let roots: Vec<PathBuf> = roots.into_iter().filter(|root| !root.trim().is_empty()).map(PathBuf::from).collect();
    let mut result = Recycled::default();
    for path in paths.into_iter().take(MOST) {
        match allowed(&path, &roots).and_then(|real| to_the_bin(&real)) {
            Ok(()) if !Path::new(&path).exists() => result.done.push(path),
            Ok(()) => result.left.push((path, "Windows did not take it.".into())),
            Err(why) => result.left.push((path, why)),
        }
    }
    result
}

#[cfg(target_os = "windows")]
fn to_the_bin(path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::GetDriveTypeW;
    use windows::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FOF_WANTNUKEWARNING, FO_DELETE, SHFILEOPSTRUCTW,
    };

    /// A disk that is part of the computer. The others have no Recycle Bin.
    const FIXED: u32 = 3;

    // `canonicalize` gives "\\?\C:\...", which this older call does not know.
    let plain = path.to_string_lossy().trim_start_matches(r"\\?\").to_string();
    if plain.starts_with("UNC") || plain.len() < 3 || plain.as_bytes()[1] != b':' {
        return Err("It is on another computer, which has no Recycle Bin to put it in.".into());
    }
    if plain.encode_utf16().count() >= 259 {
        return Err("Its name and folders together are too long for the Recycle Bin.".into());
    }
    let drive: Vec<u16> = plain[..3].encode_utf16().chain([0]).collect();
    if unsafe { GetDriveTypeW(PCWSTR(drive.as_ptr())) } != FIXED {
        return Err("That drive has no Recycle Bin, so it would be gone for good.".into());
    }

    // A list of one, which ends with an empty name.
    let from: Vec<u16> = Path::new(&plain).as_os_str().encode_wide().chain([0, 0]).collect();
    let mut operation = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: PCWSTR(from.as_ptr()),
        // It was asked about already. The last of these has Windows ask again
        // if it turns out that it would not go to the Recycle Bin.
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT | FOF_WANTNUKEWARNING).0 as u16,
        ..Default::default()
    };
    let code = unsafe { SHFileOperationW(&mut operation) };
    if operation.fAnyOperationsAborted.as_bool() {
        return Err("It was left where it is.".into());
    }
    match code {
        0 => Ok(()),
        0x20 => Err("Another program has it open.".into()),
        5 | 0x78 => Err("Windows will not let me delete that one.".into()),
        other => Err(format!("Windows would not delete it (code {other}).")),
    }
}

#[cfg(not(target_os = "windows"))]
fn to_the_bin(_: &Path) -> Result<(), String> {
    Err("Deleting is only wired up for Windows.".into())
}

#[tauri::command]
pub async fn files_recycle(paths: Vec<String>, roots: Vec<String>) -> Recycled {
    crate::offload::off_thread_or(move || recycle(paths, roots), Recycled::default()).await
}

/// Show the Recycle Bin, to put something back.
#[tauri::command]
pub async fn recycle_bin_open() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe").arg("shell:RecycleBinFolder").spawn().map(|_| ()).map_err(|error| format!("I could not open it: {error}"))
    }
    #[cfg(not(target_os = "windows"))]
    Err("Only on Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("victor-recycle-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("mine/inside")).unwrap();
        std::fs::create_dir_all(root.join("theirs")).unwrap();
        for file in ["mine/a.txt", "mine/inside/b.txt", "theirs/c.txt"] {
            std::fs::write(root.join(file), "words").unwrap();
        }
        root
    }
    fn at(root: &Path, path: &str) -> String {
        root.join(path).to_string_lossy().to_string()
    }

    #[test]
    fn nothing_outside_the_folders_and_no_folder_is_touched() {
        let root = folder("refuses");
        let mine = vec![at(&root, "mine")];
        let asked = vec![at(&root, "theirs/c.txt"), at(&root, "mine/inside"), at(&root, "mine"), at(&root, "mine/../theirs/c.txt"), at(&root, "mine/none.txt")];
        let result = recycle(asked, mine);
        assert!(result.done.is_empty());
        assert_eq!(result.left.len(), 5);
        assert!(result.left[0].1.contains("not in a folder you have given me"));
        assert!(result.left[1].1.contains("only delete files"));
        assert!(result.left[3].1.contains("not in a folder you have given me"));
        assert!(result.left[4].1.contains("not there any more"));
        assert!(root.join("theirs/c.txt").exists() && root.join("mine/inside/b.txt").exists());
        // And with no folders given, nothing at all.
        assert_eq!(recycle(vec![at(&root, "mine/a.txt")], vec![String::new()]).done.len(), 0);
        let _ = std::fs::remove_dir_all(&root);
    }

    /// Really done, in a Windows with a real bin.
    #[cfg(target_os = "windows")]
    #[test]
    fn a_file_goes_to_the_bin_and_only_that_one() {
        let root = folder("does");
        let result = recycle(vec![at(&root, "mine/a.txt")], vec![at(&root, "mine")]);
        assert_eq!(result.done, vec![at(&root, "mine/a.txt")], "{:?}", result.left);
        assert!(!root.join("mine/a.txt").exists());
        assert!(root.join("mine/inside/b.txt").exists());
        let _ = std::fs::remove_dir_all(&root);
    }
}
