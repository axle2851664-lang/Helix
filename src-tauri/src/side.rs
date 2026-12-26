//! The side chat: a tall narrow window beside the sphere, for typing to
//! Victor over whatever else is on the screen, or over nothing.
//!
//! IT IS A WINDOW ONTO VICTOR AND NOT ANOTHER ONE. The main window holds the
//! kernel, the conversation and the settings, and goes on running while it is
//! hidden. What is typed here is handed to it, and what to show comes back.
//! Two of them writing one settings file is how a setting stops staying
//! changed.
//!
//! IT IS ALSO WHERE HE ASKS when the main window is put away. A question on a
//! hidden window is one nobody can answer, and he would wait on it for ever.

use serde_json::Value;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::dock::{Screen, DOCK, MAIN};

pub const SIDE: &str = "side";
const WIDTH: f64 = 400.0;
const MARGIN: f64 = 12.0;

/// Where to put it: beside the sphere, on whichever side has room, the height
/// of the screen. With no sphere, against the right edge.
///
/// Beside and not over. The sphere is the only way to the microphone.
pub fn beside(sphere: Option<Screen>, area: Screen, width: i32, margin: i32) -> Screen {
    let width = width.min(area.width - 2 * margin).max(1);
    let (left, right) = (area.x + margin, area.x + area.width - margin - width);
    let x = match sphere {
        Some(sphere) => {
            let before = sphere.x - margin - width;
            let after = sphere.x + sphere.width + margin;
            if before >= left {
                before
            } else {
                after
            }
        }
        None => right,
    };
    Screen {
        x: x.clamp(left, right.max(left)),
        y: area.y + margin,
        width,
        height: (area.height - 2 * margin).max(1),
    }
}

/// The part of the sphere's monitor that the taskbar leaves free.
fn area(app: &AppHandle) -> Option<(Screen, f64, Option<Screen>)> {
    let dock = app.get_webview_window(DOCK).filter(|dock| dock.is_visible().unwrap_or(false));
    let monitor = dock
        .as_ref()
        .and_then(|dock| dock.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())?;
    let free = monitor.work_area();
    let sphere = dock.and_then(|dock| {
        let (at, size) = (dock.outer_position().ok()?, dock.outer_size().ok()?);
        Some(Screen { x: at.x, y: at.y, width: size.width as i32, height: size.height as i32 })
    });
    Some((
        Screen {
            x: free.position.x,
            y: free.position.y,
            width: free.size.width as i32,
            height: free.size.height as i32,
        },
        monitor.scale_factor(),
        sphere,
    ))
}

fn put(app: &AppHandle, window: &WebviewWindow) {
    let Some((free, scale, sphere)) = area(app) else { return };
    let spot = beside(sphere, free, (WIDTH * scale) as i32, (MARGIN * scale) as i32);
    let _ = window.set_size(PhysicalSize::new(spot.width as u32, spot.height as u32));
    let _ = window.set_position(PhysicalPosition::new(spot.x, spot.y));
}

/// Async, because a window made from a blocking command waits on the thread
/// that would have to make it.
pub async fn open(app: AppHandle) -> Result<(), String> {
    let window = match app.get_webview_window(SIDE) {
        Some(window) => window,
        None => WebviewWindowBuilder::new(&app, SIDE, WebviewUrl::App("index.html#side".into()))
            // Not plain "Victor". That is how a second start finds the first.
            .title("Victor side chat")
            .inner_size(WIDTH, 700.0)
            .min_inner_size(300.0, 320.0)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build()
            .map_err(|error| format!("The side chat would not open: {error}"))?,
    };
    // Where it was left, if it is already up. Otherwise beside the sphere,
    // which may have been moved since.
    if !window.is_visible().unwrap_or(false) {
        put(&app, &window);
    }
    window.show().map_err(|error| error.to_string())?;
    let _ = window.set_focus();
    Ok(())
}

#[tauri::command]
pub async fn side_open(app: AppHandle) -> Result<(), String> {
    open(app).await
}

/// Open it only if there is nowhere else to see a question: the main window is
/// hidden or minimised.
#[tauri::command]
pub async fn side_open_if_away(app: AppHandle) -> Result<bool, String> {
    let here = app.get_webview_window(MAIN).is_some_and(|main| {
        main.is_visible().unwrap_or(false) && !main.is_minimized().unwrap_or(false)
    });
    if here {
        return Ok(false);
    }
    open(app).await.map(|()| true)
}

#[tauri::command]
pub fn side_close(app: AppHandle) {
    if let Some(window) = app.get_webview_window(SIDE) {
        let _ = window.hide();
    }
}

/// From the side chat to Victor.
#[tauri::command]
pub fn side_ask(app: AppHandle, ask: Value) -> Result<(), String> {
    if app.get_webview_window(MAIN).is_none() {
        return Err("Victor is not running.".into());
    }
    app.emit_to(MAIN, "side:ask", ask).map_err(|error| error.to_string())
}

/// From Victor to the side chat. Nothing to tell when it is not open.
#[tauri::command]
pub fn side_tell(app: AppHandle, state: Value) -> Result<(), String> {
    if app.get_webview_window(SIDE).is_none() {
        return Ok(());
    }
    app.emit_to(SIDE, "side:state", state).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const DESK: Screen = Screen { x: 0, y: 0, width: 1920, height: 1040 };

    fn sphere(x: i32) -> Option<Screen> {
        Some(Screen { x, y: 450, width: 132, height: 132 })
    }

    fn covers(panel: Screen, ball: Screen) -> bool {
        panel.x < ball.x + ball.width && ball.x < panel.x + panel.width
    }

    #[test]
    fn stands_beside_the_sphere_wherever_it_is() {
        for x in [1770, 900, 500, 10, 0] {
            let panel = beside(sphere(x), DESK, 400, 12);
            assert!(!covers(panel, sphere(x).unwrap()), "over a sphere at {x}: {panel:?}");
            assert!(panel.x >= 12 && panel.x + panel.width <= 1908, "{panel:?}");
            assert_eq!((panel.y, panel.height), (12, 1016));
        }
        assert_eq!(beside(sphere(1770), DESK, 400, 12).x, 1358);
        assert_eq!(beside(sphere(10), DESK, 400, 12).x, 154);
    }

    #[test]
    fn with_no_sphere_it_takes_the_right_edge() {
        assert_eq!(beside(None, DESK, 400, 12).x, 1508);
    }

    #[test]
    fn works_on_a_monitor_that_does_not_start_at_nought() {
        let left = Screen { x: -1920, y: 100, width: 1920, height: 1000 };
        let panel = beside(sphere(-150), left, 400, 12);
        assert_eq!((panel.x, panel.y), (-562, 112));
    }

    #[test]
    fn is_never_wider_or_taller_than_the_screen() {
        let small = Screen { x: 0, y: 0, width: 380, height: 300 };
        let panel = beside(sphere(200), small, 400, 12);
        assert!(panel.x >= 0 && panel.x + panel.width <= 380 && panel.height <= 300);
    }
}
