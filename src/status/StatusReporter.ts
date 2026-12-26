import type { EventBus } from '../core/EventBus.js';
import type { StatusEngine, StatusEvent } from './StatusEngine.js';

/**
 * Turning things that actually happened into status codes.
 *
 * The brief's hardest line is "never display a status that isn't
 * connected to a real condition", and this is the module where that is
 * either kept or broken. Every code raised here comes from an event
 * some subsystem emitted about itself. There is no timer that invents
 * a colour, no heuristic, and no code that exists only so the set
 * looks complete.
 *
 * A CONSEQUENCE WORTH STATING: some codes will be rare and GREEN may
 * never appear at all, because nothing in Victor currently detects
 * conflicting information. That is the correct outcome. A green that
 * fired on something approximate would be worse than a green that
 * never fires, because you would learn to distrust it and then
 * distrust the others.
 *
 * CONDITIONS VERSUS INCIDENTS, and why resolution differs:
 *
 * A CONDITION is a state - offline, disk low, waiting for consent. It
 * has an inverse event, so this module resolves it when that arrives.
 * Victor returns to white by himself because the thing genuinely
 * ended.
 *
 * An INCIDENT is something that happened once - a failed voice check,
 * a generation that died. There is no inverse event, so nothing here
 * can honestly declare it over. It stays live until a person marks it
 * resolved on the dashboard, which means "I have dealt with this" and
 * is a different statement from acknowledging, which only means "I
 * have seen this".
 */

export interface ReporterOptions {
  bus: EventBus;
  engine: StatusEngine;
}

export function reportStatus({ bus, engine }: ReporterOptions): () => void {
  /** Live condition events, by the key that will clear them. */
  const conditions = new Map<string, StatusEvent>();

  /*
    Takes a factory, not an event. Passing `engine.raise(...)` as an
    argument raises it before this function can check the key, so the
    row is created and then thrown away - the de-duplication silently
    does nothing and identical rows stack up anyway.
  */
  const openCondition = (key: string, raise: () => StatusEvent): void => {
    // One condition per key. Re-raising the same ongoing state would
    // stack identical rows the person has to dismiss one by one.
    if (conditions.has(key)) return;
    conditions.set(key, raise());
  };

  const closeCondition = (key: string): void => {
    const event = conditions.get(key);
    if (!event) return;
    conditions.delete(key);
    engine.resolve(event.id);
  };

  const stops: Array<() => void> = [
    // --- RED: security -------------------------------------------------
    /*
      A voice that did not match. This is the security code because
      that is what it is: either the microphone heard somebody else,
      or it heard you and got it wrong. Both are worth saying.
    */
    bus.on('VOICE_CHALLENGED', ({ reason }) => {
      engine.raise({
        code: 'red',
        subsystem: 'voice identity',
        description: 'A voice did not match the enrolled one, so the passcode was requested.',
        severity: 'high',
        diagnostics: { reason },
      });
    }),

    bus.on('VOICE_LOCKED', ({ reason }) => {
      engine.raise({
        code: 'red',
        subsystem: 'voice identity',
        description: 'The passcode was wrong after a voice challenge, and Victor locked.',
        severity: 'high',
        diagnostics: { reason },
      });
    }),

    // --- PURPLE: a subsystem failed -------------------------------------
    bus.on('SETTINGS_PERSISTENCE_LOST', ({ reason }) => {
      engine.raise({
        code: 'purple',
        subsystem: 'settings',
        description: 'Settings cannot be saved, so changes will not survive a restart.',
        severity: 'high',
        diagnostics: { reason },
      });
    }),

    bus.on('MODEL_GENERATION_FAILED', ({ jobId, reason }) => {
      engine.raise({
        code: 'purple',
        subsystem: 'model generation',
        description: 'A model generation job failed.',
        diagnostics: { jobId, reason },
      });
    }),

    /*
      No usable model is a failure, not a warning: Victor cannot answer
      at all. Raised only when the probe reports zero, and resolved the
      moment any provider reports one - a condition, because it has a
      genuine inverse.
    */
    bus.on('AI_MODELS_REGISTERED', ({ provider, usable }) => {
      const key = `ai:${provider}`;
      if (usable > 0) {
        closeCondition(key);
        return;
      }
      openCondition(key, () =>
        engine.raise({
          code: 'purple',
          subsystem: `inference (${provider})`,
          description: `${provider} reported no usable models.`,
          severity: 'high',
        }),
      );
    }),

    // --- ORANGE: Victor is stopped, waiting for you ---------------------
    bus.on('CONSENT_PENDING', ({ pending, what }) => {
      // One question is on screen at a time, so there is one condition, and the
      // last answer ends it. It was kept under the question's name, and the
      // question goes away without one, so every answered card left its code
      // behind.
      const key = 'consent';
      closeCondition(key);
      if (!pending) return;
      openCondition(key, () =>
        engine.raise({
          code: 'orange',
          subsystem: 'approval',
          description: `Victor is waiting for your approval: ${what}.`,
          severity: 'high',
        }),
      );
    }),

    // --- BLACK / ORANGE: how an action was refused ----------------------
    /*
      One event, two codes, decided by the reason. A refusal for want of
      permission is BLACK - a wall, and the dashboard should talk about
      authorisation. Something that needs approval with nobody there to ask is
      ORANGE - not a wall at all, just Victor waiting.

      Being told no is neither. It is an answer, and raising an alert about
      the person's own answer would teach them to ignore alerts.
    */
    bus.on('ACTION_PERFORMED', ({ action, status, reason }) => {
      if (status !== 'refused' || reason === undefined) return;

      if (reason === 'cannot-ask') {
        engine.raise({
          code: 'orange',
          subsystem: 'actions',
          description: `${action} stopped because it needs your say-so.`,
        });
        return;
      }

      if (reason === 'permission') {
        engine.raise({
          code: 'black',
          subsystem: 'actions',
          description: `${action} is not permitted.`,
          diagnostics: { reason },
        });
      }
    }),

    // --- GREEN: something needs your eye --------------------------------
    /*
      Raised only where ambiguity was genuinely DETECTED. Victor found
      several files that match closely enough that choosing would be a
      coin flip, and said so rather than guessing - which is exactly
      "review required".

      This is the only green source there is. Nothing else in Victor
      detects conflicting information, and inventing a second one so
      the code fires more often would make the code mean less.
    */
    bus.on('REVIEW_REQUIRED', ({ subsystem, what, options }) => {
      engine.raise({
        code: 'green',
        subsystem,
        description: `${what}. Victor will not choose for you.`,
        severity: 'low',
        diagnostics: { options: String(options) },
      });
    }),

    // --- BLUE: something finished ---------------------------------------
    /*
      A real completion worth knowing about.

      Deliberately NOT wired to background jobs. You asked for those
      to run "without showing me, unless i ask it to", and an alert
      when one finishes is showing you. They stay behind the quiet
      count in the top bar, which is where you said to put them.
    */
    bus.on('MODEL_GENERATION_COMPLETED', ({ jobId, outputPath }) => {
      engine.raise({
        code: 'blue',
        subsystem: 'model generation',
        description: 'A model finished generating.',
        severity: 'low',
        diagnostics: { jobId, outputPath },
      });
    }),

    // --- YELLOW: developing problems ------------------------------------
    bus.on('DISK_PRESSURE', ({ level, message, cleared }) => {
      engine.raise({
        code: 'yellow',
        subsystem: 'storage',
        description: message,
        severity: level === 'critical' ? 'high' : 'medium',
        diagnostics: { level, cleared: String(cleared) },
      });
    }),

    /*
      Offline is a condition with a real inverse, so Victor goes back
      to white by himself when the network returns - no one has to
      dismiss it.
    */
    bus.on('CONNECTIVITY_CHANGED', ({ mode }) => {
      const key = 'connectivity';
      if (mode === 'online') {
        closeCondition(key);
        return;
      }
      openCondition(key, () =>
        engine.raise({
          code: 'yellow',
          subsystem: 'network',
          description: 'Victor is offline, so anything needing the cloud will not answer.',
        }),
      );
    }),
  ];

  return () => {
    for (const stop of stops) stop();
  };
}
