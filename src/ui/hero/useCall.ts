import { useCallback, useEffect, useRef, useState } from 'react';
import { reportCall, sayOnDock } from '../../platform/dock.js';
import { Call } from '../../voice/Call.js';
import type { Turn } from '../chat/useTurn.js';
import type { ConsentQueue } from '../consent/ConsentQueue.js';
import { useVictor } from '../VictorProvider.js';

const NOTICE_MS = 7000;

export interface CallControl {
  readonly live: boolean;
  /** Pick up, or hang up. */
  readonly toggle: () => void;
  readonly end: (options?: { keepQuestion?: boolean }) => void;
  /** Something said in writing because it cannot be said aloud. */
  readonly notice: string | null;
}

/**
 * The one call there can be, for the whole application.
 *
 * Either sphere starts it: the one in this window, or the small one on the
 * edge of the screen, which sends a press here. This window may be put away
 * the whole time, so whatever has to be read is sent to the small one too.
 */
export function useCall(send: Turn['send'], questions: ConsentQueue): CallControl {
  const { voice, settings, bus } = useVictor();
  const [live, setLive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Read when needed, so the call is never restarted by the shell drawing.
  const latest = useRef(send);
  latest.current = send;

  const [call] = useState(() => new Call({
    voice,
    questions,
    send: (text, spoken) => latest.current(text, { speak: spoken }),
    oneTurn: () => settings.get('micSession') === 'one-turn',
    notice: (message) => {
      setNotice(message);
      void sayOnDock(message);
    },
    changed: setLive,
  }));

  useEffect(() => bus.on('VOICE_SWAPPED', ({ text }) => {
    setNotice(text);
    void sayOnDock(text);
  }), [bus]);

  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // It outlives the screen it was started from, but not the application, nor
  // the lock coming down.
  useEffect(() => () => call.end(), [call]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let wanted = true;
    void import('@tauri-apps/api/event')
      .then(({ listen }) => listen('dock:summon', () => void call.toggle()))
      .then((unlisten) => {
        if (wanted) stop = unlisten;
        else unlisten();
      })
      // No shell, so no small sphere to be pressed.
      .catch(() => undefined);
    return () => {
      wanted = false;
      stop?.();
    };
  }, [call]);

  /*
    What the small sphere shows. It has no kernel in it and cannot see any of
    this, and a press with no sign that he heard looks broken. `micLive` is the
    microphone itself and not what was asked of it.
  */
  useEffect(() => {
    let before = '';
    const report = () => {
      const speaking = voice.snapshot.state === 'speaking';
      // It is open while he speaks as well, so that he can be talked over.
      const now = { listening: voice.snapshot.micLive && !speaking, speaking, live, asking: questions.current !== null };
      const key = JSON.stringify(now);
      // The level changes twenty times a second and none of this does.
      if (key === before) return;
      before = key;
      void reportCall(now);
    };
    report();
    const stops = [voice.subscribe(report), questions.subscribe(report)];
    return () => stops.forEach((stop) => stop());
  }, [voice, questions, live]);

  const toggle = useCallback(() => void call.toggle(), [call]);
  const end = useCallback((options?: { keepQuestion?: boolean }) => call.end(options), [call]);
  return { live, toggle, end, notice };
}
