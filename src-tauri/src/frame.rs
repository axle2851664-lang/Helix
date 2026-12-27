//! Victor's main window: where it is, how big, and what its corner does.
//!
//! The window has no Windows title bar, so minimise, maximise and close are
//! Victor's own and come here. This is the main window only. The small sphere
//! on the edge of the screen has no controls and is not meant to.
//!
//! IT COMES BACK WHERE IT WAS, OR SOMEWHERE YOU CAN REACH IT. A window saved
//! on a monitor that has since been unplugged is brought back onto one that is
//! there. The size it had before being maximised is what is kept, so restoring
//! goes back to that and not to a full-screen window that is not maximised.
//!
//! CLOSE ASKS THE PAGE FIRST. Whether something is still running is known
//! there, not here. If the page does not answer - it has crashed, or is still
//! loading - the window is hidden after a moment anyway: a close button that
//! depends on the thing being closed is one that fails when it matters.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

use crate::dock::{Screen, MAIN};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub maximised: bool,
}

/// Enough of the top of the window to take hold of.
const HANDLE: i32 = 160;
const SMALLEST: (i32, i32) = (960, 640);

/// A saved place, moved and shrunk until it can be used on these screens.
pub fn fit(saved: Place, screens: &[Screen], main: Option<Screen>) -> Place {
    let reachable = |screen: &Screen| {
        let across = (saved.x + saved.width).min(screen.x + screen.width) - saved.x.max(screen.x);
        // The top edge is what can be dragged, so it is the top edge that has
        // to be on a screen.
        across >= HANDLE && saved.y >= screen.y && saved.y < screen.y + screen.height - 40
    };
    if let Some(screen) = screens.iter().find(|screen| reachable(screen)) {
        return Place {
            width: saved.width.clamp(SMALLEST.0.min(screen.width), screen.width),
            height: saved.height.clamp(SMALLEST.1.min(screen.height), screen.height),
            ..saved
        };
    }
    let Some(screen) = main.or(screens.first().copied()) else { return saved };
    let width = saved.width.clamp(SMALLEST.0.min(screen.width), screen.width);
    let height = saved.height.clamp(SMALLEST.1.min(screen.height), screen.height);
    Place {
        x: screen.x + (screen.width - width) / 2,
        y: screen.y + (screen.height - height) / 2,
        width,
        height,
        maximised: saved.maximised,
    }
}

fn file() -> Option<PathBuf> {
    let base = std::env::var("APPDATA").or_else(|_| std::env::var("HOME")).ok()?;
    let folder = PathBuf::from(base).join("Victor");
    std::fs::create_dir_all(&folder).ok()?;
    Some(folder.join("window.json"))
}

static LAST: Mutex<Option<Place>> = Mutex::new(None);
static SAVING: AtomicBool = AtomicBool::new(false);
static HEARD: AtomicBool = AtomicBool::new(false);

fn last() -> std::sync::MutexGuard<'static, Option<Place>> {
    LAST.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn save() {
    if let (Some(place), Some(path)) = (*last(), file()) {
        if let Ok(json) = serde_json::to_string(&place) {
            let _ = std::fs::write(path, json);
        }
    }
}

/// Put the window back where it was. Called once, before it is seen.
pub fn restore(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN) else { return };
    let saved: Option<Place> = file()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str(&text).ok());
    let Some(saved) = saved else { return };

    let as_screen = |monitor: &tauri::Monitor| Screen {
        x: monitor.position().x,
        y: monitor.position().y,
        width: monitor.size().width as i32,
        height: monitor.size().height as i32,
    };
    let screens: Vec<Screen> =
        window.available_monitors().unwrap_or_default().iter().map(as_screen).collect();
    let main = window.primary_monitor().ok().flatten().as_ref().map(as_screen);
    let place = fit(saved, &screens, main);

    let _ = window.set_size(PhysicalSize::new(place.width as u32, place.height as u32));
    let _ = window.set_position(PhysicalPosition::new(place.x, place.y));
    if place.maximised {
        let _ = window.maximize();
    }
    *last() = Some(place);
}

/// The window moved or changed size. Remembered now, written in a moment:
/// this is called for every pixel of a drag.
pub fn moved(window: &tauri::Window) {
    // The whole screen is not a size it was given, and is not to open at.
    if window.is_minimized().unwrap_or(true) || window.is_fullscreen().unwrap_or(false) {
        return;
    }
    let maximised = window.is_maximized().unwrap_or(false);
    {
        let mut place = last();
        if maximised {
            if let Some(known) = place.as_mut() {
                known.maximised = true;
            }
        } else if let (Ok(at), Ok(size)) = (window.outer_position(), window.inner_size()) {
            *place = Some(Place {
                x: at.x,
                y: at.y,
                width: size.width as i32,
                height: size.height as i32,
                maximised: false,
            });
        }
    }
    if !SAVING.swap(true, Ordering::SeqCst) {
        std::thread::spawn(|| {
            std::thread::sleep(Duration::from_millis(700));
            SAVING.store(false, Ordering::SeqCst);
            save();
        });
    }
}

/// The window was asked to close, by its button, Alt+F4 or the taskbar.
pub fn close_asked(app: &AppHandle) {
    save();
    HEARD.store(false, Ordering::SeqCst);
    let _ = app.emit("main:close-asked", ());
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(1500));
        if !HEARD.load(Ordering::SeqCst) {
            hide(&app);
        }
    });
}

fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.hide();
    }
    let _ = crate::dock::dock_show(app.clone());
}

fn main_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(MAIN).ok_or_else(|| "The window is not there.".to_string())
}

#[tauri::command]
pub fn frame_minimise(app: AppHandle) -> Result<(), String> {
    main_window(&app)?.minimize().map_err(|error| error.to_string())
}

/// Maximise, or go back to the size it had. The answer is which it is now.
#[tauri::command]
pub fn frame_maximise(app: AppHandle) -> Result<bool, String> {
    let window = main_window(&app)?;
    let maximised = window.is_maximized().map_err(|error| error.to_string())?;
    if maximised { window.unmaximize() } else { window.maximize() }
        .map_err(|error| error.to_string())?;
    Ok(!maximised)
}

/// Fill the whole screen, or go back. The answer is which it is now.
#[tauri::command]
pub fn frame_fullscreen(app: AppHandle, on: bool) -> Result<bool, String> {
    let window = main_window(&app)?;
    if window.is_fullscreen().unwrap_or(false) != on {
        window.set_fullscreen(on).map_err(|error| error.to_string())?;
    }
    Ok(on)
}

#[tauri::command]
pub fn frame_maximised(app: AppHandle) -> bool {
    main_window(&app).and_then(|w| w.is_maximized().map_err(|e| e.to_string())).unwrap_or(false)
}

/// The page has taken over the closing and will say how it ends.
#[tauri::command]
pub fn frame_close_heard() {
    HEARD.store(true, Ordering::SeqCst);
}

/// Put the window away and stay running, with the sphere and the tray icon.
#[tauri::command]
pub fn frame_hide(app: AppHandle) {
    save();
    hide(&app);
}

/// Follow the mouse until the button comes up.
#[tauri::command]
pub fn frame_drag(app: AppHandle) -> Result<(), String> {
    main_window(&app)?.start_dragging().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAIN_SCREEN: Screen = Screen { x: 0, y: 0, width: 1920, height: 1080 };
    const LEFT_SCREEN: Screen = Screen { x: -1920, y: 0, width: 1920, height: 1080 };

    fn at(x: i32, y: i32, width: i32, height: i32) -> Place {
        Place { x, y, width, height, maximised: false }
    }

    #[test]
    fn a_place_that_works_is_left_exactly_alone() {
        let place = at(-1500, 40, 1200, 800);
        assert_eq!(fit(place, &[MAIN_SCREEN, LEFT_SCREEN], Some(MAIN_SCREEN)), place);
    }

    #[test]
    fn a_window_on_a_monitor_that_is_gone_comes_back() {
        let found = fit(at(-1500, 40, 1200, 800), &[MAIN_SCREEN], Some(MAIN_SCREEN));
        assert_eq!(found, at(360, 140, 1200, 800));
    }

    #[test]
    fn a_window_that_cannot_be_taken_hold_of_is_not_a_window() {
        // Its top is above the screen, below it, or only a sliver is left.
        for lost in [at(100, -300, 1200, 800), at(100, 1070, 1200, 800), at(1850, 100, 1200, 800)] {
            let found = fit(lost, &[MAIN_SCREEN], Some(MAIN_SCREEN));
            assert!(found.x >= 0 && found.y >= 0 && found.x + found.width <= 1920, "{lost:?}");
        }
    }

    #[test]
    fn a_window_from_a_bigger_monitor_is_made_to_fit() {
        let small = Screen { x: 0, y: 0, width: 1366, height: 768 };
        let found = fit(at(0, 0, 2560, 1400), &[small], Some(small));
        assert_eq!((found.width, found.height), (1366, 768));
        let tiny = Screen { x: 0, y: 0, width: 800, height: 600 };
        assert_eq!(fit(at(0, 0, 2560, 1400), &[tiny], Some(tiny)).width, 800);
    }

    #[test]
    fn being_maximised_survives_a_change_of_monitors() {
        let saved = Place { maximised: true, ..at(-1500, 40, 1200, 800) };
        assert!(fit(saved, &[MAIN_SCREEN], Some(MAIN_SCREEN)).maximised);
        assert_eq!(fit(saved, &[], None), saved);
    }
}
