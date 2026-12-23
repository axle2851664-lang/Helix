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
pub async fn computer_lock() -> Result<(), ComputerError> {
    crate::offload::off_thread(computer_lock_blocking).await
}

fn computer_lock_blocking() -> Result<(), ComputerError> {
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
pub async fn computer_launch(program: String) -> Result<String, ComputerError> {
    crate::offload::off_thread(move || computer_launch_blocking(program)).await
}

fn computer_launch_blocking(program: String) -> Result<String, ComputerError> {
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
pub async fn computer_reveal(path: String, roots: Vec<String>) -> Result<(), ComputerError> {
    crate::offload::off_thread(move || computer_reveal_blocking(path, roots)).await
}

fn computer_reveal_blocking(path: String, roots: Vec<String>) -> Result<(), ComputerError> {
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

/// Bringing another application's window to the front.
///
/// WHY THIS NEEDS WIN32 AT ALL. Tauri can focus its own window and nothing
/// else; asking the operating system about somebody else's window is a
/// platform call, so this is the one place in the shell with a Windows-only
/// dependency. It is declared under `cfg(windows)` in `Cargo.toml`, so a
/// build anywhere else does not fetch it and does not need it.
///
/// MATCHED ON THE TITLE, LOOSELY, AND THAT IS A REAL LIMIT. There is no stable
/// handle for "the user's text editor": the title is what a person would name
/// and what Windows exposes. So the first visible window whose title contains
/// the text wins, which means "notes" can match a browser tab about notes. It
/// is stated rather than hidden, and the command answers with the title it
/// actually focused so the user can see what it chose.
///
/// WHAT WINDOWS MAY REFUSE. `SetForegroundWindow` is restricted: a process
/// without foreground rights gets a flashing taskbar button instead of a
/// raised window, and the call reports that honestly rather than failing. This
/// returns what the call said rather than assuming it worked, because "I
/// focused it" about a window that did not come forward is the kind of false
/// report this project keeps refusing to make.
#[cfg(target_os = "windows")]
mod win {
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, TRUE};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextLengthW, GetWindowTextW, IsWindowVisible, SetForegroundWindow,
        ShowWindow, SW_RESTORE,
    };

    struct Search {
        needle: String,
        found: Option<(HWND, String)>,
    }

    unsafe extern "system" fn visit(window: HWND, state: LPARAM) -> BOOL {
        let search = &mut *(state.0 as *mut Search);
        // Keep enumerating once a match is held: stopping early is an
        // optimisation, and the cost of a few more windows is nothing against
        // the cost of getting the unsafe exit condition wrong.
        if search.found.is_some() || !IsWindowVisible(window).as_bool() {
            return TRUE;
        }

        let length = GetWindowTextLengthW(window);
        if length <= 0 {
            return TRUE;
        }
        let mut buffer = vec![0u16; (length + 1) as usize];
        let written = GetWindowTextW(window, &mut buffer);
        if written <= 0 {
            return TRUE;
        }

        let title = String::from_utf16_lossy(&buffer[..written as usize]);
        if title.to_lowercase().contains(&search.needle) {
            search.found = Some((window, title));
        }
        TRUE
    }

    /// The first visible window matching, raised. Returns its title.
    pub fn focus(needle: &str) -> Result<String, String> {
        let mut search = Search {
            needle: needle.to_lowercase(),
            found: None,
        };

        unsafe {
            let _ = EnumWindows(
                Some(visit),
                LPARAM(&mut search as *mut Search as isize),
            );
        }

        let Some((window, title)) = search.found else {
            return Err(format!("No open window matches \"{needle}\"."));
        };

        unsafe {
            // Restore first: a minimised window that is brought forward
            // without this is focused and still not visible.
            let _ = ShowWindow(window, SW_RESTORE);
            if !SetForegroundWindow(window).as_bool() {
                return Err(format!(
                    "Windows would not bring \"{title}\" forward. It flashes in the taskbar instead - that is Windows' own rule about which process may steal focus."
                ));
            }
        }

        Ok(title)
    }
}

/// Bring a window to the front by part of its title.
#[tauri::command]
pub async fn computer_focus_window(title: String) -> Result<String, ComputerError> {
    crate::offload::off_thread(move || computer_focus_window_blocking(title)).await
}

/// Reads other windows' titles, which waits on those applications.
fn computer_focus_window_blocking(title: String) -> Result<String, ComputerError> {
    let needle = title.trim();
    // A blank match would take the first visible window on the desktop, which
    // is not a thing anybody asked for.
    if needle.len() < 2 {
        return Err(ComputerError::from(
            "Say which window - at least two characters of its title.".to_string(),
        ));
    }

    #[cfg(target_os = "windows")]
    {
        return win::focus(needle).map_err(ComputerError::from);
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err(ComputerError::from(
            "Focusing a window is only wired up for Windows.".to_string(),
        ))
    }
}

/// A window on the desktop, as the interface sees it.
///
/// Identified by its handle rather than by its title. The existing focus
/// command matches a title substring, which is right for "bring up my
/// browser" and wrong for everything below: moving a window issues many calls
/// a second while a hand drags it, and re-matching a substring each time can
/// land on a different window between one frame and the next. A handle names
/// one window or no window.
///
/// The handle crosses into the web view as a number, which means it comes back
/// as a number anyone could have written. It is therefore never used without
/// `IsWindow` first - see `resolve`.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWindow {
    /// The OS handle, as a number. Opaque to the interface.
    pub id: i64,
    pub title: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub state: String,
}

/// What a window may be asked to become.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum WindowState {
    Restored,
    Minimised,
    Maximised,
}

/// Parsed from the interface's string rather than taken as a number, so an
/// unknown value is refused instead of landing on whatever it happened to
/// index.
pub fn window_state_from(name: &str) -> Option<WindowState> {
    match name.trim().to_lowercase().as_str() {
        "restored" | "restore" | "normal" => Some(WindowState::Restored),
        "minimised" | "minimized" | "minimise" | "minimize" => Some(WindowState::Minimised),
        "maximised" | "maximized" | "maximise" | "maximize" => Some(WindowState::Maximised),
        _ => None,
    }
}

/// The smallest a window may be made.
///
/// A window dragged down to nothing cannot be grabbed again, by hand or by
/// mouse, and the only way back is the taskbar. A resize gesture that can
/// destroy its own target is not a resize gesture.
pub const MIN_WINDOW_SIZE: i32 = 120;

/// How much of a window must stay inside the desktop.
///
/// Not the whole window: dragging a window partly off the edge is ordinary
/// and useful. But a title bar pushed past the top is unreachable with a
/// mouse, and a window flung past the right edge is gone. This keeps a
/// grabbable strip on screen, for the same reason the spatial scene clamps
/// its objects.
pub const WINDOW_MARGIN: i32 = 80;

/// The bounds of the whole desktop, which may be several monitors wide and
/// may start at a negative coordinate when a monitor sits left of the main one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Desktop {
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
}

/// Where a window may actually be put, given where it was asked to go.
///
/// Pure, and tested, because this is the part that decides whether the result
/// is usable. The Win32 call that carries it out is not tested - there is no
/// Windows here - and that split is deliberate: the half that can lose a
/// window off the edge of the desktop is the half with tests.
pub fn place_window(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    desktop: Desktop,
) -> (i32, i32, i32, i32) {
    let w = width.max(MIN_WINDOW_SIZE).min(desktop.width.max(MIN_WINDOW_SIZE));
    let h = height.max(MIN_WINDOW_SIZE).min(desktop.height.max(MIN_WINDOW_SIZE));

    let right = desktop.left + desktop.width;
    let bottom = desktop.top + desktop.height;

    // Leave a grabbable strip inside each edge. The left bound allows the
    // window to hang off the right of the desktop by all but WINDOW_MARGIN,
    // and the right bound does the same on the other side.
    let min_x = desktop.left - (w - WINDOW_MARGIN).max(0);
    let max_x = right - WINDOW_MARGIN.min(w);
    // The top is not symmetrical: a title bar above the desktop cannot be
    // grabbed at all, so a window may never start higher than the desktop.
    let min_y = desktop.top;
    let max_y = bottom - WINDOW_MARGIN.min(h);

    (
        x.clamp(min_x.min(max_x), max_x.max(min_x)),
        y.clamp(min_y.min(max_y), max_y.max(min_y)),
        w,
        h,
    )
}

/// Whether a window belongs in the list the interface is shown.
///
/// Pure for the same reason as `place_window`: the decision is testable, the
/// enumeration is not. Victor's own windows are excluded - a gesture that
/// could fling Victor off the screen would take the thing recognising the
/// gesture with it.
pub fn is_listable(visible: bool, tool_window: bool, title_length: i32, own_process: bool) -> bool {
    visible && !tool_window && title_length > 0 && !own_process
}

#[cfg(target_os = "windows")]
mod winctl {
    use super::{is_listable, place_window, Desktop, DesktopWindow, WindowState, MIN_WINDOW_SIZE};
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT, TRUE};
    use windows::Win32::System::Threading::GetCurrentProcessId;
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetSystemMetrics, GetWindowLongW, GetWindowRect, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible, IsZoomed,
        SetWindowPos, ShowWindow, GWL_EXSTYLE, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN,
        SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SWP_NOACTIVATE, SWP_NOZORDER, SW_MAXIMIZE,
        SW_MINIMIZE, SW_RESTORE, WS_EX_TOOLWINDOW,
    };

    /// The desktop across every monitor, not just the primary one.
    pub fn desktop() -> Desktop {
        unsafe {
            Desktop {
                left: GetSystemMetrics(SM_XVIRTUALSCREEN),
                top: GetSystemMetrics(SM_YVIRTUALSCREEN),
                width: GetSystemMetrics(SM_CXVIRTUALSCREEN).max(MIN_WINDOW_SIZE),
                height: GetSystemMetrics(SM_CYVIRTUALSCREEN).max(MIN_WINDOW_SIZE),
            }
        }
    }

    /// Turn a number from the web view back into a window, or refuse.
    ///
    /// `IsWindow` is the whole point of this function. The id arrives as JSON
    /// from a web view, so it is an arbitrary integer until Windows says
    /// otherwise, and handing an arbitrary integer to `SetWindowPos` as a
    /// handle is not something to do on trust. A window that has closed since
    /// the list was taken fails here too, which is the same check.
    pub fn resolve(id: i64) -> Result<HWND, String> {
        let window = HWND(id as *mut core::ffi::c_void);
        let known = unsafe { IsWindow(window) }.as_bool();
        if !known {
            return Err("That window is no longer open.".to_string());
        }
        if own(window) {
            return Err("That is one of Victor's own windows.".to_string());
        }
        Ok(window)
    }

    fn own(window: HWND) -> bool {
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(window, Some(&mut pid)) };
        pid == unsafe { GetCurrentProcessId() }
    }

    fn title_of(window: HWND) -> String {
        let length = unsafe { GetWindowTextLengthW(window) };
        if length <= 0 {
            return String::new();
        }
        let mut buffer = vec![0u16; (length + 1) as usize];
        let written = unsafe { GetWindowTextW(window, &mut buffer) };
        if written <= 0 {
            return String::new();
        }
        String::from_utf16_lossy(&buffer[..written as usize])
    }

    fn state_of(window: HWND) -> &'static str {
        if unsafe { IsIconic(window) }.as_bool() {
            "minimised"
        } else if unsafe { IsZoomed(window) }.as_bool() {
            "maximised"
        } else {
            "restored"
        }
    }

    unsafe extern "system" fn collect(window: HWND, state: LPARAM) -> BOOL {
        let found = &mut *(state.0 as *mut Vec<DesktopWindow>);

        let ex_style = GetWindowLongW(window, GWL_EXSTYLE) as u32;
        let tool = ex_style & WS_EX_TOOLWINDOW.0 != 0;
        if !is_listable(
            IsWindowVisible(window).as_bool(),
            tool,
            GetWindowTextLengthW(window),
            own(window),
        ) {
            return TRUE;
        }

        let mut rect = RECT::default();
        if GetWindowRect(window, &mut rect).is_err() {
            return TRUE;
        }

        found.push(DesktopWindow {
            id: window.0 as i64,
            title: title_of(window),
            x: rect.left,
            y: rect.top,
            width: rect.right - rect.left,
            height: rect.bottom - rect.top,
            state: state_of(window).to_string(),
        });
        TRUE
    }

    pub fn list() -> Vec<DesktopWindow> {
        let mut found: Vec<DesktopWindow> = Vec::new();
        unsafe {
            let _ = EnumWindows(
                Some(collect),
                LPARAM(&mut found as *mut Vec<DesktopWindow> as isize),
            );
        }
        found
    }

    /// Move and resize in one call, because they are one call in Win32 and
    /// splitting them would make a drag that also resizes flicker.
    pub fn place(id: i64, x: i32, y: i32, width: i32, height: i32) -> Result<(), String> {
        let window = resolve(id)?;
        let (x, y, w, h) = place_window(x, y, width, height, desktop());

        // A maximised window ignores a move, and then reports a position it
        // was not given. Restore it first so the result matches the request.
        if unsafe { IsZoomed(window) }.as_bool() {
            let _ = unsafe { ShowWindow(window, SW_RESTORE) };
        }

        unsafe { SetWindowPos(window, None, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE) }
            .map_err(|error| format!("Windows refused to move that window: {error}"))
    }

    pub fn set_state(id: i64, state: WindowState) -> Result<(), String> {
        let window = resolve(id)?;
        let command = match state {
            WindowState::Restored => SW_RESTORE,
            WindowState::Minimised => SW_MINIMIZE,
            WindowState::Maximised => SW_MAXIMIZE,
        };
        // ShowWindow reports the window's *previous* visibility, not success,
        // so there is nothing here worth turning into an error.
        let _ = unsafe { ShowWindow(window, command) };
        Ok(())
    }
}

/// Every ordinary window open on the desktop.
///
/// Victor's own windows are left out, and so are tool windows and the many
/// invisible top-level windows Windows keeps around.
#[tauri::command]
pub async fn computer_list_windows() -> Result<Vec<DesktopWindow>, ComputerError> {
    crate::offload::off_thread(computer_list_windows_blocking).await
}

/*
  GetWindowTextW sends WM_GETTEXT to the owning process and waits for
  the reply. One hung application on the desktop would therefore hang
  VICTOR, through nothing Victor did wrong.
*/
fn computer_list_windows_blocking() -> Result<Vec<DesktopWindow>, ComputerError> {
    #[cfg(target_os = "windows")]
    {
        return Ok(winctl::list());
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err(ComputerError::from(
            "Listing desktop windows is only wired up for Windows.".to_string(),
        ))
    }
}

/// Move and resize one window, by the handle a listing gave.
#[tauri::command]
pub async fn computer_place_window(
    id: i64,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<(), ComputerError> {
    crate::offload::off_thread(move || computer_place_window_blocking(id, x, y, width, height)).await
}

fn computer_place_window_blocking(
    id: i64,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<(), ComputerError> {
    #[cfg(target_os = "windows")]
    {
        return winctl::place(id, x, y, width, height).map_err(ComputerError::from);
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (id, x, y, width, height);
        Err(ComputerError::from(
            "Moving a window is only wired up for Windows.".to_string(),
        ))
    }
}

/// Minimise, maximise or restore one window.
#[tauri::command]
pub async fn computer_set_window_state(id: i64, state: String) -> Result<(), ComputerError> {
    crate::offload::off_thread(move || computer_set_window_state_blocking(id, state)).await
}

fn computer_set_window_state_blocking(id: i64, state: String) -> Result<(), ComputerError> {
    let Some(wanted) = window_state_from(&state) else {
        return Err(ComputerError::from(format!(
            "\"{state}\" is not a window state. Use restored, minimised or maximised."
        )));
    };

    #[cfg(target_os = "windows")]
    {
        return winctl::set_state(id, wanted).map_err(ComputerError::from);
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (id, wanted);
        Err(ComputerError::from(
            "Changing a window's state is only wired up for Windows.".to_string(),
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

    const SCREEN: Desktop = Desktop {
        left: 0,
        top: 0,
        width: 1920,
        height: 1080,
    };

    /// A window dragged down to nothing cannot be grabbed again by hand or by
    /// mouse. A resize gesture that can destroy its own target is not one.
    #[test]
    fn a_window_cannot_be_shrunk_until_it_cannot_be_grabbed() {
        let (_, _, w, h) = place_window(100, 100, 2, 2, SCREEN);
        assert_eq!(w, MIN_WINDOW_SIZE);
        assert_eq!(h, MIN_WINDOW_SIZE);
    }

    /// Nor grown past the desktop it lives on.
    #[test]
    fn a_window_cannot_be_grown_past_the_desktop() {
        let (_, _, w, h) = place_window(0, 0, 99_999, 99_999, SCREEN);
        assert_eq!(w, SCREEN.width);
        assert_eq!(h, SCREEN.height);
    }

    /// Hanging off an edge is ordinary. Vanishing past it is not: what is
    /// kept on screen is a strip big enough to grab.
    #[test]
    fn a_window_keeps_a_grabbable_strip_on_screen() {
        let (x, _, _, _) = place_window(5000, 100, 400, 300, SCREEN);
        assert!(x < SCREEN.width, "a window may not start beyond the desktop");
        assert!(
            SCREEN.width - x >= WINDOW_MARGIN,
            "at least {WINDOW_MARGIN}px must remain on screen, got {}",
            SCREEN.width - x
        );

        let (far_left, _, _, _) = place_window(-5000, 100, 400, 300, SCREEN);
        assert!(
            far_left + 400 >= WINDOW_MARGIN,
            "the right edge must stay reachable, got {}",
            far_left + 400
        );
    }

    /// Asymmetric on purpose: a title bar above the desktop cannot be
    /// grabbed at all, so the top is a hard floor rather than a margin.
    #[test]
    fn a_window_is_never_pushed_above_the_desktop() {
        let (_, y, _, _) = place_window(100, -400, 400, 300, SCREEN);
        assert_eq!(y, SCREEN.top);
    }

    /// A monitor to the left of the main one gives the desktop a negative
    /// origin. Clamping to zero would make windows there unreachable.
    #[test]
    fn a_desktop_that_starts_left_of_zero_is_respected() {
        let wide = Desktop {
            left: -1920,
            top: 0,
            width: 3840,
            height: 1080,
        };
        let (x, _, _, _) = place_window(-1800, 10, 400, 300, wide);
        assert_eq!(x, -1800, "a position already on the desktop is left alone");
    }

    /// Victor's own windows are excluded. A gesture that could fling Victor
    /// off the screen would take the thing recognising the gesture with it.
    #[test]
    fn victors_own_windows_are_not_listed() {
        assert!(!is_listable(true, false, 12, true));
        assert!(is_listable(true, false, 12, false));
    }

    #[test]
    fn invisible_untitled_and_tool_windows_are_not_listed() {
        assert!(!is_listable(false, false, 12, false), "invisible");
        assert!(!is_listable(true, true, 12, false), "tool window");
        assert!(!is_listable(true, false, 0, false), "no title");
    }

    /// Parsed from a string so an unknown value is refused rather than
    /// landing on whatever it happened to index.
    #[test]
    fn only_real_window_states_are_accepted() {
        assert_eq!(window_state_from("minimise"), Some(WindowState::Minimised));
        assert_eq!(window_state_from("  Maximized "), Some(WindowState::Maximised));
        assert_eq!(window_state_from("restored"), Some(WindowState::Restored));
        assert_eq!(window_state_from("closed"), None);
        assert_eq!(window_state_from(""), None);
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
