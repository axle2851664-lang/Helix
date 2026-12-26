import { useCallback, useEffect, useRef, useState } from 'react';

import {
  dockMenu,
  dragDock,
  hideDock,
  rememberDock,
  summonVoice,
  type DockSide,
  type DockVoice,
} from '../../platform/dock.js';
import { Core } from '../hero/Core.js';
import { DockMenu } from './DockMenu.js';

/**
 * Victor at the edge of the screen, after his window is closed.
 *
 * The whole window is this component: no chrome, no background, no text.
 * It renders in a transparent always-on-top window that the shell docks to
 * the right edge, and clicking it brings the main window back.
 *
 * WHAT IT DELIBERATELY IS NOT.
 *
 * It is not a second Victor. There is no composer here, no conversation and
 * no model: a window floating over everything else with a text box in it is
 * a thing that catches keystrokes meant for whatever is underneath.
 *
 * It is also no longer a doorway. Pressing it used to open the main window,
 * which is the one thing it was asked not to do: the point of a sphere on
 * the edge of the screen is that Victor is there without a window being
 * there. A press calls him, another hangs up, and nothing moves. The window
 * opens when Victor is asked out loud to open it, and from the right-click
 * menu, and from the tray - three deliberate ways, none of them a press.
 *
 * The talking happens in the main window, hidden or not: that is where the
 * kernel, the voice pipeline and the conversation live, and it goes on
 * running while hidden. This window sends a nudge and is told what came of
 * it. Running any of it here would be a second Victor whose state could
 * disagree with the first.
 *
 * It does not animate at rest. The sphere here is `idle` and the dock is
 * on screen all day, so a state that churns is a few percent of a CPU
 * forever, in a window nobody is looking at. `Core` already slows right
 * down when idle; what it is never given here is a reason not to.
 *
 * It does have a menu, on the right button, which is the one thing here
 * that is not just a doorway: it is how Victor is told to take himself off
 * the sidebar. The menu needs more room than the sphere's window has, so
 * opening it grows the window leftward and closing it gives the space back.
 *
 * It does not show what Victor is doing. That would need the whole kernel
 * running in a second webview - two of everything, two sets of listeners,
 * two models probed - and the second would be a copy whose state could
 * drift from the first. A dock that is sometimes wrong about Victor is
 * worse than one that says nothing.
 */
/**
 * How long after opening the menu a reported pointer-leave is ignored.
 *
 * Long enough to cover the window resize that opening the menu causes, and
 * short enough that it is over before anyone could have moved the mouse
 * away on purpose.
 */
const MENU_SETTLE_MS = 400;

/**
 * How far the pointer travels before a press becomes a drag.
 *
 * Small enough that moving the sphere feels immediate, and large enough
 * that the shake in an ordinary click does not throw the window across the
 * desk instead of starting the microphone.
 */
const DRAG_THRESHOLD_PX = 5;

/**
 * How long the window must sit still before where it is gets written down.
 *
 * The move event fires continuously while the window is being dragged, and
 * the position is only interesting once it has stopped.
 */
const SETTLED_MS = 450;

export function Dock() {
  const [reduceMotion, setReduceMotion] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [voice, setVoice] = useState<DockVoice>({ listening: false, speaking: false, live: false, asking: false });
  const [trouble, setTrouble] = useState<string | null>(null);
  const [side, setSide] = useState<DockSide>('left');

  /** Where the pointer went down, and whether it has since become a drag. */
  const pressedAt = useRef<{ x: number; y: number } | null>(null);
  const wasDragged = useRef(false);

  /**
   * A message needs room, and this window is sized to the sphere.
   *
   * So it borrows the same widening the menu uses - it is the same request,
   * "I need more than 132px" - and gives it back when the message goes. The
   * message clears itself, because nobody can dismiss a thing in a window
   * that never takes focus.
   */
  useEffect(() => {
    if (trouble === null) return;
    void dockMenu(true).then(setSide);
    const timer = window.setTimeout(() => setTrouble(null), 6000);
    return () => {
      window.clearTimeout(timer);
      void dockMenu(false);
    };
  }, [trouble]);

  /**
   * What the main window says the microphone is doing.
   *
   * Reported, never guessed. The dock cannot see the voice pipeline, and a
   * sphere that animated on a press rather than on the microphone would
   * claim Victor was listening on a machine where the microphone had been
   * refused - which is the kind of lie that takes an hour to catch.
   */
  useEffect(() => {
    let stop: (() => void) | undefined;
    let live = true;

    void (async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const stops = [
          await listen<DockVoice>('dock:voice', (event) => setVoice(event.payload)),
          // What he could not say aloud, with nowhere else to read it.
          await listen<string>('dock:say', (event) => setTrouble(event.payload)),
        ];
        const unlisten = () => stops.forEach((off) => off());
        if (live) stop = unlisten;
        else unlisten();
      } catch {
        // No shell: this is the dock rendered in a browser, where there is
        // no main window to report anything. The sphere simply sits still.
      }
    })();

    return () => {
      live = false;
      stop?.();
    };
  }, []);

  /**
   * Opening and closing the menu is also a window resize, so it goes
   * through here rather than through `setMenuOpen` at each call site. A
   * state change that forgot the resize would draw the menu into a 132px
   * window and clip it to the sphere.
   */
  const setMenu = useCallback((open: boolean) => {
    if (open) {
      // Room first, menu second. Drawing it and resizing afterwards meant
      // the menu's visibility depended on a resize still in flight, and for
      // the moment before it landed the menu was being painted into a 132px
      // window and clipped away to nothing.
      void dockMenu(true).then((grew) => {
        setSide(grew);
        setMenuOpen(true);
      });
      return;
    }
    // On the way out, the other order: take the menu away before the window
    // shrinks, so nothing is mid-paint in a window that no longer fits it.
    setMenuOpen(false);
    void dockMenu(false);
  }, []);

  // The window has no settings of its own - it is not the application - so
  // this reads the system preference directly.
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduceMotion(query.matches);

    const listen = (event: MediaQueryListEvent) => setReduceMotion(event.matches);
    query.addEventListener('change', listen);
    return () => query.removeEventListener('change', listen);
  }, []);


  /**
   * Moving the sphere, and remembering where it was put.
   *
   * The drag is handed to the operating system the moment the pointer has
   * travelled far enough, because a window cannot follow the pointer from
   * inside its own webview - and once it is handed over, this window stops
   * seeing events until the button comes up.
   *
   * So where it ended up is read back from the window rather than tracked
   * here, after it has been still for a moment. The move event fires all
   * the way through a drag and the only position worth keeping is the last
   * one.
   */
  useEffect(() => {
    let stop: (() => void) | undefined;
    let live = true;
    let timer: number | undefined;

    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const unlisten = await getCurrentWindow().onMoved(() => {
          if (timer !== undefined) window.clearTimeout(timer);
          timer = window.setTimeout(() => void rememberDock(), SETTLED_MS);
        });
        if (live) stop = unlisten;
        else unlisten();
      } catch {
        // No shell. Nothing can move this window, so nothing to remember.
      }
    })();

    return () => {
      live = false;
      if (timer !== undefined) window.clearTimeout(timer);
      stop?.();
    };
  }, []);

  /**
   * Escape puts the dock away.
   *
   * The tray is how it comes back, and the tray is why hiding it is safe at
   * all: without one, a hidden dock and a hidden window would leave Victor
   * running with nothing to click.
   */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // With the menu open, Escape is the menu's. Hiding the dock out from
      // under an open menu would leave the window resized and gone.
      if (menuOpen) setMenu(false);
      else void hideDock();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen, setMenu]);

  /**
   * The pointer leaving puts the menu away.
   *
   * This window is never focused - that is deliberate, so Victor does not
   * steal the caret from whatever you are typing in - which means there is
   * no blur to listen for when you go and click something else. Without
   * this, a menu left open would hold the window at its larger size over
   * your desktop indefinitely, and the empty part of it takes clicks.
   *
   * THE GRACE PERIOD IS NOT A NICETY. Opening the menu resizes the window
   * underneath the cursor, and a webview whose window is resized and moved
   * out from under the pointer reports that the pointer left. Without the
   * grace the menu closed itself on the very resize that opened it: the
   * window grew and shrank again in one frame, which from the outside is a
   * right-click that does nothing at all.
   *
   * `blur` used to be in here too and has been taken out. A window that is
   * never focused cannot reliably tell you it has lost focus, and what it
   * did instead was fire during that same resize.
   */
  useEffect(() => {
    if (!menuOpen) return;
    const openedAt = Date.now();

    const onLeave = () => {
      if (Date.now() - openedAt < MENU_SETTLE_MS) return;
      setMenu(false);
    };

    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => document.documentElement.removeEventListener('pointerleave', onLeave);
  }, [menuOpen, setMenu]);

  return (
    <div
      // The widened layout serves both: a menu and a message are the same
      // request for more than 132px, and the sphere keeps its column either
      // way so it does not jump.
      className={`hx-edge${menuOpen || trouble !== null ? ' hx-edge--menu' : ''}${
        (menuOpen || trouble !== null) && side === 'right' ? ' hx-edge--right' : ''
      }`}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu(!menuOpen);
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        pressedAt.current = { x: event.screenX, y: event.screenY };
        wasDragged.current = false;
      }}
      onPointerMove={(event) => {
        const start = pressedAt.current;
        if (start === null) return;
        const travelled = Math.hypot(event.screenX - start.x, event.screenY - start.y);
        if (travelled < DRAG_THRESHOLD_PX) return;

        // Past the threshold this is a move, not a press. Handing it over
        // ends our view of the pointer, so the flag has to be set first:
        // there will be no pointerup here to set it afterwards.
        pressedAt.current = null;
        wasDragged.current = true;
        if (menuOpen) setMenu(false);
        void dragDock();
      }}
      onPointerUp={() => {
        pressedAt.current = null;
      }}
    >
      {menuOpen ? <DockMenu onClose={() => setMenu(false)} onTrouble={setTrouble} /> : null}
      {/* Said, not swallowed. A press that reached nothing must not look
          like a press that worked. */}
      {trouble !== null && !menuOpen && <p className="hx-edge__trouble">{trouble}</p>}
      <Core
        level={voice.listening || voice.speaking ? 1 : 0}
        reduceMotion={reduceMotion}
        onActivate={() => {
          // Dragging the sphere across the screen is not a request to start
          // talking. The flag is cleared here rather than on the way out of
          // the drag, because the drag ends outside this window.
          if (wasDragged.current) {
            wasDragged.current = false;
            return;
          }
          // A left click on the sphere while the menu is open means "not
          // that" rather than "start talking as well".
          if (menuOpen) {
            setMenu(false);
            return;
          }
          void summonVoice().then(setTrouble);
        }}
        label={voice.live ? 'Hang up' : 'Call Victor'}
        state={voice.listening ? 'listening' : voice.speaking ? 'speaking' : voice.asking ? 'awaiting' : voice.live ? 'thinking' : 'idle'}
        size={112}
      />
    </div>
  );
}
