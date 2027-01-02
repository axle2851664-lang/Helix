import { beforeEach, describe, expect, it } from 'vitest';
import { nextRung, SpatialScene } from './SpatialScene.js';

let scene: SpatialScene;
const put = (label: string, scale = 1) => scene.add({ label, x: 0.5, y: 0.5, scale, rotation: 0 }).id;
/** From the back to the front. */
const order = () => scene.objects.map((one) => one.label).join('');
beforeEach(() => { scene = new SpatialScene(); });

describe('how large, when it is said', () => {
  it('is 15, 30, 45 and then 60 per cent smaller than it was, and no further', () => {
    const id = put('a', 2);
    const sizes = [1, 2, 3, 4].map(() => { scene.step(id, -1); return Number((scene.get(id)!.scale / 2).toFixed(4)); });
    expect(sizes).toEqual([0.85, 0.7, 0.55, 0.4]);
    expect(scene.step(id, -1)).toBeNull();
    expect(scene.get(id)!.scale).toBeCloseTo(0.8, 6);
  });
  it('is the same bigger', () => {
    const id = put('a');
    expect([1, 2, 3, 4].map(() => scene.step(id, 1))).toEqual([1.15, 1.3, 1.45, 1.6]);
    expect(scene.step(id, 1)).toBeNull();
  });
  it('goes back up by the same steps', () => {
    const id = put('a');
    scene.step(id, -1); scene.step(id, -1);
    expect([1, 2, 3].map(() => scene.step(id, 1))).toEqual([0.85, 1, 1.15]);
  });
  it('is counted afresh from whatever size hands have made it', () => {
    const id = put('a');
    scene.step(id, -1);
    scene.setScale(id, 9);
    expect(scene.ratio(id)).toBe(1);
    scene.step(id, -1);
    expect(scene.get(id)!.scale).toBeCloseTo(9 * 0.85, 6);
  });
  it('finds its place on the steps from a size between them', () => { expect(nextRung(0.8, -1)).toBe(0.7); expect(nextRung(0.8, 1)).toBe(0.85); expect(nextRung(2, -1)).toBe(1.6); expect(nextRung(2, 1)).toBeNull(); });
  it('hands can go as far as they like', () => { const id = put('a'); for (let i = 0; i < 9; i += 1) scene.setScale(id, scene.get(id)!.scale * 1.5); expect(scene.get(id)!.scale).toBeCloseTo(1.5 ** 9, 4); });
  it('goes back to what it was put there at', () => { const it2 = scene.add({ label: 'b', x: 0.5, y: 0.5, scale: 1.6, natural: 1.6, rotation: 0 }); scene.setScale(it2.id, 20); scene.resetSize(it2.id); expect(scene.get(it2.id)!.scale).toBe(1.6); });
  it('leaves some of it to take hold of, and brings it back when it is small again', () => {
    const id = put('a');
    scene.setScale(id, 30);
    scene.move(id, -9, 0.5);
    const far = scene.get(id)!;
    const half = (scene.layout.object * 30) / 2 / scene.layout.width;
    expect(far.x + half).toBeCloseTo(0.1, 5);
    scene.setScale(id, 1);
    expect(scene.get(id)!.x).toBeGreaterThanOrEqual(-0.05);
  });
});

describe('layers', () => {
  beforeEach(() => { for (const one of 'abcd') put(one); });
  const id = (label: string) => scene.objects.find((one) => one.label === label)!.id;
  it('go all the way to the back, and to the front', () => { scene.sendToBack(id('c')); expect(order()).toBe('cabd'); expect(scene.layer(id('c'))).toBe(4); scene.bringToFront(id('a')); expect(order()).toBe('cbda'); expect(scene.layer(id('a'))).toBe(1); });
  it('go behind what was sent there before', () => { scene.sendToBack(id('c')); scene.sendToBack(id('d')); expect(order()).toBe('dcab'); });
  it('stay there when it is picked up, and when something new is added', () => { scene.sendToBack(id('c')); scene.bringToFront(id('a')); scene.lift(id('c')); expect(order()).toBe('cbda'); put('e'); expect(order()).toBe('cbdea'); });
  it('let what was not sent anywhere come up when it is picked up', () => { scene.lift(id('a')); expect(order()).toBe('bcda'); });
  it('go one at a time, and say when there are no more', () => { expect(scene.shift(id('b'), 1)).toBe(true); expect(order()).toBe('acbd'); expect(scene.shift(id('b'), 1)).toBe(true); expect(scene.shift(id('b'), 1)).toBe(false); expect(order()).toBe('acdb'); expect(scene.shift(id('a'), -1)).toBe(false); });
  it('pass one that was sent to the back by joining it there', () => { scene.sendToBack(id('c')); expect(scene.shift(id('a'), -1)).toBe(true); expect(order()).toBe('acbd'); put('e'); expect(order()).toBe('acbde'); });
  it('go just behind or before another', () => { scene.beside(id('d'), id('b'), -1); expect(order()).toBe('adbc'); scene.beside(id('a'), id('b'), 1); expect(order()).toBe('dbac'); });
});
