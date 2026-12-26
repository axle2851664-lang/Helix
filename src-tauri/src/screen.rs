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

#[derive(Serialize)]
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
    use super::{Foreground, Frame, Look, ScreenError};
    use redact::Rect;
    use std::mem::size_of;
    use std::time::{SystemTime, UNIX_EPOCH};
    use windows::core::VARIANT;
    use windows::Win32::Foundation::{CloseHandle, HWND, MAX_PATH};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        HBITMAP, HGDIOBJ, SRCCOPY,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Accessibility::{
        CUIAutomation, IUIAutomation, IUIAutomationElement, TreeScope_Descendants,
        UIA_IsPasswordPropertyId,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetGUIThreadInfo, GetSystemMetrics, GetWindowLongW,
        GetWindowTextW, GetWindowThreadProcessId, GUITHREADINFO, GWL_STYLE,
        SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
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

    /// The executable behind a window, lowercased, with no path.
    ///
    /// The path is thrown away deliberately. A full path is more information
    /// than the decision needs, and the decision is a name match.
    fn app_of(window: HWND) -> String {
        unsafe {
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(window, Some(&mut pid));
            if pid == 0 {
                return String::new();
            }
            let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return String::new();
            };
            let mut buffer = [0u16; MAX_PATH as usize];
            let mut length = buffer.len() as u32;
            let read = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_FORMAT(0),
                windows::core::PWSTR(buffer.as_mut_ptr()),
                &mut length,
            );
            let _ = CloseHandle(handle);
            if read.is_err() || length == 0 {
                return String::new();
            }
            let path = String::from_utf16_lossy(&buffer[..length as usize]);
            path.rsplit(['\\', '/'])
                .next()
                .unwrap_or("")
                .to_lowercase()
        }
    }

    fn title_of(window: HWND) -> String {
        unsafe {
            let mut buffer = [0u16; 512];
            let length = GetWindowTextW(window, &mut buffer);
            if length <= 0 {
                return String::new();
            }
            String::from_utf16_lossy(&buffer[..length as usize])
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
                app: app_of(window),
                title: title_of(window),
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

    /// Every password box in the foreground window, in screen pixels.
    ///
    /// `None` when the tree could not be walked. Returning an empty list in
    /// that case would be the single worst bug this file could contain, so
    /// the two outcomes have different types rather than different lengths.
    fn password_boxes() -> Option<Vec<Rect>> {
        let automation = automation()?;
        let window = foreground_window()?;
        let root = unsafe { automation.ElementFromHandle(window) }.ok()?;

        let wanted = VARIANT::from(true);
        let condition =
            unsafe { automation.CreatePropertyCondition(UIA_IsPasswordPropertyId, &wanted) }
                .ok()?;
        let found = unsafe { root.FindAll(TreeScope_Descendants, &condition) }.ok()?;
        let count = unsafe { found.Length() }.ok()?;

        let mut rects: Vec<Rect> = Vec::new();
        for index in 0..count {
            let Ok(element) = (unsafe { found.GetElement(index) }) else {
                // One element that cannot be read is one box that would not be
                // painted. Refuse the whole frame rather than most of it.
                return None;
            };
            let Ok(bounds) = (unsafe { element.CurrentBoundingRectangle() }) else {
                return None;
            };
            rects.push(Rect::new(
                bounds.left,
                bounds.top,
                bounds.right,
                bounds.bottom,
            ));
        }
        Some(rects)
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

    fn capture() -> Option<Shot> {
        unsafe {
            let origin_x = GetSystemMetrics(SM_XVIRTUALSCREEN);
            let origin_y = GetSystemMetrics(SM_YVIRTUALSCREEN);
            let width = GetSystemMetrics(SM_CXVIRTUALSCREEN);
            let height = GetSystemMetrics(SM_CYVIRTUALSCREEN);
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

            let copied = BitBlt(
                memory, 0, 0, width, height, screen, origin_x, origin_y, SRCCOPY,
            )
            .is_ok();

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
                origin_x,
                origin_y,
            })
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
        // 1. Ask what must not be seen, FIRST. If this cannot be answered,
        //    nothing is captured at all - there is no frame to leak.
        let Some(boxes) = password_boxes() else {
            return Ok(None);
        };

        // 2. The pixels.
        let Some(mut shot) = capture() else {
            return Ok(None);
        };

        // 3. Screen coordinates into buffer coordinates. A second monitor to
        //    the left of the main one gives a negative virtual origin, and
        //    skipping this would paint the black in the wrong place while
        //    reporting success.
        let local: Vec<Rect> = boxes
            .iter()
            .map(|rect| {
                Rect::new(
                    rect.left - shot.origin_x,
                    rect.top - shot.origin_y,
                    rect.right - shot.origin_x,
                    rect.bottom - shot.origin_y,
                )
            })
            .collect();

        // 4. Paint, before anything is encoded.
        let painted = redact::blackout(
            &mut shot.pixels,
            shot.stride,
            shot.width,
            shot.height,
            &local,
        );

        let found = redact::prepare(&local, shot.width, shot.height).len();
        if painted < found {
            // Nothing is encoded. The counts go back so the caller can say
            // why there is no picture.
            return Ok(Some(Frame {
                png: String::new(),
                width: shot.width,
                height: shot.height,
                found,
                painted,
                at: now_ms(),
            }));
        }

        // 5. And only now.
        let Some(bytes) = to_png(&shot) else {
            return Ok(None);
        };

        Ok(Some(Frame {
            png: crate::voice::encode(&bytes),
            width: shot.width,
            height: shot.height,
            found,
            painted,
            at: now_ms(),
        }))
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{Foreground, Frame, Look, ScreenError};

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
}
