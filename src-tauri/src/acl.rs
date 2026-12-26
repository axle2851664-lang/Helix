//! Which window may ask the shell for what, checked against the real build.
//!
//! Tauri refuses its own built-in commands - listening for an event, dragging
//! a window - unless a file in `capabilities/` allows them. There was no such
//! file, so every one was refused. Pressing the sphere on the edge of the
//! screen sends an event the main window has to be listening for, so the press
//! did nothing, and the code that asked to listen treated the refusal as "no
//! shell here" and said nothing about it.
//!
//! These tests ask the built context, because the file being present and the
//! permission being granted are not the same fact.

#[cfg(test)]
mod tests {
    use tauri::ipc::{CallbackFn, InvokeBody};
    use tauri::test::{get_ipc_response, mock_builder, INVOKE_KEY};
    use tauri::webview::InvokeRequest;

    /// Ask as a given window, at a given address. `Err` carries the refusal.
    fn ask(label: &str, url: &str, cmd: &str, body: serde_json::Value) -> Result<(), String> {
        let app = mock_builder()
            .invoke_handler(tauri::generate_handler![crate::shell_version])
            .build(tauri::generate_context!())
            .expect("the application context builds");
        let window = match tauri::Manager::get_webview_window(&app, label) {
            Some(window) => window,
            None => tauri::WebviewWindowBuilder::new(&app, label, Default::default())
                .build()
                .expect("a window"),
        };
        get_ipc_response(
            &window,
            InvokeRequest {
                cmd: cmd.into(),
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: url.parse().expect("a url"),
                body: InvokeBody::Json(body),
                headers: Default::default(),
                invoke_key: INVOKE_KEY.to_string(),
            },
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
    }

    const HERE: &str = "http://tauri.localhost";

    fn listen() -> serde_json::Value {
        serde_json::json!({ "event": "dock:summon", "target": { "kind": "Any" }, "handler": 7 })
    }

    #[test]
    fn the_main_window_may_hear_the_sphere_being_pressed() {
        assert_eq!(ask("main", HERE, "plugin:event|listen", listen()), Ok(()));
    }

    #[test]
    fn the_sphere_may_hear_back() {
        assert_eq!(ask("dock", HERE, "plugin:event|listen", listen()), Ok(()));
    }

    #[test]
    fn the_side_chat_may_hear_what_to_show() {
        assert_eq!(ask("side", HERE, "plugin:event|listen", listen()), Ok(()));
    }

    /// A page off the internet, in a window of Victor's own.
    #[test]
    fn a_web_page_may_call_nothing() {
        let page = "https://example.com";
        assert!(ask("main", page, "shell_version", serde_json::json!({})).is_err());
        assert!(ask("browser", page, "shell_version", serde_json::json!({})).is_err());
        assert!(ask("main", page, "plugin:event|listen", listen()).is_err());
    }
}
