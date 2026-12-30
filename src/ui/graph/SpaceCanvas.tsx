import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { frame, HALF, lens, seen, type Body, type Camera, type Space } from '../../galaxy/space.js';
import { Deep } from './deep.js';
import type { GalaxyCanvasProps, GalaxyView } from './GalaxyCanvas.js';
import { placeLabels, truncateLabel, type LabelCandidate } from './labels.js';
import { keepDrawing } from '../graphics/keepDrawing.js';
import { rgba } from './sky.js';

export interface SpaceCanvasProps extends Omit<GalaxyCanvasProps, 'arrangement'> {
  readonly space: Space;
  /** The graphics card would not. The flat one is shown instead. */
  readonly onFail: (why: string) => void;
}

const FONT = 'Inter, system-ui, sans-serif';
/** How it is first seen: from the front, and a good way above the disc. */
const FACING = { yaw: 0, pitch: 0.86 };
/** Left alone for this long, it begins to turn. */
const ALONE_MS = 5_000;
const TURN = 0.022;

/**
 * The galaxy, to go about in. Drag to turn it, wheel to come closer, right
 * button to slide it, double-click to go to something.
 *
 * Two layers. The card paints the sky and the stars. Names and rings are on a
 * second, since a card cannot write.
 */
export const SpaceCanvas = forwardRef<GalaxyView, SpaceCanvasProps>(function SpaceCanvas(props, ref) {
  const inkRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const deep = useRef<Deep | null>(null);

  const camera = useRef<Camera>({ target: { x: 0, y: 0, z: 0 }, away: 4_000, ...FACING });
  const goal = useRef<Camera>(camera.current);
  const size = useRef({ width: 0, height: 0 });
  const hover = useRef<string | null>(null);
  const drag = useRef<{ x: number; y: number; slide: boolean; moved: boolean } | null>(null);
  const theirs = useRef(false);
  const touched = useRef(-Infinity);
  const lively = useRef(0);
  const changed = useRef({ space: true, dark: true });
  const wake = () => {
    lively.current = performance.now();
  };
  const touch = () => {
    touched.current = performance.now();
    wake();
  };

  const focal = () => size.current.height / 2 / HALF;
  const whole = (): Camera => {
    const { width, height } = size.current;
    const { space, inset } = latest.current;
    const rounds = [{ x: 0, y: 0, z: 0, reach: 150 }, ...space.families.filter((one) => one.depth === 1).map((one) => ({ ...one.middle, reach: one.reach }))];
    return frame(rounds, Math.max(200, width - inset - 40), Math.max(200, height - 190), focal(), FACING.yaw, FACING.pitch);
  };
  const closer = (by: number) => {
    goal.current = { ...goal.current, away: Math.min(latest.current.space.reach * 5 + 600, Math.max(26, goal.current.away / by)) };
    theirs.current = true;
    touch();
  };

  useImperativeHandle(ref, () => ({
    fit: () => {
      theirs.current = false;
      const next = whole();
      // The short way round, however often it has been turned.
      const turns = Math.round((camera.current.yaw - next.yaw) / (Math.PI * 2)) * Math.PI * 2;
      goal.current = { ...next, yaw: next.yaw + turns };
      touch();
    },
    zoom: closer,
    fly: (id) => {
      const one = latest.current.space.at.get(id);
      if (one === undefined) return;
      const { width, height } = size.current;
      const least = Math.min(width - latest.current.inset - 20, height - 170) / 2;
      goal.current = one.reach > 0
        ? { ...goal.current, target: one.middle, away: Math.max(one.reach * 1.25, (one.reach * focal()) / (least * 0.92)) }
        : { ...goal.current, target: { x: one.x, y: one.y, z: one.z }, away: (one.r * focal()) / 27 };
      theirs.current = true;
      touch();
    },
  }));

  useEffect(() => {
    changed.current = { space: true, dark: true };
    if (!theirs.current && size.current.width > 0) goal.current = { ...whole(), yaw: goal.current.yaw };
    wake();
  }, [props.space, props.icons, props.inset]);
  useEffect(() => {
    changed.current.dark = true;
    wake();
  }, [props.lit, props.selected, props.still]);

  useEffect(() => {
    const ink = inkRef.current;
    const on = ink?.getContext('2d');
    if (!ink || !on) return;
    let sky: HTMLCanvasElement | null = null;

    let request = 0;
    let before = 0;
    let first = true;
    /** Fewer dots to a card that cannot keep up, and then no gas. */
    let ease = 0;
    let slow = 0;
    const dots = () => [Math.min(2, window.devicePixelRatio || 1), 1, 0.8, 0.65][ease] ?? 0.65;
    const measure = () => {
      size.current = { width: ink.clientWidth, height: ink.clientHeight };
      const { width, height } = size.current;
      if (sky !== null) {
        sky.width = Math.round(width * dots());
        sky.height = Math.round(height * dots());
      }
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      ink.width = Math.round(width * sharp);
      ink.height = Math.round(height * sharp);
      if (width === 0) return;
      if (!theirs.current || first) goal.current = { ...whole(), yaw: first ? FACING.yaw : goal.current.yaw };
      if (first) {
        first = false;
        // It is come upon from further off and lower down, once.
        camera.current = latest.current.still ? goal.current : { ...goal.current, away: goal.current.away * 2.1, yaw: goal.current.yaw - 0.9, pitch: 0.35 };
      }
      wake();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(ink);
    measure();
    const stop = keepDrawing<Deep>({
      canvas: () => { const made = document.createElement('canvas'); made.className = 'hx-galaxy__canvas'; made.setAttribute('aria-hidden', 'true'); ink.before(made); return made; },
      make: (canvas, light) => new Deep(canvas, light),
      ready: (made, canvas, light) => {
        deep.current = made;
        sky = canvas;
        if (light) ease = Math.max(ease, 2);
        changed.current = { space: true, dark: true };
        measure();
        wake();
      },
      gone: () => { deep.current = null; sky = null; },
      failed: (why) => latest.current.onFail(why),
    });

    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const { space, selected, lit, still, icons, inset } = latest.current;
      const { width, height } = size.current;
      if (width === 0 || deep.current === null) return;
      const alone = !still && drag.current === null && selected.size === 0 && lit === null && hover.current === null && now - touched.current > ALONE_MS;
      const [is, to] = [camera.current, goal.current];
      const moving = Math.abs(to.away / is.away - 1) > 0.001 || Math.abs(to.yaw - is.yaw) > 0.0004 || Math.abs(to.pitch - is.pitch) > 0.0004 || Math.hypot(to.target.x - is.target.x, to.target.y - is.target.y, to.target.z - is.target.z) > is.away * 0.0006;
      const busy = moving || now - lively.current < 400;
      // Half as often while it only twinkles and turns, and not at all if still.
      if (!busy && (still || now - before < 30)) return;
      const passed = Math.min(80, now - before);
      // Only while it is moving, when every frame is wanted, is slow slow.
      if (busy && now - before < 400) {
        slow = slow * 0.93 + (now - before) * 0.07;
        if (slow > 27 && ease < 3) {
          ease += 1;
          slow = 16;
          measure();
        }
      }
      before = now;

      if (alone) goal.current = { ...goal.current, yaw: goal.current.yaw + (TURN * passed) / 1000 };
      const by = still ? 1 : 1 - Math.exp(-passed / 130);
      const mix = (a: number, b: number) => a + (b - a) * by;
      const wants = goal.current;
      camera.current = {
        target: { x: mix(is.target.x, wants.target.x), y: mix(is.target.y, wants.target.y), z: mix(is.target.z, wants.target.z) },
        away: is.away * (wants.away / is.away) ** by, yaw: mix(is.yaw, wants.yaw), pitch: mix(is.pitch, wants.pitch),
      };
      if (changed.current.space) deep.current.load(space, icons);
      if (changed.current.dark) deep.current.darken(space, (one) => lit !== null && !lit.has(one.star.id) && !selected.has(one.star.id));
      changed.current = { space: false, dark: false };

      const through = lens(camera.current);
      const shift = inset / 2;
      const time = still ? 0 : (now / 1000) % 3_600;
      deep.current.paint({ camera: camera.current, through, width, height, shift, ratio: dots(), time, quiet: lit !== null, plain: ease === 3 });

      /* ---- rings and names ---- */
      const sharp = ink.width / width;
      on.setTransform(sharp, 0, 0, sharp, 0, 0);
      on.clearRect(0, 0, width, height);
      const f = focal();
      const [mx, my] = [width / 2 + shift, height / 2];
      const spot = (at: { x: number; y: number; z: number }) => {
        const got = seen(at, through, f);
        return got === null ? null : { x: mx + got.x, y: my + got.y, scale: got.scale };
      };
      const hovered = hover.current === null ? undefined : space.at.get(hover.current);

      // From what is looked at, back to Victor.
      on.lineCap = 'round';
      for (const id of new Set([...(hovered === undefined ? [] : [hovered.star.id]), ...selected])) {
        let one = space.at.get(id);
        while (one !== undefined && one.star.parent !== null) {
          const parent = space.at.get(one.star.parent);
          const [a, b] = [spot(one), parent === undefined ? null : spot(parent)];
          if (a !== null && b !== null) {
            const shade = on.createLinearGradient(b.x, b.y, a.x, a.y);
            shade.addColorStop(0, 'rgba(255,77,102,0.75)');
            shade.addColorStop(1, 'rgba(255,255,255,0.9)');
            on.strokeStyle = shade;
            on.lineWidth = 1.6;
            on.beginPath();
            on.moveTo(b.x, b.y);
            on.lineTo(a.x, a.y);
            on.stroke();
          }
          one = parent;
        }
      }

      const names: Array<LabelCandidate & { family: boolean; font: string }> = [];
      const name = (one: Body, title: string, font: string, x: number, y: number, radius: number, priority: number) => {
        on.font = font;
        names.push({ id: one.star.id, text: title, x, y, radius, width: on.measureText(title).width, priority, family: one.reach > 0, font });
      };
      for (const one of space.bodies) {
        const picked = selected.has(one.star.id);
        const found = lit?.has(one.star.id) === true;
        const under = hovered === one;
        if (one.depth === 0) {
          const at = spot(one);
          if (at === null) continue;
          const r = one.r * at.scale * 0.72;
          on.strokeStyle = '#fff';
          on.lineWidth = Math.max(1.4, r * 0.2);
          on.lineJoin = 'round';
          on.beginPath();
          on.moveTo(at.x - r * 0.5, at.y - r * 0.42);
          on.lineTo(at.x, at.y + r * 0.5);
          on.lineTo(at.x + r * 0.5, at.y - r * 0.42);
          on.stroke();
          continue;
        }
        const family = one.reach > 0;
        if (!picked && !found && !under && !family && one.r * f < 12 * 4) continue;
        const at = spot(one);
        if (at === null) continue;
        const r = one.r * at.scale;
        // Nor under the list, where it could not be read.
        if (at.x < (inset > 0 ? inset - 20 : -80) || at.x > width + 80 || at.y < -40 || at.y > height + 40) continue;
        if (picked || found || under) {
          on.globalAlpha = 1;
          on.strokeStyle = picked ? '#ffffff' : '#ff4d66';
          on.lineWidth = picked ? 2.2 : 1.8;
          on.beginPath();
          on.arc(at.x, at.y, Math.max(7, r * 1.35) + (found && !picked ? 1.5 * Math.sin(time * 4) : 0), 0, Math.PI * 2);
          on.stroke();
        }
        const dim = lit !== null && !found && !picked;
        if (dim) continue;
        const reach = one.reach * at.scale;
        if (family && one.depth === 1 && reach > 16) {
          // Over the far side of its ring, which is the top of it as it is seen.
          const flat = Math.hypot(through.ahead.x, through.ahead.y) || 1;
          const middle = spot({ x: one.middle.x + (through.ahead.x / flat) * one.reach, y: one.middle.y + (through.ahead.y / flat) * one.reach, z: one.middle.z });
          const inside = reach > height * 0.55;
          if (middle !== null) name(one, truncateLabel(one.star.title, 28), `600 ${Math.min(20, 12.5 + reach * 0.025).toFixed(1)}px ${FONT}`, inside ? at.x : middle.x, inside ? at.y : middle.y - 24 - reach * 0.12, inside ? r * 1.1 : 0, 1e6 + reach + (under ? 1e7 : 0));
        } else if (family && (reach > 26 || under || picked)) name(one, truncateLabel(one.star.title, 28), `600 12px ${FONT}`, at.x, at.y, Math.max(5, r * 1.15), 1e3 + reach + (under || picked ? 1e7 : 0));
        else if (under || picked || found || r > 12) name(one, truncateLabel(one.star.title, r > 16 ? 40 : 24), `12px ${FONT}`, at.x, at.y, picked || found || under ? Math.max(10, r * 1.35 + 3) : r * 1.1, (under || picked ? 1e7 : found ? 1e5 : 0) + r);
      }
      on.globalAlpha = 1;
      on.textBaseline = 'top';
      on.lineJoin = 'round';
      const byId = new Map(names.map((one) => [one.id, one]));
      for (const label of placeLabels(names, { viewport: { width, height }, lineHeight: 15, padding: 4, maxLabels: 110 })) {
        const one = byId.get(label.id);
        if (one === undefined) continue;
        on.font = one.font;
        on.strokeStyle = rgba('#050206', 0.9);
        on.lineWidth = 3.5;
        on.strokeText(label.text, label.x, label.y);
        on.fillStyle = one.family ? '#ffffff' : '#e9e2e5';
        on.fillText(label.text, label.x, label.y);
      }
    };
    request = requestAnimationFrame(paint);

    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const by = Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * 0.0022);
      const box = ink.getBoundingClientRect();
      // Towards what is under the pointer, and not only the middle.
      const { right, up } = lens(goal.current);
      const unit = (goal.current.away / focal()) * (1 - 1 / by);
      const [dx, dy] = [(event.clientX - box.left - size.current.width / 2 - latest.current.inset / 2) * unit, -(event.clientY - box.top - size.current.height / 2) * unit];
      const { target } = goal.current;
      goal.current = { ...goal.current, target: { x: target.x + right.x * dx + up.x * dy, y: target.y + right.y * dx + up.y * dy, z: target.z + right.z * dx + up.z * dy } };
      closer(by);
    };
    ink.addEventListener('wheel', wheel, { passive: false });
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
      ink.removeEventListener('wheel', wheel);
      stop();
      deep.current = null;
    };
  }, []);

  /** The nearest to the pointer, and of two as near, the one in front. */
  const under = (event: { clientX: number; clientY: number }): Body | null => {
    const box = inkRef.current?.getBoundingClientRect();
    if (box === undefined) return null;
    const { width, height } = size.current;
    const [px, py] = [event.clientX - box.left - width / 2 - latest.current.inset / 2, event.clientY - box.top - height / 2];
    const through = lens(camera.current);
    let best: Body | null = null;
    let least = Infinity;
    for (const one of latest.current.space.bodies) {
      const at = seen(one, through, focal());
      if (at === null) continue;
      const r = Math.max(2, one.r * at.scale);
      const away = Math.hypot(at.x - px, at.y - py) - r;
      if (away > 7) continue;
      // Anything the pointer is really on is as near as anything else it is on.
      const cost = Math.max(0, away) * 1000 + at.deep / 1000;
      if (cost < least) [best, least] = [one, cost];
    }
    return best;
  };

  return (
    <>
      <canvas
        ref={inkRef}
        className="hx-galaxy__canvas"
        aria-label="Your galaxy, in three dimensions. Everything in it is in the list as well."
        onPointerDown={(event) => {
          drag.current = { x: event.clientX, y: event.clientY, slide: event.button !== 0 || event.shiftKey, moved: false };
          event.currentTarget.setPointerCapture(event.pointerId);
          touch();
        }}
        onPointerMove={(event) => {
          const held = drag.current;
          if (held === null) {
            touch();
            const now = under(event);
            event.currentTarget.style.cursor = now === null || now.depth === 0 ? 'grab' : 'pointer';
            hover.current = now === null || now.depth === 0 ? null : now.star.id;
            return;
          }
          const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
          if (!held.moved && Math.hypot(dx, dy) < 4) return;
          drag.current = { ...held, x: event.clientX, y: event.clientY, moved: true };
          event.currentTarget.style.cursor = 'grabbing';
          const to = goal.current;
          if (held.slide) {
            const { right, up } = lens(to);
            const unit = to.away / focal();
            const [x, y] = [-dx * unit, dy * unit];
            goal.current = { ...to, target: { x: to.target.x + right.x * x + up.x * y, y: to.target.y + right.y * x + up.y * y, z: to.target.z + right.z * x + up.z * y } };
          } else {
            goal.current = { ...to, yaw: to.yaw - dx * 0.0055, pitch: Math.min(1.5, Math.max(-1.2, to.pitch + dy * 0.0045)) };
          }
          theirs.current = true;
          touch();
        }}
        onPointerUp={(event) => {
          const held = drag.current;
          drag.current = null;
          touch();
          if (held === null || held.moved || event.button !== 0) return;
          const hit = under(event);
          latest.current.onSelect(hit === null || hit.depth === 0 ? null : hit.star.id, event.ctrlKey || event.metaKey || event.shiftKey);
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onPointerLeave={() => {
          hover.current = null;
          wake();
        }}
        onDoubleClick={(event) => {
          const hit = under(event);
          if (hit !== null && hit.depth > 0) latest.current.onOpen(hit.star.id);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          // Comes with the button going down on some systems and up on others,
          // and is about something only when nothing was slid.
          if (drag.current?.moved === true) return;
          const hit = under(event);
          if (hit !== null && hit.depth > 0) latest.current.onMenu(hit.star.id, { x: event.clientX, y: event.clientY });
        }}
      />
    </>
  );
});
