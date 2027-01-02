//! Pieces of a map, a square at a time, from the five places that may be asked:
//! OpenStreetMap for street maps, NASA for its satellites' pictures, EOX for the land without
//! clouds, the Terrain Tiles on Amazon's open data for how high it is, and OpenFreeMap for
//! the houses and streets of a town as shapes. None of them takes a key or costs anything.
//!
//! OpenStreetMap's own rules are kept here, where nothing in the page can get round
//! them: Victor says who he is, a square that has been fetched is kept for a week and not
//! asked for again, and only what is asked for is fetched. There is no command that takes
//! an address, so there is nothing to be pointed somewhere else.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime};

use tauri::{ipc::Response, Manager};

const KEPT: Duration = Duration::from_secs(7 * 24 * 3600);
/// A picture of a day that is over does not change.
const KEPT_LONG: Duration = Duration::from_secs(90 * 24 * 3600);
/// Hills do not change, and towns do slowly.
const KEPT_TOWN: Duration = Duration::from_secs(30 * 24 * 3600);
const KEPT_LAND: Duration = Duration::from_secs(365 * 24 * 3600);
const MOST_BYTES: usize = 3 * 1024 * 1024;
/// The middle of a large city is a great many houses.
const MOST_BYTES_TOWN: usize = 8 * 1024 * 1024;
/// Of everything that is kept. The oldest go first.
const MOST_KEPT: u64 = 500 * 1024 * 1024;
/// The one size that towns come in.
const TOWN: u32 = 14;

fn day(given: &str) -> Option<&str> {
    let parts: Vec<&str> = given.split('-').collect();
    let sizes: Vec<usize> = parts.iter().map(|one| one.len()).collect();
    (sizes == [4, 2, 2] && parts.iter().all(|one| one.bytes().all(|b| b.is_ascii_digit()))).then_some(given)
}
/// The address of one, and what it is kept as. None where there is no such square.
fn address(kind: &str, z: u32, x: u32, y: u32, date: &str) -> Option<(String, String, Duration)> {
    let most = match kind { "streets" => 19, "today" => 9, "marble" => 8, "night" => 8, "ground" => 14, "height" => 15, "city" => TOWN, _ => return None };
    if z > most || (kind == "city" && z != TOWN) || x >= (1 << z) || y >= (1 << z) { return None; }
    let gibs = |layer: &str, when: &str, level: u32, end: &str| format!("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/{layer}/default/{when}GoogleMapsCompatible_Level{level}/{z}/{y}/{x}.{end}");
    Some(match kind {
        "streets" => (format!("https://tile.openstreetmap.org/{z}/{x}/{y}.png"), format!("streets/{z}-{x}-{y}"), KEPT),
        "today" => { let when = day(date)?; (gibs("VIIRS_SNPP_CorrectedReflectance_TrueColor", &format!("{when}/"), 9, "jpg"), format!("today/{when}-{z}-{x}-{y}"), KEPT_LONG) }
        // The land as the two Sentinel-2 satellites saw it in 2020, put together without its clouds.
        "ground" => (format!("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg"), format!("ground/{z}-{x}-{y}"), KEPT_LAND),
        "height" => (format!("https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"), format!("height/{z}-{x}-{y}"), KEPT_LAND),
        "city" => (format!("https://tiles.openfreemap.org/planet/latest/{z}/{x}/{y}.pbf"), format!("city/{z}-{x}-{y}"), KEPT_TOWN),
        "marble" => (gibs("BlueMarble_ShadedRelief_Bathymetry", "", 8, "jpeg"), format!("marble/{z}-{x}-{y}"), KEPT_LONG),
        _ => (gibs("VIIRS_CityLights_2012", "", 8, "jpg"), format!("night/{z}-{x}-{y}"), KEPT_LONG),
    })
}
fn fresh(path: &Path, kept: Duration) -> Option<Vec<u8>> {
    let age = std::fs::metadata(path).ok()?.modified().ok()?;
    if SystemTime::now().duration_since(age).unwrap_or_default() > kept { return None; }
    std::fs::read(path).ok()
}
/// Whether it is a picture, by how it begins and not by what it says it is.
fn picture(bytes: &[u8]) -> bool { bytes.starts_with(&[0x89, b'P', b'N', b'G']) || bytes.starts_with(&[0xff, 0xd8, 0xff]) }
/// Shapes, packed or not. Nothing at all is a square with nothing in it, such as the sea.
fn shapes(bytes: &[u8]) -> bool { bytes.is_empty() || bytes[0] == 0x1a || bytes.starts_with(&[0x1f, 0x8b]) }
/// One that stays open. A map is a hundred small pieces, and to begin anew for each would take longer than the pieces do.
fn client() -> Result<&'static reqwest::Client, String> {
    static KEPT_OPEN: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(had) = KEPT_OPEN.get() { return Ok(had); }
    let made = reqwest::Client::builder()
        .timeout(Duration::from_secs(25))
        .connect_timeout(Duration::from_secs(8))
        .pool_idle_timeout(Duration::from_secs(90))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Victor/0.1 (a personal desktop assistant; map view)")
        .build()
        .map_err(|error| error.to_string())?;
    Ok(KEPT_OPEN.get_or_init(|| made))
}
fn trim(root: &Path) {
    let mut all: Vec<(SystemTime, u64, PathBuf)> = Vec::new();
    for kind in std::fs::read_dir(root).into_iter().flatten().flatten() {
        for one in std::fs::read_dir(kind.path()).into_iter().flatten().flatten() {
            if let Ok(about) = one.metadata() { if about.is_file() { all.push((about.modified().unwrap_or(SystemTime::UNIX_EPOCH), about.len(), one.path())); } }
        }
    }
    let mut size: u64 = all.iter().map(|one| one.1).sum();
    if size <= MOST_KEPT { return; }
    all.sort();
    for (_, long, path) in all { if size <= MOST_KEPT * 4 / 5 { break; } if std::fs::remove_file(path).is_ok() { size -= long; } }
}
fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> { Ok(app.path().app_cache_dir().map_err(|error| error.to_string())?.join("maps")) }

#[tauri::command]
pub async fn map_square(app: tauri::AppHandle, kind: String, z: u32, x: u32, y: u32, date: String) -> Result<Response, String> {
    let (from, name, kept) = address(&kind, z, x, y, &date).ok_or("There is no such piece of map.")?;
    let root = root(&app)?;
    let path = root.join(name);
    let at = path.clone();
    if let Some(had) = crate::offload::off_thread_or(move || fresh(&at, kept), None).await { return Ok(Response::new(had)); }
    let answer = client()?.get(&from).send().await.map_err(|_| "The map could not be reached.".to_string())?;
    let status = answer.status().as_u16();
    let town = kind == "city";
    let most = if town { MOST_BYTES_TOWN } else { MOST_BYTES };
    // Where there is no town there is no square of one, which is an answer and not a failure.
    let bytes = if town && (status == 404 || status == 204) { Default::default() } else {
        if !answer.status().is_success() { return Err(format!("The map answered {status}.")); }
        if answer.content_length().is_some_and(|long| long > most as u64) { return Err("That was not a piece of map.".into()); }
        answer.bytes().await.map_err(|_| "The map stopped halfway.".to_string())?
    };
    if bytes.len() > most || !(if town { shapes(&bytes) } else { picture(&bytes) }) { return Err("That was not a piece of map.".into()); }
    let keep = bytes.to_vec();
    let tidy = z + x + y;
    // Kept for next time. If it cannot be, it is only slower.
    crate::offload::off_thread_or(move || {
        if let Some(folder) = path.parent() { let _ = std::fs::create_dir_all(folder); }
        let _ = std::fs::write(&path, &keep);
        if tidy % 97 == 0 { trim(&root); }
    }, ()).await;
    Ok(Response::new(bytes.to_vec()))
}
/// How much is kept, and with `clear`, nothing afterwards.
#[tauri::command]
pub async fn map_kept(app: tauri::AppHandle, clear: bool) -> Result<u64, String> {
    let root = root(&app)?;
    crate::offload::off_thread(move || {
        let count = || -> u64 { std::fs::read_dir(&root).into_iter().flatten().flatten().flat_map(|kind| std::fs::read_dir(kind.path()).into_iter().flatten().flatten()).filter_map(|one| one.metadata().ok()).map(|about| about.len()).sum() };
        if clear && root.ends_with("maps") { let _ = std::fs::remove_dir_all(&root); }
        Ok(count())
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_squares_that_there_are() {
        assert!(address("streets", 3, 7, 7, "").is_some());
        assert!(address("streets", 3, 8, 0, "").is_none());
        assert!(address("streets", 20, 0, 0, "").is_none());
        assert!(address("today", 10, 0, 0, "2026-01-01").is_none());
        assert!(address("https://elsewhere", 0, 0, 0, "").is_none());
        assert!(address("city", 14, 8298, 5635, "").is_some());
        assert!(address("city", 13, 4149, 2817, "").is_none());
        assert!(address("ground", 15, 0, 0, "").is_none());
    }
    #[test]
    fn a_date_is_a_date_and_nothing_else() {
        assert!(address("today", 1, 0, 0, "2026-12-31").is_some());
        for bad in ["", "..", "2026-12-31/../..", "2026/12/31", "20261231", "2026-12-3a"] { assert!(address("today", 1, 0, 0, bad).is_none(), "{bad}"); }
    }
    #[test]
    fn nothing_it_is_kept_as_climbs_out_of_the_folder() {
        for (kind, z) in [("streets", 5), ("today", 5), ("marble", 5), ("night", 5), ("ground", 5), ("height", 5), ("city", 14)] { let (_, name, _) = address(kind, z, 3, 4, "2026-01-02").unwrap(); assert!(!name.contains("..") && !name.starts_with('/') && name.matches('/').count() == 1); }
    }
    #[test]
    fn a_page_that_says_sorry_is_not_a_picture() { assert!(!picture(b"<html>")); assert!(picture(&[0xff, 0xd8, 0xff, 0xe0])); assert!(!shapes(b"<html>")); assert!(shapes(&[])); assert!(shapes(&[0x1a, 4])); assert!(shapes(&[0x1f, 0x8b, 8])); }
    #[test]
    fn only_these_hosts_and_all_of_them_by_https() {
        let hosts = ["tile.openstreetmap.org", "gibs.earthdata.nasa.gov", "tiles.maps.eox.at", "s3.amazonaws.com/elevation-tiles-prod", "tiles.openfreemap.org"];
        for (kind, z) in [("streets", 5), ("today", 5), ("marble", 5), ("night", 5), ("ground", 5), ("height", 5), ("city", 14)] { let (from, _, _) = address(kind, z, 3, 4, "2026-01-02").unwrap(); assert!(hosts.iter().any(|host| from.starts_with(&format!("https://{host}/"))), "{from}"); }
    }
    #[test]
    fn old_squares_are_asked_for_again() {
        let path = std::env::temp_dir().join("victor-tile-test");
        std::fs::write(&path, [1u8]).unwrap();
        assert!(fresh(&path, Duration::from_secs(60)).is_some());
        assert!(fresh(&path, Duration::from_secs(0)).is_none() || cfg!(windows));
        let _ = std::fs::remove_file(path);
    }
}
