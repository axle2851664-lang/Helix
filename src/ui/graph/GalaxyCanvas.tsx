import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { Nearby, onArm, type Arrangement, type Placed } from '../../galaxy/arrange.js';
import { hashUnit } from '../../vault/layout.js';
import { placeLabels, truncateLabel, type LabelCandidate } from './labels.js';
import { farStars, glow, nebula, orb, rgba, tile, type Cloud } from './sky.js';

/**
 * The galaxy, painted.
 *
 * Everything drawn is something: a point is a file, a ringed sun is a folder,
 * and a round tile is a place on the web, wearing its own icon. The gas and the
 * far stars are the only decoration, and they are behind it.
 */
export interface GalaxyView {
  fly(id: string): void;
  fit(): void;
  zoom(by: number): void;
}

export interface GalaxyCanvasProps {
  readonly arrangement: Arrangement;
  /** Pictures of sites, by host. */
  readonly icons: ReadonlyMap<string, HTMLImageElement>;
  readonly selected: ReadonlySet<string>;
  /** What was searched for. The rest goes dark. Null when nothing was. */
  readonly lit: ReadonlySet<string> | null;
  /** Hold still: asked for by the person, or something needs the computer. */
  readonly still: boolean;
  /** Taken up by the list, on the left. */
  readonly inset: number;
  readonly onSelect: (id: string | null, also: boolean) => void;
  readonly onOpen: (id: string) => void;
  readonly onMenu: (id: string, at: { x: number; y: number }) => void;
}

const GOOGLE_FOUR = ['#4285f4', '#ea4335', '#fbbc04', '#34a853'];
const IS_TILE = new Set(['google', 'bookmark', 'site', 'extension', 'tab']);
const NEAREST = 9;
const FONT = 'Inter, system-ui, sans-serif';

export const GalaxyCanvas = forwardRef<GalaxyView, GalaxyCanvasProps>(function GalaxyCanvas(props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;

  const { arrangement } = props;
  const nearby = useMemo(() => new Nearby(arrangement.placed), [arrangement]);
  const behind = useMemo(() => {
    const clouds: Cloud[] = [{ x: 0, y: 0, r: 420, colour: '#ff2f4a', strength: 0.3 }];
    for (const one of arrangement.placed) {
      if (one.depth !== 1) continue;
      const r = Math.max(180, one.reach * 1.35);
      if (one.star.realm === 'google') {
        GOOGLE_FOUR.forEach((colour, i) => clouds.push({ x: one.mx + Math.cos(i * 1.57) * one.reach * 0.5, y: one.my + Math.sin(i * 1.57) * one.reach * 0.5, r: r * 0.7, colour, strength: 0.13 }));
      } else {
        const warm = ['#d81e3f', '#ff6a2b', '#a01d6b', '#e0243c'][Math.floor(hashUnit(one.star.id, 9) * 4)] ?? '#e0243c';
        clouds.push({ x: one.mx, y: one.my, r, colour: one.star.realm === 'chrome' ? '#2f6bff' : warm, strength: 0.17 });
      }
    }
    const furthest = Math.max(arrangement.bounds.maxX, -arrangement.bounds.minX, 600);
    const dust = Array.from({ length: 2_600 }, (_, i) => {
      const at = (salt: number) => hashUnit(`dust:${i}`, salt);
      const turn = -1.5 + at(1) * (Math.log(furthest / 210) / 0.2 + 2);
      const middle = onArm(i % 2, turn);
      const wide = 60 + Math.hypot(middle.x, middle.y) * 0.24;
      // Thick along the arm and thin away from it.
      const off = (at(2) + at(3) - 1) * wide;
      const away = (at(4) + at(5) - 1) * wide;
      return { x: middle.x + off, y: middle.y + away, r: 0.8 + at(6) * 2.2, colour: at(7) > 0.7 ? '#ffc4b5' : at(7) > 0.5 ? '#a9c4ff' : '#ffffff', alpha: 0.12 + at(8) * 0.45 };
    });
    return nebula(arrangement.bounds, clouds, dust);
  }, [arrangement]);
  const scene = useRef({ arrangement, nearby, behind });
  scene.current = { arrangement, nearby, behind };

  const view = useRef({ x: 0, y: 0, scale: 0.2 });
  const goal = useRef({ x: 0, y: 0, scale: 0.2 });
  const hover = useRef<string | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const size = useRef({ width: 0, height: 0 });
  /** Moved by the person, so not moved back because something was added. */
  const theirs = useRef(false);
  const lively = useRef(0);
  const wake = () => {
    lively.current = performance.now();
  };

  const fitting = () => {
    const { bounds } = scene.current.arrangement;
    const { width: all, height } = size.current;
    const { inset } = latest.current;
    const width = all - inset;
    const scale = Math.min(width / (bounds.maxX - bounds.minX + 60), (height - 200) / (bounds.maxY - bounds.minY + 60), 1.6);
    return { scale, x: inset + width / 2 - ((bounds.minX + bounds.maxX) / 2) * scale, y: height / 2 + 8 - ((bounds.minY + bounds.maxY) / 2) * scale };
  };
  const zoomAt = (px: number, py: number, by: number) => {
    const next = Math.min(NEAREST, Math.max(fitting().scale * 0.55, goal.current.scale * by));
    goal.current = { scale: next, x: px - ((px - goal.current.x) / goal.current.scale) * next, y: py - ((py - goal.current.y) / goal.current.scale) * next };
    theirs.current = true;
    wake();
  };

  useImperativeHandle(ref, () => ({
    fit: () => {
      theirs.current = false;
      goal.current = fitting();
      wake();
    },
    zoom: (by) => zoomAt(size.current.width / 2, size.current.height / 2, by),
    fly: (id) => {
      const one = scene.current.arrangement.at.get(id);
      if (one === undefined) return;
      const { width, height } = size.current;
      const scale = one.reach > 0 ? Math.min(4.5, (Math.min(width - latest.current.inset - 20, height - 190) / (one.reach * 2)) * 0.92) : Math.max(3.4, Math.min(NEAREST, goal.current.scale));
      goal.current = { scale, x: (width + latest.current.inset) / 2 - one.mx * scale, y: height / 2 - 8 - one.my * scale };
      theirs.current = true;
      wake();
    },
  }));

  // A different galaxy is seen whole, unless they were looking at some of it.
  useEffect(() => {
    if (!theirs.current && size.current.width > 0) goal.current = fitting();
    wake();
  }, [arrangement, props.inset]);
  useEffect(wake, [props.selected, props.lit, props.icons, props.still]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const far = [0, 1, 2].map((depth) => context.createPattern(farStars(depth), 'repeat'));
    const widths = new Map<string, number>();
    const measured = (text: string): number => {
      const key = context.font + text;
      const known = widths.get(key);
      if (known !== undefined) return known;
      const width = context.measureText(text).width;
      widths.set(key, width);
      return width;
    };
    let frame = 0;
    let before = 0;

    /*
      Thousands of points, on one sheet. While the view is moving the sheet is
      moved, and it is painted afresh a few times a second and once at the end.
      Painting every one of them for every frame is all that was ever slow here.
    */
    let sheet: { picture: HTMLCanvasElement; x: number; y: number; scale: number; left: number; top: number; width: number; height: number; at: number; of: Arrangement; lit: ReadonlySet<string> | null } | null = null;
    const isPoint = (one: Placed, scale: number) => one.reach === 0 && one.depth > 0 && one.r * scale <= 3.2;
    const sheetFor = (all: Arrangement, lit: ReadonlySet<string> | null, moving: boolean, ratio: number) => {
      const { x, y, scale } = view.current;
      const { width: across, height: down } = size.current;
      const now = performance.now();
      if (sheet !== null && sheet.of === all && sheet.lit === lit && sheet.picture.width === Math.round(across * 1.5 * ratio) && sheet.picture.height === Math.round(down * 1.5 * ratio)) {
        const by = scale / sheet.scale;
        if (Math.abs(by - 1) < 1e-4 && Math.abs(x - sheet.x) < 0.05 && Math.abs(y - sheet.y) < 0.05) return sheet;
        const covers = x + (sheet.left - sheet.x) * by <= 0 && y + (sheet.top - sheet.y) * by <= 0 && x + (sheet.left - sheet.x + sheet.width) * by >= across && y + (sheet.top - sheet.y + sheet.height) * by >= down;
        if (moving && now - sheet.at < (covers && by > 0.7 && by < 1.5 ? 160 : 60)) return sheet;
      }
      const picture = sheet?.picture ?? document.createElement('canvas');
      // Half as much again as the window, so that there is some to move into.
      const [width, height] = [across * 1.5, down * 1.5];
      const [left, top] = [-across * 0.25, -down * 0.25];
      picture.width = Math.round(width * ratio);
      picture.height = Math.round(height * ratio);
      const on = picture.getContext('2d') as CanvasRenderingContext2D;
      on.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio);
      on.globalCompositeOperation = 'lighter';
      let light = { colour: '', picture: glow('#ffffff', 24) };
      for (const one of all.placed) {
        if (!isPoint(one, scale)) continue;
        const [px, py] = [one.x * scale + x, one.y * scale + y];
        if (px < left || py < top || px > left + width || py > top + height) continue;
        if (light.colour !== one.colour) light = { colour: one.colour, picture: glow(one.colour, 24) };
        const r = one.r * scale;
        const wide = Math.max(3.4, r * 6.4);
        on.globalAlpha = lit !== null ? 0.1 : (r < 1.2 ? 0.55 : 0.7) + one.phase * 0.25;
        on.drawImage(light.picture, px - wide / 2, py - wide / 2, wide, wide);
      }
      sheet = { picture, x, y, scale, left, top, width, height, at: now, of: all, lit };
      return sheet;
    };

    const paint = (now: number) => {
      frame = requestAnimationFrame(paint);
      const { selected, lit, still, icons } = latest.current;
      const moving = Math.abs(goal.current.scale / view.current.scale - 1) > 0.001 || Math.abs(goal.current.x - view.current.x) > 0.2 || Math.abs(goal.current.y - view.current.y) > 0.2;
      const busy = moving || now - lively.current < 400;
      // At rest it only twinkles, which needs half the work, or none if still.
      if (!busy && (still || now - before < 45)) return;
      const passed = Math.min(80, now - before);
      before = now;

      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const { width, height } = size.current;
      if (width === 0 || height === 0) return;
      const ease = still ? 1 : 1 - Math.exp(-passed / 110);
      view.current = {
        x: view.current.x + (goal.current.x - view.current.x) * ease,
        y: view.current.y + (goal.current.y - view.current.y) * ease,
        scale: view.current.scale * (goal.current.scale / view.current.scale) ** ease,
      };
      const { x: vx, y: vy, scale } = view.current;
      const { arrangement: all, behind: gas } = scene.current;
      const sx = (x: number) => x * scale + vx;
      const sy = (y: number) => y * scale + vy;
      const time = still ? 0 : now;

      /* ---- space ---- */
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.globalCompositeOperation = 'source-over';
      context.globalAlpha = 1;
      const deep = context.createRadialGradient(width * 0.5, height * 0.45, 0, width * 0.5, height * 0.45, Math.max(width, height) * 0.8);
      deep.addColorStop(0, '#12070b');
      deep.addColorStop(0.55, '#090508');
      deep.addColorStop(1, '#030204');
      context.fillStyle = deep;
      context.fillRect(0, 0, width, height);
      far.forEach((pattern, depth) => {
        if (pattern === null) return;
        const by = 0.04 + depth * 0.06;
        pattern.setTransform(new DOMMatrix([1, 0, 0, 1, (vx - width / 2) * by, (vy - height / 2) * by]));
        context.fillStyle = pattern;
        context.fillRect(0, 0, width, height);
      });
      context.globalCompositeOperation = 'lighter';
      // From close to it is only a colour over everything, so it thins out.
      const close = Math.min(1, Math.max(0.16, (fitting().scale * 1.7) / scale));
      context.globalAlpha = close * (lit === null ? 1 : 0.35);
      context.drawImage(gas.picture, sx(gas.x), sy(gas.y), gas.width * scale, gas.height * scale);

      /* ---- what belongs to what ---- */
      const dark = (id: string) => lit !== null && !lit.has(id) && !selected.has(id);
      const hovered = hover.current === null ? undefined : all.at.get(hover.current);
      const trail = new Set<string>();
      for (const id of [...(hovered === undefined ? [] : [hovered.star.id]), ...selected]) {
        let at = all.at.get(id);
        while (at !== undefined && !trail.has(at.star.id)) {
          trail.add(at.star.id);
          at = at.star.parent === null ? undefined : all.at.get(at.star.parent);
        }
      }
      context.lineCap = 'round';
      const beside = hovered !== undefined && hovered.reach > 0 && hovered.star.kind !== 'sun' ? hovered : undefined;
      // Six thousand lines are a fog. A file's own is there when looked at.
      const joined = [...all.families, ...(beside === undefined ? [] : all.placed.filter((one) => one.reach === 0 && one.star.parent === beside.star.id && !trail.has(one.star.id))), ...[...trail].flatMap((id) => { const one = all.at.get(id); return one === undefined || one.reach > 0 ? [] : [one]; })];
      for (const one of joined) {
        const parent = one.star.parent === null ? undefined : all.at.get(one.star.parent);
        if (parent === undefined) continue;
        const onTrail = trail.has(one.star.id);
        const near = beside !== undefined && beside.star.id === parent.star.id;
        const [x1, y1, x2, y2] = [sx(parent.x), sy(parent.y), sx(one.x), sy(one.y)];
        if (Math.max(x1, x2) < 0 || Math.max(y1, y2) < 0 || Math.min(x1, x2) > width || Math.min(y1, y2) > height) continue;
        context.globalAlpha = (onTrail ? 0.95 : near ? 0.35 : one.depth === 1 ? 0.3 : 0.2) * (lit !== null && !onTrail ? 0.3 : 1);
        const { colour } = one;
        const along = context.createLinearGradient(x1, y1, x2, y2);
        along.addColorStop(0, rgba(onTrail ? '#ff4d66' : parent.colour, onTrail ? 0.9 : 0.75));
        along.addColorStop(1, rgba(onTrail ? '#ffffff' : colour, onTrail ? 1 : 0.55));
        context.strokeStyle = along;
        context.lineWidth = onTrail ? 2 : one.depth === 1 ? 1.4 : 1;
        // Bent a little, all the same way, as things that turn together are.
        const bend = one.reach === 0 ? 0 : 0.16;
        context.beginPath();
        context.moveTo(x1, y1);
        context.quadraticCurveTo((x1 + x2) / 2 - (y2 - y1) * bend, (y1 + y2) / 2 + (x2 - x1) * bend, x2, y2);
        context.stroke();
      }

      /* ---- the ring round each family ---- */
      for (const one of all.families) {
        const r = one.reach * scale;
        if (r < 14 || sx(one.mx) + r < 0 || sy(one.my) + r < 0 || sx(one.mx) - r > width || sy(one.my) - r > height || r > Math.max(width, height) * 1.4) continue;
        const under = hovered?.star.id === one.star.id || selected.has(one.star.id);
        context.globalAlpha = under ? 0.8 : one.depth === 1 ? 0.22 : 0.1;
        context.strokeStyle = one.colour;
        context.lineWidth = under ? 1.6 : 1;
        context.setLineDash(one.depth === 1 ? [] : [2, 5]);
        context.beginPath();
        context.arc(sx(one.mx), sy(one.my), r, 0, Math.PI * 2);
        context.stroke();
        if (under) {
          context.globalAlpha = 0.06;
          context.fillStyle = one.colour;
          context.fill();
        }
        // Something going round, so that it reads as an orbit.
        if (one.depth === 1) {
          const angle = time * 0.00012 * (one.phase > 0.5 ? 1 : -1) * (300 / Math.max(120, one.reach)) + one.phase * 6.28;
          context.globalAlpha = lit === null ? 0.9 : 0.3;
          context.drawImage(glow(one.colour), sx(one.mx) + Math.cos(angle) * r - 7, sy(one.my) + Math.sin(angle) * r - 7, 14, 14);
        }
      }
      context.setLineDash([]);

      /* ---- the stars ---- */
      const labels: LabelCandidate[] = [];
      context.globalCompositeOperation = 'lighter';
      const ready = sheetFor(all, lit, moving, ratio);
      const by = scale / ready.scale;
      context.globalAlpha = 1;
      context.drawImage(ready.picture, vx + (ready.left - ready.x) * by, vy + (ready.top - ready.y) * by, ready.width * by, ready.height * by);
      // The sheet is still. These few on top of it are what twinkles.
      const larger: Placed[] = [];
      for (const one of all.placed) {
        const r = one.r * scale;
        const [x, y] = [one.x * scale + vx, one.y * scale + vy];
        const room = r * 4 + 6;
        if (x + room < 0 || y + room < 0 || x - room > width || y - room > height) continue;
        if (!isPoint(one, ready.scale) || one === hovered || selected.has(one.star.id) || lit?.has(one.star.id) === true) larger.push(one);
        else if (one.phase > 0.965 && lit === null && !still) {
          const wide = Math.max(3.4, r * 6.4) * 1.25;
          context.globalAlpha = 0.5 + 0.5 * Math.sin(time * (0.001 + (one.phase - 0.965) * 0.05) + one.phase * 900);
          context.drawImage(glow(one.colour, 24), x - wide / 2, y - wide / 2, wide, wide);
        }
      }
      for (const one of larger) {
        const { star } = one;
        const [x, y] = [sx(one.x), sy(one.y)];
        const r = one.r * scale;
        const dim = dark(star.id);
        const { colour } = one;
        const twinkle = 0.78 + 0.22 * Math.sin(time * (0.0009 + one.phase * 0.0016) + one.phase * 40);
        context.globalCompositeOperation = 'lighter';
        if (star.kind === 'sun') {
          const pulse = 1 + 0.05 * Math.sin(time * 0.0014);
          const wide = Math.max(190, r * 9) * pulse;
          context.globalAlpha = 0.85;
          context.drawImage(glow('#ff2a46'), x - wide / 2, y - wide / 2, wide, wide);
          context.globalCompositeOperation = 'source-over';
          context.globalAlpha = 1;
          const body = Math.max(20, r * 0.92);
          context.drawImage(orb('#ff2a46'), x - body / 0.6, y - body / 0.6, (body * 2) / 0.6, (body * 2) / 0.6);
          context.strokeStyle = '#ffffff';
          context.lineWidth = Math.max(1.6, body * 0.15);
          context.lineJoin = 'round';
          context.beginPath();
          context.moveTo(x - body * 0.36, y - body * 0.3);
          context.lineTo(x, y + body * 0.36);
          context.lineTo(x + body * 0.36, y - body * 0.3);
          context.stroke();
          continue;
        }
        if (star.kind === 'folder') {
          const body = Math.max(one.depth === 1 ? 5 : 2.6, r * 0.8);
          context.globalAlpha = dim ? 0.12 : 0.5 * twinkle;
          context.drawImage(glow(colour), x - body * 3, y - body * 3, body * 6, body * 6);
          context.globalCompositeOperation = 'source-over';
          context.globalAlpha = dim ? 0.2 : 1;
          context.drawImage(orb(colour), x - body / 0.6, y - body / 0.6, (body * 2) / 0.6, (body * 2) / 0.6);
        } else if (IS_TILE.has(star.kind) && r > 3.2) {
          context.globalAlpha = dim ? 0.06 : 0.42 * twinkle;
          context.drawImage(glow(colour), x - r * 2.6, y - r * 2.6, r * 5.2, r * 5.2);
          context.globalCompositeOperation = 'source-over';
          context.globalAlpha = dim ? 0.14 : 1;
          const icon = star.host === undefined ? null : (icons.get(star.host) ?? null);
          context.drawImage(tile(icon === null ? colour : `host:${star.host ?? ''}`, colour, star.title.slice(0, 1), icon), x - r, y - r, r * 2, r * 2);
        } else if (r > 6.5) {
          // Near enough to read: what kind of file it is, on the star itself.
          context.globalAlpha = dim ? 0.08 : 0.5 * twinkle;
          context.drawImage(glow(colour), x - r * 2.8, y - r * 2.8, r * 5.6, r * 5.6);
          context.globalCompositeOperation = 'source-over';
          context.globalAlpha = dim ? 0.16 : 1;
          const ending = /\.([a-z0-9]{1,4})$/i.exec(star.title)?.[1]?.toUpperCase() ?? '';
          context.drawImage(tile(`${colour}|${ending}`, colour, ending, null), x - r, y - r, r * 2, r * 2);
        } else {
          const wide = Math.max(3.4, r * 6.4);
          context.globalAlpha = dim ? 0.1 : (r < 1.2 ? 0.75 : 0.95) * twinkle;
          context.drawImage(glow(colour), x - wide / 2, y - wide / 2, wide, wide);
        }
        context.globalCompositeOperation = 'source-over';

        const picked = selected.has(star.id);
        const found = lit?.has(star.id) === true;
        if (picked || found || hovered?.star.id === star.id) {
          const out = Math.max(6, r * 1.35) + (found && !picked ? 1.5 * Math.sin(time * 0.004) : 0);
          context.globalAlpha = 1;
          context.strokeStyle = picked ? '#ffffff' : '#ff4d66';
          context.lineWidth = picked ? 2.2 : 1.8;
          context.beginPath();
          context.arc(x, y, out, 0, Math.PI * 2);
          context.stroke();
        }

        if (dim) continue;
        const family = one.reach > 0;
        const ring = one.reach * scale;
        const onTop = family && ring > (one.depth === 1 ? 20 : 30) && ring < height * 0.45;
        if (!(picked || found || trail.has(star.id) || (one.depth === 1 && one.reach * scale > 20) || (family && one.reach * scale > 26) || r > 6.6)) continue;
        context.font = one.depth === 1 && family ? `600 ${Math.min(19, 12 + one.reach * scale * 0.02)}px ${FONT}` : family ? `600 12px ${FONT}` : `12px ${FONT}`;
        const text = truncateLabel(star.title, family ? 28 : r > 14 ? 40 : 24);
        labels.push({
          id: star.id, text,
          // A family's name stands over its ring, and one inside it over its own.
          x: onTop && one.depth === 1 ? sx(one.mx) : x,
          y: !onTop ? y : one.depth === 1 ? sy(one.my) - ring - 26 : y - one.core * scale - 21,
          radius: onTop ? 0 : picked || found ? Math.max(8, r * 1.35 + 3) : Math.max(4, r * 1.1),
          width: measured(text),
          priority: (picked || hovered?.star.id === star.id ? 1e7 : 0) + (found ? 1e6 : 0) + (one.depth === 1 ? 1e5 : 0) + (family ? 1e3 + one.reach : 0) + Math.min(900, star.visits ?? one.r),
        });
      }

      /* ---- names ---- */
      context.globalCompositeOperation = 'source-over';
      context.textBaseline = 'top';
      context.lineJoin = 'round';
      for (const label of placeLabels(labels, { viewport: { width, height }, lineHeight: 15, padding: 4, maxLabels: 160 })) {
        const one = all.at.get(label.id);
        if (one === undefined) continue;
        const family = one.reach > 0;
        context.font = one.depth === 1 && family ? `600 ${Math.min(19, 12 + one.reach * scale * 0.02)}px ${FONT}` : family ? `600 12px ${FONT}` : `12px ${FONT}`;
        context.globalAlpha = 0.85;
        context.strokeStyle = 'rgba(4, 2, 4, 0.9)';
        context.lineWidth = 3.5;
        context.strokeText(label.text, label.x, label.y);
        context.globalAlpha = 1;
        context.fillStyle = family ? '#ffffff' : '#e9e2e5';
        context.fillText(label.text, label.x, label.y);
      }
      context.globalAlpha = 1;
    };

    let first = true;
    const measure = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      size.current = { width: canvas.clientWidth, height: canvas.clientHeight };
      canvas.width = Math.round(size.current.width * ratio);
      canvas.height = Math.round(size.current.height * ratio);
      if (!theirs.current || first) goal.current = fitting();
      if (first && size.current.width > 0) {
        first = false;
        // It comes towards you, once.
        const from = latest.current.still ? 1 : 0.45;
        view.current = { scale: goal.current.scale * from, x: size.current.width / 2 + (goal.current.x - size.current.width / 2) * from, y: size.current.height / 2 + (goal.current.y - size.current.height / 2) * from };
      }
      before = 0;
      wake();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    measure();
    frame = requestAnimationFrame(paint);
    // React's own is passive, and the page would move as well.
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = canvas.getBoundingClientRect();
      zoomAt(event.clientX - box.left, event.clientY - box.top, Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * 0.0022));
    };
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('wheel', wheel);
    };
  }, []);

  const under = (event: { clientX: number; clientY: number; currentTarget: Element }): Placed | null => {
    const box = event.currentTarget.getBoundingClientRect();
    const { x, y, scale } = view.current;
    return scene.current.nearby.at((event.clientX - box.left - x) / scale, (event.clientY - box.top - y) / scale, 7 / scale);
  };

  return (
    <canvas
      ref={canvasRef}
      className="hx-galaxy__canvas"
      aria-label="Your galaxy. Everything in it is in the list as well."
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        drag.current = { x: event.clientX, y: event.clientY, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const held = drag.current;
        if (held === null) {
          const now = under(event);
          event.currentTarget.style.cursor = now === null || now.star.kind === 'sun' ? 'grab' : 'pointer';
          const id = now?.star.id ?? null;
          if (id !== hover.current) {
            hover.current = id;
            wake();
          }
          return;
        }
        const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
        // A hand shakes a little between pressing and letting go.
        if (!held.moved && Math.hypot(dx, dy) < 4) return;
        drag.current = { x: event.clientX, y: event.clientY, moved: true };
        event.currentTarget.style.cursor = 'grabbing';
        for (const one of [view, goal]) one.current = { ...one.current, x: one.current.x + dx, y: one.current.y + dy };
        theirs.current = true;
        wake();
      }}
      onPointerUp={(event) => {
        const held = drag.current;
        drag.current = null;
        if (held === null || held.moved) return;
        const hit = under(event);
        latest.current.onSelect(hit === null || hit.star.kind === 'sun' ? null : hit.star.id, event.ctrlKey || event.metaKey || event.shiftKey);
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
        if (hit !== null && hit.star.kind !== 'sun') latest.current.onOpen(hit.star.id);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        const hit = under(event);
        if (hit !== null && hit.star.kind !== 'sun') latest.current.onMenu(hit.star.id, { x: event.clientX, y: event.clientY });
      }}
    />
  );
});
