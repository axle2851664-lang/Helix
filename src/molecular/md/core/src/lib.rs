//! Atoms moving, as fast as a browser can move them.
//!
//! Classical molecular dynamics. Each atom feels every other within reach, and is
//! moved a few femtoseconds along, hundreds of times a second.
//!
//! - Pairs are worked out four at a time. Charges are damped and brought to nothing
//!   at the edge of reach (Fennell and Gezelter 2006); what clinging there is beyond
//!   it is added for a liquid as a whole.
//! - Bonds to hydrogen, and water, are rigid (SHAKE and RATTLE; water by Newton's
//!   method on its three sides at once), which is how the models were fitted.
//! - Heat is let in and out by Bussi, Donadio and Parrinello's rescaling, which
//!   leaves how fast things wander as it is. Langevin's rubbing is only for settling.
//! - The box breathes by Monte Carlo (Chow and Ferguson 1995), so how dense a thing
//!   is comes out of it and is not put in.
//!
//! Angstroms, femtoseconds, kcal/mol, and the charge of an electron.

use core::arch::wasm32::*;

const FORCE: f64 = 4.184e-4;
const KB: f64 = 0.001_987_204_1;
const COULOMB: f64 = 332.063_71;
/// One atmosphere on one cubic angstrom, in kcal/mol.
const ATM: f64 = 1.458_4e-5;
const DEGREE: usize = 11;

fn erf(x: f64) -> f64 {
    // Abramowitz and Stegun 7.1.5 for what is small, and the continued fraction after.
    if x < 2.5 {
        let (mut term, mut sum, mut n) = (x, x, 0.0);
        while term.abs() > 1e-17 * sum.abs() && n < 200.0 { n += 1.0; term *= -x * x / n; sum += term / (2.0 * n + 1.0); }
        return sum * 2.0 / core::f64::consts::PI.sqrt();
    }
    let mut f = 0.0;
    let mut k = 60.0;
    while k > 0.0 { f = k / 2.0 / (x + f); k -= 1.0; }
    1.0 - (-x * x).exp() / (x + f) / core::f64::consts::PI.sqrt()
}

/// A smooth function of the square of the distance, as a polynomial in it. Fitted at Chebyshev's points.
fn fitted(top: f64, f: impl Fn(f64) -> f64) -> [f32; DEGREE + 1] {
    let m = DEGREE + 1;
    let mut a = vec![vec![0.0f64; m + 1]; m];
    for (i, row) in a.iter_mut().enumerate() {
        let t = (core::f64::consts::PI * (i as f64 + 0.5) / m as f64).cos();
        for (k, v) in row.iter_mut().enumerate().take(m) { *v = t.powi(k as i32); }
        row[m] = f((t + 1.0) * 0.5 * top);
    }
    for c in 0..m {
        let p = (c..m).max_by(|&x, &y| a[x][c].abs().partial_cmp(&a[y][c].abs()).unwrap()).unwrap();
        a.swap(c, p);
        for r in 0..m { if r != c { let by = a[r][c] / a[c][c]; for k in c..=m { a[r][k] -= by * a[c][k]; } } }
    }
    let mut out = [0.0f32; DEGREE + 1];
    for (k, v) in out.iter_mut().enumerate() { *v = (a[k][m] / a[k][k]) as f32; }
    out
}

struct Fixed { i: usize, j: usize, d2: f64 }
/// Bonds that do not stretch, all on one heavy atom, or the three sides of a water.
struct Held { from: usize, to: usize, water: bool }

pub struct Sim {
    n: usize,
    box_: f64,
    reach: f64,
    skin: f64,
    /// How soon a charge's pull fades, for each angstrom.
    damp: f64,
    at: Vec<f64>,
    speed: Vec<f64>,
    push: Vec<f64>,
    mass: Vec<f64>,
    charge: Vec<f64>,
    kind: Vec<u32>,
    kinds: usize,
    /// For each pair of kinds: what pushes (r^-12) and what clings (r^-6).
    pairs: Vec<f32>,
    things: Vec<(usize, usize)>,
    bonds: Vec<(usize, usize, f64, f64)>,
    angles: Vec<(usize, usize, usize, f64, f64)>,
    turns: Vec<(usize, usize, usize, usize, f64, f64, f64)>,
    skip: Vec<Vec<u32>>,
    near: Vec<(usize, usize, f64, f64, f64)>,
    fixed: Vec<Fixed>,
    held: Vec<Held>,
    spot: Vec<f32>,
    felt: Vec<f32>,
    list: Vec<u32>,
    ends: Vec<usize>,
    listed: Vec<f64>,
    stale: bool,
    energy: f64,
    fresh: bool,
    fast: [f32; DEGREE + 1],
    deep: [f32; DEGREE + 1],
    edge: f64,
    slope: f64,
    field: f64,
    tail: f64,
    rng: [u64; 2],
    spare: Option<f64>,
    breathe: f64,
    tries: u32,
    taken: u32,
    pub broken: bool,
}

impl Sim {
    fn random(&mut self) -> f64 {
        let [mut a, b] = self.rng;
        let out = a.wrapping_add(b);
        self.rng[0] = b;
        a ^= a << 23;
        self.rng[1] = a ^ b ^ (a >> 18) ^ (b >> 5);
        (out >> 11) as f64 / (1u64 << 53) as f64
    }
    fn normal(&mut self) -> f64 {
        if let Some(it) = self.spare.take() { return it; }
        let r = (-2.0 * (1.0 - self.random()).ln()).sqrt();
        let by = 2.0 * core::f64::consts::PI * self.random();
        self.spare = Some(r * by.sin());
        r * by.cos()
    }

    fn moved(&self) -> bool {
        let most = (self.skin * 0.5).powi(2);
        (0..self.n).any(|i| { let k = i * 3; let (x, y, z) = (self.at[k] - self.listed[k], self.at[k + 1] - self.listed[k + 1], self.at[k + 2] - self.listed[k + 2]); x * x + y * y + z * z > most })
    }
    fn place(&mut self) {
        let b = self.box_;
        for i in 0..self.n { for k in 0..3 { let v = self.at[i * 3 + k]; self.spot[i * 4 + k] = (v - b * (v / b).floor()) as f32; } self.spot[i * 4 + 3] = (self.charge[i] * COULOMB.sqrt()) as f32; }
    }
    fn relist(&mut self) {
        let (n, b) = (self.n, self.box_ as f32);
        let far = ((self.reach + self.skin) as f32).powi(2);
        let across = ((self.box_ / (self.reach + self.skin)).floor() as usize).max(1);
        self.list.clear();
        self.ends.clear();
        let middle = b * 0.5;
        let spot = &self.spot;
        let skip = &self.skip;
        let close = |i: usize, j: usize| -> bool {
            let (p, q) = (i * 4, j * 4);
            let mut d = 0.0f32;
            for k in 0..3 { let mut v = spot[p + k] - spot[q + k]; if v > middle { v -= b } else if v < -middle { v += b } d += v * v; }
            d < far
        };
        let many = across.pow(3);
        let mut cells: Vec<Vec<u32>> = vec![Vec::new(); if across >= 4 { many } else { 0 }];
        let cell = |i: usize| -> [usize; 3] { let mut c = [0; 3]; for (k, v) in c.iter_mut().enumerate() { *v = ((spot[i * 4 + k] / b * across as f32) as usize).min(across - 1); } c };
        if across >= 4 { for i in 0..n { let c = cell(i); cells[(c[0] * across + c[1]) * across + c[2]].push(i as u32); } }
        for i in 0..n {
            let start = self.list.len();
            let mine = &skip[i];
            if across < 4 {
                for j in i + 1..n { if close(i, j) && !mine.contains(&(j as u32)) { self.list.push(j as u32); } }
            } else {
                let c = cell(i);
                for dx in 0..3 { for dy in 0..3 { for dz in 0..3 {
                    let at = (((c[0] + dx + across - 1) % across) * across + (c[1] + dy + across - 1) % across) * across + (c[2] + dz + across - 1) % across;
                    for &j in &cells[at] { if j as usize > i && close(i, j as usize) && !mine.contains(&j) { self.list.push(j); } }
                } } }
            }
            // In fours, made up with an atom that is nowhere and nothing.
            while (self.list.len() - start) % 4 != 0 { self.list.push(n as u32); }
            self.ends.push(self.list.len());
        }
        self.listed.copy_from_slice(&self.at);
        self.stale = false;
    }

    /// Every pair within reach, four at a time.
    fn pairs_<const E: bool>(&mut self) -> f64 {
        let n = self.n;
        self.felt.fill(0.0);
        let all = |v: f32| f32x4_splat(v);
        let (b, by, reach2) = (all(self.box_ as f32), all((1.0 / self.box_) as f32), all((self.reach * self.reach) as f32));
        let (slope, edge, reach) = (all(self.slope as f32), all(self.edge as f32), all(self.reach as f32));
        let scale = all((2.0 / (self.reach * self.reach)) as f32);
        let one = all(1.0);
        let mut energy = 0.0f64;
        let mut from = 0;
        let (spot, felt, pairs, kind) = (self.spot.as_ptr(), self.felt.as_mut_ptr(), self.pairs.as_ptr(), self.kind.as_ptr());
        let (fast, deep) = (self.fast.map(all), self.deep.map(all));
        for i in 0..n {
            let to = self.ends[i];
            unsafe {
                let (xi, yi, zi, qi) = (all(*spot.add(i * 4)), all(*spot.add(i * 4 + 1)), all(*spot.add(i * 4 + 2)), all(*spot.add(i * 4 + 3)));
                let row = pairs.add(*kind.add(i) as usize * self.kinds * 2);
                let (mut fx, mut fy, mut fz, mut sum) = (all(0.0), all(0.0), all(0.0), all(0.0));
                let mut k = from;
                while k < to {
                    let j = [*self.list.get_unchecked(k) as usize, *self.list.get_unchecked(k + 1) as usize, *self.list.get_unchecked(k + 2) as usize, *self.list.get_unchecked(k + 3) as usize];
                    k += 4;
                    let (p0, p1, p2, p3) = (v128_load(spot.add(j[0] * 4) as *const v128), v128_load(spot.add(j[1] * 4) as *const v128), v128_load(spot.add(j[2] * 4) as *const v128), v128_load(spot.add(j[3] * 4) as *const v128));
                    let (a0, a1, a2, a3) = (i32x4_shuffle::<0, 4, 1, 5>(p0, p1), i32x4_shuffle::<0, 4, 1, 5>(p2, p3), i32x4_shuffle::<2, 6, 3, 7>(p0, p1), i32x4_shuffle::<2, 6, 3, 7>(p2, p3));
                    let (xj, yj, zj, qj) = (i64x2_shuffle::<0, 2>(a0, a1), i64x2_shuffle::<1, 3>(a0, a1), i64x2_shuffle::<0, 2>(a2, a3), i64x2_shuffle::<1, 3>(a2, a3));
                    let wrap = |d: v128| f32x4_sub(d, f32x4_mul(b, f32x4_nearest(f32x4_mul(d, by))));
                    let (x, y, z) = (wrap(f32x4_sub(xi, xj)), wrap(f32x4_sub(yi, yj)), wrap(f32x4_sub(zi, zj)));
                    let r2 = f32x4_add(f32x4_add(f32x4_mul(x, x), f32x4_mul(y, y)), f32x4_mul(z, z));
                    let within = f32x4_lt(r2, reach2);
                    if !v128_any_true(within) { continue; }
                    let r2 = f32x4_pmax(all(0.4), r2);
                    let i2 = f32x4_div(one, r2);
                    let i1 = f32x4_sqrt(i2);
                    let i6 = f32x4_mul(f32x4_mul(i2, i2), i2);
                    let kinds = [*kind.add(j[0]) as usize, *kind.add(j[1]) as usize, *kind.add(j[2]) as usize, *kind.add(j[3]) as usize];
                    let (t0, t1) = (v128_load64_lane::<1>(v128_load64_zero(row.add(kinds[0] * 2) as *const u64), row.add(kinds[1] * 2) as *const u64), v128_load64_lane::<1>(v128_load64_zero(row.add(kinds[2] * 2) as *const u64), row.add(kinds[3] * 2) as *const u64));
                    let (c12, c6) = (i32x4_shuffle::<0, 2, 4, 6>(t0, t1), i32x4_shuffle::<1, 3, 5, 7>(t0, t1));
                    let (up, down) = (f32x4_mul(f32x4_mul(c12, i6), i6), f32x4_mul(c6, i6));
                    let qq = f32x4_mul(qi, qj);
                    let t = f32x4_sub(f32x4_mul(r2, scale), one);
                    let mut p = fast[DEGREE];
                    for d in (0..DEGREE).rev() { p = f32x4_add(f32x4_mul(p, t), fast[d]); }
                    let charge = f32x4_mul(qq, f32x4_sub(f32x4_sub(f32x4_mul(i1, i2), p), f32x4_mul(slope, i1)));
                    let cling = f32x4_mul(i2, f32x4_sub(f32x4_mul(all(12.0), up), f32x4_mul(all(6.0), down)));
                    let f = v128_and(f32x4_add(charge, cling), within);
                    if E {
                        let mut p = deep[DEGREE];
                        for d in (0..DEGREE).rev() { p = f32x4_add(f32x4_mul(p, t), deep[d]); }
                        let r = f32x4_mul(r2, i1);
                        let charge = f32x4_mul(qq, f32x4_add(f32x4_sub(f32x4_sub(i1, p), edge), f32x4_mul(slope, f32x4_sub(r, reach))));
                        sum = f32x4_add(sum, v128_and(f32x4_add(charge, f32x4_sub(up, down)), within));
                    }
                    let (gx, gy, gz) = (v128_and(f32x4_mul(f, x), within), v128_and(f32x4_mul(f, y), within), v128_and(f32x4_mul(f, z), within));
                    fx = f32x4_add(fx, gx); fy = f32x4_add(fy, gy); fz = f32x4_add(fz, gz);
                    let zero = all(0.0);
                    let (b0, b1, b2, b3) = (i32x4_shuffle::<0, 4, 1, 5>(gx, gy), i32x4_shuffle::<0, 4, 1, 5>(gz, zero), i32x4_shuffle::<2, 6, 3, 7>(gx, gy), i32x4_shuffle::<2, 6, 3, 7>(gz, zero));
                    let give = |at: usize, v: v128| { let p = felt.add(at * 4) as *mut v128; v128_store(p, f32x4_sub(v128_load(p), v)); };
                    give(j[0], i64x2_shuffle::<0, 2>(b0, b1)); give(j[1], i64x2_shuffle::<1, 3>(b0, b1)); give(j[2], i64x2_shuffle::<0, 2>(b2, b3)); give(j[3], i64x2_shuffle::<1, 3>(b2, b3));
                }
                let add = |v: v128| f32x4_extract_lane::<0>(v) + f32x4_extract_lane::<1>(v) + f32x4_extract_lane::<2>(v) + f32x4_extract_lane::<3>(v);
                *felt.add(i * 4) += add(fx); *felt.add(i * 4 + 1) += add(fy); *felt.add(i * 4 + 2) += add(fz);
                if E { energy += add(sum) as f64; }
            }
            from = to;
        }
        energy
    }
    fn between(&self, i: usize, j: usize) -> [f64; 3] {
        let b = self.box_;
        let d = |k: usize| { let v = self.at[i * 3 + k] - self.at[j * 3 + k]; v - b * (v / b).round() };
        [d(0), d(1), d(2)]
    }
    fn forces<const E: bool>(&mut self) {
        self.place();
        if self.stale || self.moved() { self.relist(); }
        let mut energy = self.pairs_::<E>();
        for i in 0..self.n { for k in 0..3 { self.push[i * 3 + k] = self.felt[i * 4 + k] as f64; } }
        macro_rules! add { ($i:expr, $x:expr, $y:expr, $z:expr) => { self.push[$i * 3] += $x; self.push[$i * 3 + 1] += $y; self.push[$i * 3 + 2] += $z; } }
        if self.field != 0.0 { for i in 0..self.n { let f = self.charge[i] * self.field; self.push[i * 3 + 2] += f; } }
        for a in 0..self.near.len() {
            let (i, j, c12, c6, qq) = self.near[a];
            let [x, y, z] = self.between(i, j);
            let r2 = (x * x + y * y + z * z).max(0.5);
            let i6 = 1.0 / (r2 * r2 * r2);
            let (up, down, q) = (c12 * i6 * i6, c6 * i6, qq / r2.sqrt());
            if E { energy += up - down + q; }
            let f = (12.0 * up - 6.0 * down + q) / r2;
            add!(i, f * x, f * y, f * z);
            add!(j, -f * x, -f * y, -f * z);
        }
        for a in 0..self.bonds.len() {
            let (i, j, k, at) = self.bonds[a];
            let [x, y, z] = self.between(i, j);
            let r = (x * x + y * y + z * z).sqrt();
            if E { energy += k * (r - at) * (r - at); }
            let f = -2.0 * k * (r - at) / r;
            add!(i, f * x, f * y, f * z);
            add!(j, -f * x, -f * y, -f * z);
        }
        for a in 0..self.angles.len() {
            let (i, m, k, stiff, at) = self.angles[a];
            let ([x1, y1, z1], [x2, y2, z2]) = (self.between(i, m), self.between(k, m));
            let (r1, r2) = ((x1 * x1 + y1 * y1 + z1 * z1).sqrt(), (x2 * x2 + y2 * y2 + z2 * z2).sqrt());
            let cos = (x1 * x2 + y1 * y2 + z1 * z2) / (r1 * r2);
            let off = cos - at;
            if E { energy += stiff * off * off; }
            let f = -2.0 * stiff * off;
            let (p, q, s) = (f / (r1 * r2), f * cos / (r1 * r1), f * cos / (r2 * r2));
            let (ax, ay, az) = (p * x2 - q * x1, p * y2 - q * y1, p * z2 - q * z1);
            let (bx, by, bz) = (p * x1 - s * x2, p * y1 - s * y2, p * z1 - s * z2);
            add!(i, ax, ay, az);
            add!(k, bx, by, bz);
            add!(m, -ax - bx, -ay - by, -az - bz);
        }
        for t in 0..self.turns.len() {
            let (i, j, k, l, v, many, sign) = self.turns[t];
            let ([fx, fy, fz], [gx, gy, gz], [hx, hy, hz]) = (self.between(i, j), self.between(j, k), self.between(l, k));
            let (ax, ay, az) = (fy * gz - fz * gy, fz * gx - fx * gz, fx * gy - fy * gx);
            let (bx, by, bz) = (hy * gz - hz * gy, hz * gx - hx * gz, hx * gy - hy * gx);
            let (aa, bb, g) = (ax * ax + ay * ay + az * az, bx * bx + by * by + bz * bz, (gx * gx + gy * gy + gz * gz).sqrt());
            if aa < 1e-6 || bb < 1e-6 { continue; }
            let (cx, cy, cz) = (by * az - bz * ay, bz * ax - bx * az, bx * ay - by * ax);
            let phi = ((cx * gx + cy * gy + cz * gz) / g).atan2(ax * bx + ay * by + az * bz);
            if E { energy += v * (1.0 + sign * (many * phi).cos()); }
            let d = -v * sign * many * (many * phi).sin();
            let (fg, hg) = (fx * gx + fy * gy + fz * gz, hx * gx + hy * gy + hz * gz);
            let (ga, gb, fga, hgb) = (g / aa, g / bb, fg / (aa * g), hg / (bb * g));
            let (ix, iy, iz) = (-ga * ax, -ga * ay, -ga * az);
            let (lx, ly, lz) = (gb * bx, gb * by, gb * bz);
            let (sx, sy, sz) = (fga * ax - hgb * bx, fga * ay - hgb * by, fga * az - hgb * bz);
            add!(i, -d * ix, -d * iy, -d * iz);
            add!(j, -d * (-ix + sx), -d * (-iy + sy), -d * (-iz + sz));
            add!(k, -d * (-lx - sx), -d * (-ly - sy), -d * (-lz - sz));
            add!(l, -d * lx, -d * ly, -d * lz);
        }
        if E { self.energy = energy + self.tail / self.box_.powi(3); }
        self.fresh = E;
    }

    fn side(at: &[f64], i: usize, j: usize, b: f64) -> [f64; 3] { let d = |k: usize| { let v = at[i * 3 + k] - at[j * 3 + k]; v - b * (v / b).round() }; [d(0), d(1), d(2)] }
    /// What does not stretch is put back to its length, along where it was before the step.
    fn hold(&mut self, was: &[f64], dt: f64) {
        let b = self.box_;
        for h in 0..self.held.len() {
            let Held { from, to, water } = self.held[h];
            if water {
                let f = &self.fixed[from..to];
                let old: [[f64; 3]; 3] = core::array::from_fn(|c| Self::side(was, f[c].i, f[c].j, b));
                for _ in 0..12 {
                    let now: [[f64; 3]; 3] = core::array::from_fn(|c| Self::side(&self.at, f[c].i, f[c].j, b));
                    let off: [f64; 3] = core::array::from_fn(|c| now[c].iter().map(|v| v * v).sum::<f64>() - f[c].d2);
                    if off.iter().zip(f).all(|(o, f)| o.abs() < 1e-11 * f.d2) { break; }
                    let m: [[f64; 3]; 3] = core::array::from_fn(|r| core::array::from_fn(|c| {
                        let mut by = 0.0;
                        for (p, s) in [(f[r].i, 1.0), (f[r].j, -1.0)] { for (q, t) in [(f[c].i, 1.0), (f[c].j, -1.0)] { if p == q { by += s * t / self.mass[p]; } } }
                        2.0 * by * (now[r][0] * old[c][0] + now[r][1] * old[c][1] + now[r][2] * old[c][2])
                    }));
                    let g = solve(m, off);
                    for c in 0..3 { for (p, s) in [(f[c].i, -1.0), (f[c].j, 1.0)] { for k in 0..3 { let d = s * g[c] * old[c][k] / self.mass[p]; self.at[p * 3 + k] += d; if dt > 0.0 { self.speed[p * 3 + k] += d / dt; } } } }
                }
            } else {
                for _ in 0..60 {
                    let mut done = true;
                    for c in from..to {
                        let Fixed { i, j, d2 } = self.fixed[c];
                        let now = Self::side(&self.at, i, j, b);
                        let off = now.iter().map(|v| v * v).sum::<f64>() - d2;
                        if off.abs() < 1e-9 * d2 { continue; }
                        done = false;
                        let old = Self::side(was, i, j, b);
                        let (p, q) = (1.0 / self.mass[i], 1.0 / self.mass[j]);
                        let g = off / (2.0 * (p + q) * (now[0] * old[0] + now[1] * old[1] + now[2] * old[2]));
                        for k in 0..3 { let d = g * old[k]; self.at[i * 3 + k] -= d * p; self.at[j * 3 + k] += d * q; if dt > 0.0 { self.speed[i * 3 + k] -= d * p / dt; self.speed[j * 3 + k] += d * q / dt; } }
                    }
                    if done { break; }
                }
            }
        }
    }
    /// And no part of it is moving along itself.
    fn still(&mut self) {
        let b = self.box_;
        for h in 0..self.held.len() {
            let Held { from, to, water } = self.held[h];
            if water {
                let f = &self.fixed[from..to];
                let now: [[f64; 3]; 3] = core::array::from_fn(|c| Self::side(&self.at, f[c].i, f[c].j, b));
                let off: [f64; 3] = core::array::from_fn(|c| (0..3).map(|k| now[c][k] * (self.speed[f[c].i * 3 + k] - self.speed[f[c].j * 3 + k])).sum());
                let m: [[f64; 3]; 3] = core::array::from_fn(|r| core::array::from_fn(|c| {
                    let mut by = 0.0;
                    for (p, s) in [(f[r].i, 1.0), (f[r].j, -1.0)] { for (q, t) in [(f[c].i, 1.0), (f[c].j, -1.0)] { if p == q { by += s * t / self.mass[p]; } } }
                    by * (now[r][0] * now[c][0] + now[r][1] * now[c][1] + now[r][2] * now[c][2])
                }));
                let g = solve(m, off);
                for c in 0..3 { for (p, s) in [(f[c].i, -1.0), (f[c].j, 1.0)] { for k in 0..3 { self.speed[p * 3 + k] += s * g[c] * now[c][k] / self.mass[p]; } } }
            } else {
                for _ in 0..60 {
                    let mut done = true;
                    for c in from..to {
                        let Fixed { i, j, d2 } = self.fixed[c];
                        let now = Self::side(&self.at, i, j, b);
                        let off: f64 = (0..3).map(|k| now[k] * (self.speed[i * 3 + k] - self.speed[j * 3 + k])).sum();
                        if off.abs() < 1e-10 * d2 { continue; }
                        done = false;
                        let (p, q) = (1.0 / self.mass[i], 1.0 / self.mass[j]);
                        let g = off / ((p + q) * d2);
                        for k in 0..3 { self.speed[i * 3 + k] -= g * now[k] * p; self.speed[j * 3 + k] += g * now[k] * q; }
                    }
                    if done { break; }
                }
            }
        }
    }
    fn free(&self) -> f64 { (3 * self.n) as f64 - self.fixed.len() as f64 - 3.0 }
    fn moving(&self) -> f64 { let mut sum = 0.0; for i in 0..self.n { for k in 0..3 { sum += self.mass[i] * self.speed[i * 3 + k].powi(2); } } 0.5 * sum / FORCE }
    fn warm(&mut self, kelvin: f64) {
        let mut drift = [0.0; 3];
        let mut total = 0.0;
        for i in 0..self.n { let m = self.mass[i]; total += m; let by = (KB * kelvin * FORCE / m).sqrt(); for (k, d) in drift.iter_mut().enumerate() { let v = by * self.normal(); self.speed[i * 3 + k] = v; *d += v * m; } }
        for i in 0..self.n { for (k, d) in drift.iter().enumerate() { self.speed[i * 3 + k] -= d / total; } }
        self.still();
        let has = 2.0 * self.moving() / (self.free() * KB);
        let by = (kelvin / has.max(1e-9)).sqrt();
        for v in self.speed.iter_mut() { *v *= by; }
    }
    /// Bussi, Donadio and Parrinello (2007): all of it a little faster or slower, by just as much as chance would have it.
    fn temper(&mut self, kelvin: f64, keep: f64) {
        let free = self.free();
        let (now, mean) = (self.moving(), 0.5 * KB * kelvin);
        let one = self.normal();
        let mut rest = 0.0;
        // The sum of so many squares. Past a few dozen it is as good as Wilson and Hilferty's.
        let m = free - 1.0;
        if m > 60.0 { let z = self.normal(); rest = m * (1.0 - 2.0 / (9.0 * m) + z * (2.0 / (9.0 * m)).sqrt()).powi(3); } else { for _ in 0..m.max(0.0) as usize { rest += self.normal().powi(2); } }
        let c = keep;
        let next = c * now + (1.0 - c) * mean * (rest + one * one) + 2.0 * one * (c * (1.0 - c) * now * mean).max(0.0).sqrt();
        let by = (next.max(0.0) / now.max(1e-12)).sqrt();
        for v in self.speed.iter_mut() { *v *= by; }
    }
    /// The whole of it going nowhere. Jostling leaves it with a drift, which would be taken for things in it wandering.
    fn calm(&mut self) {
        let mut drift = [0.0; 3];
        let total: f64 = self.mass.iter().sum();
        for i in 0..self.n { for (k, d) in drift.iter_mut().enumerate() { *d += self.mass[i] * self.speed[i * 3 + k]; } }
        for i in 0..self.n { for (k, d) in drift.iter().enumerate() { self.speed[i * 3 + k] -= d / total; } }
    }
    /// So many steps. `rub` is Langevin's, each femtosecond; nought is without any, and less than that lets no heat in or out at all.
    fn run(&mut self, steps: usize, dt: f64, kelvin: f64, rub: f64) {
        let n = self.n;
        let mut was = vec![0.0; n * 3];
        let keep = (-rub * dt).exp();
        for s in 0..steps {
            for i in 0..n { let by = 0.5 * dt * FORCE / self.mass[i]; for k in i * 3..i * 3 + 3 { self.speed[k] += self.push[k] * by; } }
            was.copy_from_slice(&self.at);
            for k in 0..n * 3 { self.at[k] += dt * self.speed[k]; }
            self.hold(&was, dt);
            if s + 1 == steps { self.forces::<true>() } else { self.forces::<false>() }
            for i in 0..n { let by = 0.5 * dt * FORCE / self.mass[i]; for k in i * 3..i * 3 + 3 { self.speed[k] += self.push[k] * by; } }
            if rub > 0.0 { for i in 0..n { let by = ((1.0 - keep * keep) * KB * kelvin * FORCE / self.mass[i]).sqrt(); for k in i * 3..i * 3 + 3 { let z = self.normal(); self.speed[k] = keep * self.speed[k] + by * z; } } }
            self.still();
            if s % 50 == 49 || s + 1 == steps { self.calm(); }
            if rub == 0.0 && s % 10 == 9 { self.temper(kelvin, (-10.0 * dt / 500.0f64).exp()); }
        }
        if !self.energy.is_finite() { self.broken = true; }
    }
    /// Downhill, and never far at once.
    fn settle(&mut self, steps: usize) {
        let mut most = 0.05;
        self.forces::<true>();
        let mut last = self.energy;
        let mut was = vec![0.0; self.n * 3];
        for _ in 0..steps {
            let hardest = self.push.iter().fold(1e-9f64, |a, b| a.max(b.abs()));
            was.copy_from_slice(&self.at);
            for k in 0..self.n * 3 { self.at[k] += self.push[k] * most / hardest; }
            self.hold(&was, 0.0);
            self.forces::<true>();
            most = if self.energy < last { (most * 1.1f64).min(0.2) } else { most * 0.6 };
            last = self.energy;
            if most < 1e-5 { return; }
        }
    }
    /// Another size of box, with each thing in it moved and none of them squashed.
    fn resize(&mut self, to: f64) {
        let by = to / self.box_;
        for &(from, end) in &self.things { for k in 0..3 {
            let mut middle = 0.0;
            for i in from..end { middle += self.at[i * 3 + k] / (end - from) as f64; }
            for i in from..end { self.at[i * 3 + k] += middle * (by - 1.0); }
        } }
        self.box_ = to;
        self.stale = true;
    }
    /// One try at another size, kept as often as it should be at that pressure.
    fn breathes(&mut self, kelvin: f64, atm: f64) {
        if !self.fresh { self.forces::<true>(); }
        let (e0, b0) = (self.energy, self.box_);
        let keep = self.at.clone();
        let v0 = b0.powi(3);
        let v1 = v0 * (1.0 + self.breathe * (2.0 * self.random() - 1.0));
        let b1 = v1.cbrt();
        self.tries += 1;
        let beta = 1.0 / (KB * kelvin);
        let fits = b1 > 2.0 * (self.reach + self.skin) + 0.02;
        let mut kept = false;
        if fits {
            self.resize(b1);
            self.forces::<true>();
            let w = self.energy - e0 + atm * ATM * (v1 - v0) - self.things.len() as f64 * (v1 / v0).ln() / beta;
            kept = w <= 0.0 || self.random() < (-beta * w).exp();
        }
        if kept { self.taken += 1; } else if fits { self.at = keep; self.box_ = b0; self.stale = true; self.forces::<true>(); }
        if self.tries == 20 { let share = self.taken as f64 / 20.0; self.breathe = (self.breathe * if share > 0.5 { 1.3 } else if share < 0.25 { 0.75 } else { 1.0 }).clamp(1e-4, 0.15); self.tries = 0; self.taken = 0; }
    }
    /// What the first so many atoms and the rest do to each other: by their charges, and by clinging.
    fn across(&mut self, edge: usize) -> (f64, f64) {
        self.place();
        if self.stale || self.moved() { self.relist(); }
        let (mut charge, mut cling) = (0.0, 0.0);
        let mut from = 0;
        for i in 0..self.n {
            let to = self.ends[i];
            for k in from..to {
                let j = self.list[k] as usize;
                if j >= self.n || (i < edge) == (j < edge) { continue; }
                let [x, y, z] = self.between(i, j);
                let r2 = x * x + y * y + z * z;
                if r2 >= self.reach * self.reach { continue; }
                let r = r2.sqrt();
                let at = (self.kind[i] as usize * self.kinds + self.kind[j] as usize) * 2;
                let i6 = 1.0 / (r2 * r2 * r2);
                cling += self.pairs[at] as f64 * i6 * i6 - self.pairs[at + 1] as f64 * i6;
                charge += self.charge[i] * self.charge[j] * COULOMB * ((1.0 - erf(self.damp * r)) / r - self.edge + self.slope * (r - self.reach));
            }
            from = to;
        }
        (charge, cling)
    }
}
fn solve(m: [[f64; 3]; 3], v: [f64; 3]) -> [f64; 3] {
    let cross = |a: [f64; 3], b: [f64; 3]| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let (c0, c1, c2) = (cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1]));
    let det = dot(m[0], c0);
    core::array::from_fn(|k| (v[0] * c0[k] + v[1] * c1[k] + v[2] * c2[k]) / det)
}

static mut SIM: Option<Sim> = None;
fn sim() -> &'static mut Sim { unsafe { (*core::ptr::addr_of_mut!(SIM)).as_mut().unwrap() } }

#[no_mangle]
pub extern "C" fn room(bytes: usize) -> *mut u8 { let mut v = vec![0u64; bytes / 8 + 1]; let p = v.as_mut_ptr() as *mut u8; core::mem::forget(v); p }

/// Everything about what is in the box, as one run of numbers and one of counts.
///
/// Counts: n, kinds, things, bonds, angles, turns, apart, near, fixed, held; then kind of each atom,
/// thing of each atom, and the members of each of those in that order.
/// Numbers: box, reach, skin, seed, damping; then place, mass and charge of the atoms, the pairs of
/// kinds, and what goes with bonds (2), angles (2), turns (3), near (3) and fixed (1).
#[no_mangle]
pub extern "C" fn make(f: *const f64, fl: usize, w: *const i32, wl: usize) {
    let (f, w) = unsafe { (core::slice::from_raw_parts(f, fl), core::slice::from_raw_parts(w, wl)) };
    let c: Vec<usize> = w[..10].iter().map(|v| *v as usize).collect();
    let (n, kinds) = (c[0], c[1]);
    let mut i = 10;
    let mut ints = |many: usize| { let s = &w[i..i + many]; i += many; s.iter().map(|v| *v as usize).collect::<Vec<_>>() };
    let (kind, thing) = (ints(n), ints(n));
    let (bonds, angles, turns, apart, near, fixed, held) = (ints(c[3] * 2), ints(c[4] * 3), ints(c[5] * 4), ints(c[6] * 2), ints(c[7] * 2), ints(c[8] * 2), ints(c[9] * 3));
    let mut k = 5;
    let mut nums = |many: usize| { let s = f[k..k + many].to_vec(); k += many; s };
    let (at, mass, charge, pairs) = (nums(n * 3), nums(n), nums(n), nums(kinds * kinds * 2));
    let (bf, af, tf, nf, xf) = (nums(c[3] * 2), nums(c[4] * 2), nums(c[5] * 3), nums(c[7] * 3), nums(c[8]));
    let mut things: Vec<(usize, usize)> = Vec::new();
    for (a, &t) in thing.iter().enumerate() { if t == things.len() { things.push((a, a + 1)); } else { things[t].1 = a + 1; } }
    let mut skip = vec![Vec::new(); n];
    for p in apart.chunks(2).chain(near.chunks(2)) { skip[p[0].min(p[1])].push(p[0].max(p[1]) as u32); }
    let (reach, damp) = (f[1], f[4]);
    let pi = core::f64::consts::PI.sqrt();
    // What is left of a charge's pull once one over the distance is taken away is smooth, all the way in.
    let fast = fitted(reach * reach, |r2| { let r = r2.sqrt(); if r < 0.3 { let a = damp; return 4.0 * a.powi(3) / (3.0 * pi) * (1.0 - 0.6 * a * a * r2 + 3.0 / 14.0 * (a * a * r2).powi(2)); } erf(damp * r) / (r2 * r) - 2.0 * damp / pi * (-(damp * r).powi(2)).exp() / r2 });
    let deep = fitted(reach * reach, |r2| { let r = r2.sqrt(); if r < 1e-4 { 2.0 * damp / pi } else { erf(damp * r) / r } });
    let edge = (1.0 - erf(damp * reach)) / reach;
    let slope = (1.0 - erf(damp * reach)) / (reach * reach) + 2.0 * damp / pi * (-(damp * reach).powi(2)).exp() / reach;
    let mut count = vec![0.0; kinds];
    for &k in &kind { count[k] += 1.0; }
    let mut tail = 0.0;
    for a in 0..kinds { for b in 0..kinds { let p = (a * kinds + b) * 2; tail += count[a] * count[b] * (pairs[p] / (9.0 * reach.powi(9)) - pairs[p + 1] / (3.0 * reach.powi(3))); } }
    let mut spot = vec![0.0f32; (n + 1) * 4];
    for v in &mut spot[n * 4..n * 4 + 3] { *v = f32::NAN; }
    let mut all: Vec<u32> = kind.iter().map(|v| *v as u32).collect();
    all.push(0);
    let it = Sim {
        n, box_: f[0], reach, skin: f[2], damp, speed: vec![0.0; n * 3], push: vec![0.0; n * 3], listed: at.clone(), at, mass, charge, kind: all, kinds, pairs: pairs.iter().map(|v| *v as f32).collect(),
        things,
        bonds: (0..c[3]).map(|b| (bonds[b * 2], bonds[b * 2 + 1], bf[b * 2], bf[b * 2 + 1])).collect(),
        angles: (0..c[4]).map(|a| (angles[a * 3], angles[a * 3 + 1], angles[a * 3 + 2], af[a * 2], af[a * 2 + 1])).collect(),
        turns: (0..c[5]).map(|t| (turns[t * 4], turns[t * 4 + 1], turns[t * 4 + 2], turns[t * 4 + 3], tf[t * 3], tf[t * 3 + 1], tf[t * 3 + 2])).collect(),
        near: (0..c[7]).map(|p| (near[p * 2], near[p * 2 + 1], nf[p * 3], nf[p * 3 + 1], nf[p * 3 + 2] * COULOMB)).collect(),
        fixed: (0..c[8]).map(|x| Fixed { i: fixed[x * 2], j: fixed[x * 2 + 1], d2: xf[x] * xf[x] }).collect(),
        held: (0..c[9]).map(|h| Held { from: held[h * 3], to: held[h * 3 + 1], water: held[h * 3 + 2] == 1 }).collect(),
        skip, spot, felt: vec![0.0; (n + 1) * 4], list: Vec::with_capacity(n * 260), ends: Vec::with_capacity(n), stale: true, energy: 0.0, fresh: false, fast, deep, edge, slope, field: 0.0,
        tail: 2.0 * core::f64::consts::PI * tail, rng: [(f[3] as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1, (f[3] as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9) ^ 0x94D0_49BB_1331_11EB], spare: None, breathe: 0.01, tries: 0, taken: 0, broken: false,
    };
    unsafe { *core::ptr::addr_of_mut!(SIM) = Some(it); }
    let s = sim();
    for _ in 0..20 { s.random(); }
    // As it was drawn, but with what is rigid at its own length.
    let was = s.at.clone();
    s.hold(&was, 0.0);
    s.forces::<true>();
}
#[no_mangle] pub extern "C" fn places() -> *mut f64 { sim().at.as_mut_ptr() }
#[no_mangle] pub extern "C" fn speeds() -> *mut f64 { sim().speed.as_mut_ptr() }
#[no_mangle] pub extern "C" fn pushes() -> *const f64 { sim().push.as_ptr() }
#[no_mangle] pub extern "C" fn again() -> f64 { let s = sim(); s.stale = true; s.forces::<true>(); s.energy }
#[no_mangle] pub extern "C" fn energy() -> f64 { let s = sim(); if !s.fresh { s.forces::<true>(); } s.energy }
#[no_mangle] pub extern "C" fn moving() -> f64 { sim().moving() }
#[no_mangle] pub extern "C" fn free() -> f64 { sim().free() }
#[no_mangle] pub extern "C" fn width() -> f64 { sim().box_ }
#[no_mangle] pub extern "C" fn warm(kelvin: f64) { sim().warm(kelvin) }
#[no_mangle] pub extern "C" fn run(steps: usize, dt: f64, kelvin: f64, rub: f64) -> i32 { let s = sim(); s.run(steps, dt, kelvin, rub); s.broken as i32 }
#[no_mangle] pub extern "C" fn settle(steps: usize) { sim().settle(steps) }
#[no_mangle] pub extern "C" fn resize(to: f64) { let s = sim(); s.resize(to); s.forces::<true>(); }
#[no_mangle] pub extern "C" fn breathe(kelvin: f64, atm: f64) { sim().breathes(kelvin, atm) }
#[no_mangle] pub extern "C" fn field(kcal: f64) { let s = sim(); s.field = kcal; s.forces::<true>(); }
#[no_mangle] pub extern "C" fn charge_across(edge: usize) -> f64 { sim().across(edge).0 }
#[no_mangle] pub extern "C" fn cling_across(edge: usize) -> f64 { sim().across(edge).1 }
