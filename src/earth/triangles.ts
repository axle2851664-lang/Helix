/** A flat shape with holes in it, cut into triangles. The graphics card draws nothing else. */
interface Corner { readonly i: number; readonly x: number; readonly y: number; before: Corner; after: Corner }
const area = (a: Corner, b: Corner, c: Corner): number => (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
const same = (a: Corner, b: Corner): boolean => a.x === b.x && a.y === b.y;
const within = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, x: number, y: number): boolean => (cx - x) * (ay - y) >= (ax - x) * (cy - y) && (ax - x) * (by - y) >= (bx - x) * (ay - y) && (bx - x) * (cy - y) >= (cx - x) * (by - y);
function drop(it: Corner): void { it.after.before = it.before; it.before.after = it.after; }
function ringOf(given: ArrayLike<number>, from: number, outside: boolean): Corner | null {
  let sum = 0;
  for (let i = 0, j = given.length - 2; i < given.length; j = i, i += 2) sum += (given[j]! - given[i]!) * (given[i + 1]! + given[j + 1]!);
  let last: Corner | null = null;
  const put = (i: number) => {
    const one = { i: from + i / 2, x: given[i]!, y: given[i + 1]! } as Corner;
    if (last === null) { one.before = one; one.after = one; } else { one.after = last.after; one.before = last; last.after.before = one; last.after = one; }
    last = one;
  };
  // An outline goes round one way and a hole in it the other.
  if (outside === sum > 0) for (let i = 0; i < given.length; i += 2) put(i); else for (let i = given.length - 2; i >= 0; i -= 2) put(i);
  return last;
}
/** Without the corners that are none: twice the same, or in the middle of a straight side. */
function plain(start: Corner | null, end: Corner | null = start): Corner | null {
  if (start === null || end === null) return null;
  let at = start;
  let again = true;
  while (again || at !== end) {
    again = false;
    if (same(at, at.after) || area(at.before, at, at.after) === 0) {
      drop(at);
      at = end = at.before;
      if (at === at.after) return at;
      again = true;
    } else at = at.after;
  }
  return end;
}
function isEar(ear: Corner): boolean {
  const [a, b, c] = [ear.before, ear, ear.after];
  if (area(a, b, c) >= 0) return false;
  const [x0, x1, y0, y1] = [Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x), Math.min(a.y, b.y, c.y), Math.max(a.y, b.y, c.y)];
  for (let p = c.after; p !== a; p = p.after) if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && !same(p, a) && within(a.x, a.y, b.x, b.y, c.x, c.y, p.x, p.y) && area(p.before, p, p.after) >= 0) return false;
  return true;
}
/** Joined by a cut that goes there and back, so that an outline with a hole in it is one line again. */
function joined(a: Corner, b: Corner): Corner {
  const [a2, b2] = [{ i: a.i, x: a.x, y: a.y } as Corner, { i: b.i, x: b.x, y: b.y } as Corner];
  const [an, bp] = [a.after, b.before];
  a.after = b; b.before = a;
  a2.after = an; an.before = a2;
  b2.after = a2; a2.before = b2;
  bp.after = b2; b2.before = bp;
  return b2;
}
function inSector(m: Corner, p: Corner): boolean { return area(m.before, m, p.before) < 0 && area(p.after, m, m.after) < 0; }
function inside(a: Corner, b: Corner): boolean { return area(a.before, a, a.after) < 0 ? area(a, b, a.after) >= 0 && area(a, a.before, b) >= 0 : area(a, b, a.before) < 0 || area(a, a.after, b) < 0; }
function bridge(hole: Corner, outer: Corner): Corner | null {
  let p = outer;
  let [qx, found] = [-Infinity, null as Corner | null];
  do {
    if (hole.y <= p.y && hole.y >= p.after.y && p.after.y !== p.y) {
      const x = p.x + ((hole.y - p.y) * (p.after.x - p.x)) / (p.after.y - p.y);
      if (x <= hole.x && x > qx) { qx = x; found = p.x < p.after.x ? p : p.after; if (x === hole.x) return found; }
    }
    p = p.after;
  } while (p !== outer);
  if (found === null) return null;
  const stop = found;
  const [mx, my] = [found.x, found.y];
  let least = Infinity;
  p = found;
  do {
    if (hole.x >= p.x && p.x >= mx && hole.x !== p.x && within(hole.y < my ? hole.x : qx, hole.y, mx, my, hole.y < my ? qx : hole.x, hole.y, p.x, p.y)) {
      const slope = Math.abs(hole.y - p.y) / (hole.x - p.x);
      if (inside(p, hole) && (slope < least || (slope === least && (p.x > found.x || (p.x === found.x && inSector(found, p)))))) { found = p; least = slope; }
    }
    p = p.after;
  } while (p !== stop);
  return found;
}
const crossing = (p: Corner, q: Corner, a: Corner, b: Corner): boolean => area(p, q, a) > 0 !== area(p, q, b) > 0 && area(a, b, p) > 0 !== area(a, b, q) > 0;
function seen(a: Corner, b: Corner): boolean {
  if (a.after.i === b.i || a.before.i === b.i) return false;
  let p = a;
  do { if (p.i !== a.i && p.after.i !== a.i && p.i !== b.i && p.after.i !== b.i && crossing(p, p.after, a, b)) return false; p = p.after; } while (p !== a);
  if (!inside(a, b) || !inside(b, a)) return false;
  let within_ = false;
  const [x, y] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
  p = a;
  do { if (p.y > y !== p.after.y > y && p.after.y !== p.y && x < ((p.after.x - p.x) * (y - p.y)) / (p.after.y - p.y) + p.x) within_ = !within_; p = p.after; } while (p !== a);
  return within_;
}
function cut(start: Corner | null, out: number[], step: 0 | 1 | 2): void {
  if (start === null) return;
  let ear = start;
  let stop = ear;
  while (ear.before !== ear.after) {
    const [a, c] = [ear.before, ear.after];
    if (isEar(ear)) { out.push(a.i, ear.i, c.i); drop(ear); ear = c.after; stop = c.after; continue; }
    ear = c;
    if (ear !== stop) continue;
    if (step === 0) { cut(plain(ear), out, 1); return; }
    if (step === 1) {
      // Two sides that cross over one another: cut off what is between them.
      let p: Corner = ear;
      do {
        const [u, v] = [p.before, p.after.after];
        if (!same(u, v) && crossing(u, p, p.after, v) && inside(u, v) && inside(v, u)) { out.push(u.i, p.i, v.i); drop(p); drop(p.after); p = ear = v; }
        p = p.after;
      } while (p !== ear);
      cut(plain(p), out, 2);
      return;
    }
    // In two, wherever it can be, and each by itself.
    let u: Corner = ear;
    do {
      for (let v = u.after.after; v !== u.before; v = v.after) if (u.i !== v.i && seen(u, v)) { const w = joined(u, v); cut(plain(u, u.after), out, 0); cut(plain(w, w.after), out, 0); return; }
      u = u.after;
    } while (u !== ear);
    return;
  }
}
/** Three numbers for each: which corners, counted through the outline and then the holes. */
export function triangles(outline: ArrayLike<number>, holes: ReadonlyArray<ArrayLike<number>> = []): number[] {
  const out: number[] = [];
  let outer = ringOf(outline, 0, true);
  if (outer === null || outer.after === outer.before) return out;
  let from = outline.length / 2;
  const starts: Corner[] = [];
  for (const hole of holes) {
    const ring = ringOf(hole, from, false);
    from += hole.length / 2;
    if (ring === null) continue;
    let [p, left] = [ring, ring];
    do { if (p.x < left.x || (p.x === left.x && p.y < left.y)) left = p; p = p.after; } while (p !== ring);
    starts.push(left);
  }
  starts.sort((a, b) => a.x - b.x);
  for (const hole of starts) { const to = bridge(hole, outer); if (to === null) continue; const end = joined(to, hole); plain(end, end.after); outer = plain(to, to.after) ?? outer; }
  cut(outer, out, 0);
  return out;
}
