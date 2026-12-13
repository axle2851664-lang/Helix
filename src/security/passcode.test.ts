import { beforeEach, describe, expect, it } from 'vitest';
import { Passcode, FREE_ATTEMPTS, ITERATIONS, MIN_LENGTH } from './passcode.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { Logger } from '../core/Logger.js';

/**
 * The lock on the front of Victor.
 *
 * What is asserted here is mostly what must NOT happen: the password must not
 * be stored, must not be recoverable from what is stored, must not be
 * guessable at speed, and must not survive a restart as an unlocked state.
 */

describe('Passcode', () => {
  let store: MemoryKeyValueStore;
  let clock: number;
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });

  const make = (sessionMs?: number) =>
    new Passcode({
      store,
      logger,
      now: () => clock,
      ...(sessionMs !== undefined ? { sessionMs } : {}),
    });

  beforeEach(() => {
    store = new MemoryKeyValueStore();
    clock = 1_700_000_000_000;
  });

  describe('what gets stored', () => {
    /** The whole point. Nothing recoverable may be written down. */
    it('never stores the password, in any field', async () => {
      const lock = make();
      await lock.set('correct horse battery');

      const record = await store.get<Record<string, unknown>>('security', 'passcode');
      const serialised = JSON.stringify(record);
      expect(serialised).not.toContain('correct horse battery');
      expect(serialised).not.toContain('correct');
      // And what is there is a hash with its parameters, so it can be upgraded.
      expect(record?.['algorithm']).toBe('PBKDF2-SHA256');
      expect(record?.['iterations']).toBe(ITERATIONS);
      expect(typeof record?.['salt']).toBe('string');
      expect(typeof record?.['hash']).toBe('string');
    });

    /** Two people with the same passcode must not share a hash. */
    it('salts each passcode, so identical ones hash differently', async () => {
      const first = make();
      await first.set('the same passcode');
      const one = await store.get<{ hash: string; salt: string }>('security', 'passcode');

      store = new MemoryKeyValueStore();
      const second = make();
      await second.set('the same passcode');
      const two = await store.get<{ hash: string; salt: string }>('security', 'passcode');

      expect(one?.salt).not.toBe(two?.salt);
      expect(one?.hash).not.toBe(two?.hash);
    });

    /**
     * A backup leaves the machine - onto a USB stick, by this project's own
     * design - so a credential artefact must not be able to travel on one.
     */
    it('lives in a namespace that backups cannot carry', async () => {
      const { isArchivable } = await import('../backup/archive.js');
      expect(isArchivable('security')).toBe(false);
    });
  });

  describe('setting and verifying', () => {
    it('accepts the right passcode and refuses a wrong one', async () => {
      const lock = make();
      await lock.set('open sesame please');

      expect(await lock.unlock('open sesame please')).toEqual({ ok: true });
      lock.lock();
      expect(await lock.unlock('open sesame pleas')).toMatchObject({ ok: false, reason: 'wrong' });
    });

    it('says so when no passcode is set rather than letting anything through', async () => {
      expect(await make().unlock('anything')).toEqual({ ok: false, reason: 'not-set' });
      expect(await make().isSet()).toBe(false);
    });

    it('refuses a passcode too short to be worth hashing', async () => {
      await expect(make().set('a'.repeat(MIN_LENGTH - 1))).rejects.toThrow(/at least/i);
    });

    /**
     * Anything that could call `set` on an existing lock could silently take
     * it over, so changing requires knowing.
     */
    it('will not silently replace an existing passcode', async () => {
      const lock = make();
      await lock.set('the first one');
      await expect(lock.set('a different one')).rejects.toThrow(/already set/i);
    });
  });

  describe('changing and removing', () => {
    it('changes with the current passcode and then only accepts the new one', async () => {
      const lock = make();
      await lock.set('the first one');
      await lock.change('the first one', 'the second one');

      lock.lock();
      expect(await lock.unlock('the second one')).toEqual({ ok: true });
      lock.lock();
      expect(await lock.unlock('the first one')).toMatchObject({ ok: false, reason: 'wrong' });
    });

    it('refuses to change or remove without the current one', async () => {
      const lock = make();
      await lock.set('the real one');
      await expect(lock.change('a guess', 'something new')).rejects.toThrow(/not the current/i);
      await expect(lock.remove('a guess')).rejects.toThrow(/not the current/i);
      expect(await lock.isSet()).toBe(true);
    });

    it('removes the lock entirely when given the current one', async () => {
      const lock = make();
      await lock.set('the real one');
      await lock.remove('the real one');

      expect(await lock.isSet()).toBe(false);
      expect(lock.unlocked).toBe(false);
    });
  });

  describe('guessing at speed', () => {
    it('waits after a few wrong attempts, and waits longer after more', async () => {
      const lock = make();
      await lock.set('the real one');

      for (let attempt = 0; attempt < FREE_ATTEMPTS; attempt += 1) {
        expect(await lock.unlock('wrong')).toMatchObject({ reason: 'wrong' });
      }

      const first = await lock.unlock('wrong');
      expect(first).toMatchObject({ ok: false, reason: 'too-many' });
      const firstWait = (first as { retryAfterMs: number }).retryAfterMs;
      expect(firstWait).toBeGreaterThan(0);

      // Still waiting: an attempt during the penalty does not reset it.
      expect(await lock.unlock('the real one')).toMatchObject({ reason: 'too-many' });

      clock += firstWait;
      const second = await lock.unlock('wrong');
      expect((second as { retryAfterMs: number }).retryAfterMs).toBeGreaterThan(firstWait);
    });

    /**
     * The penalty is persisted, so closing Victor mid-guess does not hand the
     * guesser a fresh allowance - which would make the delay decorative.
     */
    it('remembers the penalty across a restart', async () => {
      const first = make();
      await first.set('the real one');
      for (let attempt = 0; attempt <= FREE_ATTEMPTS; attempt += 1) await first.unlock('wrong');

      const second = make();
      expect(await second.unlock('the real one')).toMatchObject({ reason: 'too-many' });
    });

    it('clears the penalty once the right passcode is given', async () => {
      const lock = make();
      await lock.set('the real one');
      await lock.unlock('wrong');
      await lock.unlock('wrong');

      expect(await lock.unlock('the real one')).toEqual({ ok: true });

      const record = await store.get<{ failures: number }>('security', 'passcode');
      expect(record?.failures).toBe(0);
    });
  });

  describe('the unlocked session', () => {
    it('expires, and locks again by itself', async () => {
      const lock = make(60_000);
      await lock.set('the real one');
      expect(lock.unlocked).toBe(true);

      clock += 59_000;
      expect(lock.unlocked).toBe(true);
      clock += 2_000;
      expect(lock.unlocked).toBe(false);
    });

    /**
     * A persisted "unlocked" flag would survive a restart and the lock would
     * stop being one. Being unlocked is deliberately memory only.
     */
    it('does not survive a restart', async () => {
      const first = make();
      await first.set('the real one');
      expect(first.unlocked).toBe(true);

      const second = make();
      expect(second.unlocked).toBe(false);
      expect(await second.isSet()).toBe(true);
    });

    it('can be locked on demand without forgetting the passcode', async () => {
      const lock = make();
      await lock.set('the real one');
      lock.lock();

      expect(lock.unlocked).toBe(false);
      expect(await lock.isSet()).toBe(true);
      expect(await lock.unlock('the real one')).toEqual({ ok: true });
    });
  });
});
