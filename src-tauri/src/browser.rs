//! Victor's own browser: a window of his, and nothing to do with Chrome.
//!
//! For "open this inside you". It keeps no cookies or history between runs,
//! is signed in to nothing, and shares nothing with the person's Chrome.
//!
//! A PAGE IN HERE CAN ASK VICTOR FOR NOTHING. Tauri refuses every command from
//! a page that is not Victor's own, and `acl.rs` holds a test that it does.
//! It cannot open more windows, go anywhere that is not the web, or save files.

use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

const BROWSER: &str = "browser";
const START: &str = "https://www.google.com/";

pub fn may_visit(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https") && url.host_str().is_some()
        || url.as_str() == "about:blank"
}

/// Async, because making a window from a blocking command stops the thread
/// the window needs to be made on.
#[tauri::command]
pub async fn browser_open(app: AppHandle, url: String) -> Result<(), String> {
    let address = if url.is_empty() || url == "about:blank" { START } else { &url };
    let address = Url::parse(address).map_err(|_| "That is not a web address.".to_string())?;
    if !may_visit(&address) {
        return Err("I only open ordinary web addresses.".into());
    }

    if let Some(window) = app.get_webview_window(BROWSER) {
        window.navigate(address).map_err(|error| error.to_string())?;
        let _ = window.unminimize();
        let _ = window.show();
        return window.set_focus().map_err(|error| error.to_string());
    }

    WebviewWindowBuilder::new(&app, BROWSER, WebviewUrl::External(address))
        .title("Victor's browser")
        .inner_size(1100.0, 760.0)
        .min_inner_size(480.0, 360.0)
        .incognito(true)
        .on_navigation(may_visit)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, event| !matches!(event, DownloadEvent::Requested { .. }))
        .build()
        .map(|_| ())
        .map_err(|error| format!("My own browser would not open: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn goes_to_the_web_and_nowhere_else() {
        let may = |text: &str| Url::parse(text).is_ok_and(|url| may_visit(&url));
        assert!(may("https://example.com/a") && may("http://example.com") && may("about:blank"));
        for bad in ["file:///C:/secret.txt", "javascript:alert(1)", "data:text/html,x", "tauri://localhost", "about:config"] {
            assert!(!may(bad), "{bad}");
        }
    }
}
