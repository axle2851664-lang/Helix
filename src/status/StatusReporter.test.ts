import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { StatusEngine } from './StatusEngine.js';
import { reportStatus } from './StatusReporter.js';

function setup() {
  const bus = new EventBus();
  const engine = new StatusEngine();
  const stop = reportStatus({ bus, engine });
  return { bus, engine, stop };
}

describe('nothing invented', () => {
  /* The brief's hardest line, and the easiest to break by accident. */
  it('is white until something actually reports a condition', () => {
    const { engine } = setup();
    expect(engine.current()).toBe('white');
    expect(engine.live()).toEqual([]);
  });

  it('raises nothing for events that are not problems', () => {
    const { bus, engine } = setup();
    bus.emit('CAMERA_STARTED', { deviceId: null });
    bus.emit('MEMORY_SAVED', { memoryId: 'm1', category: 'fact' });
    expect(engine.current()).toBe('white');
  });

  it('stops listening once torn down', () => {
    const { bus, engine, stop } = setup();
    stop();
    bus.emit('VOICE_CHALLENGED', { reason: 'pitch' });
    expect(engine.current()).toBe('white');
  });
});

describe('red: security', () => {
  it('raises on a voice that did not match', () => {
    const { bus, engine } = setup();
    bus.emit('VOICE_CHALLENGED', { reason: 'pitch mismatch' });
    expect(engine.current()).toBe('red');
    expect(engine.currentEvent()?.subsystem).toBe('voice identity');
  });

  it('keeps the reason as a diagnostic rather than in the description', () => {
    const { bus, engine } = setup();
    bus.emit('VOICE_CHALLENGED', { reason: 'pitch mismatch' });
    expect(engine.currentEvent()?.diagnostics).toEqual({ reason: 'pitch mismatch' });
  });

  it('raises on a lockout', () => {
    const { bus, engine } = setup();
    bus.emit('VOICE_LOCKED', { reason: 'wrong passcode' });
    expect(engine.current()).toBe('red');
  });

  /* An incident has no inverse event, so nothing here may close it. */
  it('does not clear a security incident by itself', () => {
    const { bus, engine } = setup();
    bus.emit('VOICE_CHALLENGED', { reason: 'x' });
    bus.emit('VOICE_CHALLENGED', { reason: 'y' });
    expect(engine.live()).toHaveLength(2);
    expect(engine.current()).toBe('red');
  });
});

describe('purple: a subsystem failed', () => {
  it('raises when settings cannot be saved', () => {
    const { bus, engine } = setup();
    bus.emit('SETTINGS_PERSISTENCE_LOST', { reason: 'disk full' });
    expect(engine.current()).toBe('purple');
  });

  it('raises when a provider has no usable model', () => {
    const { bus, engine } = setup();
    bus.emit('AI_MODELS_REGISTERED', { provider: 'mistral', usable: 0, chosen: null });
    expect(engine.current()).toBe('purple');
  });

  /* A condition with a real inverse: Victor clears it himself. */
  it('clears itself once that provider reports a usable model', () => {
    const { bus, engine } = setup();
    bus.emit('AI_MODELS_REGISTERED', { provider: 'mistral', usable: 0, chosen: null });
    bus.emit('AI_MODELS_REGISTERED', { provider: 'mistral', usable: 3, chosen: 'x' });
    expect(engine.current()).toBe('white');
  });

  it('does not stack while the same provider stays broken', () => {
    const { bus, engine } = setup();
    bus.emit('AI_MODELS_REGISTERED', { provider: 'mistral', usable: 0, chosen: null });
    bus.emit('AI_MODELS_REGISTERED', { provider: 'mistral', usable: 0, chosen: null });
    expect(engine.live()).toHaveLength(1);
  });

  it('tracks providers separately', () => {
    const { bus, engine } = setup();
    bus.emit('AI_MODELS_REGISTERED', { provider: 'mistral', usable: 0, chosen: null });
    bus.emit('AI_MODELS_REGISTERED', { provider: 'ollama', usable: 0, chosen: null });
    bus.emit('AI_MODELS_REGISTERED', { provider: 'mistral', usable: 2, chosen: 'x' });
    expect(engine.live()).toHaveLength(1);
    expect(engine.currentEvent()?.subsystem).toContain('ollama');
  });
});

describe('orange: waiting for you', () => {
  it('raises while consent is pending', () => {
    const { bus, engine } = setup();
    bus.emit('CONSENT_PENDING', { pending: true, what: 'deleting a note' });
    expect(engine.current()).toBe('orange');
  });

  it('clears when the consent question goes away', () => {
    const { bus, engine } = setup();
    bus.emit('CONSENT_PENDING', { pending: true, what: 'deleting a note' });
    // As the gate really sends it: the question has gone, and so has its name.
    bus.emit('CONSENT_PENDING', { pending: false, what: '' });
    expect(engine.current()).toBe('white');
  });

  it('does not raise an alert about being told no', () => {
    const { bus, engine } = setup();
    bus.emit('ACTION_PERFORMED', { action: 'notepad.delete', status: 'refused', reason: 'not-confirmed' });
    expect(engine.current()).toBe('white');
  });

  it('raises when an action needs approval and nobody can be asked', () => {
    const { bus, engine } = setup();
    bus.emit('ACTION_PERFORMED', { action: 'notepad.delete', status: 'refused', reason: 'cannot-ask' });
    expect(engine.current()).toBe('orange');
  });
});

describe('black: restricted', () => {
  /* One event, two codes: a wall and a pause are different things. */
  it('raises when an action was not permitted', () => {
    const { bus, engine } = setup();
    bus.emit('ACTION_PERFORMED', { action: 'computer.reveal', status: 'refused', reason: 'permission' });
    expect(engine.current()).toBe('black');
  });

  it('does not confuse a refusal for permission with one for confirmation', () => {
    const { bus, engine } = setup();
    bus.emit('ACTION_PERFORMED', { action: 'a', status: 'refused', reason: 'cannot-ask' });
    bus.emit('ACTION_PERFORMED', { action: 'b', status: 'refused', reason: 'permission' });
    const codes = engine.live().map((event) => event.code);
    expect(codes).toContain('orange');
    expect(codes).toContain('black');
  });

  it('raises nothing for an action that succeeded', () => {
    const { bus, engine } = setup();
    bus.emit('ACTION_PERFORMED', { action: 'a', status: 'ok' });
    expect(engine.current()).toBe('white');
  });

  it('raises nothing for a refusal with no reason given', () => {
    const { bus, engine } = setup();
    bus.emit('ACTION_PERFORMED', { action: 'a', status: 'refused' });
    expect(engine.current()).toBe('white');
  });
});

describe('yellow: developing problems', () => {
  it('raises on disk pressure, with the message as given', () => {
    const { bus, engine } = setup();
    bus.emit('DISK_PRESSURE', { level: 'low', message: 'Storage is running low.', cleared: 0 });
    expect(engine.current()).toBe('yellow');
    expect(engine.currentEvent()?.description).toBe('Storage is running low.');
  });

  it('marks critical pressure as more severe', () => {
    const { bus, engine } = setup();
    bus.emit('DISK_PRESSURE', { level: 'critical', message: 'Almost full.', cleared: 4 });
    expect(engine.currentEvent()?.severity).toBe('high');
  });

  it('raises while offline and clears when back', () => {
    const { bus, engine } = setup();
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'offline' });
    expect(engine.current()).toBe('yellow');
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'online' });
    expect(engine.current()).toBe('white');
  });

  it('does not stack while it stays offline', () => {
    const { bus, engine } = setup();
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'offline' });
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'offline' });
    expect(engine.live()).toHaveLength(1);
  });
});

describe('several at once', () => {
  it('shows the most urgent and keeps the rest', () => {
    const { bus, engine } = setup();
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'offline' });
    bus.emit('CONSENT_PENDING', { pending: true, what: 'x' });
    bus.emit('VOICE_CHALLENGED', { reason: 'y' });

    expect(engine.current()).toBe('red');
    expect(engine.live().map((e) => e.code)).toEqual(['red', 'orange', 'yellow']);
  });

  /* Clearing the loudest must reveal what was underneath, not white. */
  it('falls back through the codes as each clears', () => {
    const { bus, engine } = setup();
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'offline' });
    bus.emit('CONSENT_PENDING', { pending: true, what: 'x' });

    expect(engine.current()).toBe('orange');
    bus.emit('CONSENT_PENDING', { pending: false, what: 'x' });
    expect(engine.current()).toBe('yellow');
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'online' });
    expect(engine.current()).toBe('white');
  });

  it('keeps each subsystem its own status', () => {
    const { bus, engine } = setup();
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'offline' });
    bus.emit('VOICE_CHALLENGED', { reason: 'y' });
    const map = engine.bySubsystem();
    expect(map.get('network')).toBe('yellow');
    expect(map.get('voice identity')).toBe('red');
  });
});

describe('green: review required', () => {
  /*
    The only honest green source. Victor found several files that
    match closely enough that choosing would be a coin flip, and said
    so - which is exactly what "review required" means.
  */
  it('raises when Victor refuses to choose between matches', () => {
    const { bus, engine } = setup();
    bus.emit('REVIEW_REQUIRED', { subsystem: 'files', what: 'more than one file matches "tax"', options: 2 });
    expect(engine.current()).toBe('green');
    expect(engine.currentEvent()?.description).toContain('will not choose for you');
  });

  it('keeps how many options there were', () => {
    const { bus, engine } = setup();
    bus.emit('REVIEW_REQUIRED', { subsystem: 'files', what: 'x', options: 3 });
    expect(engine.currentEvent()?.diagnostics).toEqual({ options: '3' });
  });

  it('sits below a warning, being the quieter of the two', () => {
    const { bus, engine } = setup();
    bus.emit('REVIEW_REQUIRED', { subsystem: 'files', what: 'x', options: 2 });
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'offline' });
    expect(engine.current()).toBe('yellow');
    expect(engine.live().map((e) => e.code)).toContain('green');
  });
});

describe('blue: something finished', () => {
  it('raises when a generation completes', () => {
    const { bus, engine } = setup();
    bus.emit('MODEL_GENERATION_COMPLETED', { jobId: 'j1', outputPath: '/out.glb' });
    expect(engine.current()).toBe('blue');
  });

  /*
    Finishing is news; starting is not. Something beginning is
    Victor getting on with what he was told to do, and a code for
    that would fire constantly and mean nothing.
  */
  it('says nothing when a job merely starts', () => {
    const { bus, engine } = setup();
    bus.emit('MODEL_GENERATION_STARTED', { jobId: 'j1', sourceFile: '/in.png' });
    expect(engine.current()).toBe('white');
  });

  /*
    Background work is deliberately absent from this list. Vice asked
    for it to run "without showing me", and an alert when one finishes
    is showing them.
  */
  it('is not raised by background work finishing', () => {
    const { engine } = setup();
    expect(engine.live().some((e) => e.subsystem.includes('background'))).toBe(false);
  });

  it('is the quietest thing live', () => {
    const { bus, engine } = setup();
    bus.emit('MODEL_GENERATION_COMPLETED', { jobId: 'j1', outputPath: '/out.glb' });
    bus.emit('REVIEW_REQUIRED', { subsystem: 'files', what: 'x', options: 2 });
    expect(engine.current()).toBe('green');
  });
});

/*
  The transitions named in the brief, asserted as sequences rather
  than as single states. A code that arrives correctly but never
  leaves is a different fault from one that never arrives, and only
  a sequence catches it.
*/
describe('status transitions', () => {
  const sequence = (e: ReturnType<typeof setup>['engine']) => e.current();

  it('white to blue to white', () => {
    const { bus, engine } = setup();
    expect(sequence(engine)).toBe('white');
    bus.emit('MODEL_GENERATION_COMPLETED', { jobId: 'j', outputPath: '/x' });
    expect(sequence(engine)).toBe('blue');
    engine.resolve(engine.currentEvent()!.id);
    expect(sequence(engine)).toBe('white');
  });

  it('white to yellow to white, cleared by the condition ending', () => {
    const { bus, engine } = setup();
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'offline' });
    expect(sequence(engine)).toBe('yellow');
    bus.emit('CONNECTIVITY_CHANGED', { mode: 'online' });
    expect(sequence(engine)).toBe('white');
  });

  it('white to purple to white', () => {
    const { bus, engine } = setup();
    bus.emit('AI_MODELS_REGISTERED', { provider: 'mistral', usable: 0, chosen: null });
    expect(sequence(engine)).toBe('purple');
    bus.emit('AI_MODELS_REGISTERED', { provider: 'mistral', usable: 2, chosen: 'x' });
    expect(sequence(engine)).toBe('white');
  });

  it('white to orange to white', () => {
    const { bus, engine } = setup();
    bus.emit('CONSENT_PENDING', { pending: true, what: 'deleting' });
    expect(sequence(engine)).toBe('orange');
    bus.emit('CONSENT_PENDING', { pending: false, what: 'deleting' });
    expect(sequence(engine)).toBe('white');
  });

  it('white to red, and NOT back to white on acknowledgement alone', () => {
    const { bus, engine } = setup();
    bus.emit('VOICE_CHALLENGED', { reason: 'pitch' });
    expect(sequence(engine)).toBe('red');
    engine.acknowledge(engine.currentEvent()!.id);
    expect(sequence(engine)).toBe('red');
    engine.resolve(engine.live()[0]!.id);
    expect(sequence(engine)).toBe('white');
  });
});
