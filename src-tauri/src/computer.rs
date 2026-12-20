//! Acting on this computer, through a few named doors and no general one.
//!
//! WHAT THIS REFUSES TO BE. `lib.rs` opens by saying the shell must not become
//! a general escape hatch - named commands with narrow shapes, not a filesystem
//! and not a shell. That rule is the whole design of this module, because
//! "control the computer" is exactly the request that tempts you to break it.
//! There is no command here that runs a string. Every process this starts has a
//! fixed program and a fixed argument shape; the only thing that varies is a
//! value that has been validated first.
//!
//! WHY THAT MATTERS MORE HERE THAN ANYWHERE ELSE. The text that reaches Victor
//! is not all written by the user. A web page it summarised, a document it
//! read, a model's own output - any of those can propose a path or a program
//! name. A shell command assembled from that is remote code execution with
//! extra steps. So the untrusted part never becomes an argument without being
//! checked against something fixed.
//!
//! WHAT GATES IT. `SYSTEM_ACTIONS`, which already existed: high risk,
//! `alwaysConfirm`, and a second gate the operating system itself holds. These
//! commands are the thing that permission was written for, and every one of
//! them goes through the action pipeline rather than being called directly from
//! the web view.
//!
//! WHAT IS NOT VERIFIED. None of this has been run on Windows. The Tauri crate
//! cannot be compiled in the environment this was written in, so the process
//! calls are written from documentation and reviewed, not executed. The parts
//! that decide *whether* to act - the path check and the program table - are
//! pure and tested; the parts that act are not. That is the honest split, and
//! the dangerous half is the tested one.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct ComputerError {
    pub message: String,
}

impl From<String> for ComputerError {
    fn from(message: String) -> Self {
        ComputerError { message }
    }
}

/// Programs Victor may start, by a key it does not invent.
///
/// A table rather than a path, because a program name is exactly the kind of
/// value that arrives from somewhere untrusted. Victor can open Notepad
/// because this list says Notepad, not because something in a document said so.
///
/// Each entry is the program as the operating system resolves it - no path, so
/// nothing here depends on a Windows install location, and no arguments, so
/// there is nothing to inject into.
const PROGRAMS: &[(&str, &str, &str)] = &[
    // (key, windows program, label)
    ("notepad", "notepad.exe", "Notepad"),
    ("calculator", "calc.exe", "Calculator"),
    ("explorer", "explorer.exe", "File Explorer"),
    ("settings", "ms-settings:", "Windows Settings"),
    ("task-manager", "taskmgr.exe", "Task Manager"),
];

/// What Victor can be asked to start. Keys and labels, for the interface.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Program {
    pub key: String,
    pub label: String,
}

#[tauri::command]
pub fn computer_programs() -> Vec<Program> {
    PROGRAMS
        .iter()
        .map(|(key, _, label)| Program {
            key: (*key).to_string(),
            label: (*label).to_string(),
        })
        .collect()
}

fn program_for(key: &str) -> Option<&'static str> {
    PROGRAMS
        .iter()
        .find(|(name, _, _)| *name == key)
        .map(|(_, program, _)| *program)
}

/// Is this path one Victor may point a file manager at?
///
/// Inside one of the roots it was given, with `..` resolved rather than
/// trusted. The check is on the canonical path, because `C:\Victor\..\Windows`
/// is a path inside a permitted root right up until the moment it is opened.
///
/// A path that cannot be canonicalised is refused. That usually means it does
/// not exist, and opening a file manager at a path nobody can resolve is at
/// best useless - but it is also the case where the check cannot be made, and
/// an unmade check has to fail closed.
pub fn within_roots(candidate: &Path, roots: &[PathBuf]) -> bool {
    let Ok(resolved) = candidate.canonicalize() else {
        return false;
    };
    roots.iter().any(|root| {
        root.canonicalize()
            .map(|base| resolved.starts_with(base))
            .unwrap_or(false)
    })
}

/// Lock the screen.
///
/// The one command here with no input at all, and so nothing to validate: a
/// fixed program with fixed arguments. It is also the one whose worst case is
/// mild - the user types their Windows password - which is why it is the first.
#[tauri::command]
pub fn computer_lock() -> Result<(), ComputerError> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32.exe")
            .args(["user32.dll,LockWorkStation"])
            .spawn()
            .map_err(|error| ComputerError::from(format!("Could not lock the screen: {error}")))?;
        return Ok(());
    }

    #[cfg(not(target_os = "windows"))]
    {
        // Said rather than silently doing nothing: a lock that reports success
        // and leaves the screen open is the worst possible answer here.
        Err(ComputerError::from(
            "Locking the screen is only wired up for Windows.".to_string(),
        ))
    }
}

/// Start one of the programs in the table above.
#[tauri::command]
pub fn computer_launch(program: String) -> Result<String, ComputerError> {
    let resolved = program_for(&program).ok_or_else(|| {
        // Names the refusal rather than the list: what Victor can open is a
        // question for `computer_programs`, and an error is not a menu.
        ComputerError::from(format!("Victor has no entry for opening \"{program}\"."))
    })?;

    #[cfg(target_os = "windows")]
    {
        // `cmd /c start` would be a shell. This is the program, directly, with
        // no arguments - so there is nothing for a value to be injected into.
        std::process::Command::new(resolved)
            .spawn()
            .map_err(|error| ComputerError::from(format!("Could not open {program}: {error}")))?;
        return Ok(resolved.to_string());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = resolved;
        Err(ComputerError::from(
            "Opening applications is only wired up for Windows.".to_string(),
        ))
    }
}

/// Show a file or folder in the file manager.
///
/// The path is checked against the roots the caller supplies - Victor's own
/// folders and whatever the user configured - before anything is started. The
/// caller passes the roots rather than this module deciding them, so the list
/// lives with the settings that define it instead of being duplicated here.
#[tauri::command]
pub fn computer_reveal(path: String, roots: Vec<String>) -> Result<(), ComputerError> {
    let target = PathBuf::from(&path);
    let allowed: Vec<PathBuf> = roots.into_iter().map(PathBuf::from).collect();

    if allowed.is_empty() {
        return Err(ComputerError::from(
            "Victor has no folders it is allowed to open.".to_string(),
        ));
    }

    if !within_roots(&target, &allowed) {
        return Err(ComputerError::from(format!(
            "{path} is outside the folders Victor may open."
        )));
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&target)
            .spawn()
            .map_err(|error| ComputerError::from(format!("Could not open {path}: {error}")))?;
        return Ok(());
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err(ComputerError::from(
            "Opening a folder is only wired up for Windows.".to_string(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("victor-computer-{label}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn only_known_programs_resolve() {
        assert_eq!(program_for("notepad"), Some("notepad.exe"));
        assert_eq!(program_for("calculator"), Some("calc.exe"));
    }

    /// The guard that keeps this from being a shell. A program name is exactly
    /// the kind of value that arrives from a document or a model.
    #[test]
    fn an_unknown_program_is_refused_rather_than_run() {
        for name in [
            "cmd.exe",
            "powershell",
            "notepad.exe",
            "../../../windows/system32/cmd.exe",
            "notepad & calc",
            "",
        ] {
            assert_eq!(program_for(name), None, "{name}");
        }
    }

    #[test]
    fn a_path_inside_a_root_is_allowed() {
        let root = temp("inside");
        let file = root.join("note.txt");
        std::fs::write(&file, b"x").unwrap();

        assert!(within_roots(&file, &[root.clone()]));
        assert!(within_roots(&root, &[root.clone()]));

        std::fs::remove_dir_all(&root).ok();
    }

    /// `C:\Victor\..\Windows` is inside a permitted root right up until it is
    /// resolved, which is why the check is on the canonical path.
    #[test]
    fn a_path_that_climbs_out_is_refused() {
        let root = temp("climb");
        let inner = root.join("inner");
        std::fs::create_dir_all(&inner).unwrap();

        // Resolves to the parent of the root, so it must not pass.
        let escape = inner.join("..").join("..");
        assert!(!within_roots(&escape, &[root.clone()]));

        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn a_path_outside_every_root_is_refused() {
        let root = temp("outside-a");
        let other = temp("outside-b");
        let file = other.join("note.txt");
        std::fs::write(&file, b"x").unwrap();

        assert!(!within_roots(&file, &[root.clone()]));

        std::fs::remove_dir_all(&root).ok();
        std::fs::remove_dir_all(&other).ok();
    }

    /// An unmade check has to fail closed.
    #[test]
    fn a_path_that_cannot_be_resolved_is_refused() {
        let root = temp("missing");
        assert!(!within_roots(&root.join("does-not-exist"), &[root.clone()]));
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn no_roots_means_nothing_is_allowed() {
        let root = temp("noroots");
        let file = root.join("note.txt");
        std::fs::write(&file, b"x").unwrap();

        assert!(!within_roots(&file, &[]));

        std::fs::remove_dir_all(&root).ok();
    }
}
