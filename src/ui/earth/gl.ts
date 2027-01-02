export type Gl = WebGL2RenderingContext;
export interface Program { readonly it: WebGLProgram; readonly at: (name: string) => WebGLUniformLocation | null }
export function program(gl: Gl, vertex: string, fragment: string): Program {
  const it = gl.createProgram()!;
  for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) { const one = gl.createShader(type)!; gl.shaderSource(one, text); gl.compileShader(one); gl.attachShader(it, one); }
  gl.linkProgram(it);
  const had = new Map<string, WebGLUniformLocation | null>();
  return { it, at: (name) => { if (!had.has(name)) had.set(name, gl.getUniformLocation(it, name)); return had.get(name) ?? null; } };
}
/** Asked of all of them together and last, since asking one makes the card finish it before it begins the next. */
export function checked(gl: Gl, all: readonly Program[]): void { for (const { it } of all) if (gl.getProgramParameter(it, gl.LINK_STATUS) !== true && !gl.isContextLost()) throw new Error(`The graphics card would not take it. ${[gl.getProgramInfoLog(it), ...(gl.getAttachedShaders(it) ?? []).map((one) => gl.getShaderInfoLog(one))].filter((one) => one !== null && one !== '').join(' ')}`); }
/** A list of lines, each from one point to the next, for drawing all at once. */
export function pairs(lines: readonly Float32Array[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(lines.reduce((sum, one) => sum + Math.max(0, one.length - 2) * 2, 0));
  let k = 0;
  // Not along the edge of a shape that is closed over a pole, which is nobody's border.
  for (const line of lines) for (let i = 0; i + 3 < line.length; i += 2) { if (Math.abs(line[i + 1]!) > 89.99 || Math.abs(line[i + 3]!) > 89.99) continue; out[k] = line[i]!; out[k + 1] = line[i + 1]!; out[k + 2] = line[i + 2]!; out[k + 3] = line[i + 3]!; k += 4; }
  return out.slice(0, k);
}
