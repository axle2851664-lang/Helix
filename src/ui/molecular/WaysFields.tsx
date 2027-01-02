import { FIELDS, PRESSURES, type Care, type Ways } from '../../molecular/md/ways.js';
import { LIMITS, USUAL } from '../../molecular/md/world.js';

const HEATS: ReadonlyArray<readonly [string, number]> = [['Freezer', -18], ['Fridge', 4], ['Room', 25], ['Body', 37], ['Hot', 70], ['Boiling', 99]];
const MUCH: ReadonlyArray<readonly [string, NonNullable<Ways['much']>]> = [['One of it', 'one'], ['Some', 'some'], ['A lot', 'lots']];
const CARES: ReadonlyArray<readonly [string, Care]> = [['Quick, about 30 seconds', 'quick'], ['Usual, about a minute', 'usual'], ['Most accurate, about 3 minutes', 'best']];
const MIXED: ReadonlyArray<readonly [string, NonNullable<Ways['mixing']>]> = [['Left alone', 'still'], ['Stirred', 'stirred'], ['Shaken', 'shaken']];
const GROUND: ReadonlyArray<readonly [string, NonNullable<Ways['grain']>]> = [['A powder', 'fine'], ['Ordinary grains', 'grains'], ['Lumps', 'lumps']];

function Pick<T extends string | number>({ label, all, now, onPick, own }: { label: string; all: ReadonlyArray<readonly [string, T]>; now: T; onPick: (to: T) => void; own?: (now: T) => string }) {
  const at = all.findIndex(([, one]) => one === now);
  return <label><span>{label}</span><select className="hx-input" value={at === -1 ? 'own' : String(at)} onChange={(event) => { const to = all[Number(event.target.value)]; if (to !== undefined) onPick(to[1]); }}>{at === -1 ? <option value="own">{own?.(now) ?? String(now)}</option> : null}{all.map(([words], i) => <option key={words} value={i}>{words}</option>)}</select></label>;
}
/** How something is to be run. `glass` is for where it is also followed in a real glass, which can be stirred. */
export function WaysFields({ ways, onChange, glass = true }: { ways: Ways; onChange: (to: Ways) => void; glass?: boolean }) {
  const set = (given: Ways) => onChange({ ...ways, ...given });
  const celsius = ways.celsius ?? USUAL.celsius;
  return (
    <div className="hx-mol__ways">
      <label><span>How warm, in {'\u00b0'}C</span><input className="hx-input" type="number" min={LIMITS.celsius[0]} max={LIMITS.celsius[1]} step="any" value={Number.isFinite(celsius) ? Math.round(celsius * 10) / 10 : ''} onChange={(event) => set({ celsius: event.target.value === '' ? USUAL.celsius : Number(event.target.value) })} /></label>
      <div className="hx-mol__groups" role="group" aria-label="How warm">{HEATS.map(([label, to]) => <button key={label} type="button" className="hx-btn hx-btn--quiet" aria-pressed={celsius === to} onClick={() => set({ celsius: to })}>{label}</button>)}</div>
      <Pick label="How hard pressed" all={PRESSURES} now={ways.atm ?? 1} onPick={(atm) => set({ atm })} own={(now) => `${Math.round(now)} atm`} />
      <Pick label="How much of it" all={MUCH} now={ways.much ?? 'some'} onPick={(much) => set({ much })} />
      <Pick label="Electric field" all={FIELDS} now={ways.field ?? 0} onPick={(field) => set({ field })} own={(now) => `${now} V/nm`} />
      {!glass ? null : <><Pick label="In the glass" all={MIXED} now={ways.mixing ?? 'stirred'} onPick={(mixing) => set({ mixing })} /><Pick label="Goes in as" all={GROUND} now={ways.grain ?? 'grains'} onPick={(grain) => set({ grain })} /></>}
      <Pick label="How careful" all={CARES} now={ways.care ?? 'usual'} onPick={(care) => set({ care })} />
    </div>
  );
}
