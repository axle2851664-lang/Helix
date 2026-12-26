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

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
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
const MENU_HEIGHT: f64 = 272.0;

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
    let scale = window.scale_factor().unwrap_or(1.0);
    let width = (DOCK_WIDTH * scale) as i32;
    let height = (DOCK_HEIGHT * scale) as i32;

    // Where it was left, if it was ever moved. The right edge is only the
    // starting position, not where it belongs.
    if let Some(spot) = remembered() {
        let spot = on_screen(app, spot, width, height);
        window.set_size(PhysicalSize::new(width as u32, height as u32))?;
        window.set_position(PhysicalPosition::new(spot.x, spot.y))?;
        return Ok(());
    }

    place_sized(window, DOCK_WIDTH, DOCK_HEIGHT)
}

/// The compact window's corner: where it was left, or the default edge.
fn compact_corner(app: &AppHandle, window: &tauri::WebviewWindow) -> Option<Spot> {
    let scale = window.scale_factor().unwrap_or(1.0);
    let width = (DOCK_WIDTH * scale) as i32;
    let height = (DOCK_HEIGHT * scale) as i32;

    if let Some(spot) = remembered() {
        return Some(on_screen(app, spot, width, height));
    }

    let monitor = window.primary_monitor().ok().flatten()?;
    let origin = monitor.position();
    let area = monitor.size();
    let margin = (MARGIN * scale) as i32;
    Some(Spot {
        x: origin.x + area.width as i32 - width - margin,
        y: origin.y + (area.height as i32 - height) / 2,
    })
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

/* ------------------------------------------------------------------ */
/* Where the sphere was put                                           */
/* ------------------------------------------------------------------ */

/// The corner of the compact window, in physical pixels.
#[derive(Serialize, Deserialize, Clone, Copy)]
pub struct Spot {
    x: i32,
    y: i32,
}

/// Beside the Google tokens, for the same reason: the user's own AppData.
fn spot_path() -> Option<PathBuf> {
    let base = std::env::var("APPDATA").or_else(|_| std::env::var("HOME")).ok()?;
    let dir = PathBuf::from(&base).join("Victor");
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join("dock-position.json"))
}

fn remembered() -> Option<Spot> {
    let raw = std::fs::read_to_string(spot_path()?).ok()?;
    serde_json::from_str(&raw).ok()
}

fn remember(spot: Spot) {
    let Some(path) = spot_path() else { return };
    if let Ok(json) = serde_json::to_string(&spot) {
        // Not worth failing a drag over. The sphere is where the person put
        // it either way; it only forgets by the next launch.
        let _ = std::fs::write(path, json);
    }
}

/// Keep a spot on a monitor, so a window dragged to a screen that is later
/// unplugged does not come back at coordinates nobody can reach.
/// A monitor, as the geometry below needs it: where it starts and how big.
#[derive(Debug, Clone, Copy)]
pub struct Screen {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// How much of the sphere has to be on a monitor for it to count as visible.
///
/// Not one pixel. The first version of this asked only whether the window
/// overlapped a screen at all, which a sphere dragged almost entirely off
/// the edge satisfies - it is "on screen" and invisible, and the position
/// is remembered, so it comes back invisible at every launch with no way
/// to grab it. Two thirds has to be showing, or it goes home.
const ENOUGH_VISIBLE: i32 = 2;

/// Where the sphere should actually go, given where it was left.
///
/// Pure, so the rule above can be tested. The `AppHandle` version below
/// only gathers the monitors and hands them here.
pub fn settle(spot: Spot, width: i32, height: i32, screens: &[Screen], primary: Option<Screen>) -> Spot {
    let needed_x = width * ENOUGH_VISIBLE / 3;
    let needed_y = height * ENOUGH_VISIBLE / 3;

    let visible = screens.iter().any(|screen| {
        // The overlap on each axis, clamped at zero.
        let across = (spot.x + width).min(screen.x + screen.width) - spot.x.max(screen.x);
        let down = (spot.y + height).min(screen.y + screen.height) - spot.y.max(screen.y);
        across >= needed_x && down >= needed_y
    });

    if visible {
        return spot;
    }

    match primary {
        Some(screen) => Spot {
            x: screen.x + screen.width - width - 18,
            y: screen.y + (screen.height - height) / 2,
        },
        // Nothing known about the screens: leave it rather than invent a
        // position from numbers we do not have.
        None => spot,
    }
}

fn on_screen(app: &AppHandle, spot: Spot, width: i32, height: i32) -> Spot {
    let screens: Vec<Screen> = match app.available_monitors() {
        Ok(monitors) => monitors
            .iter()
            .map(|monitor| Screen {
                x: monitor.position().x,
                y: monitor.position().y,
                width: monitor.size().width as i32,
                height: monitor.size().height as i32,
            })
            .collect(),
        Err(_) => return spot,
    };

    let primary = app.primary_monitor().ok().flatten().map(|monitor| Screen {
        x: monitor.position().x,
        y: monitor.position().y,
        width: monitor.size().width as i32,
        height: monitor.size().height as i32,
    });

    settle(spot, width, height, &screens, primary)
}

/// Remember where the sphere has been dragged to.
///
/// Called by the dock once the drag is over. It reads the window's real
/// position rather than being told one, because the drag is run by the
/// operating system and the webview never sees where it ended up.
///
/// Only when the window is its compact self. With the menu open the window
/// is wider and starts further left, and saving that would walk the sphere
/// across the screen a little further every time the menu was used.
#[tauri::command]
pub fn dock_remember(app: AppHandle) -> Result<(), String> {
    let Some(window) = app.get_webview_window(DOCK) else {
        return Ok(());
    };

    let scale = window.scale_factor().unwrap_or(1.0);
    let size = window.outer_size().map_err(|error| error.to_string())?;
    if f64::from(size.width) > (DOCK_WIDTH + 1.0) * scale {
        return Ok(());
    }

    let position = window.outer_position().map_err(|error| error.to_string())?;

    /*
      Settled before it is saved, and moved if settling changed it.

      This used to store exactly where the sphere was dropped. Drag it
      past the edge of the screen and that is what got written down -
      so the sphere sat as an unreachable sliver for the rest of the
      session, too small to grab and too small to right-click. Only
      the next launch fixed it, because `place` settles a remembered
      spot on the way in.

      Correcting it here closes that window entirely: there is no
      moment, not even a brief one, when the sphere is somewhere you
      cannot reach it. The snap back is visible on purpose - a sphere
      that silently refuses to go where you put it is confusing, but
      one that springs back from the edge explains itself.
    */
    let width = (DOCK_WIDTH * scale) as i32;
    let height = (DOCK_HEIGHT * scale) as i32;
    let dropped = Spot { x: position.x, y: position.y };
    let settled = on_screen(&app, dropped, width, height);

    if settled.x != dropped.x || settled.y != dropped.y {
        let _ = window.set_position(PhysicalPosition::new(settled.x, settled.y));
    }

    remember(settled);
    Ok(())
}

/// What the dock's sphere is showing, sent to it by the main window.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DockVoice {
    pub listening: bool,
    pub speaking: bool,
    /// On a call, whatever he is doing in it.
    pub live: bool,
    /// He has a question nobody has answered.
    pub asking: bool,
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
pub fn dock_voice(app: AppHandle, listening: bool, speaking: bool, live: bool, asking: bool) -> Result<(), String> {
    // Not an error when the dock is hidden: the person took it off the
    // sidebar, and the main window should not start failing because of it.
    if let Some(dock) = app.get_webview_window(DOCK) {
        let _ = dock.emit("dock:voice", DockVoice { listening, speaking, live, asking });
    }
    Ok(())
}

/// Put a line beside the sphere, when the main window is away and there is
/// nowhere else to read it.
#[tauri::command]
pub fn dock_say(app: AppHandle, text: String) {
    let here = app.get_webview_window(MAIN).is_some_and(|main| {
        main.is_visible().unwrap_or(false) && !main.is_minimized().unwrap_or(false)
    });
    if let Some(dock) = app.get_webview_window(DOCK).filter(|_| !here) {
        let _ = dock.emit("dock:say", text);
    }
}

/// Make room for the dock's own right-click menu, or take it away again.
///
/// Called by the dock window itself, which is the only thing that knows
/// whether its menu is open. Resizing from the web side rather than
/// rendering a native menu keeps the menu looking like the rest of Victor
/// instead of like a Windows context menu; the cost is this command, and
/// the dock having to remember to close it.
#[tauri::command]
pub fn dock_menu(app: AppHandle, open: bool) -> Result<String, String> {
    let Some(window) = app.get_webview_window(DOCK) else {
        // No dock window, nothing to resize. Not an error: the dock may
        // have been hidden by the item the user just chose.
        return Ok("left".to_string());
    };

    let scale = window.scale_factor().unwrap_or(1.0);

    if !open {
        place(&app, &window).map_err(|error| error.to_string())?;
        // Back to the circle now the window is sphere-sized again.
        round_the_window(&window);
        return Ok("left".to_string());
    }

    // Before any resize: a region cut for the old size would clip the
    // menu the moment the window grows past it.
    unround_the_window(&window);

    let Some(corner) = compact_corner(&app, &window) else {
        // No monitor information: widen in place rather than compute a
        // position from numbers we do not have.
        return place_sized(&window, DOCK_WIDTH + MENU_WIDTH, MENU_HEIGHT.max(DOCK_HEIGHT))
            .map(|()| "left".to_string())
            .map_err(|error| error.to_string());
    };

    let sphere = (DOCK_WIDTH * scale) as i32;
    let menu = (MENU_WIDTH * scale) as i32;
    let height = (MENU_HEIGHT.max(DOCK_HEIGHT) * scale) as i32;
    let grow = height - (DOCK_HEIGHT * scale) as i32;

    /*
      Which side the menu opens on.

      It used to always open leftward, which was right while the sphere was
      nailed to the right edge of the screen and wrong the moment it could
      be dragged: against the left edge the whole menu would have been off
      the screen, and clamping the window back on would have slid the
      sphere out from under the cursor that opened it. So the side is
      chosen by where there is room, and the dock is told which it got so
      it can lay the menu out on that side.
    */
    let left_edge = app
        .available_monitors()
        .ok()
        .and_then(|monitors| {
            monitors
                .iter()
                .find(|monitor| {
                    let origin = monitor.position();
                    let size = monitor.size();
                    corner.x >= origin.x && corner.x < origin.x + size.width as i32
                })
                .map(|monitor| monitor.position().x)
        })
        .unwrap_or(0);

    let room_on_the_left = corner.x - menu >= left_edge;
    let x = if room_on_the_left { corner.x - menu } else { corner.x };

    window
        .set_size(PhysicalSize::new((sphere + menu) as u32, height as u32))
        .map_err(|error| error.to_string())?;
    window
        .set_position(PhysicalPosition::new(x, corner.y - grow / 2))
        .map_err(|error| error.to_string())?;

    Ok(if room_on_the_left { "left" } else { "right" }.to_string())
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
        // Not plain "Victor": a second start looks for a window of that name
        // to bring forward, and this one is always in front and is not it.
        .title("Victor sphere")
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
    round_the_window(&window);
    Ok(window)
}

/*
  Cut the window down to the circle that is drawn in it.

  The sphere is painted inside a 132px square window, and until now the
  whole square belonged to Victor. The corners are transparent, so
  nothing appears there - but a click still landed on the window rather
  than on whatever is behind it, which means four invisible dead spots
  following the sphere around the screen. Transparency is about what
  you SEE; hit testing is a separate question and had never been
  answered.

  A window region answers it at the only level that works. CSS cannot:
  the operating system has already decided which window the click
  belongs to before the page is consulted. `set_ignore_cursor_events`
  cannot either - that makes the whole window click-through, sphere
  included, so the sphere would stop working entirely.

  Best effort. A sphere with square hit testing is the behaviour of
  every previous version; failing to start over it would be worse than
  the problem.
*/
#[cfg(windows)]
fn round_the_window(window: &tauri::WebviewWindow) {
    // The frame first: cutting a window that still has one is what makes
    // Windows draw it. See `frameless`.
    strip_the_frame(window);

    use windows::Win32::Graphics::Gdi::CreateEllipticRgn;
    use windows::Win32::Graphics::Gdi::SetWindowRgn;

    let Ok(handle) = window.hwnd() else { return };

    // In physical pixels, which is what the region wants - the size
    // above is logical, so on a scaled display the two differ and a
    // region built from the logical size would clip the sphere.
    let Ok(size) = window.inner_size() else { return };
    let width = size.width as i32;
    let height = size.height as i32;
    if width <= 0 || height <= 0 {
        return;
    }

    unsafe {
        // +1 on each far edge: CreateEllipticRgn treats them as
        // exclusive, so without it the circle is a pixel short and the
        // sphere's own edge falls outside its window.
        let region = CreateEllipticRgn(0, 0, width + 1, height + 1);
        if region.is_invalid() {
            return;
        }
        // The window owns the region once this succeeds, so it must
        // not be deleted here.
        // Tauri hands back an HWND from its own copy of the windows
        // crate, which is a different type to ours even when the
        // numbers are identical. Rebuilt from the raw pointer.
        let hwnd = windows::Win32::Foundation::HWND(handle.0 as *mut core::ffi::c_void);
        SetWindowRgn(hwnd, region, true);
    }
}

#[cfg(not(windows))]
fn round_the_window(_window: &tauri::WebviewWindow) {}

/// The window style with every trace of a title bar taken out.
///
/// `decorations(false)` does not do this. The windowing library keeps the
/// caption, the system menu and the minimise and maximise buttons on every
/// top-level window, and hides them by answering a sizing message - which
/// works for as long as the desktop compositor draws the frame. Giving a
/// window a region hands that job back to the window itself, and it draws the
/// title bar it still has: a strip with - [] x across the top of the sphere,
/// cut to the same circle. Calling `set_decorations(false)` again changes
/// nothing, because as far as the library knows it is already off.
#[cfg_attr(not(windows), allow(dead_code))]
fn frameless(style: u32) -> u32 {
    const POPUP: u32 = 0x8000_0000;
    const CAPTION: u32 = 0x00C0_0000;
    const SYSTEM_MENU: u32 = 0x0008_0000;
    const SIZING_BORDER: u32 = 0x0004_0000;
    const MINIMISE: u32 = 0x0002_0000;
    const MAXIMISE: u32 = 0x0001_0000;

    (style & !(CAPTION | SYSTEM_MENU | SIZING_BORDER | MINIMISE | MAXIMISE)) | POPUP
}

/// Take the title bar off, and keep it off. Best effort, like the shape.
///
/// Taking it off was not enough by itself. The library keeps its own record of
/// what the style should be, with the title bar in it, and writes the whole of
/// that back whenever anything about the window changes: shown, hidden, moved
/// to a monitor of another scale. It came back at some moment nobody had
/// thought of, so the window itself now refuses it.
#[cfg(windows)]
fn strip_the_frame(window: &tauri::WebviewWindow) {
    let Ok(handle) = window.hwnd() else { return };
    let raw = handle.0 as isize;
    // A window can only be given this by the thread it belongs to, and the
    // sphere is sometimes shown from another.
    let _ = window.run_on_main_thread(move || {
        refuse_a_frame(windows::Win32::Foundation::HWND(raw as *mut core::ffi::c_void));
    });
}

#[cfg(windows)]
fn refuse_a_frame(hwnd: windows::Win32::Foundation::HWND) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{GetWindowDC, PatBlt, ReleaseDC, BLACKNESS};
    use windows::Win32::UI::Shell::SetWindowSubclass;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, GetWindowRect, SetWindowLongPtrW, SetWindowPos, GWL_STYLE,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
    };

    unsafe {
        // Asked again for the same window, this changes nothing.
        let _ = SetWindowSubclass(hwnd, Some(without_a_frame), FRAME_GUARD, 0);

        let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
        if frameless(style) != style {
            SetWindowLongPtrW(hwnd, GWL_STYLE, frameless(style) as isize);
            // Windows caches the frame until it is told the style changed.
            let _ = SetWindowPos(
                hwnd,
                HWND::default(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }

        // What was drawn before is still there, behind a sphere that can be
        // seen through, and nothing else would ever paint over it. Black with
        // no alpha, which is what this leaves, is clear.
        let mut area = RECT::default();
        if GetWindowRect(hwnd, &mut area).is_ok() {
            let dc = GetWindowDC(hwnd);
            if !dc.is_invalid() {
                let _ = PatBlt(dc, 0, 0, area.right - area.left, area.bottom - area.top, BLACKNESS);
                ReleaseDC(hwnd, dc);
            }
        }
    }
}

#[cfg(windows)]
const FRAME_GUARD: usize = 0x5649_4354;

/// Sees every message to the sphere's window before the library does.
#[cfg(windows)]
unsafe extern "system" fn without_a_frame(
    hwnd: windows::Win32::Foundation::HWND,
    message: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
    _guard: usize,
    _data: usize,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::Foundation::{LPARAM, LRESULT};
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        GWL_STYLE, STYLESTRUCT, WM_NCACTIVATE, WM_NCDESTROY, WM_NCPAINT, WM_STYLECHANGING,
    };
    /// Windows asking itself to draw a themed title bar and border. Not in its
    /// headers, and sent all the same when a window's title or style changes.
    const DRAW_CAPTION: u32 = 0x00AE;
    const DRAW_FRAME: u32 = 0x00AF;

    match message {
        // Whoever is changing the style, the title bar is taken out on the way.
        WM_STYLECHANGING if wparam.0 as i32 == GWL_STYLE.0 && lparam.0 != 0 => {
            let change = &mut *(lparam.0 as *mut STYLESTRUCT);
            change.styleNew = frameless(change.styleNew);
            DefSubclassProc(hwnd, message, wparam, lparam)
        }
        WM_NCPAINT | DRAW_CAPTION | DRAW_FRAME => LRESULT(0),
        // The library has to know about this one. The -1 is Windows' own way
        // of saying not to repaint the title bar for it.
        WM_NCACTIVATE => DefSubclassProc(hwnd, message, wparam, LPARAM(-1)),
        WM_NCDESTROY => {
            let _ = RemoveWindowSubclass(hwnd, Some(without_a_frame), FRAME_GUARD);
            DefSubclassProc(hwnd, message, wparam, lparam)
        }
        _ => DefSubclassProc(hwnd, message, wparam, lparam),
    }
}

#[cfg(not(windows))]
fn strip_the_frame(_window: &tauri::WebviewWindow) {}

/*
  Give the whole window back, for as long as the menu is open.

  The window GROWS to hold the right-click menu, and a region cut to
  the sphere would clip the menu out of existence - invisible and
  unclickable, which is worse than the dead corners this was meant to
  fix. So the shape is only worn while the menu is shut; while it is
  open the window is an ordinary rectangle, which is what a menu needs
  and is over in two seconds.
*/
#[cfg(windows)]
fn unround_the_window(window: &tauri::WebviewWindow) {
    use windows::Win32::Graphics::Gdi::{HRGN, SetWindowRgn};

    let Ok(handle) = window.hwnd() else { return };
    unsafe {
        let hwnd = windows::Win32::Foundation::HWND(handle.0 as *mut core::ffi::c_void);
        // A null region means "no region": the window is its full
        // rectangle again.
        SetWindowRgn(hwnd, HRGN(std::ptr::null_mut()), true);
    }
}

#[cfg(not(windows))]
fn unround_the_window(_window: &tauri::WebviewWindow) {}

#[tauri::command]
pub fn dock_show(app: AppHandle) -> Result<(), String> {
    let window = ensure(&app).map_err(|error| error.to_string())?;

    // Reapplied on every show, not only at creation: ensure() returns
    // the existing window untouched, and a display scale change
    // between shows leaves a region cut for the wrong size.
    round_the_window(&window);
    window.show().map_err(|error| error.to_string())?;
    // Showing writes the style again. It is refused, and this clears anything
    // that was drawn before there was something to refuse it.
    strip_the_frame(&window);
    Ok(())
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
    let side = MenuItem::with_id(app, "side-chat", "Side chat", true, None::<&str>)?;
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
        &[&open, &side, &show_dock, &hide_dock, &start_with_windows, &quit],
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
        "side-chat" => {
            // Off this thread: it is the one a new window is made on.
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(error) = crate::side::open(app).await {
                    eprintln!("Victor: {error}");
                }
            });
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

#[cfg(test)]
mod tests {
    use super::{frameless, settle, Screen, Spot};

    /// The style the windowing library really gives an "undecorated" window:
    /// caption, system menu, minimise and maximise, all still there.
    #[test]
    fn nothing_is_left_that_windows_could_draw_a_title_bar_from() {
        const VISIBLE: u32 = 0x1000_0000;
        let bare = frameless(VISIBLE | 0x00C0_0000 | 0x0008_0000 | 0x0002_0000 | 0x0001_0000);
        assert_eq!(bare, VISIBLE | 0x8000_0000);
        assert_eq!(frameless(bare), bare);
    }

    const W: i32 = 132;
    const H: i32 = 132;

    fn screen() -> Screen {
        Screen { x: 0, y: 0, width: 1920, height: 1080 }
    }

    #[test]
    fn leaves_a_sphere_that_is_properly_on_screen() {
        let spot = Spot { x: 900, y: 400 };
        let got = settle(spot, W, H, &[screen()], Some(screen()));
        assert_eq!((got.x, got.y), (900, 400));
    }

    /// The bug this was written for. A sphere dragged almost entirely off
    /// the right edge used to count as visible, and the position is
    /// remembered - so it came back invisible at every launch, with no
    /// part of it left to grab.
    #[test]
    fn brings_back_a_sphere_dragged_off_the_edge() {
        let barely = Spot { x: 1919, y: 400 };
        let got = settle(barely, W, H, &[screen()], Some(screen()));
        assert_ne!(got.x, 1919, "a one-pixel sliver is not visible");
        assert_eq!(got.x, 1920 - W - 18);
    }

    #[test]
    fn brings_back_a_sphere_that_is_completely_gone() {
        let gone = Spot { x: 5000, y: 5000 };
        let got = settle(gone, W, H, &[screen()], Some(screen()));
        assert_eq!((got.x, got.y), (1920 - W - 18, (1080 - H) / 2));
    }

    #[test]
    fn brings_back_a_sphere_off_the_top() {
        let above = Spot { x: 900, y: -130 };
        let got = settle(above, W, H, &[screen()], Some(screen()));
        assert_ne!(got.y, -130);
    }

    /// A second monitor is a real place for the sphere to be, and the
    /// window manager reports it with its own origin.
    #[test]
    fn accepts_a_sphere_on_a_second_monitor() {
        let second = Screen { x: 1920, y: 0, width: 1920, height: 1080 };
        let spot = Spot { x: 2500, y: 300 };
        let got = settle(spot, W, H, &[screen(), second], Some(screen()));
        assert_eq!((got.x, got.y), (2500, 300));
    }

    /// Inventing a position from numbers we do not have is worse than
    /// leaving the window where the builder put it.
    #[test]
    fn leaves_it_alone_when_no_monitor_is_known() {
        let spot = Spot { x: 5000, y: 5000 };
        let got = settle(spot, W, H, &[], None);
        assert_eq!((got.x, got.y), (5000, 5000));
    }

    /// A window made and treated the way the library treats the sphere's, and
    /// what is on the screen where a title bar would be.
    #[cfg(windows)]
    fn drawn_across_the_top(refusing: bool) -> (u32, Vec<u32>) {
        use super::refuse_a_frame;
        use windows::core::w;
        use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
        use windows::Win32::Graphics::Gdi::{
            CreateEllipticRgn, GetPixel, GetWindowDC, PatBlt, ReleaseDC, SetWindowRgn, BLACKNESS,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, GetWindowLongPtrW, RegisterClassW,
            SendMessageW, SetWindowLongPtrW, SetWindowPos, SetWindowTextW, GWL_STYLE, HMENU, SWP_FRAMECHANGED, SWP_NOACTIVATE,
            SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WM_NCACTIVATE, WM_NCPAINT, WNDCLASSW, WS_CAPTION,
            WS_EX_TOPMOST, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_SYSMENU, WS_VISIBLE,
        };

        /// The library also says the title bar takes no room. Windows with its
        /// older theme draws over that and Wine does not, so here it has room.
        unsafe extern "system" fn plain(hwnd: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
            DefWindowProcW(hwnd, message, w, l)
        }

        let theirs = WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_VISIBLE;
        unsafe {
            // The second time it is there already, and that is fine.
            RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(plain), lpszClassName: w!("VictorSphereTest"), ..Default::default() });
            let hwnd = CreateWindowExW(
                WS_EX_TOPMOST, w!("VictorSphereTest"), w!("Victor sphere"), theirs, 40, 40, 165, 165,
                HWND::default(), HMENU::default(), None, None,
            )
            .expect("a window");
            if refusing {
                refuse_a_frame(hwnd);
            }
            SetWindowRgn(hwnd, CreateEllipticRgn(0, 0, 166, 166), true);
            let dc = GetWindowDC(hwnd);
            let _ = PatBlt(dc, 0, 0, 165, 165, BLACKNESS);

            // Something about it changes, and the whole style is written back.
            SetWindowLongPtrW(hwnd, GWL_STYLE, theirs.0 as isize);
            let _ = SetWindowPos(
                hwnd, HWND::default(), 0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
            // It is clicked, and clicked away from, and given a title.
            for active in [1usize, 0, 1] {
                SendMessageW(hwnd, WM_NCACTIVATE, WPARAM(active), LPARAM(0));
            }
            SendMessageW(hwnd, WM_NCPAINT, WPARAM(1), LPARAM(0));
            let _ = SetWindowTextW(hwnd, w!("Victor sphere"));

            let seen = (50..116).step_by(6).map(|x| GetPixel(dc, x, 12).0).collect();
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
            ReleaseDC(hwnd, dc);
            let _ = DestroyWindow(hwnd);
            (style, seen)
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_title_bar_put_back_is_refused_and_never_drawn() {
        const CAPTION: u32 = 0x00C0_0000;
        // First that this is how it came back, or the rest proves nothing.
        let (style, seen) = drawn_across_the_top(false);
        assert_eq!(style & CAPTION, CAPTION);
        assert!(seen.iter().any(|colour| *colour != 0), "nothing was drawn to begin with");

        let (style, seen) = drawn_across_the_top(true);
        assert_eq!(style & CAPTION, 0, "{style:#x}");
        assert!(seen.iter().all(|colour| *colour == 0), "{seen:x?}");
    }
}
