//! Saving a copy of something Victor wrote, where the person can get at it.
//!
//! It only ever adds:
//!
//! - **Nothing is written over.** Where there is a file of that name already, the
//!   new one gets a number after it.
//! - **Only where Victor was pointed.** The same check as reading: the real
//!   folder, after links are followed, inside one the person gave him.
//! - **Words, and not programs.** What kind of file it may be is a short list.

use std::io::Write;
use std::path::{Path, PathBuf};

const KINDS: [&str; 8] = ["md", "txt", "csv", "tsv", "json", "yaml", "yml", "xml"];
const LARGEST: usize = 20 * 1024 * 1024;
/// Names that Windows keeps for itself, whatever comes after the dot.
const KEPT: [&str; 22] = [
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7",
    "lpt8", "lpt9",
];

fn fits(name: &str) -> Result<(String, String), String> {
    let name = name.trim().trim_end_matches('.');
    let bad = |c: char| c.is_control() || "<>:\"/\\|?*".contains(c);
    if name.is_empty() || name.starts_with('.') || name.chars().any(bad) || name.chars().count() > 180 {
        return Err("Windows would not take that as a name for a file.".into());
    }
    let (stem, kind) = name.rsplit_once('.').ok_or("It needs something after the dot, such as .md or .txt.")?;
    let kind = kind.to_lowercase();
    if !KINDS.contains(&kind.as_str()) {
        return Err(format!("I only save text files, and not .{kind} ones."));
    }
    let first = stem.split('.').next().unwrap_or("").trim().to_lowercase();
    if stem.trim().is_empty() || KEPT.contains(&first.as_str()) {
        return Err("Windows would not take that as a name for a file.".into());
    }
    Ok((stem.trim_end().to_string(), kind))
}

fn save(folder: &str, name: &str, text: &str, roots: Vec<String>) -> Result<String, String> {
    if text.len() > LARGEST {
        return Err("It is too large to save.".into());
    }
    let (stem, kind) = fits(name)?;
    let real = Path::new(folder).canonicalize().map_err(|_| "I could not find that folder.".to_string())?;
    let inside = roots.iter().filter(|root| !root.trim().is_empty()).any(|root| Path::new(root).canonicalize().map(|root| real.starts_with(&root)).unwrap_or(false));
    if !real.is_dir() || !inside {
        return Err("That is not a folder you have given me.".into());
    }
    for n in 1..1_000 {
        let called = if n == 1 { format!("{stem}.{kind}") } else { format!("{stem} ({n}).{kind}") };
        let at: PathBuf = real.join(called);
        // Made only if it is not there, in one step, so that nothing can slip in between.
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&at) {
            Ok(mut file) => {
                if let Err(error) = file.write_all(text.as_bytes()).and_then(|_| file.sync_all()) {
                    drop(file);
                    let _ = std::fs::remove_file(&at);
                    return Err(format!("It could not be saved: {error}"));
                }
                return Ok(at.to_string_lossy().trim_start_matches(r"\\?\").to_string());
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("It could not be saved: {error}")),
        }
    }
    Err("There are too many files of that name already.".into())
}

#[tauri::command]
pub async fn files_save(folder: String, name: String, text: String, roots: Vec<String>) -> Result<String, String> {
    crate::offload::off_thread_or(move || save(&folder, &name, &text, roots), Err("It could not be saved.".into())).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("victor-save-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("mine/inside")).unwrap();
        std::fs::create_dir_all(root.join("theirs")).unwrap();
        root
    }
    fn at(root: &Path, path: &str) -> String {
        root.join(path).to_string_lossy().to_string()
    }

    #[test]
    fn it_is_saved_and_never_over_another() {
        let root = folder("adds");
        let mine = vec![at(&root, "mine")];
        let first = save(&at(&root, "mine/inside"), "Salt in water.md", "one", mine.clone()).unwrap();
        let second = save(&at(&root, "mine/inside"), "Salt in water.md", "two", mine).unwrap();
        assert!(first.ends_with("Salt in water.md") && second.ends_with("Salt in water (2).md"));
        assert_eq!(std::fs::read_to_string(&first).unwrap(), "one");
        assert_eq!(std::fs::read_to_string(&second).unwrap(), "two");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn nowhere_else_and_no_programs() {
        let root = folder("refuses");
        let mine = vec![at(&root, "mine")];
        assert!(save(&at(&root, "theirs"), "a.md", "x", mine.clone()).is_err());
        assert!(save(&at(&root, "mine/../theirs"), "a.md", "x", mine.clone()).is_err());
        assert!(save(&at(&root, "mine"), "a.md", "x", vec![String::new()]).is_err());
        for name in ["a.exe", "a.bat", "a.ps1", "a", "", ".md", "../a.md", "..\\a.md", "con.md", "CON.a.md", "a:b.md", "a.md:stream.md"] {
            assert!(save(&at(&root, "mine"), name, "x", mine.clone()).is_err(), "{name}");
        }
        assert_eq!(std::fs::read_dir(root.join("theirs")).unwrap().count(), 0);
        let _ = std::fs::remove_dir_all(&root);
    }
}
