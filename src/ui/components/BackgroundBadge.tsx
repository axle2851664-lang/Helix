import { useEffect, useState } from 'react';

import { useVictor } from '../VictorProvider.js';

/**
 * The one place background work is allowed to be visible on its own.
 *
 * You said work should run "without showing me, unless i ask it to", so
 * nothing here shows a result. It shows a count and nothing else: how
 * many jobs are going, and how many have finished without you having
 * looked. Clicking is not wired to open anything, because opening
 * something is the showing you did not ask for - you ask Victor, and he
 * tells you.
 *
 * It exists because the alternative to a quiet indicator is not silence,
 * it is forgetting. Work that finished three hours ago and never said so
 * is work you have to remember to ask about.
 */
export function BackgroundBadge() {
  const { background } = useVictor();
  const [counts, setCounts] = useState({ running: 0, unseen: 0 });

  useEffect(() => {
    if (!background) return;
    const refresh = () =>
      setCounts({ running: background.running().length, unseen: background.unseen().length });
    refresh();
    return background.subscribe(refresh);
  }, [background]);

  if (counts.running === 0 && counts.unseen === 0) return null;

  const parts: string[] = [];
  if (counts.running > 0) parts.push(`${counts.running} running`);
  if (counts.unseen > 0) parts.push(`${counts.unseen} finished`);

  return (
    <span
      aria-label={`Background work: ${parts.join(', ')}. Ask Victor to see it.`}
      className="hx-bgwork"
      role="status"
      title="Ask Victor what he is working on."
    >
      <span className={`hx-bgwork__dot${counts.running > 0 ? ' hx-bgwork__dot--live' : ''}`} />
      {parts.join(' · ')}
    </span>
  );
}
