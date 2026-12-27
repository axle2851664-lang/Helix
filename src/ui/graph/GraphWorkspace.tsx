import { useState } from 'react';
import { GalaxyWorkspace } from './GalaxyWorkspace.js';
import { NotesGraph } from './NotesGraph.js';

/** Everything there is, or only what was written and how it is linked. */
export function GraphWorkspace() {
  const [notes, setNotes] = useState(false);
  const choose = (
    <div className="hx-galaxy__views" role="group" aria-label="What to show">
      <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={!notes} onClick={() => setNotes(false)}>
        Everything
      </button>
      <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={notes} onClick={() => setNotes(true)}>
        Notes and links
      </button>
    </div>
  );
  return notes ? (
    <>
      <NotesGraph />
      <div className="hx-spatial__bar">{choose}</div>
    </>
  ) : (
    <GalaxyWorkspace choose={choose} />
  );
}
