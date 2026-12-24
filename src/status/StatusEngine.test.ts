import { describe, expect, it, vi } from 'vitest';
import { HISTORY_LIMIT, StatusEngine } from './StatusEngine.js';

const engine = (now?: () => number) =>
  new StatusEngine(now ? { now } : {});

const raise = (e: StatusEngine, code: Parameters<StatusEngine['raise']>[0]['code'], subsystem = 'thing') =>
  e.raise({ code, subsystem, description: `${code} in ${subsystem}` });

describe('the resting state', () => {
  /*
    White is an absence, not an event. There is no call that produces
    it, which is what makes it impossible to display falsely.
  */
  it('is white when nothing has happened', () => {
    expect(engine().current()).toBe('white');
    expect(engine().currentEvent()).toBeNull();
  });

  it('has no live conditions and no history', () => {
    const e = engine();
    expect(e.live()).toEqual([]);
    expect(e.history()).toEqual([]);
  });
});

describe('raising a condition', () => {
  it('becomes the current code', () => {
    const e = engine();
    raise(e, 'yellow');
    expect(e.current()).toBe('yellow');
  });

  it('records what reported it and why', () => {
    const e = engine();
    const event = e.raise({ code: 'purple', subsystem: 'voice', description: 'No speech output.' });
    expect(event).toMatchObject({ code: 'purple', subsystem: 'voice', description: 'No speech output.' });
    expect(event.resolvedAt).toBeNull();
    expect(event.acknowledgedAt).toBeNull();
  });

  it('defaults severity rather than leaving it undefined', () => {
    expect(raise(engine(), 'blue').severity).toBe('medium');
  });

  it('keeps diagnostics when given', () => {
    const e = engine();
    const event = e.raise({
      code: 'purple', subsystem: 'ai', description: 'x', diagnostics: { status: '500' },
    });
    expect(event.diagnostics).toEqual({ status: '500' });
  });

  it('gives every event its own id', () => {
    const e = engine();
    expect(raise(e, 'blue').id).not.toBe(raise(e, 'blue').id);
  });
});

describe('priority between simultaneous conditions', () => {
  it('shows the most urgent', () => {
    const e = engine();
    raise(e, 'blue');
    raise(e, 'red');
    raise(e, 'yellow');
    expect(e.current()).toBe('red');
  });

  /*
    The sphere shows one colour. Everything else is still open - a
    warning hidden behind a failure is not a warning that was handled.
  */
  it('keeps the quieter conditions live underneath', () => {
    const e = engine();
    raise(e, 'yellow');
    raise(e, 'red');
    expect(e.live().map((event) => event.code)).toEqual(['red', 'yellow']);
  });

  it('falls back to the next one when the loudest is resolved', () => {
    const e = engine();
    raise(e, 'yellow');
    const red = raise(e, 'red');
    e.resolve(red.id);
    expect(e.current()).toBe('yellow');
  });

  it('returns to white only when every condition is resolved', () => {
    const e = engine();
    const a = raise(e, 'yellow');
    const b = raise(e, 'red');
    e.resolve(b.id);
    expect(e.current()).not.toBe('white');
    e.resolve(a.id);
    expect(e.current()).toBe('white');
  });
});

describe('acknowledging is not resolving', () => {
  /* The single most important rule in this module. */
  it('leaves the condition live after it has been seen', () => {
    const e = engine();
    const event = raise(e, 'red');
    e.acknowledge(event.id);
    expect(e.current()).toBe('red');
    expect(e.live()).toHaveLength(1);
  });

  it('does not set a resolved time when acknowledged', () => {
    const e = engine();
    const event = raise(e, 'red');
    e.acknowledge(event.id);
    expect(e.history()[0]?.resolvedAt).toBeNull();
  });

  it('takes it out of the unacknowledged list only', () => {
    const e = engine();
    const event = raise(e, 'red');
    expect(e.unacknowledged()).toHaveLength(1);
    e.acknowledge(event.id);
    expect(e.unacknowledged()).toHaveLength(0);
    expect(e.live()).toHaveLength(1);
  });

  it('cannot be acknowledged twice', () => {
    const e = engine();
    const event = raise(e, 'red');
    expect(e.acknowledge(event.id)).toBe(true);
    expect(e.acknowledge(event.id)).toBe(false);
  });

  it('cannot be resolved twice', () => {
    const e = engine();
    const event = raise(e, 'red');
    expect(e.resolve(event.id)).toBe(true);
    expect(e.resolve(event.id)).toBe(false);
  });

  it('ignores an id it does not know', () => {
    const e = engine();
    expect(e.resolve('nope')).toBe(false);
    expect(e.acknowledge('nope')).toBe(false);
  });
});

describe('per-subsystem status', () => {
  it('reports each subsystem its own worst live code', () => {
    const e = engine();
    raise(e, 'yellow', 'storage');
    raise(e, 'red', 'security');
    raise(e, 'blue', 'storage');
    expect(e.bySubsystem().get('storage')).toBe('yellow');
    expect(e.bySubsystem().get('security')).toBe('red');
  });

  /* "No condition" and "a white condition" are different things. */
  it('leaves a healthy subsystem out rather than calling it white', () => {
    const e = engine();
    raise(e, 'red', 'security');
    expect(e.bySubsystem().has('camera')).toBe(false);
  });

  it('drops a subsystem once its conditions resolve', () => {
    const e = engine();
    const event = raise(e, 'yellow', 'storage');
    e.resolve(event.id);
    expect(e.bySubsystem().has('storage')).toBe(false);
  });

  it('can resolve everything one subsystem raised at once', () => {
    const e = engine();
    raise(e, 'yellow', 'storage');
    raise(e, 'blue', 'storage');
    raise(e, 'red', 'security');
    expect(e.resolveSubsystem('storage')).toBe(2);
    expect(e.live().map((event) => event.subsystem)).toEqual(['security']);
  });

  it('reports nothing resolved for a subsystem with nothing live', () => {
    expect(engine().resolveSubsystem('storage')).toBe(0);
  });
});

describe('counting and history', () => {
  it('counts live conditions by code', () => {
    const e = engine();
    raise(e, 'yellow');
    raise(e, 'yellow');
    raise(e, 'red');
    expect(e.counts().yellow).toBe(2);
    expect(e.counts().red).toBe(1);
    expect(e.counts().blue).toBe(0);
  });

  it('stops counting once resolved', () => {
    const e = engine();
    const event = raise(e, 'yellow');
    e.resolve(event.id);
    expect(e.counts().yellow).toBe(0);
  });

  it('keeps resolved events in history', () => {
    const e = engine();
    const event = raise(e, 'yellow');
    e.resolve(event.id);
    expect(e.history()).toHaveLength(1);
    expect(e.history()[0]?.resolvedAt).not.toBeNull();
  });

  it('orders history newest first', () => {
    let clock = 0;
    const e = engine(() => (clock += 10));
    raise(e, 'blue', 'first');
    raise(e, 'blue', 'second');
    expect(e.history().map((event) => event.subsystem)).toEqual(['second', 'first']);
  });

  it('bounds the history', () => {
    const e = engine();
    for (let i = 0; i < HISTORY_LIMIT + 20; i += 1) {
      const event = raise(e, 'blue');
      e.resolve(event.id);
    }
    expect(e.history().length).toBeLessThanOrEqual(HISTORY_LIMIT);
  });

  /* A live condition is never forgotten to make room. */
  it('never drops a live condition when trimming', () => {
    const e = engine();
    const live = raise(e, 'red');
    for (let i = 0; i < HISTORY_LIMIT + 20; i += 1) {
      const event = raise(e, 'blue');
      e.resolve(event.id);
    }
    expect(e.history().some((event) => event.id === live.id)).toBe(true);
    expect(e.current()).toBe('red');
  });
});

describe('telling the rest of Victor', () => {
  it('announces a raise', () => {
    const e = engine();
    const listener = vi.fn();
    e.subscribe(listener);
    raise(e, 'red');
    expect(listener).toHaveBeenCalled();
  });

  it('announces a resolve and an acknowledge', () => {
    const e = engine();
    const event = raise(e, 'red');
    const listener = vi.fn();
    e.subscribe(listener);
    e.acknowledge(event.id);
    e.resolve(event.id);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('says nothing when nothing changed', () => {
    const e = engine();
    const listener = vi.fn();
    e.subscribe(listener);
    e.resolve('nope');
    expect(listener).not.toHaveBeenCalled();
  });

  it('stops telling a listener that unsubscribed', () => {
    const e = engine();
    const listener = vi.fn();
    e.subscribe(listener)();
    raise(e, 'red');
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps going when one listener throws', () => {
    const e = engine();
    const good = vi.fn();
    e.subscribe(() => {
      throw new Error('bad');
    });
    e.subscribe(good);
    raise(e, 'red');
    expect(good).toHaveBeenCalled();
  });
});
