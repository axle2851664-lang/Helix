//! The brightness, and what the person is doing with the screen.
//!
//! WHAT THIS SIDE IS RESPONSIBLE FOR. Reading a brightness, writing a
//! brightness, and answering one question: is something playing, is a game in
//! front, or neither. It decides nothing. Whether to change anything, what to
//! change it to, and - the part that matters - how to change it back lives in
//! `src/display/`, on the other side of the boundary, where it is pure and
//! tested. This file is the hands; the judgement is elsewhere.
//!
//! WHY BRIGHTNESS IS TWO MECHANISMS AND NOT ONE. Windows has no single call
//! for "set the brightness".
//!
//!   AN EXTERNAL MONITOR is spoken to over DDC/CI - a side channel in the
//!   display cable itself. `GetMonitorBrightness` and `SetMonitorBrightness`
//!   from Dxva2 do this, and that is what is implemented here. Plenty of
//!   monitors ignore it, or answer and then do nothing, or answer slowly
//!   enough to be noticeable. There is no way to tell a monitor that does not
//!   support it from one that is merely slow, so a failure here is reported as
//!   "cannot read" rather than guessed at.
//!
//!   A LAPTOP'S OWN PANEL usually does not answer DDC/CI at all. It is driven
//!   through WMI instead, in the root\wmi namespace. That path is NOT in this
//!   file yet, and the consequence is stated plainly rather than hidden: on a
//!   laptop whose panel ignores DDC/CI, Victor will find no display it can
//!   control, will say so, and will change nothing. A feature that does
//!   nothing and admits it is better than one that reports success it did not
//!   have.
//!
//! WHY THE ACTIVITY CHECK USES THE MEDIA SESSION LIST. Guessing "a video is
//! playing" from window titles is how you get a brightness that dims because
//! somebody opened a file called `holiday.mp4` in a text editor. Windows keeps
//! the real answer: the same session list that the volume overlay and the
//! keyboard's play/pause key use. If Windows thinks nothing is playing,
//! Victor thinks nothing is playing, and the two never disagree.
//!
//! A GAME IS A GUESS, AND IS LABELLED ONE. There is no "is a game running" API.
//! What is checked is a foreground window that covers its whole monitor while
//! nothing is playing. A full-screen slide deck reads as a game by that rule.
//! The cost of being wrong is a brightness that gets put back a few seconds
//! later, which is why this is allowed to be a heuristic at all - and why the
//! caller holds it for several agreeing samples before acting.
//!
//! WHAT IS NOT VERIFIED. None of this has been run. The Tauri crate cannot be
//! compiled for Windows in the environment it was written in beyond a
//! cross-target `cargo check`, so every call below is written from
//! documentation and read back, not executed. The deciding half - which is
//! where a brightness gets lost - is the tested half.

use serde::{Deserialize, Serialize};

#[derive(Serialize)]
pub struct DisplayError {
    pub message: String,
}

impl From<String> for DisplayError {
    fn from(message: String) -> Self {
        DisplayError { message }
    }
}

/// One display's brightness, as a percentage.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct DisplayLevel {
    /// A name this process can hand back later. Not stable across replugging a
    /// monitor, which the restoring side already copes with.
    pub display: String,
    pub level: u32,
}

/// Refused rather than clamped: a brightness of 140 is a bug upstream, and
/// quietly turning it into 100 hides it.
fn check(level: u32) -> Result<u32, DisplayError> {
    if level > 100 {
        return Err(format!("{level} is not a brightness between 0 and 100").into());
    }
    Ok(level)
}

/// Whether this build can read or write a brightness at all.
#[tauri::command]
pub fn display_available() -> bool {
    cfg!(windows)
}

/// Every display whose brightness can be read, with its current value.
///
/// A display that cannot be read is left out rather than reported as zero. An
/// empty list means "nothing here can be controlled", which the caller treats
/// as a reason to do nothing at all.
#[tauri::command]
pub fn display_levels() -> Result<Vec<DisplayLevel>, DisplayError> {
    platform::levels()
}

/// Write these brightnesses. Displays not named are left alone.
#[tauri::command]
pub fn display_write(levels: Vec<DisplayLevel>) -> Result<(), DisplayError> {
    for level in &levels {
        check(level.level)?;
    }
    platform::write(&levels)
}

/// One sample of what the person appears to be doing: `media`, `game`, `none`.
///
/// One sample, deliberately. Nothing here smooths or remembers - the caller
/// holds several agreeing samples before it believes any of them, and putting
/// that here as well would make the holding invisible and untestable.
#[tauri::command]
pub fn display_activity() -> Result<String, DisplayError> {
    platform::activity()
}

#[cfg(windows)]
mod platform {
    use super::{DisplayError, DisplayLevel};
    use std::mem::size_of;
    use windows::Win32::Devices::Display::{
        DestroyPhysicalMonitors, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR,
        GetPhysicalMonitorsFromHMONITOR, SetMonitorBrightness, PHYSICAL_MONITOR,
    };
    use windows::Win32::Foundation::{BOOL, LPARAM, RECT, TRUE};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, MonitorFromWindow, HDC, HMONITOR, MONITORINFO,
        MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::Threading::GetCurrentProcessId;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId,
    };

    /// Every HMONITOR on the desktop, in enumeration order.
    fn monitors() -> Vec<HMONITOR> {
        let mut found: Vec<HMONITOR> = Vec::new();
        unsafe extern "system" fn visit(
            monitor: HMONITOR,
            _dc: HDC,
            _rect: *mut RECT,
            data: LPARAM,
        ) -> BOOL {
            let found = &mut *(data.0 as *mut Vec<HMONITOR>);
            found.push(monitor);
            TRUE
        }
        unsafe {
            let _ = EnumDisplayMonitors(
                None,
                None,
                Some(visit),
                LPARAM(&mut found as *mut Vec<HMONITOR> as isize),
            );
        }
        found
    }

    /// The physical monitors behind one HMONITOR.
    ///
    /// Returned with the handles still open: the caller must destroy them, and
    /// every path below does so before returning.
    fn physical(monitor: HMONITOR) -> Vec<PHYSICAL_MONITOR> {
        let mut count: u32 = 0;
        if unsafe { GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, &mut count) }.is_err() {
            return Vec::new();
        }
        if count == 0 {
            return Vec::new();
        }
        let mut handles = vec![PHYSICAL_MONITOR::default(); count as usize];
        if unsafe { GetPhysicalMonitorsFromHMONITOR(monitor, &mut handles) }.is_err() {
            return Vec::new();
        }
        handles
    }

    /// A name for a monitor that survives being handed to the web view and
    /// handed back. The description alone is not unique - two identical
    /// monitors both read "Generic PnP Monitor" - so the enumeration position
    /// goes on the end.
    fn name(handle: &PHYSICAL_MONITOR, index: usize) -> String {
        // Copied out rather than borrowed: PHYSICAL_MONITOR is a packed
        // struct, so a reference to one of its fields may be unaligned.
        let raw = { handle.szPhysicalMonitorDescription };
        let end = raw.iter().position(|c| *c == 0).unwrap_or(raw.len());
        let described = String::from_utf16_lossy(&raw[..end]);
        let described = described.trim();
        if described.is_empty() {
            format!("display#{index}")
        } else {
            format!("{described}#{index}")
        }
    }

    pub fn levels() -> Result<Vec<DisplayLevel>, DisplayError> {
        let mut out: Vec<DisplayLevel> = Vec::new();
        let mut index = 0usize;
        for monitor in monitors() {
            let handles = physical(monitor);
            for handle in &handles {
                let mut min: u32 = 0;
                let mut current: u32 = 0;
                let mut max: u32 = 0;
                let ok = unsafe {
                    GetMonitorBrightness(handle.hPhysicalMonitor, &mut min, &mut current, &mut max)
                };
                // A monitor that does not speak DDC/CI fails here, and is
                // simply not a display Victor can control. Not an error:
                // having one monitor that answers and one that does not is
                // ordinary.
                if ok != 0 && max > min {
                    let span = max - min;
                    let within = current.saturating_sub(min);
                    let percent = ((within as u64 * 100) / span as u64) as u32;
                    out.push(DisplayLevel {
                        display: name(handle, index),
                        level: percent.min(100),
                    });
                }
                index += 1;
            }
            if !handles.is_empty() {
                let _ = unsafe { DestroyPhysicalMonitors(&handles) };
            }
        }
        Ok(out)
    }

    pub fn write(levels: &[DisplayLevel]) -> Result<(), DisplayError> {
        let mut refused: Vec<String> = Vec::new();
        let mut index = 0usize;
        for monitor in monitors() {
            let handles = physical(monitor);
            for handle in &handles {
                let this = name(handle, index);
                index += 1;
                let Some(wanted) = levels.iter().find(|entry| entry.display == this) else {
                    continue;
                };
                let mut min: u32 = 0;
                let mut current: u32 = 0;
                let mut max: u32 = 0;
                let readable = unsafe {
                    GetMonitorBrightness(handle.hPhysicalMonitor, &mut min, &mut current, &mut max)
                };
                if readable == 0 || max <= min {
                    refused.push(this);
                    continue;
                }
                // Back into the monitor's own scale, which is not always
                // 0-100: plenty report 0-10 or 20-100.
                let span = (max - min) as u64;
                let target = min + ((wanted.level.min(100) as u64 * span) / 100) as u32;
                if unsafe { SetMonitorBrightness(handle.hPhysicalMonitor, target) } == 0 {
                    refused.push(this);
                }
            }
            if !handles.is_empty() {
                let _ = unsafe { DestroyPhysicalMonitors(&handles) };
            }
        }
        if refused.is_empty() {
            Ok(())
        } else {
            // Named, because the caller keeps its record of the original when a
            // write fails and will try again. Silence here would turn a failed
            // dimming into a brightness nobody puts back.
            Err(format!("could not set the brightness of {}", refused.join(", ")).into())
        }
    }

    /// Is anything playing, as far as Windows is concerned?
    fn playing() -> bool {
        use windows::Media::Control::{
            GlobalSystemMediaTransportControlsSessionManager,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus,
        };
        let Ok(request) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() else {
            return false;
        };
        let Ok(manager) = request.get() else {
            return false;
        };
        let Ok(sessions) = manager.GetSessions() else {
            return false;
        };
        let Ok(count) = sessions.Size() else {
            return false;
        };
        for i in 0..count {
            let Ok(session) = sessions.GetAt(i) else {
                continue;
            };
            let Ok(info) = session.GetPlaybackInfo() else {
                continue;
            };
            if let Ok(status) = info.PlaybackStatus() {
                if status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing {
                    return true;
                }
            }
        }
        false
    }

    /// Does the foreground window cover its whole monitor, and belong to
    /// somebody other than Victor?
    fn fullscreen_foreground() -> bool {
        unsafe {
            let window = GetForegroundWindow();
            if window.0.is_null() {
                return false;
            }

            // Victor's own window going full screen is not a game.
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(window, Some(&mut pid));
            if pid == 0 || pid == GetCurrentProcessId() {
                return false;
            }

            let mut rect = RECT::default();
            if GetWindowRect(window, &mut rect).is_err() {
                return false;
            }

            let monitor = MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST);
            let mut info = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(monitor, &mut info).as_bool() {
                return false;
            }

            let screen = info.rcMonitor;
            // Covering the monitor, not merely maximised: a maximised window
            // stops short of the taskbar, and rcMonitor includes it.
            rect.left <= screen.left
                && rect.top <= screen.top
                && rect.right >= screen.right
                && rect.bottom >= screen.bottom
        }
    }

    pub fn activity() -> Result<String, DisplayError> {
        // Media wins. A film played full screen is a film, not a game, and
        // checking in this order is the whole reason the two never both match.
        if playing() {
            return Ok("media".into());
        }
        if fullscreen_foreground() {
            return Ok("game".into());
        }
        Ok("none".into())
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{DisplayError, DisplayLevel};

    pub fn levels() -> Result<Vec<DisplayLevel>, DisplayError> {
        Ok(Vec::new())
    }

    pub fn write(_levels: &[DisplayLevel]) -> Result<(), DisplayError> {
        Err("display control is only implemented on Windows".to_string().into())
    }

    pub fn activity() -> Result<String, DisplayError> {
        Ok("none".into())
    }
}
