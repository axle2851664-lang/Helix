import { useEffect, useState } from 'react';
import { uiCommit } from '../platform/buildStamp.js';
import { shellCommit } from '../platform/shellStamp.js';
import { compareBuilds, describeMismatch } from '../platform/mismatch.js';

/**
 * Says so, on screen, when the interface and the shell are different builds.
 *
 * Deliberately mounted outside the provider and above the lock screen. A
 * mismatch can stop Victor starting at all, and it certainly can stop a
 * passcode being accepted - so a warning that only appears once you are
 * logged in would never be seen by the person who needs it. This renders
 * nothing at all in the normal case.
 */
export function BuildMismatch() {
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const shell = await shellCommit();
      if (!live) return;
      setLine(describeMismatch(compareBuilds(uiCommit(), shell)));
    })();
    return () => {
      live = false;
    };
  }, []);

  if (line === null) return null;

  return (
    <div className="hx-mismatch" role="alert">
      <strong className="hx-mismatch__title">Victor is running mismatched builds</strong>
      <span className="hx-mismatch__detail">{line}</span>
    </div>
  );
}
