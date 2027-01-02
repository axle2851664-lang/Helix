# REQUESTED, NOT YET BUILT

Six things asked for on 21 December 2026, in the order they were asked. None
of them is started. Each entry says what was asked, what is actually possible
on Windows, and what decision is needed before any of it can be written.

Nothing here has been installed, connected, enabled or paid for.

---

## 1. Notice a video or a game, change the display settings, change them back — BUILT

> "I want Victor to be able to realize when I'm watching a video or when I'm
> playing a game, and I wanted to adjust the brightness... and when I get out
> of it, it should set the settings to back to where they were originally."

**Possible, and the most self-contained thing on this list.**

Detection does not need the screen. Windows already answers "is something
playing": `SystemMediaTransportControls` / the Global System Media Transport
Controls session reports a playing media session and its app, which covers
YouTube in a browser, Spotify, VLC and most players. Games are detectable
from the foreground window going exclusive fullscreen, plus the Xbox Game Bar
registry hints, plus a simple list of known executables. Both are cheap polls
of state Windows already keeps.

Brightness is two different problems depending on the monitor. A laptop panel
is `WmiMonitorBrightnessMethods` over WMI, which works. An external monitor
over HDMI or DisplayPort is DDC/CI, which works on most monitors and silently
fails on some. Victor has to say which it managed.

**The part to get right is restoring.** The previous value must be read and
stored *before* the first change, kept somewhere that survives a crash, and
reapplied on exit, on Victor quitting, and on Victor starting up and finding
a saved value it never restored. A brightness setter without that last case
leaves a dark monitor behind after a crash.

### What was built

The restore machinery, in full, with the preset left empty.

`src/display/brightness.ts` decides and is pure. `BrightnessMemory` keeps the
baseline in the ordinary store so it survives a crash. `BrightnessKeeper`
enforces the one invariant that matters: **the baseline reaches storage before
any display is written to**, and if that write fails no brightness is changed
at all. `ActivitySettle` holds three agreeing samples before dimming and five
before accepting that a film has ended, so a ten-second pause does not bounce
the screen. All of that is tested — 55 tests — and each rule was checked by
breaking it on purpose and watching the right test fail.

Four cases restore, through one code path: the activity ends, Victor quits,
the feature is switched off, and Victor starts up and finds a baseline from a
run that never finished.

Two rules that are easy to get wrong and are tested in both directions:

- A game starting during a film does **not** re-record the baseline. The
  original is the brightness before the *first* change, not before the second.
- A display whose brightness no longer reads as what Victor set is **left
  alone**. Somebody moved it with the keyboard or the monitor's own buttons,
  and Victor arguing with them is not a feature. This is why the record holds
  both `before` and `applied`.

`src-tauri/src/display.rs` is the hands: DDC/CI through Dxva2 for brightness,
the Global System Media Transport Controls session list for "is something
playing", and a foreground window covering its whole monitor for "a game".
Media is checked first, so a film played full screen is a film.

### What is not there, and what that costs

**Both brightness paths are now written.** DDC/CI through Dxva2 for external
monitors, and WMI in the `root\wmi` namespace for a laptop's own panel, which
usually ignores DDC/CI. Both run and their results are concatenated, so a
laptop with a monitor plugged in gets two controllable displays. Neither is
guaranteed on any given machine - a monitor can ignore DDC/CI and a machine can
have no WMI brightness class - and both failures produce an empty list rather
than an error, because one display answering and one not is ordinary.

**"Check my displays" is how you find out which you have.** One click, and it
names what answered. Worth pressing before anything else.

**There is no need to guess at a number.** Put the screen where you want it
with your own brightness keys, then press "Use this for playing" or "Use this
for games". Nobody knows what brightness they want as a number; they know it
when they see it.

**None of the Windows calls have been run.** This container compiles the shell
for Windows and cannot execute it. The Rust is compiler-checked and read back;
the deciding half — where a brightness actually gets lost — is the tested half.

**Needed from you:** the actual numbers. Both rows read "leave it alone" until
you give one, and nothing is guessed on your behalf.

---

## 2. WhatsApp, iMessage, and phone calls

> "I also want him to have access to my messages, as like WhatsApp, normal
> iMessages, and normal iCalls. And for it to be able to make like actual
> calls through the Mistral 4 brain."

**This one is mostly bad news, and the bad news is worth having early.**

**iMessage on Windows.** There is no API. Phone Link with an iPhone can show
iMessage conversations, but it does not expose them to another program, and
scraping its window is the kind of thing that breaks on every update.
Honestly: not possible from a Windows app without a Mac in the loop.

**WhatsApp.** Two routes, and they are not close to each other.
- *The official one*: the WhatsApp Business Platform. It works, it is stable,
  and it is for a business number, not a personal one. Messages to people who
  have not messaged first are limited to approved templates, and it costs per
  conversation.
- *The unofficial one*: the libraries that drive WhatsApp Web. They reach a
  personal account and they violate WhatsApp's terms. Numbers do get banned
  for it. I am not building this one without you saying, in your own words,
  that you accept losing the number.

**Phone calls.** Technically available: a telephony provider (Twilio or
similar) for the line, speech-to-text in, Mistral in the middle, ElevenLabs
out. All three are paid, per minute. Two things are not negotiable in it:
Victor says at the start of every call that it is an AI assistant calling on
your behalf, and you confirm each call before it dials. Several places
require the first by law and the second is how a bug stops being a phone bill.

**Needed from you:** which WhatsApp route, and whether the call feature is
worth three paid accounts. Nothing gets signed up for before you say so.

---

## 3. Always running, docked at the edge of the screen — BUILT

> "I want him to also be permanently on my PC even when I've exited out of his
> window. So he'll just be on the sidebar all the time."

**Built.** Closing the main window hides it instead of quitting, and a small
undecorated always-on-top window appears at the right edge of the screen with
the sphere in it. Clicking it brings Victor back. A tray icon gives Open,
Show the dock, Hide the dock and Quit.

**Starting at login is now in**, since you asked for it. One value under
`HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run` - the
per-user key, never the all-users one, so nothing needs administrator
rights and nothing touches another account. It registers Victor's own
executable path, quoted, with `--dock`, so a login start puts him at the
edge of the screen rather than throwing his window up over whatever is
being restored. There is a switch in Settings and a ticked item in the
tray, and turning it off deletes the value.

**One thing is still deliberately not there.**

It is not click-through over its empty corners. Making a transparent window
pass clicks through only where nothing is drawn needs per-pixel hit testing
that Tauri does not expose, so the window is small and tight to the edge
instead of large and mostly empty. A 132-pixel square at the right edge
swallows clicks; nothing outside it does.

**This does not conflict with "the sidebar should only be there if I ask."**
That was the navigation drawer inside the app. This is Victor's own sphere
outside it. The two are different objects and the rule for each stands.

**Not verified running.** The Rust compiles for Windows and the dock window
renders correctly in a browser, but this container cannot run a Windows
build. The close-to-hide, the tray, the window placement and every line of
the registry code are checked by the compiler and by reading, not by use.
The Settings panel renders and is styled, but only its "this build cannot
register one" branch was seen: forcing the other branch needs a convincing
fake of the whole shell, and the effort was going into scaffolding rather
than into the part that could actually be wrong.

---

## 4. Seeing the screen in real time — BUILT, OFF BY DEFAULT

> "And he will be able to see what's happening to my screen real time when
> I'm on my PC."

**Possible, and the one with the sharpest edges.**

Capture is `PrintWindow` or `Windows.Graphics.Capture`; neither needs a new
dependency beyond two feature flags on the `windows` crate already in
`Cargo.toml`. That part is easy. Everything around it is not:

- A visible indicator whenever a frame is being captured. Not a settings
  toggle somewhere - something on screen, while it is happening.
- One click and one hotkey to stop, reachable without opening Victor.
- An exclude list, on by default, with password managers and banking.
- A capture rate low enough to be affordable. Every frame sent to Mistral is
  billed. Something like one frame every few seconds while the foreground
  window changes, and nothing at all while it does not.
- Frames are not written to disk unless you turn that on.

### What was built

All six of the conditions above, and the switch is off.

`src/screen/policy.ts` is the gate. Every rule in it can only refuse, never
permit, and the first refusal wins — so adding a rule can only ever make
Victor look less. **Not being able to check counts as a refusal**: if the
password probe did not run, the answer is no. That is why there is no list of
"applications that need checking", which would be wrong the day a new browser
ships.

`ScreenWatch` runs the cheap probe first and only then captures, holds exactly
one frame in memory, and lets go of it the moment anything refuses — paused,
switched off, closed, or a bank page coming to the front. The indicator in the
header is set *after* a frame was taken, so a light that is on means Victor
looked, not that Victor was configured to. Clicking it stops him; so does
Shift and Escape, bound everywhere, always, so the stop is there when you
reach for it.

Nothing reaches the disk. Writing frames out is a separate decision with its
own switch, and that switch is off too.

### Where to check it

Settings → Seeing your screen. The panel lists what it cannot see in the same
size type as what it can.

**Needed from you:** your explicit say-so before it is turned on. It is built,
and it is off.

---

## 5. Blanking password fields before a frame leaves the machine — BUILT

> "Let Victor be able to recognize when I have to enter a password... he
> should like censor out the whole text box."

**Possible, and partly. The limits matter more than the feature.**

Windows UI Automation exposes `IsPassword` on edit controls, and browsers
publish their accessibility tree, so password boxes can be located and their
rectangles painted over **on this machine, before the frame is encoded or
sent**. Capture also stops entirely while keyboard focus is in one.

Where it does not work: an application that does not implement UI Automation
properly, a password drawn inside a canvas or a game, a remote desktop
session, a virtual machine window. For those the exclude list is the only
protection, which is why the exclude list is not optional.

### What was built

Three layers, in this order, and the order is the safety property:

1. **Capture stops entirely** while the caret is in a password box. No frame
   is taken at all.
2. **Every password box in the foreground window is painted black** before
   anything is encoded. The painting happens in the shell, on the raw pixels,
   so there is no moment at which an unpainted frame exists where the web
   view, a log or a crash dump could reach it.
3. **A frame that could not be fully covered is not encoded.** The painter
   reports how many areas it managed to cover; if that is fewer than it found,
   no picture is made and the counts come back instead so the reason can be
   shown. A frame with two of three password boxes covered is worse than no
   frame, because it looks like it worked.

The painting itself lives in `src-tauri/crates/redact` — its own crate,
because it needs no Windows and therefore its tests actually run here. Thirteen
of them, covering the padding past the reported edge of a field, merging two
fields close enough to leave a hairline between them, a row stride wider than
the image, and a field at the very edge of the screen. Each rule was checked by
breaking it on purpose and watching the right test fail.

### What it still misses

Unchanged from the paragraph above, and repeated in the settings panel itself
rather than buried here. The exclude list is the answer to those, it is on by
default, and the entries in it cannot be removed.

### The one thing to confirm on your machine

**Set a display to 150% and check that the black lands on the password box.**
The rectangles from the accessibility tree and the metrics used for the capture
have to be in the same pixels. They are, as long as the process is marked
per-monitor DPI aware, which Tauri does. If that is ever not true, the black
would land in the wrong place *while the count still reported success* — the
one failure mode here that would look like success.

### What is not verified

None of the Windows calls have been run. This container compiles the shell for
Windows and cannot execute it, so the capture, the accessibility query and the
process lookup are compiler-checked and read back, not executed. What was
genuinely run: the redaction arithmetic (13 Rust tests), the gate and the loop
(43 TypeScript tests), and the settings panel in a browser, where the exclude
list was added, reloaded and removed.

---

## 6. Following you between devices

> "Let him be able to jump through devices, my phone, the computer, the PC,
> everything, seamlessly. Like when I open my phone, he immediately just jumps
> through with a slick animation."

**Partly possible, and the part that is not is the part you described.**

An iPhone app cannot put itself on screen when the phone unlocks. iOS does not
allow it, and no amount of engineering changes that. What is actually
available, in rough order of how close each gets:

- A Lock Screen or Home Screen widget showing Victor, which is visible the
  moment the phone wakes.
- A Live Activity / Dynamic Island presence while something is running.
- The Action button or a Shortcut, which opens Victor in one press.
- A notification you tap.

In every one of those, the hand-off animation plays when the app opens, not
before. It can be good; it cannot be automatic.

Underneath, the real work is shared state: conversation and memory synced
between the PC and the phone, which means a server somewhere, which is the
hosting decision that is still open. Presence - which device is in use - is
easy once that exists.

**Needed from you:** the hosting decision, and whether an Apple developer
account is worth it for this.

---

## SWIPE, AND WHAT IT WOULD SWITCH BETWEEN

The gesture brief says "Swipe - Switch Displays". The swipe itself is built
and recognised: it fires, reliably, left and right. What it does when it
fires is say that there is nothing to switch to, because there is only one
spatial stage, and a swipe that silently did nothing would be worse than
one that says so.

Two different things it could mean, and they are not close together in
size:

- **Another stage inside Victor.** A second and third spatial workspace you
  swipe between, each with its own objects. Self-contained, a few days.
- **Your actual monitors.** Throwing a window from one screen to the other.
  That needs Victor to reach real desktop windows, which is the thing you
  asked to leave for about a year.

**Needed from you:** which of those you meant.

---

## DONE SINCE THIS WAS WRITTEN

Victor remembering your routine and your preferences, the always-on dock,
the video and game brightness preset with the restore, and live screen
awareness with the password blanking - built and switched off, waiting for
you to turn it on. Two left: messages and calls, and following you between
devices. Plus the swipe question above.

## The real desktop: to check on the real computer

Tested against a stand-in, and not yet seen working on Windows. In this order,
because later ones lean on earlier ones.

1. Tap the small sphere on the edge of the screen, with Victor's own window put
   away. That is a call. Say "what time is it", then "search for ...", then
   "open a new tab in Chrome", without tapping again. Tap to hang up. Then,
   while he is talking, right-click and choose Side chat: he should stop, and
   answer in writing from there on.
   On the same call, on loudspeakers and not headphones: ask for something long
   and let him finish, to see that he does not stop at his own voice. Then talk
   over him, then say "wait" over him, and then "go on".
   Follow-ups, typed or on a call, one after another: "search for the best
   laptop for school", "what about cheaper ones", "open the second one", "close
   it", "and for gaming?". The second and last depend on how well Mistral says a
   follow-up in full, which has only been tried with a stand-in.
   The small sphere has no title bar and no grey line round it, after each of:
   a click, a right-click and closing the menu, dragging it to the other
   monitor, and opening and closing Victor's window.
   Spatial, with a real hand and webcam: pick something up, carry it corner to
   corner and put it down; turn and stretch it with both hands; hold a fist. If a
   shape is missed, "Numbers" says which measurement missed it. Putting an open
   hand up must not bring the sidebar out: that gesture is gone.
   ElevenLabs running out, on a call. Settings, Keys says which voice on the
   computer he will use, and "Hear it" plays it. When the credits go he says the
   same reply in that one, says so once on the sphere, and tries ElevenLabs again
   about once an hour. The voice is Kokoro's George (`docs/VOICE.md`), after
   `npm run fetch:models`. How he sounds, how soon he starts on Vice's computer,
   and whether a game slows him down can only be judged there. ElevenLabs itself
   was a stand-in; the voice and Whisper were the real ones.
   The galaxy (Graph). Your real files, bookmarks and most visited sites should be
   there, with the sites' own icons, and every Google service. Delete a file you
   do not need: he asks, and it should be in the Recycle Bin. Try one on a USB
   stick, which he should refuse. Chrome and the Recycle Bin were tried in a
   stand-in Windows and with a made-up Chrome, not with a real one.
2. "What's on my screen?" with Chrome open. It should name the page and count
   the tabs. This is the first real test of `sight.rs`.
3. "Open a new tab in Chrome", "switch to my ... tab", "close this tab".
4. "Search for ... in Chrome". The search should be what was asked for, not a
   suggestion Chrome finished it with.
5. "Show me my screen". Victor should not be in the picture. Then open a
   password manager: it should be a black rectangle in the right place, on a
   screen scaled to 125% or 150% as well.
6. "Type hello into Notepad", and move the mouse while he types. He should stop
   and say why. Then the same with Ctrl+Alt+Esc.
7. "What does this error mean?" It should name the window and the model before
   sending anything.
8. Minimise, maximise, drag by the top, resize by the edges, close, and open
   again from the tray. Then close it on a second monitor, unplug that, and
   open it.
9. "Click new game" in a game's menu, or anything else that describes nothing.

10. "Choose a part of my screen", draw a box round some words, and press Read it. Then
    "explain this part". On a second monitor as well, and on one scaled to 125% or 150%:
    the box has to end up round what was inside it.
11. Earth, 3D and pictures. Maps, weather and earthquakes have only been asked of
    stand-ins, as has Mistral for designing, drawing and painting. On the Earth: scroll from
    the globe all the way down into a street and out again, in a town and in the mountains.
    It should never stop or jump, and the houses should come up by themselves. The towns
    were real ones (Paris, Tokyo, Amsterdam, Barcelona, from MapLibre's samples); the
    satellite pictures and the hills were made up, since their makers cannot be reached
    from where this was written.
12. Take It With You, after one `npm run tauri:build`. On another computer: double-click
    Start Victor, see your notes, close him, and look for anything he left behind.

13. How quickly he answers. Say "hello", then "who won the match last night", and after each
    "how long did that take?". The words should appear as they are written. If he says that
    Flash answered without having been told how hard to think, Mistral has refused to be
    told, and it thinks for as long as it likes: that is the one thing that could keep it
    slow, and it is worth knowing. See [SPEED.md](SPEED.md).

Not built: recognising a picture with no words on it, saving files from Victor's own
browser, and a Chrome extension.
