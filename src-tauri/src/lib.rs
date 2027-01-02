//! The Victor desktop shell.
//!
//! This exists to provide the three things a browser genuinely cannot, and
//! deliberately nothing else. Every command below is a capability the web
//! build reports as unavailable, with a reason naming this shell.
//!
//! 1. **Real volume statistics.** A browser reports an origin quota, which is
//!    an allowance the browser may revise and is not free disk space. The
//!    storage screen has been careful never to present one as the other; this
//!    is what lets it finally report the real thing.
//!
//! 2. **Requests to outside origins.** A page with `connect-src 'self'`
//!    cannot reach a mail server, a tile server or a model provider. Requests
//!    made here happen outside the page.
//!
//! 3. **Somewhere to hold a credential.** A token in a web build sits in the
//!    page where anyone can read it. Held here, it never reaches the browser
//!    context at all.
//!
//! What this shell must not become is a general escape hatch. It exposes named
//! commands with narrow shapes, not a filesystem or a shell. The standing rule
//! that Victor never writes outside its own folders survives the move only if
//! this file refuses to offer the means.

mod hands;
mod instance;
mod offload;
mod browser;
mod chrome;
mod computer;
mod acl;
mod autostart;
mod display;
mod desktop;
mod dock;
mod recycle;
mod reply;
mod save;
mod screen;
mod env_file;
mod frame;
mod keys;
mod google;
mod web;
mod inference;
mod link;
mod side;
mod sight;
mod stamp;
mod listen;
mod tailscale;
mod voice;
mod photos;
mod tiles;
mod portable;
mod stick;
mod vault;

use serde::Serialize;
use tauri::Manager;
use sysinfo::Disks;

/// Volume figures for the disk Victor lives on.
///
/// Mirrors the `VolumeStats` shape the TypeScript side already uses, including
/// `source`, which tells the interface whether it is looking at a real volume
/// or a browser's quota. That field existed long before this shell did,
/// precisely so this day would not require the storage screen to change.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeStats {
    pub free_bytes: u64,
    pub total_bytes: u64,
    pub used_by_victor_bytes: u64,
    /// Always "volume" from here. A browser answers "origin-quota".
    pub source: String,
}

/// The volume containing a given path.
///
/// Picks the mount point with the longest match, because on Windows several
/// disks can be listed and a naive first match reports the wrong one. Returns
/// `None` rather than guessing when nothing matches - an invented figure here
/// would be worse than no figure, since the whole point of this command is to
/// stop reporting a quota as a disk.
#[tauri::command]
fn volume_stats(path: String) -> Option<VolumeStats> {
    let disks = Disks::new_with_refreshed_list();

    let mut best: Option<(&sysinfo::Disk, usize)> = None;
    for disk in disks.list() {
        let mount = disk.mount_point().to_string_lossy().to_string();
        if path.to_lowercase().starts_with(&mount.to_lowercase()) {
            let length = mount.len();
            if best.map_or(true, |(_, current)| length > current) {
                best = Some((disk, length));
            }
        }
    }

    best.map(|(disk, _)| VolumeStats {
        free_bytes: disk.available_space(),
        total_bytes: disk.total_space(),
        // Victor's own footprint is measured on the TypeScript side, which
        // knows what belongs to it. Reporting the disk's used space here would
        // answer a different question than the one being asked.
        used_by_victor_bytes: 0,
        source: "volume".to_string(),
    })
}

/// Total physical memory, in bytes.
///
/// A browser can offer at best a coarse, capped hint, which is why the
/// hardware profile carries `memory_is_approximate`. From here it is a real
/// reading.
#[tauri::command]
fn total_memory() -> u64 {
    let mut system = sysinfo::System::new();
    system.refresh_memory();
    system.total_memory()
}

/// Memory actually free right now, in bytes.
///
/// This is the figure that decides whether a model will run, and it is not the
/// same question as how much the machine has. A 7B needing five gigabytes on a
/// machine with under three free does not fail - it swaps, and appears to have
/// hung. Measured here rather than assumed from a fixed reserve, because the
/// reserve was wrong: on this machine it guessed 4.8 GB usable where 2.3 GB
/// was actually free.
#[tauri::command]
fn available_memory() -> u64 {
    let mut system = sysinfo::System::new();
    system.refresh_memory();
    system.available_memory()
}

/// Confirms to the front end that it is genuinely running inside the shell.
///
/// The web build detects Tauri by probing for its globals, and a probe can be
/// wrong. This makes the answer something the shell states rather than
/// something the page infers.
#[tauri::command]
fn shell_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// The directory Victor is installed in.
///
/// PathManager has always documented its root as "resolved by the host at
/// runtime" and the browser has none to give, so the shell is the only thing
/// that can answer. Returns None rather than a guess if the executable's own
/// location cannot be determined: an invented root would put the user's data
/// somewhere neither they nor Victor expects.
#[tauri::command]
fn install_root() -> Option<String> {
    std::env::current_exe()
        .ok()?
        .parent()
        .map(|parent| parent.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Before the first thread and the first window: from a disk that is carried about, everything is kept on it.
    stick::prepare();
    // Before anything reads a key. Every credential is read with
    // `std::env::var` at the moment it is needed, so this only has to happen
    // once and only has to happen first. A variable already in the
    // environment always wins - see env_file.
    env_file::load();

    /*
      Only one Victor.

      Before the builder, before any window, before the settings file
      is opened - a second instance must not get far enough to write
      anything, because two processes writing one settings file is how
      a setting silently stops staying changed.

      Exiting quietly would make double-clicking the icon look broken,
      so the second instance raises the first and leaves. That is what
      the person wanted when they clicked.
    */
    let found = instance::claim("victor-single-instance");
    if !instance::should_start(&found) {
        eprintln!("Victor is already running; bringing the existing window to the front.");
        instance::raise_existing(instance::MAIN_WINDOW_TITLE);
        return;
    }

    tauri::Builder::default()
        /*
          Victor stays running when his window is closed.

          The close button hides the main window instead of destroying it.
          Without this the webview is torn down, and bringing Victor back
          would mean a fresh application start - every conversation reloaded
          from disk, the models re-probed - which is not "he was still
          there", it is a relaunch with extra steps.

          Only the main window. A dock closed by the system is a dock that
          should go.
        */
        /*
          The tray goes up at startup, before any window is hidden.

          A failure here is logged and not fatal: a missing tray icon is a
          worse Victor, but refusing to start at all over it would be worse
          still. The dock stays reachable from the main window either way.
        */
        .setup(|app| {
            frame::restore(app.handle());

            if let Err(error) = dock::install_tray(app.handle()) {
                eprintln!("Victor: the tray icon could not be created: {error}");
            }

            /*
              Started by the login entry rather than by a person.

              Victor goes straight to the edge of the screen instead of
              opening his window over whatever is being restored at login.
              A assistant that throws a full-screen window up while you are
              signing in is one that gets removed from the Run key inside a
              week, so "start by himself" means be there, not be in front.
            */
            if autostart::started_into_dock() {
                if let Some(window) = app.get_webview_window(dock::MAIN) {
                    let _ = window.hide();
                }
            }

            /*
              The sphere is on the edge of the screen from the moment Victor
              starts, and stays there.

              It used to appear only in two situations: started by the login
              entry, or the moment the main window was closed. So anyone who
              simply ran Victor got a window and no sphere at all, and the
              one thing asked for - "on the side of my screen, all the time"
              - was the one arrangement that never happened. It was a
              replacement for the window rather than a fixture beside it.

              Pressing it no longer opens anything, so it being there while
              the window is open is not a second way in; it is the
              microphone, where it can be reached without going and finding
              a window first.
            */
            /*
              An escape hatch, for when Victor cannot be reached at all.

              The sphere is a transparent, always-on-top window drawn
              over whatever is beneath it. That is a plausible way to
              end up unable to click, type or close anything - and the
              only ways to turn it off are inside an interface you
              cannot reach.

              Two of the three reasons this was written are now fixed:
              the window is cut to its circle, so the corners no longer
              swallow clicks, and a single-instance mutex means there
              is never more than one sphere. The hatch stays, because
              what it guards against is being unable to reach the
              interface at all, and the fixes it no longer needs are
              not the only way that happens.

              So: VICTOR_NO_DOCK=1 starts Victor without it. Nothing else
              changes, and the setting is not remembered.
            */
            if std::env::var("VICTOR_NO_DOCK").is_ok() {
                eprintln!("VICTOR_NO_DOCK is set: starting without the sphere.");
            } else {
                let _ = dock::dock_show(app.handle().clone());
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == dock::MAIN {
                    api.prevent_close();
                    frame::close_asked(window.app_handle());
                }
            }
            if matches!(event, tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_))
                && window.label() == dock::MAIN
            {
                frame::moved(window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            display::display_available,
            display::display_levels,
            display::display_write,
            display::display_activity,
            screen::screen_available,
            screen::screen_look,
            screen::screen_grab,
            screen::screen_frame,
            screen::screen_text,
            screen::screen_release,
            dock::dock_show,
            dock::dock_hide,
            dock::dock_menu,
            dock::dock_remember,
            dock::dock_summon,
            dock::dock_voice,
            dock::dock_say,
            dock::dock_state,
            dock::dock_open_main,
            dock::dock_hide_main,
            dock::dock_quit,
            autostart::autostart_status,
            autostart::autostart_enable,
            autostart::autostart_disable,
            volume_stats,
            total_memory,
            available_memory,
            shell_version,
            install_root,
            inference::configured_inference_providers,
            inference::inference_request,
            inference::inference_stream,
            inference::inference_warm,
            google::google_status,
            google::google_connect,
            google::google_disconnect,
            google::google_request,
            web::web_fetch,
            web::made_picture,
            web::web_search_tavily,
            portable::portable_drives,
            portable::portable_write,
            portable::portable_program,
            portable::portable_progress,
            stick::stick_home,
            stick::stick_data,
            stick::stick_eject,
            stick::machine_about,
            web::configured_web_providers,
            listen::start_phone_listener,
            listen::phone_reply,
            vault::vault_documents,
            vault::vault_catalogue,
            vault::vault_home,
            chrome::chrome_library,
            recycle::files_recycle,
            save::files_save,
            save::files_save_made,
            save::model_read,
            photos::photo_heads,
            tiles::map_square,
            tiles::map_kept,
            photos::photo_part,
            photos::photo_small,
            recycle::recycle_bin_open,
            env_file::env_file_report,
            desktop::desktop_windows,
            desktop::desktop_monitors,
            desktop::desktop_activate,
            desktop::desktop_close,
            desktop::desktop_applications,
            desktop::desktop_open,
            browser::browser_open,
            browser::browser_search,
            browser::browser_warm,
            desktop::desktop_chrome,
            frame::frame_minimise,
            frame::frame_maximise,
            frame::frame_maximised,
            frame::frame_close_heard,
            frame::frame_hide,
            frame::frame_drag,
            frame::frame_fullscreen,
            hands::hands_begin,
            hands::hands_end,
            hands::hands_stop,
            hands::hands_status,
            hands::hands_pointer,
            hands::hands_move,
            hands::hands_click,
            hands::hands_drag,
            hands::hands_scroll,
            hands::hands_type,
            hands::hands_press,
            side::side_open,
            side::side_close,
            side::side_ask,
            side::side_tell,
            sight::sight_look,
            sight::sight_text,
            sight::sight_press,
            sight::sight_focus,
            sight::sight_point,
            computer::computer_programs,
            computer::computer_lock,
            computer::computer_launch,
            computer::computer_reveal,
            computer::computer_focus_window,
            computer::computer_list_windows,
            computer::computer_place_window,
            computer::computer_set_window_state,
            keys::key_status,
            keys::save_key,
            keys::forget_key,
            voice::elevenlabs_configured,
            voice::elevenlabs_voices,
            voice::elevenlabs_transcribe,
            voice::elevenlabs_speak,
            voice::elevenlabs_credits,
            stamp::shell_commit,
            link::link_start,
            link::link_status,
            link::link_stop,
            tailscale::tailscale_address
        ])
        .build(tauri::generate_context!())
        .expect("error while running Victor")
        /*
          The last word on exiting.

          With the close button hiding the window, the window count reaching
          zero is the normal state rather than the end, and Tauri's default
          is to exit on it. Prevented here, so the only ways out are
          `dock_quit` and the operating system. `ExitRequested` carries no
          `api` to prevent when the exit came from `app.exit`, which is
          exactly the distinction that makes this safe: Quit still quits.
        */
        .run(|_app, event| {
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                if code.is_none() {
                    api.prevent_exit();
                    return;
                }

                /*
                   A real quit. Take the tailnet helper down with us.

                   Only on the branch that actually exits: the branch above
                   is the window closing to the dock, where Victor keeps
                   running and so should his link. A node left on your
                   private network that nothing on screen accounts for is
                   the thing this prevents.
                */
                link::shutdown();
            }
        });
}
