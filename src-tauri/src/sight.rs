//! What is in a window: its buttons, tabs, fields and text, by name.
//!
//! Windows keeps a description of every window for screen readers. Reading
//! that says what a thing IS - a button called Save that can be pressed -
//! where a picture only says what it looks like. So this is used first, and
//! pictures and coordinates are what is left when an application describes
//! nothing.
//!
//! ONE THREAD, AND NOBODY WAITS ON IT FOREVER. Asking a window to describe
//! itself waits on that application. A frozen one never answers, so all of it
//! happens on a thread of its own, every question has a time limit, and a
//! thread that is stuck is left behind and replaced.
//!
//! A PASSWORD IS NEVER READ. Password boxes are listed, because "there is a
//! password box here" is worth knowing, with nothing in them. Nothing here
//! can return what is typed in one, or type into one.
//!
//! AN ELEMENT IS CHECKED BEFORE IT IS USED. Between looking and pressing, a
//! page can change underneath. The thing about to be pressed must still be
//! there and still have the name it had when it was chosen.

use serde::Serialize;

use crate::computer::ComputerError;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Element {
    /// Good until the next look at the same window.
    pub id: u32,
    /// `button`, `tab`, `link`, `edit`, ... See `role_of`.
    pub role: String,
    pub name: String,
    /// What is in it, for a field. Always empty for a password box.
    pub value: String,
    pub enabled: bool,
    pub focused: bool,
    /// The current tab, the ticked box, the chosen item.
    pub selected: bool,
    pub password: bool,
    /// Part of a web page or document, rather than of the application around it.
    pub in_page: bool,
    /// Can be pressed without moving the mouse.
    pub pressable: bool,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Look {
    pub elements: Vec<Element>,
    /// There was more than is listed.
    pub more: bool,
    /// Titles of dialog boxes open over the window.
    pub dialogs: Vec<String>,
}

/// Of a page, and as many again of the application around it.
const MOST: usize = 400;
const LONGEST_TEXT: usize = 20_000;
const LONGEST_VALUE: usize = 500;

/// The control types worth telling anybody about, by Windows' numbers.
pub fn role_of(control_type: i32) -> Option<&'static str> {
    Some(match control_type {
        50000 => "button",
        50002 => "checkbox",
        50003 => "dropdown",
        50004 => "edit",
        50005 => "link",
        50006 => "image",
        50007 => "item",
        50011 => "menu item",
        50012 => "progress",
        50013 => "radio",
        50015 => "slider",
        50019 => "tab",
        50020 => "text",
        50024 => "tree item",
        50030 => "document",
        50031 => "button",
        50034 => "heading",
        50035 => "heading",
        _ => return None,
    })
}

/// Cut on a character, never through one.
pub fn shortened(text: &str, most: usize) -> String {
    text.chars().take(most).collect()
}

#[tauri::command]
pub async fn sight_look(window: i64) -> Result<Look, ComputerError> {
    crate::offload::off_thread(move || platform::look(window).map_err(ComputerError::from)).await
}

/// The text of the page or document in a window. `whole` includes what would
/// have to be scrolled to.
#[tauri::command]
pub async fn sight_text(window: i64, whole: bool) -> Result<String, ComputerError> {
    crate::offload::off_thread(move || {
        platform::read(window, whole).map_err(ComputerError::from)
    })
    .await
}

/// Press, tick or choose something by the id a look gave it.
#[tauri::command]
pub async fn sight_press(session: u64, element: u32, name: String) -> Result<bool, ComputerError> {
    crate::offload::off_thread(move || {
        platform::press(session, element, &name).map_err(ComputerError::from)
    })
    .await
}

/// Put the cursor in a field.
#[tauri::command]
pub async fn sight_focus(session: u64, element: u32, name: String) -> Result<(), ComputerError> {
    crate::offload::off_thread(move || {
        platform::focus(session, element, &name).map_err(ComputerError::from)
    })
    .await
}

/// Where to click it, for something that cannot be pressed any other way.
#[tauri::command]
pub async fn sight_point(element: u32, name: String) -> Result<crate::hands::Point, ComputerError> {
    crate::offload::off_thread(move || platform::point(element, &name).map_err(ComputerError::from))
        .await
}

#[cfg(windows)]
pub mod platform {
    use super::{role_of, shortened, Element, Look, LONGEST_TEXT, LONGEST_VALUE, MOST};
    use crate::desktop::platform::{app_of, resolve, title_of};
    use crate::hands::platform::still_mine;
    use crate::hands::Point;
    use std::collections::HashMap;
    use std::sync::mpsc::{channel, sync_channel, Sender};
    use std::sync::Mutex;
    use std::time::Duration;
    use windows::core::{Interface, VARIANT};
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, POINT, TRUE};
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Accessibility::*;
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindow, GetWindowLongW, IsWindowVisible, GWL_STYLE,
        GW_OWNER, WS_CAPTION,
    };

    struct Held {
        element: IUIAutomationElement,
        window: i64,
        name: String,
        password: bool,
    }

    /// What the thread keeps between questions. The elements are COM objects
    /// that belong to it, which is why callers get a number instead.
    struct Eyes {
        automation: IUIAutomation,
        held: HashMap<u32, Held>,
        next: u32,
    }

    type Job = Box<dyn FnOnce(&mut Eyes) + Send>;
    static EYES: Mutex<Option<Sender<Job>>> = Mutex::new(None);

    fn open_eyes() -> Sender<Job> {
        let (send, jobs) = channel::<Job>();
        std::thread::spawn(move || {
            crate::screen::com();
            let made: windows::core::Result<IUIAutomation> =
                unsafe { CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER) };
            // No automation: the thread ends, and every question is told so.
            let Ok(automation) = made else { return };
            let mut eyes = Eyes { automation, held: HashMap::new(), next: 1 };
            for job in jobs {
                job(&mut eyes);
            }
        });
        send
    }

    fn ask<T: Send + 'static>(
        limit: Duration,
        question: impl FnOnce(&mut Eyes) -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        let (reply, answer) = sync_channel(1);
        {
            let mut eyes = EYES.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            let sender = eyes.get_or_insert_with(open_eyes);
            let job: Job = Box::new(move |eyes| {
                let _ = reply.send(question(eyes));
            });
            if sender.send(job).is_err() {
                *eyes = None;
                return Err("Windows would not let me read what is in windows.".into());
            }
        }
        match answer.recv_timeout(limit) {
            Ok(result) => result,
            Err(_) => {
                // Stuck on an application that has stopped. Leave that thread
                // to it and start again with a fresh one next time.
                *EYES.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
                Err("That application is not answering.".into())
            }
        }
    }

    const PROPERTIES: &[UIA_PROPERTY_ID] = &[
        UIA_NamePropertyId,
        UIA_ControlTypePropertyId,
        UIA_BoundingRectanglePropertyId,
        UIA_IsEnabledPropertyId,
        UIA_IsPasswordPropertyId,
        UIA_HasKeyboardFocusPropertyId,
        UIA_IsInvokePatternAvailablePropertyId,
        UIA_IsTogglePatternAvailablePropertyId,
        UIA_IsSelectionItemPatternAvailablePropertyId,
        UIA_SelectionItemIsSelectedPropertyId,
        UIA_ToggleToggleStatePropertyId,
        UIA_IsOffscreenPropertyId,
    ];

    /// A yes-or-no property that may not exist on this kind of control.
    fn flag(element: &IUIAutomationElement, property: UIA_PROPERTY_ID) -> bool {
        unsafe { element.GetCachedPropertyValue(property) }
            .ok()
            .and_then(|value| bool::try_from(&value).ok())
            .unwrap_or(false)
    }

    fn ticked(element: &IUIAutomationElement) -> bool {
        unsafe { element.GetCachedPropertyValue(UIA_ToggleToggleStatePropertyId) }
            .ok()
            .and_then(|value| i32::try_from(&value).ok())
            == Some(1)
    }

    fn value_of(element: &IUIAutomationElement) -> String {
        unsafe {
            element
                .GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
                .and_then(|pattern| pattern.CurrentValue())
                .map(|text| shortened(&text.to_string(), LONGEST_VALUE))
                .unwrap_or_default()
        }
    }

    /// The list of applications never looked at, applied where the looking is.
    fn allowed(window: HWND) -> Result<(), String> {
        if crate::screen::never_shown(&app_of(window), &[]) {
            return Err("That is one of the applications I never look at.".into());
        }
        Ok(())
    }

    fn look_at(eyes: &mut Eyes, id: i64) -> Result<Look, String> {
        let window = resolve(id)?;
        allowed(window)?;
        let unreadable = |error: windows::core::Error| {
            format!("That window would not describe itself: {}", error.message())
        };
        let found = unsafe {
            let root = eyes.automation.ElementFromHandle(window).map_err(unreadable)?;
            let request = eyes.automation.CreateCacheRequest().map_err(unreadable)?;
            for property in PROPERTIES {
                let _ = request.AddProperty(*property);
            }
            let controls = eyes.automation.ControlViewCondition().map_err(unreadable)?;
            // Leaving out what is scrolled away saves carrying a whole web page
            // across. Where the two cannot be combined it is left out below.
            let wanted = eyes
                .automation
                .CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(false))
                .and_then(|on_screen| eyes.automation.CreateAndCondition(&controls, &on_screen))
                .unwrap_or(controls);
            match root.FindAllBuildCache(TreeScope_Descendants, &wanted, &request) {
                Ok(found) => Some(found),
                // "It worked, and there is nothing" comes back as an error
                // whose code is success.
                Err(error) if error.code().is_ok() => None,
                Err(error) => return Err(unreadable(error)),
            }
        };

        // The last look at this window is over; its numbers mean nothing now.
        eyes.held.retain(|_, held| held.window != id);

        let mut look = Look { dialogs: dialogs_over(window), ..Default::default() };
        let mut pages: Vec<(i32, i32, i32, i32)> = Vec::new();
        let (mut in_pages, mut around) = (0usize, 0usize);

        let Some(found) = found else { return Ok(look) };
        for index in 0..unsafe { found.Length() }.unwrap_or(0) {
            let Ok(element) = (unsafe { found.GetElement(index) }) else { continue };
            let Some(role) =
                unsafe { element.CachedControlType() }.ok().and_then(|kind| role_of(kind.0))
            else {
                continue;
            };
            let name = unsafe { element.CachedName() }
                .map(|text| shortened(text.to_string().trim(), 200))
                .unwrap_or_default();
            let area = unsafe { element.CachedBoundingRectangle() }.unwrap_or_default();
            let (width, height) = (area.right - area.left, area.bottom - area.top);
            if role == "document" {
                pages.push((area.left, area.top, area.right, area.bottom));
            }
            // A thing with no name cannot be asked for. A field can: "the box".
            if name.is_empty() && !matches!(role, "edit" | "document") {
                continue;
            }
            if width <= 0 || height <= 0 || flag(&element, UIA_IsOffscreenPropertyId) {
                continue;
            }
            let password = unsafe { element.CachedIsPassword() }.map_or(true, BOOL::as_bool);
            let id_here = eyes.next;
            eyes.next = eyes.next.wrapping_add(1).max(1);
            let in_page = role != "document"
                && pages.iter().any(|(left, top, right, bottom)| {
                    area.left >= *left
                        && area.top >= *top
                        && area.right <= *right
                        && area.bottom <= *bottom
                });
            // Counted apart. A long page would otherwise use up the list before
            // the browser's own tabs and address bar were reached.
            let count = if in_page { &mut in_pages } else { &mut around };
            if *count == MOST {
                look.more = true;
                continue;
            }
            *count += 1;
            look.elements.push(Element {
                id: id_here,
                role: role.to_string(),
                name: name.clone(),
                value: if !password && matches!(role, "edit" | "dropdown") {
                    value_of(&element)
                } else {
                    String::new()
                },
                enabled: unsafe { element.CachedIsEnabled() }.map_or(false, BOOL::as_bool),
                focused: unsafe { element.CachedHasKeyboardFocus() }.map_or(false, BOOL::as_bool),
                selected: flag(&element, UIA_SelectionItemIsSelectedPropertyId) || ticked(&element),
                password,
                in_page,
                pressable: flag(&element, UIA_IsInvokePatternAvailablePropertyId)
                    || flag(&element, UIA_IsTogglePatternAvailablePropertyId)
                    || flag(&element, UIA_IsSelectionItemPatternAvailablePropertyId),
                x: area.left,
                y: area.top,
                width,
                height,
            });
            eyes.held.insert(id_here, Held { element, window: id, name, password });
        }
        Ok(look)
    }

    /// Where the password boxes in a window are, in screen pixels.
    ///
    /// An error is "could not check", and the caller covers the whole window.
    pub fn password_boxes(id: i64) -> Result<Vec<redact::Rect>, String> {
        ask(Duration::from_secs(3), move |eyes| unsafe {
            let window = HWND(id as *mut core::ffi::c_void);
            let failed = |error: windows::core::Error| error.message();
            let root = eyes.automation.ElementFromHandle(window).map_err(failed)?;
            let wanted = eyes
                .automation
                .CreatePropertyCondition(UIA_IsPasswordPropertyId, &VARIANT::from(true))
                .map_err(failed)?;
            let found = match root.FindAll(TreeScope_Descendants, &wanted) {
                Ok(found) => found,
                Err(error) if error.code().is_ok() => return Ok(Vec::new()),
                Err(error) => return Err(failed(error)),
            };
            (0..found.Length().map_err(failed)?)
                .map(|index| {
                    let area = found
                        .GetElement(index)
                        .and_then(|element| element.CurrentBoundingRectangle())
                        .map_err(failed)?;
                    Ok(redact::Rect::new(area.left, area.top, area.right, area.bottom))
                })
                .collect()
        })
    }

    pub fn look(id: i64) -> Result<Look, String> {
        ask(Duration::from_secs(8), move |eyes| look_at(eyes, id))
    }

    struct Over {
        window: HWND,
        titles: Vec<String>,
    }

    unsafe extern "system" fn add_dialog(candidate: HWND, state: LPARAM) -> BOOL {
        let over = &mut *(state.0 as *mut Over);
        if !IsWindowVisible(candidate).as_bool()
            || GetWindow(candidate, GW_OWNER).unwrap_or_default() != over.window
        {
            return TRUE;
        }
        let mut class = [0u16; 32];
        let length = GetClassNameW(candidate, &mut class).max(0) as usize;
        let standard = String::from_utf16_lossy(&class[..length]) == "#32770";
        let titled = GetWindowLongW(candidate, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0;
        if standard || titled {
            over.titles.push(title_of(candidate));
        }
        TRUE
    }

    fn dialogs_over(window: HWND) -> Vec<String> {
        let mut over = Over { window, titles: Vec::new() };
        unsafe {
            let _ = EnumWindows(Some(add_dialog), LPARAM(&mut over as *mut Over as isize));
        }
        over.titles
    }

    fn range_text(pattern: &IUIAutomationTextPattern, whole: bool) -> windows::core::Result<String> {
        unsafe {
            if whole {
                return Ok(pattern.DocumentRange()?.GetText(LONGEST_TEXT as i32)?.to_string());
            }
            let ranges = pattern.GetVisibleRanges()?;
            let mut text = String::new();
            for index in 0..ranges.Length()? {
                text.push_str(&ranges.GetElement(index)?.GetText(LONGEST_TEXT as i32)?.to_string());
                text.push('\n');
            }
            Ok(text)
        }
    }

    pub fn read(id: i64, whole: bool) -> Result<String, String> {
        ask(Duration::from_secs(10), move |eyes| {
            let window = resolve(id)?;
            allowed(window)?;
            let failed = |error: windows::core::Error| {
                format!("That window would not give me its text: {}", error.message())
            };
            let text = unsafe {
                let root = eyes.automation.ElementFromHandle(window).map_err(failed)?;
                // The page or document first, then any field that has text.
                let kinds = [UIA_DocumentControlTypeId, UIA_EditControlTypeId];
                kinds.iter().find_map(|kind| {
                    let of_kind = eyes
                        .automation
                        .CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(kind.0))
                        .ok()?;
                    let found = root.FindAll(TreeScope_Subtree, &of_kind).ok()?;
                    (0..found.Length().ok()?.min(20)).find_map(|index| {
                        let element = found.GetElement(index).ok()?;
                        // Unable to say is treated as yes.
                        if element.CurrentIsPassword().map_or(true, BOOL::as_bool) {
                            return None;
                        }
                        let text = element
                            .GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId)
                            .and_then(|pattern| range_text(&pattern, whole))
                            .unwrap_or_default();
                        if !text.trim().is_empty() {
                            return Some(text);
                        }
                        let value = element
                            .GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
                            .and_then(|pattern| pattern.CurrentValue())
                            .map(|value| value.to_string())
                            .unwrap_or_default();
                        (!value.trim().is_empty()).then_some(value)
                    })
                })
            };
            if let Some(text) = text {
                return Ok(shortened(text.trim(), LONGEST_TEXT));
            }
            // No page and no document: the words on the window itself.
            let words: Vec<String> = look_at(eyes, id)?
                .elements
                .into_iter()
                .filter(|element| !element.password)
                .map(|element| if element.value.is_empty() { element.name } else { element.value })
                .filter(|line| !line.is_empty())
                .collect();
            Ok(shortened(&words.join("\n"), LONGEST_TEXT))
        })
    }

    #[cfg(test)]
    pub fn text_of(id: i64) -> Result<String, String> {
        read(id, true)
    }

    /// The element behind a number, if it is still the thing it was.
    fn still_there<'a>(eyes: &'a Eyes, id: u32, name: &str) -> Result<&'a Held, String> {
        let gone = || "That has changed since I looked. I need to look again.".to_string();
        let held = eyes.held.get(&id).ok_or_else(gone)?;
        if held.name != name {
            return Err(gone());
        }
        let now = unsafe { held.element.CurrentName() }.map_err(|_| gone())?.to_string();
        if shortened(now.trim(), 200) != held.name {
            return Err(gone());
        }
        resolve(held.window)?;
        Ok(held)
    }

    /// `false` when there is no way to press it but with the mouse.
    pub fn press(session: u64, id: u32, name: &str) -> Result<bool, String> {
        still_mine(session)?;
        let name = name.to_string();
        ask(Duration::from_secs(5), move |eyes| {
            let element = &still_there(eyes, id, &name)?.element;
            unsafe {
                if !element.CurrentIsEnabled().map_or(false, BOOL::as_bool) {
                    return Err(format!("\"{name}\" is greyed out."));
                }
                // Choosing before invoking: a tab offers both, and choosing is
                // what a click on one means.
                if let Ok(item) = element
                    .GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(UIA_SelectionItemPatternId)
                {
                    if item.Select().is_ok() {
                        return Ok(true);
                    }
                }
                if let Ok(button) =
                    element.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId)
                {
                    if button.Invoke().is_ok() {
                        return Ok(true);
                    }
                }
                if let Ok(tick) =
                    element.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId)
                {
                    if tick.Toggle().is_ok() {
                        return Ok(true);
                    }
                }
            }
            Ok(false)
        })
    }

    pub fn focus(session: u64, id: u32, name: &str) -> Result<(), String> {
        still_mine(session)?;
        let name = name.to_string();
        ask(Duration::from_secs(5), move |eyes| {
            let held = still_there(eyes, id, &name)?;
            if held.password {
                return Err("That is a password box. I leave those to you.".into());
            }
            let window = HWND(held.window as *mut core::ffi::c_void);
            crate::hands::may_type_into(&app_of(window), &title_of(window))?;
            unsafe { held.element.SetFocus() }
                .map_err(|error| format!("I could not put the cursor there: {}", error.message()))
        })
    }

    pub fn point(id: u32, name: &str) -> Result<Point, String> {
        let name = name.to_string();
        ask(Duration::from_secs(5), move |eyes| {
            let element = &still_there(eyes, id, &name)?.element;
            let mut at = POINT::default();
            unsafe {
                if element.GetClickablePoint(&mut at).map_or(false, BOOL::as_bool) {
                    return Ok(Point { x: at.x, y: at.y });
                }
                let area = element
                    .CurrentBoundingRectangle()
                    .map_err(|_| "I cannot tell where that is on the screen.".to_string())?;
                if area.right <= area.left || area.bottom <= area.top {
                    return Err("That is not on the screen right now.".into());
                }
                Ok(Point { x: (area.left + area.right) / 2, y: (area.top + area.bottom) / 2 })
            }
        })
    }

    // Keeps the trait in use on builds where nothing else needs it.
    const _: fn(&IUIAutomationElement) -> *mut core::ffi::c_void = |element| element.as_raw();
}

#[cfg(not(windows))]
pub mod platform {
    use super::Look;
    use crate::hands::Point;
    const ELSEWHERE: &str = "Reading windows is only possible on Windows.";

    pub fn look(_: i64) -> Result<Look, String> {
        Err(ELSEWHERE.into())
    }
    pub fn read(_: i64, _: bool) -> Result<String, String> {
        Err(ELSEWHERE.into())
    }
    pub fn press(_: u64, _: u32, _: &str) -> Result<bool, String> {
        Err(ELSEWHERE.into())
    }
    pub fn focus(_: u64, _: u32, _: &str) -> Result<(), String> {
        Err(ELSEWHERE.into())
    }
    pub fn point(_: u32, _: &str) -> Result<Point, String> {
        Err(ELSEWHERE.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_cut_between_characters() {
        assert_eq!(shortened("caf\u{e9} noir", 4), "caf\u{e9}");
        assert_eq!(shortened("ab", 10), "ab");
    }

    #[test]
    fn layout_has_no_role_and_things_people_use_do() {
        assert_eq!(role_of(50000), Some("button"));
        assert_eq!(role_of(50019), Some("tab"));
        // Panes and groups hold other things and are nothing in themselves.
        assert_eq!(role_of(50033), None);
        assert_eq!(role_of(50026), None);
    }

    #[cfg(windows)]
    #[test]
    fn describes_a_real_window() {
        use crate::desktop::platform::{wait_until, windows};
        use std::process::Command;
        use std::time::Duration;
        if std::env::var("VICTOR_WINE").is_err() {
            return;
        }
        let mut about = Command::new("winver.exe").spawn().expect("winver starts");
        let pid = about.id();
        let find = || windows().into_iter().find(|window| window.pid == pid);
        assert!(wait_until(Duration::from_secs(8), || find().is_some()));
        std::thread::sleep(Duration::from_millis(300));
        let look = platform::look(find().unwrap().id).expect("it can be asked");
        // Wine describes a window and nothing inside it, for any program, so
        // under it this proves the asking and not the answer. The rest is
        // checked on a real Windows, where a Windows version is reported.
        let wine = std::path::Path::new("Z:\\usr\\lib\\wine").exists();
        if !wine {
            assert!(look.elements.iter().any(|element| element.role == "button"));
        }
        assert!(platform::point(4_000_000, "OK").is_err(), "a number nobody gave out");
        let _ = about.kill();
    }
}
