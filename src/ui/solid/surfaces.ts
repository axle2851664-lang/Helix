/**
 * What bone, wood, stone, steel, skin and the rest look like close to, worked out for each
 * point and not taken from pictures, so that it goes right through a thing that is cut and
 * never repeats. `q` is the place in millimetres, `foot` how many of those one point of the
 * screen covers: what is finer than that is left out, or it would glitter.
 */
export const SURFACE = `
struct Look { vec3 base; float metal; float rough; float soft; vec3 glow; float fuzz; float coat; };
float h3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
/** Turned between one size and the next, or all of them would line up with the same grid and it would be seen. */
const mat3 TURN = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
/** Several sizes of it at once, from the largest down to what can still be seen. */
float fb(vec3 p, float fine) { float s = 0.0, a = 0.5, w = 0.0; for (int i = 0; i < 5; i++) { float k = clamp(2.0 - fine * 2.4, 0.0, 1.0); if (k <= 0.0) break; s += a * k * vn(p); w += a * k; p = TURN * p * 2.03 + vec3(17.3, 9.1, 5.7); a *= 0.5; fine *= 2.03; } return w > 0.0 ? s / w : 0.5; }
/** How near the nearest two of a crowd of points are. Eight are looked at and not the usual twenty-seven, and kept off the edges so that the nearest is nearly always among them. */
vec2 cells(vec3 p) { p -= 0.5; vec3 i = floor(p), f = fract(p); vec2 d = vec2(8.0); for (int k = 0; k < 8; k++) { vec3 g = vec3(k & 1, (k >> 1) & 1, k >> 2); vec3 r = g + 0.14 + 0.72 * h33(i + g) - f; float w = dot(r, r); if (w < d.x) d = vec2(w, d.x); else if (w < d.y) d.y = w; } return sqrt(d); }
/** As fibres that grew lie: along the thing, and bent round whatever was in the way. */
vec3 grown(vec3 q) { return q + 16.0 * (vec3(vn(q * 0.035), vn(q * 0.035 + 7.0), vn(q * 0.035 + 15.0)) - 0.5) + 3.0 * (vec3(vn(q * 0.16), 0.5, vn(q * 0.16 + 9.0)) - 0.5); }
float seenAt(float size, float foot) { return 1.0 - smoothstep(size * 0.35, size * 1.1, foot); }
/** How far it stands out at a place, in millimetres. */
float high(int k, vec3 q, vec3 n, float foot) {
  if (k == 1) { float pores = smoothstep(0.34, 0.10, cells(q / 1.9).x) * smoothstep(0.52, 0.74, vn(q * 0.09)) * seenAt(1.2, foot);
    float line = abs(fb(q * 0.021 + 0.10 * fb(TURN * q * 0.16, foot * 0.16), foot * 0.02) - 0.5), seam = smoothstep(0.006, 0.0, line) * smoothstep(0.52, 0.68, vn(q * 0.011 + 4.0));
    return 0.9 * fb(q * 0.10, foot * 0.10) + 0.16 * fb(q * 0.75, foot * 0.75) - 0.26 * pores - 0.5 * seam; }
  if (k == 2) return 0.16 * fb(q * vec3(0.9, 0.16, 0.9), foot * 0.9) + 0.03 * vn(q * vec3(6.0, 0.7, 6.0)) * seenAt(0.5, foot);
  if (k == 3) { float r = length(q.xz + 9.0 * (fb(q * vec3(0.02, 0.006, 0.02), 0.0) - 0.5)) / 3.4 + 0.5 * vn(q * vec3(0.06, 0.012, 0.06)); return -0.16 * smoothstep(0.5, 0.95, fract(r)) - 0.20 * smoothstep(0.62, 0.84, vn(q * vec3(2.6, 0.10, 2.6))) * seenAt(0.9, foot); }
  if (k == 4) return 2.2 * fb(q * 0.10, foot * 0.10) + 0.7 * fb(q * 0.6, foot * 0.6) - 0.5 * smoothstep(0.25, 0.0, cells(q / 3.4).x);
  if (k == 5) return 0.05 * fb(q * 0.2, foot * 0.2);
  if (k == 6) return 0.022 * vn(q * vec3(0.12, 9.0, 9.0)) * seenAt(0.3, foot) + 0.016 * vn(q * vec3(0.3, 22.0, 22.0)) * seenAt(0.14, foot);
  if (k == 7) return 0.010 * fb(q * 0.35, foot * 0.35);
  if (k == 8) return 0.9 * smoothstep(0.40, 0.62, fb(q * 0.07, foot * 0.07)) * (0.5 + fb(q * 0.9, foot * 0.9));
  if (k == 9) return 0.018 * vn(q * 3.0) * seenAt(0.5, foot);
  if (k == 10) return 0.05 * fb(q * 2.2, foot * 2.2);
  if (k == 11) { vec2 c = cells(q / 2.3); return 0.34 * smoothstep(0.0, 0.34, c.y - c.x) * seenAt(1.6, foot) + 0.3 * fb(q * 0.12, foot * 0.12); }
  if (k == 12) { vec3 a = abs(n); vec2 u = a.x > a.y && a.x > a.z ? q.zy : a.y > a.z ? q.xz : q.xy; u *= 4.6; float over = step(0.0, sin(u.x * 0.5) * sin(u.y * 0.5)); return (0.12 * mix(abs(sin(u.x)), abs(sin(u.y)), over)) * seenAt(0.9, foot) + 0.10 * fb(q * 0.5, foot * 0.5); }
  if (k == 13) { vec2 c = cells(q / 1.25); return 0.10 * smoothstep(0.0, 0.4, c.y - c.x) * seenAt(0.9, foot) + 0.14 * fb(q * 0.35, foot * 0.35) - 0.06 * smoothstep(0.26, 0.06, c.x) * seenAt(0.7, foot); }
  if (k == 14) return 0.45 * fb(grown(q) * vec3(0.50, 0.11, 0.50), foot * 0.5) + 0.40 * fb(q * 0.16, foot * 0.16);
  if (k == 15) return 0.9 * vn(q * vec3(2.3, 0.22, 2.3) + 1.6 * vn(q * 0.10)) * seenAt(1.0, foot) + 0.8 * fb(q * vec3(0.5, 0.10, 0.5), foot * 0.5);
  if (k == 16) return 0.03 * fb(q * 0.5, foot * 0.5);
  if (k == 17) return 0.16 * fb(q * vec3(0.25, 1.6, 0.25), foot * 1.4) + 0.10 * fb(q * 1.5, foot * 1.5);
  if (k == 18) return 0.55 * fb(q * 0.6, foot * 0.6) - 0.9 * smoothstep(0.24, 0.05, cells(q / 4.2).x) * step(0.45, vn(q * 0.16));
  if (k == 19) { float v = abs(fract(q.y / 7.0 + abs(q.x) / 9.0) - 0.5); return 0.30 * smoothstep(0.10, 0.0, v) * seenAt(1.2, foot) + 0.3 * fb(q * 0.35, foot * 0.35); }
  if (k == 20) { vec2 c = cells(q * vec3(0.26, 0.20, 0.26)); return 0.9 * smoothstep(0.0, 0.42, c.y - c.x) * seenAt(3.0, foot) + 0.1 * fb(q, foot); }
  return 0.0;
}
/** And of what colour it is there, how it shines, and how the light goes into it. */
void dress(int k, vec3 q, float foot, float open, inout Look s) {
  float big = fb(q * 0.035, foot * 0.035), mid = fb(q * 0.22, foot * 0.22);
  if (k == 1) { s.base *= 0.80 + 0.36 * mid; s.base = mix(s.base, s.base * vec3(0.74, 0.54, 0.34), 0.62 * smoothstep(0.46, 0.74, big)); s.base = mix(s.base, vec3(0.13, 0.072, 0.034), 0.62 * pow(1.0 - open, 1.5));
    float line = abs(fb(q * 0.021 + 0.10 * fb(TURN * q * 0.16, foot * 0.16), foot * 0.02) - 0.5); s.base *= 1.0 - 0.42 * smoothstep(0.006, 0.0, line) * smoothstep(0.52, 0.68, vn(q * 0.011 + 4.0)); s.base *= 1.0 - 0.26 * smoothstep(0.34, 0.10, cells(q / 1.9).x) * smoothstep(0.52, 0.74, vn(q * 0.09)) * seenAt(1.2, foot); s.rough = mix(s.rough, 0.78, mid); }
  else if (k == 2) { s.base *= 0.86 + 0.24 * mid; s.base = mix(s.base, vec3(0.34, 0.20, 0.09), 0.55 * pow(1.0 - open, 1.7)); s.coat = 0.5; }
  else if (k == 3) { float r = length(q.xz + 9.0 * (fb(q * vec3(0.02, 0.006, 0.02), 0.0) - 0.5)) / 3.4 + 0.5 * vn(q * vec3(0.06, 0.012, 0.06)); float late = smoothstep(0.35, 0.93, fract(r)) * (1.0 - smoothstep(0.95, 1.0, fract(r)));
    s.base *= mix(1.18, 0.46, late * (0.45 + 0.55 * big)); s.base *= 0.84 + 0.32 * vn(q * vec3(3.1, 0.07, 3.1)); s.base *= 1.0 - 0.5 * smoothstep(0.62, 0.84, vn(q * vec3(2.6, 0.10, 2.6))) * seenAt(0.9, foot); s.rough += 0.16 * late - 0.06; s.coat = 0.18; }
  else if (k == 4) { float c = h3(floor(q / 2.1) + floor(cells(q / 2.1).x * 3.0)); vec2 g = cells(q / 2.6); s.base *= 0.62 + 0.62 * mid; s.base = mix(s.base, vec3(0.30, 0.27, 0.26), 0.5 * smoothstep(0.45, 0.25, g.x) * step(0.62, h3(floor(q / 2.6)))); s.base = mix(s.base, vec3(0.035), 0.6 * step(0.84, c) * seenAt(2.0, foot)); }
  else if (k == 5) { float v = abs(sin(q.x * 0.045 + q.y * 0.02 + 6.5 * fb(q * 0.022, 0.0))); float w = abs(sin(q.z * 0.06 - q.y * 0.03 + 7.0 * fb(q * 0.031 + 9.0, 0.0))); s.base = mix(s.base, s.base * vec3(0.30, 0.31, 0.35), 0.85 * smoothstep(0.13, 0.0, v) + 0.4 * smoothstep(0.05, 0.0, w)); s.base *= 0.9 + 0.14 * mid; s.coat = 0.5; }
  else if (k == 6 || k == 7) { s.rough = clamp(s.rough + 0.20 * (fb(q * 0.09, foot * 0.09) - 0.45) + (k == 6 ? 0.10 * vn(q * vec3(0.10, 7.0, 7.0)) * seenAt(0.4, foot) : 0.0), 0.04, 1.0); s.base *= 1.0 - 0.35 * pow(1.0 - open, 2.0); }
  else if (k == 8) { float r = smoothstep(0.38, 0.58, fb(q * 0.07, foot * 0.07) + 0.18 * (1.0 - open)); s.base = mix(s.base, mix(vec3(0.24, 0.062, 0.014), vec3(0.085, 0.024, 0.010), fb(q * 0.6, foot * 0.6)), r); s.metal *= 1.0 - r; s.rough = mix(s.rough, 0.96, r); }
  else if (k == 9) { s.rough += 0.06 * (mid - 0.5); s.base *= 0.97 + 0.06 * mid; }
  else if (k == 10) { s.base *= 0.86 + 0.28 * mid; }
  else if (k == 11) { vec2 c = cells(q / 2.3); s.base *= (0.66 + 0.52 * mid) * (0.62 + 0.38 * smoothstep(0.0, 0.3, c.y - c.x)); s.rough += 0.20 * (1.0 - smoothstep(0.0, 0.3, c.y - c.x)); s.coat = 0.15; }
  else if (k == 12) { s.base *= 0.74 + 0.44 * mid; s.fuzz = 0.55; }
  else if (k == 13) { s.base = mix(s.base, s.base * vec3(1.12, 0.66, 0.60), smoothstep(0.35, 0.75, big)); s.base *= 0.88 + 0.22 * mid; s.base = mix(s.base, s.base * vec3(0.72, 0.38, 0.33), 0.75 * pow(1.0 - open, 1.4)); s.rough = clamp(s.rough + 0.24 * (fb(q * 0.5, foot * 0.5) - 0.45), 0.22, 0.8); s.coat = 0.12; s.fuzz = 0.06; }
  else if (k == 14) { float f = fb(grown(q) * vec3(0.50, 0.11, 0.50), foot * 0.5); s.base = mix(s.base, vec3(dot(s.base, vec3(0.30, 0.59, 0.11))) * vec3(1.25, 0.92, 0.84), 0.30); s.base *= 0.52 + 0.72 * f; s.base = mix(s.base, vec3(0.52, 0.33, 0.17), 0.5 * smoothstep(0.56, 0.74, fb(q * 0.05 + 11.0, foot * 0.05))); float v = abs(fb(q * 0.045 + 5.0, 0.0) - 0.5); s.base = mix(s.base, vec3(0.16, 0.020, 0.045), 0.75 * smoothstep(0.016, 0.004, v)); s.base *= 1.0 - 0.45 * pow(1.0 - open, 1.5); s.rough = mix(s.rough, 0.5, mid); s.coat = 0.9; }
  else if (k == 15) { float f = vn(q * vec3(2.3, 0.22, 2.3) + 1.6 * vn(q * 0.10)); s.base *= 0.45 + 0.95 * f * (0.6 + 0.7 * mid); s.base = mix(s.base, s.base * 0.45, smoothstep(0.48, 0.70, big)); s.fuzz = 0.9; }
  else if (k == 16) { s.coat = 1.0; s.base *= 0.97 + 0.05 * mid; }
  else if (k == 17) { s.base *= 0.78 + 0.40 * fb(q * vec3(0.10, 0.9, 0.10), foot * 0.9); s.base = mix(s.base, vec3(0.50, 0.36, 0.27), 0.28 * smoothstep(0.55, 0.8, big)); }
  else if (k == 18) { s.base *= 0.68 + 0.58 * mid; s.base *= 1.0 - 0.3 * smoothstep(0.45, 0.7, big); }
  else if (k == 19) { float v = abs(fract(q.y / 7.0 + abs(q.x) / 9.0) - 0.5); s.base = mix(s.base * (0.72 + 0.5 * mid), s.base * vec3(1.9, 1.75, 1.3), 0.6 * smoothstep(0.10, 0.0, v)); s.coat = 0.25; }
  else if (k == 20) { vec2 c = cells(q * vec3(0.26, 0.20, 0.26)); s.base *= (0.58 + 0.7 * smoothstep(0.0, 0.4, c.y - c.x)) * (0.75 + 0.5 * big); s.coat = 0.35; }
}`;
