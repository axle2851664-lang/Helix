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
//! again a little later. When that page is slow to answer a second one asks another
//! engine, and whichever has something first is the one that is read. One page for one
//! question at each, and when a site says it
//! wants to be sure there is a person, he says so and stops. There is a person,
//! and answering that is theirs to do.

use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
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

/// One window for each engine.
const SEARCHERS: [&str; 2] = ["searcher", "searcher-2"];
const READ_RESULTS: &str = include_str!("results.js");

/// Asked in this order, unless the second was the one that answered last. The second is
/// asked only when the first has nothing, or takes longer than a page should.
const ENGINES: [(&str, &str); 2] = [
    ("DuckDuckGo", "https://html.duckduckgo.com/html/"),
    ("Bing", "https://www.bing.com/search"),
];
/// How long to give each. A search is waited for by somebody.
const PATIENCE: Duration = Duration::from_secs(8);
/// How long the first has to itself.
const HEAD_START: Duration = Duration::from_millis(1_300);
/// How often the page is looked at.
const LOOK: Duration = Duration::from_millis(60);
const IDLE: Duration = Duration::from_secs(180);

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
/// Which search it is. One that has been answered by the other window stops looking.
static TURN: AtomicU64 = AtomicU64::new(0);
/// The engine that answered last is asked first.
static BEST: AtomicUsize = AtomicUsize::new(0);

fn searcher(app: &AppHandle, which: usize, address: Url) -> Result<WebviewWindow, String> {
    if let Some(window) = app.get_webview_window(SEARCHERS[which]) {
        window.navigate(address).map_err(|error| error.to_string())?;
        return Ok(window);
    }
    WebviewWindowBuilder::new(app, SEARCHERS[which], WebviewUrl::External(address))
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
    read_results(&told.recv_timeout(Duration::from_secs(1)).ok()?)
}

/// Whether what is on the page is all there will be: it has loaded, or there is enough and
/// it has stopped growing, or it has been long enough since the first of it.
fn settled(page: &ResultsPage, before: usize, since_first: Duration) -> bool {
    !page.hits.is_empty() && (page.ready || (page.hits.len() >= 5 && page.hits.len() == before) || since_first > Duration::from_millis(450))
}

/// One engine asked in its own window, until it has answered or cannot.
fn ask_engine(app: &AppHandle, which: usize, query: &str, turn: u64) -> Result<Vec<Hit>, String> {
    let (engine, start) = ENGINES[which];
    let address = search_address(start, query).ok_or_else(|| format!("{engine} could not be asked that"))?;
    let window = searcher(app, which, address)?;
    let started = Instant::now();
    let (mut before, mut first): (usize, Option<Instant>) = (0, None);
    while started.elapsed() < PATIENCE {
        std::thread::sleep(LOOK);
        if TURN.load(Ordering::Relaxed) != turn { return Err(format!("{engine} was not needed")); }
        // Until the question on it is this one, it is still the last page.
        let Some(page) = ask_page(&window).filter(|page| page.asked.trim() == query) else { continue };
        if page.blocked { return Err(format!("{engine} wanted to check there was a person there")); }
        if !page.hits.is_empty() { first.get_or_insert_with(Instant::now); }
        if settled(&page, before, first.map_or(Duration::ZERO, |at| at.elapsed())) { return Ok(page.hits); }
        if page.ready && started.elapsed() > Duration::from_millis(2_500) { return Err(format!("{engine} had no results")); }
        before = page.hits.len();
    }
    Err(format!("{engine} did not answer in time"))
}

fn search_now(app: &AppHandle, query: &str) -> Result<Searched, String> {
    let mut last = SEARCHING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let turn = TURN.fetch_add(1, Ordering::Relaxed) + 1;
    let (tell, told) = mpsc::channel();
    let begin = |which: usize| {
        let (app, tell, query) = (app.clone(), tell.clone(), query.to_string());
        std::thread::spawn(move || { let _ = tell.send((which, ask_engine(&app, which, &query, turn))); });
    };
    let first = BEST.load(Ordering::Relaxed) % ENGINES.len();
    begin(first);
    let (mut asked, mut running) = (1, 1);
    let mut said: Vec<String> = Vec::new();
    let found = loop {
        let wait = if asked < ENGINES.len() { HEAD_START } else { PATIENCE + Duration::from_secs(2) };
        match told.recv_timeout(wait) {
            Ok((which, Ok(hits))) => { BEST.store(which, Ordering::Relaxed); break Ok(Searched { engine: ENGINES[which].0.to_string(), hits }); }
            Ok((_, Err(problem))) => { said.push(problem); running -= 1; if asked == ENGINES.len() && running == 0 { break Err(format!("{}.", said.join(", and "))); } }
            Err(_) if asked == ENGINES.len() => break Err("No search page answered in time.".to_string()),
            Err(_) => {}
        }
        if asked < ENGINES.len() { begin(1 - first); asked += 1; running += 1; }
    };
    // Whoever is still looking can stop.
    TURN.fetch_add(1, Ordering::Relaxed);
    *last = Some(Instant::now());
    found
}

/// The windows are kept open for the next question, and not all day.
fn close_later(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(IDLE + Duration::from_secs(1));
        let last = SEARCHING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if last.is_some_and(|when| when.elapsed() >= IDLE) {
            for label in SEARCHERS { if let Some(window) = app.get_webview_window(label) { let _ = window.destroy(); } }
        }
    });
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
    close_later(app);
    result
}

/// The window opened before there is a question, with nothing in it and nobody asked. To
/// make one takes as long as a search does, and that can be while the question is typed.
#[tauri::command]
pub async fn browser_warm(app: AppHandle) {
    let first = BEST.load(Ordering::Relaxed) % ENGINES.len();
    if app.get_webview_window(SEARCHERS[first]).is_some() { return; }
    // Somebody is searching, so there will be one.
    let Ok(mut last) = SEARCHING.try_lock() else { return };
    if let Ok(nothing) = Url::parse("about:blank") { let _ = searcher(&app, first, nothing); }
    *last = Some(Instant::now());
    drop(last);
    close_later(app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_question_is_only_ever_a_question() {
        let asked = search_address(ENGINES[0].1, "a&b=c #d \u{e9} ?x").unwrap();
        assert_eq!(asked.query_pairs().collect::<Vec<_>>(), vec![("q".into(), "a&b=c #d \u{e9} ?x".into())]);
        assert!(ENGINES.iter().all(|(_, start)| engine_page(&Url::parse(start).unwrap())));
        assert_eq!(ENGINES.len(), SEARCHERS.len());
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
    fn a_page_is_read_when_there_is_enough_on_it_and_not_before() {
        let page = |many: usize, ready: bool| ResultsPage { asked: "tea".into(), ready, blocked: false, hits: vec![Hit { title: "Tea".into(), url: "https://tea.example".into(), snippet: String::new() }; many] };
        let soon = Duration::from_millis(60);
        assert!(!settled(&page(0, true), 0, soon));
        assert!(settled(&page(1, true), 0, soon));
        assert!(!settled(&page(3, false), 3, soon));
        assert!(!settled(&page(6, false), 4, soon));
        assert!(settled(&page(6, false), 6, soon));
        assert!(settled(&page(2, false), 2, Duration::from_millis(600)));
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
