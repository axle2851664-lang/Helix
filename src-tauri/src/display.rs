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
//!   through WMI instead, in the root\wmi namespace - a class to read from
//!   and a different class to call a method on. That is the `wmi` module at
//!   the bottom of this file, and it is why this file is long. Both paths run
//!   and their results are concatenated, so a laptop with an external monitor
//!   plugged in gets two controllable displays and a desktop gets one.
//!
//!   NEITHER IS GUARANTEED. A monitor can ignore DDC/CI, and a machine can
//!   have no WMI brightness class at all. Both failures produce an empty list
//!   rather than an error, because having one display that answers and one
//!   that does not is ordinary. What never happens is a reported success that
//!   did not occur: a write that fails is named.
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

/*
  Everything below runs off the main thread, and must keep doing so.

  A synchronous `#[tauri::command]` is executed on Tauri's main thread -
  the same thread that pumps the window's message loop. The work in this
  module is WMI and Win32 monitor calls, which routinely take seconds and
  can stall indefinitely when a monitor's driver does not answer; a
  desktop with an external display that ignores DDC/CI is the ordinary
  case, not an exotic one.

  Blocking that thread does not slow Victor down. It freezes him: Windows
  paints "Victor is not responding", keystrokes go nowhere, the passcode
  cannot be typed, and the close button does nothing, because none of
  those events are ever delivered. The kernel polls brightness on a timer
  from startup, so the freeze repeats forever rather than passing.

  `async` alone is not the fix either, because the body would still block
  whichever runtime thread it landed on. The blocking call has to go to a
  pool meant for blocking work, which is what `spawn_blocking` is for.
*/
async fn off_thread<T, F>(work: F) -> Result<T, DisplayError>
where
    F: FnOnce() -> Result<T, DisplayError> + Send + 'static,
    T: Send + 'static,
{
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(result) => result,
        // The pool itself failed or the task panicked. Reported rather
        // than unwrapped: a panic here would take the whole shell down
        // over a brightness reading.
        Err(error) => Err(DisplayError {
            message: format!("The display check could not be run: {error}"),
        }),
    }
}

#[tauri::command]
pub async fn display_levels() -> Result<Vec<DisplayLevel>, DisplayError> {
    off_thread(platform::levels).await
}

/// Write these brightnesses. Displays not named are left alone.
#[tauri::command]
pub async fn display_write(levels: Vec<DisplayLevel>) -> Result<(), DisplayError> {
    // Validated here, on the spot: it is pure arithmetic, and a rejected
    // value should not need a thread to say so.
    for level in &levels {
        check(level.level)?;
    }
    off_thread(move || platform::write(&levels)).await
}

/// One sample of what the person appears to be doing: `media`, `game`, `none`.
///
/// One sample, deliberately. Nothing here smooths or remembers - the caller
/// holds several agreeing samples before it believes any of them, and putting
/// that here as well would make the holding invisible and untestable.
#[tauri::command]
pub async fn display_activity() -> Result<String, DisplayError> {
    off_thread(platform::activity).await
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
        // The built-in panel first, because on a laptop it is the one the
        // person means, and because it is the one DDC/CI will not answer for.
        let mut out: Vec<DisplayLevel> = wmi::levels();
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
        let mut refused: Vec<String> = wmi::write(levels);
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

/// The laptop panel, which does not answer DDC/CI.
///
/// WHY THIS IS TWO HUNDRED LINES OF COM AND NOT ONE CALL. There is no Win32
/// function for "set the built-in display's brightness". The only supported
/// route is WMI, in the `root\wmi` namespace: a class to read from
/// (`WmiMonitorBrightness`) and a different class to call a method on
/// (`WmiMonitorBrightnessMethods`). Reaching either means COM apartment,
/// locator, service, proxy blanket, query, enumerate, read a VARIANT - and
/// for the write, spawn an instance of a method's input signature and fill it
/// in. None of that is avoidable and all of it is written out here rather
/// than taken from a crate, because the whole of it is forty lines of real
/// work wrapped in a hundred and sixty lines of ceremony.
///
/// WHAT A FAILURE MEANS HERE. Not an error. A desktop machine has no panel
/// that answers this, and that is the ordinary case, not a fault. Every
/// failure path returns an empty list, so a machine with no internal panel
/// and one DDC/CI monitor ends up with exactly one controllable display and
/// no complaint.
///
/// NONE OF IT HAS BEEN RUN. Same as the rest of this file.
mod wmi {
    use super::DisplayLevel;
    use std::sync::Once;
    use windows::core::{BSTR, PCWSTR, VARIANT};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoInitializeSecurity, CoSetProxyBlanket,
        CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, EOAC_NONE, RPC_C_AUTHN_LEVEL_CALL,
        RPC_C_AUTHN_LEVEL_DEFAULT, RPC_C_IMP_LEVEL_IMPERSONATE,
    };
    use windows::Win32::System::Wmi::{
        IWbemClassObject, IWbemLocator, IWbemServices, WbemLocator, WBEM_FLAG_FORWARD_ONLY,
        WBEM_FLAG_RETURN_IMMEDIATELY, WBEM_INFINITE,
    };

    const NAMESPACE: &str = r"root\wmi";

    /// Security is set once per process, and only if nobody did it first.
    ///
    /// A second call returns RPC_E_TOO_LATE, which is not a failure - it
    /// means the host already chose, and WMI will use whatever that was.
    static SECURITY: Once = Once::new();

    fn com() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        SECURITY.call_once(|| unsafe {
            let _ = CoInitializeSecurity(
                None,
                -1,
                None,
                None,
                RPC_C_AUTHN_LEVEL_DEFAULT,
                RPC_C_IMP_LEVEL_IMPERSONATE,
                None,
                EOAC_NONE,
                None,
            );
        });
    }

    /// A connection to `root\wmi`, with the proxy blanket set.
    ///
    /// Without the blanket the service refuses the calls that matter, and it
    /// refuses them with an access error that reads like a permissions
    /// problem on the machine rather than a missing line here.
    fn services() -> Option<IWbemServices> {
        com();
        unsafe {
            let locator: IWbemLocator =
                CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER).ok()?;
            let services = locator
                .ConnectServer(
                    &BSTR::from(NAMESPACE),
                    &BSTR::new(),
                    &BSTR::new(),
                    &BSTR::new(),
                    0,
                    &BSTR::new(),
                    None,
                )
                .ok()?;
            CoSetProxyBlanket(
                &services,
                10, // RPC_C_AUTHN_WINNT
                0,  // RPC_C_AUTHZ_NONE
                None,
                RPC_C_AUTHN_LEVEL_CALL,
                RPC_C_IMP_LEVEL_IMPERSONATE,
                None,
                EOAC_NONE,
            )
            .ok()?;
            Some(services)
        }
    }

    /// Read a property as a number, whatever numeric type WMI chose for it.
    ///
    /// `CurrentBrightness` is documented as a uint8 and has been seen arriving
    /// as more than one thing. These conversions coerce rather than demand an
    /// exact type, and they are the crate's own - reaching into the VARIANT
    /// union by hand would be the single most breakable thing in this file,
    /// and it is not necessary.
    fn as_u32(value: &VARIANT) -> Option<u32> {
        u32::try_from(value).ok()
    }

    fn as_string(value: &VARIANT) -> Option<String> {
        BSTR::try_from(value).ok().map(|text| text.to_string())
    }

    fn property(object: &IWbemClassObject, name: &str) -> Option<VARIANT> {
        unsafe {
            let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
            let mut value = VARIANT::default();
            object
                .Get(PCWSTR(wide.as_ptr()), 0, &mut value, None, None)
                .ok()?;
            Some(value)
        }
    }

    /// Every row of a WQL query.
    fn query(services: &IWbemServices, wql: &str) -> Vec<IWbemClassObject> {
        let mut rows: Vec<IWbemClassObject> = Vec::new();
        unsafe {
            let Ok(enumerator) = services.ExecQuery(
                &BSTR::from("WQL"),
                &BSTR::from(wql),
                WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY,
                None,
            ) else {
                return rows;
            };
            loop {
                let mut batch: [Option<IWbemClassObject>; 1] = [None];
                let mut returned: u32 = 0;
                if enumerator
                    .Next(WBEM_INFINITE, &mut batch, &mut returned)
                    .is_err()
                {
                    break;
                }
                if returned == 0 {
                    break;
                }
                let Some(row) = batch[0].take() else { break };
                rows.push(row);
            }
        }
        rows
    }

    /// The panels, as (instance name, brightness) in enumeration order.
    fn panels() -> Vec<(String, u32)> {
        let Some(services) = services() else {
            return Vec::new();
        };
        let mut found: Vec<(String, u32)> = Vec::new();
        for row in query(&services, "SELECT * FROM WmiMonitorBrightness") {
            let Some(instance) = property(&row, "InstanceName").and_then(|v| as_string(&v)) else {
                continue;
            };
            let Some(level) = property(&row, "CurrentBrightness").and_then(|v| as_u32(&v)) else {
                continue;
            };
            if instance.is_empty() {
                continue;
            }
            found.push((instance, level.min(100)));
        }
        found
    }

    /// A name a person can read, that survives a restart.
    ///
    /// The instance name is the stable identity but it looks like
    /// `DISPLAY\LGD05F0\4&1ea1b4d8&0&UID265988_0`, which is not something to
    /// put in a settings screen. One panel - the usual case - gets a plain
    /// name; several get a number, in the order WMI lists them, which is
    /// stable for a machine whose hardware has not changed.
    fn name(index: usize, total: usize) -> String {
        if total <= 1 {
            "Built-in display".to_string()
        } else {
            format!("Built-in display #{}", index + 1)
        }
    }

    pub fn levels() -> Vec<DisplayLevel> {
        let found = panels();
        let total = found.len();
        found
            .iter()
            .enumerate()
            .map(|(index, (_, level))| DisplayLevel {
                display: name(index, total),
                level: *level,
            })
            .collect()
    }

    /// Set the panels named in `levels`. Returns the names it could not set.
    pub fn write(levels: &[DisplayLevel]) -> Vec<String> {
        let found = panels();
        let total = found.len();
        let mut refused: Vec<String> = Vec::new();

        for (index, (instance, _)) in found.iter().enumerate() {
            let this = name(index, total);
            let Some(wanted) = levels.iter().find(|entry| entry.display == this) else {
                continue;
            };
            if !set_one(instance, wanted.level.min(100)) {
                refused.push(this);
            }
        }
        refused
    }

    /// `WmiMonitorBrightnessMethods.WmiSetBrightness(Timeout, Brightness)`.
    fn set_one(instance: &str, level: u32) -> bool {
        let Some(services) = services() else {
            return false;
        };
        unsafe {
            // The object path of the one instance. The instance name can
            // contain backslashes and - in principle - a quote, both of which
            // end the path early if they are not escaped. Getting this wrong
            // does not fail safely: it addresses a different object.
            let escaped = instance.replace('\\', r"\\").replace('"', r#"\""#);
            let path = format!(r#"WmiMonitorBrightnessMethods.InstanceName="{escaped}""#);

            let mut class: Option<IWbemClassObject> = None;
            if services
                .GetObject(
                    &BSTR::from("WmiMonitorBrightnessMethods"),
                    Default::default(),
                    None,
                    Some(&mut class),
                    None,
                )
                .is_err()
            {
                return false;
            }
            let Some(class) = class else { return false };

            let mut signature: Option<IWbemClassObject> = None;
            if class
                .GetMethod(
                    windows::core::w!("WmiSetBrightness"),
                    0,
                    &mut signature,
                    std::ptr::null_mut(),
                )
                .is_err()
            {
                return false;
            }
            let Some(signature) = signature else {
                return false;
            };
            let Ok(input) = signature.SpawnInstance(0) else {
                return false;
            };

            // Timeout is in seconds and is how long the panel may take to
            // reach the value. Zero means "immediately", which is what a
            // film starting wants.
            let timeout = VARIANT::from(0i32);
            let brightness = VARIANT::from(level as i32);
            if input
                .Put(windows::core::w!("Timeout"), 0, &timeout, 0)
                .is_err()
            {
                return false;
            }
            if input
                .Put(windows::core::w!("Brightness"), 0, &brightness, 0)
                .is_err()
            {
                return false;
            }

            services
                .ExecMethod(
                    &BSTR::from(path.as_str()),
                    &BSTR::from("WmiSetBrightness"),
                    Default::default(),
                    None,
                    &input,
                    None,
                    None,
                )
                .is_ok()
        }
    }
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
