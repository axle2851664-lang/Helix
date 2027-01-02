import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { FLAT, MAPS, sayWeather, timeIn, type MapKind, type Way } from '../../earth/EarthDesk.js';
import type { Spot } from '../../earth/Atlas.js';
import { lastDay } from '../../earth/Squares.js';
import { light } from '../../earth/sun.js';
import { useVictor } from '../VictorProvider.js';
import { EarthWorld } from './EarthWorld.js';

const AGO = (at: number) => { const h = (Date.now() - at) / 3.6e6; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };
function Card({ spot, onSaid }: { spot: Spot; onSaid: (text: string | null) => void }) {
  const { earthDesk: desk } = useVictor();
  const { city, country } = spot;
  const now = city === undefined ? null : timeIn(city.zone);
  const sky = desk.sky?.name === spot.name ? desk.sky.it : null;
  return (
    <section className="hx-mol__panel" aria-label={`About ${spot.name}`}>
      <h2>{spot.name}</h2>
      <p className="hx-mol__text">{desk.tellOf(spot).replace(/\*\*/g, '')}</p>
      {now === null ? null : <p className="hx-earth__clock"><strong>{now}</strong><span>{{ day: 'It is light there', twilight: 'It is getting dark or light there', night: 'It is dark there' }[light(spot, new Date())]}</span></p>}
      {sky === null ? null : <div className="hx-earth__sky"><strong>{Math.round(sky.celsius)}{'\u00b0'}</strong><p>{sayWeather(spot.name, sky).replace(/^In .+? it is [^ ]+ \u00b0C \([^)]*\) and /, '').replace(/^./, (one) => one.toUpperCase())}</p></div>}
      <div className="hx-mol__groups">
        <button type="button" className="hx-btn hx-btn--quiet" onClick={() => desk.fly(spot, Math.min(desk.view.tall * 0.4, spot.wide * 1.3))}>Go closer</button>
        {desk.maps && spot.what !== 'country' ? <button type="button" className="hx-btn hx-btn--quiet" onClick={() => desk.see('street', spot)}>Stand there</button> : null}
        <button type="button" className="hx-btn hx-btn--quiet" disabled={desk.busy !== null} onClick={() => void desk.skyOver(spot).catch((error: unknown) => onSaid(error instanceof Error ? error.message : 'That did not work.'))}>{desk.busy === 'the weather' ? 'Asking\u2026' : 'Weather there'}</button>
        {city === undefined || country === undefined ? null : <button type="button" className="hx-btn hx-btn--quiet" onClick={() => { const it = desk.atlas?.find(country.name) ?? null; if (it !== null) desk.choose(it); }}>{country.name}</button>}
      </div>
    </section>
  );
}

export function EarthWorkspace() {
  const { earthDesk: desk, settings } = useVictor();
  useSyncExternalStore(desk.subscribe, () => desk.version);
  const [words, setWords] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [dark, setDark] = useState(true);
  const [names, setNames] = useState(true);
  const still = settings.get('reduceMotion') === true;
  useEffect(() => { desk.showing = true; void desk.ready().catch(() => undefined); return () => { desk.showing = false; }; }, [desk]);
  const like = useMemo(() => (words.trim().length < 2 ? [] : desk.atlas?.like(words) ?? []), [words, desk, desk.atlas]);
  const go = (spot: Spot) => { setWords(''); setSaid(null); desk.choose(spot); };
  const search = () => {
    const asked = words.trim();
    if (asked === '') return;
    setSaid('Looking\u2026');
    void desk.place(asked, true).then((it) => { if (it === null) setSaid(`I found no place called ${asked}.${desk.maps ? '' : ' Streets and buildings need the desktop app.'}`); else go(it); }, (error: unknown) => setSaid(error instanceof Error ? error.message : 'That did not work.'));
  };
  const quake = (span: 'day' | 'week') => { setSaid(null); if (desk.shakes?.span === span) { desk.shakes = null; desk.nudge(); return; } void desk.shake(span).catch((error: unknown) => setSaid(error instanceof Error ? error.message : 'That did not work.')); };
  const [at, setAt] = useState({ near: desk.view.tall <= FLAT, text: '', guessed: 0, flat: false });
  const { near } = at;
  const way: Way | null = !near ? 'globe' : at.flat || desk.kind !== 'ground' || desk.lean < 0.3 ? null : desk.standing ? 'street' : 'land';
  const WAYS: ReadonlyArray<readonly [Way, string, string]> = [['globe', 'Globe', 'All of it, from space'], ['land', '3D', 'The land with its hills, and the houses on it'], ['street', 'Street view', 'Down into the nearest street. The houses are drawn from the map, and are no photographs.']];
  return (
    <div className="hx-mol hx-earth">
      <EarthWorld dark={dark} names={names} still={still} onSaid={setTrouble} onView={setAt} />
      <div className="hx-mol__side">
        <form className="hx-galaxy__find" onSubmit={(event) => { event.preventDefault(); search(); }}>
          <input className="hx-input" value={words} maxLength={120} placeholder="A town, a country, a street" aria-label="Find a place" autoComplete="off" onChange={(event) => setWords(event.target.value)} />
          <button type="submit" className="hx-btn">Find</button>
        </form>
        {like.length === 0 ? null : <ul className="hx-mol__panel hx-earth__like" aria-label="Places">{like.map((one) => <li key={`${one.name} ${one.latitude}`}><button type="button" className="hx-btn hx-btn--quiet" onClick={() => go(one)}>{one.name}<small>{one.what === 'country' ? 'Country' : [one.city?.state, one.country?.name].filter((it) => it).join(', ')}</small></button></li>)}</ul>}
        {said === null ? null : <p className="hx-mol__status" role="status">{said}</p>}
        {desk.trouble === null ? null : <p className="hx-mol__status hx-mol__status--bad" role="alert">{desk.trouble}</p>}
        <section className="hx-mol__panel hx-earth__tools" aria-label="What is shown">
          <div className="hx-mol__groups hx-earth__ways" role="group" aria-label="How near">{WAYS.map(([id, name, says]) => <button key={id} type="button" className="hx-btn" title={id !== 'globe' && at.flat ? 'This computer\u2019s graphics cannot draw that here. The map from above still works.' : says} aria-pressed={way === id} disabled={id !== 'globe' && (!desk.maps || at.flat)} onClick={() => desk.see(id, desk.spot !== null && near ? desk.spot : desk.view)}>{name}</button>)}</div>
          <div className="hx-mol__groups" role="group" aria-label="Which map">{(Object.keys(MAPS) as MapKind[]).map((id) => <button key={id} type="button" className="hx-btn hx-btn--quiet" title={MAPS[id].says} aria-pressed={near && desk.kind === id} disabled={!desk.maps && id !== 'plain'} onClick={() => desk.map(id)}>{MAPS[id].name}</button>)}</div>
          {desk.maps ? null : <p className="hx-mol__note">The other maps need the desktop app. This page may not ask anybody outside.</p>}
          <div className="hx-mol__groups" role="group" aria-label="On it">
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.spinning} onClick={() => desk.spin(!desk.spinning)}>Spin</button>
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={names} onClick={() => setNames(!names)}>Names</button>
            <button type="button" className="hx-btn hx-btn--quiet" title="A picture of clouds, and not today's. Satellite today has those." aria-pressed={desk.clouds} onClick={() => { desk.clouds = !desk.clouds; desk.nudge(); }}>Clouds</button>
            <button type="button" className="hx-btn hx-btn--quiet" title="Lit as by day, whatever time it is there. Otherwise it is as light there as it is at this moment." aria-pressed={desk.daylight} onClick={() => { desk.daylight = !desk.daylight; desk.nudge(); }}>Daylight</button>
            {near ? <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.lean < 0.3} onClick={() => { if (desk.lean < 0.3) desk.fly(desk.view, desk.view.tall, { lean: 1 }); else desk.see('above'); }}>From above</button> : null}
            {near && Math.abs(desk.heading) > 1 && Math.abs(desk.heading) < 359 ? <button type="button" className="hx-btn hx-btn--quiet" onClick={() => desk.fly(desk.view, desk.view.tall, { heading: 0 })}>North up</button> : null}
            {near && desk.kind === 'streets' ? <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={dark} onClick={() => setDark(!dark)}>Dark map</button> : null}
          </div>
          <div className="hx-mol__groups" role="group" aria-label="Show on it">
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.shakes?.span === 'day'} disabled={desk.busy !== null} onClick={() => quake('day')}>{desk.busy === 'the earthquakes' ? 'Asking\u2026' : 'Earthquakes today'}</button>
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.shakes?.span === 'week'} disabled={desk.busy !== null} onClick={() => quake('week')}>This week</button>
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.pins !== null} onClick={() => { if (desk.pins !== null) { desk.pins = null; desk.nudge(); return; } const n = desk.showPhotos(); setSaid(n === 0 ? 'None of your pictures says where it was taken yet. Open Photos and press Scan my pictures.' : `${n} of your pictures ${n === 1 ? 'is' : 'are'} on it.`); }}>My photos</button>
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.measuring} onClick={() => { desk.measuring = !desk.measuring; setSaid(desk.measuring ? 'Press one place, and then another.' : null); desk.nudge(); }}>Measure</button>
            <button type="button" className="hx-btn hx-btn--quiet" onClick={() => { setSaid(null); desk.measuring = false; desk.clear(); }}>Clear</button>
          </div>
        </section>
        {desk.route === null ? null : <section className="hx-mol__panel" aria-label="How far"><h2>{Math.round(desk.route.metres / 1_000).toLocaleString('en-GB')} km</h2><p className="hx-mol__text">{desk.route.from.name} to {desk.route.to.name}, straight over the ground. {Math.round(desk.route.metres / 1_609.344).toLocaleString('en-GB')} miles.</p></section>}
        {desk.shakes === null ? null : <section className="hx-mol__panel" aria-label="Earthquakes"><h2>{desk.shakes.all.length} earthquakes</h2><p className="hx-mol__note">{desk.shakes.span === 'day' ? '2.5 or more, in the last day' : '4.5 or more, in the last week'}. US Geological Survey.</p><ul className="hx-earth__quakes">{desk.shakes.all.slice(0, 30).map((one) => <li key={`${one.at} ${one.where}`}><button type="button" className="hx-btn hx-btn--quiet" onClick={() => desk.fly(one, 2_900)}><b>{one.size.toFixed(1)}</b><span>{one.where}<small>{AGO(one.at)}, {Math.round(one.deep)} km down{one.wave ? ', tsunami notice' : ''}</small></span></button></li>)}</ul></section>}
        {desk.spot === null ? null : <Card spot={desk.spot} onSaid={setSaid} />}
      </div>
      <p className="hx-earth__from">{trouble !== null && near ? <span role="status">{trouble} </span> : null}{near ? MAPS[desk.kind].from : 'Pictures: NASA Blue Marble and Black Marble. Borders: Natural Earth'}{near && desk.kind === 'today' ? `, ${lastDay()}` : ''}{at.guessed > 0 ? `. Nobody has written down how high ${at.guessed.toLocaleString('en-GB')} of these houses are, so they are drawn as high as their neighbours` : ''} {'\u00b7'} {at.text}</p>
    </div>
  );
}
