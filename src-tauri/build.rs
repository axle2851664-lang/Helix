use std::process::Command;

/// The commit this shell was compiled from, or "unknown".
///
/// Paired with the same stamp in `vite.config.ts`. The frontend and the
/// shell are built at different moments by different tools, and when a
/// stale dev server serves an older frontend to a freshly compiled shell
/// the application opens, looks right, and misbehaves in ways that all
/// point at the code rather than at the mismatch. Comparing these two
/// answers that in one glance. See `src/platform/mismatch.ts`.
fn head_commit() -> String {
    Command::new("git")
        .args(["rev-parse", "HEAD"])
        .output()
        .ok()
        .filter(|out| out.status.success())
        .and_then(|out| String::from_utf8(out.stdout).ok())
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
        // No git, or not a checkout. Unknown is a fine answer; a guess is
        // not, because a wrong commit here would accuse working code.
        .unwrap_or_else(|| "unknown".to_string())
}

fn main() {
    println!("cargo:rustc-env=VICTOR_SHELL_COMMIT={}", head_commit());
    // Without this the stamp is cached with the build script's own output
    // and stops tracking the checkout it claims to describe.
    println!("cargo:rerun-if-changed=../.git/HEAD");
    tauri_build::build()
}
