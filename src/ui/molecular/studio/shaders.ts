/**
 * The things themselves, worked out for every point of the screen by the graphics card.
 *
 * Each scene is a few shapes given by how far any point is from them. A ray is sent from
 * the eye through each point, as far as it can go without hitting any, until it does; then
 * the light that falls there is added up: from two lamps, from the room, off a shiny table,
 * and through whatever can be seen through. What is in a scene, and where, comes from the
 * same numbers as everything that is said about it.
 */
export type SceneName = 'glass' | 'mix' | 'hang' | 'stretch' | 'line' | 'puddle' | 'heap' | 'balloon';
/** Points on a cord, and bodies in a glass. */
export const POINTS = 26;
export const NUMBERS = 10;

const COMMON = `#version 300 es
precision highp float;
precision highp int;
out vec4 ink;
uniform vec2 size;
uniform vec4 view; // middle of the free room across and up, half its height, and how near steps may end
uniform float time;
uniform mat3 cam;
uniform vec3 eye;
uniform vec4 P[${POINTS}];
uniform int many;
uniform vec4 A[${NUMBERS}];
const float PI = 3.14159265;
float sq(float x) { return x * x; }
float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float noise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float box(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
float can(vec3 p, float r, float h, float e) { vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h) + e; return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - e; }
float ring(vec3 p, float R, float r) { return length(vec2(length(p.xy) - R, p.z)) - r; }
float piece(vec3 p, vec4 a, vec4 b) { vec3 pa = p - a.xyz, ba = b.xyz - a.xyz; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-9), 0.0, 1.0); return length(pa - ba * h) - mix(a.w, b.w, h); }
/** The cord. A point with no thickness is where it has been torn. */
float cord(vec3 p) { float d = 1e3; for (int i = 0; i + 1 < many; i++) if (P[i].w > 0.0 && P[i + 1].w > 0.0) d = min(d, piece(p, P[i], P[i + 1])); return d; }
struct Stuff { vec3 tint; float rough; float metal; float through; };
const vec3 KEY = vec3(-0.5145, 0.7203, 0.4653);
`;

export const STUDIO = `
/** A dark room with a large soft lamp up at the left, a narrow one at the right, and a red one far behind. */
vec3 room(vec3 d, float rough) {
  vec3 c = mix(vec3(0.016, 0.013, 0.016), vec3(0.15, 0.135, 0.145), smoothstep(-0.35, 1.0, d.y));
  // A pale wall on the side that is looked from, or nothing that shines would have anything to show.
  float front = max(0.0, dot(d, normalize(cam[2] + vec3(0.0, 0.25, 0.0))));
  c += vec3(0.20, 0.185, 0.19) * front * front * (0.35 + 0.65 * smoothstep(-0.1, 0.35, d.y));
  float soft = 0.05 + rough * 0.9;
  vec3 kx = normalize(cross(vec3(0, 1, 0), KEY)), ky = cross(KEY, kx);
  float f = dot(d, KEY);
  if (f > 0.0) { vec2 q = abs(vec2(dot(d, kx), dot(d, ky)) / f) - vec2(0.42, 0.55); c += vec3(1.0, 0.97, 0.94) * 5.2 * (1.0 - smoothstep(-soft, soft, max(q.x, q.y))) / (1.0 + rough * 2.5); }
  vec3 s = normalize(vec3(0.93, 0.22, 0.12)), sx = normalize(cross(vec3(0, 1, 0), s)), sy = cross(s, sx);
  float g = dot(d, s);
  if (g > 0.0) { vec2 q = abs(vec2(dot(d, sx), dot(d, sy)) / g) - vec2(0.07, 1.2); c += vec3(1.0, 0.93, 0.95) * 2.6 * (1.0 - smoothstep(-soft * 0.6, soft * 0.6, max(q.x, q.y))) / (1.0 + rough * 3.0); }
  c += vec3(0.85, 0.03, 0.09) * 0.55 * pow(max(0.0, dot(d, normalize(vec3(0.35, 0.12, -1.0)))), mix(14.0, 5.0, rough));
  return c;
}
/** Behind it all: nearly black, with a soft light on the wall that the thing stands out against. */
vec3 far(vec3 d) { float m = max(0.0, dot(d, -cam[2])); return vec3(0.0050, 0.0036, 0.0046) + vec3(0.030, 0.019, 0.022) * pow(m, 42.0) + vec3(0.050, 0.003, 0.008) * pow(max(0.0, dot(d, normalize(-cam[2] + cam[0] * 0.5))), 26.0); }
const vec3 LAMP = vec3(1.95, 1.90, 1.84);
const float FAINT = 0.30;
`;
const OUTDOORS = `
/** Late in the day. A[9]: how sunny, how wet, how white with frost, and where: 0 the Earth, 1 the sea, 2 the Moon, 3 Mars, 4 Venus, 5 Jupiter. */
bool there(float n) { return abs(A[9].w - n) < 0.5; }
float clouds(vec3 d) { if (d.y < 0.02 || (A[9].w > 0.5 && A[9].w < 3.5)) return 0.0; vec2 q = d.xz / (d.y + 0.12); return smoothstep(0.46 - 0.16 * A[9].y, 0.78, fbm(vec3(q * 1.3 + time * 0.012, 3.0))); }
vec3 elsewhere(vec3 d, float rough) {
  float up = max(d.y, 0.0), s = max(0.0, dot(d, KEY));
  if (there(1.0)) {
    // Light comes down through it in moving shafts, and is all gone a little way off.
    float shaft = fbm(vec3(d.x * 7.0 + time * 0.06, d.z * 7.0, d.y * 1.5 + time * 0.03));
    vec3 c = mix(vec3(0.004, 0.030, 0.045), vec3(0.030, 0.20, 0.25), pow(0.5 + 0.5 * d.y, 2.2));
    return c + vec3(0.10, 0.34, 0.36) * pow(max(0.0, d.y), 3.0) * (0.4 + 1.3 * smoothstep(0.35, 0.75, shaft)) * (rough > 0.3 ? 0.5 : 1.0);
  }
  if (there(2.0)) {
    vec3 c = vec3(0.0012);
    vec3 g = floor(d * 150.0);
    if (rough < 0.2 && d.y > 0.0) c += vec3(0.9) * step(0.9972, hash(g)) * hash(g + 3.0) * smoothstep(0.75, 0.0, length(fract(d * 150.0) - 0.5) * 2.0);
    // The Earth, as large as it is from there, and lit from the same side.
    vec3 e = normalize(-cam[2] + cam[0] * 0.26 + vec3(0.0, 0.27, 0.0)); float k = dot(d, e);
    if (rough < 0.2 && k > 0.99915) { vec3 x = normalize(cross(vec3(0, 1, 0), e)), y = cross(e, x); vec2 q = vec2(dot(d, x), dot(d, y)) / sqrt(1.0 - 0.99915 * 0.99915); vec3 n = vec3(q, sqrt(max(0.0, 1.0 - dot(q, q)))); float day = max(0.0, dot(n, normalize(vec3(-0.6, 0.5, 0.6)))); float l = fbm(n * 2.6 + 4.0); vec3 t = mix(vec3(0.03, 0.10, 0.34), vec3(0.14, 0.20, 0.08), smoothstep(0.50, 0.56, l)); t = mix(t, vec3(0.8), smoothstep(0.50, 0.68, fbm(n * vec3(3.0, 6.0, 3.0) + 11.0))); c = t * day * 1.5 + vec3(0.05, 0.12, 0.3) * day * pow(1.0 - n.z, 3.0); }
    return c + vec3(1.0, 0.98, 0.95) * (rough > 0.3 ? 1.6 * pow(s, 30.0) : 12.0 * smoothstep(0.9990, 0.9996, s)) + vec3(0.16) * smoothstep(0.02, -0.35, d.y);
  }
  if (there(3.0)) return mix(vec3(0.34, 0.185, 0.095), vec3(0.11, 0.060, 0.038), smoothstep(0.0, 0.6, pow(up, 0.7))) + vec3(0.55, 0.62, 0.70) * (0.22 * pow(s, 22.0) + (rough > 0.3 ? 0.0 : 5.0 * smoothstep(0.9992, 0.9997, s)));
  if (there(4.0)) return mix(vec3(0.30, 0.16, 0.035), vec3(0.42, 0.25, 0.075), smoothstep(0.0, 0.7, up)) * (0.78 + 0.35 * clouds(vec3(d.x, up + 0.15, d.z)));
  // Bands of cloud below and above, blown along.
  float band = fbm(vec3(d.x * 1.3 + time * 0.10, d.y * 13.0 + 0.5 * fbm(vec3(d.xz * 3.0 + time * 0.05, 1.0)), d.z * 1.3));
  return mix(vec3(0.20, 0.10, 0.055), vec3(0.46, 0.37, 0.28), smoothstep(0.30, 0.68, band)) * (0.55 + 0.45 * smoothstep(-0.6, 0.5, d.y)) + vec3(0.9, 0.7, 0.5) * 0.25 * pow(s, 12.0);
}
vec3 room(vec3 d, float rough) {
  if (A[9].w > 0.5) return elsewhere(d, rough);
  float up = max(d.y, 0.0), fine = A[9].x;
  vec3 clear = mix(vec3(0.34, 0.135, 0.095), vec3(0.022, 0.034, 0.075), smoothstep(0.0, 0.42, pow(up, 0.6)));
  vec3 grey = mix(vec3(0.085, 0.086, 0.096), vec3(0.034, 0.037, 0.045), up);
  vec3 c = mix(grey, clear, fine);
  float s = max(0.0, dot(d, KEY));
  c += fine * (vec3(1.0, 0.62, 0.34) * 0.5 * pow(s, 10.0) + vec3(1.0, 0.86, 0.66) * (rough > 0.3 ? 1.2 * pow(s, 24.0) : 9.0 * smoothstep(0.9988, 0.9996, s) + 1.6 * pow(s, 220.0)));
  c = mix(c, mix(vec3(0.060, 0.062, 0.070), vec3(0.27, 0.145, 0.125), fine), clouds(d) * (0.45 + 0.35 * A[9].y));
  return d.y < 0.0 ? mix(c, vec3(0.045, 0.04, 0.035), smoothstep(0.0, -0.08, d.y)) : c;
}
vec3 far(vec3 d) { return room(d, 0.0); }
#define LAMP (there(1.0) ? vec3(0.18, 0.62, 0.66) : there(2.0) ? vec3(3.0, 2.95, 2.85) : there(3.0) ? vec3(1.35, 0.98, 0.72) : there(4.0) ? vec3(0.85, 0.52, 0.20) : there(5.0) ? vec3(0.8, 0.66, 0.5) : mix(vec3(0.34, 0.36, 0.40), vec3(2.3, 1.55, 1.0), A[9].x))
#define FAINT (there(2.0) ? 0.5 : 1.15)
`;

/** Needs \`map\`, which gives how far off the nearest thing is and which it is, and \`stuff\`, which says what it is made of. */
const LIGHT = `
vec2 map(vec3 p);
Stuff stuff(float id, vec3 p, inout vec3 n);
vec3 normal(vec3 p, float e) { vec2 k = vec2(1.0, -1.0); return normalize(k.xyy * map(p + k.xyy * e).x + k.yyx * map(p + k.yyx * e).x + k.yxy * map(p + k.yxy * e).x + k.xxx * map(p + k.xxx * e).x); }
vec2 march(vec3 o, vec3 d, float from, float to, int steps) {
  float t = from;
  for (int i = 0; i < steps; i++) { vec2 h = map(o + d * t); if (h.x < view.w * t) return vec2(t, h.y); t += h.x * 0.94; if (t > to) break; }
  return vec2(-1.0);
}
float shade(vec3 p, vec3 d) { float s = 1.0, t = 0.03; for (int i = 0; i < 26; i++) { float h = map(p + d * t).x; s = min(s, 9.0 * h / t); t += clamp(h, 0.025, 0.28); if (s < 0.01 || t > 5.0) break; } s = clamp(s, 0.0, 1.0); return s * s * (3.0 - 2.0 * s); }
float hollow(vec3 p, vec3 n) { float o = 0.0, w = 1.0; for (int i = 1; i <= 4; i++) { float h = 0.05 * float(i) * float(i) * 0.55; o += w * (h - map(p + n * h).x); w *= 0.72; } return clamp(1.0 - 1.9 * o, 0.0, 1.0); }
vec3 lit(vec3 p, vec3 d, Stuff m, vec3 n) {
  float open = hollow(p, n), sun = max(0.0, dot(n, KEY));
  sun *= sun > 0.0 ? shade(p + n * 0.006, KEY) : 0.0;
  vec3 base = m.tint * (1.0 - m.metal);
  // Some of what falls on rubber and wax comes out again a little way off.
  vec3 c = base * LAMP * mix(sun, 0.35 * smoothstep(-0.9, 1.0, dot(n, KEY)) + 0.65 * sun, m.through);
  c += base * FAINT * open * (0.55 + 0.45 * n.y) * room(vec3(0.0, 0.7, 0.3), 1.0) * 6.0;
  c += base * 0.16 * open * max(0.0, dot(n, normalize(vec3(0.9, 0.2, 0.3))));
  vec3 zero = mix(vec3(0.04), m.tint, m.metal);
  float edge = pow(1.0 - clamp(dot(n, -d), 0.0, 1.0), 5.0);
  vec3 shine = zero + (1.0 - zero) * edge * (1.0 - m.rough * 0.8);
  return c + shine * room(reflect(d, n), m.rough) * mix(open, 1.0, 0.35);
}`;
const TABLE = `
/** A black table, that shows a little of what is on it. */
vec3 table(vec3 o, vec3 d, float t) {
  vec3 p = o + d * t;
  float open = hollow(p, vec3(0, 1, 0)), sun = shade(p + vec3(0, 0.006, 0), KEY);
  float grain = 0.75 + 0.5 * noise(vec3(p.x * 3.0, 1.0, p.z * 46.0)) * noise(p * 9.0);
  vec3 c = vec3(0.016, 0.011, 0.013) * grain * (LAMP * 0.8 * sun + 0.5 * open);
  vec3 r = reflect(d, vec3(0, 1, 0));
  float edge = 0.045 + 0.6 * pow(1.0 - abs(d.y), 5.0);
  vec2 h = march(p + vec3(0, 0.004, 0), r, 0.02, 7.0, 46);
  vec3 seen;
  if (h.x > 0.0) { vec3 q = p + r * h.x, n = normal(q, 0.0016); Stuff m = stuff(h.y, q, n); seen = m.tint * (1.0 - m.metal) * (LAMP * 0.8 * max(0.0, dot(n, KEY)) + 0.35) + mix(vec3(0.04), m.tint, m.metal) * room(reflect(r, n), m.rough); seen *= exp(-h.x * 0.5); } else seen = room(r, 0.35) * 0.7;
  c += seen * edge;
  return mix(far(d), c, exp(-0.10 * sq(max(0.0, length(p.xz) - 0.9))));
}`;
const END = `
vec3 film(vec3 x) { x *= 1.0; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec2 q = (gl_FragCoord.xy - view.xy) / view.z;
  vec3 d = normalize(cam * vec3(q, -FOCAL));
  vec3 c = film(scene(eye, d));
  c = pow(c, vec3(1.0 / 2.2)) + (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 160.0;
  ink = vec4(c, 1.0);
}`;
export const FOCAL = 3.2;
/** Solid things on a table, and nothing that is seen through. */
const PLAIN = `
vec3 scene(vec3 o, vec3 d) {
  vec2 h = march(o, d, 1.0, 16.0, 110);
  float floor_ = d.y < -0.001 ? -o.y / d.y : -1.0;
  if (h.x > 0.0 && (floor_ < 0.0 || h.x < floor_)) { vec3 p = o + d * h.x, n = normal(p, 0.0012); Stuff m = stuff(h.y, p, n); return lit(p, d, m, n); }
  return floor_ > 0.0 ? table(o, d, floor_) : far(d);
}`;
const GROUND = `
/** Short grass and bare earth, as far as can be seen. */
vec3 land(vec3 o, vec3 d, float t) {
  vec3 p = o + d * t;
  float rough = fbm(vec3(p.xz * 2.2, 0.0)), fine = fbm(vec3(p.xz * 16.0, 4.0));
  // There is no ground to stand on there: only more cloud, a long way down.
  if (there(5.0)) return room(d, 0.0);
  vec3 grass = mix(vec3(0.014, 0.024, 0.010), vec3(0.044, 0.056, 0.024), fine), earth = mix(vec3(0.030, 0.021, 0.016), vec3(0.070, 0.052, 0.038), fine);
  grass *= 0.75 + 0.5 * noise(vec3(p.x * 42.0, 2.0, p.z * 90.0));
  vec3 tint = mix(grass, earth, smoothstep(0.50, 0.68, rough));
  if (A[9].w > 0.5) tint = there(1.0) ? mix(vec3(0.16, 0.15, 0.11), vec3(0.30, 0.28, 0.21), fine) : there(2.0) ? mix(vec3(0.065), vec3(0.155), fine) * (0.8 + 0.4 * rough) : there(3.0) ? mix(vec3(0.16, 0.062, 0.028), vec3(0.34, 0.155, 0.075), fine) : mix(vec3(0.060, 0.045, 0.030), vec3(0.19, 0.135, 0.075), fine);
  tint = mix(tint * (1.0 - 0.45 * A[9].y * (A[9].w > 0.5 ? 0.0 : 1.0)), vec3(0.62, 0.66, 0.72), A[9].z * smoothstep(0.25, 0.55, fine + 0.25));
  vec3 n = normalize(vec3(fbm(vec3(p.xz * 7.0, 1.0)) - 0.47, 1.1, fbm(vec3(p.xz * 7.0, 9.0)) - 0.47));
  // Ripples in the sand, and craters in the dust.
  if (there(1.0) || there(3.0)) n = normalize(n + 0.22 * vec3(sin(p.x * 11.0 + 5.0 * rough + p.z * 2.0), 0.0, 0.3));
  if (there(2.0)) for (int i = 0; i < 2; i++) { float k = i == 0 ? 0.55 : 1.9; vec2 g = p.xz * k, cell = floor(g), f = fract(g) - 0.5 - 0.3 * (hash3(vec3(cell, 2.0)).xy - 0.5); float r = 0.10 + 0.20 * hash(vec3(cell, 5.0)), q = length(f) / r; n = normalize(n + 1.5 * vec3(f.x, 0.0, f.y) / (length(f) + 1e-4) * (smoothstep(0.35, 0.9, q) * smoothstep(1.05, 0.9, q) * -1.0 + smoothstep(0.9, 1.05, q) * smoothstep(1.5, 1.05, q) * 0.6)); }
  float open = hollow(p, vec3(0, 1, 0)), sun = shade(p + vec3(0, 0.01, 0), KEY);
  vec3 c = tint * (LAMP * max(0.0, dot(n, KEY)) * sun * 1.25 + open * room(vec3(0, 1, 0), 1.0) * 5.0);
  // Wet, it has some of the sky in it.
  if (there(1.0)) c += tint * vec3(0.25, 0.55, 0.50) * 0.9 * pow(1.0 - abs(2.0 * noise(vec3(p.xz * 2.6 + 0.5 * noise(vec3(p.xz * 3.0, time * 0.4)), time * 0.5)) - 1.0), 8.0) * sun;
  float wet = (A[9].w > 0.5 ? 0.0 : 1.0) * A[9].y * (0.25 + 0.75 * smoothstep(0.5, 0.35, rough));
  c += wet * room(reflect(d, normalize(mix(vec3(0, 1, 0), n, 0.25))), 0.15) * (0.05 + 0.7 * pow(1.0 - abs(d.y), 5.0));
  return mix(c, room(normalize(vec3(d.x, 0.015, d.z)), 0.5), 1.0 - exp(-(there(2.0) ? 0.0 : there(1.0) ? 0.0055 : there(4.0) ? 0.0030 : 0.0011) * t * t));
}`;
const OPEN = `
vec3 scene(vec3 o, vec3 d) {
  vec2 h = march(o, d, 1.0, 22.0, 120);
  float floor_ = d.y < -0.001 ? -o.y / d.y : -1.0;
  if (h.x > 0.0 && (floor_ < 0.0 || h.x < floor_)) { vec3 p = o + d * h.x, n = normal(p, 0.0014); Stuff m = stuff(h.y, p, n); vec3 c = lit(p, d, m, n); return there(1.0) ? mix(c, room(d, 0.5), 1.0 - exp(-0.004 * h.x * h.x)) : c; }
  return floor_ > 0.0 && floor_ < (there(2.0) ? 400.0 : 60.0) ? land(o, d, floor_) : far(d);
}`;

const STEEL = 'Stuff(vec3(0.66, 0.67, 0.70), 0.34, 1.0, 0.0)';
/** Brushed one way, as it comes off the lathe. */
const TURNED = `float lines = noise(vec3(p.y * 150.0, atan(p.x, p.z) * 2.0, 1.0)); n = normalize(n + 0.045 * (lines - 0.5) * vec3(0, 1, 0));`;
const WEIGHT = `
/** As one from a set of scales: a neck, and a ring to hang it by. A[0]: its middle below the ring, and its size. */
float weight(vec3 p, vec3 at, float r) { vec3 q = p - at; float d = can(q + vec3(0, r * 1.28, 0), r, r * 0.86, r * 0.10); d = min(d, can(q + vec3(0, r * 0.33, 0), r * 0.42, r * 0.16, r * 0.06)); d = max(d, -(abs(length(q.xz) - r * 1.01) - r * 0.03 + 50.0 * max(0.0, abs(q.y + r * 1.0) - r * 0.02))); return min(d, ring(q + vec3(0, r * 0.05, 0), r * 0.20, r * 0.055)); }`;

const SCENES: Readonly<Record<SceneName, string>> = {
  /* A[0]: where the weight hangs, its size. A[1]: what the cord is of. A[2]: its roughness, how near it is to going, whether there is a weight, whether brass */
  hang: `${STUDIO}${LIGHT}${TABLE}${WEIGHT}
vec2 map(vec3 p) {
  vec2 d = vec2(box(p - vec3(0, 3.06, 0), vec3(0.95, 0.10, 0.16), 0.03), 1.0);
  float hook = min(can(p - vec3(0, 2.94, 0), 0.05, 0.05, 0.01), ring(p - vec3(0, 2.865, 0), 0.05, 0.014));
  if (hook < d.x) d = vec2(hook, 2.0);
  float c = cord(p); if (c < d.x) d = vec2(c, 3.0);
  if (A[2].z > 0.5) { float w = weight(p, A[0].xyz, A[0].w); if (w < d.x) d = vec2(w, 4.0); } else { float w = ring(p - A[0].xyz + vec3(0, 0.05, 0), 0.045, 0.011); if (w < d.x) d = vec2(w, 2.0); }
  return d;
}
Stuff stuff(float id, vec3 p, inout vec3 n) {
  if (id < 1.5) return Stuff(vec3(0.34, 0.34, 0.36) * (0.9 + 0.2 * noise(p * vec3(2, 60, 60))), 0.42, 1.0, 0.0);
  if (id < 2.5) return ${STEEL};
  if (id < 3.5) { n = normalize(n + 0.10 * A[2].w * sin(p.y * 260.0 + atan(p.x, p.z) * 2.0) * vec3(0.3, 1, 0)); return Stuff(mix(A[1].rgb, vec3(0.85, 0.10, 0.12), A[2].y), A[2].x, A[1].w, 0.65); }
  ${TURNED} if (A[0].w < 0.2) return Stuff(vec3(0.80, 0.58, 0.28), 0.24, 1.0, 0.0); return Stuff(vec3(0.44, 0.45, 0.48), 0.38, 1.0, 0.0);
}${PLAIN}`,
  /* A[0]: bottom and top of what shows of it, how thick in the middle and at the ends. A[1]: of what. A[2]: roughness, how near to going, and where and how far it has parted */
  stretch: `${STUDIO}${LIGHT}${TABLE}
float grip(vec3 p, float way) { float d = box(p - vec3(0, 0.17 * way, 0), vec3(0.30, 0.17, 0.17), 0.02); d = max(d, -box(p - vec3(0, 0.02 * way, 0), vec3(0.055, 0.14, 0.3), 0.005)); d = min(d, can((p - vec3(0, 0.18 * way, 0)).yxz, 0.055, 0.38, 0.01)); return min(d, can(p - vec3(0, 0.44 * way, 0), 0.10, 0.13, 0.02)); }
vec2 map(vec3 p) {
  float low = A[0].x, high = A[0].y;
  vec2 d = vec2(min(box(p - vec3(0, 0.05, 0), vec3(0.95, 0.05, 0.42), 0.02), min(box(p - vec3(0, high + 0.66, 0), vec3(0.86, 0.10, 0.20), 0.03), box(p - vec3(0, 3.42, 0), vec3(0.92, 0.07, 0.24), 0.02))), 1.0);
  float pole = can(vec3(abs(p.x) - 0.72, p.y - 1.72, p.z), 0.052, 1.70, 0.005); if (pole < d.x) d = vec2(pole, 2.0);
  float g = min(grip(p - vec3(0, low, 0), -1.0), grip(p - vec3(0, high, 0), 1.0)); if (g < d.x) d = vec2(g, 4.0);
  float y = clamp((p.y - low) / max(high - low, 1e-3), 0.0, 1.0);
  float waist = mix(A[0].z, A[0].w, smoothstep(0.17, 0.0, min(y, 1.0 - y)));
  float s = (length(p.xz) - waist) * 0.8;
  s = max(s, max(low - 0.10 - p.y, p.y - high - 0.10));
  if (A[2].w > 0.0) { float torn = 0.05 * (noise(vec3(p.xz * 30.0, 2.0)) - 0.5); s = max(s, min(p.y - (A[2].z - A[2].w + torn), (A[2].z + A[2].w + torn) - p.y)); }
  if (s < d.x) d = vec2(s, 3.0);
  return d;
}
Stuff stuff(float id, vec3 p, inout vec3 n) {
  if (id < 1.5) return Stuff(vec3(0.115, 0.115, 0.125), 0.5, 0.35, 0.0);
  if (id < 2.5) return Stuff(vec3(0.72, 0.73, 0.75), 0.12, 1.0, 0.0);
  if (id < 3.5) return Stuff(mix(A[1].rgb, vec3(0.85, 0.10, 0.12), A[2].y), A[2].x, A[1].w, 0.7);
  ${TURNED} return Stuff(vec3(0.58, 0.59, 0.62), 0.34, 1.0, 0.0);
}${PLAIN}`,
  /* A[0]: how thick, how solid (0 to 1), how far it has faded, how wide what has come down lies. A[1]: wet, A[2]: set; their colours. A[3]: 0 a thread, 1 drops, 2 a block, 3 grains */
  mix: `${STUDIO}${LIGHT}${TABLE}
float heap(vec3 p) {
  float r = A[0].x, q = length(p.xz), wide = A[0].w;
  float pool = length(vec3(p.x, p.y * 9.0, p.z)) - wide; pool = pool / 6.0;
  // Thick or set, it lays itself down in rings, as honey and rope do.
  float turn = atan(p.z, p.x) / (2.0 * PI), step_ = r * 1.9;
  float k = q / step_ - turn, lane = (fract(k) - 0.5) * step_;
  float coil = max(length(vec2(lane, p.y - r)) - r, q - wide * 0.92);
  float upper = max(length(vec2((fract(q / step_ + turn + 0.5) - 0.5) * step_, p.y - r * 2.6)) - r, q - wide * 0.5);
  coil = min(coil, upper) * 0.75;
  float s = A[0].y;
  return s < 0.05 ? pool : mix(pool, coil, smoothstep(0.05, 0.6, s));
}
vec2 map(vec3 p) {
  vec2 d = vec2(1e3, 0.0);
  if (A[3].x < 1.5 || A[3].x > 2.5) {
    vec3 q = p - vec3(0, 3.02, 0);
    float cone = max(length(q.xz) - mix(0.055, 0.27, clamp((q.y + 0.26) / 0.34, 0.0, 1.0)), abs(q.y) - 0.26) * 0.72;
    float n = min(cone, min(can(q - vec3(0, 0.36, 0), 0.30, 0.14, 0.02), can(q + vec3(0, 0.30, 0), 0.062, 0.06, 0.006)));
    d = vec2(n, 1.0);
  }
  if (A[0].z > 0.98) return d;
  float s;
  if (A[3].x < 0.5) s = min(cord(p), heap(p));
  else if (A[3].x < 1.5) { s = heap(p); for (int i = 0; i < many; i++) { vec3 q = p - P[i].xyz; s = min(s, length(q * vec3(1.0, 0.72, 1.0)) - P[i].w); } }
  else if (A[3].x < 2.5) { float soft = A[3].y; s = mix(box(p - vec3(0, 0.5, 0), vec3(0.62, 0.5, 0.62), 0.07), length(vec3(p.x, p.y * 4.2, p.z)) * 0.55 - 0.68, soft); }
  else { float q = length(p.xz); vec3 c = floor(p * 13.0), f = fract(p * 13.0) - 0.5; s = max(length(f - 0.35 * (hash3(c) - 0.5)) / 13.0 - 0.033, p.y - 0.26 * max(0.0, 1.0 - q / A[0].w) - 0.05) * 0.7; s = min(s, (p.y - 0.26 * max(0.0, 1.0 - q / A[0].w) + 0.01) * 0.7); s = max(max(s, -p.y), q - A[0].w * (1.0 + 0.22 * noise(vec3(p.xz * 9.0, 3.0)))); }
  if (s < d.x) d = vec2(s, 2.0);
  return d;
}
Stuff stuff(float id, vec3 p, inout vec3 n) {
  if (id < 1.5) { ${TURNED} return ${STEEL}; }
  float s = A[0].y;
  return Stuff(mix(A[1].rgb, A[2].rgb, s), mix(A[1].w, A[2].w, s), 0.0, 0.85);
}
vec3 scene(vec3 o, vec3 d) {
  vec2 h = march(o, d, 1.0, 16.0, 120);
  float floor_ = d.y < -0.001 ? -o.y / d.y : -1.0;
  vec3 behind = floor_ > 0.0 ? table(o, d, floor_) : far(d);
  if (h.x < 0.0 || (floor_ > 0.0 && h.x > floor_)) return behind;
  vec3 p = o + d * h.x, n = normal(p, 0.0012);
  Stuff m = stuff(h.y, p, n);
  vec3 c = lit(p, d, m, n);
  if (h.y < 1.5) return c;
  // While it is wet, some of what is behind it comes through, bent.
  float clear = (1.0 - A[0].y) * 0.80 * (1.0 - 0.75 * pow(1.0 - abs(dot(n, d)), 2.0));
  vec3 r = refract(d, n, 0.74);
  vec3 past = mix(room(r, 0.25) * 0.8, behind, 0.45) * mix(vec3(1.0), A[1].rgb, 0.5) + 0.03 * A[1].rgb;
  vec3 wet = mix(c * mix(1.0, 0.55, 1.0 - A[0].y), past, clear) + (1.0 - A[0].y) * room(reflect(d, n), 0.02) * (0.03 + 0.8 * pow(1.0 - abs(dot(n, d)), 5.0));
  return mix(wet, behind, A[0].z * 0.96);
}`,
  /* A cord between two posts, out in the weather. A[0]: half way between them, how high, and a weight's size. A[1]: of what. A[2]: roughness, how near to going, weight or none */
  line: `${OUTDOORS}${LIGHT}${GROUND}${WEIGHT}
vec2 map(vec3 p) {
  vec3 q = vec3(abs(p.x) - A[0].x, p.y, p.z);
  float post = can(q - vec3(0, A[0].y * 0.5 + 0.06, 0), 0.085 + 0.012 * noise(vec3(p.y * 3.0, p.x, 1.0)), A[0].y * 0.5 + 0.14, 0.02) * 0.9;
  vec2 d = vec2(post, 1.0);
  float eyelet = ring(q.yxz - vec3(A[0].y, -0.11, 0.0), 0.035, 0.010); if (eyelet < d.x) d = vec2(eyelet, 2.0);
  float c = cord(p); if (c < d.x) d = vec2(c, 3.0);
  if (A[2].z > 0.5) { float w = weight(p, A[3].xyz, A[0].w); if (w < d.x) d = vec2(w, 4.0); }
  return d;
}
Stuff stuff(float id, vec3 p, inout vec3 n) {
  if (id < 1.5) { float g = noise(vec3(p.x * 30.0, p.y * 2.2, p.z * 30.0)); n = normalize(n + 0.25 * (g - 0.5) * vec3(1, 0, 1)); return Stuff(mix(vec3(0.13, 0.085, 0.055), vec3(0.27, 0.19, 0.125), g) * (1.0 - 0.4 * A[9].y), mix(0.85, 0.4, A[9].y), 0.0, 0.0); }
  if (id < 2.5) return ${STEEL};
  if (id < 3.5) { n = normalize(n + 0.10 * A[2].w * sin(p.x * 210.0 + atan(p.y - 1.0, p.z) * 2.0) * vec3(1, 0.3, 0)); return Stuff(mix(A[1].rgb, vec3(0.85, 0.10, 0.12), A[2].y), A[2].x, A[1].w, 0.4); }
  ${TURNED} return Stuff(vec3(0.44, 0.45, 0.48), 0.38, 1.0, 0.0);
}${OPEN}`,
  /* A[0]: how wide it lies, how much is left, whether frozen, whether it boils. A[1]: its colour, and how clear. A[2]: what it leaves */
  puddle: `${OUTDOORS}${LIGHT}${GROUND}
float shore(vec2 q) { return length(q) * (1.0 + 0.16 * sin(atan(q.y, q.x) * 3.0 + 1.0) + 0.10 * sin(atan(q.y, q.x) * 5.0 + 2.6)) + 0.10 * (fbm(vec3(q * 2.6, 3.0)) - 0.5); }
vec2 map(vec3 p) { vec2 d = vec2(length(p - vec3(1.55, 0.02, -0.7)) - 0.15, 1.0); d.x = min(d.x, length(p * vec3(1, 1.5, 1) - vec3(-1.9, 0.02, -1.2)) - 0.22); return d * vec2(0.8, 1.0); }
Stuff stuff(float id, vec3 p, inout vec3 n) { n = normalize(n + 0.5 * (vec3(noise(p * 24.0), noise(p * 24.0 + 9.0), noise(p * 24.0 + 4.0)) - 0.5)); return Stuff(vec3(0.15, 0.14, 0.13) * (0.7 + 0.6 * fbm(p * 14.0)), 0.8, 0.0, 0.0); }
vec3 scene(vec3 o, vec3 d) {
  vec2 h = march(o, d, 1.0, 22.0, 90);
  float t = d.y < -0.001 ? -o.y / d.y : -1.0;
  if (h.x > 0.0 && (t < 0.0 || h.x < t)) { vec3 p = o + d * h.x, n = normal(p, 0.0014); Stuff m = stuff(h.y, p, n); return lit(p, d, m, n); }
  if (t < 0.0 || t > 60.0) return far(d);
  vec3 c = land(o, d, t), p = o + d * t;
  float s = shore(p.xz), edge = A[0].x * sqrt(max(0.0, A[0].y));
  float left_ = smoothstep(A[0].x, A[0].x - 0.05, s) * (1.0 - smoothstep(edge, edge - 0.05, s));
  c = mix(c, A[2].rgb * (LAMP * 0.35 + 0.1), left_ * A[2].w * (0.5 + 0.5 * fbm(vec3(p.xz * 12.0, 2.0))));
  c *= 1.0 - 0.35 * smoothstep(edge + 0.16, edge, s) * (1.0 - A[0].z);
  float in_ = smoothstep(edge, edge - 0.02, s);
  if (in_ <= 0.0) return c;
  float deep = clamp((edge - s) * 1.6, 0.0, 1.0);
  vec2 w = p.xz * 7.0;
  float ripple = (A[3].x + A[0].w * 1.5) * (1.0 - A[0].z);
  vec3 n = normalize(vec3(ripple * (noise(vec3(w, time * 1.3)) - 0.5) + 0.35 * exp(-60.0 * sq(edge - s)) * p.x, 1.0, ripple * (noise(vec3(w + 31.0, time * 1.3)) - 0.5) + 0.35 * exp(-60.0 * sq(edge - s)) * p.z));
  // Rings, where the rain comes down on it.
  if (A[9].y > 0.5 && A[0].z < 0.5) for (int i = 0; i < 3; i++) { vec2 g = p.xz * 3.2 + float(i) * 7.7, cell = floor(g), f = fract(g) - 0.5; float a = fract(time * 1.1 + hash(vec3(cell, float(i)))), r = length(f); n.xz += 0.5 * (1.0 - a) * normalize(f + 1e-4) * sin(40.0 * (r - a * 0.45)) * exp(-180.0 * sq(r - a * 0.45)); }
  n = normalize(n);
  if (A[0].w > 0.5) { vec2 g = p.xz * 9.0, cell = floor(g), f = fract(g) - 0.5; float a = fract(time * 1.7 + hash(vec3(cell, 3.0))); n.xz += 0.9 * f * smoothstep(0.42 * a, 0.42 * a - 0.08, length(f)) * 2.0; n = normalize(n); }
  float rim = 0.03 + 0.97 * pow(1.0 - clamp(dot(n, -d), 0.0, 1.0), 5.0);
  vec3 under = c * mix(vec3(1.0), A[1].rgb, clamp(deep * (1.6 - A[1].w * 1.3), 0.0, 1.0)) * mix(0.72, 1.0, 1.0 - deep);
  under = mix(under, A[1].rgb * (LAMP * 0.28 + 0.25), deep * (1.0 - A[1].w));
  if (A[0].z > 0.5) { float crack = smoothstep(0.05, 0.0, abs(fbm(vec3(p.xz * 4.0, 8.0)) - 0.47)); under = mix(under, vec3(0.50, 0.58, 0.66) * (LAMP * 0.4 + 0.3), 0.55 + 0.3 * crack); rim *= 0.7; }
  return mix(c, mix(under, room(reflect(d, n), A[0].z * 0.3), rim), in_);
}`,
  /* A[0]: how wide, how high, how large the grains, how far it has melted or gone. A[1]: its colour, and how shiny. A[2]: what it melts into */
  heap: `${OUTDOORS}${LIGHT}${GROUND}
vec2 map(vec3 p) {
  float q = length(p.xz), up = A[0].y * max(0.0, 1.0 - q / A[0].x);
  float k = 1.0 / A[0].z;
  vec3 c = floor(p * k), f = fract(p * k) - 0.5;
  float grains = (length(f - 0.45 * (hash3(c) - 0.5)) - 0.44) / k;
  float body = (p.y - up + 0.06 * A[0].x * (fbm(p * 2.2) - 0.5)) * 0.72;
  if (A[0].z < 0.1) return vec2(max(body - 0.012 * noise(p * 38.0) - 0.006 * noise(p * 90.0), (q - A[0].x * 1.12) * 0.8), 1.0);
  float d = max(grains, body - A[0].z * 0.2);
  // Further off than a grain is large, it is one smooth heap.
  d = body > A[0].z * 1.5 ? body - A[0].z : max(d, body - A[0].z * 0.6) * 0.8;
  d = min(d, max(body + A[0].z * 0.75, -1.0));
  return vec2(max(d, q - A[0].x * 1.15), 1.0);
}
Stuff stuff(float id, vec3 p, inout vec3 n) { float one = A[0].z < 0.1 ? noise(p * 120.0) * 0.7 + 0.3 * noise(p * 260.0) : hash(floor(p / A[0].z)); if (A[0].z < 0.1) n = normalize(n + 0.7 * (vec3(noise(p * 150.0), noise(p * 150.0 + 7.0), noise(p * 150.0 + 3.0)) - 0.5)); return Stuff(A[1].rgb * (0.78 + 0.44 * one), mix(0.85, 0.22, A[1].w), step(0.9, A[1].w) * 0.9, 0.35 * (1.0 - A[1].w)); }
vec3 scene(vec3 o, vec3 d) {
  vec2 h = A[0].w < 0.97 ? march(o, d, 1.0, 22.0, 130) : vec2(-1.0);
  float t = d.y < -0.001 ? -o.y / d.y : -1.0;
  if (h.x > 0.0 && (t < 0.0 || h.x < t)) { vec3 p = o + d * h.x, n = normal(p, 0.0016); Stuff m = stuff(h.y, p, n); return lit(p, d, m, n); }
  if (t < 0.0 || t > 60.0) return far(d);
  vec3 c = land(o, d, t), p = o + d * t;
  float pool = smoothstep(0.0, -0.05, length(p.xz) * (1.0 + 0.1 * sin(atan(p.z, p.x) * 4.0)) - A[2].w);
  if (pool > 0.0) { float rim = 0.04 + 0.9 * pow(1.0 + d.y, 5.0); c = mix(c, mix(c * 0.6 + A[2].rgb * 0.25, room(reflect(d, vec3(0, 1, 0)), 0.05), rim), pool); }
  return c;
}`,
  /* A[0]: where it is, and how large. A[1]: its colour. A[3]: which way the string blows. */
  balloon: `${OUTDOORS}${LIGHT}${GROUND}
vec2 map(vec3 p) {
  vec3 q = (p - A[0].xyz) / A[0].w;
  q.y *= 0.84; float narrow = 1.0 + 0.26 * smoothstep(0.1, -1.0, q.y);
  float b = (length(vec3(q.x * narrow, q.y, q.z * narrow)) - 1.0) * A[0].w * 0.72;
  float knot = length((p - A[0].xyz + vec3(0, A[0].w * 1.22, 0)) * vec3(1, 0.8, 1)) - A[0].w * 0.075;
  vec2 d = vec2(min(b, knot), 1.0);
  float c = cord(p); if (c < d.x) d = vec2(c, 2.0);
  return d;
}
Stuff stuff(float id, vec3 p, inout vec3 n) { if (id < 1.5) return Stuff(A[1].rgb, 0.10, 0.0, 1.0); return Stuff(vec3(0.5, 0.48, 0.46), 0.8, 0.0, 0.0); }${OPEN}`,
  /*
    A glass of something. The glass and the liquid are worked out exactly, and what is in
    the liquid by looking along the ray once it has been bent, as water bends it.
    A[0]: how high the liquid stands, how solid the bottom is covered, how large the grains, how much of them is stirred up.
    A[1]: cloudy, bubbles, drops, foam. A[2]: what it is coloured, and how strongly. A[3]: how high a layer lies (above nought from below, under it from above), how thick it is, how fast it goes round, how warm.
    A[4]: colour of the grains. A[5]: what stands in it: 1 metal, 2 an egg, 3 ice, 4 something racing about on top; and how far that has got. A[6]: its rust or plating.
  */
  glass: `${STUDIO}
const float R = 0.86, W = 0.045, TOP = 2.3, BASE = 0.10;
${LIGHT}${TABLE}
vec2 map(vec3 p) { float d = max(abs(length(p.xz) - R + W * 0.5) - W * 0.5, abs(p.y - TOP * 0.5) - TOP * 0.5); d = min(d, can(p - vec3(0, BASE * 0.5, 0), R, BASE * 0.5, 0.01)); d = min(d, can(p - vec3(0, A[0].x * 0.5, 0), R - W, A[0].x * 0.5, 0.01)); return vec2(d, 1.0); }
Stuff stuff(float id, vec3 p, inout vec3 n) { return Stuff(mix(vec3(0.20, 0.30, 0.38), A[2].rgb, min(1.0, A[2].w)), 0.15, 0.0, 1.0); }
mat3 spin(float a, float b) { float c = cos(a), s = sin(a), e = cos(b), f = sin(b); return mat3(c, s, 0, -s, c, 0, 0, 0, 1) * mat3(e, 0, f, 0, 1, 0, -f, 0, e); }
/** What is in the liquid: how far off, and which. */
vec2 within(vec3 p) {
  float q = length(p.xz), high = A[0].x;
  vec2 d = vec2(1e3, 0.0);
  float settled = A[0].y * (1.0 - A[0].w);
  if (settled > 0.003) {
    float s = A[0].z, up = BASE + 0.62 * settled * (1.05 - 0.55 * sq(q / R)) * (0.85 + 0.3 * noise(vec3(p.xz * 3.0, 1.0)));
    vec3 c = floor(p / s), f = fract(p / s) - 0.5;
    float g = max((length(f - 0.42 * (hash3(c) - 0.5)) - 0.46) * s, (p.y - up) * 0.8);
    g = min(g, (p.y - up + s * 1.1) * 0.8);
    d = vec2(g * 0.8, 1.0);
  }
  if (A[0].y * A[0].w > 0.003) {
    // Carried round, and each in a place of its own.
    float a = time * A[3].z * (1.25 - q * 0.6) + p.y * 0.7; mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
    vec3 w = vec3(m * p.xz, p.y - time * 0.05 * A[3].z).xzy; float s = 0.105; vec3 c = floor(w / s), f = (fract(w / s) - 0.5) * s;
    if (hash(c + 5.0) < A[0].y * A[0].w * 0.85) { vec3 e = f - 0.055 * (hash3(c) - 0.5); float a2 = hash(c + 9.0) * 6.0 + time; e.xz = mat2(cos(a2), sin(a2), -sin(a2), cos(a2)) * e.xz; float g = box(e, vec3(min(0.0115, A[0].z * 0.36)) * (0.5 + 0.7 * hash(c + 2.0)), 0.002); if (g < d.x) d = vec2(g, 1.0); } else d.x = min(d.x, 0.045);
    d.x = min(d.x, 0.052);
  }
  if (A[1].y > 0.01) {
    float s = 0.15; vec3 w = p - vec3(0.02 * sin(p.y * 9.0 + time * 3.0), time * 0.75, 0); float col = hash(vec3(floor(w.xz / s), 7.0)); w.y -= time * 0.5 * col; vec3 c = floor(w / s), f = (fract(w / s) - 0.5) * s;
    if (hash(c) < A[1].y * 0.55) { float g = length(f - 0.08 * (hash3(c + 3.0) - 0.5)) - 0.010 - 0.018 * hash(c + 8.0); if (g < d.x) d = vec2(g, 2.0); }
    d.x = min(d.x, 0.08);
  }
  if (A[1].z > 0.01) {
    float a = time * A[3].z * 0.7; mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a)); vec3 w = vec3(m * p.xz, p.y - time * 0.07).xzy; float s = 0.21; vec3 c = floor(w / s), f = (fract(w / s) - 0.5) * s;
    if (hash(c + 1.0) < A[1].z) { float g = length(f - 0.07 * (hash3(c) - 0.5)) - 0.028 - 0.042 * hash(c + 4.0); if (g < d.x) d = vec2(g, 3.0); }
    d.x = min(d.x, 0.1);
  }
  if (A[5].x > 0.5 && A[5].x < 1.5) { float g = box(spin(0.33, 0.5) * (p - vec3(0, high * 0.52, 0)), vec3(0.10, high * 0.44, 0.035), 0.012); g -= 0.022 * A[5].y * fbm(p * 11.0); if (g < d.x) d = vec2(g * 0.8, 4.0); }
  if (A[5].x > 1.5 && A[5].x < 2.5) { float k = 0.36 + 0.05 * (1.0 - A[5].y); vec3 e = p - vec3(0, BASE + k, 0); float g = (length(e * vec3(0.80, 1.0, 1.0)) - k); if (g < d.x) d = vec2(g * 0.8, 5.0); }
  if (A[5].x > 2.5 && A[5].x < 3.5) for (int i = 0; i < many; i++) { float s = P[i].w; if (s < 0.01) continue; vec3 e = spin(0.3 * sin(time * 0.5 + float(i) * 2.0) + 0.15, float(i) * 1.7) * (p - P[i].xyz); float g = box(e, vec3(s), s * 0.28); if (g < d.x) d = vec2(g * 0.9, 6.0); }
  return d;
}
vec3 inNormal(vec3 p) { vec2 k = vec2(1.0, -1.0); float e = 0.0018; return normalize(k.xyy * within(p + k.xyy * e).x + k.yyx * within(p + k.yyx * e).x + k.yxy * within(p + k.yxy * e).x + k.xxx * within(p + k.xxx * e).x + 1e-6); }
vec3 inLight(vec3 p, vec3 d, float id, vec3 n) {
  float sun = max(0.0, dot(n, KEY)), lamp = 0.8 * sun + 0.30 + 0.25 * n.y;
  if (id < 1.5) { vec3 t = A[4].rgb * (0.82 + 0.36 * hash(floor(p / max(A[0].z, 0.01)))); return t * lamp * 1.25 + 0.05 * room(reflect(d, n), 0.3); }
  if (id < 3.5) return vec3(0.95, 0.66, 0.16) * (0.35 + 0.8 * sun) + 0.10 * room(reflect(d, n), 0.1);
  if (id < 4.5) { float c = smoothstep(0.0, 0.25, A[5].y * 1.25 - fbm(p * 7.0)); vec3 m = mix(vec3(0.62, 0.64, 0.67), A[6].rgb * (0.7 + 0.6 * fbm(p * 30.0)), c); return m * (lamp * mix(0.35, 1.0, c)) + m * room(reflect(d, n), 0.3) * (1.0 - c) * 0.8; }
  if (id < 5.5) { float c = smoothstep(0.02, 0.10, A[5].y - 0.9 * fbm(p * 5.0)); vec3 yolk = vec3(1.0, 0.55, 0.10) * (0.35 + 0.9 * smoothstep(0.34, 0.1, length(p - vec3(0, BASE + 0.34, 0)))) + 0.16 * room(reflect(d, n), 0.05); return mix(yolk, A[4].rgb * lamp, c); }
  return vec3(0.66, 0.78, 0.86) * (0.30 + 0.45 * sun) + 0.22 * room(reflect(d, n), 0.05) + 0.12 * fbm(p * 9.0);
}
vec2 pipe(vec3 o, vec3 d, float r) { float a = dot(d.xz, d.xz), b = dot(o.xz, d.xz), c = dot(o.xz, o.xz) - r * r, h = b * b - a * c; if (h < 0.0 || a < 1e-9) return vec2(-1.0); h = sqrt(h); return vec2(-b - h, -b + h) / a; }
/** Bent by the water, the lamps behind and beside it are seen in it. */
vec3 past(vec3 o, vec3 d) {
  float t = d.y < -0.001 ? -o.y / d.y : -1.0; vec3 c = t > 0.0 ? mix(far(d), vec3(0.030, 0.022, 0.025) * (LAMP * 0.5 + 0.4), exp(-0.045 * sq(length((o + d * t).xz) - 0.4))) : far(d); return c * 1.35 + 0.30 * room(d, 0.35) * smoothstep(-0.05, 0.3, d.y) + 0.012; }
/** Along the ray once it is in the liquid, and out at the other side. */
vec3 liquid(vec3 o, vec3 d) {
  float high = A[0].x, r = R - W;
  float side = pipe(o, d, r).y, up = d.y > 0.0 ? (high - o.y) / d.y : d.y < 0.0 ? (BASE - o.y) / d.y : 1e3;
  float end = max(0.0, min(side, up)), t = 0.004;
  vec3 through = vec3(1.0), c = vec3(0.0);
  float id = 0.0;
  for (int i = 0; i < 74; i++) {
    vec3 p = o + d * t; vec2 h = within(p);
    if (h.x < 0.0022) {
      if (h.y > 1.5 && h.y < 2.5) { vec3 n = inNormal(p); float rim = pow(1.0 - abs(dot(n, d)), 2.0); c += through * (rim * 0.75 * vec3(0.9, 0.95, 1.0) + 0.5 * room(reflect(d, n), 0.0) * 0.25); through *= 0.80 - 0.4 * rim; t += 0.05; if (max(through.x, through.y) < 0.03) break; continue; }
      id = h.y; break;
    }
    t += max(h.x, 0.003); if (t >= end) break;
  }
  t = min(t, end);
  // What it takes out of the light on the way, and what its cloudiness gives back.
  vec3 mid = o + d * t * 0.5;
  float y0 = o.y, y1 = o.y + d.y * t, over = high * (1.0 + A[3].x);
  float above = A[3].x < 0.0 ? clamp(abs(y1 - y0) < 1e-4 ? step(over, y0) : (max(y0, y1) - over) / abs(y1 - y0), 0.0, 1.0) : 0.0, below = A[3].x > 0.0 ? smoothstep(BASE + (high - BASE) * A[3].x + 0.06, BASE + (high - BASE) * A[3].x - 0.06, mid.y) : 0.0;
  vec3 water = vec3(0.30, 0.095, 0.050), take = water * 0.5;
  take = mix(take, vec3(0.06, 0.24, 1.25), above);
  // A little of the lamp comes round inside it, from every side.
  c += vec3(0.0065, 0.0098, 0.0115) * (1.0 - exp(-1.5 * t)) + above * vec3(0.20, 0.115, 0.016) * (1.0 - exp(-1.4 * t));
  take += (1.02 - A[2].rgb) * A[2].w * 2.6;
  float cloud = A[1].x * 3.4 * (0.8 + 0.4 * fbm(mid * 3.0 + vec3(time * A[3].z * 0.2, 0, 0))) + below * 0.35 + A[3].y * 0.25;
  vec3 kept = exp(-(take + cloud) * t);
  vec3 milk = mix(vec3(0.60, 0.60, 0.62), A[2].rgb, min(0.85, A[2].w * 0.8)) * (0.22 + 0.30 * smoothstep(-R, R, dot(mid, vec3(KEY.x, 0.0, KEY.z)) / 0.7));
  c += through * milk * (1.0 - exp(-(cloud + A[2].w * 0.9) * t));
  through *= kept;
  if (id > 0.5) { vec3 p = o + d * t; return c + through * inLight(p, d, id, inNormal(p)); }
  vec3 p = o + d * end;
  if (up < side && d.y > 0.0) { vec3 out_ = refract(d, vec3(0, -1, 0), 1.33); return c + through * (dot(out_, out_) < 0.5 ? room(reflect(d, vec3(0, -1, 0)), 0.1) * 0.3 : past(p, out_)); }
  if (up < side) return c + through * vec3(0.05, 0.045, 0.05);
  vec3 n = -normalize(vec3(p.x, 0.0, p.z)), out_ = refract(d, n, 1.33);
  return c + through * (dot(out_, out_) < 0.5 ? room(reflect(d, n), 0.2) * 0.25 : past(p, out_));
}
vec3 foam(vec3 p, vec3 d, vec3 n) { float a = fbm(p * 9.0), b = noise(p * 42.0); n = normalize(n + 0.7 * (vec3(noise(p * 17.0), noise(p * 17.0 + 5.0), noise(p * 17.0 + 9.0)) - 0.5)); return vec3(0.86, 0.85, 0.86) * (0.34 + 0.62 * max(0.0, dot(n, KEY)) + 0.15 * n.y) * (0.72 + 0.3 * a + 0.2 * b); }
vec3 scene(vec3 o, vec3 d) {
  float floor_ = d.y < -0.001 ? -o.y / d.y : -1.0;
  vec3 back = floor_ > 0.0 ? table(o, d, floor_) : far(d);
  float high = A[0].x, top_ = high + A[1].w;
  vec2 outer = pipe(o, d, R), inner = pipe(o, d, R - W);
  vec3 c = back;
  // From the far side to the near one.
  bool hits = outer.y > 0.0;
  if (!hits) return c;
  float yb = o.y + d.y * outer.y, yf = o.y + d.y * outer.x;
  float seam = 0.5 + 0.5 * smoothstep(0.985, 1.0, length((o + d * outer.x).xz * vec2(1.0)) / R);
  /* ---- over the liquid: the back of the glass, and its rim ---- */
  if (yb > 0.0 && yb < TOP) { vec3 p = o + d * outer.y, n = -normalize(vec3(p.x, 0, p.z)); float e = pow(1.0 - abs(dot(n, d)), 3.0); c = c * (0.95 - 0.35 * e) + room(reflect(d, n), 0.02) * (0.05 + 0.45 * e); }
  float t = -1.0; vec3 p, n; bool from_top = false;
  // In at the side, or down through the top.
  if (inner.x > 0.0) { float y = o.y + d.y * inner.x; if (y > BASE && y < high) t = inner.x; }
  float tip = d.y < 0.0 ? (top_ - o.y) / d.y : -1.0;
  if (A[1].w > 0.01) {
    float yi = o.y + d.y * inner.x;
    vec3 f = o + d * inner.x; float lumps = A[1].w * (0.75 + 0.5 * fbm(f * 5.0));
    if (inner.x > 0.0 && yi >= high && yi < high + lumps) { c = foam(f, d, normalize(vec3(f.x, 0, f.z))); t = -2.0; }
    else if (tip > 0.0) { vec3 q = o + d * tip; if (length(q.xz) < R - W && yi > high + lumps) { c = foam(q, d, vec3(0, 1, 0)); t = -2.0; } }
  } else if (tip > 0.0 && t < 0.0) { vec3 q = o + d * tip; if (length(q.xz) < R - W) { t = tip; from_top = true; } }
  if (t > 0.0) {
    p = o + d * t;
    float q = length(p.xz);
    vec3 wave = vec3(0.0); float go = min(1.0, A[3].z * 0.35) + A[1].y * 0.5;
    wave.xz = go * 0.16 * (vec2(noise(vec3(p.xz * 6.0, time * 1.6)), noise(vec3(p.zx * 6.0, time * 1.6 + 9.0))) - 0.5);
    // It climbs the glass a little at the edge, and dips in the middle when it is stirred.
    n = from_top ? normalize(vec3(0, 1, 0) + wave - vec3(p.x, 0, p.z) * (0.9 * exp(-26.0 * (R - W - q)) + 0.10 * min(1.0, A[3].z))) : normalize(vec3(p.x, 0.0, p.z));
    vec3 in_ = refract(d, n, 1.0 / 1.33);
    float rim = 0.02 + 0.98 * pow(1.0 - clamp(dot(n, -d), 0.0, 1.0), 5.0);
    c = liquid(p - n * 0.002, in_);
    c = mix(c, room(reflect(d, n), 0.0), from_top ? rim : rim * 0.5);
    if (A[5].x > 3.5) { vec3 b = P[0].xyz; float r = P[0].w; vec3 oc = o - b; float k = dot(oc, d), h = k * k - dot(oc, oc) + r * r; if (h > 0.0) { vec3 s = normalize(o + d * (-k - sqrt(h)) - b); if (s.y > -0.35) c = vec3(0.10) + vec3(0.80, 0.82, 0.86) * room(reflect(d, s), 0.08); } else if (from_top) c += 0.5 * exp(-3.5 * length(p.xz - b.xz)) * step(0.75, noise(vec3(p.xz * 40.0, time * 9.0))); }
  } else if (t > -1.5 && inner.x > 0.0) { float y = o.y + d.y * inner.x; if (y <= BASE && y > 0.0) c = c * 0.35 + vec3(0.05, 0.055, 0.06) + 0.18 * room(refract(d, normalize(vec3((o + d * inner.x).x, 0.3, (o + d * inner.x).z)), 0.66), 0.1); }
  /* ---- where the top of it meets the glass ---- */
  if (outer.x > 0.0 && yf > 0.0 && yf < TOP) {
    c = mix(c, c * 0.62 + 0.10, exp(-900.0 * sq(yf - high)) * 0.7);
    if (A[3].x < 0.0) c = mix(c, vec3(1.0, 0.85, 0.5) * 0.55, exp(-1500.0 * sq(yf - high * (1.0 + A[3].x))) * 0.6);
    p = o + d * outer.x; n = normalize(vec3(p.x, 0, p.z));
    float e = pow(1.0 - abs(dot(n, d)), 2.2), wall = inner.x > 0.0 ? 0.0 : 1.0;
    c = c * (1.0 - 0.45 * e) * mix(1.0, 0.55, wall) + vec3(0.02, 0.028, 0.03) * wall;
    c += room(reflect(d, n), 0.0) * (0.045 + 0.75 * pow(1.0 - abs(dot(n, d)), 5.0));
    // The thick of its foot.
    if (yf < BASE) c = c * 0.7 + 0.14 * room(reflect(d, normalize(n + vec3(0, 0.9 - 9.0 * yf, 0))), 0.1);
  }
  // Round the lip there is always a bright line.
  for (int i = 0; i < 2; i++) { float y = TOP, k = (y - o.y) / d.y; if (k > 0.0) { vec2 q = (o + d * k).xz; float off = abs(length(q) - R + W * 0.5); c += vec3(0.85, 0.9, 0.95) * 0.34 * exp(-sq(off / (W * 0.45))) * (0.5 + 1.6 * max(0.0, dot(normalize(vec3(q.x, 0.4, q.y)), KEY))) * 0.5; } }
  return c;
}`,
};
export const sourceOf = (name: SceneName): string => `${COMMON}const float FOCAL = ${FOCAL.toFixed(2)};\n${SCENES[name]}${END}`;
