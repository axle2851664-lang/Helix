//! Victor's own browser: a window of his, and nothing to do with Chrome.
//!
//! For "open this inside you". It keeps no cookies or history between runs,
//! is signed in to nothing, and shares nothing with the person's Chrome.
//!
//! A PAGE IN HERE CAN ASK VICTOR FOR NOTHING. Tauri refuses every command from
//! a page that is not Victor's own, and `acl.rs` holds a test that it does.
//! It cannot open more windows, go anywhere that is not the web, or save files.
//!
//! THERE IS A SECOND ONE NOBODY SEES. Looking something up opens a search page
//! in a hidden window, reads the results off it with `results.js` and shuts it
//! again a little later. One page for one question, and when a site says it
//! wants to be sure there is a person, he says so and stops. There is a person,
//! and answering that is theirs to do.

use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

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

const SEARCHER: &str = "searcher";
const READ_RESULTS: &str = include_str!("results.js");

/// Asked in this order, and the second only when the first gives nothing.
const ENGINES: &[(&str, &str)] = &[
    ("DuckDuckGo", "https://html.duckduckgo.com/html/"),
    ("Bing", "https://www.bing.com/search"),
];
/// How long to give each. A search is waited for by somebody.
const PATIENCE: Duration = Duration::from_secs(8);
const IDLE: Duration = Duration::from_secs(120);

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Hit {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

#[derive(Deserialize, Debug, Default, PartialEq)]
pub struct ResultsPage {
    /// The question on the page, to tell it from the one before.
    pub asked: String,
    pub ready: bool,
    pub blocked: bool,
    pub hits: Vec<Hit>,
}

#[derive(Serialize, Debug)]
pub struct Searched {
    pub engine: String,
    pub hits: Vec<Hit>,
}

fn search_address(engine: &str, query: &str) -> Option<Url> {
    Url::parse_with_params(engine, [("q", query)]).ok()
}

/// What came back from the page, checked. It is a stranger's page: an address
/// that is not the web is dropped, and nothing is longer than it need be.
pub fn read_results(answer: &str) -> Option<ResultsPage> {
    // Some webviews hand back the object, and some a string holding it.
    let value: serde_json::Value = serde_json::from_str(answer).ok()?;
    let value = match value.as_str() {
        Some(inside) => serde_json::from_str(inside).ok()?,
        None => value,
    };
    let mut page: ResultsPage = serde_json::from_value(value).ok()?;
    page.hits.retain(|hit| {
        Url::parse(&hit.url).is_ok_and(|url| matches!(url.scheme(), "http" | "https") && url.host_str().is_some())
    });
    page.hits.truncate(10);
    for hit in &mut page.hits {
        hit.title = hit.title.chars().take(200).collect();
        hit.snippet = hit.snippet.chars().take(400).collect();
    }
    Some(page)
}

fn engine_page(url: &Url) -> bool {
    url.as_str() == "about:blank"
        || url.scheme() == "https"
            && url.host_str().is_some_and(|host| {
                ["duckduckgo.com", "bing.com"]
                    .iter()
                    .any(|site| host == *site || host.ends_with(&format!(".{site}")))
            })
}

/// One search at a time, and when the last one was.
static SEARCHING: Mutex<Option<Instant>> = Mutex::new(None);

fn searcher(app: &AppHandle, address: Url) -> Result<WebviewWindow, String> {
    if let Some(window) = app.get_webview_window(SEARCHER) {
        window.navigate(address).map_err(|error| error.to_string())?;
        return Ok(window);
    }
    WebviewWindowBuilder::new(app, SEARCHER, WebviewUrl::External(address))
        .title("Victor search")
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .inner_size(1000.0, 800.0)
        .incognito(true)
        // Results are read off the page and never followed from here.
        .on_navigation(engine_page)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, event| !matches!(event, DownloadEvent::Requested { .. }))
        .build()
        .map_err(|error| format!("The search window would not open: {error}"))
}

fn ask_page(window: &WebviewWindow) -> Option<ResultsPage> {
    let (tell, told) = mpsc::channel();
    window
        .eval_with_callback(READ_RESULTS, move |answer| {
            let _ = tell.send(answer);
        })
        .ok()?;
    read_results(&told.recv_timeout(Duration::from_secs(2)).ok()?)
}

fn search_now(app: &AppHandle, query: &str) -> Result<Searched, String> {
    let mut last = SEARCHING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut said: Vec<String> = Vec::new();

    for (engine, start) in ENGINES {
        let Some(address) = search_address(start, query) else { continue };
        let window = searcher(app, address)?;
        let started = Instant::now();
        let mut before = 0;
        let problem = loop {
            std::thread::sleep(Duration::from_millis(250));
            *last = Some(Instant::now());
            // Until the question on it is this one, it is still the last page.
            let page = ask_page(&window).filter(|page| page.asked.trim() == query);
            if let Some(page) = page {
                if page.blocked {
                    break "wanted to check there was a person there";
                }
                // Settled: loaded, or no longer growing.
                if !page.hits.is_empty() && (page.ready || page.hits.len() == before) {
                    return Ok(Searched { engine: (*engine).to_string(), hits: page.hits });
                }
                if page.ready && started.elapsed() > Duration::from_secs(3) {
                    break "had no results";
                }
                before = page.hits.len();
            }
            if started.elapsed() > PATIENCE {
                break "did not answer in time";
            }
        };
        said.push(format!("{engine} {problem}"));
    }
    Err(format!("{}.", said.join(", and ")))
}

/// Search the web in a window nobody sees, and read what came up.
#[tauri::command]
pub async fn browser_search(app: AppHandle, query: String) -> Result<Searched, String> {
    let query: String = query.split_whitespace().collect::<Vec<_>>().join(" ");
    let query: String = query.chars().take(300).collect();
    if query.is_empty() {
        return Err("There is nothing to search for.".into());
    }
    let result = tauri::async_runtime::spawn_blocking({
        let app = app.clone();
        move || search_now(&app, &query)
    })
    .await
    .map_err(|error| error.to_string())?;

    // A browser kept open for the next question, and not all day.
    std::thread::spawn(move || {
        std::thread::sleep(IDLE + Duration::from_secs(1));
        let last = SEARCHING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if last.is_some_and(|when| when.elapsed() >= IDLE) {
            if let Some(window) = app.get_webview_window(SEARCHER) {
                let _ = window.destroy();
            }
        }
    });
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_question_is_only_ever_a_question() {
        let asked = search_address(ENGINES[0].1, "a&b=c #d \u{e9} ?x").unwrap();
        assert_eq!(asked.query_pairs().collect::<Vec<_>>(), vec![("q".into(), "a&b=c #d \u{e9} ?x".into())]);
        assert!(ENGINES.iter().all(|(_, start)| engine_page(&Url::parse(start).unwrap())));
    }

    #[test]
    fn the_search_window_stays_on_search_pages() {
        let may = |text: &str| engine_page(&Url::parse(text).unwrap());
        assert!(may("https://duckduckgo.com/?q=a") && may("https://www.bing.com/search?q=a"));
        for elsewhere in ["https://example.com", "https://notbing.com", "http://www.bing.com", "https://bing.com.evil.net", "file:///C:/x"] {
            assert!(!may(elsewhere), "{elsewhere}");
        }
    }

    #[test]
    fn reads_results_given_either_way_and_trusts_neither() {
        let page = r#"{"asked":"tea","ready":true,"blocked":false,"hits":[{"title":"Tea","url":"https://tea.example/a","snippet":"Hot."},{"title":"Bad","url":"javascript:alert(1)","snippet":""},{"title":"Worse","url":"file:///C:/x","snippet":""}]}"#;
        let read = read_results(page).unwrap();
        assert_eq!(read.hits.len(), 1);
        assert_eq!(read_results(&serde_json::to_string(page).unwrap()).unwrap(), read);
        for nonsense in ["", "null", "[]", r#"{"hits":"no"}"#, "not json"] {
            assert!(read_results(nonsense).is_none(), "{nonsense}");
        }
        let long = format!(r#"{{"asked":"","ready":true,"blocked":false,"hits":[{{"title":"{0}","url":"https://a.b","snippet":"{0}"}}]}}"#, "\u{e9}".repeat(900));
        let hit = &read_results(&long).unwrap().hits[0];
        assert_eq!((hit.title.chars().count(), hit.snippet.chars().count()), (200, 400));
    }

    #[test]
    fn goes_to_the_web_and_nowhere_else() {
        let may = |text: &str| Url::parse(text).is_ok_and(|url| may_visit(&url));
        assert!(may("https://example.com/a") && may("http://example.com") && may("about:blank"));
        for bad in ["file:///C:/secret.txt", "javascript:alert(1)", "data:text/html,x", "tauri://localhost", "about:config"] {
            assert!(!may(bad), "{bad}");
        }
    }
}
