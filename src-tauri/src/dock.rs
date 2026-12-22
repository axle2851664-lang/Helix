//! Victor, still there after you close his window.
//!
//! Two things make that true, and they are different problems.
//!
//! **The process has to survive.** Tauri exits when the last window closes.
//! The main window's close button is intercepted and hides the window
//! instead, and `ExitRequested` is prevented, so the only ways out are the
//! tray's Quit item and the operating system.
//!
//! **There has to be something to look at.** A second window - undecorated,
//! always on top, off the taskbar - docked to one edge of the primary
//! monitor, showing the sphere and nothing else. It is a doorway back in,
//! not a second copy of the application.
//!
//! WHAT THIS DELIBERATELY DOES NOT DO.
//!
//! It does not start at login. Writing a Run key is a change to the
//! machine outside Victor's own folder, and nobody asked for it yet. The
//! command for it is not here at all, rather than here and disabled: a
//! disabled command is one `if` away from running.
//!
//! It does not take focus. The dock is `focused(false)` on creation and
//! never calls `set_focus`, because a window that steals focus while you
//! are typing somewhere else is the single fastest way to get an
//! always-on-top widget uninstalled.
//!
//! It is not click-through. A transparent window that swallows clicks over
//! its empty corners would make a strip of the screen edge dead, and
//! making it click-through-where-empty needs per-pixel hit testing that
//! Tauri does not expose. The window is therefore small and tight to the
//! edge rather than large and mostly empty.

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl,
    WebviewWindowBuilder,
};

/// The dock window's label. Also how `main` is told apart from it.
pub const DOCK: &str = "dock";
pub const MAIN: &str = "main";

/// How big the dock is, in logical pixels before scaling.
const DOCK_WIDTH: f64 = 132.0;
const DOCK_HEIGHT: f64 = 132.0;

/// How far off the screen edge it sits.
const MARGIN: f64 = 18.0;

/// How much room the right-click menu needs beside the sphere.
///
/// The window grows leftward by exactly this much, and the sphere keeps the
/// column it already had on the right. That is the whole point: the thing
/// under the cursor must not move out from under the cursor the instant the
/// menu opens.
///
/// It grows rather than staying large because the extra area is part of an
/// always-on-top window. Transparent or not, it swallows clicks meant for
/// whatever is underneath, so a permanently wide dock would be a dead strip
/// down the side of the screen all day for the sake of a menu that is open
/// for two seconds.
const MENU_WIDTH: f64 = 236.0;
const MENU_HEIGHT: f64 = 236.0;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockState {
    /// Whether the dock window exists and is visible right now.
    pub showing: bool,
    /// Whether the main window is visible. The dock uses this to decide
    /// whether clicking it should open the window or merely focus it.
    pub main_visible: bool,
}

/// Where the dock goes: the right edge of the monitor the main window is on,
/// vertically centred.
///
/// Measured from the monitor's own position rather than from zero, because a
/// second monitor to the left of the primary has negative coordinates and
/// anything assuming an origin at zero puts the dock on the wrong screen.
fn place(app: &AppHandle, window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let _ = app;
    place_sized(window, DOCK_WIDTH, DOCK_HEIGHT)
}

/// Put a window of this logical size against the right edge, vertically
/// centred, with the sphere's own column flush to the margin.
///
/// Both the compact dock and the dock-with-menu go through here, so the two
/// cannot drift apart in which monitor they land on or how they handle a
/// scale factor. The sphere occupies the rightmost `DOCK_WIDTH` of whatever
/// width is asked for, which is why a wider window has to start further
/// left by exactly the difference, and the arithmetic for that lives in one
/// place rather than at each call.
fn place_sized(window: &tauri::WebviewWindow, logical_width: f64, logical_height: f64) -> tauri::Result<()> {
    let monitor = match window.primary_monitor()? {
        Some(monitor) => monitor,
        // No monitor information: leave it where the builder put it rather
        // than computing a position from numbers we do not have.
        None => return Ok(()),
    };

    let scale = monitor.scale_factor();
    let area = monitor.size();
    let origin = monitor.position();

    let width = (logical_width * scale) as i32;
    let height = (logical_height * scale) as i32;
    let margin = (MARGIN * scale) as i32;

    let x = origin.x + area.width as i32 - width - margin;
    let y = origin.y + (area.height as i32 - height) / 2;

    window.set_size(PhysicalSize::new(width as u32, height as u32))?;
    window.set_position(PhysicalPosition::new(x, y))?;
    Ok(())
}

/// What the dock's sphere is showing, sent to it by the main window.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DockVoice {
    pub listening: bool,
    pub speaking: bool,
}

/// Press the sphere: start talking, without opening anything.
///
/// Pressing the dock used to open the main window, which is the one thing
/// the person asked it not to do. The point of a sphere on the edge of the
/// screen is that Victor is there without a window being there, so a press
/// now wakes the microphone and the window stays wherever it was.
///
/// The work happens in the main window, not here. That window holds the
/// kernel, the voice pipeline and the conversation, and it goes on running
/// while hidden - so this is a nudge sent to it, not a second Victor
/// started in a 132px webview. If it is not running there is nothing to
/// nudge, and that is said rather than swallowed: a sphere that answers a
/// press with silence is indistinguishable from a broken one.
#[tauri::command]
pub fn dock_summon(app: AppHandle) -> Result<(), String> {
    let Some(main) = app.get_webview_window(MAIN) else {
        return Err("Victor is not running.".into());
    };
    main.emit("dock:summon", ()).map_err(|error| error.to_string())
}

/// Tell the dock what the microphone is doing, so its sphere can show it.
///
/// Without this the sphere is a button with no feedback: you press it, the
/// window stays hidden, and nothing on screen says whether Victor heard
/// you. The main window is the only thing that knows, so it reports, and
/// the dock animates on what it is told rather than on a guess.
#[tauri::command]
pub fn dock_voice(app: AppHandle, listening: bool, speaking: bool) -> Result<(), String> {
    // Not an error when the dock is hidden: the person took it off the
    // sidebar, and the main window should not start failing because of it.
    if let Some(dock) = app.get_webview_window(DOCK) {
        let _ = dock.emit("dock:voice", DockVoice { listening, speaking });
    }
    Ok(())
}

/// Make room for the dock's own right-click menu, or take it away again.
///
/// Called by the dock window itself, which is the only thing that knows
/// whether its menu is open. Resizing from the web side rather than
/// rendering a native menu keeps the menu looking like the rest of Victor
/// instead of like a Windows context menu; the cost is this command, and
/// the dock having to remember to close it.
#[tauri::command]
pub fn dock_menu(app: AppHandle, open: bool) -> Result<(), String> {
    let Some(window) = app.get_webview_window(DOCK) else {
        // No dock window, nothing to resize. Not an error: the dock may
        // have been hidden by the item the user just chose.
        return Ok(());
    };

    let (width, height) = if open {
        (DOCK_WIDTH + MENU_WIDTH, MENU_HEIGHT.max(DOCK_HEIGHT))
    } else {
        (DOCK_WIDTH, DOCK_HEIGHT)
    };

    place_sized(&window, width, height).map_err(|error| error.to_string())
}

/// Build the dock window, or return the one already there.
///
/// The URL carries `#dock`, which is how the one bundle knows to render the
/// sphere alone instead of the whole application. A separate HTML entry
/// point would mean a second build target for one component.
fn ensure(app: &AppHandle) -> tauri::Result<tauri::WebviewWindow> {
    if let Some(existing) = app.get_webview_window(DOCK) {
        return Ok(existing);
    }

    let window = WebviewWindowBuilder::new(app, DOCK, WebviewUrl::App("index.html#dock".into()))
        .title("Victor")
        .inner_size(DOCK_WIDTH, DOCK_HEIGHT)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        // Never on creation, and never afterwards. See the note at the top.
        .focused(false)
        .build()?;

    place(app, &window)?;
    Ok(window)
}

#[tauri::command]
pub fn dock_show(app: AppHandle) -> Result<(), String> {
    let window = ensure(&app).map_err(|error| error.to_string())?;
    window.show().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn dock_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(DOCK) {
        window.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn dock_state(app: AppHandle) -> DockState {
    let showing = app
        .get_webview_window(DOCK)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false);

    let main_visible = app
        .get_webview_window(MAIN)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false);

    DockState {
        showing,
        main_visible,
    }
}

/// Bring the main window back, from the dock or from the tray.
///
/// `unminimize` before `show` because a window hidden while minimised comes
/// back minimised, which looks exactly like the click having done nothing.
#[tauri::command]
pub fn dock_open_main(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window(MAIN)
        .ok_or_else(|| "The main window is gone.".to_string())?;

    let _ = window.unminimize();
    window.show().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

/// Hide the main window without ending the process.
#[tauri::command]
pub fn dock_hide_main(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(MAIN) {
        window.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// Leave for real.
///
/// Separate from hiding, and reachable only from the tray menu and from a
/// Quit the person chooses, because with the close button hiding the window
/// there has to be one unambiguous way out.
#[tauri::command]
pub fn dock_quit(app: AppHandle) {
    app.exit(0);
}

/* ------------------------------------------------------------------ */
/* The tray                                                           */
/* ------------------------------------------------------------------ */

use crate::autostart;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

/// The "Start with Windows" item, kept so its tick can be corrected.
///
/// Held in Tauri's managed state rather than captured by the menu-event
/// closure. `TrayIcon` has no getter for its own menu, so there is no way
/// to find the item again from the handle alone, and capturing it in the
/// closure would keep it alive for the process's lifetime whether or not
/// the tray still exists.
struct LoginItem(CheckMenuItem<tauri::Wry>);

/// Why there is a tray icon at all.
///
/// Not for completeness. With the close button hiding the window, a person
/// who also hides the dock has an application running that they can neither
/// reach nor stop except through Task Manager. The tray is the guaranteed
/// way back and the one unambiguous way out, and the dock's hide control
/// exists only because the tray does.
pub fn install_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Victor", true, None::<&str>)?;
    // Worded the same as the dock's own right-click menu. Two menus that
    // do the same thing under two different names is two features as far
    // as the person reading them is concerned.
    let show_dock = MenuItem::with_id(app, "show-dock", "Put him on the sidebar", true, None::<&str>)?;
    let hide_dock =
        MenuItem::with_id(app, "hide-dock", "Remove from the sidebar", true, None::<&str>)?;

    /*
      Starting at login, with its switch beside the thing it starts.

      Checked from the registry each time the tray is built rather than
      from anything Victor remembers, so somebody who deleted the value in
      regedit sees an unchecked box. A remembered flag would disagree with
      the machine and the machine would be right.

      Disabled rather than hidden where it cannot work - off Windows, or
      when the executable's own path is unavailable - because an absent
      switch looks like a missing feature and a greyed one does not.
    */
    let login = autostart::autostart_status();
    let start_with_windows = CheckMenuItem::with_id(
        app,
        "autostart",
        "Start with Windows",
        login.supported,
        login.enabled,
        None::<&str>,
    )?;

    let quit = MenuItem::with_id(app, "quit", "Quit Victor", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[&open, &show_dock, &hide_dock, &start_with_windows, &quit],
    )?;

    let mut tray = TrayIconBuilder::with_id("victor")
        .menu(&menu)
        // The menu is for the right button. A left click should do the
        // common thing directly rather than make you read a menu to get to
        // the only item you ever want.
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = dock_open_main(tray.app_handle().clone());
            }
        });

    // The application's own icon when there is one. A tray with no icon is
    // an invisible tray on Windows, so this is worth the lookup.
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }

    tray.build(app)?;
    app.manage(LoginItem(start_with_windows));
    Ok(())
}

fn on_menu(app: &AppHandle, event: MenuEvent) {
    match event.id.as_ref() {
        "open" => {
            let _ = dock_open_main(app.clone());
        }
        "show-dock" => {
            let _ = dock_show(app.clone());
        }
        "hide-dock" => {
            let _ = dock_hide(app.clone());
        }
        "autostart" => {
            /*
              Toggled from what the registry says now, not from the menu
              item's own checked state. The two can disagree - regedit, or
              another copy of Victor - and the registry is the one that
              decides whether Victor actually starts.

              The item is then set to whatever the registry ended up
              holding, including after a failure, so a write that was
              refused leaves an unchecked box rather than a checked one
              that lies.
            */
            let enabled = autostart::autostart_status().enabled;
            let outcome = if enabled {
                autostart::autostart_disable()
            } else {
                autostart::autostart_enable()
            };

            match outcome {
                Ok(status) => {
                    if let Some(item) = app.try_state::<LoginItem>() {
                        let _ = item.0.set_checked(status.enabled);
                    }
                }
                Err(error) => {
                    eprintln!("Victor: starting at login could not be changed: {error}");
                    if let Some(item) = app.try_state::<LoginItem>() {
                        let _ = item.0.set_checked(autostart::autostart_status().enabled);
                    }
                }
            }
        }
        "quit" => app.exit(0),
        _ => {}
    }
}
