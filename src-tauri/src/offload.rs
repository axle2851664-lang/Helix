//! Running blocking work somewhere other than the thread that draws Victor.
//!
//! A synchronous `#[tauri::command]` runs on the main thread, which is the
//! same thread that pumps the Windows message loop. Anything slow there
//! stops the window answering: no keystrokes, no close button, and
//! eventually "Victor is not responding" from Windows itself.
//!
//! That is not hypothetical. It is exactly what the brightness probe did -
//! a WMI query on the main thread, polled on a timer from startup, which
//! froze the whole application on every launch. This module exists so the
//! same mistake is made once rather than per file.
//!
//! WHAT COUNTS AS SLOW is wider than it looks. Waiting for a child process
//! to exit is obvious. Less obvious: `GetWindowTextW` against another
//! process's window sends it a message and waits for the reply, so reading
//! window titles hangs Victor for as long as some *other* application is
//! hung. Screen capture and accessibility queries are the same story.

/// Run fallible blocking work off the main thread.
///
/// A failure to run it at all is reported through the command's own error
/// type rather than swallowed, so "the check could not be run" never
/// arrives looking like "the check said no".
pub async fn off_thread<T, E, F>(work: F) -> Result<T, E>
where
    F: FnOnce() -> Result<T, E> + Send + 'static,
    T: Send + 'static,
    E: Send + 'static + From<String>,
{
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(result) => result,
        Err(error) => Err(E::from(format!("That could not be run: {error}"))),
    }
}

/// Run blocking work that has no error type, with a value to fall back to.
///
/// The fallback is for the case where the work could not be run at all.
/// It is a required argument rather than a default, because what "no
/// answer" means differs per command and silently returning an empty one
/// would read as a confident negative.
pub async fn off_thread_or<T, F>(work: F, fallback: T) -> T
where
    F: FnOnce() -> T + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .unwrap_or(fallback)
}
