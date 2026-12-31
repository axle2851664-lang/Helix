import type { WhoLooks } from '../../vision/types.js';
/**
 * The reactor: what Victor can actually do, drawn as a ring.
 *
 * A HUD is where invented telemetry creeps into a project. Spinning numbers,
 * power levels, a CPU gauge that is really a sine wave - they look like the
 * reference and they mean nothing, and once one dial is decorative a user has
 * no way to know which of the others are real.
 *
 * So every segment on this ring maps to one subsystem whose availability is
 * measured elsewhere and passed in, and carries the reason in words. Nothing
 * here is computed for effect. If a segment is dark, something is genuinely
 * switched off, and the ring says which and why.
 *
 * Three states rather than two, because "works" and "does not work" cannot
 * describe browser speech recognition: it works perfectly and sends your audio
 * to Google. That belongs in its own state with the caveat attached, not
 * quietly filed under working.
 */

export type SegmentState = 'ready' | 'caveat' | 'unavailable';

/** The shape the reasoning segment needs, without importing the router here. */
export interface ReasoningSelection {
  model: string;
  local: boolean;
}

/**
 * Ask a router what would answer, in the terms this file uses.
 *
 * A tiny adapter, and it earns its place: it keeps the ring ignorant of
 * `AIRouter` while making sure the ring is fed a measurement rather than a
 * setting. The duck type is deliberate - anything that can describe its own
 * selection will do, which is what makes this testable without a router.
 */
export function describeReasoning(router: {
  describeSelection(): { model: { name: string } | null; provider: { location: string } | null };
}): ReasoningSelection | null {
  const selection = router.describeSelection();
  if (!selection.model || !selection.provider) return null;

  return { model: selection.model.name, local: selection.provider.location === 'local' };
}

export interface ReactorSegment {
  id: string;
  /** Drawn beside the ring, so colour is never the only signal. */
  label: string;
  state: SegmentState;
  /** Why it is in that state. Always present; shown on hover and to readers. */
  reason: string;
}

export interface ReactorInput {
  online: boolean;
  /** Why the web cannot be searched from here. Null when it can. */
  webBlocker: string | null;
  languageProvider: string;
  /**
   * What would actually answer, from the router. Null when nothing would.
   *
   * Distinct from `languageProvider`, which records a stated preference. This
   * segment read "REASONING: unavailable. No language provider selected."
   * while a local model was answering questions on the same screen, because a
   * preference was standing in for a measurement.
   */
  reasoning?: { model: string; local: boolean } | null;
  /** From VoiceManager, which knows what is actually loadable in this build. */
  hearingBlocker: string | null;
  hearingProvider: string;
  speechBlocker: string | null;
  /** Who would look at a picture, or why nobody can. */
  sight: WhoLooks;
  gestureProvider: string;
  memoryAllowed: boolean;
  /** False when storage is session-only, e.g. private browsing. */
  durableStorage: boolean;
  projectCount: number;
  searchableFiles: number;
}

/**
 * Turn measured state into the ring.
 *
 * The order is fixed, so a segment does not move between renders - a dial that
 * changes position is unreadable at a glance.
 */
export function reactorSegments(input: ReactorInput): ReactorSegment[] {
  return [
    {
      id: 'reason',
      label: 'REASONING',
      // Lit only when something would genuinely answer. This was hard-coded
      // to `unavailable` in both branches, which was true when nothing could
      // run and became a lie the moment a local model could - the segment
      // stayed dark while that model answered.
      ...(input.reasoning
        ? {
            state: 'ready' as const,
            reason: input.reasoning.local
              ? `${input.reasoning.model}, running on this machine. Nothing you say leaves it.`
              : `${input.reasoning.model} is answering.`,
          }
        : input.languageProvider === 'none'
          ? { state: 'unavailable' as const, reason: 'No language provider selected.' }
          : {
              state: 'unavailable' as const,
              reason: 'A provider is selected, but nothing is reachable to run it.',
            }),
    },
    {
      id: 'hearing',
      label: 'HEARING',
      ...hearingState(input),
    },
    {
      id: 'speech',
      label: 'SPEECH',
      ...(input.speechBlocker === null
        ? { state: 'ready' as const, reason: 'Speech output is available.' }
        : { state: 'unavailable' as const, reason: input.speechBlocker }),
    },
    {
      id: 'sight',
      label: 'SIGHT',
      ...('looker' in input.sight
        ? { state: 'ready' as const, reason: input.sight.looker.local ? `${input.sight.looker.name}. No picture leaves it.` : `${input.sight.looker.name}. He asks before a picture is sent, unless you turned that off.` }
        : { state: 'unavailable' as const, reason: input.sight.reason }),
    },
    {
      id: 'hands',
      label: 'HANDS',
      // It is turned on from its own screen. The provider in Settings is read by
      // nothing, and this used to call it switched off because of it.
      state: 'caveat' as const,
      reason: 'MediaPipe runs on this machine, and needs the camera switched on.',
    },
    {
      id: 'memory',
      label: 'MEMORY',
      ...memoryState(input),
    },
    {
      id: 'files',
      label: 'FILES',
      ...filesState(input),
    },
    {
      id: 'reach',
      label: 'REACH',
      // In the web build the page cannot reach an outside origin at all. That is
      // not a missing key and not a setting, and calling it "not configured"
      // would invite someone to look for a configuration that would not help.
      // The desktop app can, and this went on saying that it could not.
      ...(input.webBlocker === null
        ? input.online
          ? { state: 'ready' as const, reason: 'He can search the web and read pages, with no account needed.' }
          : { state: 'unavailable' as const, reason: 'This machine is offline.' }
        : { state: 'unavailable' as const, reason: input.online ? `The machine is online, but the web is out of reach. ${input.webBlocker}` : 'Offline, and this build could not reach an outside origin in any case.' }),
    },
  ];
}

function hearingState(input: ReactorInput): { state: SegmentState; reason: string } {
  if (input.hearingBlocker !== null) {
    return { state: 'unavailable', reason: input.hearingBlocker };
  }
  if (input.hearingProvider === 'browser') {
    return {
      state: 'caveat',
      reason: 'Browser speech works, and sends your audio to Google to do it.',
    };
  }
  return { state: 'ready', reason: 'Whisper, running on this machine. No audio leaves it.' };
}

function memoryState(input: ReactorInput): { state: SegmentState; reason: string } {
  if (!input.memoryAllowed) {
    return { state: 'unavailable', reason: 'Long-term memory is switched off in Settings.' };
  }
  if (!input.durableStorage) {
    return {
      state: 'caveat',
      reason: 'Storage is session-only here, so anything kept is lost when this tab closes.',
    };
  }
  return { state: 'ready', reason: 'Kept on this machine, and only what you ask for.' };
}

function filesState(input: ReactorInput): { state: SegmentState; reason: string } {
  if (input.projectCount === 0) {
    return { state: 'unavailable', reason: 'No projects yet, so there is nothing to search.' };
  }
  if (input.searchableFiles === 0) {
    return {
      state: 'caveat',
      reason: 'Projects exist, but no file has yielded searchable text yet.',
    };
  }
  return { state: 'ready', reason: 'Indexed and searchable, without a model or a network.' };
}

/* ------------------------------------------------------------------ */
/* Geometry. Separated out because arc maths fails silently: a wrong  */
/* sweep flag draws a plausible ring that is subtly inside out.       */
/* ------------------------------------------------------------------ */

/*
 * The SVG arc geometry that used to live here - polarToCartesian,
 * segmentAngles, describeArc - went with the capability ring it drew. The
 * segments themselves stayed: they are measurements, and they now light the
 * latitude bands of the sphere in Core.tsx rather than a ring of arcs around
 * it. Deleting the drawing kept the reading.
 */
