//! Painting over the parts of a screen frame that must not leave the machine.
//!
//! WHY THIS IS ITS OWN CRATE. Everything else that touches the screen needs
//! Windows, and nothing that needs Windows can be run in the environment this
//! was written in - it compiles and is read back, and that is all. This crate
//! needs nothing. It is plain arithmetic over a buffer of pixels, so its tests
//! actually execute, and the one computation that decides whether a password
//! ends up in a frame is the one computation here that is genuinely tested
//! rather than merely reviewed.
//!
//! WHERE IT SITS. Before the encoder, always. A frame is captured, the
//! rectangles that must not be seen are painted out, and only then is anything
//! encoded, stored or handed to the web view. There is no path in which an
//! unpainted frame crosses that boundary, because the painting happens on the
//! raw buffer while it is still on the shell side of it.
//!
//! WHAT IT DELIBERATELY DOES NOT DO. It does not blur, pixelate or otherwise
//! reduce. Those are all reversible to some degree, and the whole point is
//! that what was there cannot be recovered from what is sent. It writes black.

/// A rectangle in pixels, right and bottom exclusive.
///
/// Signed, because the rectangles come from the operating system and an
/// off-screen window has negative coordinates. Clamping those to the frame is
/// this crate's job and not the caller's - which is the sort of thing that is
/// obvious until the day a window is half off the left edge and the padding
/// makes the left coordinate negative and a `usize` cast wraps it to four
/// billion.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Rect {
    pub fn new(left: i32, top: i32, right: i32, bottom: i32) -> Self {
        Rect {
            left,
            top,
            right,
            bottom,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.right <= self.left || self.bottom <= self.top
    }

    fn overlaps(&self, other: &Rect) -> bool {
        self.left < other.right
            && other.left < self.right
            && self.top < other.bottom
            && other.top < self.bottom
    }

    fn union(&self, other: &Rect) -> Rect {
        Rect {
            left: self.left.min(other.left),
            top: self.top.min(other.top),
            right: self.right.max(other.right),
            bottom: self.bottom.max(other.bottom),
        }
    }
}

/// How far past the reported edge of a field to paint.
///
/// Not nought. A control's reported rectangle is the control, and what is
/// actually on screen is the control plus its focus ring, its caret where it
/// overhangs, and whatever the application draws just outside it - a
/// "show password" eye sits in that margin in several browsers. A few pixels
/// of generosity costs nothing and a few pixels of meanness costs a character.
pub const PADDING: i32 = 6;

/// Grow a rectangle by the padding and clip it to the frame.
pub fn pad_and_clip(rect: Rect, width: i32, height: i32) -> Option<Rect> {
    let padded = Rect {
        left: rect.left.saturating_sub(PADDING).max(0),
        top: rect.top.saturating_sub(PADDING).max(0),
        right: rect.right.saturating_add(PADDING).min(width),
        bottom: rect.bottom.saturating_add(PADDING).min(height),
    };
    if padded.is_empty() {
        None
    } else {
        Some(padded)
    }
}

/// Pad, clip and merge a set of rectangles.
///
/// Merging matters for a reason that is not performance: two fields side by
/// side, painted separately, leave a hairline of original pixels between them
/// where the padding does not quite meet. Unioning anything that touches
/// removes that. It runs to a fixed point, because merging two rectangles can
/// make a third overlap something it did not overlap before.
pub fn prepare(rects: &[Rect], width: i32, height: i32) -> Vec<Rect> {
    let mut out: Vec<Rect> = Vec::new();
    for rect in rects {
        if let Some(ready) = pad_and_clip(*rect, width, height) {
            out.push(ready);
        }
    }

    loop {
        let mut merged = false;
        'outer: for i in 0..out.len() {
            for j in (i + 1)..out.len() {
                if out[i].overlaps(&out[j]) {
                    out[i] = out[i].union(&out[j]);
                    out.remove(j);
                    merged = true;
                    break 'outer;
                }
            }
        }
        if !merged {
            break;
        }
    }
    out
}

/// Paint rectangles black, in place, on a buffer of four-byte pixels.
///
/// `stride` is the bytes per row, which is not always `width * 4` - a Windows
/// bitmap row is padded to a four-byte boundary and a captured surface can be
/// wider than the image in it. Taking it as an argument rather than computing
/// it is the difference between painting over a password and painting a black
/// diagonal across the frame while the password stays visible.
///
/// Returns how many rectangles were painted, so a caller can refuse to send a
/// frame when the count does not match what it asked for.
pub fn blackout(pixels: &mut [u8], stride: usize, width: i32, height: i32, rects: &[Rect]) -> usize {
    let mut painted = 0usize;
    for rect in prepare(rects, width, height) {
        let left = rect.left.max(0) as usize;
        let top = rect.top.max(0) as usize;
        let right = (rect.right.max(0) as usize).min(width.max(0) as usize);
        let bottom = (rect.bottom.max(0) as usize).min(height.max(0) as usize);
        if right <= left || bottom <= top {
            continue;
        }
        let mut any = false;
        for y in top..bottom {
            let row = y * stride;
            let from = row + left * 4;
            let to = row + right * 4;
            if to > pixels.len() {
                // A buffer shorter than the geometry says is a bug upstream.
                // Painting what can be reached and reporting the rectangle as
                // unpainted lets the caller drop the frame rather than send a
                // partly covered one.
                break;
            }
            for pixel in &mut pixels[from..to] {
                *pixel = 0;
            }
            any = true;
        }
        if any && bottom.saturating_sub(top) > 0 {
            let needed = bottom - top;
            let reached = (0..needed)
                .filter(|y| (top + y) * stride + right * 4 <= pixels.len())
                .count();
            if reached == needed {
                painted += 1;
            }
        }
    }
    painted
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(width: usize, height: usize) -> Vec<u8> {
        vec![0xff; width * height * 4]
    }

    fn pixel(buf: &[u8], stride: usize, x: usize, y: usize) -> u8 {
        buf[y * stride + x * 4]
    }

    #[test]
    fn grows_a_rectangle_past_its_reported_edge() {
        let out = pad_and_clip(Rect::new(20, 20, 40, 30), 100, 100).unwrap();
        assert_eq!(out, Rect::new(14, 14, 46, 36));
    }

    #[test]
    fn clips_a_rectangle_that_runs_off_the_frame() {
        let out = pad_and_clip(Rect::new(-5, -5, 20, 20), 100, 100).unwrap();
        assert_eq!(out, Rect::new(0, 0, 26, 26));
    }

    #[test]
    fn drops_a_rectangle_entirely_off_the_frame() {
        assert!(pad_and_clip(Rect::new(-100, -100, -90, -90), 100, 100).is_none());
    }

    #[test]
    fn drops_an_inside_out_rectangle() {
        assert!(pad_and_clip(Rect::new(50, 50, 10, 10), 100, 100).is_none());
    }

    #[test]
    fn merges_two_fields_that_would_leave_a_seam() {
        // Four pixels apart: the padding of each reaches past the other.
        let out = prepare(&[Rect::new(10, 10, 40, 20), Rect::new(44, 10, 70, 20)], 200, 200);
        assert_eq!(out, vec![Rect::new(4, 4, 76, 26)]);
    }

    #[test]
    fn keeps_two_fields_that_are_far_apart_separate() {
        let out = prepare(&[Rect::new(10, 10, 40, 20), Rect::new(120, 10, 150, 20)], 200, 200);
        assert_eq!(out.len(), 2);
    }

    #[test]
    fn merges_a_chain_that_only_joins_after_the_first_merge() {
        // A and C do not touch; B touches both. One pass over the list would
        // leave two rectangles, so this runs to a fixed point.
        let out = prepare(
            &[
                Rect::new(0, 0, 20, 10),
                Rect::new(100, 0, 120, 10),
                Rect::new(18, 0, 104, 10),
            ],
            200,
            200,
        );
        assert_eq!(out, vec![Rect::new(0, 0, 126, 16)]);
    }

    #[test]
    fn paints_the_rectangle_black_and_leaves_the_rest() {
        let mut buf = frame(50, 50);
        let stride = 50 * 4;
        let painted = blackout(&mut buf, stride, 50, 50, &[Rect::new(10, 10, 20, 20)]);
        assert_eq!(painted, 1);
        assert_eq!(pixel(&buf, stride, 15, 15), 0);
        // The padding reaches six pixels out.
        assert_eq!(pixel(&buf, stride, 5, 15), 0);
        assert_eq!(pixel(&buf, stride, 3, 15), 0xff);
        assert_eq!(pixel(&buf, stride, 40, 40), 0xff);
    }

    #[test]
    fn paints_every_byte_of_the_pixel_not_only_the_first() {
        let mut buf = frame(20, 20);
        let stride = 20 * 4;
        blackout(&mut buf, stride, 20, 20, &[Rect::new(8, 8, 12, 12)]);
        let at = 10 * stride + 10 * 4;
        assert_eq!(&buf[at..at + 4], &[0, 0, 0, 0]);
    }

    #[test]
    fn respects_a_stride_wider_than_the_image() {
        // A padded row: 20 pixels of image in a 24-pixel row. Using
        // width * 4 as the stride here would walk the black diagonally
        // across the frame and leave the field visible.
        let stride = 24 * 4;
        let mut buf = vec![0xffu8; stride * 20];
        blackout(&mut buf, stride, 20, 20, &[Rect::new(8, 8, 12, 12)]);
        assert_eq!(pixel(&buf, stride, 10, 10), 0);
        // Padding reaches up to row 2, so row 1 must still be white.
        assert_eq!(pixel(&buf, stride, 10, 1), 0xff);
        // And the bytes past the image on a painted row are not touched -
        // which is what a wrong stride would trample.
        assert_eq!(buf[10 * stride + 22 * 4], 0xff);
    }

    #[test]
    fn reports_an_unpainted_rectangle_when_the_buffer_is_short() {
        let mut buf = frame(50, 10);
        let painted = blackout(&mut buf, 50 * 4, 50, 50, &[Rect::new(10, 30, 20, 40)]);
        assert_eq!(painted, 0);
    }

    #[test]
    fn paints_nothing_for_an_empty_list() {
        let mut buf = frame(10, 10);
        assert_eq!(blackout(&mut buf, 40, 10, 10, &[]), 0);
        assert!(buf.iter().all(|byte| *byte == 0xff));
    }

    #[test]
    fn covers_a_field_at_the_very_edge_of_the_screen() {
        let mut buf = frame(30, 30);
        let stride = 30 * 4;
        let painted = blackout(&mut buf, stride, 30, 30, &[Rect::new(0, 0, 10, 10)]);
        assert_eq!(painted, 1);
        assert_eq!(pixel(&buf, stride, 0, 0), 0);
        assert_eq!(pixel(&buf, stride, 15, 15), 0);
    }
}
