//! Looking at the screen, and painting out the parts that must not leave it.
//!
//! THE ORDER IS THE WHOLE SAFETY PROPERTY. Capture, then find the password
//! boxes, then paint them black on the raw pixels, then - and only then -
//! encode. Nothing is encoded, returned or stored before the painting, so
//! there is no moment at which an unpainted frame exists anywhere the web
//! view, a log or a crash dump could reach. Reordering these four steps would
//! compile and would look identical from the outside, which is exactly why
//! they are written in one function and not spread across several.
//!
//! IF IT CANNOT CHECK, IT DOES NOT LOOK. The accessibility tree is how a
//! password box in a browser is found - a browser draws its own controls, so
//! the window styles that identify a Win32 password field do not exist there.
//! When that query fails, this returns nothing at all rather than a frame it
//! could not vet. "I could not tell" and "there is nothing there" are
//! different answers and are never collapsed into each other.
//!
//! IF IT CANNOT COVER WHAT IT FOUND, IT SENDS NOTHING. `blackout` reports how
//! many rectangles it actually painted. If that is fewer than were found, the
//! frame is not encoded and the counts are returned instead, so the caller can
//! say what happened. A frame with two of three password boxes covered is
//! worse than no frame, because it looks like it worked.
//!
//! EVERY WINDOW IN THE PICTURE, NOT ONLY THE ONE IN FRONT. A picture of a
//! monitor shows whatever is open beside the window being used. Each visible
//! window is asked for its password boxes, one that cannot answer is covered
//! whole, and an application on the never-look list is covered wherever it is.
//!
//! VICTOR IS NOT IN HIS OWN PICTURES. While he is looking, Windows is told to
//! leave his windows out of captures, so asking what is on the screen shows
//! what is behind him and a live view does not show itself for ever. It is
//! undone seconds after he stops.
//!
//! WHAT IT STILL MISSES, STATED PLAINLY RATHER THAN BURIED. A password typed
//! into something that draws its own text without telling the accessibility
//! tree - a game, a canvas, a remote desktop session, a virtual machine
//! window - will not be found, because there is nothing to find. The exclude
//! list is the answer to those, and it is on by default and cannot be emptied.
//! Nothing here should be read as a guarantee that a secret cannot end up in
//! a frame; it is a serious reduction, not a proof.
//!
//! ONE THING TO CHECK ON A REAL MACHINE BEFORE TRUSTING THIS. The rectangles
//! from the accessibility tree and the screen metrics used for the capture
//! must be in the same pixels. They are, provided the process is marked
//! per-monitor DPI aware - which Tauri does - because both are then physical
//! pixels. If that ever stops being true on a scaled display, the black would
//! land in the wrong place while the count still reported success, which is
//! the one failure here that would look like success. It is listed in
//! docs/REQUESTED.md as the first thing to confirm with a display at 150%.
//!
//! WHAT IS NOT VERIFIED. Every Windows call below is written from
//! documentation and read back, never executed - this container compiles the
//! shell and cannot run it. The one computation that decides where the black
//! goes lives in the `redact` crate, which needs no Windows and whose tests
//! do run.

use serde::Serialize;

#[derive(Serialize, Debug)]
pub struct ScreenError {
    pub message: String,
}

impl From<String> for ScreenError {
    fn from(message: String) -> Self {
        ScreenError { message }
    }
}

#[derive(Serialize)]
pub struct Foreground {
    /// The executable's own name, lowercased. Empty when it cannot be read.
    pub app: String,
    /// Carried so a refusal can be explained. Never used to decide anything.
    pub title: String,
}

#[derive(Serialize)]
pub struct Look {
    pub foreground: Foreground,
    /// `clear`, `in-a-password-field`, or `unavailable`.
    pub password: String,
}

#[derive(Serialize)]
pub struct Frame {
    /// PNG bytes, base64. Empty when the frame was refused - see `found`.
    pub png: String,
    pub width: i32,
    pub height: i32,
    /// Password boxes found in the frame.
    pub found: usize,
    /// How many were painted out. Fewer than `found` means `png` is empty.
    pub painted: usize,
    pub at: u64,
}

/// What to look at. `kind` is `all`, `monitor`, `window` or `region`.
#[derive(serde::Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Target {
    pub kind: String,
    pub monitor: usize,
    pub window: i64,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// One picture, or the reason there is not one.
#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    /// JPEG bytes, base64. Empty when nothing changed or nothing may be shown.
    pub image: String,
    /// The same number means the same picture.
    pub mark: String,
    pub changed: bool,
    /// The size on the screen, whatever size the picture was sent at.
    pub width: i32,
    pub height: i32,
    /// How many places were covered.
    pub covered: usize,
    /// Why there is no picture. Empty when there is, or when it is unchanged.
    pub why: String,
}

/// A line of text found in a picture, and where it is on the screen.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Line {
    pub text: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// Never shown, whoever asks. The same list as `ALWAYS_EXCLUDED` in
/// `src/screen/policy.ts`, kept here as well because a rule only the caller
/// applies is not a rule. A test compares the two.
const NEVER_SHOWN: &[&str] = &[
    "logonui.exe", "lockapp.exe", "consent.exe", "credentialuibroker.exe", "1password.exe",
    "bitwarden.exe", "keepass.exe", "keepass2.exe", "keepassxc.exe", "lastpass.exe",
    "dashlane.exe", "enpass.exe", "nordpass.exe", "proton pass.exe", "protonpass.exe",
    "roboform.exe", "victor-vault.exe",
];

pub fn never_shown(app: &str, added: &[String]) -> bool {
    NEVER_SHOWN.contains(&app) || added.iter().any(|name| name.trim().eq_ignore_ascii_case(app))
}

/// Make a picture smaller by averaging, and drop the fourth byte.
///
/// BGRA in, RGB out. Never larger than it was.
pub fn shrink(pixels: &[u8], width: usize, height: usize, most: usize) -> (Vec<u8>, usize, usize) {
    let across = width.min(most.max(1));
    let down = (height * across / width.max(1)).max(1);
    let mut out = Vec::with_capacity(across * down * 3);
    for row in 0..down {
        let (top, bottom) = (row * height / down, ((row + 1) * height / down).max(row * height / down + 1));
        for column in 0..across {
            let left = column * width / across;
            let right = ((column + 1) * width / across).max(left + 1);
            let (mut red, mut green, mut blue, mut count) = (0u32, 0u32, 0u32, 0u32);
            for y in top..bottom {
                for x in left..right {
                    let at = (y * width + x) * 4;
                    blue += u32::from(pixels[at]);
                    green += u32::from(pixels[at + 1]);
                    red += u32::from(pixels[at + 2]);
                    count += 1;
                }
            }
            out.extend([(red / count) as u8, (green / count) as u8, (blue / count) as u8]);
        }
    }
    (out, across, down)
}

/// A number that changes when the picture does. FNV-1a: this has to be quick
/// and has nobody to defend against.
pub fn mark_of(bytes: &[u8]) -> String {
    let hash = bytes.iter().fold(0xcbf2_9ce4_8422_2325u64, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3)
    });
    format!("{hash:016x}")
}

/// A picture of the target, no wider than `most`, or word that it is the same
/// as the one marked `seen`.
#[tauri::command]
pub async fn screen_frame(
    of: Target,
    most: usize,
    seen: String,
    hide: Vec<String>,
) -> Result<Shown, ScreenError> {
    crate::offload::off_thread(move || platform::frame(&of, most.clamp(160, 4096), &seen, &hide))
        .await
}

/// The text in a picture of the target, read on this computer.
#[tauri::command]
pub async fn screen_text(of: Target, hide: Vec<String>) -> Result<Vec<Line>, ScreenError> {
    crate::offload::off_thread(move || platform::text(&of, &hide)).await
}

/// Stop leaving Victor out of pictures now, rather than in a few seconds.
#[tauri::command]
pub fn screen_release() {
    platform::release();
}

#[tauri::command]
pub fn screen_available() -> bool {
    cfg!(windows)
}

/// The cheap question, asked before every capture: what is in front, and is
/// the caret in a password box?
#[tauri::command]
pub async fn screen_look() -> Result<Look, ScreenError> {
    // An accessibility query against a hung application hangs US too.
    crate::offload::off_thread(platform::look).await
}

/// One frame, already painted over.
///
/// `Ok(None)` means Victor declined to look - the accessibility query failed,
/// or the screen could not be read. It is not an error; it is the safe answer.
#[tauri::command]
pub async fn screen_grab() -> Result<Option<Frame>, ScreenError> {
    crate::offload::off_thread(platform::grab).await
}

#[cfg(windows)]
pub use platform::{com, focused_is_password as typing_a_password};

#[cfg(windows)]
mod platform {
    use super::{
        mark_of, never_shown, shrink, Foreground, Frame, Line, Look, ScreenError, Shown, Target,
    };
    use crate::desktop::platform as desktop;
    use redact::Rect;
    use std::mem::size_of;
    use std::sync::Mutex;
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, TRUE};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        HBITMAP, HGDIOBJ, SRCCOPY,
    };
    use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
        COINIT_MULTITHREADED,
    };
    use windows::Win32::System::Threading::GetCurrentProcessId;
    use windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation, IUIAutomationElement};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetForegroundWindow, GetGUIThreadInfo, GetSystemMetrics,
        GetWindowLongW, GetWindowThreadProcessId, IsWindowVisible, SetWindowDisplayAffinity,
        GUITHREADINFO, GWL_STYLE, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
        SM_YVIRTUALSCREEN, WDA_EXCLUDEFROMCAPTURE, WDA_NONE,
    };

    fn now_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    /// COM, once per thread. A second call on a thread that already has an
    /// apartment returns an error that is not a failure, so it is ignored.
    pub fn com() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        }
    }

    fn automation() -> Option<IUIAutomation> {
        com();
        unsafe { CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok() }
    }

    fn foreground_window() -> Option<HWND> {
        let window = unsafe { GetForegroundWindow() };
        if window.0.is_null() {
            None
        } else {
            Some(window)
        }
    }

    pub fn look() -> Result<Look, ScreenError> {
        let Some(window) = foreground_window() else {
            return Ok(Look {
                foreground: Foreground {
                    app: String::new(),
                    title: String::new(),
                },
                password: "unavailable".into(),
            });
        };

        let password = match focused_is_password() {
            Some(true) => "in-a-password-field",
            Some(false) => "clear",
            None => "unavailable",
        };

        Ok(Look {
            foreground: Foreground {
                app: desktop::app_of(window),
                title: desktop::title_of(window),
            },
            password: password.into(),
        })
    }

    /// The answer for a plain Windows text box, or `None` for anything else.
    ///
    /// Only a class that is known to use the password style is trusted. A
    /// browser's window would say "no" to this about every page it shows.
    fn classic_box_is_password() -> Option<bool> {
        const ES_PASSWORD: u32 = 0x0020;
        unsafe {
            let mut info = GUITHREADINFO {
                cbSize: size_of::<GUITHREADINFO>() as u32,
                ..Default::default()
            };
            let thread = GetWindowThreadProcessId(foreground_window()?, None);
            GetGUIThreadInfo(thread, &mut info).ok()?;
            if info.hwndFocus.0.is_null() {
                return None;
            }
            let mut class = [0u16; 64];
            let length = GetClassNameW(info.hwndFocus, &mut class).max(0) as usize;
            let class = String::from_utf16_lossy(&class[..length]).to_lowercase();
            if class != "edit" && !class.starts_with("richedit") {
                return None;
            }
            Some(GetWindowLongW(info.hwndFocus, GWL_STYLE) as u32 & ES_PASSWORD != 0)
        }
    }

    /// Is the caret in a password box? `None` means the question could not be
    /// answered, which the caller treats as the worst case.
    pub fn focused_is_password() -> Option<bool> {
        // A classic Windows text box says so itself, and says it even where
        // the accessibility tree cannot be asked.
        if let Some(answer) = classic_box_is_password() {
            return Some(answer);
        }
        let automation = automation()?;
        let focused: IUIAutomationElement = unsafe { automation.GetFocusedElement() }.ok()?;
        let is_password = unsafe { focused.CurrentIsPassword() }.ok()?;
        Some(is_password.as_bool())
    }

    /// The whole desktop, as BGRA, with its origin in virtual-screen pixels.
    struct Shot {
        pixels: Vec<u8>,
        width: i32,
        height: i32,
        stride: usize,
        origin_x: i32,
        origin_y: i32,
    }

    /// Copy part of the screen, or one window whether or not it is covered.
    fn capture(area: Rect, of: Option<HWND>) -> Option<Shot> {
        unsafe {
            let (width, height) = (area.right - area.left, area.bottom - area.top);
            if width <= 0 || height <= 0 {
                return None;
            }

            let screen = GetDC(None);
            if screen.is_invalid() {
                return None;
            }
            let memory = CreateCompatibleDC(screen);
            if memory.is_invalid() {
                ReleaseDC(None, screen);
                return None;
            }
            let bitmap: HBITMAP = CreateCompatibleBitmap(screen, width, height);
            if bitmap.is_invalid() {
                let _ = DeleteDC(memory);
                ReleaseDC(None, screen);
                return None;
            }
            let previous = SelectObject(memory, HGDIOBJ(bitmap.0));

            // PW_RENDERFULLCONTENT: without it a browser draws itself black.
            let copied = match of {
                Some(window) => PrintWindow(window, memory, PRINT_WINDOW_FLAGS(2)).as_bool(),
                None => BitBlt(
                    memory, 0, 0, width, height, screen, area.left, area.top, SRCCOPY,
                )
                .is_ok(),
            };

            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width,
                    // Negative, so the rows come back top-down and the
                    // arithmetic in `redact` matches what is on screen rather
                    // than being flipped.
                    biHeight: -height,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };

            let stride = (width as usize) * 4;
            let mut pixels = vec![0u8; stride * height as usize];
            let read = GetDIBits(
                memory,
                bitmap,
                0,
                height as u32,
                Some(pixels.as_mut_ptr() as *mut _),
                &mut info,
                DIB_RGB_COLORS,
            );

            SelectObject(memory, previous);
            let _ = DeleteObject(HGDIOBJ(bitmap.0));
            let _ = DeleteDC(memory);
            ReleaseDC(None, screen);

            if !copied || read == 0 {
                return None;
            }

            Some(Shot {
                pixels,
                width,
                height,
                stride,
                origin_x: area.left,
                origin_y: area.top,
            })
        }
    }

    fn whole_desktop() -> Rect {
        unsafe {
            let (left, top) =
                (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN));
            Rect::new(
                left,
                top,
                left + GetSystemMetrics(SM_CXVIRTUALSCREEN),
                top + GetSystemMetrics(SM_CYVIRTUALSCREEN),
            )
        }
    }

    /// The part of the screen a target means, and the window if it is one.
    fn area_of(of: &Target) -> Result<(Rect, Option<HWND>), String> {
        match of.kind.as_str() {
            "all" => Ok((whole_desktop(), None)),
            "monitor" => desktop::monitors()
                .into_iter()
                .find(|monitor| monitor.number == of.monitor)
                .map(|m| (Rect::new(m.x, m.y, m.x + m.width, m.y + m.height), None))
                .ok_or_else(|| format!("There is no monitor {}.", of.monitor)),
            "window" => {
                let window = desktop::resolve(of.window)?;
                let seen = desktop::read(window, &[]).ok_or("That window cannot be measured.")?;
                if seen.state == "minimised" {
                    return Err("That window is minimised, so there is nothing to see.".into());
                }
                Ok((
                    Rect::new(seen.x, seen.y, seen.x + seen.width, seen.y + seen.height),
                    Some(window),
                ))
            }
            "region" => Ok((
                Rect::new(of.x, of.y, of.x + of.width.max(1), of.y + of.height.max(1)),
                None,
            )),
            other => Err(format!("There is no way to look at \"{other}\".")),
        }
    }

    fn overlap(a: &Rect, b: &Rect) -> bool {
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    }

    /// What was found in a window, and when. Asking every window on every
    /// frame of a live view would be most of the work of showing it.
    static ASKED: Mutex<Vec<(i64, String, Instant, Vec<Rect>)>> = Mutex::new(Vec::new());
    const FRESH: Duration = Duration::from_secs(3);

    /// Everything that must be covered, in screen pixels.
    fn secrets(area: &Rect, only: Option<HWND>, hide: &[String]) -> Vec<Rect> {
        let mut cover = Vec::new();
        for (index, seen) in desktop::windows().into_iter().enumerate() {
            let whole = Rect::new(seen.x, seen.y, seen.x + seen.width, seen.y + seen.height);
            if seen.state == "minimised"
                || !overlap(&whole, area)
                || only.is_some_and(|window| window.0 as i64 != seen.id)
            {
                continue;
            }
            // No name is an application Windows will not identify.
            if seen.app.is_empty() || never_shown(&seen.app, hide) {
                cover.push(whole);
                continue;
            }
            let kept = {
                let mut asked = ASKED.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                asked.retain(|(_, _, when, _)| when.elapsed() < FRESH);
                asked
                    .iter()
                    // The one in use is asked every time. It is where a
                    // password box is about to appear.
                    .find(|(id, title, _, _)| index > 0 && *id == seen.id && *title == seen.title)
                    .map(|(_, _, _, boxes)| boxes.clone())
            };
            match kept.map_or_else(|| crate::sight::platform::password_boxes(seen.id), Ok) {
                Ok(boxes) => {
                    let mut asked = ASKED.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                    asked.retain(|(id, ..)| *id != seen.id);
                    asked.push((seen.id, seen.title, Instant::now(), boxes.clone()));
                    cover.extend(boxes);
                }
                // Could not check is not nothing there.
                Err(_) => cover.push(whole),
            }
        }
        cover
    }

    /// The one way a picture is made: find, copy, cover. In that order, and
    /// nothing leaves here uncovered.
    fn picture(of: &Target, hide: &[String]) -> Result<(Shot, usize), String> {
        let (area, window) = area_of(of)?;
        if let Some(window) = window {
            let app = desktop::app_of(window);
            if app.is_empty() || never_shown(&app, hide) {
                return Err("That is one of the applications I never look at.".into());
            }
        }
        leave_ourselves_out();
        let cover: Vec<Rect> = secrets(&area, window, hide)
            .into_iter()
            .map(|rect| {
                Rect::new(
                    rect.left - area.left,
                    rect.top - area.top,
                    rect.right - area.left,
                    rect.bottom - area.top,
                )
            })
            .collect();
        let mut shot = capture(area, window).ok_or("Windows would not show me that.")?;
        let wanted = redact::prepare(&cover, shot.width, shot.height).len();
        let covered =
            redact::blackout(&mut shot.pixels, shot.stride, shot.width, shot.height, &cover);
        if covered < wanted {
            return Err("I could not cover everything private there, so I did not look.".into());
        }
        Ok((shot, covered))
    }

    pub fn frame(of: &Target, most: usize, seen: &str, hide: &[String]) -> Result<Shown, ScreenError> {
        let (shot, covered) = match picture(of, hide) {
            Ok(made) => made,
            Err(why) => return Ok(Shown { why, ..Default::default() }),
        };
        let (rgb, width, height) =
            shrink(&shot.pixels, shot.width as usize, shot.height as usize, most);
        let mark = mark_of(&rgb);
        let mut shown = Shown {
            changed: mark != seen,
            mark,
            width: shot.width,
            height: shot.height,
            covered,
            ..Default::default()
        };
        if shown.changed {
            let mut jpeg = Vec::new();
            jpeg_encoder::Encoder::new(&mut jpeg, 72)
                .encode(&rgb, width as u16, height as u16, jpeg_encoder::ColorType::Rgb)
                .map_err(|error| ScreenError::from(format!("That could not be drawn: {error}")))?;
            shown.image = crate::voice::encode(&jpeg);
        }
        Ok(shown)
    }

    /// Windows' own text reader, which works on this computer and sends
    /// nothing anywhere.
    pub fn text(of: &Target, hide: &[String]) -> Result<Vec<Line>, ScreenError> {
        let (shot, _) = picture(of, hide).map_err(ScreenError::from)?;
        // A thread of its own: these calls wait on answers that arrive on
        // another thread, which the kind of thread COM was given here refuses.
        std::thread::spawn(move || read_picture(&shot))
            .join()
            .map_err(|_| ScreenError::from("Reading the picture failed.".to_string()))?
            .map_err(|error| {
                ScreenError::from(format!("Windows could not read the text: {}", error.message()))
            })
    }

    fn read_picture(shot: &Shot) -> windows::core::Result<Vec<Line>> {
        use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
        use windows::Media::Ocr::OcrEngine;
        use windows::Storage::Streams::DataWriter;
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let engine = OcrEngine::TryCreateFromUserProfileLanguages()?;
        let most = OcrEngine::MaxImageDimension()? as i32;
        let mut lines = Vec::new();
        // In tiles when it is larger than the reader takes, overlapped so a
        // line on a seam is whole in one of them.
        let step = most - 64;
        let mut top = 0;
        while top < shot.height {
            let mut left = 0;
            while left < shot.width {
                let (width, height) = ((shot.width - left).min(most), (shot.height - top).min(most));
                let mut bytes = Vec::with_capacity((width * height * 4) as usize);
                for row in top..top + height {
                    let start = row as usize * shot.stride + left as usize * 4;
                    bytes.extend_from_slice(&shot.pixels[start..start + width as usize * 4]);
                }
                let writer = DataWriter::new()?;
                writer.WriteBytes(&bytes)?;
                let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
                    &writer.DetachBuffer()?,
                    BitmapPixelFormat::Bgra8,
                    width,
                    height,
                )?;
                for line in engine.RecognizeAsync(&bitmap)?.get()?.Lines()? {
                    let mut around: Option<(f32, f32, f32, f32)> = None;
                    for word in line.Words()? {
                        let at = word.BoundingRect()?;
                        let (right, bottom) = (at.X + at.Width, at.Y + at.Height);
                        around = Some(around.map_or((at.X, at.Y, right, bottom), |(l, t, r, b)| {
                            (l.min(at.X), t.min(at.Y), r.max(right), b.max(bottom))
                        }));
                    }
                    let Some((l, t, r, b)) = around else { continue };
                    let found = Line {
                        text: line.Text()?.to_string(),
                        x: l as i32 + left + shot.origin_x,
                        y: t as i32 + top + shot.origin_y,
                        width: (r - l) as i32,
                        height: (b - t) as i32,
                    };
                    let twice = lines.iter().any(|other: &Line| {
                        other.text == found.text
                            && (other.x - found.x).abs() < 8
                            && (other.y - found.y).abs() < 8
                    });
                    if !twice {
                        lines.push(found);
                    }
                }
                left += step;
            }
            top += step;
        }
        Ok(lines)
    }

    /// When Victor last looked. None while he appears in captures as usual.
    static LOOKED: Mutex<Option<Instant>> = Mutex::new(None);

    fn looked() -> std::sync::MutexGuard<'static, Option<Instant>> {
        LOOKED.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    unsafe extern "system" fn set_shown(window: HWND, state: LPARAM) -> BOOL {
        if desktop::pid_of(window) == GetCurrentProcessId() && IsWindowVisible(window).as_bool() {
            let how = if state.0 == 0 { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE };
            let _ = SetWindowDisplayAffinity(window, how);
        }
        TRUE
    }

    /// Kept up for a few seconds after each look rather than switched on and
    /// off around every one, because it is applied on the next redraw and a
    /// live view would flicker in and out of itself.
    fn leave_ourselves_out() {
        let already = looked().replace(Instant::now()).is_some();
        if already {
            return;
        }
        unsafe {
            let _ = EnumWindows(Some(set_shown), LPARAM(0));
        }
        std::thread::sleep(Duration::from_millis(60));
        std::thread::spawn(|| loop {
            std::thread::sleep(Duration::from_millis(500));
            let done = match *looked() {
                Some(when) => when.elapsed() > Duration::from_secs(4),
                None => return,
            };
            if done {
                release();
                return;
            }
        });
    }

    pub fn release() {
        if looked().take().is_some() {
            unsafe {
                let _ = EnumWindows(Some(set_shown), LPARAM(1));
            }
        }
    }

    fn to_png(shot: &Shot) -> Option<Vec<u8>> {
        // BGRA from Windows, RGBA for the encoder. Done in place into a new
        // buffer rather than by indexing twice, because this runs on every
        // frame.
        let mut rgba = Vec::with_capacity(shot.pixels.len());
        for chunk in shot.pixels.chunks_exact(4) {
            rgba.push(chunk[2]);
            rgba.push(chunk[1]);
            rgba.push(chunk[0]);
            rgba.push(255);
        }

        let mut out: Vec<u8> = Vec::new();
        {
            let mut encoder =
                png::Encoder::new(&mut out, shot.width.max(0) as u32, shot.height.max(0) as u32);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().ok()?;
            writer.write_image_data(&rgba).ok()?;
        }
        Some(out)
    }

    pub fn grab() -> Result<Option<Frame>, ScreenError> {
        let everything = Target { kind: "all".into(), ..Default::default() };
        let Ok((shot, covered)) = picture(&everything, &[]) else {
            return Ok(None);
        };
        let Some(bytes) = to_png(&shot) else {
            return Ok(None);
        };
        Ok(Some(Frame {
            png: crate::voice::encode(&bytes),
            width: shot.width,
            height: shot.height,
            // Equal by construction: `picture` refuses anything less.
            found: covered,
            painted: covered,
            at: now_ms(),
        }))
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{Foreground, Frame, Line, Look, ScreenError, Shown, Target};

    pub fn look() -> Result<Look, ScreenError> {
        Ok(Look {
            foreground: Foreground {
                app: String::new(),
                title: String::new(),
            },
            // Not "clear". Nowhere but Windows can answer this, and the
            // caller must not read silence as safety.
            password: "unavailable".into(),
        })
    }

    pub fn grab() -> Result<Option<Frame>, ScreenError> {
        Ok(None)
    }

    const ELSEWHERE: &str = "Seeing the screen is only possible on Windows.";

    pub fn frame(_: &Target, _: usize, _: &str, _: &[String]) -> Result<Shown, ScreenError> {
        Ok(Shown { why: ELSEWHERE.into(), ..Default::default() })
    }

    pub fn text(_: &Target, _: &[String]) -> Result<Vec<Line>, ScreenError> {
        Err(ScreenError::from(ELSEWHERE.to_string()))
    }

    pub fn release() {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_never_shown_list_is_the_one_in_the_policy() {
        let policy = include_str!("../../src/screen/policy.ts");
        let list = &policy[policy.find("ALWAYS_EXCLUDED").unwrap()..];
        let list = &list[..list.find("];").unwrap()];
        let there: Vec<&str> = list
            .lines()
            .filter_map(|line| line.trim().strip_prefix('\'')?.strip_suffix("',"))
            .collect();
        assert_eq!(there, NEVER_SHOWN);
    }

    #[test]
    fn what_the_person_added_counts_too() {
        assert!(never_shown("1password.exe", &[]));
        assert!(!never_shown("notepad.exe", &[]));
        assert!(never_shown("notepad.exe", &["Notepad.exe ".into()]));
    }

    #[test]
    fn a_smaller_picture_averages_and_a_small_one_is_left_alone() {
        // Two pixels, blue then red, in Windows' order.
        let pixels = [255, 0, 0, 255, 0, 0, 255, 255];
        assert_eq!(shrink(&pixels, 2, 1, 1), (vec![127, 0, 127], 1, 1));
        assert_eq!(shrink(&pixels, 2, 1, 500), (vec![0, 0, 255, 255, 0, 0], 2, 1));
        let big = vec![9u8; 1920 * 1080 * 4];
        let (rgb, width, height) = shrink(&big, 1920, 1080, 1280);
        assert_eq!((width, height, rgb.len()), (1280, 720, 1280 * 720 * 3));
        assert!(rgb.iter().all(|byte| *byte == 9));
    }

    #[test]
    fn a_mark_changes_with_the_picture() {
        assert_eq!(mark_of(&[1, 2, 3]), mark_of(&[1, 2, 3]));
        assert_ne!(mark_of(&[1, 2, 3]), mark_of(&[1, 2, 4]));
    }

    #[cfg(windows)]
    #[test]
    fn looks_at_a_real_window_and_says_when_nothing_changed() {
        use crate::desktop::platform::{activate, wait_until, windows};
        use std::process::Command;
        use std::time::Duration;
        if std::env::var("VICTOR_WINE").is_err() {
            return;
        }
        let mut about = Command::new("winver.exe").spawn().expect("winver starts");
        let pid = about.id();
        let find = || windows().into_iter().find(|window| window.pid == pid);
        assert!(wait_until(Duration::from_secs(8), || find().is_some()));
        let window = find().unwrap();
        activate(window.id).unwrap();
        std::thread::sleep(Duration::from_millis(500));

        let monitor = Target { kind: "monitor".into(), monitor: 1, ..Default::default() };
        let first = platform::frame(&monitor, 1280, "", &[]).unwrap();
        println!("covered {} why {:?} {}x{}", first.covered, first.why, first.width, first.height);
        assert!(first.changed && first.image.len() > 1000, "{}", first.why);
        if let Ok(path) = std::env::var("VICTOR_SHOT") {
            std::fs::write(path, crate::voice::decode(&first.image).unwrap()).unwrap();
        }
        let again = platform::frame(&monitor, 1280, &first.mark, &[]).unwrap();
        assert!(!again.changed && again.image.is_empty(), "an unchanged screen was sent twice");

        // The same window, now on the person's own never-look list.
        let hide = vec!["winver.exe".to_string()];
        let hidden = platform::frame(&monitor, 1280, &first.mark, &hide).unwrap();
        assert!(hidden.changed && hidden.covered > 0, "it was not covered");
        let asked = Target { kind: "window".into(), window: window.id, ..Default::default() };
        assert!(platform::frame(&asked, 800, "", &hide).unwrap().why.contains("never look"));
        println!("alone: {:?}", platform::frame(&asked, 800, "", &[]).map(|s| (s.why, s.width, s.image.len())));
        println!("ocr: {:?}", platform::text(&asked, &[]).map_err(|e| e.message));

        let nowhere = Target { kind: "monitor".into(), monitor: 9, ..Default::default() };
        assert!(platform::frame(&nowhere, 800, "", &[]).unwrap().why.contains("no monitor 9"));
        platform::release();
        let _ = about.kill();
    }
}
