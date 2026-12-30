import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { angle, bondLength } from '../../molecular/geometry.js';
import { LabelPlacer, type Label } from '../../molecular/labels.js';
import { elementRegistry, readable } from '../../molecular/registry.js';
import type { Skin } from '../../molecular/quantum/cloud.js';
import type { Atom, Molecule } from '../../molecular/molecule.js';
import { keepDrawing } from '../graphics/keepDrawing.js';
import { BUILDS, FOCAL, Painter, radiusOf, type Build, type Eye, type Style } from './painter.js';
import { extentOf, facing, farEnough, hitAt, seenAt, spin, STILL, times, towards, trued, type Extent, type Hit } from './turning.js';

export interface MoleculeViewHandle { fit(): void; zoom(by: number): void; turn(axis: 0 | 1 | 2, by: number): void }
/** What views side by side keep between them. Whichever is turned writes it, and the rest follow. */
export interface Together { turn: readonly number[] | null; readonly reach: number }
export interface Moving {
  readonly next: (now: number) => Float32Array | null;
  /** How wide the box is, to draw its edges and to stand back from. */
  readonly box: () => number;
  /** From this atom on it is what the rest is in. */
  readonly front: number;
  /** There is so much of it that it would hide the rest, and is drawn fainter. */
  readonly crowd: boolean;
}
export interface MoleculeViewProps {
  readonly molecule: Molecule;
  /** The same atoms on their way somewhere, painted instead without looking afresh. */
  readonly frame?: Molecule;
  /** Room is left for these as well. */
  readonly also?: readonly Atom[];
  /** Brought out, as those chosen are, and not measured. */
  readonly glow?: ReadonlySet<number>;
  /** Shared by several, so they are turned as one, and seen from as far off. */
  readonly together?: Together;
  /** Atoms that move by themselves. Asked each time it is painted for where they are now, or null if no different. */
  readonly moving?: Moving;
  /** Its electrons, round it. */
  readonly skin?: Skin | null;
  /** Laid out to be seen from the front. */
  readonly level?: boolean;
  readonly style: Style;
  /** Chosen atoms, in the order they were chosen. */
  readonly atoms: readonly number[];
  readonly bond: number | null;
  /** A part of it to bring out, or null. */
  readonly part: ReadonlySet<number> | null;
  /** What to write on it. Where is worked out here, each time it is painted. */
  readonly labels?: readonly Label[];
  /** How many there was no room for, and how many are behind something. */
  readonly onLabels?: (left: number, behind: number) => void;
  readonly measures: boolean;
  readonly spinning: boolean;
  /** The person would rather nothing moved by itself. */
  readonly still: boolean;
  /** How much of the left is under a panel. */
  readonly inset: number;
  /** And of the right. */
  readonly insetRight?: number;
  readonly onPick: (hit: Hit, also: boolean) => void;
  readonly onFail: (why: string) => void;
}
const NO_LABELS: readonly Label[] = [];
const FONT = 'Inter, system-ui, sans-serif';

/**
 * A molecule to turn about in the hand. Drag turns it, with shift it rolls, the
 * right button slides it, the wheel comes closer, and a click chooses.
 */
export const MoleculeView = forwardRef<MoleculeViewHandle, MoleculeViewProps>(function MoleculeView(props, ref) {
  const inkRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const roomFor = ({ molecule, also, together, moving, skin }: MoleculeViewProps) => { if (moving !== undefined) return { middle: [0, moving.box() * 0.05, 0] as const, reach: moving.box() * 0.68 }; const it = extentOf(also === undefined ? molecule : { ...molecule, atoms: [...molecule.atoms, ...also] }); if (skin != null) { let most = it.reach ** 2; for (let i = 0; i < skin.corners.length; i += 9) most = Math.max(most, (skin.corners[i]! - it.middle[0]) ** 2 + (skin.corners[i + 1]! - it.middle[1]) ** 2 + (skin.corners[i + 2]! - it.middle[2]) ** 2); return { ...it, reach: Math.sqrt(most) * 1.08 }; } return together === undefined ? it : { ...it, reach: Math.max(it.reach, together.reach) }; };
  const extent = useRef<Extent>(roomFor(props));
  const eye = useRef<Eye>({ turn: STILL, target: [0, 0, 0], away: 20 });
  const goal = useRef<Eye>(eye.current);
  const build = useRef<Build>(BUILDS[props.style]);
  const size = useRef({ width: 0, height: 0 });
  const hover = useRef<Hit>(null);
  const drag = useRef<{ x: number; y: number; how: 'turn' | 'roll' | 'slide'; moved: boolean } | null>(null);
  const changed = useRef({ molecule: true, marks: true });
  const skinned = useRef<{ now: Skin | null; since: number }>({ now: null, since: 0 });
  const placer = useRef(new LabelPlacer());
  const counted = useRef({ left: 0, behind: 0 });
  const liveAt = useRef<Float32Array | null>(null);
  const lively = useRef(0);
  const wake = () => { lively.current = performance.now(); };

  const fit = (fresh: boolean) => {
    const { width, height } = size.current;
    if (width === 0) return;
    const { molecule, inset, insetRight = 0 } = latest.current;
    const level = latest.current.level === true;
    const [x, y, z] = extent.current.middle;
    const away = farEnough(extent.current, width - inset - insetRight, height);
    const { together } = latest.current;
    // The first of them to be ready says which way they all face.
    if (together !== undefined && fresh) together.turn ??= facing(molecule, extent.current);
    goal.current = {
      turn: together?.turn != null ? together.turn : fresh ? (level ? spin(0, 0.22) : facing(molecule, extent.current)) : goal.current.turn,
      // Lower and further off, where an equation is written over the top.
      target: [x, level ? y + extent.current.reach * 0.17 : y, z], away: level ? away * 1.16 : away,
    };
    wake();
  };
  const closer = (by: number) => {
    goal.current = { ...goal.current, away: Math.min(extent.current.reach * 14 + 20, Math.max(2.2, goal.current.away / by)) };
    wake();
  };
  useImperativeHandle(ref, () => ({ fit: () => { if (latest.current.together !== undefined) latest.current.together.turn = null; fit(true); }, zoom: closer, turn: (axis, by) => { goal.current = { ...goal.current, turn: trued(times(spin(axis, by), goal.current.turn)) }; wake(); } }));

  useEffect(() => {
    extent.current = roomFor(props);
    changed.current = { molecule: true, marks: true };
    liveAt.current = null;
    hover.current = null;
    fit(true);
    // Come upon from a little further off, so it is seen to arrive.
    if (!latest.current.still) eye.current = { ...goal.current, away: goal.current.away * 1.7, turn: trued(times(spin(1, -0.8), goal.current.turn)) };
  }, [props.molecule]);
  useEffect(() => { changed.current.molecule = true; wake(); }, [props.frame]);
  // A colour changed in the table is changed here in the next painting.
  useEffect(() => elementRegistry.subscribe(() => { changed.current.molecule = true; wake(); }), []);
  useEffect(() => { fit(false); }, [props.insetRight]);
  const wrapped = props.skin != null;
  useEffect(() => { const reach = extent.current.reach; extent.current = roomFor(props); if (Math.abs(extent.current.reach - reach) > 0.05) fit(false); }, [wrapped]);
  useEffect(() => { changed.current.marks = true; wake(); }, [props.atoms, props.bond, props.part, props.glow, props.moving]);
  useEffect(wake, [props.skin, props.labels, props.style, props.measures, props.spinning]);

  useEffect(() => {
    const ink = inkRef.current;
    const on = ink?.getContext('2d');
    if (!ink || !on) return;
    let card: HTMLCanvasElement | null = null;
    let painter: Painter | null = null;
    let light = false;
    let request = 0;
    let before = 0;
    let first = true;
    const measure = () => {
      size.current = { width: ink.clientWidth, height: ink.clientHeight };
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      for (const [one, by] of [[card, light ? 1 : sharp], [ink, sharp]] as const) if (one !== null) { one.width = Math.round(size.current.width * by); one.height = Math.round(size.current.height * by); }
      if (first && size.current.width > 0) {
        first = false;
        fit(true);
        eye.current = latest.current.still ? goal.current : { ...goal.current, away: goal.current.away * 1.7, turn: trued(times(spin(1, -0.8), goal.current.turn)) };
      } else fit(false);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(ink);
    measure();
    const stop = keepDrawing<Painter>({
      canvas: () => { const made = document.createElement('canvas'); made.className = 'hx-galaxy__canvas'; made.setAttribute('aria-hidden', 'true'); ink.before(made); return made; },
      make: (canvas, less) => new Painter(canvas, less),
      ready: (made, canvas, less) => {
        [painter, card, light] = [made, canvas, less];
        // It is empty, whatever was in the last one.
        changed.current = { molecule: true, marks: true };
        skinned.current = { now: null, since: 0 };
        measure();
        wake();
      },
      gone: () => { painter = null; card = null; },
      failed: (why) => latest.current.onFail(why),
    });

    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const { atoms, bond, part, style, measures, spinning, still, inset, insetRight = 0 } = latest.current;
      const molecule = latest.current.frame ?? latest.current.molecule;
      const { width, height } = size.current;
      if (width === 0 || painter === null) return;
      const { together, glow, moving: living } = latest.current;
      const skin = latest.current.skin ?? null;
      const places = living?.next(now) ?? null;
      if (together?.turn != null && together.turn !== goal.current.turn) goal.current = { ...goal.current, turn: together.turn };
      const turning = spinning && !still && drag.current === null;
      const [is, to, wants] = [eye.current, goal.current, BUILDS[style]];
      const moving = Math.abs(to.away / is.away - 1) > 0.0008 || to.turn.some((one, i) => Math.abs(one - (is.turn[i] ?? 0)) > 0.0006) || to.target.some((one, i) => Math.abs(one - (is.target[i] ?? 0)) > 0.001) || wants.some((one, i) => Math.abs(one - (build.current[i] ?? 0)) > 0.0006);
      // Nothing is painted while nothing changes.
      if (skin !== skinned.current.now) { painter.wrap(skin); skinned.current = { now: skin, since: skinned.current.now === null ? now : 0 }; wake(); }
      const shown = still ? 1 : Math.min(1, (now - skinned.current.since) / 500);
      if (shown < 1) wake();
      if (places === null && !turning && !moving && !changed.current.molecule && !changed.current.marks && now - lively.current > 250) return;
      const passed = Math.min(60, now - before);
      before = now;
      if (turning) {
        goal.current = { ...goal.current, turn: trued(times(spin(1, passed * 0.00028 / (together === undefined ? 1 : 2)), goal.current.turn)) };
        if (together !== undefined) together.turn = goal.current.turn;
      }
      const by = still ? 1 : 1 - Math.exp(-passed / 95);
      const go = goal.current;
      const mix = (a: number, b: number) => a + (b - a) * by;
      eye.current = { turn: towards(is.turn, go.turn, by), away: is.away * (go.away / is.away) ** by, target: [mix(is.target[0], go.target[0]), mix(is.target[1], go.target[1]), mix(is.target[2], go.target[2])] };
      build.current = build.current.map((one, i) => mix(one, wants[i] ?? 0)) as unknown as Build;
      if (changed.current.molecule) painter.load(molecule);
      if (changed.current.molecule && living !== undefined && places === null && liveAt.current !== null && liveAt.current.length === molecule.atoms.length * 3) painter.move(liveAt.current);
      if (places !== null) { painter.move(places); liveAt.current = places; }
      if (changed.current.marks || changed.current.molecule) {
        const chosen = new Set(atoms);
        const shade = (i: number) => part !== null && !part.has(i);
        painter.mark((i) => (living !== undefined && i >= living.front ? (living.crowd ? 4 : 3) : chosen.has(i) || glow?.has(i) === true ? 1 : shade(i) ? 2 : 0), (i) => (living !== undefined && (molecule.bonds[i]?.a ?? 0) >= living.front ? (living.crowd ? 4 : 3) : i === bond ? 1 : shade(molecule.bonds[i]?.a ?? -1) || shade(molecule.bonds[i]?.b ?? -1) ? 2 : 0));
      }
      changed.current = { molecule: false, marks: false };
      const shift = (inset - insetRight) / 2;
      painter.paint({ eye: eye.current, build: build.current, width, height, shift, reach: extent.current.reach, shown });

      /* ---- words and measures ---- */
      const sharp = ink.width / width;
      on.setTransform(sharp, 0, 0, sharp, 0, 0);
      on.clearRect(0, 0, width, height);
      const [mx, my] = [width / 2 + shift, height / 2];
      const spot = (i: number) => {
        const atom = molecule.atoms[i];
        const at = atom === undefined ? null : seenAt(atom, eye.current, height);
        return at === null || atom === undefined ? null : { x: mx + at.x, y: my + at.y, r: (radiusOf(atom) * build.current[0] + build.current[1]) * at.scale, deep: at.deep };
      };
      const write = (text: string, x: number, y: number, font: string, colour: string) => {
        on.font = font;
        on.textAlign = 'center';
        on.textBaseline = 'middle';
        on.lineJoin = 'round';
        on.lineWidth = 4;
        on.strokeStyle = 'rgba(8,4,7,0.85)';
        on.strokeText(text, x, y);
        on.fillStyle = colour;
        on.fillText(text, x, y);
      };
      if (living !== undefined) {
        const half = living.box() / 2;
        const corners = Array.from({ length: 8 }, (_, i) => seenAt({ x: i & 1 ? half : -half, y: i & 2 ? half : -half, z: i & 4 ? half : -half }, eye.current, height));
        on.strokeStyle = 'rgba(255,120,138,0.28)';
        on.lineWidth = 1;
        on.beginPath();
        for (let i = 0; i < 8; i += 1) for (const step of [1, 2, 4]) { const [p, q] = [corners[i], corners[i | step]]; if ((i & step) === 0 && p != null && q != null) { on.moveTo(mx + p.x, my + p.y); on.lineTo(mx + q.x, my + q.y); } }
        on.stroke();
      }
      const { labels = NO_LABELS } = latest.current;
      if (labels.length > 0) {
        const chosen = new Set(atoms);
        // From the same positions as the atoms were drawn from, in the same painting.
        const now = liveAt.current;
        const spots = molecule.atoms.map((atom, i) => {
          const at = seenAt(living !== undefined && now !== null ? { x: now[i * 3] ?? 0, y: now[i * 3 + 1] ?? 0, z: now[i * 3 + 2] ?? 0 } : atom, eye.current, height);
          return at === null ? null : { x: mx + at.x, y: my + at.y, r: (radiusOf(atom) * build.current[0] + build.current[1]) * at.scale, deep: at.deep, scale: at.scale };
        });
        const { placed, left, behind } = placer.current.place(labels, spots, { left: inset + 8, top: 74, right: width - insetRight - 8, bottom: height - 74 }, (text, size, weight) => { on.font = `${weight} ${size}px ${FONT}`; return on.measureText(text).width; }, chosen);
        for (const one of placed) {
          const { label } = one;
          const look = label.symbol === undefined ? null : elementRegistry.look(label.symbol);
          if (one.inside && look !== null) {
            // On its own atom: whichever of black and white the table says can be read there.
            on.font = `${one.weight} ${one.size}px ${FONT}`;
            on.textAlign = 'center';
            on.textBaseline = 'middle';
            on.lineWidth = 2.5;
            on.strokeStyle = look.colour;
            on.strokeText(one.text, one.x, one.y);
            on.fillStyle = look.text;
            on.fillText(one.text, one.x, one.y);
          } else write(one.text, one.x, one.y, `${one.weight} ${one.size}px ${FONT}`, label.kind === 'molecule' ? '#ffffff' : label.kind === 'group' || label.kind === 'region' ? '#ff9fae' : label.kind === 'bond' ? '#cfc6ca' : look === null ? '#ffffff' : readable(look.colour));
        }
        // For whoever wants to know where they came to be, which is the checks.
        (ink as HTMLCanvasElement & { labels?: unknown }).labels = placed.map((one) => ({ key: one.label.key, text: one.text, x: one.x, y: one.y, wide: one.wide, size: one.size, inside: one.inside, atoms: one.label.atoms, spots: one.label.atoms.slice(0, 2).map((i) => spots[i]) }));
        if (left !== counted.current.left || behind !== counted.current.behind) { counted.current = { left, behind }; latest.current.onLabels?.(left, behind); }
      } else if (counted.current.left !== 0 || counted.current.behind !== 0 || (ink as HTMLCanvasElement & { labels?: unknown[] }).labels?.length !== 0) { (ink as HTMLCanvasElement & { labels?: unknown }).labels = []; counted.current = { left: 0, behind: 0 }; latest.current.onLabels?.(0, 0); }
      const real = molecule.flat !== true;
      const arc = (a: number, middle: number, b: number, strong: boolean) => {
        const [p, q, r] = [spot(a), spot(middle), spot(b)];
        if (p === null || q === null || r === null) return;
        const [from, to2] = [Math.atan2(p.y - q.y, p.x - q.x), Math.atan2(r.y - q.y, r.x - q.x)];
        const sweep = Math.atan2(Math.sin(to2 - from), Math.cos(to2 - from));
        const wide = q.r + 14;
        on.strokeStyle = strong ? 'rgba(255,90,110,0.95)' : 'rgba(255,255,255,0.45)';
        on.lineWidth = strong ? 2 : 1.3;
        on.beginPath();
        on.arc(q.x, q.y, wide, from, from + sweep, sweep < 0);
        on.stroke();
        const mid = from + sweep / 2;
        write(`${angle(molecule, a, middle, b).toFixed(1)}\u00b0`, q.x + Math.cos(mid) * (wide + 20), q.y + Math.sin(mid) * (wide + 14), `600 12.5px ${FONT}`, strong ? '#ffb3bf' : '#e6dfe2');
      };
      const span = (a: number, b: number, dashed: boolean) => {
        const [p, q] = [spot(a), spot(b)];
        if (p === null || q === null) return;
        if (dashed) {
          on.setLineDash([5, 5]);
          on.strokeStyle = 'rgba(255,90,110,0.9)';
          on.lineWidth = 1.6;
          on.beginPath();
          on.moveTo(p.x, p.y);
          on.lineTo(q.x, q.y);
          on.stroke();
          on.setLineDash([]);
        }
        write(`${bondLength(molecule, { a, b, order: 1 }).toFixed(2)} \u00c5`, (p.x + q.x) / 2, (p.y + q.y) / 2 - 13, `600 12.5px ${FONT}`, dashed ? '#ffb3bf' : '#e6dfe2');
      };
      if (real) {
        if (measures && molecule.atoms.length <= 40) molecule.bonds.forEach((one) => span(one.a, one.b, false));
        const [a, b, c] = atoms;
        if (a !== undefined && b !== undefined && c !== undefined) { arc(a, b, c, true); span(a, b, true); span(b, c, true); }
        else if (a !== undefined && b !== undefined) span(a, b, true);
        else if (a !== undefined && molecule.lattice === undefined) {
          const near = molecule.bonds.flatMap((one) => (one.a === a ? [one.b] : one.b === a ? [one.a] : []));
          if (near.length >= 2 && near.length <= 4) near.forEach((one, i) => near.slice(i + 1).forEach((other) => { if (near.length < 4 || i === 0) arc(one, a, other, false); }));
        }
        const chosen = bond === null ? undefined : molecule.bonds[bond];
        if (chosen !== undefined) span(chosen.a, chosen.b, false);
      }
      const over = hover.current;
      if (over !== null && 'atom' in over) {
        const at = spot(over.atom);
        if (at !== null) {
          on.strokeStyle = 'rgba(255,255,255,0.75)';
          on.lineWidth = 1.5;
          on.beginPath();
          on.arc(at.x, at.y, at.r + 4, 0, Math.PI * 2);
          on.stroke();
        }
      }
    };
    request = requestAnimationFrame(paint);
    const wheel = (event: WheelEvent) => { event.preventDefault(); closer(Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * 0.0022)); };
    ink.addEventListener('wheel', wheel, { passive: false });
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
      ink.removeEventListener('wheel', wheel);
      stop();
    };
  }, []);

  const under = (event: { clientX: number; clientY: number }): Hit => {
    const box = inkRef.current?.getBoundingClientRect();
    if (box === undefined) return null;
    const { width, height } = size.current;
    // They will not hold still to be clicked.
    if (latest.current.moving !== undefined) return null;
    return hitAt(latest.current.frame ?? latest.current.molecule, eye.current, build.current, height, event.clientX - box.left - width / 2 - (latest.current.inset - (latest.current.insetRight ?? 0)) / 2, event.clientY - box.top - height / 2);
  };
  return (
    <>
      <canvas
        ref={inkRef}
        className="hx-galaxy__canvas hx-mol__ink"
        role="img"
        aria-label={`A 3D model of ${props.molecule.name}. Drag to turn it, scroll to come closer, click an atom or a bond to learn about it.`}
        onPointerDown={(event) => {
          drag.current = { x: event.clientX, y: event.clientY, how: event.button !== 0 ? 'slide' : event.shiftKey ? 'roll' : 'turn', moved: false };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const held = drag.current;
          if (held === null) {
            hover.current = under(event);
            event.currentTarget.style.cursor = hover.current === null ? 'grab' : 'pointer';
            wake();
            return;
          }
          const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
          if (!held.moved && Math.hypot(dx, dy) < 4) return;
          drag.current = { ...held, x: event.clientX, y: event.clientY, moved: true };
          event.currentTarget.style.cursor = 'grabbing';
          const to = goal.current;
          if (held.how === 'slide') {
            const unit = to.away / ((FOCAL * size.current.height) / 2);
            goal.current = { ...to, target: [0, 1, 2].map((i) => (to.target[i] ?? 0) - (to.turn[i] ?? 0) * dx * unit + (to.turn[3 + i] ?? 0) * dy * unit) as unknown as Eye['target'] };
          } else goal.current = { ...to, turn: trued(times(held.how === 'roll' ? spin(2, -dx * 0.008) : times(spin(0, dy * 0.0075), spin(1, dx * 0.0075)), to.turn)) };
          if (held.how !== 'slide' && latest.current.together !== undefined) latest.current.together.turn = goal.current.turn;
          wake();
        }}
        onPointerUp={(event) => {
          const held = drag.current;
          drag.current = null;
          wake();
          if (held !== null && !held.moved && event.button === 0) latest.current.onPick(under(event), event.shiftKey || event.ctrlKey || event.metaKey);
        }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerLeave={() => { hover.current = null; wake(); }}
        onDoubleClick={(event) => {
          const hit = under(event);
          const atom = hit !== null && 'atom' in hit ? (latest.current.frame ?? latest.current.molecule).atoms[hit.atom] : undefined;
          if (atom === undefined) return fit(true);
          goal.current = { ...goal.current, target: [atom.x, atom.y, atom.z], away: Math.min(goal.current.away, 9) };
          wake();
        }}
        onContextMenu={(event) => event.preventDefault()}
      />
    </>
  );
});
