import { useEffect, useState } from 'react';

import { useVictor } from '../VictorProvider.js';
import { CODE_COLOUR, CODE_MEANING, PRIORITY, type StatusCode } from '../../status/codes.js';
import type { StatusEvent } from '../../status/StatusEngine.js';

/**
 * Where a code leads when you press it.
 *
 * The alert says only "We have a code red"; everything that explains
 * it is here, along with the two things you can actually do about it.
 *
 * ACKNOWLEDGE AND RESOLVE ARE SEPARATE BUTTONS, and the wording is
 * chosen so they cannot be mistaken for each other. "Seen" records
 * that you looked. "Dealt with" records that the condition is over -
 * a claim only a person can make for something that has no inverse
 * event, like a failed voice check. Conditions that do have an
 * inverse, such as being offline, clear themselves and need neither
 * button.
 */
function when(at: number): string {
  return new Date(at).toLocaleString();
}

function Row({
  event,
  onAcknowledge,
  onResolve,
}: {
  event: StatusEvent;
  onAcknowledge: () => void;
  onResolve: () => void;
}) {
  const colour = CODE_COLOUR[event.code];
  const live = event.resolvedAt === null;

  return (
    <li className="hx-codes__row" style={{ borderLeftColor: colour }}>
      <div className="hx-codes__head">
        <span aria-hidden="true" className="hx-codes__dot" style={{ background: colour }} />
        <strong>code {event.code}</strong>
        <span className="hx-codes__meaning">{CODE_MEANING[event.code]}</span>
        <span className="hx-codes__sub">{event.subsystem}</span>
      </div>

      <p className="hx-codes__what">{event.description}</p>

      <p className="hx-codes__when">
        {when(event.at)}
        {event.severity === 'high' && ' · high severity'}
        {event.acknowledgedAt !== null && live && ' · seen'}
        {!live && ` · dealt with ${when(event.resolvedAt ?? 0)}`}
      </p>

      {event.diagnostics && (
        <pre className="hx-codes__diag">
          {Object.entries(event.diagnostics)
            .map(([key, value]) => `${key}: ${value}`)
            .join('\n')}
        </pre>
      )}

      {live && (
        <div className="hx-codes__acts">
          {event.acknowledgedAt === null && (
            <button className="hx-btn hx-btn--quiet" onClick={onAcknowledge} type="button">
              Seen
            </button>
          )}
          <button className="hx-btn" onClick={onResolve} type="button">
            Dealt with
          </button>
        </div>
      )}
    </li>
  );
}

export function StatusWorkspace() {
  const { status } = useVictor();
  const [, bump] = useState(0);

  useEffect(() => {
    if (!status) return;
    return status.subscribe(() => bump((n) => n + 1));
  }, [status]);

  if (!status) return <p className="hx-muted">Status is not available.</p>;

  const live = status.live();
  const history = status.history().filter((event) => event.resolvedAt !== null);
  const counts = status.counts();
  const current = status.current();

  return (
    <div className="hx-codes">
      <div className="hx-codes__now" style={{ borderColor: CODE_COLOUR[current] }}>
        <span aria-hidden="true" className="hx-codes__dot" style={{ background: CODE_COLOUR[current] }} />
        <strong>code {current}</strong>
        <span className="hx-codes__meaning">{CODE_MEANING[current]}</span>
      </div>

      {/*
        Every code with something live, so a quieter one is never
        hidden by the loudest. The sphere shows one; this shows all.
      */}
      <div className="hx-codes__tally">
        {PRIORITY.filter((code: StatusCode) => counts[code] > 0).map((code) => (
          <span className="hx-codes__chip" key={code} style={{ borderColor: CODE_COLOUR[code] }}>
            <span aria-hidden="true" className="hx-codes__dot" style={{ background: CODE_COLOUR[code] }} />
            {code} {counts[code]}
          </span>
        ))}
      </div>

      <h2 className="hx-panel__title">Live</h2>
      {live.length === 0 ? (
        <p className="hx-muted">Nothing is live. Every system is operational.</p>
      ) : (
        <ul className="hx-codes__list">
          {live.map((event) => (
            <Row
              event={event}
              key={event.id}
              onAcknowledge={() => status.acknowledge(event.id)}
              onResolve={() => status.resolve(event.id)}
            />
          ))}
        </ul>
      )}

      <h2 className="hx-panel__title">Earlier</h2>
      {history.length === 0 ? (
        <p className="hx-muted">Nothing has been dealt with yet.</p>
      ) : (
        <ul className="hx-codes__list">
          {history.slice(0, 40).map((event) => (
            <Row event={event} key={event.id} onAcknowledge={() => {}} onResolve={() => {}} />
          ))}
        </ul>
      )}
    </div>
  );
}
