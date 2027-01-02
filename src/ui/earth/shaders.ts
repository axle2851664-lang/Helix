/**
 * The Earth, its air, its ground and its towns, for the graphics card.
 *
 * There is one way in which light goes through the air here, and everything uses it: the rim
 * of the globe, the blue over a town, the haze before a far mountain and the red of a low
 * sun are the same few lines (Rayleigh and Mie scattering, once over, with Christian
 * Schueler's short way of summing up the air towards the sun). That is why nothing changes
 * over on the way down from space to a street. Kilometres all through.
 */
const AIR = `
const float R = 6371.0, TOP = 85.0, E = 20.0;
const vec3 RAY = vec3(0.005802, 0.013558, 0.0331), OZONE = vec3(0.00065, 0.00188, 0.000085);
uniform vec3 top, sun;       // straight up from the eye, and towards the sun
uniform float H, damp, expo; // how high the eye is, how thick the low air, how wide the eye is open
uniform vec3 moon;           // what light there is at night
float chap(float X, float h, float c) {
  float k = sqrt(X + h);
  if (c >= 0.0) return k / (k * c + 1.0) * exp(-h);
  float x = sqrt(max(0.0, 1.0 - c * c)) * (X + h), e = sqrt(x);
  return 2.0 * e * exp(clamp(X - x, -60.0, 60.0)) - k / (1.0 - k * c) * exp(-h);
}
/** How much of the sun's light comes through to so high up, when it stands so high. */
vec3 sunThrough(float h, float c) {
  float r = chap(R / 8.0, h / 8.0, c) * 8.0, m = chap(R / 1.2, h / 1.2, c) * 1.2;
  return exp(-min(vec3(80.0), (RAY + OZONE * 1.9) * r + 0.0044 * damp * m));
}
/** What the whole of the sky gives, for a sun that stands so high. */
vec3 skyLight(float c) { return E * (vec3(0.068, 0.082, 0.104) * smoothstep(-0.16, 0.42, c) + vec3(0.016, 0.008, 0.008) * exp(-55.0 * (c + 0.03) * (c + 0.03))) + moon; }
void air(vec3 d, float far, int many, out vec3 glow, out vec3 through) {
  glow = vec3(0.0); through = vec3(1.0);
  float a = R + H, b = a * dot(d, top), c = (H - TOP) * (a + R + TOP), q = b * b - c;
  if (q <= 0.0) return;
  float s = sqrt(q), t0 = c > 0.0 ? (b < 0.0 ? c / (s - b) : 1e9) : 0.0, t1 = min(far, s - b);
  if (t1 <= t0) return;
  float ds = dot(d, sun), ts = dot(top, sun), bend = c > 0.0 ? 1.0 : 1.9, ro = 0.0, mo = 0.0;
  vec3 sr = vec3(0.0), sm = vec3(0.0);
  for (int i = 0; i < many; i++) {
    float f0 = pow(float(i) / float(many), bend), f1 = pow(float(i + 1) / float(many), bend), t = mix(t0, t1, (f0 + f1) * 0.5), dt = (f1 - f0) * (t1 - t0);
    float r = sqrt(a * a + 2.0 * b * t + t * t), h = max(0.0, (H * (2.0 * R + H) + 2.0 * b * t + t * t) / (r + R));
    float dr = exp(-h / 8.0) * dt, dm = exp(-h / 1.2) * dt * damp;
    vec3 lit = sunThrough(h, (ts * a + t * ds) / r) * exp(-((RAY + OZONE * 1.9) * (ro + dr * 0.5) + 0.0044 * (mo + dm * 0.5)));
    sr += dr * lit; sm += dm * lit; ro += dr; mo += dm;
  }
  const float g = 0.76;
  float pr = 0.0596831 * (1.0 + ds * ds), pm = 0.0795775 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * ds, 1.5);
  // Light that was turned aside more than once comes from everywhere alike.
  glow = E * (RAY * sr * (pr + 0.034) + 0.0040 * sm * (pm + 0.03)) + moon * (1.0 - exp(-(RAY * ro + 0.0044 * mo))) * 0.55;
  through = exp(-((RAY + OZONE * 1.9) * ro + 0.0044 * mo));
}
float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float fbm(vec3 p, int n) { float s = 0.0, a = 0.5; for (int i = 0; i < n; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }`;
const TONE = `
vec3 tone(vec3 c) {
  c *= expo;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  return pow(c, vec3(1.0 / 2.2)) + (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 220.0;
}`;
/** The pictures of the whole of it, which are on this computer, and what is made of them. */
const WHOLE = `
uniform sampler2D day, night, rough, water, cloud;
uniform vec2 clouds; // how much there is of them, and how far they have drifted
const float PI = 3.14159265;
/** Where the picture's two edges meet, a naive step across would be the whole world wide. */
struct Map { vec2 at, dx, dy; };
Map lay(vec3 p) { vec2 a = vec2(atan(p.x, p.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(p.y, -1.0, 1.0)) / PI); float b = fract(a.x + 0.5) - 0.5; vec2 dx = dFdx(a), dy = dFdy(a); float ex = dFdx(b), ey = dFdy(b); if (abs(ex) < abs(dx.x)) dx.x = ex; if (abs(ey) < abs(dy.x)) dy.x = ey; return Map(a, dx, dy); }
vec3 look(sampler2D s, Map m) { return textureGrad(s, m.at, m.dx, m.dy).rgb; }
/** The cloud picture is twenty kilometres to a point, so its edges are made finer here. */
float cloudy(vec3 p, Map m, int n) {
  m.at.x += clouds.y;
  if (n == 0) return look(cloud, m).r;
  // Pushed about by less than one of its points, so that those are not seen as squares.
  vec3 a = p * 260.0; vec2 push = vec2(noise(a), noise(a + 31.0)) + 0.5 * vec2(noise(a * 2.3 + 7.0), noise(a * 2.3 + 53.0)) - 0.75; m.at += push * vec2(1.0 / 2048.0, 1.0 / 1024.0) * 1.9;
  float c = look(cloud, m).r, f = fbm(p * 150.0 + push.xyx * 0.8, n), g = noise(p * 36.0);
  return clamp(c * (0.86 + 0.28 * g) + (f - 0.5) * 0.85 * smoothstep(0.02, 0.30, c) * (1.0 - 0.55 * c), 0.0, 1.0);
}
/** Ground, as it is lit and as it is seen through the air. */
vec3 lit(vec3 p, vec3 n, vec3 colour, float wet, vec3 d, float open) {
  float c = dot(p, sun), nl = max(0.0, dot(n, sun)), nv = max(0.05, dot(n, -d));
  vec3 direct = E * sunThrough(0.0, c), sky = skyLight(c);
  vec3 out_ = colour * (direct * 0.3183 * nl + sky * open);
  if (wet > 0.01) {
    vec3 h = normalize(sun - d); float nh = max(0.0, dot(n, h)), a = 0.035, k = nh * nh * (a - 1.0) + 1.0;
    float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
    out_ += wet * (direct * nl * a / (PI * k * k) * 0.022 / (4.0 * nv * max(0.1, nl)) * 1.6 + sky * fresnel * 0.9);
  }
  return out_;
}
/** What lies over the ground when it is seen from far off: clouds, what they throw, and the lamps where it is dark. */
vec3 above(vec3 p, vec3 colour, vec3 d, Map m) {
  float c = dot(p, sun);
  // Looked at more finely than it is seen, or from far off the light of a town would be lost among the dark round it.
  vec3 lamp = textureGrad(night, m.at, m.dx * 0.34, m.dy * 0.34).rgb; float warm = max(0.0, lamp.r - 0.082) * 2.0;
  // Only what has red in it is a lamp. Snow and sand are blue in that picture, by the light of the moon.
  warm *= mix(1.0, 0.35 + 1.5 * noise(p * 2600.0) * noise(p * 900.0 + 5.0) * 2.0, smoothstep(0.0006, 0.00012, max(length(m.dx), length(m.dy))));
  float dark = smoothstep(0.06, -0.12, c);
  float cover = 0.0;
  if (clouds.x > 0.01) cover = smoothstep(0.10, 0.82, cloudy(p, m, 5)) * clouds.x;
  colour += vec3(1.0, 0.64, 0.30) * (pow(warm, 1.35) * 3.4 + pow(warm, 3.0) * 10.0) * dark * (1.0 - cover * 0.85) * lampy();
  if (cover > 0.002) {
    vec3 east = normalize(vec3(p.z, 0.0, -p.x) + 1e-6), north = cross(p, east);
    vec2 step_ = vec2(dot(east, sun), -dot(north, sun)); Map w = m; w.at += step_ * 0.0011; float side = cloudy(p, w, 0), here = cloudy(p, m, 0);
    float deep = clamp(1.0 - (side - here) * 1.9 - here * 0.18, 0.35, 1.25);
    vec3 white = vec3(0.86) * (E * sunThrough(8.0, c) * 0.3183 * (smoothstep(-0.05, 0.55, c) * 0.85 + 0.22 * smoothstep(-0.1, 0.05, c)) * deep + skyLight(c) * 0.9);
    colour = mix(colour, white, cover * 0.96);
  }
  return colour;
}
float shadowed(vec3 p, Map m) { if (clouds.x < 0.01) return 1.0; vec3 east = normalize(vec3(p.z, 0.0, -p.x) + 1e-6), north = cross(p, east); Map w = m; w.at += vec2(dot(east, sun), -dot(north, sun)) * 0.0018 / max(0.3, dot(p, sun)); return 1.0 - 0.55 * smoothstep(0.15, 0.8, cloudy(p, w, 0)) * clouds.x; }`;
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;`;

/** All that is not covered by a piece of ground: the sky, the stars, and the Earth itself from far off. */
export const SKY_AT = `#version 300 es
layout(location=0) in vec2 at; void main() { gl_Position = vec4(at, 1.0, 1.0); }`;
export const skyInk = (lens: number): string => `${HEAD}
out vec4 ink;
uniform vec4 view; // middle across and up, half its height, how near it is to the ground: 0 far, 1 near
uniform vec3 right, up, back, eastward; // and the eye's east
uniform vec2 under; // where the eye stands over the ground, for clouds that stay where they are
uniform float stars, lamps;
float lampy() { return lamps; }
${AIR}
${TONE}
${WHOLE}
void main() {
  vec2 q = (gl_FragCoord.xy - view.xy) / view.z;
  vec3 d = normalize(right * q.x + up * q.y - back * ${lens}), colour = vec3(0.0), glow, through;
  float a = R + H, b = a * dot(d, top), c = H * (2.0 * R + H), h = b * b - c;
  vec3 near = normalize(top * a - d * b);
  float meet = h > 0.0 && b < 0.0 ? c / (sqrt(h) - b) : -1.0;
  // Worked out for the whole picture, or the step from one point to the next would not be known at its rim.
  vec3 p = meet > 0.0 ? normalize(top * a + d * meet) : near;
  Map m = lay(p);
  if (meet > 0.0) {
    float e = 1.0 / 1024.0, here = textureGrad(rough, m.at, m.dx, m.dy).r;
    vec3 east = normalize(vec3(p.z, 0.0, -p.x) + 1e-6), north = cross(p, east);
    vec2 slope = vec2(textureGrad(rough, m.at + vec2(e, 0.0), m.dx, m.dy).r - here, textureGrad(rough, m.at - vec2(0.0, e), m.dx, m.dy).r - here) * 5.0;
    vec3 n = normalize(p - east * slope.x - north * slope.y);
    colour = lit(p, n, pow(look(day, m), vec3(2.2)) * 1.12, look(water, m).r, d, 1.0) * shadowed(p, m);
    colour = above(p, colour, d, m);
    air(d, meet, 7, glow, through);
  } else {
    air(d, 1e6, 12, glow, through);
    float ds = dot(d, sun), low = max(glow.r, max(glow.g, glow.b));
    vec3 cell = floor(d * 210.0); float star = step(0.9952, hash(cell)) * smoothstep(0.62, 0.0, length(fract(d * 210.0) - 0.5) * 1.5), much = hash(cell + 3.0);
    vec3 sky = star * (0.22 + 4.2 * much * much * much * much) * mix(vec3(1.0, 0.80, 0.70), vec3(0.72, 0.84, 1.0), hash(cell + 9.0));
    // Our own galaxy, across the whole of it.
    float band = dot(d, normalize(vec3(0.48, 0.62, -0.62))); float milk = exp(-band * band * 22.0);
    if (milk > 0.02 && low < 0.6) { float f = fbm(d * 9.0, 6), g = fbm(d * 23.0 + 7.0, 4), dust = smoothstep(0.42, 0.60, fbm(d * 6.0 + 19.0, 5)) * exp(-band * band * 90.0); vec3 fine_ = floor(d * 520.0); sky += milk * (vec3(0.055, 0.053, 0.070) * smoothstep(0.34, 0.80, f) + vec3(0.040, 0.027, 0.024) * smoothstep(0.45, 0.85, g) * milk + step(0.972, hash(fine_)) * 0.16 * smoothstep(0.35, 0.6, f) * hash(fine_ + 2.0)) * (1.0 - 0.85 * dust); }
    colour = sky * stars * exp(-low * 9.0);
    // The sun itself, and the glare round it.
    float disc = smoothstep(0.999957, 0.999972, ds);
    colour += E * vec3(1.0, 0.95, 0.88) * (disc * 42.0 + pow(max(0.0, ds), 1800.0) * 1.5 + pow(max(0.0, ds), 160.0) * 0.05);
    // Clouds from underneath, when one stands under them.
    float rise = dot(d, top);
    if (clouds.x > 0.01 && view.w > 0.01 && rise > 0.015 && H < 1.6) {
      float gap = (2.1 - H) * (2.0 * R + 2.1 + H), t = gap / (b + sqrt(b * b + gap)); vec3 north = cross(top, eastward);
      vec2 w = (under + vec2(dot(d, eastward), dot(d, north)) * t) * 0.34;
      float f = fbm(vec3(w, 3.7), 5), cover = smoothstep(0.47, 0.70, f) * view.w * smoothstep(1.6, 0.9, H) * smoothstep(0.015, 0.10, rise) * clouds.x;
      float deep = fbm(vec3(w + vec2(dot(eastward, sun), dot(north, sun)) * 0.22, 3.7), 3);
      float s = dot(top, sun); vec3 white = E * sunThrough(2.5, s) * 0.3183 * (1.05 - 0.9 * smoothstep(0.42, 0.75, deep)) * (0.55 + 0.9 * pow(max(0.0, ds), 9.0)) + skyLight(s) * 1.1;
      vec3 g2, t2; air(d, min(t, 60.0), 4, g2, t2); vec3 veil = white * t2 + g2;
      colour = mix(colour, vec3(0.0), cover); through = mix(through, vec3(1.0), cover); glow = mix(glow, veil, cover);
    }
  }
  ink = vec4(tone(colour * through + glow), 1.0);
}`;

/* ------------------------------------------------ a piece of ground ------------------------------------------------ */

/** Where a thing is on the picture, from where it is to the eye. */
const PLACE = (lens: number) => `
uniform vec3 right, up, back; uniform vec4 frame; uniform vec2 deepness;
vec4 placed(vec3 q) { float deep = -dot(q, back); return vec4(dot(q, right) * ${lens} * frame.z + frame.x * deep, dot(q, up) * ${lens} * frame.w + frame.y * deep, ((deepness.y + deepness.x) * deep - 2.0 * deepness.y * deepness.x) / (deepness.y - deepness.x), deep); }
/** The same place, and as if it were so many kilometres nearer when it comes to what hides what. In the map one wall often lies on another, and then it has to be one of them. */
vec4 nearer(vec3 q, float by) { vec4 p = placed(q); float deep = max(deepness.x, p.w - by); p.z = ((deepness.y + deepness.x) * deep - 2.0 * deepness.y * deepness.x) / (deepness.y - deepness.x) / deep * p.w; return p; }`;
export const groundAt = (lens: number): string => `${HEAD}
layout(location=0) in vec4 at; layout(location=1) in vec3 grid;
uniform vec3 from, middle; uniform float rise, hang; uniform bool fine;
out vec3 rel, unit, glow, through; out vec2 uv; out float high;
${AIR}
${PLACE(lens)}
void main() {
  unit = normalize(middle * R + at.xyz);
  high = at.w; uv = grid.xy;
  rel = from + at.xyz + unit * (max(at.w, 0.0) * rise - grid.z * hang);
  gl_Position = placed(rel);
  glow = vec3(0.0); through = vec3(1.0);
  if (!fine) { float far = length(rel); air(rel / far, far, 6, glow, through); }
}`;
const SHADE = `
uniform sampler2DShadow shade; uniform vec4 shadeIs; uniform vec3 shadeFrom, shadeRight, shadeUp; // whether there is one, and where its middle is from the eye
float sunny(vec3 q, vec3 n) {
  if (shadeIs.x < 0.5) return 1.0;
  vec3 s = q - shadeFrom + n * shadeIs.z; vec3 at = vec3(dot(s, shadeRight), dot(s, shadeUp), -dot(s, sun)) / shadeIs.y;
  float edge = max(abs(at.x), abs(at.y)); if (edge > 0.98) return 1.0;
  // Nine looks that stand for twenty-five, so that an edge is soft and has no steps.
  vec2 p = (at.xy * 0.5 + 0.5) / shadeIs.w, b = floor(p + 0.5), f = p + 0.5 - b; b = (b - 0.5) * shadeIs.w; float z = at.z * 0.5 + 0.5 - 0.0006;
  vec3 wu = vec3(4.0 - 3.0 * f.x, 7.0, 1.0 + 3.0 * f.x), wv = vec3(4.0 - 3.0 * f.y, 7.0, 1.0 + 3.0 * f.y);
  vec3 u = vec3((3.0 - 2.0 * f.x) / wu.x - 2.0, (3.0 + f.x) / wu.y, f.x / wu.z + 2.0) * shadeIs.w, v = vec3((3.0 - 2.0 * f.y) / wv.x - 2.0, (3.0 + f.y) / wv.y, f.y / wv.z + 2.0) * shadeIs.w;
  float sum = 0.0;
  for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) sum += wu[i] * wv[j] * texture(shade, vec3(b + vec2(u[i], v[j]), z));
  return mix(sum / 144.0, 1.0, smoothstep(0.86, 0.98, edge));
}`;
export const GROUND_INK = `${HEAD}
in vec3 rel, unit, glow, through; in vec2 uv; in float high;
out vec4 ink;
uniform sampler2D first, second, relief, paint, what;
uniform vec4 firstAt, secondAt, reliefAt, paintAt; // across, down, how large, and whether there is one
uniform float fade, pictured, farness, lampsFar, rise, steep, near, lamps, painted, still; // painted: how much of the street map's own ground is seen
uniform bool fine;
uniform vec3 skyTop, skyRim;
uniform float mapped; // it is a map to be read, and not a picture of the ground
float lampy() { return lamps * lampsFar; }
${AIR}
${TONE}
${WHOLE}
${SHADE}
vec3 linear(vec3 c) { return pow(c, vec3(2.2)); }
void main() {
  vec3 p = normalize(unit), d = normalize(rel), gone = glow, thru = through;
  float far = length(rel);
  Map m = lay(p);
  vec3 east = normalize(vec3(p.z, 0.0, -p.x) + 1e-6), north = cross(p, east);
  vec3 whole = vec3(0.02); float sea = 0.0;
  if (farness > 0.0 || pictured < 1.0 || firstAt.w < 0.5) whole = linear(look(day, m)) * 1.12;
  if (farness > 0.0) sea = look(water, m).r;
  vec3 colour = whole;
  float has = 0.0;
  if (firstAt.w > 0.5) { colour = linear(texture(first, firstAt.xy + uv * firstAt.z).rgb); has = 1.0; }
  if (secondAt.w > 0.5) { vec3 c = linear(texture(second, secondAt.xy + uv * secondAt.z).rgb); colour = mix(has > 0.5 ? colour : whole, c, fade); has = max(has, fade); }
  colour = mix(whole, colour, pictured * has);
  // The floor of the sea is only in the picture of the whole of it.
  colour = mix(colour, whole, sea * smoothstep(0.35, 1.0, farness) * (1.0 - mapped));
  float open = 1.0, wet = sea * farness;
  vec3 n = p; vec4 s = vec4(0.0, 0.0, 0.0, high);
  if (reliefAt.w > 0.5) {
    s = texture(relief, reliefAt.xy + uv * reliefAt.z);
    n = normalize(p - (east * s.x + north * s.y) * rise * steep * (1.0 - mapped * 0.35));
    open = clamp(1.0 + s.z * 0.42, 0.45, 1.3);
    float blue = smoothstep(-0.02, 0.03, colour.b - colour.r) * smoothstep(0.22, 0.10, colour.g);
    wet = max(wet, smoothstep(0.0005, -0.004, s.a) * mix(blue, 1.0, step(0.5, 1.0 - has)) * (1.0 - farness));
  } else if (farness > 0.0) {
    float e = 1.0 / 1024.0, here = textureGrad(rough, m.at, m.dx, m.dy).r;
    vec2 slope = vec2(textureGrad(rough, m.at + vec2(e, 0.0), m.dx, m.dy).r - here, textureGrad(rough, m.at - vec2(0.0, e), m.dx, m.dy).r - here) * 5.0;
    n = normalize(p - east * slope.x - north * slope.y);
  }
  float lampsHere = 0.0, hard = 0.0;
  // What a picture from space is too coarse for, close to: grass that is not all one green, and earth that is not all one brown.
  if (near > 0.0 && mapped < 0.5) {
    vec3 w = vec3(uv * reliefAt.z + reliefAt.xy, 0.0) * 4096.0; float px = max(1e-5, length(fwidth(w.xy)));
    float g = (noise(w * 1.9) - 0.5) * smoothstep(0.7, 0.2, px) + (noise(w * 8.3) - 0.5) * smoothstep(0.16, 0.05, px) + (noise(w * 47.0) - 0.5) * smoothstep(0.03, 0.008, px);
    colour *= 1.0 + g * 0.42 * near * (1.0 - wet);
  }
  if (paintAt.w > 0.5 && painted > 0.0) {
    vec2 a = paintAt.xy + uv * paintAt.z; vec3 w = texture(what, a).rgb, c = linear(texture(paint, a).rgb);
    float cover = w.b * painted * paintAt.w; hard = cover * (1.0 - w.r);
    float px = length(fwidth(a)) * 1400.0; float g = noise(vec3(a * 1900.0, 2.0)) - 0.5;
    c *= 1.0 + g * 0.16 * smoothstep(1.2, 0.3, px);
    colour = mix(colour, c, cover); wet = mix(wet, max(w.r, wet * (1.0 - cover)), painted);
    lampsHere = w.g * painted;
  }
  float c = dot(p, sun), dark = smoothstep(0.02, -0.10, c);
  if (wet > 0.01 && farness < 1.0) {
    // Small waves, which the wind never leaves alone.
    vec3 w = vec3(uv * reliefAt.z + reliefAt.xy, still * 0.12) * vec3(vec2(4096.0 * 3.0), 1.0); float px = length(fwidth(w.xy)), k = smoothstep(1.2, 0.2, px) * (1.0 - farness);
    float a = noise(w), b = noise(w + vec3(0.35, 0.0, 0.0)), e = noise(w + vec3(0.0, 0.35, 0.0));
    n = normalize(mix(n, p, wet) + (east * (b - a) - north * (e - a)) * 0.16 * k * wet);
  }
  float clear = sunny(rel, p) * mix(1.0, shadowed(p, m), step(0.001, farness));
  float nl = max(0.0, dot(n, sun)), nv = max(0.04, dot(n, -d));
  vec3 direct = E * sunThrough(max(0.0, s.a), c) * clear, sky = skyLight(c);
  vec3 seen = colour * (direct * 0.3183 * mix(nl, max(nl, 0.0), 1.0) + sky * open);
  if (wet > 0.01) {
    vec3 r = reflect(d, n), h = normalize(sun - d); float nh = max(0.0, dot(n, h)), a = mix(0.0016, 0.035, max(farness, smoothstep(0.5, 30.0, far))), k = nh * nh * (a - 1.0) + 1.0;
    float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
    vec3 over_ = mix(skyRim, skyTop, smoothstep(0.0, 0.7, dot(r, p))); over_ = mix(over_, sky, farness);
    seen = mix(seen, mix(seen, over_, fresnel) + direct * min(6.0, a / (PI * k * k)) * 0.022 / (4.0 * nv) * 1.5, wet);
  }
  // What the sunny side of a street gives to the other.
  seen += colour * vec3(0.92, 0.84, 0.74) * E * sunThrough(0.0, c) * max(0.0, c) * 0.034 * hard * (1.0 - clear);
  // Under the lamps, where it is dark.
  seen += colour * vec3(1.0, 0.60, 0.26) * lampsHere * dark * 3.4 * lamps + vec3(1.0, 0.56, 0.21) * lampsHere * lampsHere * dark * 0.22 * lamps * smoothstep(0.25, 1.5, far);
  if (farness > 0.0 || lampsFar > 0.0) seen = above(p, seen, d, m);
  if (fine) air(d, far, 7, gone, thru);
  // Straight down through it the air is clearer than it is, or half the way from space would be through a blue veil. Towards the horizon it is as it is.
  float thin = mix(mix(0.46, 1.0, smoothstep(0.30, 1.25, -log(max(1e-4, thru.b)))), 1.0, farness);
  thru = mix(vec3(1.0), thru, thin); gone *= thin;
  ink = vec4(tone(seen * thru + gone), 1.0);
  // A map is to be read, by day and by night.
  if (mapped > 0.0) { float slope = clamp(1.0 + dot(n - p, normalize(north - east)) * 0.9, 0.55, 1.25) * mix(1.0, open, 0.35) * mix(0.72, 1.0, clear); ink.rgb = mix(ink.rgb, pow(colour * slope, vec3(1.0 / 2.2)), mapped * pictured * has * (1.0 - farness * 0.6)); }
}`;

/* ------------------------------------------------ a town ------------------------------------------------ */

const STAND = `
uniform vec3 from, E_, N_, U_; uniform float rise, grow; uniform vec2 reach; // kilometres: how far off they stand at their full height, and where there are none
/** Metres from the middle of its square, and metres over the sea, to kilometres from the eye. */
vec3 stand(vec2 q, float land, float over) {
  vec3 foot = from + (E_ * q.x + N_ * q.y) * 0.001 + U_ * (land * rise * 0.001 - dot(q, q) * 7.848e-11);
  float g = grow * (1.0 - smoothstep(reach.x, reach.y, length(foot)));
  return foot + U_ * over * 0.001 * (over > 0.0 ? g : 1.0);
}`;
export const wallAt = (lens: number): string => `${HEAD}
layout(location=0) in vec4 ends; layout(location=1) in vec4 rises; layout(location=2) in vec2 front; layout(location=3) in vec4 colour;
out vec3 rel, normal, glow, through, tint; out vec2 on; flat out vec4 house; // how wide the front is, how high, which, what kind
${AIR}
${PLACE(lens)}
${STAND}
void main() {
  int k = gl_VertexID; vec2 q = (k & 1) == 0 ? ends.xy : ends.zw; float z = (k < 2 ? rises.y : rises.z) - rises.x;
  rel = stand(q, rises.x, z); gl_Position = nearer(rel, (fract(front.y * 0.6180339) * 0.06 + (rises.y > rises.x ? 0.07 : 0.0)) * 0.001);
  vec2 along = ends.zw - ends.xy; float l = length(along); vec2 out_ = vec2(-along.y, along.x) / max(l, 1e-4);
  normal = E_ * out_.x + N_ * out_.y;
  on = vec2(rises.w + ((k & 1) == 0 ? 0.0 : l), z); tint = pow(colour.rgb, vec3(2.2));
  house = vec4(front.x, rises.z - rises.x, front.y / 65535.0, floor(colour.a * 255.0 + 0.5));
  float far = length(rel); air(rel / far, far, 5, glow, through);
}`;
export const WALL_INK = `${HEAD}
in vec3 rel, normal, glow, through, tint; in vec2 on; flat in vec4 house;
out vec4 ink;
uniform vec3 skyTop, skyRim; uniform float lamps, awake; // how many are still up
${AIR}
${TONE}
${SHADE}
float h2(vec2 p) { return hash(vec3(p, house.z * 91.7)); }
void main() {
  vec3 n = normalize(normal), d = normalize(rel); if (dot(n, d) > 0.0) n = -n;
  float c = dot(top, sun), kind = house.w, tall = house.y, wide = house.x;
  float floorHigh = kind > 1.5 && kind < 2.5 ? 3.7 : kind < 0.5 ? 2.8 : 3.15, apart = kind > 1.5 && kind < 2.5 ? 1.7 : kind < 0.5 ? 3.3 : kind > 2.5 ? 7.0 : 2.75;
  float base = kind > 0.5 && kind < 1.5 && tall > 9.0 ? 4.0 : 0.0;
  float floors = max(1.0, floor((tall - base - 0.5) / floorHigh)); floorHigh = (tall - base - 0.5) / floors;
  float many = max(1.0, floor(wide / apart)); apart = wide / many;
  vec2 cell = vec2(on.x / apart, (on.y - base) / floorHigh), id = floor(cell), at = fract(cell);
  float px = max(fwidth(on.x), fwidth(on.y)); // metres to a point of the picture
  vec3 wall = tint; float glass = 0.0, lit_ = 0.0, edge = 0.0; vec3 pane = vec3(0.020, 0.024, 0.030);
  float crisp = 1.0 - smoothstep(0.32, 1.05, px / max(0.6, min(apart, floorHigh) * 0.42));
  // Plaster that has seen some weather.
  if (px < 0.5) wall *= 0.92 + 0.16 * noise(vec3(on * 1.3, house.z * 50.0)) + 0.06 * (noise(vec3(on.x * 2.0, on.y * 0.3, house.z * 90.0)) - 0.5);
  if (on.y > 0.0 && on.y < tall) {
    vec2 size; float sill = 0.0;
    if (kind < 0.5) size = vec2(0.36, 0.44); else if (kind < 1.5) size = vec2(0.42 + 0.10 * step(0.5, house.z), 0.58); else if (kind < 2.5) size = vec2(0.86, 0.80); else if (kind < 3.5) size = vec2(0.30, 0.0); else { size = vec2(0.0); wall *= 0.86 + 0.14 * step(0.06, fract(on.x / 0.9)); wall = mix(wall, wall * 1.5, smoothstep(0.30, 0.26, tall - on.y)); }
    bool shop = base > 0.0 && on.y < base;
    if (kind > 2.5 && kind < 3.5) { // a hall: sheets, and a gate here and there
      wall *= 0.94 + 0.06 * step(0.12, fract(on.x / 1.2)); float gate = step(0.62, h2(vec2(id.x, 7.0))); if (on.y < 4.2) { at = vec2(fract(on.x / apart), on.y / 4.6); size = vec2(0.62, 0.86) * gate; id.y = -1.0; pane = vec3(0.16, 0.17, 0.18); }
    }
    if (shop) { float w = max(1.0, floor(wide / 5.2)), a = wide / w; id = vec2(floor(on.x / a), -2.0); at = vec2(fract(on.x / a), on.y / base); size = vec2(0.80, 0.70); wall = mix(wall * 0.72, vec3(h2(vec2(id.x, 1.0)), h2(vec2(id.x, 2.0)), h2(vec2(id.x, 3.0))) * 0.24 + 0.03, 0.55 * step(0.35, h2(vec2(id.x, 4.0)))); }
    vec2 from_ = (1.0 - size) * 0.5; if (shop) from_.y = 0.05; if (kind > 0.5 && kind < 1.5 && !shop) from_.y = 0.16;
    vec2 cellWide = shop ? vec2(wide / max(1.0, floor(wide / 5.2)), base) : vec2(apart, floorHigh);
    vec2 a = (at - from_) * cellWide, b = (from_ + size - at) * cellWide; float in_ = min(min(a.x, a.y), min(b.x, b.y)); // metres in from its frame
    bool there = id.y < floors && id.y > -3.0 && size.x > 0.0 && size.y > 0.0;
    glass = there ? smoothstep(-px * 0.5, px * 0.5, in_) : 0.0;
    float frame_ = there ? smoothstep(-0.16 - px, -0.10, in_) * (1.0 - glass) : 0.0;
    float mean = size.x * size.y; glass = mix(mean * (there ? 1.0 : 0.0), glass, crisp);
    if (kind < 1.5) wall = mix(wall, wall * 1.25 + 0.05, frame_ * crisp * 0.8);
    // It is set into the wall, which throws a little shade on it.
    edge = crisp * glass * smoothstep(0.34, 0.0, min(b.y, a.x)) * 0.75;
    float bars = kind < 1.5 && !shop ? (1.0 - smoothstep(0.03, 0.03 + px, abs(at.x - 0.5) * apart)) * crisp : 0.0;
    pane = mix(pane, vec3(0.30, 0.28, 0.25), step(0.66, h2(id + 31.0)) * 0.45 * crisp); pane = mix(pane, vec3(0.4), bars * glass);
    float who = h2(id + 11.0), up_ = shop ? 0.72 : awake; lit_ = step(who, up_) * (0.35 + 0.9 * h2(id + 5.0)) * (shop ? 1.7 : 1.0); 
    // From far off several windows are one point, and some points are brighter than others.
    float k = exp2(max(0.0, ceil(log2(max(1e-3, px * 1.25 / min(apart, floorHigh)))))); float some = h2(floor(vec2(on.x / apart, on.y / floorHigh) / k) + 57.0 + k); lit_ = mix(up_ * (0.25 + 1.5 * some * some), lit_, crisp); if (kind > 2.5) lit_ *= 0.3;
    if (kind > 1.5 && kind < 2.5) pane = mix(pane, tint * 0.24, 0.7);
    // A line at each storey, and a cornice at the top.
    float line_ = (1.0 - smoothstep(0.10, 0.10 + px, abs(at.y * floorHigh - 0.10))) * step(0.5, kind) * step(kind, 1.5); wall *= 1.0 + 0.14 * line_ * crisp; 
    if (kind < 1.5) { float eave = smoothstep(0.62, 0.50, tall - on.y); wall = mix(wall, wall * 1.14, eave); wall *= 1.0 - 0.42 * smoothstep(0.50, 0.62, tall - on.y) * smoothstep(1.5, 0.62, tall - on.y); }
  }
  float clear = sunny(rel, n); float nl = max(0.0, dot(n, sun)) * clear;
  // In a street less of the sky is seen, the lower the less.
  float open = mix(0.42, 0.92, smoothstep(0.0, max(8.0, tall * 0.8), on.y)), ground = (1.0 - open) * 0.5;
  vec3 direct = E * sunThrough(0.05, c), sky = skyLight(c);
  vec3 light = direct * 0.3183 * nl + sky * open * 0.82 + (direct * 0.3183 * max(0.0, c) * 0.35 + sky * 0.3) * vec3(0.30, 0.28, 0.25) * (0.5 + ground);
  vec3 seen = wall * light;
  vec3 r = reflect(d, n); float fresnel = (kind > 1.5 && kind < 2.5 ? 0.16 : 0.07) + 0.80 * pow(1.0 - max(0.0, dot(n, -d)), 5.0);
  vec3 mirrored = mix(mix(vec3(0.30, 0.28, 0.26) * (direct * 0.14 * max(0.0, c) + sky * 0.35), skyRim, smoothstep(-0.06, 0.10, dot(r, top))), skyTop, smoothstep(0.08, 0.75, dot(r, top)));
  float flash_ = pow(max(0.0, dot(r, sun)), 900.0) * 9.0 * clear;
  vec3 panes = pane * light * (1.0 - edge) + mirrored * fresnel * (1.0 - edge * 0.5) + direct * flash_ * fresnel;
  float dark = smoothstep(0.03, -0.09, c);
  vec3 warm = mix(vec3(1.0, 0.45, 0.13), vec3(1.0, 0.68, 0.36), hash(vec3(floor(vec2(on.x / apart, on.y / floorHigh)), house.z * 7.0)));
  // A room behind it: lighter under its ceiling, and some have their curtains half drawn.
  float room = mix(0.62, 1.15, smoothstep(0.1, 0.9, at.y)) * mix(1.0, 0.55 + 0.45 * step(0.28 + 0.3 * hash(vec3(id, 4.0)), abs(at.x - 0.5) * 2.0 / 0.5), step(0.5, hash(vec3(id, 8.0))) * crisp);
  if (kind > 1.5 && kind < 2.5) warm = mix(warm, vec3(0.86, 0.90, 1.0), 0.30);
  panes += warm * lit_ * room * dark * 0.62 * lamps;
  seen = mix(seen, panes, clamp(glass, 0.0, 1.0));
  // From the lamps in the street.
  seen += wall * vec3(1.0, 0.58, 0.26) * dark * lamps * 0.55 * exp(-max(0.0, on.y) / 5.5) * (1.0 - glass);
  ink = vec4(tone(seen * through + glow), 1.0);
}`;
export const roofAt = (lens: number): string => `${HEAD}
layout(location=0) in vec4 at; layout(location=1) in vec4 colour; layout(location=2) in vec4 facing;
out vec3 rel, normal, glow, through, tint; out vec2 on; flat out float kind;
${AIR}
${PLACE(lens)}
${STAND}
void main() {
  rel = stand(at.xy, at.w, at.z - at.w); gl_Position = nearer(rel, fract(dot(colour.rgb, vec3(91.7, 37.1, 53.9)) + at.z * 0.37) * 0.00008); on = at.xy; kind = floor(colour.a * 255.0 + 0.5);
  normal = E_ * facing.x + N_ * facing.y + U_ * facing.z; tint = pow(colour.rgb, vec3(2.2));
  float far = length(rel); air(rel / far, far, 5, glow, through);
}`;
export const ROOF_INK = `${HEAD}
in vec3 rel, normal, glow, through, tint; in vec2 on; flat in float kind;
out vec4 ink;
uniform sampler2D first; uniform vec4 firstAt; uniform vec2 size; // the picture from space that is under it, and how wide and how high its square is, in metres
${AIR}
${TONE}
${SHADE}
void main() {
  vec3 n = normalize(normal); float c = dot(top, sun);
  vec3 colour = tint;
  // Roofs are what a satellite sees of a town, so they have its colours.
  if (firstAt.w > 0.5 && kind < 8.5) { vec2 a = vec2(on.x / size.x + 0.5, 0.5 - on.y / size.y); vec3 seen_ = pow(texture(first, firstAt.xy + clamp(a, 0.0, 1.0) * firstAt.z).rgb, vec3(2.2)) * 1.25; colour = mix(colour, clamp(seen_, 0.02, 0.8), kind > 7.5 ? 0.35 : 0.58); }
  float px = length(fwidth(on));
  if (kind > 7.5 && kind < 8.5) { float rows = fract(dot(on, normalize(vec2(dot(n, vec3(1.0)), 0.6))) * 2.6); colour *= 1.0 - 0.20 * smoothstep(0.28, 0.0, abs(rows - 0.5)) * smoothstep(0.35, 0.08, px); }
  else colour *= 1.0 + (noise(vec3(on * 0.7, 1.0)) - 0.5) * 0.30 * smoothstep(1.4, 0.4, px) + (noise(vec3(on * 0.16, 4.0)) - 0.5) * 0.22;
  float clear = sunny(rel, n);
  vec3 direct = E * sunThrough(0.05, c), light = direct * 0.3183 * max(0.0, dot(n, sun)) * clear + skyLight(c) * mix(0.72, 1.0, max(0.0, dot(n, top)));
  ink = vec4(tone(colour * light * through + glow), 1.0);
}`;
/** A tree: one shape for all of them, and each turned, stretched and dented in a way of its own. */
const GROWN = `
layout(location=0) in vec4 corner; layout(location=1) in vec4 at; layout(location=2) in float own; // of the one shape, and whether it is leaves; where it stands, and how high it is
float lump(vec3 p) { vec3 q = p * 2.7 + own * 13.7; return sin(q.x * 1.7 + q.z) * sin(q.y * 1.9 - q.x) * 0.5 + sin(q.z * 2.3 + q.y * 1.3) * 0.3; }
vec3 grown(out vec3 facing) {
  float turn = own * 2.7, s = sin(turn), c = cos(turn), wide = at.w * (0.27 + 0.11 * fract(own * 7.31));
  vec3 p = corner.xyz, n = corner.w > 0.5 ? normalize(vec3(p.xy, (p.z - 0.62) * 2.4)) : vec3(normalize(p.xy), 0.0);
  if (corner.w > 0.5) p += n * vec3(1.0, 1.0, 0.36) * lump(p) * 0.26;
  facing = vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z);
  return vec3((p.x * c - p.y * s) * wide, (p.x * s + p.y * c) * wide, p.z * at.w);
}`;
export const treeAt = (lens: number): string => `${HEAD}
${GROWN}
out vec3 rel, normal, glow, through, leaf; flat out vec2 which;
${AIR}
${PLACE(lens)}
${STAND}
void main() {
  vec3 n, p = grown(n); rel = stand(at.xy + p.xy, at.z, p.z); gl_Position = placed(rel);
  normal = E_ * n.x + N_ * n.y + U_ * n.z; leaf = p; which = vec2(fract(own * 3.77), corner.w);
  float far = length(rel); air(rel / far, far, 4, glow, through);
}`;
export const TREE_INK = `${HEAD}
in vec3 rel, normal, glow, through, leaf; flat in vec2 which;
out vec4 ink;
uniform float lamps;
${AIR}
${TONE}
${SHADE}
void main() {
  vec3 n = normalize(normal), d = normalize(rel); float c = dot(top, sun), px = length(fwidth(leaf)), deep = 1.0;
  vec3 colour = vec3(0.075, 0.055, 0.040);
  if (which.y > 0.5) {
    float fine = smoothstep(0.9, 0.15, px), f = noise(leaf * 1.5 + which.x * 50.0), g = noise(leaf * 4.3 + which.x * 90.0);
    // Its edge is leaves and not a line, where it is near enough for that to be seen.
    if (mix(f, g, 0.45) < (1.0 - smoothstep(0.0, 0.62, abs(dot(n, d)))) * 0.72 * fine) discard;
    colour = mix(mix(vec3(0.034, 0.066, 0.016), vec3(0.082, 0.112, 0.026), which.x), vec3(0.050, 0.070, 0.028), step(0.82, fract(which.x * 9.0)));
    deep = mix(1.0, 0.42 + 0.95 * mix(f, g, 0.5), 0.35 + 0.65 * fine) * mix(0.55, 1.12, smoothstep(0.0, 9.0, leaf.z));
    n = normalize(n + (vec3(f, g, f * g * 2.0) - 0.5) * 0.9 * fine);
  }
  float clear = sunny(rel, normalize(normal)), nl = dot(n, sun);
  // Light goes through leaves, and some of it comes out on this side.
  float lit = which.y > 0.5 ? max(0.0, nl * 0.72 + 0.28) + pow(max(0.0, dot(d, sun)), 5.0) * 0.55 : max(0.0, nl);
  vec3 seen = colour * deep * (E * sunThrough(0.05, c) * 0.3183 * lit * mix(0.16, 1.0, clear) + skyLight(c) * (0.62 + 0.38 * n.z));
  seen += colour * vec3(1.0, 0.60, 0.28) * smoothstep(0.03, -0.09, c) * lamps * 0.8 * exp(-max(0.0, leaf.z) / 5.0);
  ink = vec4(tone(seen * through + glow), 1.0);
}`;
/** The same houses from where the sun is, to know what stands in the way of it. */
const SUNWARD = `uniform vec3 eye, shadeRight, shadeUp, sunward; uniform float wide;
vec4 thrown(vec3 q) { vec3 s = q - eye; return vec4(dot(s, shadeRight) / wide, dot(s, shadeUp) / wide, -dot(s, sunward) / wide, 1.0); }`;
export const WALL_SHADE = `${HEAD}
layout(location=0) in vec4 ends; layout(location=1) in vec4 rises;
${STAND}
${SUNWARD}
void main() { int k = gl_VertexID; gl_Position = thrown(stand((k & 1) == 0 ? ends.xy : ends.zw, rises.x, (k < 2 ? rises.y : rises.z) - rises.x)); }`;
export const ROOF_SHADE = `${HEAD}
layout(location=0) in vec4 at;
${STAND}
${SUNWARD}
void main() { gl_Position = thrown(stand(at.xy, at.w, at.z - at.w)); }`;
export const TREE_SHADE = `${HEAD}
${GROWN}
${STAND}
${SUNWARD}
void main() { vec3 n, p = grown(n); gl_Position = thrown(stand(at.xy + p.xy * 0.9, at.z, p.z)); }`;
export const NO_INK = `#version 300 es
precision mediump float; void main() {}`;

/* ------------------------------------------------ borders ------------------------------------------------ */
export const linesAt = (lens: number): string => `${HEAD}
layout(location=0) in vec2 at; uniform vec3 eye, high; out float face;
${PLACE(lens)}
void main() { vec2 r = at * 0.017453292519943295; vec3 p = vec3(cos(r.y) * sin(r.x), sin(r.y), cos(r.y) * cos(r.x)); face = dot(p, high) - 1.0 / length(eye); gl_Position = placed((p * 1.0004 - eye) * 6371.0); gl_Position.z = 0.0; }`;
export const LINES_INK = `#version 300 es
precision highp float; in float face; uniform vec4 colour; out vec4 ink; void main() { if (face < 0.0) discard; ink = vec4(colour.rgb * colour.a, colour.a) * smoothstep(0.0, 0.08, face); }`;
