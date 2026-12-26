import { useEffect, useRef, useState, useMemo } from 'react';
import { Core } from './Core.js';
import { coreStateFor } from './coreState.js';
import { useVictor, useSettings } from '../VictorProvider.js';
import { endsTheCall } from '../../voice/goodbye.js';
import { tintFor } from '../../status/sphere.js';
import type { StatusCode } from '../../status/codes.js';
import { toUserMessage } from '../../core/VictorError.js';
import { reportVoice } from '../../platform/dock.js';
import type { VoiceSnapshot } from '../../voice/VoiceManager.js';
import type { Turn } from '../chat/useTurn.js';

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
 * handing to it is the turn, because starting a turn by voice and starting
 * one by typing must be the same turn.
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

export function CoreDock({ turn, aside = true }: { turn: Turn; aside?: boolean }) {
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

  const { activity, voice, bus, settings, gaming } = useVictor();
  const [easy, setEasy] = useState(false);
  useEffect(() => gaming.subscribe(setEasy), [gaming]);
  const config = useSettings(['reduceMotion']);

  const [voiceState, setVoiceState] = useState<VoiceSnapshot>(() => voice.snapshot);
  useEffect(() => voice.subscribe(setVoiceState), [voice]);

  const [coreNotice, setCoreNotice] = useState<string | null>(null);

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
   * Clicking the core starts or ends a call.
   *
   * A call, not a single turn. It used to be one press for one turn: Victor
   * answered and then sat there, and the next thing you said went nowhere
   * because the microphone had closed. Pressing again between every sentence
   * is not a conversation, and from the outside it looked exactly like the
   * call had ended by itself.
   *
   * So the loop below keeps taking turns until something ends it, and the
   * things that end it are all deliberate: the user presses the core again,
   * the user says something that means goodbye, a turn fails, or two turns in
   * a row contain nothing. Never a silent stop.
   */
  const inCall = useRef(false);

  /**
   * Say why, on screen, for the length of time it takes to read.
   *
   * Every exit from a call goes through this. The bug this replaces was not
   * that calls ended - it is that they ended with no reply, no error and
   * nothing on screen, so there was no way to tell a finished call from a
   * broken microphone.
   */
  const notice = (message: string) => {
    setCoreNotice(message);
    window.setTimeout(() => setCoreNotice(null), 7000);
  };

  // Held in a ref so the loop below always submits through the current turn,
  // without the loop itself being restarted when the shell re-renders.
  const send = useRef(turn.send);
  send.current = turn.send;

  /**
   * Tell the dock what the microphone is doing.
   *
   * The sphere on the screen edge is a separate window with no kernel in
   * it, so it cannot see any of this. Pressing it wakes the microphone
   * here, in a window that may well be hidden - and without this the person
   * would press it and get no sign whatsoever that Victor had heard. It
   * reports what the pipeline says rather than what was asked for, so a
   * refused microphone shows as not listening instead of as listening.
   */
  useEffect(() => {
    void reportVoice({
      // `micLive` rather than the state name: it is the microphone itself,
      // so a refused or missing microphone reports as not listening instead
      // of as listening, which is the lie that matters here.
      listening: voiceState.micLive,
      speaking: voiceState.state === 'speaking',
    });
  }, [voiceState.micLive, voiceState.state]);

  /**
   * The sphere on the screen edge, pressed.
   *
   * It arrives as a shell event rather than a call, because it is sent from
   * another window. It runs exactly the same `toggleCall` the sphere in
   * this window runs - deliberately the same one, so a press on the edge
   * and a press in the app cannot drift into meaning different things, and
   * so pressing the dock during a call hangs up just as pressing here does.
   *
   * Held in a ref because `toggleCall` is rebuilt every render and this
   * subscription must not be.
   */
  const latestToggle = useRef<() => void>(() => undefined);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let live = true;

    void (async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const unlisten = await listen('dock:summon', () => latestToggle.current());
        if (live) stop = unlisten;
        else unlisten();
      } catch {
        // No shell, so no dock to be pressed. Nothing to report.
      }
    })();

    return () => {
      live = false;
      stop?.();
    };
  }, []);

  const toggleCall = async () => {
    // Pressing the core during a call ends it, whichever half of the turn it
    // is in. This is the barge-in gesture and the hang-up gesture at once.
    if (inCall.current) {
      inCall.current = false;
      voice.endSession();
      voice.stopSpeaking();
      return;
    }

    const blocker = voice.inputBlocker();
    if (blocker !== null) {
      notice(blocker);
      return;
    }

    // Said at the start of the call: with nothing able to speak, every reply
    // arrives as text only, and that looks exactly like Victor ignoring you.
    const mute = voice.outputBlocker();
    if (mute !== null) notice(`I can hear you, but I cannot speak. ${mute}`);

    inCall.current = true;
    voice.beginSession();
    /** Two empty turns in a row end the call; one is just a pause. */
    let emptyTurns = 0;

    try {
      while (inCall.current) {
        const transcript = (await voice.listen()).trim();

        // Ended while the microphone was open - the press above, or a stop
        // from anywhere else. Checked after every await, because each one is
        // a point where the user may have hung up. The session is asked as
        // well, because Escape and the stop button close it from outside.
        if (!inCall.current || !voice.sessionOpen) break;

        if (transcript === '') {
          /**
           * Nothing came back. Why matters: `listen()` resolves with an empty
           * string both when it heard silence and when transcription failed,
           * and a 401 from a speech provider looks identical to saying
           * nothing at all unless the error is read.
           */
          const reason = voice.snapshot.error;
          if (reason !== null) {
            inCall.current = false;
            notice(reason);
            break;
          }

          emptyTurns += 1;
          if (emptyTurns >= 2) {
            inCall.current = false;
            notice('I did not hear anything, so I have stopped listening.');
            break;
          }
          continue;
        }

        emptyTurns = 0;
        await send.current(transcript, { speak: true });

        if (!inCall.current || !voice.sessionOpen) break;

        // The reply was meant to be heard. Read now, because listening again
        // clears it - which is how a rejected key came to look like silence.
        const unspoken = voice.snapshot.error;
        if (unspoken !== null) notice(unspoken);

        if (settings.get('micSession') === 'one-turn') break;

        // Saying goodbye ends a call. Checked on the transcript rather than
        // asked of a model: it is four words, and a model deciding whether
        // the call is over would sometimes decide wrongly.
        if (endsTheCall(transcript)) {
          inCall.current = false;
          break;
        }
      }
    } catch (error) {
      inCall.current = false;
      notice(toUserMessage(error));
    } finally {
      // Whatever happened, the call is over and the flag must not be left
      // set - a stale true would make the next press hang up a call that is
      // not happening, and the core would stop responding entirely.
      inCall.current = false;
      // And the microphone with it, whichever way the call ended.
      voice.endSession();
    }
  };

  // A call outlives the screen it was started from, but not the application.
  useEffect(
    () => () => {
      inCall.current = false;
      voice.endSession();
      voice.stopSpeaking();
    },
    [voice],
  );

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

  // Kept current, so the dock's press always runs this render's call.
  latestToggle.current = () => void toggleCall();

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
        size={coreSize}
        onActivate={() => void toggleCall()}
        label={voiceState.state === 'listening' ? 'Stop listening' : 'Speak to Victor'}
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
        {coreNotice ?? ''}
      </p>
    </div>
  );
}
