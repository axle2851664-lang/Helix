import { beforeEach, describe, expect, it } from 'vitest';
import { objectSize, SpatialScene } from './SpatialScene.js';

/** What is picked up is what is drawn. */
describe('what is under a point', () => {
  let scene: SpatialScene;
  beforeEach(() => {
    scene = new SpatialScene();
    scene.layout = { width: 2000, height: 1000, object: 200 };
  });
  const add = (x: number, y: number, more = {}) => scene.add({ label: 'o', x, y, scale: 1, rotation: 0, ...more }).id;
  const px = (x: number, y: number) => ({ x: x / 2000, y: y / 1000 });

  it('is the same distance across as down, whatever shape the stage is', () => {
    const id = add(0.5, 0.5);
    for (const [x, y] of [[1099, 500], [1000, 599], [1098, 598], [902, 402]] as const) expect(scene.hitTest(px(x, y), 0)?.id, `${x},${y}`).toBe(id);
    for (const [x, y] of [[1103, 500], [1000, 603], [1103, 603]] as const) expect(scene.hitTest(px(x, y), 0), `${x},${y}`).toBeNull();
  });

  it('is turned when the object is, and larger when it is', () => {
    const turned = add(0.5, 0.5, { rotation: Math.PI / 4 });
    // A corner, turned, points straight out.
    expect(scene.hitTest(px(1138, 500), 0)?.id).toBe(turned);
    expect(scene.hitTest(px(1090, 590), 0)).toBeNull();
    const large = add(0.2, 0.5, { scale: 3 });
    expect(scene.hitTest(px(690, 790), 0)?.id).toBe(large);
  });

  it('is the one on top, or failing any the nearest just beside', () => {
    add(0.5, 0.5);
    const top = add(0.52, 0.5);
    expect(scene.hitTest(px(1050, 500))?.id).toBe(top);
    const right = add(0.7, 0.5);
    expect(scene.hitTest(px(1290, 500))?.id).toBe(right);
    expect(scene.hitTest(px(1800, 500))).toBeNull();
  });
});

it('draws things larger on a larger stage', () => {
  expect(objectSize(1920, 1080)).toBeGreaterThan(objectSize(1200, 780));
  expect(objectSize(400, 300)).toBe(110);
  expect(objectSize(3840, 2160)).toBe(320);
});
