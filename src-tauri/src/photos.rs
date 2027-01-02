//! Looking at the person's own pictures, where they are.
//!
//! Three things, and none of them changes anything: the first part of each, which is
//! where a camera writes when it was taken; any other part, where a phone has put it
//! elsewhere; and a small copy to be seen, which Windows makes, so that whatever
//! Windows can show can be shown here. An iPhone's pictures are among those.
//!
//! Only pictures, and only in the folders that were given: the real path, after links
//! are followed.

use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use tauri::ipc::Response;

const KINDS: [&str; 18] = ["jpg", "jpeg", "jfif", "png", "webp", "gif", "bmp", "heic", "heif", "avif", "tif", "tiff", "dng", "cr2", "nef", "arw", "orf", "rw2"];
const MOST_FILES: usize = 64;
const MOST_EACH: usize = 128 * 1024;
const MOST_PART: usize = 64 * 1024 * 1024;

fn allowed(path: &str, roots: &[PathBuf]) -> Result<PathBuf, String> {
    let real = Path::new(path).canonicalize().map_err(|_| "It is not there any more.".to_string())?;
    let kind = real.extension().and_then(|end| end.to_str()).map(|end| end.to_lowercase()).unwrap_or_default();
    if !real.is_file() || !KINDS.contains(&kind.as_str()) {
        return Err("That is not a picture.".into());
    }
    if !roots.iter().any(|root| real.starts_with(root)) {
        return Err("It is not in a folder you have given me.".into());
    }
    Ok(real)
}
fn given(roots: Vec<String>) -> Vec<PathBuf> {
    roots.into_iter().filter(|root| !root.trim().is_empty()).filter_map(|root| Path::new(&root).canonicalize().ok()).collect()
}
fn part(path: &Path, from: u64, many: usize) -> std::io::Result<Vec<u8>> {
    let mut file = std::fs::File::open(path)?;
    file.seek(SeekFrom::Start(from))?;
    let mut out = Vec::with_capacity(many.min(1 << 20));
    file.take(many as u64).read_to_end(&mut out)?;
    Ok(out)
}
/// How long each is, and then it. One that cannot be read is nought long.
fn heads(paths: Vec<String>, each: usize, roots: Vec<String>) -> Vec<u8> {
    let roots = given(roots);
    let mut out = Vec::new();
    for path in paths.iter().take(MOST_FILES) {
        let bytes = allowed(path, &roots).ok().and_then(|real| part(&real, 0, each.min(MOST_EACH)).ok()).unwrap_or_default();
        out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(&bytes);
    }
    out
}

#[tauri::command]
pub async fn photo_heads(paths: Vec<String>, each: usize, roots: Vec<String>) -> Response {
    Response::new(crate::offload::off_thread_or(move || heads(paths, each, roots), Vec::new()).await)
}
#[tauri::command]
pub async fn photo_part(path: String, from: u64, many: usize, roots: Vec<String>) -> Result<Response, String> {
    crate::offload::off_thread(move || part(&allowed(&path, &given(roots))?, from, many.min(MOST_PART)).map_err(|error| format!("It could not be read: {error}"))).await.map(Response::new)
}
#[tauri::command]
pub async fn photo_small(path: String, size: u32, roots: Vec<String>) -> Result<Response, String> {
    crate::offload::off_thread(move || small(&allowed(&path, &given(roots))?, size.clamp(64, 2_048))).await.map(Response::new)
}

#[cfg(target_os = "windows")]
fn small(path: &Path, size: u32) -> Result<Vec<u8>, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS};
    use windows::Win32::UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_THUMBNAILONLY};

    unsafe {
        let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_APARTMENTTHREADED);
    }
    // `canonicalize` gives "\\?\C:\...", which the shell does not take.
    let plain = path.to_string_lossy().trim_start_matches(r"\\?\").to_string();
    let wide: Vec<u16> = Path::new(&plain).as_os_str().encode_wide().chain([0]).collect();
    let no = |error: windows::core::Error| format!("Windows could not show it: {}", error.message());
    unsafe {
        let item: IShellItemImageFactory = SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None).map_err(no)?;
        // Only of the picture itself. The sign of the program that opens it is not it.
        let bitmap = item.GetImage(SIZE { cx: size as i32, cy: size as i32 }, SIIGBF_BIGGERSIZEOK | SIIGBF_THUMBNAILONLY).map_err(no)?;
        let mut about = BITMAP::default();
        let read = GetObjectW(bitmap, std::mem::size_of::<BITMAP>() as i32, Some(&mut about as *mut _ as *mut _));
        let (width, height) = (about.bmWidth, about.bmHeight.abs());
        let mut pixels = vec![0u8; (width.max(0) * height.max(0) * 4) as usize];
        let mut lines = 0;
        if read != 0 && width > 0 && height > 0 {
            let mut info = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: width, biHeight: -height, biPlanes: 1, biBitCount: 32, ..Default::default() }, ..Default::default() };
            let dc = CreateCompatibleDC(None);
            lines = GetDIBits(dc, bitmap, 0, height as u32, Some(pixels.as_mut_ptr() as *mut _), &mut info, DIB_RGB_COLORS);
            let _ = DeleteDC(dc);
        }
        let _ = DeleteObject(bitmap);
        if lines == 0 {
            return Err("Windows could not show it.".into());
        }
        jpeg(&pixels, width as usize, height as usize, size as usize)
    }
}
#[cfg(target_os = "windows")]
fn jpeg(pixels: &[u8], width: usize, height: usize, most: usize) -> Result<Vec<u8>, String> {
    // See-through is over white, as it would be on paper.
    let over = |v: u8, a: u8| ((v as u16 * a as u16 + 255 * (255 - a as u16)) / 255) as u8;
    let solid = pixels.chunks_exact(4).all(|p| p[3] == 0);
    let (w, h) = { let by = (most as f64 / width.max(height) as f64).min(1.0); (((width as f64 * by).round() as usize).max(1), ((height as f64 * by).round() as usize).max(1)) };
    let mut rgb = Vec::with_capacity(w * h * 3);
    for y in 0..h {
        let (y0, y1) = (y * height / h, ((y + 1) * height / h).max(y * height / h + 1));
        for x in 0..w {
            let (x0, x1) = (x * width / w, ((x + 1) * width / w).max(x * width / w + 1));
            let mut sum = [0u32; 3];
            for v in y0..y1 { for u in x0..x1 { let p = &pixels[(v * width + u) * 4..]; for (k, s) in sum.iter_mut().enumerate() { let c = p[2 - k]; *s += if solid { c } else { over(c, p[3]) } as u32; } } }
            let many = ((y1 - y0) * (x1 - x0)) as u32;
            rgb.extend(sum.iter().map(|s| (s / many) as u8));
        }
    }
    let mut out = Vec::new();
    jpeg_encoder::Encoder::new(&mut out, 86).encode(&rgb, w as u16, h as u16, jpeg_encoder::ColorType::Rgb).map_err(|error| format!("It could not be drawn: {error}"))?;
    Ok(out)
}
#[cfg(not(target_os = "windows"))]
fn small(_: &Path, _: u32) -> Result<Vec<u8>, String> {
    Err("Only on Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_pictures_and_only_where_it_was_pointed() {
        let root = std::env::temp_dir().join(format!("victor-photos-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("mine")).unwrap();
        std::fs::create_dir_all(root.join("theirs")).unwrap();
        for file in ["mine/a.jpg", "mine/b.txt", "theirs/c.jpg"] { std::fs::write(root.join(file), b"0123456789").unwrap(); }
        let at = |path: &str| root.join(path).to_string_lossy().to_string();
        let mine = vec![at("mine")];
        let out = heads(vec![at("mine/a.jpg"), at("mine/b.txt"), at("theirs/c.jpg"), at("mine/../theirs/c.jpg")], 4, mine.clone());
        assert_eq!(out, [4u32.to_le_bytes().as_slice(), b"0123", &[0; 12]].concat());
        assert_eq!(part(&allowed(&at("mine/a.jpg"), &given(mine)).unwrap(), 8, 100).unwrap(), b"89");
        assert!(allowed(&at("mine/a.jpg"), &given(vec![String::new()])).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }
}
