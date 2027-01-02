import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useVictor } from '../../VictorProvider.js';
import { keepDrawing } from '../../graphics/keepDrawing.js';
import { LOOKS, Motion } from './scenes.js';
import { onScreen, Studio, type Frame, type Look, type Scene } from './Studio.js';

/** Found to be too slow here, or not to work. It is not tried again until Victor is. */
let hopeless = false;
/** What is drawn flat over it asks this where things are. Null while there is nothing under it. */
export interface Under { readonly look: Look; readonly frame: Frame; readonly scene: Scene; readonly where: (at: readonly [number, number, number]) => readonly [number, number] }
export interface StudioProps {
  /** What is to be seen now, so many seconds on from the last. Null where there is no such picture of it. */
  readonly of: (motion: Motion, passed: number) => Scene | null;
  /** Whether it is moving. Held, it is drawn once, as finely as can be. */
  readonly moving: () => boolean;
  /** Changes when what is seen would. */
  readonly version: () => string;
  /** The room there is for it, in the canvas's own pixels. */
  readonly room: (width: number, height: number) => readonly [left: number, top: number, wide: number, high: number];
  readonly still: boolean;
  /** Told where everything is, each time it is drawn. */
  readonly under: RefObject<Under | null>;
}

/** Whether the 3D scenes are wanted. It can be turned off in Settings, under Appearance. */
export function useStudio(): boolean {
  const { settings, bus } = useVictor();
  return useSyncExternalStore((hear) => bus.on('SETTINGS_CHANGED', hear), () => settings.get('studio')) && !hopeless;
}

/** The thing itself, as it would be seen, with the light on it. It can be dragged round. */
export function StudioCanvas(props: StudioProps & { readonly onOff: (on: boolean) => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [gone, setGone] = useState(hopeless);
  const moved = useRef<{ turn: number; tilt: number; away: number }>({ turn: 0, tilt: 0, away: 1 });
  useEffect(() => {
    const at = holder.current;
    if (at === null || gone) return;
    const motion = new Motion();
    let request = 0;
    let shown = false;
    const show = (on: boolean) => { if (shown !== on) { shown = on; latest.current.onOff(on); } if (!on) latest.current.under.current = null; };
    const give = (why: string) => { hopeless = true; cancelAnimationFrame(request); show(false); setGone(true); console.warn(`The 3D scene was put away: ${why}`); };
    const stop = keepDrawing<Studio>({
      canvas: () => { const it = document.createElement('canvas'); it.className = 'hx-galaxy__canvas'; it.setAttribute('aria-hidden', 'true'); at.append(it); return it; },
      make: (canvas) => new Studio(canvas),
      gone: () => { cancelAnimationFrame(request); show(false); },
      failed: give,
      ready: (studio, canvas) => {
        let [before, drawn, frames, kept] = [performance.now(), '', 0, 0];
        const spot = new Uint8Array(4);
        const paint = (now: number) => {
          request = requestAnimationFrame(paint);
          const { of, moving, version, room, still, under } = latest.current;
          const [width, height] = [at.clientWidth, at.clientHeight];
          if (width === 0 || height === 0 || document.hidden) return;
          const passed = Math.min(0.08, (now - before) / 1_000);
          const goes = !still && moving();
          const key = `${version()} ${width}x${height} ${room(width, height).join()} ${moved.current.turn} ${moved.current.tilt} ${moved.current.away}`;
          // Thirty in a second is as many as any of this needs.
          if (goes ? now - before < 30 : drawn === key) return;
          before = now;
          if (goes) motion.wall += passed;
          const scene = of(motion, goes ? passed : 0);
          if (scene === null) { show(false); drawn = key; return; }
          try {
            if (!studio.ready(scene.name)) return;
          } catch (error) { give(error instanceof Error ? error.message : String(error)); return; }
          const [left, top, wide, high] = room(width, height);
          const usual = LOOKS[scene.name];
          const look: Look = { ...usual, turn: usual.turn + moved.current.turn, tilt: Math.max(0.015, Math.min(1.35, usual.tilt + moved.current.tilt)), away: usual.away * moved.current.away };
          const frame: Frame = { middle: left + wide / 2, up: top + high / 2, half: Math.min(high, wide * 0.95) / 2, width, height };
          // Held still, it is worth a moment to have it as fine as it can be. Not while it is being dragged.
          const finest = !goes && studio.took !== null && studio.took < 40 && now - kept > 250;
          studio.paint(scene, look, frame, motion.wall, finest);
          under.current = { look, frame, scene, where: (place) => onScreen(look, frame, place) };
          show(true);
          drawn = goes || (!finest && studio.took !== null && studio.took < 40) ? '' : key;
          frames += 1;
          if (studio.untimed && (frames <= 4 || frames % 24 === 0)) {
            // Asking for one point of it waits for all of it.
            const gl = canvas.getContext('webgl2')!;
            const began = performance.now();
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, spot);
            studio.tell(performance.now() - began + 1);
          }
          if (studio.slow && window.localStorage.getItem('victor.studio') !== 'always') give('it is too slow on this computer.');
        };
        request = requestAnimationFrame(paint);
        const held = { x: 0, y: 0, on: false };
        canvas.addEventListener('pointerdown', (event) => { held.on = true; held.x = event.clientX; held.y = event.clientY; canvas.setPointerCapture(event.pointerId); });
        canvas.addEventListener('pointermove', (event) => { if (!held.on) return; moved.current = { ...moved.current, turn: moved.current.turn - (event.clientX - held.x) * 0.008, tilt: Math.max(-0.3, Math.min(1.1, moved.current.tilt + (event.clientY - held.y) * 0.005)) }; held.x = event.clientX; held.y = event.clientY; kept = performance.now(); });
        const end = () => { held.on = false; };
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
        canvas.addEventListener('dblclick', () => { moved.current = { turn: 0, tilt: 0, away: 1 }; });
        canvas.addEventListener('wheel', (event) => { event.preventDefault(); moved.current = { ...moved.current, away: Math.max(0.5, Math.min(1.8, moved.current.away * Math.exp(event.deltaY * 0.001))) }; kept = performance.now(); }, { passive: false });
      },
    });
    return () => { cancelAnimationFrame(request); stop(); show(false); };
  }, [gone]);
  return gone ? null : <div ref={holder} className="hx-studio" />;
}
