import type { Live } from '../../spatial/live.js';
import { MixStage } from '../molecular/MixStage.js';
import { OutsideStage } from '../molecular/OutsideStage.js';
import { RealStage } from '../molecular/RealStage.js';
import { YardStage } from '../molecular/YardStage.js';

/** Its own size, before it is made to fit: the scenes write on themselves, and that has to be read. */
export const SCENE_WIDE = 900;
export const SCENE_HIGH = 600;
/** A test in the real world, as it is on the Molecular screen, without the buttons. The stage has those for all of them. */
export function LiveScene({ live, still, fit }: { live: Extract<Live, { kind: 'world' }>; still: boolean; /** How much smaller than that it is shown. */ fit: number }) {
  const room = { inset: 0, insetRight: 0, still };
  return (
    <div className="hx-obj__scene" style={{ width: SCENE_WIDE, height: SCENE_HIGH, transform: `scale(${fit})` }}>
      <div className="hx-mol">
        {live.of === 'mix' ? <MixStage mix={live.it} {...room} /> : live.of === 'yard' ? <YardStage yard={live.it} onHang={null} {...room} /> : live.of === 'real' ? <RealStage play={live.it} {...room} /> : <OutsideStage trial={live.it} style="ball" onPull={() => undefined} {...room} />}
      </div>
    </div>
  );
}
