//! Saving a copy of something Victor wrote, where the person can get at it.
//!
//! It only ever adds:
//!
//! - **Nothing is written over.** Where there is a file of that name already, the
//!   new one gets a number after it.
//! - **Only where Victor was pointed.** The same check as reading: the real
//!   folder, after links are followed, inside one the person gave him.
//! - **Words, and not programs.** What kind of file it may be is a short list.

use std::io::Write;
use std::path::{Path, PathBuf};

const KINDS: [&str; 8] = ["md", "txt", "csv", "tsv", "json", "yaml", "yml", "xml"];
const LARGEST: usize = 20 * 1024 * 1024;
/// Names that Windows keeps for itself, whatever comes after the dot.
const KEPT: [&str; 22] = [
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7",
    "lpt8", "lpt9",
];

/// Made by Victor and not of words: pictures, and things in 3D.
const MADE: [&str; 7] = ["png", "jpg", "webp", "svg", "stl", "glb", "obj"];
const LARGEST_MADE: usize = 200 * 1024 * 1024;
/// Whether it is what its name says, by how it begins. Nothing else is written under such a name.
fn is_what_it_says(kind: &str, bytes: &[u8]) -> bool {
    match kind {
        "png" => bytes.starts_with(&[0x89, b'P', b'N', b'G']),
        "jpg" => bytes.starts_with(&[0xff, 0xd8, 0xff]),
        "webp" => bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        "svg" => std::str::from_utf8(bytes).map(|text| text.trim_start().starts_with("<svg") && !text.to_lowercase().contains("<script")).unwrap_or(false),
        "glb" => bytes.starts_with(b"glTF"),
        "stl" => bytes.len() >= 84 && bytes.len() == 84 + 50 * u32::from_le_bytes([bytes[80], bytes[81], bytes[82], bytes[83]]) as usize,
        "obj" => std::str::from_utf8(bytes).map(|text| text.lines().any(|line| line.starts_with("v "))).unwrap_or(false),
        _ => false,
    }
}

fn fits(name: &str, kinds: &[&str]) -> Result<(String, String), String> {
    let name = name.trim().trim_end_matches('.');
    let bad = |c: char| c.is_control() || "<>:\"/\\|?*".contains(c);
    if name.is_empty() || name.starts_with('.') || name.chars().any(bad) || name.chars().count() > 180 {
        return Err("Windows would not take that as a name for a file.".into());
    }
    let (stem, kind) = name.rsplit_once('.').ok_or("It needs something after the dot, such as .md or .txt.")?;
    let kind = kind.to_lowercase();
    if !kinds.contains(&kind.as_str()) {
        return Err(format!("I do not save .{kind} files that way."));
    }
    let first = stem.split('.').next().unwrap_or("").trim().to_lowercase();
    if stem.trim().is_empty() || KEPT.contains(&first.as_str()) {
        return Err("Windows would not take that as a name for a file.".into());
    }
    Ok((stem.trim_end().to_string(), kind))
}

fn save(folder: &str, name: &str, text: &str, roots: Vec<String>) -> Result<String, String> {
    if text.len() > LARGEST {
        return Err("It is too large to save.".into());
    }
    put(folder, fits(name, &KINDS)?, text.as_bytes(), roots)
}
fn save_made(folder: &str, name: &str, bytes: &[u8], roots: Vec<String>) -> Result<String, String> {
    let called = fits(name, &MADE)?;
    if bytes.len() > LARGEST_MADE {
        return Err("It is too large to save.".into());
    }
    if !is_what_it_says(&called.1, bytes) {
        return Err(format!("That is not a .{} file.", called.1));
    }
    put(folder, called, bytes, roots)
}
fn put(folder: &str, (stem, kind): (String, String), bytes: &[u8], roots: Vec<String>) -> Result<String, String> {
    let real = Path::new(folder).canonicalize().map_err(|_| "I could not find that folder.".to_string())?;
    let inside = roots.iter().filter(|root| !root.trim().is_empty()).any(|root| Path::new(root).canonicalize().map(|root| real.starts_with(&root)).unwrap_or(false));
    if !real.is_dir() || !inside {
        return Err("That is not a folder you have given me.".into());
    }
    for n in 1..1_000 {
        let called = if n == 1 { format!("{stem}.{kind}") } else { format!("{stem} ({n}).{kind}") };
        let at: PathBuf = real.join(called);
        // Made only if it is not there, in one step, so that nothing can slip in between.
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&at) {
            Ok(mut file) => {
                if let Err(error) = file.write_all(bytes).and_then(|_| file.sync_all()) {
                    drop(file);
                    let _ = std::fs::remove_file(&at);
                    return Err(format!("It could not be saved: {error}"));
                }
                return Ok(at.to_string_lossy().trim_start_matches(r"\\?\").to_string());
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("It could not be saved: {error}")),
        }
    }
    Err("There are too many files of that name already.".into())
}

#[tauri::command]
pub async fn files_save(folder: String, name: String, text: String, roots: Vec<String>) -> Result<String, String> {
    crate::offload::off_thread_or(move || save(&folder, &name, &text, roots), Err("It could not be saved.".into())).await
}

/// The bytes come as they are, and where they go comes beside them, since a picture written out as a list of numbers is four times as long.
#[tauri::command]
pub async fn files_save_made(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let about = |key: &str| request.headers().get(key).and_then(|value| value.to_str().ok()).and_then(unescaped).ok_or_else(|| "It did not say where.".to_string());
    let (folder, name, roots) = (about("x-folder")?, about("x-name")?, about("x-roots")?);
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("There was nothing to save.".into()) };
    let bytes = bytes.clone();
    crate::offload::off_thread_or(move || save_made(&folder, &name, &bytes, roots.lines().map(str::to_string).collect()), Err("It could not be saved.".into())).await
}
/// "%C3%A9" and the like, which is how a name goes in a header.
fn unescaped(text: &str) -> Option<String> {
    let mut out = Vec::with_capacity(text.len());
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            out.push(u8::from_str_radix(text.get(i + 1..i + 3)?, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// A thing in 3D that is on this computer, to be looked at. Only those, only in the folders that were given, and never changed.
#[tauri::command]
pub async fn model_read(path: String, roots: Vec<String>) -> Result<tauri::ipc::Response, String> {
    crate::offload::off_thread(move || model(&path, &roots)).await.map(tauri::ipc::Response::new)
}
fn model(path: &str, roots: &[String]) -> Result<Vec<u8>, String> {
    let real = Path::new(path).canonicalize().map_err(|_| "It is not there any more.".to_string())?;
    let kind = real.extension().and_then(|end| end.to_str()).map(|end| end.to_lowercase()).unwrap_or_default();
    if !real.is_file() || !["glb", "gltf", "obj", "stl", "ply", "mtl", "bin"].contains(&kind.as_str()) {
        return Err("That is not a thing in 3D that I can open.".into());
    }
    if !roots.iter().filter(|root| !root.trim().is_empty()).any(|root| Path::new(root).canonicalize().map(|root| real.starts_with(&root)).unwrap_or(false)) {
        return Err("It is not in a folder you have given me.".into());
    }
    if std::fs::metadata(&real).map(|about| about.len() as usize > LARGEST_MADE).unwrap_or(true) {
        return Err("It is over 200 MB, which is more than I can show.".into());
    }
    std::fs::read(&real).map_err(|error| format!("It could not be read: {error}"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_what_it_says_it_is() {
        let root = folder("made");
        let mine = vec![at(&root, "mine")];
        let to = at(&root, "mine");
        let png = [0x89, b'P', b'N', b'G', 1, 2];
        assert!(save_made(&to, "a.png", &png, mine.clone()).unwrap().ends_with("a.png"));
        assert!(save_made(&to, "a.png", &png, mine.clone()).unwrap().ends_with("a (2).png"));
        for (name, bytes) in [("b.png", &b"MZ\x90"[..]), ("b.exe", &png[..]), ("b.svg", &b"<svg><script>1</script></svg>"[..]), ("b.stl", &b"solid"[..]), ("../b.png", &png[..]), ("b.md", &b"words"[..])] {
            assert!(save_made(&to, name, bytes, mine.clone()).is_err(), "{name}");
        }
        let mut stl = vec![0u8; 84 + 50];
        stl[80] = 1;
        let saved = save_made(&to, "c.stl", &stl, mine.clone()).unwrap();
        assert_eq!(model(&saved, &mine).unwrap().len(), 134);
        assert!(model(&saved, &[at(&root, "theirs")]).is_err());
        assert!(model(&at(&root, "mine/a.png"), &mine).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }
    #[test]
    fn names_come_through_whole() {
        assert_eq!(unescaped("Caf%C3%A9%20%231").as_deref(), Some("Café #1"));
        assert_eq!(unescaped("%zz"), None);
        assert_eq!(unescaped("%E"), None);
    }
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("victor-save-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("mine/inside")).unwrap();
        std::fs::create_dir_all(root.join("theirs")).unwrap();
        root
    }
    fn at(root: &Path, path: &str) -> String {
        root.join(path).to_string_lossy().to_string()
    }

    #[test]
    fn it_is_saved_and_never_over_another() {
        let root = folder("adds");
        let mine = vec![at(&root, "mine")];
        let first = save(&at(&root, "mine/inside"), "Salt in water.md", "one", mine.clone()).unwrap();
        let second = save(&at(&root, "mine/inside"), "Salt in water.md", "two", mine).unwrap();
        assert!(first.ends_with("Salt in water.md") && second.ends_with("Salt in water (2).md"));
        assert_eq!(std::fs::read_to_string(&first).unwrap(), "one");
        assert_eq!(std::fs::read_to_string(&second).unwrap(), "two");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn nowhere_else_and_no_programs() {
        let root = folder("refuses");
        let mine = vec![at(&root, "mine")];
        assert!(save(&at(&root, "theirs"), "a.md", "x", mine.clone()).is_err());
        assert!(save(&at(&root, "mine/../theirs"), "a.md", "x", mine.clone()).is_err());
        assert!(save(&at(&root, "mine"), "a.md", "x", vec![String::new()]).is_err());
        for name in ["a.exe", "a.bat", "a.ps1", "a", "", ".md", "../a.md", "..\\a.md", "con.md", "CON.a.md", "a:b.md", "a.md:stream.md"] {
            assert!(save(&at(&root, "mine"), name, "x", mine.clone()).is_err(), "{name}");
        }
        assert_eq!(std::fs::read_dir(root.join("theirs")).unwrap().count(), 0);
        let _ = std::fs::remove_dir_all(&root);
    }
}
