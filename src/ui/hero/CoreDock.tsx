import { useEffect, useRef, useState, useMemo } from 'react';
import { Core } from './Core.js';
import { coreStateFor } from './coreState.js';
import { useVictor, useSettings } from '../VictorProvider.js';
import { tintFor } from '../../status/sphere.js';
import type { StatusCode } from '../../status/codes.js';
import type { VoiceSnapshot } from '../../voice/VoiceManager.js';
import type { CallControl } from './useCall.js';

/**
 * Victor's sphere, docked to the side of the whole application.
 *
 * It lived inside the home workspace, which meant it was not actually a
 * fixture of anything: walking to Settings or Spatial left the screen with no
 * Victor on it, and pressing the sphere to speak was something you could only
 * do from one screen. A sphere that is permanently on the side cannot be
 * owned by one workspace, so it is owned by the shell.
 *
 * Everything the sphere needs comes from services the shell already has -
 * the voice pipeline, the activity manager, the consent bus - so lifting it
 * moved state up rather than threading it down. The one thing it does need
 * handing to it is the call, because the small sphere on the edge of the
 * screen starts and ends the same one.
 */

/**
 * How fast the swell decays between the words Victor is speaking.
 *
 * A word onset sets the level to 1 and this walks it back down, so each word
 * is a distinct beat. It is a decay on a real event, not an oscillator: with
 * no boundary events from the synthesiser, nothing ever sets it, and the core
 * does not move. That is the correct failure - a sine wave here would look
 * exactly like speech and mean nothing.
 */
const WORD_DECAY_MS = 90;

/**
 * How big the core's canvas is, for a given window.
 *
 * The canvas has to hold the whole energy field, which reaches well past the
 * sphere, so it is a good deal larger than the sphere looks. Sized against
 * the window rather than fixed, because at 560 on a laptop it collided with
 * the composer and on a phone it simply did not fit.
 */
function coreSizeFor(width: number, height: number, aside: boolean): number {
  // Centred, it is the thing on the screen and takes the room for it. Aside,
  // it has to share the width with the workspace, which is the figure this
  // started as.
  const share = aside ? 0.3 : 0.52;
  const tall = aside ? 0.58 : 0.82;
  const ceiling = aside ? 420 : 680;
  return Math.round(Math.max(240, Math.min(ceiling, width * share, height * tall)));
}

/** Over the spatial screen, where it is beside the work and not beside a column. */
const SMALL = 200;

export function CoreDock({ call, aside = true, small = false }: { call: CallControl; aside?: boolean; small?: boolean }) {
  /* The sphere's aura follows whatever the status engine says. */
  const { status } = useVictor();
  const [code, setCode] = useState<StatusCode>('white');
  useEffect(() => {
    if (!status) return;
    const refresh = () => setCode(status.current());
    refresh();
    return status.subscribe(refresh);
  }, [status]);
  // Kept while the code is the same. A new one every render restarted the
  // drawing, and while somebody speaks that is twenty times a second: the
  // rings stood still exactly when they should have been moving.
  const statusTint = useMemo(() => tintFor(code), [code]);

  const { activity, voice, bus, gaming } = useVictor();
  const [easy, setEasy] = useState(false);
  useEffect(() => gaming.subscribe(setEasy), [gaming]);
  const config = useSettings(['reduceMotion']);

  const [voiceState, setVoiceState] = useState<VoiceSnapshot>(() => voice.snapshot);
  useEffect(() => voice.subscribe(setVoiceState), [voice]);

  /**
   * What Victor is doing, from the manager that hands out a token to the code
   * doing it. Subscribed rather than read, because `activity.current` is a
   * mutable field and React has no reason to re-render when it changes.
   */
  const [activityKind, setActivityKind] = useState(() => activity.current.kind);
  useEffect(() => activity.subscribe((next) => setActivityKind(next.kind)), [activity]);

  /** True while a consent question is on screen and unanswered. */
  const [awaitingConsent, setAwaitingConsent] = useState(false);
  useEffect(
    () => bus.on('CONSENT_PENDING', (event) => setAwaitingConsent(event.pending)),
    [bus],
  );

  const [coreSize, setCoreSize] = useState(() =>
    typeof window === 'undefined' ? 480 : coreSizeFor(window.innerWidth, window.innerHeight, aside),
  );
  useEffect(() => {
    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => setCoreSize(coreSizeFor(window.innerWidth, window.innerHeight, aside)),
        160,
      );
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
    // `aside` is a dependency because the size depends on it: without it the
    // sphere would keep the size it had when it last moved, and only take
    // the right one after the window happened to be resized.
  }, [aside]);

  // Immediately on a move, rather than waiting for a resize that may not come.
  useEffect(() => {
    setCoreSize(coreSizeFor(window.innerWidth, window.innerHeight, aside));
  }, [aside]);

  const [level, setLevel] = useState(0);
  const speakingLevel = useRef(0);

  useEffect(() => {
    if (voiceState.state !== 'speaking') {
      speakingLevel.current = 0;
      setLevel(0);
      return;
    }

    const stopWords = voice.onSpokenWord(() => {
      speakingLevel.current = 1;
      setLevel(1);
    });

    const decay = window.setInterval(() => {
      if (speakingLevel.current === 0) return;
      speakingLevel.current = Math.max(0, speakingLevel.current - 0.25);
      setLevel(speakingLevel.current);
    }, WORD_DECAY_MS);

    return () => {
      stopWords();
      window.clearInterval(decay);
    };
  }, [voice, voiceState.state]);

  // While listening the level comes from the snapshot, which the voice
  // manager already pushes on every sample.
  useEffect(() => {
    if (voiceState.state === 'listening') setLevel(Math.min(1, voiceState.level * 6));
  }, [voiceState.state, voiceState.level]);

  /**
   * What the core is doing.
   *
   * Derived in `coreState.ts` from three things the program already knows and
   * cannot fake: the activity manager's kind, the voice pipeline's state, and
   * whether a consent question is open.
   */
  const coreState = coreStateFor({
    activity: activityKind,
    voice: voiceState.state,
    awaitingConsent,
  });

  return (
    <div className={`hx-dock${aside ? '' : ' hx-dock--centre'}`}>
      <Core
        state={coreState}
        /*
          The aura carries the status code. White is the resting
          state, so an untroubled Victor looks exactly as he always
          did - the colour only means something when it is not white.
        */
        tint={statusTint}
        level={level}
        reduceMotion={config.reduceMotion === true || easy}
        size={small ? SMALL : coreSize}
        onActivate={call.toggle}
        label={call.live ? 'Hang up' : 'Call Victor'}
      />
      {/*
        A notice, and only a notice.

        The state word that used to live here - "Thinking", "Listening" - is
        gone. What the core is doing, the core says: that is what the
        brightness, the particle motion and the swell are for, and a word
        underneath was the interface explaining its own animation.

        What remains is the line that carries a real failure, which is not
        decoration: it is the only place a declined microphone or a rejected
        key is ever seen. It keeps its line whether or not there is anything
        in it, so the core does not shift up and down.
      */}
      <p className="hx-core__state" role="status" aria-live="polite">
        {call.notice ?? ''}
      </p>
    </div>
  );
}
