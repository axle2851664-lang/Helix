import { useEffect, useState, useSyncExternalStore } from 'react';
import { useVictor } from '../VictorProvider.js';

/** Older than this, it is asked for again. */
const STALE_MS = 15 * 60_000;
/**
 * The weather where they live, measured and forecast by people who do that.
 *
 * It is never asked of a language model, which would answer, and make the answer up. Nor
 * is anybody asked where they are: it is the town that they said.
 */
export function WeatherPanel() {
  const { earthDesk: desk } = useVictor();
  useSyncExternalStore(desk.subscribe, () => desk.version);
  const [town, setTown] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const home = desk.home.get();
  const here = desk.here;
  useEffect(() => { if (home !== '' && (desk.here === null || Date.now() - desk.here.at > STALE_MS)) void desk.atHome().then((text) => setSaid(desk.here === null ? text : null)); }, [desk, home]);
  const day = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' });
  return (
    <div className="hx-sys">
      {here === null ? <p className="hx-sys__absent" role="status">{said ?? (home === '' ? 'Which town are you in?' : 'Asking\u2026')}</p> : (
        <>
          <div className="hx-earth__sky"><strong>{Math.round(here.it.celsius)}{'\u00b0'}</strong><p>{here.name}. {here.it.sky.replace(/^./, (one) => one.toUpperCase())}, and feels like {Math.round(here.it.feels)}{'\u00b0'}.</p></div>
          <div className="hx-sys__row"><span className="hx-sys__label">Wind</span><span className="hx-sys__value">{Math.round(here.it.wind)} km/h</span></div>
          <div className="hx-sys__row"><span className="hx-sys__label">Damp</span><span className="hx-sys__value">{Math.round(here.it.damp)}%</span></div>
          {here.it.days.map((one, i) => <div key={one.date} className="hx-sys__row"><span className="hx-sys__label">{i === 0 ? 'Today' : day(one.date)}</span><span className="hx-sys__value hx-sys__value--long">{Math.round(one.low)} to {Math.round(one.high)}{'\u00b0'}, {one.sky}{one.rain === null ? '' : `, ${Math.round(one.rain)}% rain`}</span></div>)}
        </>
      )}
      <form className="hx-galaxy__find" onSubmit={(event) => { event.preventDefault(); const to = town.trim(); if (to === '') return; setTown(''); void desk.does({ do: 'home', where: to }).then((text) => setSaid(text === null ? `I know no town called ${to}.` : null)); }}>
        <input className="hx-input" value={town} maxLength={80} placeholder={home === '' ? 'Your town' : 'Another town'} aria-label="Your town" autoComplete="off" onChange={(event) => setTown(event.target.value)} />
        <button type="submit" className="hx-btn">Set</button>
      </form>
      <p className="hx-sys__caveat">{here !== null && said !== null ? `${said} ` : ''}From Open-Meteo, which is told the town and nothing else.</p>
    </div>
  );
}
