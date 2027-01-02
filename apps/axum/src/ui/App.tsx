import { useCallback, useEffect, useMemo, useState } from 'react';

import { AXUM_SYSTEM_PROMPT, axumRegister } from '@hx/axum-persona';

import { Conversation } from './Conversation.js';
import type { Journal } from '../browser/journal.js';
import { NotesPanel } from './Notes.js';
import { Pairing } from './Pairing.js';
import { LinkClient } from '@hx/wire';
import { importLinkKey } from '@hx/link';
import { linkHandOff } from '../browser/exit.js';
import { collectFromVictor } from '../browser/collect.js';
import type { Profile } from '../startup.js';
import type { Notes } from '../browser/notes.js';

import { AxumStartup } from '../startup.js';
import type { StartupState } from '../startup.js';
import { createBrowserHost } from '../browser/effects.js';
import { requestPersistence } from '../browser/storage.js';
import { watchForIdle } from './idle.js';
import { BROWSER_CLOSING, browserExit, itemsToHandOff } from '../browser/exit.js';
import { ExitSequence } from '../exit.js';
import type { ExitReport } from '../exit.js';

const APP_VERSION = '0.1.0';

/**
 * A client for Victor, or null when Axum is not set up to reach it.
 *
 * Both an address and a key are required. Either alone reaches nothing, and
 * trying anyway would turn an unfinished setup into what looks like a broken
 * Victor.
 */
async function victorClient(profile: Profile | null): Promise<LinkClient | null> {
  if (profile?.linkKey == null || profile.victorOrigin === null) return null;
  return new LinkClient({
    origin: profile.victorOrigin,
    self: 'axum',
    peer: 'victor',
    key: await importLinkKey(profile.linkKey),
  });
}

/**
 * The browser build's one screen.
 *
 * Deliberately small. What it has to get right is not features but honesty:
 * every sentence on it is either computed by the startup sequence or is a fixed
 * statement about where the profile lives. Nothing here writes a status of its
 * own, because a status written on a screen is a status that can overstate.
 */
export function App(): React.ReactElement {
  const [state, setState] = useState<StartupState | null>(null);


  /**
   * Whether replies are read aloud, mirrored out of the saved profile.
   *
   * Held here rather than read from `state` at the point of use, because the
   * switch has to respond before the write finishes; the write then catches
   * up. Defaults to off: a drive plugged into a shared or quiet machine
   * should not start talking.
   */
  const [speaking, setSpeaking] = useState(false);
  const savedSpeaking = state?.profile?.preferences?.['speakReplies'];
  useEffect(() => {
    if (typeof savedSpeaking === 'boolean') setSpeaking(savedSpeaking);
  }, [savedSpeaking]);  const [busy, setBusy] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [persisted, setPersisted] = useState<boolean | null>(null);

  /**
   * Locking, done by throwing the whole host away.
   *
   * Not by setting a flag. The derived key lives in the host's closure — which
   * is where it belongs, out of the component tree — so the only way to stop
   * holding it is to stop holding the closure. Bumping this rebuilds the host
   * and the startup sequence, which drops the old pair and with them the key
   * and the journal that wrapped it.
   *
   * A flag would have left the key in memory behind a boolean, which is the
   * kind of lock that is only a lock until somebody reads the heap.
   */
  const [generation, setGeneration] = useState(0);
  const host = useMemo(
    () => createBrowserHost({ appVersion: APP_VERSION }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the generation IS the dependency
    [generation],
  );
  const startup = useMemo(() => new AxumStartup(host.effects), [host]);

  const [exiting, setExiting] = useState(false);
  const [report, setReport] = useState<ExitReport | null>(null);

  const lock = useCallback(() => {
    setState(null);
    setPassphrase('');
    setGeneration((previous) => previous + 1);
  }, []);

  /**
   * Exit: hand what has accumulated to Victor, clear what Victor confirms, lock.
   *
   * No confirmation in front of it, and that is a property rather than a
   * shortcut: an item is deleted only once Victor has acknowledged having it, so
   * at no point is anything in neither place. A button that cannot destroy
   * anything does not need a dialogue, and one press is what was asked for.
   *
   * The report stays on screen after the lock, because the one thing a person
   * needs after pressing Exit is to be told what actually happened — above all
   * when the answer is "nothing was handed over".
   */
  const handleExit = useCallback(async () => {
    const journal = host.journal();
    const notes = host.notes();
    if (journal === null || notes === null) return;

    setExiting(true);
    // The last one is about the last Exit, and reads as this one's result.
    setReport(null);
    try {
      // The real transport when paired, and the stand-in when not.
      const client = await victorClient(state?.profile ?? null);
      const transport = client === null ? undefined : linkHandOff({ client, journal, notes });

      const sequence = new ExitSequence(
        { ...browserExit({ journal, notes }), ...(transport === undefined ? {} : { handOff: transport }) },
        { closing: BROWSER_CLOSING },
      );
      setReport(await sequence.run(await itemsToHandOff({ journal, notes })));
    } finally {
      setExiting(false);
      lock();
    }
  }, [host, lock, state]);

  const profile = state?.profile ?? null;
  const canReachVictor = profile?.linkKey != null && profile.victorOrigin !== null;
  const handleCollect = useCallback(async (): Promise<string> => {
    const client = await victorClient(profile);
    const notes = host.notes();
    if (client === null || notes === null) return 'Axum is not paired with Victor yet.';
    return (await collectFromVictor({ client, notes })).message;
  }, [host, profile]);

  /**
   * Lock after a spell of inactivity, but only while actually unlocked.
   *
   * Arming this on a locked page would be a timer watching a screen that has
   * nothing on it.
   */
  useEffect(() => {
    if (!startup.running) return undefined;
    return watchForIdle(lock);
  }, [lock, startup, state]);

  const description = startup.describe();
  /**
   * Whether this unlock will create the profile or open one.
   *
   * From the config, which knows. The first version read `state.profile`, which
   * is null before the profile loads *by design* — so it said "first run" every
   * time and offered to create a profile that already existed. Found by opening
   * the page, reloading, and reading the label.
   */
  const firstRun = state?.config?.profileExists === false;

  const handleOpen = useCallback(async () => {
    setBusy(true);
    try {
      setState(await startup.open());
      setPersisted(await requestPersistence());
    } finally {
      setBusy(false);
    }
  }, [startup]);

  /**
   * Open as soon as the page does, rather than behind a button.
   *
   * There was a "Start Axum" button, and locking exposed it as pointless:
   * after Lock you landed on it instead of on the passphrase box, which is one
   * press between a person and the thing they came to do. Loading the page
   * *is* plugging the drive in. Nothing secret is read by opening — the config
   * is non-secret precisely so the locked screen can name a version — so there
   * is nothing for a button to guard.
   *
   * It runs again whenever the host is rebuilt, which is what locking does, so
   * Lock lands straight on the passphrase box without special handling.
   */
  useEffect(() => {
    void handleOpen();
  }, [handleOpen]);

  const handleUnlock = useCallback(async () => {
    if (passphrase === '') return;
    setBusy(true);
    try {
      setState(await startup.unlock(passphrase));
    } finally {
      // The passphrase is dropped from component state as soon as it has been
      // used. It still exists in the browser's input history for the life of
      // the page, which is not something a page can fix, but it is not kept
      // here a moment longer than the derivation needs it.
      setPassphrase('');
      setBusy(false);
    }
  }, [passphrase, startup]);

  const handleRetry = useCallback(() => {
    setState(startup.retry());
  }, [startup]);

  return (
    <main className="axum">
      <header>
        <h1>{description.identity}</h1>
        <p className="status">{description.detail}</p>
      </header>

      {/*
        The honesty this build most needs, and it is not in a tooltip.

        The origin private file system is storage belonging to this browser on
        this computer. It is not a drive, it does not travel, and the browser
        may clear it. The brief forbids describing cloud-held data as living
        only on a drive; this is the same rule pointing the other way.
      */}
      <section className="where" aria-label="Where this profile is kept">
        <h2>Where this is kept</h2>
        <p>
          <strong>On this computer, in this browser.</strong> Not on a drive, and not
          synchronised anywhere. Opening Axum in a different browser, or on a different
          machine, will not find this profile.
        </p>
        <p className="caveat">
          Nothing here opens without the passphrase — including the keys for the private
          network and for reaching Victor, which are inside the encrypted profile. Axum asks
          for it on every launch, and locks itself after fifteen minutes with nobody about.
        </p>
        <p className="caveat">
          {persisted === null
            ? 'Whether this browser will keep the profile has not been checked yet.'
            : persisted
              ? 'This browser has agreed to keep the profile rather than clear it to free space.'
              : 'This browser has not promised to keep the profile, and may clear it to free space. Treat anything here as a working copy.'}
        </p>
      </section>

      {state !== null && state.failure !== null && state.failure !== 'profile-undecryptable' ? (
        <button type="button" onClick={() => void handleOpen()} disabled={busy}>
          Look again
        </button>
      ) : null}

      {state?.reached === 'read-config' && state.failure === null ? (
        <form
          className="unlock"
          onSubmit={(event) => {
            event.preventDefault();
            void handleUnlock();
          }}
        >
          {/*
            Which of the two this is about to do, said before the box rather
            than after. A first unlock *sets* the passphrase; a later one checks
            it. Nobody should type into a box that means something other than
            what they think it means.
          */}
          <label htmlFor="passphrase">
            {firstRun
              ? 'Choose a passphrase. It encrypts the profile — there is no way to recover it, and no copy of it anywhere.'
              : 'Passphrase'}
          </label>
          <input
            id="passphrase"
            type="password"
            autoComplete={firstRun ? 'new-password' : 'current-password'}
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
            disabled={busy}
          />
          <button type="submit" disabled={busy || passphrase === ''}>
            {busy ? 'Deriving the key' : firstRun ? 'Create the profile' : 'Unlock'}
          </button>
          {busy ? (
            <p className="caveat">
              This takes a moment on purpose. The passphrase is run through 600,000 rounds
              so that guessing it is slow for anyone who has this computer.
            </p>
          ) : null}
        </form>
      ) : null}

      {state?.failure === 'profile-undecryptable' ? (
        <button type="button" onClick={handleRetry}>
          Try again
        </button>
      ) : null}

      {report !== null ? (
        <section className="report">
          <h2>Exit</h2>
          {report.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <button type="button" onClick={() => setReport(null)}>
            Dismiss
          </button>
        </section>
      ) : null}

      {startup.running ? (
        <>
          <Running
            journal={host.journal()}
            notes={host.notes()}
            onCollect={canReachVictor ? handleCollect : null}
            speaking={speaking}
            onSpeakingChange={(next) => {
              // Applied at once so the switch responds, then written. A
              // preference that waits for a disk write to show its new state
              // reads as a control that does not work.
              setSpeaking(next);
              void host.updateProfile({
                preferences: { ...(state?.profile?.preferences ?? {}), speakReplies: next },
              });
            }}
            pairing={
              <Pairing
                profile={state?.profile ?? null}
                onSave={async (change) => {
                  const next = await host.updateProfile(change);
                  // The rest of the page reads this, so it changes only once
                  // the write has succeeded.
                  if (next !== null) {
                    setState((previous) =>
                      previous === null ? previous : { ...previous, profile: next },
                    );
                  }
                  return next !== null;
                }}
              />
            }
          />
          <div className="runtime-controls">
            <button type="button" onClick={lock}>
              Lock
            </button>
            <button type="button" onClick={() => void handleExit()} disabled={exiting}>
              {exiting ? 'Exiting' : 'Exit'}
            </button>
          </div>
        </>
      ) : null}
    </main>
  );
}

/**
 * What Axum says once it is up.
 *
 * The greeting is put through Axum's own register check, which is the point of
 * having one: a fixed string could not be got wrong, but the moment a model
 * writes this sentence it can be, and the check is the same either way.
 */
function Running({
  journal,
  notes,
  onCollect,
  pairing,
  speaking,
  onSpeakingChange,
}: {
  journal: Journal | null;
  notes: Notes | null;
  onCollect: (() => Promise<string>) | null;
  pairing: React.ReactNode;
  speaking: boolean;
  onSpeakingChange: (speaking: boolean) => void;
}): React.ReactElement {
  const greeting = axumRegister.repair('Profile open. Everything is local to this machine.');

  return (
    <section className="running" aria-label="Axum is running">
      <p>{greeting.text}</p>
      {/*
        No second opinion about the local runtime here.

        This line used to say "there is no local model on this machine" from
        the startup probe, and sat directly above the conversation panel saying
        "Ollama is running here with 2 models" from its own. Two probes, two
        moments, one contradiction on screen. The conversation panel owns that
        statement now, because it is the one that can refresh it.
      */}
      <details>
        <summary>What Axum has been told about itself</summary>
        <pre>{AXUM_SYSTEM_PROMPT}</pre>
      </details>
      <Conversation journal={journal} speaking={speaking} onSpeakingChange={onSpeakingChange} />
      <NotesPanel notes={notes} onCollect={onCollect} />
      {pairing}
    </section>
  );
}
