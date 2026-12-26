//! Bringing the desktop app's data folder across from the name it had before.
//!
//! The system names that folder after the application's identifier, so renaming
//! the application would otherwise start it empty with everything still sitting
//! beside it. This is the only place in the shell the old name appears.

use std::path::{Path, PathBuf};

const PREVIOUS: &str = "com.helix.assistant";
const CURRENT: &str = "com.victor.assistant";

/// Where the web view keeps each application's folder.
fn data_home() -> Option<PathBuf> {
    let from = |name: &str| std::env::var_os(name).filter(|value| !value.is_empty()).map(PathBuf::from);
    if cfg!(windows) {
        from("LOCALAPPDATA")
    } else if cfg!(target_os = "macos") {
        from("HOME").map(|home| home.join("Library/WebKit"))
    } else {
        from("XDG_DATA_HOME").or_else(|| from("HOME").map(|home| home.join(".local/share")))
    }
}

/// Rename the old folder, once, before any window opens it.
pub fn adopt_data_folder() -> Result<(), String> {
    data_home().map_or(Ok(()), |home| adopt(&home))
}

fn adopt(home: &Path) -> Result<(), String> {
    let (old, new) = (home.join(PREVIOUS), home.join(CURRENT));
    if new.exists() || !old.exists() {
        return Ok(());
    }
    std::fs::rename(&old, &new).map_err(|error| {
        format!(
            "Victor could not move its data from {} to {}: {error}. \
             Close any other window of it and start again. Nothing has been changed.",
            old.display(),
            new.display()
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home(name: &str) -> PathBuf {
        let home = std::env::temp_dir().join(format!("victor-adopt-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        std::fs::create_dir_all(&home).unwrap();
        home
    }

    #[test]
    fn brings_the_old_folder_across_with_what_is_in_it() {
        let home = home("moves");
        std::fs::create_dir(home.join(PREVIOUS)).unwrap();
        std::fs::write(home.join(PREVIOUS).join("memory"), "kept").unwrap();
        adopt(&home).unwrap();
        assert_eq!(std::fs::read_to_string(home.join(CURRENT).join("memory")).unwrap(), "kept");
        assert!(!home.join(PREVIOUS).exists());
        adopt(&home).unwrap();
    }

    #[test]
    fn never_replaces_a_folder_already_in_use() {
        let home = home("keeps");
        for name in [PREVIOUS, CURRENT] {
            std::fs::create_dir(home.join(name)).unwrap();
            std::fs::write(home.join(name).join("whose"), name).unwrap();
        }
        adopt(&home).unwrap();
        assert_eq!(std::fs::read_to_string(home.join(CURRENT).join("whose")).unwrap(), CURRENT);
    }

    #[test]
    fn a_first_run_has_nothing_to_move() {
        adopt(&home("fresh")).unwrap();
    }
}
