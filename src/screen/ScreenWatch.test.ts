import { beforeEach, describe, expect, it } from 'vitest';

import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';

import { ScreenMemory } from './ScreenMemory.js';
import { ScreenWatch, type CapturedFrame, type ScreenPort } from './ScreenWatch.js';
import type { Foreground, PasswordProbe } from './policy.js';

class FakeScreen implements ScreenPort {
  available = true;
  foreground: Foreground = { app: 'notepad.exe', title: 'Untitled' };
  password: PasswordProbe = 'clear';
  found = 0;
  painted = 0;
  grabs = 0;
  looks = 0;
  returnsNothing = false;
  at = 1000;

  async look(): Promise<{ foreground: Foreground; password: PasswordProbe }> {
    this.looks += 1;
    return { foreground: this.foreground, password: this.password };
  }

  async grab(): Promise<CapturedFrame | null> {
    this.grabs += 1;
    if (this.returnsNothing) return null;
    return {
      png: 'aGk=',
      width: 100,
      height: 100,
      found: this.found,
      painted: this.painted,
      at: this.at,
    };
  }
}

describe('ScreenWatch', () => {
  let store: MemoryKeyValueStore;
  let memory: ScreenMemory;
  let port: FakeScreen;
  let watch: ScreenWatch;
  let now: number;

  beforeEach(() => {
    store = new MemoryKeyValueStore();
    memory = new ScreenMemory({ store });
    port = new FakeScreen();
    now = 1000;
    watch = new ScreenWatch({ port, memory, clock: () => now, minGapMs: 2000 });
  });

  it('is off, and takes nothing, until it is switched on', async () => {
    await watch.tick();
    expect(port.grabs).toBe(0);
    expect(watch.latest()).toBeNull();
    expect((await watch.state()).enabled).toBe(false);
  });

  it('does not even probe the screen while it is off', async () => {
    // The cheap probe reads the focused control. Running it while the
    // feature is off would be looking, just without keeping anything.
    await watch.tick();
    expect(port.looks).toBe(0);
  });

  it('takes a frame once it is on and nothing objects', async () => {
    await watch.setEnabled(true);
    await watch.tick();
    expect(port.grabs).toBe(1);
    expect(watch.latest()?.png).toBe('aGk=');
    expect((await watch.state()).looking).toBe(true);
  });

  it('takes nothing while focus is in a password box', async () => {
    await watch.setEnabled(true);
    port.password = 'in-a-password-field';
    await watch.tick();
    expect(port.grabs).toBe(0);
    expect((await watch.state()).reason).toContain('password box');
  });

  it('takes nothing when it could not check for a password box', async () => {
    await watch.setEnabled(true);
    port.password = 'unavailable';
    await watch.tick();
    expect(port.grabs).toBe(0);
  });

  it('takes nothing in an application that is never looked at', async () => {
    await watch.setEnabled(true);
    port.foreground = { app: '1password.exe', title: '' };
    await watch.tick();
    expect(port.grabs).toBe(0);
  });

  it('drops a frame whose password boxes were not all covered', async () => {
    await watch.setEnabled(true);
    port.found = 3;
    port.painted = 2;
    await watch.tick();
    expect(watch.latest()).toBeNull();
    expect((await watch.state()).reason).toContain('3 areas to cover, 2 covered');
  });

  it('keeps a frame where every password box was covered', async () => {
    await watch.setEnabled(true);
    port.found = 2;
    port.painted = 2;
    await watch.tick();
    expect(watch.latest()).not.toBeNull();
  });

  it('lets go of the frame it was holding the moment it is refused', async () => {
    await watch.setEnabled(true);
    await watch.tick();
    expect(watch.latest()).not.toBeNull();
    port.password = 'in-a-password-field';
    now += 5000;
    await watch.tick();
    expect(watch.latest()).toBeNull();
    expect((await watch.state()).looking).toBe(false);
  });

  it('holds only the newest frame, never a collection', async () => {
    await watch.setEnabled(true);
    await watch.tick();
    const first = watch.latest();
    now += 5000;
    port.at = now;
    await watch.tick();
    expect(watch.latest()).not.toBe(first);
    expect(watch.latest()?.at).toBe(now);
  });

  it('will not take frames faster than the gap allows', async () => {
    await watch.setEnabled(true);
    await watch.tick();
    now += 500;
    await watch.tick();
    expect(port.grabs).toBe(1);
    now += 2000;
    port.at = now;
    await watch.tick();
    expect(port.grabs).toBe(2);
  });

  it('stops and lets go when paused, without switching off', async () => {
    await watch.setEnabled(true);
    await watch.tick();
    watch.pause();
    expect(watch.latest()).toBeNull();
    const state = await watch.state();
    expect(state.paused).toBe(true);
    expect(state.enabled).toBe(true);
    expect(state.looking).toBe(false);
    now += 5000;
    await watch.tick();
    expect(port.grabs).toBe(1);
  });

  it('starts looking again when resumed', async () => {
    await watch.setEnabled(true);
    watch.pause();
    watch.resume();
    now += 5000;
    port.at = now;
    await watch.tick();
    expect(port.grabs).toBe(1);
  });

  it('lets go of everything when it is switched off', async () => {
    await watch.setEnabled(true);
    await watch.tick();
    await watch.setEnabled(false);
    expect(watch.latest()).toBeNull();
    expect((await watch.state()).looking).toBe(false);
  });

  it('says so and takes nothing where the build cannot see the screen', async () => {
    port.available = false;
    await watch.setEnabled(true);
    await watch.tick();
    expect(port.grabs).toBe(0);
    expect((await watch.state()).reason).toContain('cannot see the screen');
  });

  it('tells a listener when the indicator should change', async () => {
    const seen: boolean[] = [];
    watch.subscribe((state) => seen.push(state.looking));
    await watch.setEnabled(true);
    await watch.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toContain(true);
    watch.pause();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen.at(-1)).toBe(false);
  });

  it('does not read the switch from a field that could go stale', async () => {
    await watch.setEnabled(true);
    await watch.tick();
    expect(port.grabs).toBe(1);
    // Turned off behind the watch's back, as a second window would.
    await memory.setEnabled(false);
    now += 5000;
    await watch.tick();
    expect(port.grabs).toBe(1);
  });
});
