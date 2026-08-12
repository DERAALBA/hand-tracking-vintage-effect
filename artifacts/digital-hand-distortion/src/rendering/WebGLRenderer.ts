import type { EffectPreset } from '../effects/effectPresets';
import type { Point } from '../handTracking/landmarks';

const vertexSource = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = vec2((a_position.x + 1.0) * 0.5, 1.0 - (a_position.y + 1.0) * 0.5);
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const fragmentSource = `
precision mediump float;
uniform sampler2D u_video;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_alpha;
uniform float u_transition;
uniform float u_wave;
uniform float u_noise;
uniform float u_chroma;
uniform float u_tear;
uniform float u_radial;
uniform float u_pixel;
uniform float u_speed;
uniform float u_video_aspect;
uniform float u_view_aspect;
uniform vec4 u_p1;
uniform vec4 u_p2;
uniform vec4 u_p3;
uniform vec4 u_p4;
varying vec2 v_uv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
bool rayCross(vec2 a, vec2 b, vec2 p) {
  if ((a.y > p.y) == (b.y > p.y)) return false;
  return p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x;
}
bool inside(vec2 p) {
  bool crossed = rayCross(u_p4.xy, u_p1.xy, p);
  crossed = crossed != rayCross(u_p1.xy, u_p2.xy, p);
  crossed = crossed != rayCross(u_p2.xy, u_p3.xy, p);
  crossed = crossed != rayCross(u_p3.xy, u_p4.xy, p);
  return crossed;
}
void main() {
  if (!inside(v_uv)) discard;
  float t = u_time * u_speed;
  float n = hash(v_uv * 90.0 + floor(t * 7.0));
  float wave = sin(v_uv.y * 35.0 + t * 2.1) * u_wave + sin(v_uv.x * 18.0 - t * 1.3) * u_wave * .65;
  float tear = step(.82, hash(vec2(floor(v_uv.y * 42.0), floor(t * 2.0)))) * u_tear * sin(t * 18.0);
  vec2 centered = v_uv - .5;
  float radius = dot(centered, centered);
  vec2 uv = v_uv;
  if (u_view_aspect > u_video_aspect) uv.y = .5 + (v_uv.y - .5) * u_video_aspect / u_view_aspect;
  else uv.x = .5 + (v_uv.x - .5) * u_view_aspect / u_video_aspect;
  uv += vec2(wave + tear, sin(v_uv.x * 22.0 + t) * u_noise);
  uv += centered * radius * u_radial * (1.0 + sin(t) * .4);
  if (u_pixel > 0.0) uv = floor(uv / u_pixel) * u_pixel + u_pixel * .5;
  float split = u_chroma * (1.0 + u_transition * 2.0) * (0.55 + n);
  // The visible video is mirrored once with CSS. The WebGL layer is not
  // transformed, so mirror the raw camera texture once here to match it.
  vec2 cameraUv = vec2(1.0 - uv.x, uv.y);
  vec3 color;
  color.r = texture2D(u_video, vec2(cameraUv.x - split, cameraUv.y)).r;
  color.g = texture2D(u_video, cameraUv).g;
  color.b = texture2D(u_video, vec2(cameraUv.x + split, cameraUv.y)).b;
  color *= 1.0 + n * .05;
  float edge = smoothstep(.0, .018, min(min(abs(v_uv.x-u_p1.x), abs(v_uv.x-u_p3.x)), min(abs(v_uv.y-u_p1.y), abs(v_uv.y-u_p2.y))));
  gl_FragColor = vec4(color, u_alpha * (.88 + edge * .12));
}`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to create shader.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader compile failed.');
  return shader;
}

export class WebGLRenderer {
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private texture: WebGLTexture;
  private buffer: WebGLBuffer;
  private locations: Record<string, WebGLUniformLocation | null> = {};

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false });
    if (!gl) throw new Error('WebGL is unavailable.');
    this.gl = gl;
    const program = gl.createProgram();
    if (!program) throw new Error('Unable to create WebGL program.');
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Unable to link WebGL program.');
    this.program = program;
    this.texture = gl.createTexture()!;
    this.buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    for (const name of ['u_time', 'u_alpha', 'u_transition', 'u_wave', 'u_noise', 'u_chroma', 'u_tear', 'u_radial', 'u_pixel', 'u_speed', 'u_video_aspect', 'u_view_aspect', 'u_p1', 'u_p2', 'u_p3', 'u_p4']) this.locations[name] = gl.getUniformLocation(program, name);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.canvas.clientWidth * dpr);
    this.canvas.height = Math.floor(this.canvas.clientHeight * dpr);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  render(video: HTMLVideoElement, points: Point[], preset: EffectPreset, alpha: number, time: number, transition: number) {
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (points.length !== 4 || !video.videoWidth) return;
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const position = gl.getAttribLocation(this.program, 'a_position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    const set1 = (name: string, value: number) => gl.uniform1f(this.locations[name], value);
    set1('u_time', time / 1000); set1('u_alpha', alpha); set1('u_transition', transition);
    set1('u_wave', preset.wave); set1('u_noise', preset.noise); set1('u_chroma', preset.chroma); set1('u_tear', preset.tear); set1('u_radial', preset.radial); set1('u_pixel', preset.pixel); set1('u_speed', preset.speed);
    set1('u_video_aspect', video.videoWidth / video.videoHeight);
    set1('u_view_aspect', this.canvas.clientWidth / Math.max(this.canvas.clientHeight, 1));
    for (let i = 0; i < 4; i++) gl.uniform4f(this.locations[`u_p${i + 1}`], points[i].x, points[i].y, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}