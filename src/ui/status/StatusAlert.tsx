import { useEffect, useState } from 'react';

import { useVictor } from '../VictorProvider.js';
import { CODE_COLOUR, announcement } from '../../status/codes.js';
import type { StatusEvent } from '../../status/StatusEngine.js';

/**
 * The code, announced and nothing more.
 *
 * Your words: it "should not explain the code or what it does it
 * should just say 'we have a code (what the code is)'". So the line
 * is exactly that. A coloured circle in front of it, the code's
 * colour around the text, and pressing it opens the screen where
 * there is something to do about it.
 *
 * WHY IT SAYS SO LITTLE. An alert that explains itself is one you
 * read in place of opening it, and the explanation is always shorter
 * and worse than the thing behind it. This one has no content to
 * absorb, so the only way to learn more is to go where the detail
 * and the actions actually are.
 *
 * It shows only UNACKNOWLEDGED conditions. Once you have seen a code
 * it stops shouting - but it stays live underneath, on the sphere and
 * on the dashboard, because seeing a problem is not fixing it.
 */
export function StatusAlert({ onOpen }: { onOpen: () => void }) {
  const { status } = useVictor();
  const [pending, setPending] = useState<StatusEvent[]>([]);

  useEffect(() => {
    if (!status) return;
    const refresh = () => setPending(status.unacknowledged());
    refresh();
    return status.subscribe(refresh);
  }, [status]);

  const worst = pending[0];
  if (!worst) return null;

  const colour = CODE_COLOUR[worst.code];
  const more = pending.length - 1;

  return (
    <button
      className="hx-code"
      onClick={() => {
        // Acknowledged on opening, not on appearing: it has been seen
        // once it is actually looked at.
        status?.acknowledge(worst.id);
        onOpen();
      }}
      style={{ borderColor: colour, boxShadow: `0 0 0 1px ${colour}55, 0 0 24px ${colour}33` }}
      type="button"
    >
      <span aria-hidden="true" className="hx-code__dot" style={{ background: colour }} />
      <span className="hx-code__text">{announcement(worst.code)}</span>
      {more > 0 && <span className="hx-code__more">+{more}</span>}
    </button>
  );
}
