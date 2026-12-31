import { useEffect, useRef, useSyncExternalStore } from 'react';
import { actionConsent, permissionConsent, type ConsentQueue, type ConsentRequest } from './ConsentQueue.js';
import { useVictor } from '../VictorProvider.js';

/**
 * The one place Victor asks before it acts.
 *
 * Both gates register here: `PermissionManager` gets its prompter and
 * `ActionRunner` gets its confirmer. Until something does this, both refuse
 * rather than assume - so mounting this component is what turns "Victor may not
 * do that" into "Victor will ask you".
 *
 * The unmount path matters as much as the render path. When this goes away,
 * both seams are unregistered and every outstanding question is refused, so a
 * promise cannot be left hanging on a dialog that is no longer on screen.
 */
export function ConsentGate({ queue }: { queue: ConsentQueue }) {
  const { permissions, runner, bus } = useVictor();

  const current = useSyncExternalStore(
    (listener) => queue.subscribe(listener),
    () => queue.current,
    () => null,
  );

  useEffect(() => {
    queue.open();
    permissions.setPrompter(async (prompt) =>
      (await queue.ask(permissionConsent(prompt))) ? 'allow' : 'deny',
    );
    runner.setConfirmer((request) => {
      const { standing } = request.action;
      return queue.ask(actionConsent(request), standing && (() => void standing.remember()));
    });

    return () => {
      permissions.setPrompter(undefined);
      runner.setConfirmer(undefined);
      // Nothing can be asked any more, so nothing outstanding is agreed to.
      queue.close();
    };
  }, [permissions, runner, queue]);

  /**
   * Announce that Victor has stopped and is waiting on an answer.
   *
   * The core on the home screen has to show "awaiting confirmation" as a state
   * distinct from thinking - one of them will carry on by itself and one will
   * not - and this gate is the only thing that knows. Without the event the
   * core would have to guess, which is the invented telemetry the interface is
   * built to avoid.
   *
   * The cleanup fires on unmount as well, so a question that disappears with
   * the gate does not leave the core waiting for ever.
   */
  useEffect(() => {
    bus.emit('CONSENT_PENDING', { pending: current !== null, what: current?.title ?? '' });
    return () => {
      if (current !== null) bus.emit('CONSENT_PENDING', { pending: false, what: '' });
    };
  }, [bus, current]);

  if (!current) return null;

  return (
    <ConsentDialog
      key={current.id}
      request={current}
      waiting={queue.waiting}
      onAnswer={(allowed, always) => queue.answer(current.id, allowed, always)}
    />
  );
}

export function ConsentDialog({
  request,
  waiting,
  onAnswer,
}: {
  request: ConsentRequest;
  waiting: number;
  onAnswer: (allowed: boolean, always?: boolean) => void;
}) {
  const denyRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // The refusing button takes focus. A dialog that opens with "Allow" under
    // the keyboard is one a stray Enter can answer for you.
    denyRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onAnswer(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onAnswer]);

  return (
    <div className="hx-consent" role="presentation">
      <div
        className="hx-consent__panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="hx-consent-title"
        aria-describedby="hx-consent-detail"
      >
        <p className="hx-consent__kind">
          {request.kind === 'permission' ? 'Permission needed' : 'Confirm'}
        </p>
        <h2 className="hx-consent__title" id="hx-consent-title">
          {request.title}
        </h2>
        <p className="hx-consent__detail" id="hx-consent-detail">
          {request.detail}
        </p>

        {request.picture !== undefined && <img className="hx-consent__picture" src={request.picture} alt="The picture that would be sent, as it would be sent" />}
        {request.reason !== null && (
          <p className="hx-consent__reason">Asking because: {request.reason}</p>
        )}
        {request.note !== null && <p className="hx-consent__note">{request.note}</p>}

        <div className="hx-consent__actions">
          <button
            type="button"
            className="hx-btn hx-btn--quiet"
            ref={denyRef}
            onClick={() => onAnswer(false)}
          >
            {request.denyLabel}
          </button>
          <button
            type="button"
            className={`hx-btn${request.danger ? ' hx-btn--danger' : ''}`}
            onClick={() => onAnswer(true)}
          >
            {request.allowLabel}
          </button>
          {request.alwaysLabel !== null && (
            <button type="button" className="hx-btn" onClick={() => onAnswer(true, true)}>
              {request.alwaysLabel}
            </button>
          )}
        </div>

        {waiting > 0 && (
          <p className="hx-consent__queued">
            {waiting} more {waiting === 1 ? 'question' : 'questions'} after this one.
          </p>
        )}
      </div>
    </div>
  );
}
