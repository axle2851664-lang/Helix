//! What is in the person's own Chrome, for the galaxy: their bookmarks, the
//! sites they go to, what they downloaded, and what they have added to it.
//!
//! READ ONLY, AND ONLY THESE. Three files are opened, by name, and the list of
//! extensions is taken from the names of folders. Saved passwords, cookies,
//! cards and anything typed into a form are in other files, which nothing here
//! can open: there is no path in from outside, only the names in `Part`.
//!
//! Nothing is written, in Chrome's folder or anywhere else. Chrome keeps its
//! history open while it runs, so it is read into memory and looked at there,
//! and no copy of it is left on the disk.
//!
//! A site is its address and how often it was gone to. Which pages, and what was
//! searched for, stay behind: they are never put in what is returned.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde::Serialize;

/// The only files in Chrome's folder that are ever opened.
#[derive(Clone, Copy)]
enum Part {
    Bookmarks,
    History,
    Icons,
}

impl Part {
    fn file(self) -> &'static str {
        match self {
            Part::Bookmarks => "Bookmarks",
            Part::History => "History",
            Part::Icons => "Favicons",
        }
    }
}

/// Larger than this it is not a browser's history, or not one worth waiting for.
const MOST_BYTES: u64 = 400 * 1024 * 1024;
const MOST_BOOKMARKS: usize = 3_000;
const MOST_SITES: usize = 150;
const MOST_DOWNLOADS: usize = 150;
const MOST_ICON_BYTES: usize = 24 * 1024;
/// Chrome's own parts, which nobody added.
const BUILT_IN: [&str; 2] = ["nmmhkkegccagdldgiimedpiccmgmieda", "mhjfbmdgcfjbbpaeojofohoefgiehjai"];

#[derive(Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub title: String,
    pub url: String,
    /// The folders it is in, outermost first.
    pub folder: Vec<String>,
}

#[derive(Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Site {
    pub host: String,
    pub url: String,
    pub visits: i64,
    /// Milliseconds since 1970.
    pub last_ms: i64,
}

#[derive(Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Download {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub when_ms: i64,
    /// The site it came from.
    pub from: String,
}

#[derive(Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Extension {
    pub id: String,
    pub name: String,
}

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    /// Empty when all is well. Otherwise what could not be read, in words.
    pub why: String,
    /// What the person calls this Chrome profile.
    pub profile: String,
    pub bookmarks: Vec<Bookmark>,
    pub sites: Vec<Site>,
    pub downloads: Vec<Download>,
    pub extensions: Vec<Extension>,
    /// Pictures of sites, by host, as PNG in base64.
    pub icons: BTreeMap<String, String>,
}

fn user_data() -> Option<PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA")?;
    Some(PathBuf::from(local).join("Google").join("Chrome").join("User Data"))
}

/// The profile Chrome was last used with, and its name. Others on this computer
/// may be somebody else's, so they are left alone.
fn profile_in(root: &Path) -> Option<(PathBuf, String)> {
    let state: serde_json::Value = std::fs::read(root.join("Local State"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let last = state["profile"]["last_used"].as_str().unwrap_or("Default");
    // A folder in here by name, and nothing that could point somewhere else.
    let plain = !last.is_empty() && last.chars().all(|c| c.is_ascii_alphanumeric() || c == ' ' || c == '_' || c == '-');
    let id = if plain && root.join(last).is_dir() { last } else { "Default" };
    let folder = root.join(id);
    if !folder.is_dir() {
        return None;
    }
    let name = state["profile"]["info_cache"][id]["name"].as_str().unwrap_or("").to_string();
    Some((folder, name))
}

fn read(profile: &Path, part: Part) -> Result<Vec<u8>, String> {
    // Chrome keeps some of these in a folder of their own in newer versions.
    let path = profile.join(part.file());
    let size = std::fs::metadata(&path).map_err(|_| format!("Chrome has no {} yet.", part.file().to_lowercase()))?.len();
    if size > MOST_BYTES {
        return Err(format!("Chrome's {} is too large to read.", part.file().to_lowercase()));
    }
    std::fs::read(&path).map_err(|error| format!("Chrome would not let me read its {}: {error}", part.file().to_lowercase()))
}

fn web(url: &str) -> Option<url::Url> {
    let parsed = url::Url::parse(url).ok()?;
    (matches!(parsed.scheme(), "http" | "https") && parsed.host_str().is_some()).then_some(parsed)
}

pub(crate) fn host_of(url: &str) -> Option<String> {
    Some(web(url)?.host_str()?.trim_start_matches("www.").to_lowercase())
}

fn bookmarks(bytes: &[u8]) -> Vec<Bookmark> {
    fn walk(node: &serde_json::Value, folder: &mut Vec<String>, found: &mut Vec<Bookmark>) {
        if found.len() >= MOST_BOOKMARKS {
            return;
        }
        let name = node["name"].as_str().unwrap_or("").trim().to_string();
        if let Some(url) = node["url"].as_str() {
            // Not `javascript:` ones, which are programs and not places.
            if web(url).is_some() {
                let title = if name.is_empty() { host_of(url).unwrap_or_default() } else { name };
                found.push(Bookmark { title, url: url.to_string(), folder: folder.clone() });
            }
            return;
        }
        if let Some(children) = node["children"].as_array() {
            folder.push(name);
            for child in children {
                walk(child, folder, found);
            }
            folder.pop();
        }
    }
    let parsed: serde_json::Value = serde_json::from_slice(bytes).unwrap_or_default();
    let mut found = Vec::new();
    for root in ["bookmark_bar", "other", "synced"] {
        walk(&parsed["roots"][root], &mut Vec::new(), &mut found);
    }
    found
}

/// A database that is in memory, whatever Chrome is doing with the file.
fn open(mut bytes: Vec<u8>) -> Result<rusqlite::Connection, String> {
    if bytes.len() < 100 || !bytes.starts_with(b"SQLite format 3\0") {
        return Err("Chrome's history is in a form I do not know.".into());
    }
    // It says here that there is a second file beside it. In memory there is not.
    bytes[18] = 1;
    bytes[19] = 1;
    let mut connection = rusqlite::Connection::open_in_memory().map_err(|error| error.to_string())?;
    // SQLite keeps it and lets go of it, so it has to be SQLite's own memory.
    let held = unsafe {
        let start = std::ptr::NonNull::new(rusqlite::ffi::sqlite3_malloc64(bytes.len() as u64).cast::<u8>())
            .ok_or("There is not enough memory to read Chrome's history.")?;
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), start.as_ptr(), bytes.len());
        rusqlite::serialize::OwnedData::from_raw_nonnull(start, bytes.len())
    };
    connection.deserialize(rusqlite::DatabaseName::Main, held, true).map_err(|error| error.to_string())?;
    Ok(connection)
}

/// Chrome counts microseconds from 1601.
fn since_1970(chrome: i64) -> i64 {
    (chrome / 1_000 - 11_644_473_600_000).max(0)
}

fn sites(history: &rusqlite::Connection) -> Result<Vec<Site>, String> {
    let mut statement = history
        .prepare("SELECT url, visit_count, last_visit_time FROM urls WHERE hidden = 0 AND visit_count > 0")
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?, row.get::<_, i64>(2)?)))
        .map_err(|error| error.to_string())?;
    let mut by_host: HashMap<String, Site> = HashMap::new();
    for (url, visits, last) in rows.flatten() {
        let Some(parsed) = web(&url) else { continue };
        // A page on this computer or the router is not a site.
        let Some(host) = parsed.domain().filter(|host| host.contains('.')) else { continue };
        let short = host.trim_start_matches("www.").to_lowercase();
        let site = by_host.entry(short.clone()).or_insert_with(|| Site {
            url: format!("{}://{host}/", parsed.scheme()),
            host: short,
            ..Site::default()
        });
        site.visits += visits;
        site.last_ms = site.last_ms.max(since_1970(last));
    }
    let mut found: Vec<Site> = by_host.into_values().collect();
    found.sort_by(|a, b| b.visits.cmp(&a.visits).then_with(|| a.host.cmp(&b.host)));
    found.truncate(MOST_SITES);
    Ok(found)
}

/// What was downloaded and is still there. One moved or deleted is not listed.
fn downloads(history: &rusqlite::Connection) -> Result<Vec<Download>, String> {
    let mut statement = history
        .prepare("SELECT target_path, start_time, tab_url FROM downloads WHERE state = 1 ORDER BY start_time DESC LIMIT 1000")
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?, row.get::<_, String>(2)?)))
        .map_err(|error| error.to_string())?;
    let mut seen = HashSet::new();
    let mut found = Vec::new();
    for (path, when, from) in rows.flatten() {
        if found.len() >= MOST_DOWNLOADS {
            break;
        }
        let Ok(there) = std::fs::metadata(&path) else { continue };
        if !there.is_file() || !seen.insert(path.to_lowercase()) {
            continue;
        }
        let file_name = path.rsplit(['/', '\\']).next().unwrap_or(&path).to_string();
        found.push(Download { file_name, size_bytes: there.len(), when_ms: since_1970(when), from: host_of(&from).unwrap_or_default(), path });
    }
    Ok(found)
}

/// Names only, from what each one says it is called.
fn extensions(profile: &Path) -> Vec<Extension> {
    let mut found: Vec<Extension> = std::fs::read_dir(profile.join("Extensions"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let id = entry.file_name().to_string_lossy().to_string();
            if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_lowercase()) || BUILT_IN.contains(&id.as_str()) {
                return None;
            }
            let mut versions: Vec<PathBuf> = std::fs::read_dir(entry.path()).ok()?.flatten().map(|one| one.path()).filter(|path| path.is_dir()).collect();
            versions.sort();
            let folder = versions.pop()?;
            let json = |path: PathBuf| -> Option<serde_json::Value> { serde_json::from_slice(&std::fs::read(path).ok()?).ok() };
            let manifest = json(folder.join("manifest.json"))?;
            let name = manifest["name"].as_str()?.to_string();
            // "__MSG_appName__" is looked up in the words for its own language.
            let name = match name.strip_prefix("__MSG_").and_then(|rest| rest.strip_suffix("__")) {
                None => name,
                Some(key) => {
                    let language = manifest["default_locale"].as_str().unwrap_or("en");
                    let words = ["en", "en_US", language].into_iter().filter(|one| one.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
                        .find_map(|one| json(folder.join("_locales").join(one).join("messages.json")))?;
                    words.as_object()?.iter().find(|(word, _)| word.eq_ignore_ascii_case(key))?.1["message"].as_str()?.to_string()
                }
            };
            Some(Extension { id, name: name.trim().to_string() })
        })
        .collect();
    found.sort_by_key(|one| one.name.to_lowercase());
    found
}

fn icons(store: &rusqlite::Connection, wanted: &HashSet<String>) -> Result<BTreeMap<String, String>, String> {
    let mut statement = store
        .prepare(
            "SELECT m.page_url, b.image_data, b.width FROM icon_mapping m JOIN favicon_bitmaps b ON b.icon_id = m.icon_id \
             WHERE b.width BETWEEN 16 AND 64 AND b.image_data IS NOT NULL ORDER BY b.width",
        )
        .map_err(|error| error.to_string())?;
    let mut rows = statement.query([]).map_err(|error| error.to_string())?;
    let mut best: BTreeMap<String, String> = BTreeMap::new();
    // In order of size, so the last of each is the sharpest.
    while let Ok(Some(row)) = rows.next() {
        let Some(host) = row.get::<_, String>(0).ok().and_then(|url| host_of(&url)) else { continue };
        if !wanted.contains(&host) {
            continue;
        }
        let Ok(image) = row.get::<_, Vec<u8>>(1) else { continue };
        if image.len() <= MOST_ICON_BYTES && image.starts_with(b"\x89PNG\r\n") {
            best.insert(host, crate::voice::encode(&image));
        }
    }
    Ok(best)
}

fn library_in(root: &Path, more: &[String]) -> Library {
    let Some((profile, name)) = profile_in(root) else {
        return Library { why: "Chrome has not been used on this computer yet, or keeps its things somewhere else.".into(), ..Library::default() };
    };
    let mut library = Library { profile: name, extensions: extensions(&profile), ..Library::default() };
    let mut trouble = Vec::new();
    match read(&profile, Part::Bookmarks) {
        Ok(bytes) => library.bookmarks = bookmarks(&bytes),
        Err(why) => trouble.push(why),
    }
    match read(&profile, Part::History).and_then(open) {
        Ok(history) => {
            sites(&history).map(|found| library.sites = found).unwrap_or_else(|why| trouble.push(why));
            downloads(&history).map(|found| library.downloads = found).unwrap_or_else(|why| trouble.push(why));
        }
        Err(why) => trouble.push(why),
    }
    let wanted: HashSet<String> = library.bookmarks.iter().filter_map(|one| host_of(&one.url)).chain(library.sites.iter().map(|one| one.host.clone())).chain(more.iter().map(|host| host.to_lowercase())).collect();
    // Without the pictures it is plainer and nothing is missing, so not said.
    if let Ok(found) = read(&profile, Part::Icons).and_then(open).and_then(|store| icons(&store, &wanted)) {
        library.icons = found;
    }
    library.why = trouble.join(" ");
    library
}

/// `icons_for`: hosts to have pictures of as well.
#[tauri::command]
pub async fn chrome_library(icons_for: Vec<String>) -> Library {
    crate::offload::off_thread_or(
        move || match user_data() {
            Some(root) => library_in(&root, &icons_for),
            None => Library { why: "This only works with Chrome on Windows.".into(), ..Library::default() },
        },
        Library { why: "Something went wrong while reading Chrome.".into(), ..Library::default() },
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chrome(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("victor-chrome-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let profile = root.join("Profile 2");
        std::fs::create_dir_all(profile.join("Extensions/abcdefghijklmnopabcdefghijklmnop/1.0_0/_locales/en")).unwrap();
        std::fs::create_dir_all(root.join("Default")).unwrap();
        std::fs::write(root.join("Local State"), r#"{"profile":{"last_used":"Profile 2","info_cache":{"Profile 2":{"name":"Home","user_name":"someone@example.com"}}}}"#).unwrap();
        std::fs::write(root.join("Default/Bookmarks"), r#"{"roots":{"bookmark_bar":{"name":"Bar","children":[{"name":"Not mine","url":"https://other.example/"}]}}}"#).unwrap();
        std::fs::write(profile.join("Bookmarks"), r#"{"roots":{"bookmark_bar":{"name":"Bookmarks bar","children":[
            {"name":"News","url":"https://www.news.example/today"},
            {"name":"School","children":[{"name":"","url":"https://maths.example/"},{"name":"Trick","url":"javascript:alert(1)"}]}]},
            "other":{"name":"Other bookmarks","children":[]}}}"#).unwrap();
        std::fs::write(profile.join("Extensions/abcdefghijklmnopabcdefghijklmnop/1.0_0/manifest.json"), r#"{"name":"__MSG_appName__","default_locale":"en"}"#).unwrap();
        std::fs::write(profile.join("Extensions/abcdefghijklmnopabcdefghijklmnop/1.0_0/_locales/en/messages.json"), r#"{"appname":{"message":"Tab Tidy"}}"#).unwrap();
        // Things that must never be opened. They would be seen in what is returned.
        for secret in ["Login Data", "Cookies", "Web Data"] {
            std::fs::write(profile.join(secret), "SECRET").unwrap();
        }
        let here = profile.join("Bookmarks").to_string_lossy().to_string();
        let history = rusqlite::Connection::open(profile.join("History")).unwrap();
        history.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE urls(url TEXT, visit_count INT, last_visit_time INT, hidden INT); CREATE TABLE downloads(target_path TEXT, start_time INT, tab_url TEXT, state INT);").unwrap();
        for (url, visits) in [("https://www.video.example/watch?v=private", 40), ("https://video.example/", 2), ("https://search.example/?q=embarrassing", 9), ("http://localhost:3000/", 99), ("http://192.168.0.1/", 99), ("chrome://settings", 5)] {
            history.execute("INSERT INTO urls VALUES (?1, ?2, 13350000000000000, 0)", rusqlite::params![url, visits]).unwrap();
        }
        history.execute("INSERT INTO downloads VALUES (?1, 13350000000000000, 'https://www.files.example/a?b', 1)", [&here]).unwrap();
        history.execute("INSERT INTO downloads VALUES ('C:/gone/long-ago.pdf', 13350000000000001, '', 1)", []).unwrap();
        let _ = history.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
        drop(history);
        let pictures = rusqlite::Connection::open(profile.join("Favicons")).unwrap();
        pictures.execute_batch("CREATE TABLE icon_mapping(page_url TEXT, icon_id INT); CREATE TABLE favicon_bitmaps(icon_id INT, image_data BLOB, width INT);").unwrap();
        for (page, id, width) in [("https://www.news.example/a", 1, 16), ("https://news.example/b", 2, 32), ("https://unwanted.example/", 3, 32)] {
            pictures.execute("INSERT INTO icon_mapping VALUES (?1, ?2)", rusqlite::params![page, id]).unwrap();
            let mut image = b"\x89PNG\r\n".to_vec();
            image.push(width as u8);
            pictures.execute("INSERT INTO favicon_bitmaps VALUES (?1, ?2, ?3)", rusqlite::params![id, image, width]).unwrap();
        }
        root
    }

    #[test]
    fn everything_worth_showing_is_there_and_from_the_right_person() {
        let root = chrome("all");
        let library = library_in(&root, &[]);
        assert_eq!(library.why, "");
        assert_eq!(library.profile, "Home");
        assert_eq!(library.bookmarks, vec![
            Bookmark { title: "News".into(), url: "https://www.news.example/today".into(), folder: vec!["Bookmarks bar".into()] },
            Bookmark { title: "maths.example".into(), url: "https://maths.example/".into(), folder: vec!["Bookmarks bar".into(), "School".into()] },
        ]);
        let sites: Vec<(&str, i64)> = library.sites.iter().map(|site| (site.host.as_str(), site.visits)).collect();
        assert_eq!(sites, vec![("video.example", 42), ("search.example", 9)]);
        assert_eq!(library.extensions, vec![Extension { id: "abcdefghijklmnopabcdefghijklmnop".into(), name: "Tab Tidy".into() }]);
        assert_eq!(library.downloads.len(), 1);
        assert_eq!(library.downloads[0].from, "files.example");
        assert_eq!(library.icons.keys().collect::<Vec<_>>(), vec!["news.example"]);
        let _ = std::fs::remove_dir_all(&root);
    }

    /// The point of the whole file. Said of the text that leaves it.
    #[test]
    fn nothing_private_is_in_what_it_returns() {
        let root = chrome("private");
        let said = serde_json::to_string(&library_in(&root, &[])).unwrap();
        for private in ["SECRET", "embarrassing", "v=private", "someone@example.com", "other.example", "192.168", "javascript"] {
            assert!(!said.contains(private), "{private} got out");
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn it_leaves_chromes_folder_as_it_was() {
        let root = chrome("same");
        let list = |root: &Path| { let mut names: Vec<_> = std::fs::read_dir(root.join("Profile 2")).unwrap().flatten().map(|one| (one.file_name(), one.metadata().unwrap().len())).collect(); names.sort(); names };
        let before = list(&root);
        library_in(&root, &[]);
        assert_eq!(list(&root), before);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_profile_cannot_be_named_out_of_the_folder() {
        let root = chrome("escape");
        std::fs::write(root.join("Local State"), r#"{"profile":{"last_used":"../../elsewhere"}}"#).unwrap();
        assert!(profile_in(&root).unwrap().0.ends_with("Default"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn no_chrome_and_a_broken_one_are_said_and_not_fatal() {
        let nowhere = std::env::temp_dir().join("victor-no-chrome-here");
        assert!(library_in(&nowhere, &[]).why.contains("has not been used"));
        let root = chrome("broken");
        std::fs::write(root.join("Profile 2/History"), "not a database").unwrap();
        let library = library_in(&root, &[]);
        assert!(library.why.contains("a form I do not know"));
        assert_eq!(library.bookmarks.len(), 2);
        let _ = std::fs::remove_dir_all(&root);
    }
}
