import { useEffect, useRef, useState } from 'react';
import { LABEL_MODES, type LabelMode } from '../../molecular/labels.js';

/** One press turns them off, or back on as they were. The arrow says which. */
export function LabelMenu({ mode, onMode }: { mode: LabelMode; onMode: (mode: LabelMode) => void }) {
  const [open, setOpen] = useState(false);
  const last = useRef<LabelMode>(mode === 'none' ? 'symbols' : mode);
  if (mode !== 'none') last.current = mode;
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!(event.target instanceof Node) || box.current?.contains(event.target) !== true) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  return (
    <span className="hx-mol__labels" ref={box} onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
      <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={mode !== 'none'} title={mode === 'none' ? 'Write the names on it' : 'Hide all labels'} onClick={() => onMode(mode === 'none' ? last.current : 'none')}>Labels</button>
      <button type="button" className="hx-btn hx-btn--quiet" aria-haspopup="menu" aria-expanded={open} aria-label="Which labels" onClick={() => setOpen(!open)}>{open ? '\u25be' : '\u25b4'}</button>
      {!open ? null : (
        <span role="menu" className="hx-mol__menu" aria-label="Which labels">
          {LABEL_MODES.map(([id, label]) => <button key={id} type="button" role="menuitemradio" aria-checked={mode === id} onClick={() => { onMode(id); setOpen(false); }}>{label}</button>)}
        </span>
      )}
    </span>
  );
}
