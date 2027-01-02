//! Victor, there when you log in.
//!
//! WHY THIS IS NOT A PLUGIN. `tauri-plugin-autostart` does this, and pulling
//! it in would be one line. It is not here because what the thing actually
//! does is write one string to one registry value, the `windows` crate is
//! already a dependency, and a dependency whose whole job is twenty lines is
//! twenty lines plus a supply chain. Writing it out also means the exact
//! value that lands in somebody's registry is visible in this file.
//!
//! WHERE IT WRITES, AND WHERE IT DOES NOT.
//!
//!   HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run
//!
//! The per-user key. Not HKEY_LOCAL_MACHINE, which is the all-users one and
//! needs administrator rights: Victor is not an application that should ever
//! ask for those, and an installer that silently acquires them for a
//! convenience feature is how a personal assistant becomes something IT
//! departments ban. Nothing here elevates, and nothing here touches another
//! account.
//!
//! WHAT IT WRITES. The full path to Victor's own executable, quoted, with
//! `--dock`. The quoting matters: a path under "Program Files" without them
//! is read by Windows as a command called `C:\Program` with arguments, which
//! is both broken and the classic unquoted-service-path problem. The flag
//! matters too - a Victor that throws its main window up over whatever you
//! were doing at login is a Victor that gets removed from this key within a
//! week. Starting with himself means being at the edge of the screen, not in
//! front of it.
//!
//! IT IS ALWAYS REVERSIBLE, FROM INSIDE VICTOR. The tray carries a checked
//! item that turns it off, and turning it off deletes the value rather than
//! writing an empty one. Somebody who removes the key by hand in regedit
//! gets the same result, and `status` will agree with them.

use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutostartStatus {
    /// Whether Victor is registered to start at login right now.
    pub enabled: bool,
    /// False off Windows, and false when the executable's own path cannot
    /// be determined - there is nothing to register in either case, and the
    /// interface must be able to say so rather than offer a dead switch.
    pub supported: bool,
    /// Exactly what is, or would be, written. Shown in settings, because a
    /// feature that edits the registry should say what it put there.
    pub command: Option<String>,
}

/// The registry path, as one place rather than three string literals.
#[cfg(windows)]
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

/// The value's name under that key. Victor's, and nobody else's.
#[cfg(windows)]
const VALUE: &str = "Victor";

/// The command line: the executable, quoted, started into the dock.
///
/// `None` when the executable's own path is not available, which is the one
/// case where writing anything would be a guess.
fn command_line() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    let path = exe.to_str()?;
    Some(format!("\"{path}\" --dock"))
}

/// Was this process started by the login entry rather than by a person?
///
/// Read from the arguments rather than from the registry, because the
/// question is "how was I started", and the key can be changed between the
/// launch and the moment anything asks.
pub fn started_into_dock() -> bool {
    std::env::args().any(|argument| argument == "--dock")
}

#[cfg(windows)]
mod platform {
    use super::{RUN_KEY, VALUE};
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ,
    };

    /// Null-terminated UTF-16, which is what every one of these wants.
    fn wide(text: &str) -> HSTRING {
        HSTRING::from(text)
    }

    pub fn read() -> Option<String> {
        let subkey = wide(RUN_KEY);
        let value = wide(VALUE);

        // Asked for twice: once for the size, once for the data. Passing a
        // guessed buffer size here is how this function would one day
        // truncate somebody's path.
        let mut size: u32 = 0;
        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                PCWSTR(value.as_ptr()),
                RRF_RT_REG_SZ,
                None,
                None,
                Some(&mut size),
            )
        };
        if status != ERROR_SUCCESS || size == 0 {
            return None;
        }

        let mut buffer = vec![0u8; size as usize];
        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                PCWSTR(value.as_ptr()),
                RRF_RT_REG_SZ,
                None,
                Some(buffer.as_mut_ptr().cast()),
                Some(&mut size),
            )
        };
        if status != ERROR_SUCCESS {
            return None;
        }

        // Back from bytes to UTF-16, then drop the terminator. An odd byte
        // count is not a string this wrote, so it is refused rather than
        // rounded.
        if buffer.len() % 2 != 0 {
            return None;
        }
        let units: Vec<u16> = buffer
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        let end = units.iter().position(|unit| *unit == 0).unwrap_or(units.len());
        String::from_utf16(&units[..end]).ok()
    }

    pub fn write(command: &str) -> Result<(), String> {
        let subkey = wide(RUN_KEY);
        let value = wide(VALUE);
        let data = wide(command);

        // The byte length includes the terminator. Without it Windows
        // stores a string the next reader has to guess the end of.
        let bytes = unsafe {
            std::slice::from_raw_parts(
                data.as_ptr().cast::<u8>(),
                (data.len() + 1) * std::mem::size_of::<u16>(),
            )
        };

        let status = unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                PCWSTR(value.as_ptr()),
                REG_SZ.0,
                Some(bytes.as_ptr().cast()),
                bytes.len() as u32,
            )
        };

        if status == ERROR_SUCCESS {
            Ok(())
        } else {
            Err(format!("the registry refused the write (code {})", status.0))
        }
    }

    pub fn remove() -> Result<(), String> {
        let subkey = wide(RUN_KEY);
        let value = wide(VALUE);

        let status = unsafe {
            RegDeleteKeyValueW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                PCWSTR(value.as_ptr()),
            )
        };

        // Already gone is the state that was asked for, so it is a success.
        // Treating "not found" as a failure would make the tray's off
        // switch report an error for somebody who used regedit first.
        if status == ERROR_SUCCESS || read().is_none() {
            Ok(())
        } else {
            Err(format!("the registry refused the delete (code {})", status.0))
        }
    }
}

#[cfg(not(windows))]
mod platform {
    pub fn read() -> Option<String> {
        None
    }

    pub fn write(_command: &str) -> Result<(), String> {
        Err("Starting at login is only available on Windows.".to_string())
    }

    pub fn remove() -> Result<(), String> {
        Ok(())
    }
}

#[tauri::command]
pub fn autostart_status() -> AutostartStatus {
    let command = command_line();

    AutostartStatus {
        enabled: platform::read().is_some(),
        supported: cfg!(windows) && command.is_some(),
        command,
    }
}

/// Turn it on, or correct it.
///
/// Writing unconditionally rather than skipping when a value is already
/// there: Victor may have been moved since it was written, and a login
/// entry pointing at where the executable used to be is worse than none,
/// because it fails silently every morning.
#[tauri::command]
pub fn autostart_enable() -> Result<AutostartStatus, String> {
    if crate::stick::home().is_some() {
        return Err("Victor is running from a disk, which will not be here the next time this computer starts.".into());
    }
    let command = command_line().ok_or_else(|| {
        "Victor cannot work out where his own program file is, so there is \
         nothing to register."
            .to_string()
    })?;

    platform::write(&command)?;
    Ok(autostart_status())
}

#[tauri::command]
pub fn autostart_disable() -> Result<AutostartStatus, String> {
    platform::remove()?;
    Ok(autostart_status())
}
