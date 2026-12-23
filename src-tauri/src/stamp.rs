//! What this shell was built from, so a mismatched frontend can be seen.
//!
//! The counterpart lives in `vite.config.ts`. See `src/platform/mismatch.ts`
//! for why the comparison is worth making at all.

/// The commit this shell was compiled from, or "unknown".
///
/// Baked in by `build.rs` at compile time. It cannot be wrong about the
/// running binary: a newer checkout that has not been compiled is, by
/// definition, not what is running.
#[tauri::command]
pub fn shell_commit() -> String {
    env!("VICTOR_SHELL_COMMIT").to_string()
}
