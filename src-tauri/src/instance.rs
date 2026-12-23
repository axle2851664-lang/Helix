//! Making sure there is only one Victor.
//!
//! Nothing stopped a second one starting. Two Victors is not a cosmetic
//! problem: both draw a sphere, both poll brightness, both hold the
//! same settings file open and write it from two places, and both fight
//! over port 5173 in development. The second one also looks exactly
//! like the first, so the usual way of discovering any of this is a
//! setting that will not stay changed.
//!
//! A named mutex is the Windows way of asking "is one already running".
//! The name is per-user, not global, because two people logged into the
//! same machine each get their own Victor and neither should block the
//! other.
//!
//! WHAT THE SECOND INSTANCE DOES MATTERS AS MUCH AS STOPPING IT. Exiting
//! silently would make double-clicking the icon look broken. So it finds
//! the window that already exists, brings it to the front, and only then
//! exits - the behaviour somebody actually wanted when they clicked.

/// What a start-up check found.
#[derive(Debug, PartialEq, Eq)]
pub enum Instance {
    /// Nothing else is running. Carry on.
    First,
    /// Another Victor holds the lock.
    Another,
    /// The check could not be made.
    ///
    /// Treated as First by the caller, deliberately: refusing to start
    /// because a check failed would turn a broken check into a broken
    /// application, and a duplicate Victor is a smaller harm than no
    /// Victor at all.
    Unknown,
}

/// The window title a second instance looks for.
pub const MAIN_WINDOW_TITLE: &str = "Victor";

#[cfg(windows)]
mod platform {
    use super::Instance;
    use std::sync::OnceLock;
    use windows::core::HSTRING;
    use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, HANDLE};
    use windows::Win32::System::Threading::CreateMutexW;

    /*
      The handle is kept for the life of the process. A mutex released
      when its handle drops would be released at the end of this
      function, making the guard hold for microseconds and then stop -
      a check that passes and protects nothing.
    */
    static LOCK: OnceLock<usize> = OnceLock::new();

    pub fn claim(name: &str) -> Instance {
        // Local\ rather than Global\: two people signed into the same
        // machine each get their own Victor, and one must not block
        // the other.
        let full = HSTRING::from(format!("Local\\{name}"));

        unsafe {
            match CreateMutexW(None, true, &full) {
                Ok(handle) => {
                    let already = windows::Win32::Foundation::GetLastError() == ERROR_ALREADY_EXISTS;
                    if already {
                        return Instance::Another;
                    }
                    let _ = LOCK.set(handle.0 as usize);
                    Instance::First
                }
                Err(_) => Instance::Unknown,
            }
        }
    }

    /// Bring the Victor that is already running to the front.
    ///
    /// Best effort by design: failing to raise the old window is no
    /// reason for the new one to stay open as a duplicate.
    pub fn raise_existing(title: &str) -> bool {
        use windows::Win32::UI::WindowsAndMessaging::{
            FindWindowW, SetForegroundWindow, ShowWindow, SW_RESTORE,
        };

        unsafe {
            let Ok(window) = FindWindowW(None, &HSTRING::from(title)) else {
                return false;
            };
            if window.0.is_null() {
                return false;
            }
            // Restore first: a minimised window cannot be brought to
            // the front, so focusing without this does nothing visible.
            let _ = ShowWindow(window, SW_RESTORE);
            SetForegroundWindow(window).as_bool()
        }
    }

    pub fn _unused(_: HANDLE) {}
}

#[cfg(not(windows))]
mod platform {
    use super::Instance;

    pub fn claim(_name: &str) -> Instance {
        // No mutex here, and no guess at one. Victor ships on Windows;
        // reporting First is honest about this platform doing no check
        // rather than pretending to have made one.
        Instance::Unknown
    }

    pub fn raise_existing(_title: &str) -> bool {
        false
    }
}

/// Claim the single-instance lock for this user.
pub fn claim(name: &str) -> Instance {
    platform::claim(name)
}

/// Raise the Victor that already holds the lock. True when it worked.
pub fn raise_existing(title: &str) -> bool {
    platform::raise_existing(title)
}

/// Whether this process should go on starting.
///
/// Split out from the platform call so the decision itself is testable
/// without a Windows mutex: the rule is "stop only when another
/// instance is certainly there".
pub fn should_start(found: &Instance) -> bool {
    !matches!(found, Instance::Another)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_when_nothing_else_holds_the_lock() {
        assert!(should_start(&Instance::First));
    }

    #[test]
    fn stops_when_another_victor_is_running() {
        assert!(!should_start(&Instance::Another));
    }

    /*
      A check that could not be made must not stop Victor. A duplicate
      is a smaller harm than an application that will not open because
      a mutex call failed.
    */
    #[test]
    fn starts_when_the_check_could_not_be_made() {
        assert!(should_start(&Instance::Unknown));
    }
}
