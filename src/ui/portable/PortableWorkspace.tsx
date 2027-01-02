import { localFor, sayMachine, type Machine, type Stick } from '../../portable/fromStick.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon.js';
import { useVictor } from '../VictorProvider.js';
import { tauriInvoke } from '../../platform/TauriPlatform.js';
import {
  NEVER_COPIED,
  PORTABLE_PRESETS,
  formatBytes,
  matchesPreset,
  planPortable,
  portableItems,
} from '../../portable/plan.js';
import { manifestText } from '../../portable/manifest.js';
import type { PortableItemId } from '../../portable/plan.js';
import { isArchivable, type ArchivableNamespace } from '../../backup/archive.js';

/**
 * Taking Victor with you.
 *
 * The screen asks one question - what should go on the disk - and asks it one
 * item at a time, with the consequence of each attached. That shape is the
 * whole feature. A single "copy Victor to USB" button would be easier to build
 * and would quietly put a conversation history on a stick that lives in a coat
 * pocket, which is not a thing anybody agreed to.
 *
 * Everything starts unticked except the program itself, which contains nothing
 * about the user. A default that copies personal data is a default that copies
 * it the one time somebody is not paying attention.
 *
 * Credentials have no checkbox. Not a disabled one - none. The list of what is
 * never copied is shown so their absence reads as a decision rather than an
 * oversight, but nothing on this screen can select one, because no such item
 * exists to select.
 */

interface Drive {
  name: string;
  mountPoint: string;
  freeBytes: number;
  totalBytes: number;
  hasVictor: boolean;
}

export function PortableWorkspace() {
  const { backup } = useVictor();

  const [drives, setDrives] = useState<readonly Drive[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<PortableItemId>>(new Set(['app']));
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);

  const look = useCallback(async () => {
    setProblem(null);
    const invoke = tauriInvoke();

    // No shell is a different thing from no disks plugged in, and an empty
    // list would read as the second when it is the first.
    if (invoke === null) {
      setSupported(false);
      return;
    }

    try {
      const found = await invoke<Drive[]>('portable_drives');
      setDrives(found);
      setSupported(true);
      if (found.length === 1 && found[0]) setChosen(found[0].mountPoint);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const [program, setProgram] = useState<{ build: string; bytes: number; built: number | null; why: string | null } | null>(null);
  const [machine, setMachine] = useState<Machine | null>(null);
  const [stick, setStick] = useState<Stick | null>(null);
  const [part, setPart] = useState<number | null>(null);
  const [written, setWritten] = useState(false);

  const latest = useRef(look);
  latest.current = look;
  useEffect(() => {
    void latest.current();
  }, []);

  const drive = drives.find((entry) => entry.mountPoint === chosen) ?? null;

  const plan = planPortable({
    selected: [...selected],
    ...(program === null || program.why !== null ? {} : { sizes: { app: program.bytes } }),
    freeBytes: drive?.freeBytes ?? null,
  });

  useEffect(() => {
    const invoke = tauriInvoke();
    if (invoke === null) return;
    void invoke<typeof program>('portable_program').then(setProgram, () => undefined);
    void invoke<Machine>('machine_about').then(setMachine, () => undefined);
    void invoke<Stick | null>('stick_home').then(setStick, () => undefined);
  }, []);
  // How far it has got, asked for while it is being written.
  useEffect(() => {
    if (!busy) { setPart(null); return; }
    const invoke = tauriInvoke();
    const clock = setInterval(() => void invoke?.<[number, number]>('portable_progress').then(([done, all]) => setPart(all > 0 ? Math.min(1, done / all) : null), () => undefined), 400);
    return () => clearInterval(clock);
  }, [busy]);
  const letGo = () => { const invoke = tauriInvoke(); if (invoke === null || drive === null) return; setProblem(null); void invoke<void>('stick_eject', { mountPoint: drive.mountPoint }).then(() => { setOutcome(`${drive.name} can be taken out now.`); setWritten(false); void look(); }, (error: unknown) => setProblem(error instanceof Error ? error.message : String(error))); };

  const write = useCallback(async () => {
    const invoke = tauriInvoke();
    if (!drive || plan.problem !== null || invoke === null) return;

    setBusy(true);
    setProblem(null);
    setOutcome(null);

    try {
      /**
       * Only what was ticked.
       *
       * This used to be `backup.export('full')`, which wrote every namespace
       * whatever the user had chosen: tick "Victor itself" and nothing else,
       * and the stick still carried the whole conversation history, under a
       * manifest that said it did not. The checkboxes described a choice that
       * was never passed on. `app` is filtered out because it is the program
       * rather than a namespace - it travels as files, not in the archive.
       */
      const namespaces = plan.include
        .map((item) => item.id)
        .filter((id): id is ArchivableNamespace => id !== 'app' && isArchivable(id));
      const exported =
        namespaces.length > 0 ? await backup.export('full', { only: namespaces }) : null;

      const result = await invoke<{ folder: string; bytesWritten: number }>('portable_write', {
        mountPoint: drive.mountPoint,
        data: exported?.text ?? null,
        includeApp: selected.has('app'),
        manifest: manifestText(plan, new Date()),
      });

      setWritten(true);
      setOutcome(
        `Written to ${result.folder} - ${formatBytes(result.bytesWritten)}. There is a note in that folder saying what is there and what is not.`,
      );
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }, [drive, plan, backup, selected]);

  const toggle = (id: PortableItemId) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (!supported) {
    return (
      <div className="hx-page">
        <section className="hx-panel">
          <h2 className="hx-panel__title">This needs the desktop app</h2>
          <p className="hx-muted">
            A web page cannot see your disks or write to them. Open Victor on the machine itself to
            make a portable copy.
          </p>
        </section>
        <NeverCopied />
      </div>
    );
  }

  return (
    <div className="hx-page">
      {stick === null ? null : (
        <section className="hx-panel">
          <h2 className="hx-panel__title">Running from {stick.folder}</h2>
          <p className="hx-muted">What he keeps is kept there, and nothing is left on this computer. Keys are only remembered until he is closed, and he does not sign in to Google from a disk. Close Victor before you take it out.</p>
        </section>
      )}
      {machine === null ? null : (
        <section className="hx-panel">
          <h2 className="hx-panel__title">This computer</h2>
          <p className="hx-muted">{sayMachine(machine)} {localFor(machine)}</p>
        </section>
      )}
      <section className="hx-panel">
        <div className="hx-portable__bar">
          <h2 className="hx-panel__title">Which disk?</h2>
          <button type="button" className="hx-btn hx-btn--quiet" onClick={() => void look()}>
            <Icon name="activity" size={15} /> Look again
          </button>
        </div>

        {drives.length === 0 ? (
          <p className="hx-muted">
            No removable disk is plugged in. Victor only writes to a disk you can take with you, so
            a portable copy can never land on top of your real installation.
          </p>
        ) : (
          <ul className="hx-portable__drives">
            {drives.map((entry) => (
              <li key={entry.mountPoint}>
                <label className="hx-portable__drive">
                  <input
                    type="radio"
                    name="drive"
                    checked={chosen === entry.mountPoint}
                    onChange={() => setChosen(entry.mountPoint)}
                  />
                  <span>
                    <strong>{entry.name}</strong>{' '}
                    <span className="hx-muted">{entry.mountPoint}</span>
                    <br />
                    <span className="hx-muted">
                      {formatBytes(entry.freeBytes)} free of {formatBytes(entry.totalBytes)}
                      {entry.hasVictor
                        ? ' · already has a Victor folder. What is there for other kinds of computer stays'
                        : ''}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="hx-panel">
        <h2 className="hx-panel__title">What should go on it?</h2>

        {/*
          Shortcuts through the same machinery, never around it. Choosing one
          sets the same ticks you could set by hand, so the plan, the size and
          the unencrypted-disk warning below are all unchanged - they are
          driven by what is selected, not by how it came to be selected.
        */}
        <div className="hx-portable__presets">
          {PORTABLE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`hx-btn hx-btn--quiet hx-portable__preset${
                matchesPreset(preset, [...selected]) ? ' hx-portable__preset--on' : ''
              }`}
              title={preset.detail}
              onClick={() => setSelected(new Set(preset.items))}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <ul className="hx-portable__items">
          {portableItems().map((item) => (
            <li key={item.id}>
              <label className="hx-portable__item">
                <input
                  type="checkbox"
                  checked={selected.has(item.id)}
                  disabled={item.id === 'app' && program?.why != null && !selected.has('app')}
                  onChange={() => toggle(item.id)}
                />
                <span>
                  <strong>{item.label}</strong>
                  <br />
                  <span className="hx-muted">{item.detail}{item.id === 'app' && program !== null ? program.why !== null ? '' : ` The one for ${program.build}, ${formatBytes(program.bytes)}${program.built === null ? '' : `, built on ${new Date(program.built).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`}. Others go beside it, from other computers.` : ''}</span>
                  {item.id === 'app' && program?.why != null ? <><br /><span className="hx-portable__warn">{program.why}</span></> : null}
                  {item.ifLost !== null && (
                    <>
                      <br />
                      <span className="hx-portable__warn">If the disk is lost: {item.ifLost}</span>
                    </>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section className="hx-panel">
        {plan.problem !== null ? (
          <p className="hx-muted">{plan.problem}</p>
        ) : (
          <p className="hx-muted">
            {plan.include.length} {plan.include.length === 1 ? 'thing' : 'things'} selected
            {plan.bytes > 0 ? `, ${formatBytes(plan.bytes)} measured` : ''}
            {plan.unmeasured > 0 ? ` (${plan.unmeasured} not yet measured)` : ''}.
          </p>
        )}

        {plan.personal.length > 0 && (
          <div className="hx-notice hx-notice--warn" role="alert">
            This disk is not encrypted. Anyone who finds it can read{' '}
            {plan.personal.map((item) => item.label.toLowerCase()).join(', ')} without a password.
          </div>
        )}

        {problem !== null && (
          <div className="hx-notice hx-notice--warn" role="alert">
            {problem}
          </div>
        )}
        {outcome !== null && (
          <p className="hx-portable__done" role="status">
            {outcome}
          </p>
        )}

        <button
          type="button"
          className="hx-btn"
          disabled={busy || drive === null || plan.problem !== null || (selected.has('app') && program?.why != null)}
          onClick={() => void write()}
        >
          <Icon name="drive" size={15} />
          {busy ? part === null ? 'Writing...' : `Writing, ${Math.round(part * 100)}%` : drive ? `Write to ${drive.name}` : 'Choose a disk first'}
        </button>
        {busy && part !== null ? <progress max={1} value={part} aria-label="How much is written" /> : null}
        {written && !busy ? <button type="button" className="hx-btn hx-btn--quiet" onClick={letGo}>Make it safe to take out</button> : null}
      </section>

      <NeverCopied />
    </div>
  );
}

function NeverCopied() {
  return (
    <section className="hx-panel">
      <h2 className="hx-panel__title">What Victor will never put on a disk</h2>
      <ul className="hx-list">
        {NEVER_COPIED.map((entry) => (
          <li key={entry.what}>
            <strong>{entry.what}</strong>
            <br />
            <span className="hx-muted">{entry.because}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
