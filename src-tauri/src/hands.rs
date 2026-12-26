//! Moving the mouse and pressing keys on the real desktop, and stopping.
//!
//! NOTHING MOVES OUTSIDE A SESSION. `hands_begin` hands out a number and every
//! movement has to carry it. When the session ends, or is stopped, the number
//! is dead and whatever was still queued up is refused at the next step. So
//! "stop" does not have to find and cancel anything: everything finds out for
//! itself, before its next key or click.
//!
//! THREE THINGS STOP HIM, AND ANY ONE IS ENOUGH.
//!   Ctrl+Alt+Esc, wherever the focus is. Registered only while he is moving
//!   things, so the shortcut belongs to nobody the rest of the time.
//!   Taking the mouse. If the pointer is not where he left it, a person has
//!   moved it, and a person with their hand on the mouse outranks him.
//!   The stop button in Victor.
//! Stopping lets go of every key and button first, because a Ctrl that stays
//! down after its owner has stopped is a broken keyboard.
//!
//! HE NEVER TYPES WHERE TYPING IS RUNNING. A command window, the Run box and
//! the registry editor turn text into actions, and text reaching Victor may
//! have come off a web page. Refused here, whoever asks, because a rule about
//! where the danger is belongs next to the thing that is dangerous. Password
//! boxes are refused too.
//!
//! HE NEVER CLICKS THROUGH. Before a click lands, the window under the point
//! has to be the window that was meant. Something that popped up in between
//! gets the click refused rather than delivered.

use serde::Serialize;

use crate::computer::ComputerError;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Control {
    pub active: bool,
    /// Why the last session ended early. Empty when it simply finished.
    pub stopped: String,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}

/// Programs that act on what is typed into them.
const RUNS_WHAT_IS_TYPED: &[&str] = &[
    "cmd.exe", "powershell.exe", "pwsh.exe", "powershell_ise.exe", "windowsterminal.exe",
    "wt.exe", "conhost.exe", "openconsole.exe", "wsl.exe", "bash.exe", "mintty.exe",
    "regedit.exe", "mmc.exe", "wmic.exe", "alacritty.exe", "wezterm-gui.exe",
];

/// Whether text may be typed here. The refusal is a whole sentence.
pub fn may_type_into(app: &str, title: &str) -> Result<(), String> {
    if RUNS_WHAT_IS_TYPED.contains(&app) {
        return Err(format!(
            "I do not type into {app}. What is typed there is run, so that one stays yours."
        ));
    }
    // The Run box has no program of its own: it is a window of Explorer's.
    if app == "explorer.exe" && title == "Run" {
        return Err("I do not type into the Run box. What is typed there is run.".into());
    }
    if crate::screen::never_shown(app, &[]) {
        return Err("That is one of the applications I never touch.".into());
    }
    if app.is_empty() {
        return Err(
            "Windows will not tell me what that window is, usually because it is running as administrator. I leave those alone."
                .into(),
        );
    }
    Ok(())
}

/// A key by the name a person uses.
pub fn key_code(name: &str) -> Option<u16> {
    let name = name.trim().to_lowercase();
    Some(match name.as_str() {
        "ctrl" | "control" => 0x11,
        "alt" => 0x12,
        "shift" => 0x10,
        "enter" | "return" => 0x0D,
        "escape" | "esc" => 0x1B,
        "tab" => 0x09,
        "space" | "spacebar" => 0x20,
        "backspace" => 0x08,
        "delete" | "del" => 0x2E,
        "insert" => 0x2D,
        "home" => 0x24,
        "end" => 0x23,
        "pageup" | "page up" => 0x21,
        "pagedown" | "page down" => 0x22,
        "left" | "left arrow" => 0x25,
        "up" | "up arrow" => 0x26,
        "right" | "right arrow" => 0x27,
        "down" | "down arrow" => 0x28,
        _ => {
            let mut letters = name.chars();
            match (letters.next(), letters.next()) {
                (Some(one), None) if one.is_ascii_alphanumeric() => {
                    one.to_ascii_uppercase() as u16
                }
                (Some('f'), Some(_)) => {
                    let number: u16 = name[1..].parse().ok()?;
                    (1..=12).contains(&number).then_some(0x6F + number)?
                }
                _ => return None,
            }
        }
    })
}

/// "ctrl+shift+t" as the keys to hold and the one to press.
///
/// The Windows key is not here. Win+R opens a box that runs what is typed, and
/// Win+L locks the person out; nothing Victor does needs either.
pub fn chord(keys: &str) -> Result<(Vec<u16>, u16), String> {
    let parts: Vec<&str> = keys.split('+').map(str::trim).filter(|part| !part.is_empty()).collect();
    let Some((last, held)) = parts.split_last() else {
        return Err("Say which key.".into());
    };
    let mut hold = Vec::new();
    for part in held {
        match key_code(part) {
            Some(code @ (0x10 | 0x11 | 0x12)) => hold.push(code),
            _ => return Err(format!("\"{part}\" is not a key I can hold down.")),
        }
    }
    let press = key_code(last).ok_or_else(|| format!("I do not know a key called \"{last}\"."))?;
    if hold.contains(&0x11) && hold.contains(&0x12) && press == 0x2E {
        return Err("Ctrl+Alt+Delete belongs to Windows.".into());
    }
    Ok((hold, press))
}

/// Has a person moved the mouse since Victor last put it somewhere?
///
/// A few pixels are allowed for a desk being knocked and for the rounding
/// Windows does on a scaled screen.
pub fn taken(left_at: Option<Point>, now: Point) -> bool {
    left_at.is_some_and(|there| (there.x - now.x).abs() > 6 || (there.y - now.y).abs() > 6)
}

#[tauri::command]
pub fn hands_begin(app: tauri::AppHandle) -> Result<u64, ComputerError> {
    platform::begin(move |reason| {
        use tauri::Emitter;
        let _ = app.emit("hands:stopped", reason);
    })
    .map_err(ComputerError::from)
}

#[tauri::command]
pub fn hands_end(session: u64) {
    platform::end(session);
}

/// Everything, now. No session number: anybody may stop him.
#[tauri::command]
pub fn hands_stop() {
    platform::stop("you stopped me");
}

#[tauri::command]
pub fn hands_status() -> Control {
    platform::status()
}

#[tauri::command]
pub async fn hands_pointer() -> Result<Point, ComputerError> {
    crate::offload::off_thread(|| platform::pointer().map_err(ComputerError::from)).await
}

#[tauri::command]
pub async fn hands_move(session: u64, x: i32, y: i32) -> Result<Point, ComputerError> {
    crate::offload::off_thread(move || platform::go(session, x, y).map_err(ComputerError::from))
        .await
}

/// Click a point, but only if it is still `window` that is there.
#[tauri::command]
pub async fn hands_click(
    session: u64,
    window: i64,
    x: i32,
    y: i32,
    button: String,
    count: u32,
) -> Result<(), ComputerError> {
    crate::offload::off_thread(move || {
        platform::click(session, window, x, y, &button, count).map_err(ComputerError::from)
    })
    .await
}

#[tauri::command]
pub async fn hands_drag(
    session: u64,
    window: i64,
    from_x: i32,
    from_y: i32,
    to_x: i32,
    to_y: i32,
) -> Result<(), ComputerError> {
    crate::offload::off_thread(move || {
        platform::drag(session, window, Point { x: from_x, y: from_y }, Point { x: to_x, y: to_y })
            .map_err(ComputerError::from)
    })
    .await
}

/// Positive is up, in notches of a wheel.
#[tauri::command]
pub async fn hands_scroll(session: u64, window: i64, notches: i32) -> Result<(), ComputerError> {
    crate::offload::off_thread(move || {
        platform::scroll(session, window, notches).map_err(ComputerError::from)
    })
    .await
}

/// Type into `window`, which has to be in front.
#[tauri::command]
pub async fn hands_type(session: u64, window: i64, text: String) -> Result<(), ComputerError> {
    crate::offload::off_thread(move || {
        platform::type_text(session, window, &text).map_err(ComputerError::from)
    })
    .await
}

#[tauri::command]
pub async fn hands_press(session: u64, window: i64, keys: String) -> Result<(), ComputerError> {
    crate::offload::off_thread(move || {
        platform::press(session, window, &keys).map_err(ComputerError::from)
    })
    .await
}

#[cfg(windows)]
pub mod platform {
    use super::{chord, may_type_into, taken, Control, Point};
    use crate::desktop::platform::{app_of, in_front, pid_of, resolve, title_of};
    use std::mem::size_of;
    use std::sync::Mutex;
    use std::time::Duration;
    use windows::Win32::Foundation::{HWND, POINT};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        MapVirtualKeyW, RegisterHotKey, SendInput, UnregisterHotKey, INPUT, INPUT_0,
        INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY,
        KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MAPVK_VK_TO_VSC, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT,
        MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP,
        MOUSEEVENTF_WHEEL, MOUSEINPUT, MOUSE_EVENT_FLAGS, VIRTUAL_KEY, VK_CONTROL, VK_ESCAPE,
        VK_MENU, VK_SHIFT,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetAncestor, GetCursorPos, GetForegroundWindow, PeekMessageW, SetCursorPos,
        ShowWindow, WindowFromPoint, GA_ROOT, MSG, PM_REMOVE, SW_HIDE, SW_SHOWNOACTIVATE,
        WHEEL_DELTA, WM_HOTKEY,
    };

    type Told = Box<dyn Fn(String) + Send>;

    struct State {
        /// The live session, or 0.
        session: u64,
        next: u64,
        stopped: String,
        /// Where he last put the pointer. None until he has moved it.
        left_at: Option<Point>,
        told: Option<Told>,
    }

    static STATE: Mutex<State> =
        Mutex::new(State { session: 0, next: 1, stopped: String::new(), left_at: None, told: None });

    fn state() -> std::sync::MutexGuard<'static, State> {
        // A panic elsewhere must not leave the stop button unable to stop.
        STATE.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn status() -> Control {
        let now = state();
        Control { active: now.session != 0, stopped: now.stopped.clone() }
    }

    pub fn begin(told: impl Fn(String) + Send + 'static) -> Result<u64, String> {
        let session = {
            let mut now = state();
            if now.session != 0 {
                return Err("I am already in the middle of something on your desktop.".into());
            }
            now.session = now.next;
            now.next += 1;
            now.stopped.clear();
            now.left_at = None;
            now.told = Some(Box::new(told));
            now.session
        };
        watch_for_the_stop_key(session);
        Ok(session)
    }

    pub fn end(session: u64) {
        let mut now = state();
        if now.session == session {
            now.session = 0;
            now.told = None;
        }
    }

    pub fn stop(reason: &str) {
        let told = {
            let mut now = state();
            if now.session == 0 {
                return;
            }
            now.session = 0;
            now.stopped = reason.to_string();
            now.told.take()
        };
        let_go();
        if let Some(told) = told {
            told(reason.to_string());
        }
    }

    /// Ctrl+Alt+Esc, heard whatever has the focus, for as long as this session
    /// is alive and not a moment longer.
    fn watch_for_the_stop_key(session: u64) {
        std::thread::spawn(move || unsafe {
            let id = 0x5649;
            let held = RegisterHotKey(
                None,
                id,
                MOD_CONTROL | MOD_ALT | MOD_NOREPEAT,
                u32::from(VK_ESCAPE.0),
            )
            .is_ok();
            while state().session == session {
                let mut message = MSG::default();
                while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                    if message.message == WM_HOTKEY {
                        stop("you pressed Ctrl+Alt+Esc");
                    }
                }
                std::thread::sleep(Duration::from_millis(15));
            }
            if held {
                let _ = UnregisterHotKey(None, id);
            }
        });
    }

    /// Asked before every single key and click.
    pub fn still_mine(session: u64) -> Result<(), String> {
        let (live, stopped, left_at) = {
            let now = state();
            (now.session == session && session != 0, now.stopped.clone(), now.left_at)
        };
        if !live {
            return Err(if stopped.is_empty() {
                "That was already finished.".into()
            } else {
                format!("Stopped, because {stopped}.")
            });
        }
        if taken(left_at, pointer()?) {
            stop("you took the mouse");
            return Err("Stopped, because you took the mouse.".into());
        }
        Ok(())
    }

    pub fn pointer() -> Result<Point, String> {
        let mut at = POINT::default();
        unsafe { GetCursorPos(&mut at) }
            .map_err(|error| format!("Windows would not say where the pointer is: {error}"))?;
        Ok(Point { x: at.x, y: at.y })
    }

    fn send(inputs: &[INPUT]) -> Result<(), String> {
        let sent = unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
        if sent as usize != inputs.len() {
            // What happens when the window in front is running as
            // administrator. Windows does not let an ordinary program drive it.
            return Err(
                "Windows blocked that. The window in front is probably running as administrator."
                    .into(),
            );
        }
        Ok(())
    }

    fn key(code: u16, up: bool) -> INPUT {
        let mut flags = KEYBD_EVENT_FLAGS(0);
        if up {
            flags |= KEYEVENTF_KEYUP;
        }
        // The arrows and their neighbours share codes with the number pad.
        if matches!(code, 0x21..=0x28 | 0x2D | 0x2E) {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(code),
                    wScan: unsafe { MapVirtualKeyW(u32::from(code), MAPVK_VK_TO_VSC) } as u16,
                    dwFlags: flags,
                    ..Default::default()
                },
            },
        }
    }

    fn letter(unit: u16, up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wScan: unit,
                    dwFlags: if up { KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } else { KEYEVENTF_UNICODE },
                    ..Default::default()
                },
            },
        }
    }

    fn mouse(flags: MOUSE_EVENT_FLAGS, data: i32) -> INPUT {
        INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT { mouseData: data as u32, dwFlags: flags, ..Default::default() },
            },
        }
    }

    fn let_go() {
        let _ = send(&[
            key(VK_CONTROL.0, true),
            key(VK_MENU.0, true),
            key(VK_SHIFT.0, true),
            mouse(MOUSEEVENTF_LEFTUP, 0),
        ]);
    }

    pub fn go(session: u64, x: i32, y: i32) -> Result<Point, String> {
        still_mine(session)?;
        unsafe { SetCursorPos(x, y) }
            .map_err(|error| format!("Windows would not move the pointer: {error}"))?;
        // Where it went, which at the edge of the screen is not where it was
        // sent. Remembering the request would look like a person moving it.
        let now = pointer()?;
        state().left_at = Some(now);
        Ok(now)
    }

    fn meant(window: HWND, at: Point) -> Result<(), String> {
        let under = unsafe { GetAncestor(WindowFromPoint(POINT { x: at.x, y: at.y }), GA_ROOT) };
        if under != window {
            return Err("Something else is in the way there, so I did not click.".into());
        }
        Ok(())
    }

    /// One of Victor's own windows, out of the way until this is dropped.
    ///
    /// The sphere and the side chat stay on top of everything, so they can be
    /// lying over the very thing he was asked to click.
    struct SteppedAside(HWND);

    impl SteppedAside {
        fn from(at: Point) -> Option<Self> {
            let under = unsafe { GetAncestor(WindowFromPoint(POINT { x: at.x, y: at.y }), GA_ROOT) };
            if under.0.is_null() || pid_of(under) != std::process::id() {
                return None;
            }
            let _ = unsafe { ShowWindow(under, SW_HIDE) };
            std::thread::sleep(Duration::from_millis(60));
            Some(SteppedAside(under))
        }
    }

    impl Drop for SteppedAside {
        fn drop(&mut self) {
            // Without taking the focus back from what was just clicked.
            let _ = unsafe { ShowWindow(self.0, SW_SHOWNOACTIVATE) };
        }
    }

    pub fn click(session: u64, id: i64, x: i32, y: i32, button: &str, count: u32) -> Result<(), String> {
        let window = resolve(id)?;
        let (down, up) = match button {
            "left" => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
            "right" => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
            other => return Err(format!("There is no \"{other}\" mouse button.")),
        };
        let at = go(session, x, y)?;
        // Near enough, not exact: Windows rounds on a scaled screen.
        if taken(Some(Point { x, y }), at) {
            return Err(format!("That is off the edge of the screen ({x}, {y})."));
        }
        std::thread::sleep(Duration::from_millis(40));
        still_mine(session)?;
        let _aside = SteppedAside::from(at);
        meant(window, at)?;
        for _ in 0..count.clamp(1, 2) {
            send(&[mouse(down, 0), mouse(up, 0)])?;
        }
        Ok(())
    }

    pub fn drag(session: u64, id: i64, from: Point, to: Point) -> Result<(), String> {
        let window = resolve(id)?;
        let at = go(session, from.x, from.y)?;
        let _aside = SteppedAside::from(at);
        meant(window, at)?;
        send(&[mouse(MOUSEEVENTF_LEFTDOWN, 0)])?;
        // In steps: applications decide something is being dragged by seeing
        // it move, and a pointer that jumps has not moved.
        let result = (1..=20).try_for_each(|step| {
            std::thread::sleep(Duration::from_millis(12));
            go(
                session,
                from.x + (to.x - from.x) * step / 20,
                from.y + (to.y - from.y) * step / 20,
            )
            .map(|_| ())
        });
        // Let go whatever happened, or the button stays down for the person.
        send(&[mouse(MOUSEEVENTF_LEFTUP, 0)])?;
        result
    }

    pub fn scroll(session: u64, id: i64, notches: i32) -> Result<(), String> {
        let window = resolve(id)?;
        still_mine(session)?;
        if !in_front(window) {
            return Err("That window is not in front.".into());
        }
        for _ in 0..notches.unsigned_abs().min(30) {
            still_mine(session)?;
            send(&[mouse(MOUSEEVENTF_WHEEL, WHEEL_DELTA as i32 * notches.signum())])?;
            std::thread::sleep(Duration::from_millis(15));
        }
        Ok(())
    }

    /// Whether keys pressed now go where they are meant to.
    fn typing_goes_to(window: HWND) -> Result<(), String> {
        if unsafe { GetForegroundWindow() } != window {
            return Err("That window is no longer in front, so I stopped typing.".into());
        }
        Ok(())
    }

    pub fn type_text(session: u64, id: i64, text: &str) -> Result<(), String> {
        let window = resolve(id)?;
        may_type_into(&app_of(window), &title_of(window))?;
        still_mine(session)?;
        typing_goes_to(window)?;
        // `None` is "could not tell", and is not read as "no".
        if crate::screen::typing_a_password() != Some(false) {
            return Err("The cursor may be in a password box. I do not type into those.".into());
        }
        // Unicode rather than keys, so what arrives is the text whatever
        // keyboard layout is set. A line break is a real Enter.
        for (index, unit) in text.replace("\r\n", "\n").encode_utf16().enumerate() {
            if index % 8 == 0 {
                still_mine(session)?;
                typing_goes_to(window)?;
            }
            if unit == u16::from(b'\n') {
                send(&[key(0x0D, false), key(0x0D, true)])?;
            } else {
                send(&[letter(unit, false), letter(unit, true)])?;
            }
            std::thread::sleep(Duration::from_millis(4));
        }
        Ok(())
    }

    pub fn press(session: u64, id: i64, keys: &str) -> Result<(), String> {
        let (hold, press) = chord(keys)?;
        let window = resolve(id)?;
        // Pressing Enter in a command window is running what is on its line.
        may_type_into(&app_of(window), &title_of(window))?;
        still_mine(session)?;
        typing_goes_to(window)?;
        let mut inputs: Vec<INPUT> = hold.iter().map(|code| key(*code, false)).collect();
        inputs.push(key(press, false));
        inputs.push(key(press, true));
        inputs.extend(hold.iter().rev().map(|code| key(*code, true)));
        send(&inputs)
    }
}

#[cfg(not(windows))]
pub mod platform {
    use super::{Control, Point};
    const ELSEWHERE: &str = "Controlling the desktop is only possible on Windows.";

    pub fn status() -> Control {
        Control { active: false, stopped: String::new() }
    }
    pub fn begin(_: impl Fn(String) + Send + 'static) -> Result<u64, String> {
        Err(ELSEWHERE.into())
    }
    pub fn end(_: u64) {}
    pub fn stop(_: &str) {}
    pub fn pointer() -> Result<Point, String> {
        Err(ELSEWHERE.into())
    }
    pub fn go(_: u64, _: i32, _: i32) -> Result<Point, String> {
        Err(ELSEWHERE.into())
    }
    pub fn click(_: u64, _: i64, _: i32, _: i32, _: &str, _: u32) -> Result<(), String> {
        Err(ELSEWHERE.into())
    }
    pub fn drag(_: u64, _: i64, _: Point, _: Point) -> Result<(), String> {
        Err(ELSEWHERE.into())
    }
    pub fn scroll(_: u64, _: i64, _: i32) -> Result<(), String> {
        Err(ELSEWHERE.into())
    }
    pub fn type_text(_: u64, _: i64, _: &str) -> Result<(), String> {
        Err(ELSEWHERE.into())
    }
    pub fn press(_: u64, _: i64, _: &str) -> Result<(), String> {
        Err(ELSEWHERE.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_types_where_typing_is_running() {
        for app in ["cmd.exe", "powershell.exe", "windowsterminal.exe", "regedit.exe"] {
            assert!(may_type_into(app, "").is_err(), "{app}");
        }
        assert!(may_type_into("explorer.exe", "Run").is_err());
        assert!(may_type_into("explorer.exe", "Documents").is_ok());
        assert!(may_type_into("notepad.exe", "Untitled - Notepad").is_ok());
        // Not being told what it is, is not being told it is safe.
        assert!(may_type_into("", "Something").is_err());
        assert!(may_type_into("bitwarden.exe", "Vault").is_err());
    }

    #[test]
    fn reads_shortcuts_the_way_people_say_them() {
        assert_eq!(chord("ctrl+s"), Ok((vec![0x11], 0x53)));
        assert_eq!(chord("Ctrl + Shift + T"), Ok((vec![0x11, 0x10], 0x54)));
        assert_eq!(chord("enter"), Ok((vec![], 0x0D)));
        assert_eq!(chord("alt+f4"), Ok((vec![0x12], 0x73)));
        assert_eq!(chord("page down"), Ok((vec![], 0x22)));
        for bad in ["", "win+r", "windows+l", "ctrl+alt+delete", "banana", "f13", "a+b"] {
            assert!(chord(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_hand_on_the_mouse_is_noticed_and_a_knocked_desk_is_not() {
        let there = Some(Point { x: 500, y: 500 });
        assert!(!taken(None, Point { x: 1, y: 1 }));
        assert!(!taken(there, Point { x: 503, y: 498 }));
        assert!(taken(there, Point { x: 540, y: 500 }));
    }

    #[cfg(windows)]
    mod live {
        use super::super::platform::*;
        use super::super::Point;
        use crate::desktop::platform::{activate, wait_until, windows};
        use std::process::Command;
        use std::sync::mpsc;
        use std::time::Duration;
        use windows::Win32::UI::WindowsAndMessaging::SetCursorPos;

        /// What is in Notepad, asked of its text box directly.
        fn written_in(id: i64) -> String {
            use windows::core::w;
            use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
            use windows::Win32::UI::WindowsAndMessaging::{
                FindWindowExW, SendMessageW, WM_GETTEXT,
            };
            let mut buffer = [0u16; 512];
            unsafe {
                let edit = FindWindowExW(HWND(id as *mut _), None, w!("Edit"), None).unwrap();
                let length = SendMessageW(
                    edit,
                    WM_GETTEXT,
                    WPARAM(buffer.len()),
                    LPARAM(buffer.as_mut_ptr() as isize),
                );
                String::from_utf16_lossy(&buffer[..length.0 as usize])
            }
        }

        /// One test, in order, because there is one mouse.
        #[test]
        fn types_clicks_and_stops_on_a_real_desktop() {
            if std::env::var("VICTOR_WINE").is_err() {
                return;
            }
            let mut editor = Command::new("notepad.exe").spawn().expect("notepad starts");
            let pid = editor.id();
            let find = || windows().into_iter().find(|window| window.pid == pid);
            assert!(wait_until(Duration::from_secs(8), || find().is_some()));
            let window = find().unwrap();
            assert!(activate(window.id).unwrap());

            assert!(go(99, 10, 10).is_err(), "moved without a session");

            let (tell, told) = mpsc::channel();
            let teller = tell.clone();
            let session = begin(move |why| teller.send(why).unwrap()).unwrap();
            assert!(begin(|_| {}).is_err(), "two at once");

            assert_eq!(go(session, 300, 200).unwrap(), Point { x: 300, y: 200 });
            assert_eq!(pointer().unwrap(), Point { x: 300, y: 200 });

            let inside = (window.x + window.width / 2, window.y + window.height / 2);
            click(session, window.id, inside.0, inside.1, "left", 1).unwrap();
            // Outside the window: something else is there.
            assert!(click(session, window.id, window.x + window.width + 40, inside.1, "left", 1).is_err());

            type_text(session, window.id, "Hello from Victor \u{2014} caf\u{e9}").unwrap();
            assert!(
                wait_until(Duration::from_secs(3), || {
                    written_in(window.id) == "Hello from Victor \u{2014} caf\u{e9}"
                }),
                "arrived as {:?}",
                written_in(window.id)
            );
            press(session, window.id, "ctrl+a").unwrap();
            press(session, window.id, "delete").unwrap();
            assert!(wait_until(Duration::from_secs(2), || written_in(window.id).is_empty()));

            // A person takes the mouse.
            go(session, 400, 300).unwrap();
            unsafe { SetCursorPos(700, 500) }.unwrap();
            assert!(press(session, window.id, "a").unwrap_err().contains("took the mouse"));
            assert!(told.recv_timeout(Duration::from_secs(1)).unwrap().contains("took the mouse"));
            assert!(!status().active);
            assert!(type_text(session, window.id, "x").is_err(), "carried on after being stopped");

            // The stop button.
            let session = begin(move |why| tell.send(why).unwrap()).unwrap();
            stop("you stopped me");
            assert!(go(session, 10, 10).unwrap_err().contains("you stopped me"));
            let _ = editor.kill();
        }
    }
}
