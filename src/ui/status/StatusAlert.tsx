import { useEffect, useRef, useState } from 'react';

import { useVictor } from '../VictorProvider.js';
import { CODE_COLOUR, announcement, type StatusCode } from '../../status/codes.js';
import { decideAnnouncement } from '../../status/announce.js';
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
  const { status, voice } = useVictor();
  const [pending, setPending] = useState<StatusEvent[]>([]);

  useEffect(() => {
    if (!status) return;
    const refresh = () => setPending(status.unacknowledged());
    refresh();
    return status.subscribe(refresh);
  }, [status]);

  /*
    Said out loud, once per condition.

    The last code SPOKEN is held in a ref rather than in state: it
    must not cause a render, and reading it from state inside the
    effect would need it in the dependencies, which would re-run the
    effect on every announcement and say everything twice.
  */
  const lastSpoken = useRef<StatusCode | null>(null);
  useEffect(() => {
    if (!status || !voice) return;
    const code = status.current();
    const decision = decideAnnouncement({ code, lastSpoken: lastSpoken.current });
    if (!decision.speak) {
      // White is tracked anyway, so a code returning after it clears
      // counts as new and is spoken again.
      if (code === 'white') lastSpoken.current = 'white';
      return;
    }
    /*
      Never over the top of Victor mid-sentence. Speech from two
      places at once either truncates a reply or queues behind it and
      arrives detached from what caused it, and both are worse than
      not saying it: the alert is already on screen and the code
      stays live, so nothing is lost by staying quiet.

      The code is still marked as spoken. Saying it later, out of
      context, would be the detached announcement this avoids.
    */
    if (voice.state === 'speaking') {
      lastSpoken.current = code;
      return;
    }

    lastSpoken.current = code;
    // Speaking is best effort: no text-to-speech must never stop the
    // alert appearing, which is the part that always works.
    void voice.speak(decision.text).catch(() => {});
  }, [status, voice, pending]);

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
