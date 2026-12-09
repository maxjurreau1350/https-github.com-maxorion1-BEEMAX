import type { SpatialCursor } from "./protocol";

export interface HUDRenderer {
  initialize(): void;
  update(cursor: SpatialCursor): void;
  remove(id: string): void;
  resize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}

type RGB = readonly [number, number, number];
type Segment = readonly [number, number, number, number, number, number, number, number, number, number, number, number];

const vertexShader = `
  attribute vec3 aPosition;
  attribute vec3 aColor;
  uniform float uAngle;
  uniform float uAspect;
  uniform float uPoints;
  varying vec3 vColor;
  varying float vPoints;
  void main() {
    vColor = aColor;
    vPoints = uPoints;
    if (uPoints > 0.5) {
      gl_Position = vec4(aPosition, 1.0);
      gl_PointSize = 10.0;
      return;
    }
    float c = cos(uAngle);
    float s = sin(uAngle);
    vec3 p = vec3(c * aPosition.x + s * aPosition.z, aPosition.y, -s * aPosition.x + c * aPosition.z);
    float tilt = 0.2;
    p = vec3(p.x, cos(tilt) * p.y - sin(tilt) * p.z, sin(tilt) * p.y + cos(tilt) * p.z);
    float depth = 3.8 / (3.8 + p.z);
    gl_Position = vec4(p.x * depth / uAspect, p.y * depth, 0.0, 1.0);
    gl_PointSize = 1.0;
  }
`;

const fragmentShader = `
  precision mediump float;
  varying vec3 vColor;
  varying float vPoints;
  void main() {
    if (vPoints > 0.5) {
      vec2 point = gl_PointCoord - vec2(0.5);
      float radius = length(point);
      if (radius > 0.5) discard;
      float glow = 1.0 - smoothstep(0.12, 0.5, radius);
      gl_FragColor = vec4(mix(vColor, vec3(1.0), glow * 0.55), 0.96);
    } else {
      gl_FragColor = vec4(vColor, 0.86);
    }
  }
`;

function buildGeometry() {
  const segments: Segment[] = [];
  const add = (a: readonly number[], b: readonly number[], color: RGB) => {
    segments.push([a[0], a[1], a[2], ...color, b[0], b[1], b[2], ...color] as Segment);
  };
  const orbit = (rx: number, ry: number, z: number, rotation: number, color: RGB, steps = 96) => {
    for (let i = 0; i < steps; i++) {
      const a = i / steps * Math.PI * 2;
      const b = (i + 1) / steps * Math.PI * 2;
      const point = (angle: number) => {
        const x = Math.cos(angle) * rx;
        const y = Math.sin(angle) * ry;
        return [x * Math.cos(rotation) - y * Math.sin(rotation), x * Math.sin(rotation) + y * Math.cos(rotation), z];
      };
      add(point(a), point(b), color);
    }
  };

  const teal: RGB = [0.12, 0.93, 0.78];
  const blue: RGB = [0.22, 0.64, 1];
  const violet: RGB = [0.56, 0.49, 1];
  const core = [
    [-1, 1.618, 0], [1, 1.618, 0], [-1, -1.618, 0], [1, -1.618, 0],
    [0, -1, 1.618], [0, 1, 1.618], [0, -1, -1.618], [0, 1, -1.618],
    [1.618, 0, -1], [1.618, 0, 1], [-1.618, 0, -1], [-1.618, 0, 1],
  ].map(([x, y, z]) => {
    const length = Math.hypot(x, y, z);
    return [x / length * 0.72, y / length * 0.72, z / length * 0.72];
  });
  const edges = [[0,1],[0,5],[0,7],[0,10],[0,11],[1,5],[1,7],[1,8],[1,9],[2,4],[2,6],[2,10],[2,11],[3,4],[3,6],[3,8],[3,9],[4,5],[4,6],[4,9],[5,8],[5,6],[6,10],[7,8],[7,9],[7,10],[7,11],[8,9],[9,11],[10,11]];
  for (const [a, b] of edges) add(core[a], core[b], teal);

  orbit(1.02, 0.42, 0.03, -0.5, blue);
  orbit(1.34, 0.62, -0.04, 0.48, violet);
  orbit(1.68, 0.82, 0.02, -0.12, [0.12, 0.55, 0.54]);
  orbit(0.88, 0.88, -0.08, 0, [0.11, 0.39, 0.44], 72);
  for (let i = 0; i < 48; i++) {
    const angle = i / 48 * Math.PI * 2;
    const inner = 1.77;
    const outer = i % 4 === 0 ? 1.94 : 1.84;
    const color: RGB = i % 4 === 0 ? [1, 0.66, 0.28] : [0.12, 0.38, 0.43];
    add([Math.cos(angle) * inner, Math.sin(angle) * inner * 0.48, 0], [Math.cos(angle) * outer, Math.sin(angle) * outer * 0.48, 0], color);
  }
  add([-2.05, 0, 0], [2.05, 0, 0], [0.08, 0.28, 0.32]);
  add([0, -1.05, 0], [0, 1.05, 0], [0.08, 0.28, 0.32]);

  const positions: number[] = [];
  const colors: number[] = [];
  for (const segment of segments) {
    positions.push(segment[0], segment[1], segment[2], segment[6], segment[7], segment[8]);
    colors.push(segment[3], segment[4], segment[5], segment[9], segment[10], segment[11]);
  }
  return { positions: new Float32Array(positions), colors: new Float32Array(colors) };
}

const geometry = buildGeometry();

export class WebGLHUDRenderer implements HUDRenderer {
  private gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private geometryBuffer: WebGLBuffer | null = null;
  private colorBuffer: WebGLBuffer | null = null;
  private pointBuffer: WebGLBuffer | null = null;
  private pointColorBuffer: WebGLBuffer | null = null;
  private frame = 0;
  private startedAt = 0;
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private cursors = new Map<string, SpatialCursor>();
  private angleLocation: WebGLUniformLocation | null = null;
  private aspectLocation: WebGLUniformLocation | null = null;
  private pointsLocation: WebGLUniformLocation | null = null;
  private positionLocation = -1;
  private colorLocation = -1;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  initialize() {
    const gl = this.canvas.getContext("webgl2", { alpha: true, antialias: true }) ?? this.canvas.getContext("webgl", { alpha: true, antialias: true });
    if (!gl) throw new Error("WebGL is unavailable");
    this.gl = gl;
    const program = gl.createProgram();
    if (!program) throw new Error("Could not create WebGL program");
    const vertex = this.compile(gl.VERTEX_SHADER, vertexShader);
    const fragment = this.compile(gl.FRAGMENT_SHADER, fragmentShader);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const reason = gl.getProgramInfoLog(program) ?? "WebGL program link failed";
      gl.deleteProgram(program);
      throw new Error(reason);
    }
    this.program = program;
    this.positionLocation = gl.getAttribLocation(program, "aPosition");
    this.colorLocation = gl.getAttribLocation(program, "aColor");
    this.angleLocation = gl.getUniformLocation(program, "uAngle");
    this.aspectLocation = gl.getUniformLocation(program, "uAspect");
    this.pointsLocation = gl.getUniformLocation(program, "uPoints");
    this.geometryBuffer = gl.createBuffer();
    this.colorBuffer = gl.createBuffer();
    this.pointBuffer = gl.createBuffer();
    this.pointColorBuffer = gl.createBuffer();
    if (!this.geometryBuffer || !this.colorBuffer || !this.pointBuffer || !this.pointColorBuffer) throw new Error("Could not allocate WebGL buffers");
    gl.bindBuffer(gl.ARRAY_BUFFER, this.geometryBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.positions, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.colors, gl.STATIC_DRAW);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    this.startedAt = performance.now();
    this.resize(this.width, this.height, this.pixelRatio);
    this.draw();
  }

  private compile(type: number, source: string): WebGLShader {
    const gl = this.gl!;
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Could not create WebGL shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const reason = gl.getShaderInfoLog(shader) ?? "WebGL shader compilation failed";
      gl.deleteShader(shader);
      throw new Error(reason);
    }
    return shader;
  }

  update(cursor: SpatialCursor) { this.cursors.set(cursor.id, cursor); }
  remove(id: string) { this.cursors.delete(id); }

  resize(width: number, height: number, pixelRatio: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.pixelRatio = Math.min(2, Math.max(1, pixelRatio));
    this.canvas.width = Math.round(this.width * this.pixelRatio);
    this.canvas.height = Math.round(this.height * this.pixelRatio);
    this.gl?.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  private draw = () => {
    const gl = this.gl;
    if (!gl || !this.program || gl.isContextLost()) return;
    gl.clearColor(0.012, 0.025, 0.04, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.enableVertexAttribArray(this.positionLocation);
    gl.enableVertexAttribArray(this.colorLocation);
    gl.uniform1f(this.aspectLocation, this.canvas.width / Math.max(1, this.canvas.height));
    gl.uniform1f(this.angleLocation, (performance.now() - this.startedAt) * 0.00016);
    gl.uniform1f(this.pointsLocation, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.geometryBuffer);
    gl.vertexAttribPointer(this.positionLocation, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuffer);
    gl.vertexAttribPointer(this.colorLocation, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.LINES, 0, geometry.positions.length / 3);

    if (this.cursors.size && this.pointBuffer && this.pointColorBuffer) {
      const positions = new Float32Array(this.cursors.size * 3);
      const colors = new Float32Array(this.cursors.size * 3);
      let i = 0;
      for (const cursor of this.cursors.values()) {
        positions[i] = cursor.x * 2 - 1;
        positions[i + 1] = 1 - cursor.y * 2;
        positions[i + 2] = 0;
        const active = cursor.mode.toLowerCase().includes("active");
        colors[i] = active ? 0.25 : 1;
        colors[i + 1] = active ? 1 : 0.66;
        colors[i + 2] = active ? 0.78 : 0.28;
        i += 3;
      }
      gl.uniform1f(this.pointsLocation, 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
      gl.vertexAttribPointer(this.positionLocation, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointColorBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, colors, gl.DYNAMIC_DRAW);
      gl.vertexAttribPointer(this.colorLocation, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, positions.length / 3);
    }
    this.frame = requestAnimationFrame(this.draw);
  };

  dispose() {
    cancelAnimationFrame(this.frame);
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      if (this.geometryBuffer) gl.deleteBuffer(this.geometryBuffer);
      if (this.colorBuffer) gl.deleteBuffer(this.colorBuffer);
      if (this.pointBuffer) gl.deleteBuffer(this.pointBuffer);
      if (this.pointColorBuffer) gl.deleteBuffer(this.pointColorBuffer);
      if (this.program) gl.deleteProgram(this.program);
    }
    this.geometryBuffer = this.colorBuffer = this.pointBuffer = this.pointColorBuffer = null;
    this.program = null;
    this.gl = null;
    this.cursors.clear();
  }
}

export class Canvas2DHUDRenderer implements HUDRenderer {
  private ctx: CanvasRenderingContext2D | null = null;
  private frame = 0;
  private startedAt = 0;
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private cursors = new Map<string, SpatialCursor>();
  constructor(private readonly canvas: HTMLCanvasElement) {}

  initialize() {
    this.ctx = this.canvas.getContext("2d");
    if (!this.ctx) throw new Error("2D canvas is unavailable");
    this.startedAt = performance.now();
    this.draw();
  }
  update(cursor: SpatialCursor) { this.cursors.set(cursor.id, cursor); }
  remove(id: string) { this.cursors.delete(id); }
  resize(width: number, height: number, pixelRatio: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.pixelRatio = Math.min(2, Math.max(1, pixelRatio));
    this.canvas.width = Math.round(this.width * this.pixelRatio);
    this.canvas.height = Math.round(this.height * this.pixelRatio);
  }

  private draw = () => {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.width;
    const h = this.height;
    const elapsed = (performance.now() - this.startedAt) / 1000;
    ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    const background = ctx.createLinearGradient(0, 0, w, h);
    background.addColorStop(0, "#07121f");
    background.addColorStop(0.52, "#03080f");
    background.addColorStop(1, "#08131d");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.47;
    const scale = Math.min(w, h) * 0.22;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, scale * 2.2);
    glow.addColorStop(0, "rgba(18,194,170,.16)");
    glow.addColorStop(0.48, "rgba(24,91,135,.08)");
    glow.addColorStop(1, "rgba(3,8,15,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 72; i++) {
      const x = ((i * 197 + 31) % 997) / 997 * w;
      const y = ((i * 389 + 17) % 991) / 991 * h;
      const alpha = 0.16 + (Math.sin(elapsed * 0.7 + i) + 1) * 0.13;
      ctx.fillStyle = `rgba(150,210,230,${alpha})`;
      ctx.fillRect(x, y, i % 9 === 0 ? 2 : 1, i % 9 === 0 ? 2 : 1);
    }

    ctx.save();
    ctx.translate(cx, cy + scale * 0.78);
    ctx.strokeStyle = "rgba(53,166,178,.11)";
    ctx.lineWidth = 1;
    for (let i = -8; i <= 8; i++) {
      const x = i * scale * 0.22;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x * 2.8, scale * 1.35); ctx.stroke();
    }
    for (let i = 1; i <= 9; i++) {
      const y = i * i * scale * 0.018;
      ctx.beginPath(); ctx.moveTo(-scale * (0.6 + i * 0.12), y); ctx.lineTo(scale * (0.6 + i * 0.12), y); ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(elapsed * 0.08);
    const ringColors = ["rgba(53,193,231,.7)", "rgba(135,117,255,.58)", "rgba(38,204,170,.55)"];
    for (let ring = 0; ring < 3; ring++) {
      ctx.save();
      ctx.rotate(ring * Math.PI / 3 - 0.35);
      ctx.scale(1, 0.36 + ring * 0.1);
      ctx.beginPath(); ctx.arc(0, 0, scale * (0.9 + ring * 0.22), 0, Math.PI * 2);
      ctx.strokeStyle = ringColors[ring]; ctx.lineWidth = 1.2; ctx.shadowColor = ringColors[ring]; ctx.shadowBlur = 12; ctx.stroke();
      ctx.restore();
    }
    const coreGlow = ctx.createRadialGradient(-scale * 0.15, -scale * 0.2, scale * 0.04, 0, 0, scale * 0.62);
    coreGlow.addColorStop(0, "rgba(105,242,220,.38)");
    coreGlow.addColorStop(0.55, "rgba(24,121,145,.22)");
    coreGlow.addColorStop(1, "rgba(12,42,67,.04)");
    ctx.fillStyle = coreGlow; ctx.beginPath(); ctx.arc(0, 0, scale * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(154,242,233,.66)"; ctx.lineWidth = 1;
    for (let i = 0; i < 12; i++) {
      const angle = i * Math.PI / 6;
      ctx.beginPath(); ctx.moveTo(Math.cos(angle) * scale * 0.16, Math.sin(angle) * scale * 0.16);
      ctx.lineTo(Math.cos(angle + 0.7) * scale * 0.55, Math.sin(angle + 0.7) * scale * 0.55); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0, 0, scale * 0.23, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, scale * 0.47, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const angle = elapsed * 0.15 + i * Math.PI / 4;
      const radius = scale * (1.08 + (i % 3) * 0.22);
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius * 0.42;
      ctx.beginPath(); ctx.arc(x, y, i % 3 === 0 ? 3.5 : 2, 0, Math.PI * 2);
      ctx.fillStyle = i % 3 === 0 ? "#ffbd72" : "#8ce9e0";
      ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12; ctx.fill(); ctx.shadowBlur = 0;
    }
    ctx.restore();

    ctx.font = "10px 'Courier New', monospace";
    ctx.fillStyle = "rgba(135,188,198,.72)";
    ctx.fillText("SPATIAL FIELD // LIVE", 24, h - 30);
    ctx.fillText(`${w} × ${h} · ${this.cursors.size} PEER${this.cursors.size === 1 ? "" : "S"}`, 24, h - 14);
    for (const [id, cursor] of this.cursors) {
      const x = cursor.x * w;
      const y = cursor.y * h;
      const active = cursor.mode.toLowerCase().includes("active");
      ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.strokeStyle = active ? "rgba(38,235,193,.8)" : "rgba(255,184,104,.8)"; ctx.lineWidth = 1; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fillStyle = active ? "#5fffe0" : "#ffc078"; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12; ctx.fill(); ctx.shadowBlur = 0;
      ctx.font = "11px 'Courier New', monospace"; ctx.fillText(id.slice(0, 12), x + 17, y + 4);
    }
    this.frame = requestAnimationFrame(this.draw);
  };

  dispose() { cancelAnimationFrame(this.frame); this.cursors.clear(); this.ctx = null; }
}
