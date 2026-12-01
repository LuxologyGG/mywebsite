/*
 * gl.js: a one-draw-call WebGL backend for AsciiCanvas.
 *
 * Every cell's state (tile colour and alpha, glyph and its colour and alpha)
 * is packed into one RGBA texel and uploaded each frame. A single full-screen
 * fragment shader then composites background, light pool, plate grid, tiles
 * and glyphs (sampled from the same glyph atlas the 2D path uses). Ten
 * thousand cells cost the same as one.
 */

const VS = `
attribute vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D u_data;
uniform sampler2D u_atlas;
uniform sampler2D u_pal;
uniform vec2 u_grid;      // cols, rows
uniform vec2 u_cell;      // cell size in device px
uniform vec2 u_size;      // canvas size in device px
uniform vec2 u_atlasSize; // atlas size in device px
uniform vec3 u_bg;
uniform vec3 u_lit;
uniform vec3 u_light;     // x, y, radius (device px, y down)
uniform float u_lightK;
uniform float u_dim;
uniform float u_gridA;
uniform float u_gridOn;
uniform float u_gap;
uniform float u_dot;
uniform float u_plus;
uniform float u_gridCol;
uniform float u_opaque;

vec3 pal(float i) { return texture2D(u_pal, vec2((i + 0.5) / 24.0, 0.5)).rgb; }
float glyph(float g, vec2 local) {
  vec2 uv = vec2((g * u_cell.x + floor(local.x) + 0.5) / u_atlasSize.x, (floor(local.y) + 0.5) / u_atlasSize.y);
  return texture2D(u_atlas, uv).a;
}
void main() {
  vec2 px = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y);
  vec2 cell = floor(px / u_cell);
  vec2 local = px - cell * u_cell;
  vec4 d = floor(texture2D(u_data, (cell + 0.5) / u_grid) * 255.0 + 0.5);
  vec3 C = vec3(0.0);
  float A = 0.0;
  if (u_opaque > 0.5) {
    float L = 1.0 - clamp(length(px - u_light.xy) / u_light.z, 0.0, 1.0);
    C = mix(u_bg, u_lit, L * L * (3.0 - 2.0 * L) * u_lightK * u_dim);
    A = 1.0;
    if (u_gridOn > 0.5) {
      float g = -1.0, ga = 0.0;
      if (mod(cell.x, 12.0) == 6.0 && mod(cell.y, 8.0) == 4.0) { g = u_plus; ga = u_gridA * 1.9; }
      else if (mod(cell.x, 3.0) == 1.0 && mod(cell.y, 2.0) == 1.0) { g = u_dot; ga = u_gridA; }
      if (g >= 0.0) { float a = glyph(g, local) * ga * u_dim; C = mix(C, pal(u_gridCol), a); }
    }
  }
  if (d.r < 254.5 && local.x < u_cell.x - u_gap && local.y < u_cell.y - u_gap) {
    float a = d.g / 252.0;
    C = pal(d.r) * a + C * (1.0 - a);
    A = a + A * (1.0 - a);
  }
  if (d.b < 254.5) {
    float gc = floor(d.a / 8.0);
    float ga = mod(d.a, 8.0) / 7.0;
    float a = glyph(d.b, local) * ga;
    C = pal(gc) * a + C * (1.0 - a);
    A = a + A * (1.0 - a);
  }
  gl_FragColor = vec4(C, A);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}

const hexRgb = (s) => {
  const m = String(s).match(/rgb\((\d+),(\d+),(\d+)\)/);
  if (m) return [+m[1], +m[2], +m[3]];
  const n = parseInt(String(s).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export class GLBackend {
  constructor(canvas, transparent) {
    const gl = canvas.getContext('webgl', { alpha: !!transparent, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('no webgl');
    this.gl = gl;
    this.transparent = !!transparent;
    this.packed = null;
    this.lost = false;
    this._init();
    // A lost context (GPU reset, driver update, too many contexts) comes back
    // empty: every program, buffer and texture has to be made again.
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => {
      try { this._init(); this.lost = false; this.onRestore?.(); } catch { this.lost = true; }
    });
  }

  _init() {
    const gl = this.gl;
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    this.p = p;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const n of ['u_data', 'u_atlas', 'u_pal', 'u_grid', 'u_cell', 'u_size', 'u_atlasSize', 'u_bg', 'u_lit', 'u_light', 'u_lightK', 'u_dim', 'u_gridA', 'u_gridOn', 'u_gap', 'u_dot', 'u_plus', 'u_gridCol', 'u_opaque']) this.u[n] = gl.getUniformLocation(p, n);
    const tex = (unit) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.tData = tex(0); this.tAtlas = tex(1); this.tPal = tex(2);
    gl.uniform1i(this.u.u_data, 0); gl.uniform1i(this.u.u_atlas, 1); gl.uniform1i(this.u.u_pal, 2);
    this.atlasKey = null; // forces the atlas and palette to upload again
  }

  setAtlas(atlas, cw, ch, theme) {
    const gl = this.gl;
    const key = `${cw}x${ch}:${theme}:${atlas.canvas.width}`;
    if (key === this.atlasKey) return;
    this.atlasKey = key;
    // the 2D atlas has one row per colour; glyph shapes only need row 0, white
    const row = document.createElement('canvas');
    row.width = atlas.canvas.width; row.height = ch;
    const g = row.getContext('2d');
    g.drawImage(atlas.canvas, 0, 0, atlas.canvas.width, ch, 0, 0, atlas.canvas.width, ch);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tAtlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, row);
    const pal = new Uint8Array(24 * 4);
    atlas.pal.slice(0, 24).forEach((c, i) => { const [r, gg, b] = hexRgb(c); pal.set([r, gg, b, 255], i * 4); });
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.tPal);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 24, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pal);
    gl.uniform2f(this.u.u_atlasSize, row.width, row.height);
  }

  render(e, theme, th, opts) {
    if (this.lost) return;
    const gl = this.gl;
    const W = e.canvas.width, H = e.canvas.height;
    gl.viewport(0, 0, W, H);
    const n = e.n;
    if (!this.packed || this.packed.length !== n * 4) this.packed = new Uint8Array(n * 4);
    const P = this.packed, tc = e.tileC, ta = e.tileA, g = e.glyph, gc = e.glyphC, ga = e.glyphA;
    for (let i = 0, k = 0; i < n; i++, k += 4) {
      const t = ta[i], a = ga[i];
      P[k] = t ? tc[i] : 255;
      P[k + 1] = t * 36;
      P[k + 2] = a ? g[i] : 255;
      P[k + 3] = a ? gc[i] * 8 + a : 0;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tData);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, e.cols, e.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, P);
    const bg = hexRgb(th.bg).map((v) => v / 255), lit = hexRgb(th.lit).map((v) => v / 255);
    const u = this.u;
    gl.uniform2f(u.u_grid, e.cols, e.rows);
    gl.uniform2f(u.u_cell, e.cw, e.ch);
    gl.uniform2f(u.u_size, W, H);
    gl.uniform3f(u.u_bg, bg[0], bg[1], bg[2]);
    gl.uniform3f(u.u_lit, lit[0], lit[1], lit[2]);
    gl.uniform3f(u.u_light, e.light.x * e.cw, (e.light.y / e.aspect) * e.ch, e.light.r * e.cw * 1.4);
    gl.uniform1f(u.u_lightK, e.light.on ? e.light.k : 0);
    gl.uniform1f(u.u_dim, e.dim);
    gl.uniform1f(u.u_gridA, th.grid);
    gl.uniform1f(u.u_gridOn, e.grid ? 1 : 0);
    gl.uniform1f(u.u_gap, Math.max(1, Math.round(e.dpr * 0.75)));
    gl.uniform1f(u.u_dot, opts.dot);
    gl.uniform1f(u.u_plus, opts.plus);
    gl.uniform1f(u.u_gridCol, opts.gridCol);
    gl.uniform1f(u.u_opaque, this.transparent ? 0 : 1);
    if (this.transparent) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
