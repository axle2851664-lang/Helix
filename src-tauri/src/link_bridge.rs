//! Between the link's socket and the web view that understands it.
//!
//! `link.rs` carries bytes and knows nothing about Tauri; the web view checks
//! the signature and does the storing. This hands one request across and waits
//! for its answer, the same way `listen.rs` does for the phone.

use crate::link;
use serde::Serialize;
use std::collections::HashMap;
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};
use tauri::Emitter;

/// Requests waiting for the web view, by id.
static PENDING: OnceLock<Mutex<HashMap<u64, Sender<String>>>> = OnceLock::new();
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

/// The port being listened on, once one is.
static PORT: Mutex<Option<u16>> = Mutex::new(None);

/// Whether requests are passed on. The socket outlives the switch being turned
/// off, and answers with a refusal while it is.
static ENABLED: AtomicBool = AtomicBool::new(false);

fn pending() -> &'static Mutex<HashMap<u64, Sender<String>>> {
    PENDING.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Serialize, Clone)]
struct LinkRequest {
    id: u64,
    body: String,
}

fn ask_web_view(app: &tauri::AppHandle, body: String) -> Option<String> {
    if !ENABLED.load(Ordering::SeqCst) {
        return None;
    }
    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
    let (sender, receiver) = channel();
    pending().lock().ok()?.insert(id, sender);

    let answer = app
        .emit("link:request", LinkRequest { id, body })
        .ok()
        .and_then(|()| receiver.recv_timeout(link::REPLY_TIMEOUT).ok());
    if let Ok(mut map) = pending().lock() {
        map.remove(&id);
    }
    answer
}

/// The web view's answer to one waiting request.
#[tauri::command]
pub fn link_reply(id: u64, body: String) {
    let sender = pending().lock().ok().and_then(|mut map| map.remove(&id));
    if let Some(sender) = sender {
        let _ = sender.send(body);
    }
}

/// Start listening for the portable assistant, or resume if already bound.
#[tauri::command]
pub fn start_link_listener(app: tauri::AppHandle, port: u16, ranges: String) -> Result<(), String> {
    let mut bound = PORT.lock().map_err(|_| "listener state is poisoned")?;
    match *bound {
        Some(current) if current == port => {}
        Some(current) => {
            return Err(format!(
                "Already listening on port {current}. Restart Victor to move to {port}."
            ));
        }
        None => {
            let listener = TcpListener::bind(("0.0.0.0", port))
                .map_err(|error| format!("Could not listen on port {port}: {error}"))?;
            let ranges = link::parse_ranges(&ranges);
            std::thread::spawn(move || {
                link::serve(listener, ranges, move |body| ask_web_view(&app, body));
            });
            *bound = Some(port);
        }
    }
    ENABLED.store(true, Ordering::SeqCst);
    Ok(())
}

/// Refuse everything until started again.
#[tauri::command]
pub fn stop_link_listener() {
    ENABLED.store(false, Ordering::SeqCst);
}
