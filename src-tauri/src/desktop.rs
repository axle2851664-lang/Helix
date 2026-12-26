//! The real desktop: which applications and windows are open, and which one
//! the person is using.
//!
//! VICTOR'S OWN WINDOWS NEVER COUNT. "What application am I using?" is asked
//! by typing it into Victor, so the window in front at that moment is always
//! Victor. The answer is the one behind him, and everything here skips past
//! his own process to find it.
//!
//! AN APPLICATION IS OPENED FROM WINDOWS' OWN LIST. The Start menu's list of
//! what is installed is read from Windows, and only an entry on it can be
//! started. A name is matched against that list; it never becomes a command.
//! So a web page that talks Victor into opening something can at most open an
//! application the person installed, with nothing passed to it.
//!
//! EVERY CHANGE IS CHECKED AFTERWARDS. Windows will refuse to bring a window
//! forward and say so only by not doing it. `activate` and `close` look again
//! and report what is true rather than what was asked for.

use serde::Serialize;

use crate::computer::ComputerError;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OpenWindow {
    /// The OS handle, as a number. Checked with `IsWindow` before every use.
    pub id: i64,
    pub title: String,
    /// The executable's name, lowercased, with no path. `chrome.exe`.
    pub app: String,
    pub pid: u32,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    /// `restored`, `minimised` or `maximised`.
    pub state: String,
    /// Which monitor it is mostly on, counting from 1.
    pub monitor: usize,
    /// False when Windows says it has stopped answering.
    pub responding: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Monitor {
    /// From 1, main monitor first, then left to right.
    pub number: usize,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub primary: bool,
    /// 100 is unscaled.
    pub scale: u32,
}

/// Something in the Start menu.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Application {
    pub name: String,
    /// Windows' own name for it. Opaque, and only ever compared to the list.
    pub id: String,
}

/// Number the monitors the way a person would: the main one is 1, and the
/// rest follow from left to right, whatever order Windows listed them in.
pub fn number_monitors(mut found: Vec<Monitor>) -> Vec<Monitor> {
    found.sort_by_key(|monitor| (!monitor.primary, monitor.x, monitor.y));
    for (index, monitor) in found.iter_mut().enumerate() {
        monitor.number = index + 1;
    }
    found
}

/// The monitor holding most of a rectangle. 1 when it is on none of them.
pub fn monitor_of(x: i32, y: i32, width: i32, height: i32, monitors: &[Monitor]) -> usize {
    monitors
        .iter()
        .map(|m| {
            let across = (x + width).min(m.x + m.width) - x.max(m.x);
            let down = (y + height).min(m.y + m.height) - y.max(m.y);
            (i64::from(across.max(0)) * i64::from(down.max(0)), m.number)
        })
        .filter(|(area, _)| *area > 0)
        .max_by_key(|(area, number)| (*area, std::cmp::Reverse(*number)))
        .map_or(1, |(_, number)| number)
}

/// Where a window goes in the list: the one with the focus, then ordinary
/// ones front to back, then the ones pinned on top of everything.
///
/// Stacking order alone is wrong. A pinned clock is above every window and is
/// never what anybody means by "the application I am using".
pub fn rank(focused: bool, pinned: bool) -> u8 {
    match (focused, pinned) {
        (true, _) => 0,
        (false, false) => 1,
        (false, true) => 2,
    }
}

/// Every ordinary window, the one in use first. Victor's are left out.
#[tauri::command]
pub async fn desktop_windows() -> Result<Vec<OpenWindow>, ComputerError> {
    crate::offload::off_thread(|| Ok(platform::windows())).await
}

#[tauri::command]
pub async fn desktop_monitors() -> Result<Vec<Monitor>, ComputerError> {
    crate::offload::off_thread(|| Ok(platform::monitors())).await
}

/// Bring a window forward. The answer is whether it is in front now.
#[tauri::command]
pub async fn desktop_activate(id: i64) -> Result<bool, ComputerError> {
    crate::offload::off_thread(move || platform::activate(id).map_err(ComputerError::from)).await
}

/// Ask a window to close, as its own X would, and wait to see whether it did.
///
/// Asked, never forced. An application with unsaved work puts up its own
/// question, and the answer to that belongs to the person: `false` means it is
/// still open, and that is most likely why.
#[tauri::command]
pub async fn desktop_close(id: i64) -> Result<bool, ComputerError> {
    crate::offload::off_thread(move || platform::close(id).map_err(ComputerError::from)).await
}

/// What is installed, by Windows' own list.
#[tauri::command]
pub async fn desktop_applications() -> Result<Vec<Application>, ComputerError> {
    crate::offload::off_thread(|| platform::applications().map_err(ComputerError::from)).await
}

/// Open one application from that list. Anything not on it is refused.
#[tauri::command]
pub async fn desktop_open(id: String) -> Result<String, ComputerError> {
    crate::offload::off_thread(move || platform::open(&id).map_err(ComputerError::from)).await
}

/// What Chrome is started with, or why it will not be.
///
/// Only an ordinary web address, and only as one argument after `--`, which
/// ends the options: a value that looks like a switch cannot be read as one.
/// No profile, no debugging port and no other switch is ever passed.
pub fn chrome_arguments(url: &str, new_window: bool) -> Result<Vec<String>, String> {
    let mut arguments = Vec::new();
    if new_window {
        arguments.push("--new-window".to_string());
    }
    if !url.is_empty() {
        let address = url::Url::parse(url).map_err(|_| "That is not a web address.".to_string())?;
        if !matches!(address.scheme(), "http" | "https") || address.host_str().is_none() {
            return Err("I only open ordinary web addresses in Chrome.".into());
        }
        arguments.push("--".to_string());
        arguments.push(address.to_string());
    }
    Ok(arguments)
}

/// Start the person's own Chrome, or open an address in the one running.
#[tauri::command]
pub async fn desktop_chrome(url: String, new_window: bool) -> Result<(), ComputerError> {
    crate::offload::off_thread(move || {
        let arguments = chrome_arguments(&url, new_window).map_err(ComputerError::from)?;
        platform::chrome(&arguments).map_err(ComputerError::from)
    })
    .await
}

#[cfg(windows)]
pub mod platform {
    use super::{monitor_of, number_monitors, rank, Application, Monitor, OpenWindow};
    use crate::computer::is_listable;
    use std::mem::size_of;
    use std::time::{Duration, Instant};
    use windows::core::{HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, RECT, TRUE, WPARAM};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO,
    };
    use windows::Win32::System::Com::{CoTaskMemFree, IBindCtx};
    use windows::Win32::System::Threading::{
        GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_MENU,
    };
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, SHGetKnownFolderItem,
        ShellExecuteW, KF_FLAG_DEFAULT, SIGDN, SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetForegroundWindow, GetWindowLongW, GetWindowRect, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsHungAppWindow, IsIconic, IsWindow,
        IsWindowVisible, IsZoomed, PostMessageW, SetForegroundWindow, ShowWindow, GWL_EXSTYLE,
        SW_RESTORE, SW_SHOWNORMAL, WM_CLOSE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    };

    pub fn pid_of(window: HWND) -> u32 {
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(window, Some(&mut pid)) };
        pid
    }

    fn own(window: HWND) -> bool {
        pid_of(window) == unsafe { GetCurrentProcessId() }
    }

    /// The executable behind a window. Empty when Windows will not say, which
    /// it will not for an application running as administrator.
    pub fn app_of(window: HWND) -> String {
        let pid = pid_of(window);
        if pid == 0 {
            return String::new();
        }
        unsafe {
            let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return String::new();
            };
            let mut buffer = [0u16; 1024];
            let mut length = buffer.len() as u32;
            let read = QueryFullProcessImageNameW(
                process,
                PROCESS_NAME_FORMAT(0),
                PWSTR(buffer.as_mut_ptr()),
                &mut length,
            );
            let _ = CloseHandle(process);
            if read.is_err() {
                return String::new();
            }
            String::from_utf16_lossy(&buffer[..length as usize])
                .rsplit(['\\', '/'])
                .next()
                .unwrap_or("")
                .to_lowercase()
        }
    }

    /// The title, without waiting on an application that has stopped.
    ///
    /// `GetWindowTextW` across processes reads the title Windows keeps rather
    /// than asking the application, so this is safe on a frozen one.
    pub fn title_of(window: HWND) -> String {
        let length = unsafe { GetWindowTextLengthW(window) };
        if length <= 0 {
            return String::new();
        }
        let mut buffer = vec![0u16; length as usize + 1];
        let written = unsafe { GetWindowTextW(window, &mut buffer) };
        String::from_utf16_lossy(&buffer[..written.max(0) as usize])
    }

    /// Kept alive but not on screen: a Store application Windows has parked.
    /// It is "visible" by every other test and nobody can see it.
    fn cloaked(window: HWND) -> bool {
        let mut value = 0u32;
        unsafe {
            DwmGetWindowAttribute(
                window,
                DWMWA_CLOAKED,
                &mut value as *mut u32 as *mut _,
                size_of::<u32>() as u32,
            )
        }
        .is_ok()
            && value != 0
    }

    unsafe extern "system" fn add_monitor(
        monitor: HMONITOR,
        _: HDC,
        _: *mut RECT,
        state: LPARAM,
    ) -> BOOL {
        let found = &mut *(state.0 as *mut Vec<Monitor>);
        let mut info = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(monitor, &mut info).as_bool() {
            let (mut across, mut down) = (96u32, 96u32);
            let _ = GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut across, &mut down);
            let area = info.rcMonitor;
            found.push(Monitor {
                number: 0,
                x: area.left,
                y: area.top,
                width: area.right - area.left,
                height: area.bottom - area.top,
                // MONITORINFOF_PRIMARY
                primary: info.dwFlags & 1 != 0,
                scale: across * 100 / 96,
            });
        }
        TRUE
    }

    pub fn monitors() -> Vec<Monitor> {
        let mut found: Vec<Monitor> = Vec::new();
        unsafe {
            let _ = EnumDisplayMonitors(
                HDC::default(),
                None,
                Some(add_monitor),
                LPARAM(&mut found as *mut Vec<Monitor> as isize),
            );
        }
        number_monitors(found)
    }

    unsafe extern "system" fn add_window(window: HWND, state: LPARAM) -> BOOL {
        (*(state.0 as *mut Vec<HWND>)).push(window);
        TRUE
    }

    pub fn read(window: HWND, monitors: &[Monitor]) -> Option<OpenWindow> {
        let mut rect = RECT::default();
        unsafe { GetWindowRect(window, &mut rect) }.ok()?;
        let (width, height) = (rect.right - rect.left, rect.bottom - rect.top);
        let state = if unsafe { IsIconic(window) }.as_bool() {
            "minimised"
        } else if unsafe { IsZoomed(window) }.as_bool() {
            "maximised"
        } else {
            "restored"
        };
        Some(OpenWindow {
            id: window.0 as i64,
            title: title_of(window),
            app: app_of(window),
            pid: pid_of(window),
            x: rect.left,
            y: rect.top,
            width,
            height,
            state: state.to_string(),
            monitor: monitor_of(rect.left, rect.top, width, height, monitors),
            responding: !unsafe { IsHungAppWindow(window) }.as_bool(),
        })
    }

    /// Windows lists them front to back, which is the order wanted.
    pub fn windows() -> Vec<OpenWindow> {
        let mut handles: Vec<HWND> = Vec::new();
        unsafe {
            let _ = EnumWindows(
                Some(add_window),
                LPARAM(&mut handles as *mut Vec<HWND> as isize),
            );
        }
        let monitors = monitors();
        let focused = unsafe { GetForegroundWindow() };
        // Stable, so windows of one rank keep the order Windows gave them.
        handles.sort_by_key(|window| {
            let pinned =
                unsafe { GetWindowLongW(*window, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST.0 != 0;
            rank(*window == focused, pinned)
        });
        handles
            .into_iter()
            .filter(|window| {
                let tool = unsafe { GetWindowLongW(*window, GWL_EXSTYLE) } as u32
                    & WS_EX_TOOLWINDOW.0
                    != 0;
                is_listable(
                    unsafe { IsWindowVisible(*window) }.as_bool(),
                    tool,
                    unsafe { GetWindowTextLengthW(*window) },
                    own(*window),
                ) && !cloaked(*window)
            })
            .filter_map(|window| read(window, &monitors))
            .collect()
    }

    /// A number from the web view back into a window, or a refusal.
    pub fn resolve(id: i64) -> Result<HWND, String> {
        let window = HWND(id as *mut core::ffi::c_void);
        if !unsafe { IsWindow(window) }.as_bool() {
            return Err("That window is no longer open.".into());
        }
        if own(window) {
            return Err("That is one of Victor's own windows.".into());
        }
        Ok(window)
    }

    pub fn in_front(window: HWND) -> bool {
        unsafe { GetForegroundWindow() == window }
    }

    /// Try something until it holds or the time is up.
    pub fn wait_until(limit: Duration, mut holds: impl FnMut() -> bool) -> bool {
        let started = Instant::now();
        loop {
            if holds() {
                return true;
            }
            if started.elapsed() >= limit {
                return false;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    pub fn activate(id: i64) -> Result<bool, String> {
        let window = resolve(id)?;
        if in_front(window) {
            return Ok(true);
        }
        unsafe {
            // A minimised window brought forward without this has the focus
            // and still cannot be seen.
            if IsIconic(window).as_bool() {
                let _ = ShowWindow(window, SW_RESTORE);
            }
            // Windows lets only the process that last had input choose what is
            // in front. Letting go of a key that was never held counts, and
            // does nothing else. Without it, an instruction given to the small
            // sphere would only make the taskbar button flash.
            let release = INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_MENU,
                        dwFlags: KEYEVENTF_KEYUP,
                        ..Default::default()
                    },
                },
            };
            SendInput(&[release], size_of::<INPUT>() as i32);
            let _ = SetForegroundWindow(window);
        }
        Ok(wait_until(Duration::from_millis(900), || in_front(window)))
    }

    pub fn close(id: i64) -> Result<bool, String> {
        let window = resolve(id)?;
        unsafe { PostMessageW(window, WM_CLOSE, WPARAM(0), LPARAM(0)) }
            .map_err(|error| format!("Windows would not pass that on: {error}"))?;
        Ok(wait_until(Duration::from_millis(2500), || {
            !unsafe { IsWindow(window) }.as_bool()
                || !unsafe { IsWindowVisible(window) }.as_bool()
        }))
    }

    /// Where Windows says Chrome is. Never searched for by name, which would
    /// run whatever `chrome.exe` came first.
    fn chrome_path() -> Option<String> {
        use windows::Win32::System::Registry::{
            RegGetValueW, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ,
        };
        let key =
            HSTRING::from("Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe");
        [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE].into_iter().find_map(|root| {
            let mut buffer = [0u16; 1024];
            let mut size = (buffer.len() * 2) as u32;
            unsafe {
                RegGetValueW(
                    root,
                    &key,
                    PCWSTR::null(),
                    RRF_RT_REG_SZ,
                    None,
                    Some(buffer.as_mut_ptr() as *mut _),
                    Some(&mut size),
                )
            }
            .ok()
            .ok()?;
            let text = String::from_utf16_lossy(&buffer[..(size as usize / 2).saturating_sub(1)]);
            let path = text.trim_matches('"').to_string();
            std::path::Path::new(&path).is_file().then_some(path)
        })
    }

    pub fn chrome(arguments: &[String]) -> Result<(), String> {
        let path = chrome_path().ok_or("Google Chrome is not installed on this computer.")?;
        std::process::Command::new(path)
            .args(arguments)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("Chrome would not start: {error}"))
    }

    fn name_of(item: &IShellItem, form: SIGDN) -> Option<String> {
        unsafe {
            let text = item.GetDisplayName(form).ok()?;
            let owned = text.to_string().ok();
            CoTaskMemFree(Some(text.0 as *const _));
            owned
        }
    }

    pub fn applications() -> Result<Vec<Application>, String> {
        crate::screen::com();
        let unreadable = |error: windows::core::Error| {
            format!("Windows would not list the installed applications: {error}")
        };
        let mut found: Vec<Application> = Vec::new();
        unsafe {
            let folder: IShellItem =
                SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None)
                    .map_err(unreadable)?;
            let entries: IEnumShellItems = folder
                .BindToHandler(None::<&IBindCtx>, &BHID_EnumItems)
                .map_err(unreadable)?;
            loop {
                let mut next: [Option<IShellItem>; 1] = [None];
                let mut count = 0u32;
                if entries.Next(&mut next, Some(&mut count)).is_err() || count == 0 {
                    break;
                }
                let Some(item) = next[0].take() else { break };
                if let (Some(name), Some(id)) = (
                    name_of(&item, SIGDN_NORMALDISPLAY),
                    name_of(&item, SIGDN_PARENTRELATIVEPARSING),
                ) {
                    found.push(Application { name, id });
                }
            }
        }
        found.sort_by_key(|application| application.name.to_lowercase());
        Ok(found)
    }

    pub fn open(id: &str) -> Result<String, String> {
        // Looked up again here, whatever the caller already checked. The list
        // is the gate, and a gate only the caller stands at is not one.
        let known = applications()?
            .into_iter()
            .find(|application| application.id == id)
            .ok_or("That is not on Windows' list of installed applications.")?;

        let target = HSTRING::from(format!("shell:AppsFolder\\{}", known.id));
        let result = unsafe {
            ShellExecuteW(
                None,
                &HSTRING::from("open"),
                &target,
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        // Above 32 is success. It is that old.
        if result.0 as usize <= 32 {
            return Err(format!("Windows could not open {}.", known.name));
        }
        Ok(known.name)
    }
}

#[cfg(not(windows))]
pub mod platform {
    use super::{Application, Monitor, OpenWindow};
    const ELSEWHERE: &str = "Controlling the desktop is only possible on Windows.";

    pub fn windows() -> Vec<OpenWindow> {
        Vec::new()
    }
    pub fn monitors() -> Vec<Monitor> {
        Vec::new()
    }
    pub fn activate(_: i64) -> Result<bool, String> {
        Err(ELSEWHERE.into())
    }
    pub fn close(_: i64) -> Result<bool, String> {
        Err(ELSEWHERE.into())
    }
    pub fn applications() -> Result<Vec<Application>, String> {
        Err(ELSEWHERE.into())
    }
    pub fn open(_: &str) -> Result<String, String> {
        Err(ELSEWHERE.into())
    }
    pub fn chrome(_: &[String]) -> Result<(), String> {
        Err(ELSEWHERE.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn monitor(x: i32, y: i32, width: i32, primary: bool) -> Monitor {
        Monitor { number: 0, x, y, width, height: 1080, primary, scale: 100 }
    }

    #[test]
    fn the_main_monitor_is_one_and_the_rest_go_left_to_right() {
        let found = number_monitors(vec![
            monitor(1920, 0, 1920, false),
            monitor(-1280, 0, 1280, false),
            monitor(0, 0, 1920, true),
        ]);
        let order: Vec<(usize, i32)> = found.iter().map(|m| (m.number, m.x)).collect();
        assert_eq!(order, vec![(1, 0), (2, -1280), (3, 1920)]);
    }

    #[test]
    fn a_window_belongs_to_the_monitor_holding_most_of_it() {
        let two = number_monitors(vec![monitor(0, 0, 1920, true), monitor(1920, 0, 1920, false)]);
        assert_eq!(monitor_of(100, 100, 800, 600, &two), 1);
        assert_eq!(monitor_of(1800, 100, 800, 600, &two), 2);
        // Minimised windows are parked far away. They are not on monitor 0.
        assert_eq!(monitor_of(-32000, -32000, 160, 30, &two), 1);
    }

    #[test]
    fn chrome_is_given_a_web_address_and_nothing_else() {
        assert_eq!(chrome_arguments("", false), Ok(vec![]));
        assert_eq!(
            chrome_arguments("https://example.com/a?b=c", true),
            Ok(vec!["--new-window".into(), "--".into(), "https://example.com/a?b=c".into()])
        );
        for bad in [
            "--remote-debugging-port=9222", "file:///C:/secret.txt", "javascript:alert(1)",
            "chrome://settings", "C:\\x.exe", "https://", "data:text/html,x",
        ] {
            assert!(chrome_arguments(bad, false).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_pinned_window_is_not_the_one_in_use_unless_it_has_the_focus() {
        assert!(rank(true, false) < rank(false, false));
        assert!(rank(false, false) < rank(false, true));
        assert_eq!(rank(true, true), 0);
    }

    /// Everything below drives real windows, so it runs only where there is a
    /// desktop to drive: `VICTOR_WINE=1`, or a real Windows by hand.
    #[cfg(windows)]
    mod live {
        use super::super::platform::*;
        use std::process::{Child, Command};
        use std::time::Duration;

        struct Program(Child);
        impl Drop for Program {
            fn drop(&mut self) {
                let _ = self.0.kill();
            }
        }

        #[test]
        fn sees_raises_and_closes_a_real_application() {
            if std::env::var("VICTOR_WINE").is_err() {
                return;
            }
            let notepad = Program(Command::new("notepad.exe").spawn().expect("notepad starts"));
            let clock = Program(Command::new("winver.exe").spawn().expect("winver starts"));
            let find = |app: &str| windows().into_iter().find(|window| window.app == app);

            assert!(wait_until(Duration::from_secs(8), || {
                find("notepad.exe").is_some() && find("winver.exe").is_some()
            }), "saw only {:?}", windows());

            let editor = find("notepad.exe").unwrap();
            assert_eq!(editor.pid, notepad.0.id());
            assert!(editor.title.to_lowercase().contains("notepad"), "{}", editor.title);
            assert!(editor.responding && editor.width > 0 && editor.monitor == 1);

            assert!(activate(editor.id).unwrap(), "notepad did not come forward");
            assert_eq!(windows()[0].app, "notepad.exe", "the window in use is listed first");
            let other = find("winver.exe").unwrap();
            assert!(activate(other.id).unwrap(), "winver did not come forward");
            assert_eq!(windows()[0].app, "winver.exe");

            assert!(close(editor.id).unwrap(), "notepad is still open");
            assert!(find("notepad.exe").is_none());
            assert!(
                wait_until(Duration::from_secs(3), || activate(editor.id).is_err()),
                "a closed window was still accepted"
            );
            assert!(!monitors().is_empty());
            drop(clock);
        }

        #[test]
        fn opens_nothing_that_is_not_on_the_list() {
            assert!(open("C:\\Windows\\System32\\cmd.exe").is_err());
            assert!(open("..\\..\\anything & calc").is_err());
        }
    }
}
