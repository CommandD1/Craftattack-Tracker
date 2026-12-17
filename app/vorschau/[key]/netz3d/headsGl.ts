/**
 * Spielerköpfe in WebGL 2, so nah wie möglich an Minecraft: Kopf als 8×8×8-Würfel, zweite Ebene als Würfel mit
 * 0,5 Pixel Aufmaß je Seite (wie `CubeDeformation(0.5F)`), Texel scharf (nearest), durchsichtige Pixel ausgestanzt
 * (Cutout, ohne Rückseiten-Unterdrückung wie bei Köpfen in Minecraft), Beleuchtung wie bei Entities (zwei feste
 * Lichter, 40 % Grundlicht, fest in der Welt). Jeder Kopf hat eine eigene Blickrichtung; die Kamera ist dieselbe wie im 2D-Canvas
 * darunter, damit Köpfe und Linien deckungsgleich liegen.
 */

type V3 = [number, number, number];

/** Seiten: [u, v, Ecke oben links, oben rechts, unten links] in ±1, y unten, Gesicht bei z = −1 (von außen gesehen) */
const FACES: [number, number, V3, V3, V3][] = [
  [8, 8, [-1, -1, -1], [1, -1, -1], [-1, 1, -1]], // Gesicht
  [24, 8, [1, -1, 1], [-1, -1, 1], [1, 1, 1]], // Hinterkopf
  [0, 8, [-1, -1, 1], [-1, -1, -1], [-1, 1, 1]], // rechte Seite des Spielers
  [16, 8, [1, -1, -1], [1, -1, 1], [1, 1, -1]], // linke Seite des Spielers
  [8, 0, [-1, -1, 1], [1, -1, 1], [-1, -1, -1]], // oben
  [16, 0, [-1, 1, -1], [1, 1, -1], [-1, 1, 1]], // unten
];

const ATLAS = 1024;
const SLOTS = ATLAS / 64;

const VS = `#version 300 es
in vec3 aPos; in vec2 aUv; in vec3 aNorm;
in vec3 iPos; in float iScale; in vec2 iSlot; in float iDim; in vec2 iLook;
uniform vec4 uRot; uniform vec4 uView;
out vec2 vUv; out float vLight; out float vDim;
// Kopf drehen: erst nicken (um x), dann gieren (um y); Gesicht zeigt ungedreht nach −z
vec3 turn(vec3 p) {
  float cb = cos(iLook.y), sb = sin(iLook.y), ca = cos(iLook.x), sa = sin(iLook.x);
  float y = p.y * cb - p.z * sb;
  float z = p.y * sb + p.z * cb;
  return vec3(p.x * ca + z * sa, y, -p.x * sa + z * ca);
}
void main() {
  vec3 q = iPos + turn(aPos) * iScale;
  float x1 = q.x * uRot.x - q.z * uRot.y;
  float z1 = q.x * uRot.y + q.z * uRot.x;
  float y2 = q.y * uRot.z - z1 * uRot.w;
  float z2 = q.y * uRot.w + z1 * uRot.z;
  float w = z2 + uView.x;
  float n = 1.0, f = 40000.0;
  gl_Position = vec4(x1 * uView.y / (uView.z * 0.5), -y2 * uView.y / (uView.w * 0.5), w * (f + n) / (f - n) - 2.0 * f * n / (f - n), w);
  vUv = (iSlot * 64.0 + aUv) / ${ATLAS}.0;
  // Minecraft-Entity-Licht (y oben): zwei Richtungen, 0,6 je Licht, 0,4 Grundlicht
  vec3 rn = turn(aNorm);
  vec3 N = vec3(rn.x, -rn.y, rn.z);
  vec3 L0 = normalize(vec3(0.2, 1.0, -0.7));
  vec3 L1 = normalize(vec3(-0.2, 1.0, 0.7));
  vLight = min(1.0, 0.4 + 0.6 * (max(0.0, dot(N, L0)) + max(0.0, dot(N, L1))));
  vDim = iDim;
}`;

const FS = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
in vec2 vUv; in float vLight; in float vDim;
out vec4 o;
void main() {
  vec4 c = texture(uTex, vUv);
  if (c.a < 0.1) discard;
  o = vec4(mix(c.rgb * vLight, vec3(0.09, 0.07, 0.11), vDim), 1.0);
}`;

/** Ein Kopf zum Zeichnen: Welt-Position (wie im 2D-Netz), Welt-Einheiten je Skin-Pixel, abgeblendet 0–1, Blick */
export interface HeadInstance {
  id: string;
  pos: V3;
  scale: number;
  dim: number;
  /** Gieren und Nicken in Bogenmaß (0, 0 = Gesicht nach −z) */
  yaw: number;
  pitch: number;
}

export interface Camera {
  yaw: number;
  pitch: number;
  dist: number;
  fl: number;
  W: number;
  H: number;
  dpr: number;
}

export class HeadRenderer {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tex: WebGLTexture;
  private inst: WebGLBuffer;
  private vao: WebGLVertexArrayObject;
  private verts: number;
  private slots = new Map<string, number>();
  private u: Record<string, WebGLUniformLocation | null>;

  /** null, wenn der Browser kein WebGL 2 kann */
  static create(canvas: HTMLCanvasElement): HeadRenderer | null {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) return null;
    try {
      return new HeadRenderer(gl);
    } catch {
      return null;
    }
  }

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "Shader");
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "Programm");
    this.prog = prog;
    this.u = { rot: gl.getUniformLocation(prog, "uRot"), view: gl.getUniformLocation(prog, "uView"), tex: gl.getUniformLocation(prog, "uTex") };

    // Würfel: Kopf (±4 Pixel) und zweite Ebene (±4,5), je 6 Seiten aus 2 Dreiecken
    const data: number[] = [];
    const E = 0.01; // Texturkoordinaten minimal nach innen, damit an Kanten kein Nachbar-Texel durchscheint
    for (const [half, du] of [
      [4, 0],
      [4.5, 32],
    ]) {
      for (const [u0, v0, p0, p1, p2] of FACES) {
        const p3: V3 = [p1[0] + p2[0] - p0[0], p1[1] + p2[1] - p0[1], p1[2] + p2[2] - p0[2]];
        const a = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        const b = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const nx = -(a[1] * b[2] - a[2] * b[1]);
        const ny = -(a[2] * b[0] - a[0] * b[2]);
        const nz = -(a[0] * b[1] - a[1] * b[0]);
        const nl = Math.hypot(nx, ny, nz);
        const uv = (s: number, t: number) => [u0 + du + E + s * (8 - 2 * E), v0 + E + t * (8 - 2 * E)];
        const vert = (p: V3, s: number, t: number) => data.push(p[0] * half, p[1] * half, p[2] * half, ...uv(s, t), nx / nl, ny / nl, nz / nl);
        vert(p0, 0, 0);
        vert(p1, 1, 0);
        vert(p2, 0, 1);
        vert(p2, 0, 1);
        vert(p1, 1, 0);
        vert(p3, 1, 1);
      }
    }
    this.verts = data.length / 8;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const attr = (name: string, size: number, stride: number, off: number, divisor: number) => {
      const loc = gl.getAttribLocation(prog, name);
      if (loc < 0) return;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, off * 4);
      gl.vertexAttribDivisor(loc, divisor);
    };
    attr("aPos", 3, 8, 0, 0);
    attr("aUv", 2, 8, 3, 0);
    attr("aNorm", 3, 8, 5, 0);
    this.inst = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    attr("iPos", 3, 9, 0, 1);
    attr("iScale", 1, 9, 3, 1);
    attr("iSlot", 2, 9, 4, 1);
    attr("iDim", 1, 9, 6, 1);
    attr("iLook", 2, 9, 7, 1);
    gl.bindVertexArray(null);
    this.vao = vao;

    // Atlas: 16 × 16 Skins à 64 × 64, scharf ohne Mipmaps wie in Minecraft
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ATLAS, ATLAS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Skin in den Atlas legen (einmal je Spieler); false, solange das Bild nicht geladen ist oder der Atlas voll ist */
  has(id: string, skin: HTMLImageElement): boolean {
    if (this.slots.has(id)) return true;
    if (!skin.complete || skin.naturalWidth < 64 || this.slots.size >= SLOTS * SLOTS) return false;
    const gl = this.gl;
    const slot = this.slots.size;
    // Alte 64×32-Skins: nur die obere Hälfte, der Kopf liegt dort an derselben Stelle
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext("2d");
    if (!ctx) return false;
    ctx.drawImage(skin, 0, 0, 64, Math.min(64, skin.naturalHeight * (64 / skin.naturalWidth)));
    // Alte Skins mit voll deckender, einfarbiger Hut-Ebene: wie Minecraft ohne zweite Ebene
    const hat = ctx.getImageData(32, 0, 32, 16).data;
    let solid = true;
    for (let i = 0; i < hat.length && solid; i += 4) {
      const px = (i / 4) % 32;
      const py = Math.floor(i / 4 / 32);
      if (py < 8 && (px < 8 || px >= 24)) continue;
      if (hat[i + 3] < 255 || hat[i] !== hat[(8 * 32 + 8) * 4] || hat[i + 1] !== hat[(8 * 32 + 8) * 4 + 1] || hat[i + 2] !== hat[(8 * 32 + 8) * 4 + 2]) solid = false;
    }
    if (solid) ctx.clearRect(32, 0, 32, 16);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, (slot % SLOTS) * 64, Math.floor(slot / SLOTS) * 64, gl.RGBA, gl.UNSIGNED_BYTE, c);
    this.slots.set(id, slot);
    return true;
  }

  draw(heads: HeadInstance[], cam: Camera) {
    const gl = this.gl;
    const cv = gl.canvas as HTMLCanvasElement;
    const w = Math.round(cam.W * cam.dpr);
    const h = Math.round(cam.H * cam.dpr);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const list = heads.filter((x) => this.slots.has(x.id));
    if (!list.length) return;
    const buf = new Float32Array(list.length * 9);
    list.forEach((x, i) => {
      const s = this.slots.get(x.id)!;
      buf.set([x.pos[0], x.pos[1], x.pos[2], x.scale, s % SLOTS, Math.floor(s / SLOTS), x.dim, x.yaw, x.pitch], i * 9);
    });
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(this.prog);
    gl.uniform4f(this.u.rot, Math.cos(cam.yaw), Math.sin(cam.yaw), Math.cos(cam.pitch), Math.sin(cam.pitch));
    gl.uniform4f(this.u.view, cam.dist, cam.fl, cam.W, cam.H);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(this.u.tex, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferData(gl.ARRAY_BUFFER, buf, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.verts, list.length);
    gl.bindVertexArray(null);
  }
}
