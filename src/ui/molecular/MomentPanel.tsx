import type { ChangeKind } from '../../molecular/aware/events.js';
import type { Moment } from '../../molecular/aware/moment.js';

const KINDS: Readonly<Record<ChangeKind, string>> = { 'chemical transformation': 'Chemical change', 'computed structural change': 'Change of shape', position: 'Moving', orientation: 'Turning', 'visual effect': 'Only the picture' };
/** What Victor takes to be going on, for anyone to check him by. It is the same moment that he answers from. */
export function MomentPanel({ moment, depth, onSeek }: { moment: Moment; depth: number; onSeek: (at: number) => void }) {
  const dynamics = moment.kind === 'dynamics';
  return (
    <>
      <h3 className="hx-mol__head">What is happening</h3>
      <p className="hx-mol__note">{moment.where.says}</p>
      <p className="hx-mol__text">{moment.now.filter(([deep]) => deep <= depth).map(([, text]) => text).join(' ')}</p>
      <ul className="hx-mol__kinds">{moment.changes.map((one) => <li key={one.kind} data-kind={one.kind}><b>{KINDS[one.kind]}</b> {one.says}</li>)}</ul>
      <p className="hx-mol__evidence" data-kind={moment.evidence.kind}><b>{moment.evidence.kind.charAt(0).toUpperCase() + moment.evidence.kind.slice(1)}.</b> {depth < 2 ? '' : moment.evidence.says}</p>
      {moment.events.length < 2 ? null : (
        <>
          <h3 className="hx-mol__head">So far</h3>
          <ol className="hx-mol__events">{moment.events.map((one, i) => <li key={i}><button type="button" onClick={() => onSeek(one.at)}><b>{dynamics ? `${one.at.toFixed(1)} ps` : `${Math.round(one.at * 100)}%`}</b> {one.what}</button></li>)}</ol>
        </>
      )}
    </>
  );
}
