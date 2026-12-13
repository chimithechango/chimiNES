(() => {
'use strict';
const $ = id => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const NES_W = 256, NES_H = 240, NES_FPS = 60.0988;
const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
let view = 'library';

/* ------------------------------------------------------------------
   Preferences (localStorage, always wrapped: storage can be blocked)
   ------------------------------------------------------------------ */
const pref = {
  get(k, d) { try { const v = localStorage.getItem('chimiNES_' + k); return v === null ? d : v; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('chimiNES_' + k, String(v)); } catch (_) {} },
  json(k, d) { try { const v = JSON.parse(localStorage.getItem('chimiNES_' + k) || 'null'); return v == null ? d : v; } catch (_) { return d; } },
  setJson(k, v) { try { localStorage.setItem('chimiNES_' + k, JSON.stringify(v)); } catch (_) {} },
  bool(k, d) { const v = this.get(k, null); return v === null ? d : v === '1'; }
};

/* ------------------------------------------------------------------
   Menu sound effects (synthesized live with Web Audio; no files)
   ------------------------------------------------------------------ */
const sfx = (() => {
  let ctx = null, master = null, noiseBuf = null;
  const cfg = {
    on: pref.bool('uiSounds', true),
    style: pref.get('uiSoundStyle', '8bit') === 'soft' ? 'soft' : '8bit',
    vol: clamp(Number(pref.get('uiVolume', 55)) || 0, 0, 100)
  };
  // [frequency Hz, start offset s, duration s, options]
  const P = {
    hover:     [[1568, 0, .022, { g: .07 }]],
    move:      [[1175, 0, .03, { g: .14 }]],
    tick:      [[1400, 0, .018, { g: .08 }]],
    click:     [[988, 0, .045]],
    tab:       [[784, 0, .035], [1175, .03, .05]],
    nav:       [[659, 0, .04], [988, .035, .07]],
    select:    [[784, 0, .045], [1319, .045, .09]],
    back:      [[988, 0, .045], [659, .045, .09]],
    open:      [[523, 0, .045], [784, .04, .045], [1047, .08, .1]],
    close:     [[1047, 0, .04], [784, .04, .04], [523, .08, .09]],
    toggleOn:  [[740, 0, .04], [1109, .035, .08]],
    toggleOff: [[1109, 0, .04], [740, .035, .08]],
    success:   [[1319, 0, .07], [1760, .075, .16]],
    error:     [[220, 0, .11, { slide: .85 }], [165, .1, .2, { slide: .8 }]],
    remove:    [[392, 0, .07], [196, .06, .16, { slide: .6 }], ['noise', 0, .08, { g: .12 }]],
    launch:    [[523, 0, .06], [659, .06, .06], [784, .12, .06], [1047, .18, .07], [1568, .25, .25]],
    pause:     [[988, 0, .06], [1319, .08, .06], [988, .16, .06], [1319, .24, .1]],
    resume:    [[659, 0, .05], [988, .05, .1]],
    trophy:    [[784, 0, .07], [988, .07, .07], [1175, .14, .07], [1568, .21, .09], [1319, .32, .07], [1568, .4, .3]]
  };
  const STATUS = new Set(['success', 'error']);
  let last = {}, quietUntil = 0;
  function ensure(create) {
    if (!ctx) {
      if (!create) return null;
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      try { ctx = new AC({ latencyHint: 'interactive' }); } catch (_) { return null; }
      master = ctx.createGain(); master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * .2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') { if (!create) return null; ctx.resume().catch(() => {}); }
    master.gain.value = Math.pow(cfg.vol / 100, 2) * .9;
    return ctx;
  }
  function voice(f, t0, dur, o = {}) {
    const g = ctx.createGain(), soft = cfg.style === 'soft';
    const peak = (o.g != null ? o.g : .22) * (soft ? 1.15 : (f === 'noise' || f < 400 ? .9 : .42));
    const len = soft ? dur * 1.7 + .02 : dur;
    g.gain.setValueAtTime(.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (soft ? .012 : .003));
    g.gain.exponentialRampToValueAtTime(.0001, t0 + len);
    let src;
    if (f === 'noise') {
      src = ctx.createBufferSource(); src.buffer = noiseBuf;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = soft ? 900 : 1800;
      src.connect(lp); lp.connect(g);
    } else {
      src = ctx.createOscillator();
      src.type = soft ? 'sine' : (f < 400 ? 'triangle' : 'square');
      src.frequency.setValueAtTime(f, t0);
      if (o.slide) src.frequency.exponentialRampToValueAtTime(f * o.slide, t0 + len);
      src.connect(g);
    }
    g.connect(master);
    src.start(t0); src.stop(t0 + len + .03);
  }
  function play(name, { pitch = 1, gesture = true } = {}) {
    if (!cfg.on || document.hidden || !P[name]) return;
    const now = performance.now();
    if (now - (last[name] || 0) < (name === 'hover' || name === 'tick' ? 45 : 30)) return;
    if (STATUS.has(name) && now < quietUntil) return;
    if (!ensure(gesture)) return;
    last[name] = now;
    if (name === 'launch') quietUntil = now + 900;
    const t = ctx.currentTime + .004;
    for (const [f, dt, dur, o] of P[name]) voice(f === 'noise' ? f : f * pitch, t + dt, dur, o);
  }
  return {
    play, cfg,
    set(k, v) { cfg[k] = v; pref.set(k === 'on' ? 'uiSounds' : k === 'style' ? 'uiSoundStyle' : 'uiVolume', k === 'on' ? (v ? '1' : '0') : v); if (ctx) ensure(false); },
    get ready() { return !!ctx && ctx.state === 'running'; }
  };
})();

/* ------------------------------------------------------------------
   Toasts
   ------------------------------------------------------------------ */
const toastBox = $('toasts');
const toastKeys = new Map();
function toast(msg, type = 'info', key = null, ms = 2600) {
  if (type === 'error') sfx.play('error', { gesture: false });
  else if (type === 'ok' && key !== 'load') sfx.play('success', { gesture: false });
  if (key && toastKeys.has(key)) { const old = toastKeys.get(key); old.el.textContent = msg; clearTimeout(old.t); old.t = setTimeout(() => hideToast(old.el, key), ms); return; }
  const el = document.createElement('div');
  el.className = 'toast ' + type; el.textContent = msg; toastBox.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  const t = setTimeout(() => hideToast(el, key), type === 'error' ? Math.max(ms, 4500) : ms);
  if (key) toastKeys.set(key, { el, t });
  while (toastBox.children.length > 3) toastBox.firstElementChild.remove();
}
function hideToast(el, key) { el.classList.remove('show'); if (key) toastKeys.delete(key); setTimeout(() => el.remove(), 250); }
const errMsg = e => (e && e.message) || String(e);

/* ------------------------------------------------------------------
   Display settings
   ------------------------------------------------------------------ */
const PRESETS = {
  clean:  { scan: 0,   curve: 0,   mask: 0,   bloom: 0,   vignette: 0,   aberr: 0 },
  soft:   { scan: .35, curve: .25, mask: .15, bloom: .3,  vignette: .3,  aberr: .1 },
  crt:    { scan: .6,  curve: .5,  mask: .35, bloom: .45, vignette: .45, aberr: .25 },
  arcade: { scan: .8,  curve: .8,  mask: .55, bloom: .7,  vignette: .6,  aberr: .45 }
};
const FX = [['scan', 'Scanlines'], ['curve', 'Curvature'], ['mask', 'Phosphor mask'], ['bloom', 'Bloom'], ['vignette', 'Vignette'], ['aberr', 'Color fringing']];
const ADJUST = [['bright', 'Brightness', .5, 1.5], ['sat', 'Saturation', 0, 2]];
const COLOR_MODES = ['normal', 'protanopia', 'deuteranopia', 'tritanopia', 'monochrome', 'sepia', 'highcontrast', 'invert', 'handheld'];
const ANIM = [['aFlicker', 'Flicker'], ['aRoll', 'Rolling band'], ['aNoise', 'Signal noise'], ['aJitter', 'Signal wobble']];
const DEFAULT_DISPLAY = { preset: 'soft', ...PRESETS.soft, animate: false, aFlicker: .35, aRoll: .4, aNoise: .25, aJitter: .15, bright: 1, sat: 1, filter: 'sharp', color: 'normal', scale: 'fit', aspect: 'square', ambient: true, fps: false };

function loadDisplay() {
  const saved = pref.json('display', null);
  const d = { ...DEFAULT_DISPLAY };
  if (saved && typeof saved === 'object') Object.assign(d, saved);
  else {
    // Migrate settings from the previous interface.
    if (pref.get('crt', '0') === '1') Object.assign(d, { preset: 'crt' }, PRESETS.crt);
    if (pref.get('filter', '') === 'smooth') d.filter = 'smooth';
    const oldColor = pref.get('colorRendering', 'normal'); if (COLOR_MODES.includes(oldColor)) d.color = oldColor;
    if (pref.get('fps', '0') === '1') d.fps = true;
  }
  for (const [k] of FX) d[k] = clamp(Number(d[k]) || 0, 0, 1);
  d.bright = clamp(Number(d.bright) || 1, .5, 1.5);
  d.animate = !!d.animate;
  for (const [k] of ANIM) d[k] = clamp(Number.isFinite(Number(d[k])) ? Number(d[k]) : DEFAULT_DISPLAY[k], 0, 1);
  d.sat = clamp(Number.isFinite(Number(d.sat)) ? Number(d.sat) : 1, 0, 2);
  if (!COLOR_MODES.includes(d.color)) d.color = 'normal';
  if (!['fit', '1', '2', '3', '4', '5', '6'].includes(String(d.scale))) d.scale = 'fit';
  d.scale = String(d.scale);
  if (d.aspect !== 'tv') d.aspect = 'square';
  if (d.filter !== 'smooth') d.filter = 'sharp';
  if (!(d.preset in PRESETS) && d.preset !== 'custom') d.preset = 'custom';
  return d;
}
const display = loadDisplay();
const saveDisplay = () => pref.setJson('display', display);

/* ------------------------------------------------------------------
   Renderers: WebGPU (primary) and Canvas 2D (fallback)
   ------------------------------------------------------------------ */
const WGSL = /* wgsl */`
struct Params {
  out_size: vec2f, src_size: vec2f,
  time: f32, color_mode: f32, scan: f32, curve: f32,
  mask: f32, bloom: f32, vignette: f32, smooth_on: f32,
  bright: f32, sat: f32, idle: f32, aberr: f32,
  a_flicker: f32, a_roll: f32, a_noise: f32, a_jitter: f32,
};
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
const LUMA = vec3f(0.299, 0.587, 0.114);

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var xy = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(xy[i], 0.0, 1.0);
  o.uv = vec2f((xy[i].x + 1.0) * 0.5, (1.0 - xy[i].y) * 0.5);
  return o;
}

// Sharp-bilinear: crisp integer-scaled pixels with anti-aliased edges at non-integer sizes.
fn fetch(uv: vec2f) -> vec3f {
  if (P.smooth_on > 0.5) { return textureSampleLevel(tex, samp, uv, 0.0).rgb; }
  let texel = uv * P.src_size;
  let scale = max(floor(P.out_size / P.src_size), vec2f(1.0));
  let base = floor(texel);
  let cd = texel - base - 0.5;
  let region = 0.5 - 0.5 / scale;
  let f = (cd - clamp(cd, -region, region)) * scale + 0.5;
  return textureSampleLevel(tex, samp, (base + f) / P.src_size, 0.0).rgb;
}

fn glow(uv: vec2f) -> vec3f {
  let px = 1.0 / P.src_size;
  var acc = vec3f(0.0);
  for (var k = 0; k < 12; k++) {
    let a = f32(k) * 0.5235988;
    let r = select(1.7, 3.4, (k % 2) == 1);
    let c = textureSampleLevel(tex, samp, uv + vec2f(cos(a), sin(a)) * r * px, 0.0).rgb;
    acc += c * c;
  }
  return acc / 12.0;
}

fn hash(q: vec2f) -> f32 { return fract(sin(dot(q, vec2f(127.1, 311.7))) * 43758.5453); }

fn color_mode(c: vec3f, m: i32) -> vec3f {
  switch m {
    case 1: { return vec3f(dot(c, vec3f(0.567, 0.433, 0.0)), dot(c, vec3f(0.558, 0.442, 0.0)), dot(c, vec3f(0.0, 0.242, 0.758))); }
    case 2: { return vec3f(dot(c, vec3f(0.625, 0.375, 0.0)), dot(c, vec3f(0.7, 0.3, 0.0)), dot(c, vec3f(0.0, 0.3, 0.7))); }
    case 3: { return vec3f(dot(c, vec3f(0.95, 0.05, 0.0)), dot(c, vec3f(0.0, 0.433, 0.567)), dot(c, vec3f(0.0, 0.475, 0.525))); }
    case 4: { return vec3f(dot(c, LUMA)); }
    case 5: { return vec3f(dot(c, vec3f(0.393, 0.769, 0.189)), dot(c, vec3f(0.349, 0.686, 0.168)), dot(c, vec3f(0.272, 0.534, 0.131))) * 0.92; }
    case 6: { return clamp((c - 0.5) * 1.7 + 0.5, vec3f(0.0), vec3f(1.0)); }
    case 7: { let n = 1.0 - c; return clamp(vec3f(2.0 * dot(n, LUMA)) - n, vec3f(0.0), vec3f(1.0)); }
    case 8: {
      let q = clamp(floor(dot(c, LUMA) * 3.999), 0.0, 3.0);
      if (q < 0.5) { return vec3f(0.06, 0.16, 0.08); }
      if (q < 1.5) { return vec3f(0.19, 0.38, 0.19); }
      if (q < 2.5) { return vec3f(0.55, 0.67, 0.06); }
      return vec3f(0.66, 0.78, 0.12);
    }
    default: { return c; }
  }
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let ratio = P.out_size / P.src_size;
  // Barrel distortion.
  let k = P.curve * 0.24;
  var c = in.uv * 2.0 - 1.0;
  c = c * (1.0 + vec2f(c.y * c.y, c.x * c.x) * k);
  let uv = c * 0.5 + 0.5;
  let edgePx = select(1.0, 2.5, k > 0.0) / P.out_size;
  let e = smoothstep(vec2f(0.0), edgePx, uv) * smoothstep(vec2f(0.0), edgePx, 1.0 - uv);
  let inside = e.x * e.y;
  var suv = clamp(uv, vec2f(0.0), vec2f(1.0));
  // Animated: per-scanline signal wobble.
  if (P.a_jitter > 0.0) {
    let line = floor(suv.y * P.src_size.y);
    let w = sin(line * 0.73 + P.time * 41.0) * 0.6 + sin(line * 0.11 - P.time * 13.0) * 0.4;
    suv.x = clamp(suv.x + w * P.a_jitter * 0.7 / P.src_size.x, 0.0, 1.0);
  }

  let shift = (suv - 0.5) * P.aberr * 0.009;
  var col = vec3f(fetch(suv + shift).r, fetch(suv).g, fetch(suv - shift).b);
  if (P.bloom > 0.001) { col += glow(suv) * P.bloom * 0.8; }

  if (P.idle > 0.5) {
    let cell = floor(in.pos.xy / max(2.0, floor(ratio.y * 0.8)));
    let n = hash(cell + vec2f(fract(P.time * 0.731) * 91.0, fract(P.time * 0.373) * 57.0));
    let roll = 0.6 + 0.4 * smoothstep(0.0, 0.08, abs(fract(suv.y - P.time * 0.15) - 0.5));
    col = vec3f(0.025 + n * 0.12 * roll);
  }

  col = color_mode(col, i32(P.color_mode + 0.5));
  col = mix(vec3f(dot(col, LUMA)), col, P.sat) * P.bright;

  // Scanlines: fade out when there are too few output pixels per line (avoids moiré).
  let s = P.scan * clamp(ratio.y - 1.6, 0.0, 1.0);
  let d = fract(suv.y * P.src_size.y) - 0.5;
  let lum = clamp(dot(col, LUMA), 0.0, 1.0);
  col *= (1.0 - s * (4.0 * d * d) * (1.0 - 0.5 * lum)) * (1.0 + s * 0.24);

  // Aperture-grille phosphor mask.
  let mk = P.mask * clamp(ratio.x - 1.8, 0.0, 1.0);
  let sub = u32(in.pos.x) % 3u;
  var m = vec3f(1.0 - mk * 0.55);
  if (sub == 0u) { m.r = 1.0; } else if (sub == 1u) { m.g = 1.0; } else { m.b = 1.0; }
  col *= m * (1.0 + mk * 0.3);

  let v = suv * (1.0 - suv);
  col *= mix(1.0, pow(clamp(v.x * v.y * 18.0, 0.0, 1.0), 0.3), P.vignette);

  // Animated: rolling refresh band, frame flicker and signal noise.
  if (P.a_roll > 0.0) {
    let band = fract(suv.y * 0.6 - P.time * 0.11);
    let glow = smoothstep(0.0, 0.05, band) * (1.0 - smoothstep(0.05, 0.2, band));
    col *= (1.0 + glow * P.a_roll * 0.22) * (1.0 - P.a_roll * 0.05 * smoothstep(0.2, 0.7, band));
  }
  if (P.a_flicker > 0.0) { col *= 1.0 - P.a_flicker * 0.08 * hash(vec2f(floor(P.time * 60.0), 7.0)); }
  if (P.a_noise > 0.0) {
    let g = hash(floor(in.pos.xy) * 0.731 + vec2f(fract(P.time * 1.37) * 413.0, fract(P.time * 0.71) * 191.0)) - 0.5;
    col += vec3f(g * P.a_noise * 0.14);
  }

  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)) * inside, 1.0);
}`;

async function createGPURenderer(canvas) {
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter found');
  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  if (!context) { device.destroy(); throw new Error('Could not create a WebGPU canvas context'); }
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });
  device.pushErrorScope('validation');
  const module = device.createShaderModule({ code: WGSL });
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' }
  });
  const texture = device.createTexture({ size: [NES_W, NES_H], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const ubuf = device.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: ubuf } }, { binding: 1, resource: texture.createView() }, { binding: 2, resource: sampler }]
  });
  const err = await device.popErrorScope();
  if (err) { device.destroy(); throw new Error('WebGPU setup failed: ' + err.message); }
  device.addEventListener('uncapturederror', e => console.warn('WebGPU error:', e.error && e.error.message));
  const u = new Float32Array(20);
  return {
    kind: 'webgpu', device, hiDPI: true, supportsAll: true,
    label: 'WebGPU' + (adapter.info && adapter.info.vendor ? ' · ' + adapter.info.vendor : ''),
    upload(px) { device.queue.writeTexture({ texture }, px, { bytesPerRow: NES_W * 4, rowsPerImage: NES_H }, { width: NES_W, height: NES_H }); },
    draw(o) {
      if (!canvas.width || !canvas.height) return;
      u[0] = canvas.width; u[1] = canvas.height; u[2] = NES_W; u[3] = NES_H;
      u[4] = o.time; u[5] = COLOR_MODES.indexOf(o.color); u[6] = o.scan; u[7] = o.curve;
      u[8] = o.mask; u[9] = o.bloom; u[10] = o.vignette; u[11] = o.filter === 'smooth' ? 1 : 0;
      u[12] = o.bright; u[13] = o.sat; u[14] = o.idle ? 1 : 0; u[15] = o.aberr;
      const an = o.animate && !o.idle;
      u[16] = an ? o.aFlicker : 0; u[17] = an ? o.aRoll : 0; u[18] = an ? o.aNoise : 0; u[19] = an ? o.aJitter : 0;
      device.queue.writeBuffer(ubuf, 0, u);
      const enc = device.createCommandEncoder();
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
      pass.setPipeline(pipeline); pass.setBindGroup(0, bindGroup); pass.draw(3); pass.end();
      device.queue.submit([enc.finish()]);
    },
    destroy() { try { device.destroy(); } catch (_) {} }
  };
}

function createCanvasRenderer(canvas) {
  canvas.width = NES_W; canvas.height = NES_H;
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  if (!ctx) throw new Error('Canvas 2D is unavailable');
  const img = ctx.createImageData(NES_W, NES_H);
  const out = new Uint32Array(img.data.buffer);
  let mode = 'normal';
  const MATRICES = {
    protanopia: [.567, .433, 0, .558, .442, 0, 0, .242, .758],
    deuteranopia: [.625, .375, 0, .7, .3, 0, 0, .3, .7],
    tritanopia: [.95, .05, 0, 0, .433, .567, 0, .475, .525]
  };
  const GREEN = [0xff143d0f, 0xff306130, 0xff0fab8c, 0xff1fc7a8];
  const CSS = { normal: '', monochrome: 'grayscale(1)', sepia: 'sepia(1) saturate(.8)', highcontrast: 'contrast(1.7)', invert: 'invert(1) hue-rotate(180deg)' };
  let lastKey = '';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, NES_W, NES_H);
  return {
    kind: 'canvas2d', hiDPI: false, supportsAll: false, label: 'Canvas 2D',
    upload(px) {
      const m = MATRICES[mode];
      if (m) {
        for (let i = 0; i < px.length; i++) {
          const p = px[i], r = p & 255, g = (p >>> 8) & 255, b = (p >>> 16) & 255;
          out[i] = 0xff000000 | (clamp(m[6] * r + m[7] * g + m[8] * b, 0, 255) << 16) | (clamp(m[3] * r + m[4] * g + m[5] * b, 0, 255) << 8) | clamp(m[0] * r + m[1] * g + m[2] * b, 0, 255);
        }
      } else if (mode === 'handheld') {
        for (let i = 0; i < px.length; i++) {
          const p = px[i], l = (.299 * (p & 255) + .587 * ((p >>> 8) & 255) + .114 * ((p >>> 16) & 255)) / 256;
          out[i] = GREEN[Math.min(3, (l * 4) | 0)];
        }
      } else out.set(px);
      ctx.putImageData(img, 0, 0);
    },
    draw(o) {
      mode = o.color;
      const key = [o.color, o.filter, o.scan, o.vignette, o.bright, o.sat, o.animate, o.aFlicker, o.aRoll].join();
      if (key === lastKey) return; lastKey = key;
      canvas.style.imageRendering = o.filter === 'smooth' ? 'auto' : 'pixelated';
      canvas.style.filter = [CSS[o.color] || '', o.bright !== 1 ? `brightness(${o.bright})` : '', o.sat !== 1 ? `saturate(${o.sat})` : ''].join(' ').trim() || 'none';
      stage.style.setProperty('--fx-scan', (o.scan * .55).toFixed(3));
      stage.style.setProperty('--fx-vig', (o.vignette * .85).toFixed(3));
      stage.classList.toggle('fx-anim', !!o.animate);
      stage.style.setProperty('--fx-roll', (o.aRoll * .09).toFixed(3));
      stage.style.setProperty('--fx-flick', (o.aFlicker * .06).toFixed(3));
    },
    destroy() {}
  };
}

const stage = $('stage'), player = $('player');
let canvas = $('screen');
let renderer = null;
let needsDraw = true;
const frame = new Uint32Array(NES_W * NES_H);
frame.fill(0xff000000);

function replaceCanvas() {
  const fresh = canvas.cloneNode(false);
  canvas.replaceWith(fresh); canvas = fresh;
  attachCanvasEvents();
}
async function initRenderer(allowGPU = true) {
  if (renderer) { renderer.destroy(); renderer = null; }
  if (allowGPU) {
    try {
      const r = await createGPURenderer(canvas);
      r.device.lost.then(info => {
        if (info.reason === 'destroyed') return;
        console.warn('WebGPU device lost:', info.message);
        toast('Graphics device was reset — restoring display…', 'info');
        replaceCanvas(); initRenderer(true);
      });
      renderer = r;
    } catch (e) {
      console.info('WebGPU unavailable, using Canvas 2D:', errMsg(e));
      replaceCanvas();
    }
  }
  if (!renderer) renderer = createCanvasRenderer(canvas);
  stage.classList.toggle('cpu-fx', !renderer.supportsAll);
  $('aboutRenderer').textContent = renderer.label;
  renderer.upload(frame);
  syncFxAvailability();
  layoutScreen();
  needsDraw = true;
}

/* ------------------------------------------------------------------
   Screen layout / sizing
   ------------------------------------------------------------------ */
const isFullscreen = () => (document.fullscreenElement || document.webkitFullscreenElement) === stage;
function layoutScreen() {
  if (!isFullscreen() && !player.clientWidth) return;
  const par = display.aspect === 'tv' ? 8 / 7 : 1;
  const aspect = (NES_W * par) / NES_H;
  let w, h;
  if (isFullscreen()) {
    const vw = window.innerWidth, vh = window.innerHeight;
    w = Math.min(vw, vh * aspect);
    h = w / aspect;
    canvas.style.width = Math.floor(w) + 'px'; canvas.style.height = Math.floor(h) + 'px';
  } else {
    const colW = player.clientWidth;
    const top = stage.getBoundingClientRect().top + window.scrollY;
    const dockH = 96;
    const availH = Math.max(220, window.innerHeight - Math.min(top, 120) - dockH - 24);
    w = Math.min(colW, availH * aspect);
    if (display.scale !== 'fit') w = Math.min(colW, NES_W * par * Number(display.scale));
    w = Math.max(160, Math.floor(w));
    h = Math.round(w / aspect);
    stage.style.setProperty('--stage-w', w + 'px');
    document.documentElement.style.setProperty('--stage-w', w + 'px');
    stage.style.aspectRatio = `${w} / ${h}`;
    canvas.style.width = '100%'; canvas.style.height = '100%';
  }
  if (renderer && renderer.hiDPI) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const bw = Math.max(1, Math.round(w * dpr)), bh = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  }
  needsDraw = true;
}
new ResizeObserver(() => layoutScreen()).observe(player);
window.addEventListener('resize', layoutScreen);

/* ------------------------------------------------------------------
   Audio (Web Audio ring buffer with a latency cap)
   ------------------------------------------------------------------ */
const soundToggle = $('sound'), volumeInput = $('volume');
let audioCtx = null, audioNode = null, audioGain = null;
const AUDIO_SIZE = 16384, AUDIO_MASK = AUDIO_SIZE - 1;
const audioL = new Float32Array(AUDIO_SIZE), audioR = new Float32Array(AUDIO_SIZE);
let aRead = 0, aWrite = 0, aCount = 0, aLastL = 0, aLastR = 0, aMax = 6000;
soundToggle.checked = pref.bool('sound', true);
volumeInput.value = clamp(Number(pref.get('volume', 80)) || 0, 0, 100);
const clearAudio = () => { aRead = aWrite = aCount = 0; };
function setupAudio() {
  if (audioCtx) return audioCtx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    audioCtx = new AC({ latencyHint: 'interactive' });
    aMax = Math.min(AUDIO_SIZE - 1, Math.round(audioCtx.sampleRate * 0.06));
    audioNode = audioCtx.createScriptProcessor(1024, 0, 2);
    audioGain = audioCtx.createGain();
    applyVolume();
    audioNode.onaudioprocess = e => {
      const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1);
      if (!soundToggle.checked || paused) { L.fill(0); R.fill(0); clearAudio(); aLastL = aLastR = 0; return; }
      for (let i = 0; i < L.length; i++) {
        if (aCount > 0) { aLastL = audioL[aRead]; aLastR = audioR[aRead]; aRead = (aRead + 1) & AUDIO_MASK; aCount--; }
        else { aLastL *= 0.995; aLastR *= 0.995; }
        L[i] = aLastL; R[i] = aLastR;
      }
    };
    audioNode.connect(audioGain); audioGain.connect(audioCtx.destination);
  } catch (e) {
    try { audioNode && audioNode.disconnect(); audioCtx && audioCtx.close(); } catch (_) {}
    audioCtx = audioNode = audioGain = null;
  }
  return audioCtx;
}
function resumeAudio() {
  if (!soundToggle.checked) return null;
  const a = setupAudio();
  if (a && a.state === 'suspended') a.resume().catch(() => {});
  return a;
}
function applyVolume() {
  const v = Number(volumeInput.value) / 100;
  if (audioGain) audioGain.gain.value = v * v * 0.95;
}
function queueAudio(l, r) {
  if (!audioCtx || audioCtx.state !== 'running' || !soundToggle.checked) return;
  if (aCount >= aMax) { aRead = (aRead + 1) & AUDIO_MASK; aCount--; }
  audioL[aWrite] = Number.isFinite(l) ? l : 0; audioR[aWrite] = Number.isFinite(r) ? r : 0;
  aWrite = (aWrite + 1) & AUDIO_MASK; aCount++;
}
window.addEventListener('pointerdown', () => resumeAudio(), { passive: true });
window.addEventListener('keydown', () => resumeAudio(), { passive: true });

/* ------------------------------------------------------------------
   Emulator state
   ------------------------------------------------------------------ */
let nes = null, romLoaded = false, paused = true, currentName = '', currentSize = 0;
let lastTick = 0, acc = 0, emuFrames = 0, fpsWindow = performance.now();
let speed = 1;
let ambientCounter = 0;

function onFrame(buf) {
  // JSNES packs pixels as 0xBBGGRR; little-endian RGBA bytes are R,G,B,A, so OR in opaque alpha.
  for (let i = 0; i < 61440; i++) frame[i] = 0xff000000 | buf[i];
  frameDirty = true;
}
let frameDirty = false;

function newNES() {
  if (!window.jsnes || !window.jsnes.NES) throw new Error('The emulator core did not load. Check your internet connection and reload.');
  const a = setupAudio();
  return new jsnes.NES({ onFrame, onAudioSample: queueAudio, sampleRate: (a && a.sampleRate) || 48000, emulateSound: true });
}

function setStatus(text, state) {
  $('statusText').textContent = text;
  const dot = $('statusDot'); dot.className = 'dot' + (state ? ' ' + state : '');
}
function syncPlayUI() {
  const btn = $('pauseBtn');
  const playing = romLoaded && !paused;
  btn.innerHTML = `<svg class="i fill"><use href="#i-${playing ? 'pause' : 'play'}"/></svg>`;
  btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('pauseVeil').hidden = !romLoaded || !paused;
  $('emptyState').hidden = romLoaded;
  if (!romLoaded) setStatus('Waiting for ROM', '');
  else setStatus(paused ? 'Paused' : 'Running', paused ? 'paused' : 'on');
  if (typeof renderNowCard === 'function' && roms !== undefined) { renderNowCard(); if (view === 'library') renderLibrary(); }
}
function setPaused(p) {
  if (!romLoaded) return;
  if (np.running && !np.applying && p !== paused) npSend({ t: 'pause', sess: np.sess, on: p });
  paused = p; lastTick = 0; acc = 0;
  $('veilText').textContent = 'Paused';
  if (paused) { clearAudio(); releaseAllInput(); } else resumeAudio();
  syncPlayUI();
}
function togglePause() {
  if (!romLoaded) { sfx.play('click'); openRomPicker(); return; }
  sfx.play(paused ? 'resume' : 'pause');
  setPaused(!paused);
}

/* ------------------------------------------------------------------
   Main loop: one rAF loop drives emulation and presentation.
   ------------------------------------------------------------------ */
let lastIdleDraw = 0, wasRunning = false;
function tick(t) {
  requestAnimationFrame(tick);
  pollMenuPad(t, romLoaded && !paused && view === 'play' && !qmOpen);
  const runningNow = !!(romLoaded && !paused && nes);
  if (runningNow && !wasRunning) padSeed = true;
  wasRunning = runningNow;
  if (romLoaded && !paused && nes) {
    if (!lastTick) lastTick = t;
    const dt = Math.min(250, t - lastTick); lastTick = t;
    acc += dt * NES_FPS * speed / 1000;
    // Netplay: run a little faster when the other player is ahead, so both stay in step.
    const behind = np.running ? Math.min(3, npExtraFrames()) : 0;
    if (behind) acc += 0.5 * behind;
    const maxSteps = Math.ceil(speed) + 2 + behind;
    if (acc > maxSteps) acc = maxSteps; // never spiral when the device can't keep up
    let n = 0;
    try {
      while (acc >= 1 && n < maxSteps) {
        if (np.running && !npReady()) { npFlush(); if (!np.waitingSince) np.waitingSince = t; acc = Math.min(acc, 1); break; }
        if (np.running) np.waitingSince = 0;
        pollGamepads(); applyTurbo();
        if (np.running) npBeforeFrame(false); else { applyGameGenie(); applyRamCheats(); }
        nes.frame();
        if (np.running) np.frame++; else applyRamCheats();
        raFrame();
        acc--; n++; emuFrames++;
      }
    } catch (e) {
      paused = true; syncPlayUI(); setStatus('Emulation error', 'err');
      toast('Emulation stopped: ' + errMsg(e), 'error');
    }
    trackPlay(dt, t); npTick(t, dt);
    if (display.fps && t - fpsWindow >= 500) { $('fpsOverlay').textContent = Math.round(emuFrames * 1000 / (t - fpsWindow)) + ' fps'; emuFrames = 0; fpsWindow = t; }
    if (autosaveOn && !autosaveBusy && t - lastAutosave >= autosaveMs) {
      lastAutosave = t; autosaveBusy = true;
      saveState(true).catch(e => toast('Autosave failed: ' + errMsg(e), 'error', 'autosave')).finally(() => { autosaveBusy = false; });
    }
  }
  if (frameDirty) {
    frameDirty = false; needsDraw = true;
    renderer && renderer.upload(frame);
    if (display.ambient && ++ambientCounter >= 12) { ambientCounter = 0; updateAmbient(); }
  }
  const idle = !romLoaded;
  if (display.animate && romLoaded && renderer && renderer.kind === 'webgpu' && (view === 'play' || isFullscreen())) needsDraw = true;
  if (idle && renderer && renderer.kind === 'webgpu' && t - lastIdleDraw > 50) { lastIdleDraw = t; needsDraw = true; }
  if (needsDraw && renderer && (view === 'play' || isFullscreen())) {
    needsDraw = false;
    renderer.draw({ ...display, time: (t / 1000) % 1000, idle });
  }
}

function updateAmbient() {
  let r = 0, g = 0, b = 0;
  for (let y = 8; y < NES_H; y += 16) for (let x = 8; x < NES_W; x += 16) { const p = frame[y * NES_W + x]; r += p & 255; g += (p >>> 8) & 255; b += (p >>> 16) & 255; }
  const n = 240; r /= n; g /= n; b /= n;
  const max = Math.max(r, g, b, 1), boost = Math.min(1.6, 200 / max);
  stage.style.setProperty('--ambient', `rgb(${Math.round(r * boost)} ${Math.round(g * boost)} ${Math.round(b * boost)} / .32)`);
}
function clearAmbient() { stage.style.setProperty('--ambient', 'transparent'); }

/* ------------------------------------------------------------------
   IndexedDB storage (ROM library + save states)
   ------------------------------------------------------------------ */
const DB = 'chimiNES_ROM_DB', STORE = 'roms', STATE_STORE = 'states';
let dbPromise = null;
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 3);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'name' });
      const states = d.objectStoreNames.contains(STATE_STORE) ? r.transaction.objectStore(STATE_STORE) : d.createObjectStore(STATE_STORE, { keyPath: 'id', autoIncrement: true });
      if (!states.indexNames.contains('romName')) states.createIndex('romName', 'romName', { unique: false });
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv'); // small values such as the backup key
    };
    r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); dbPromise = null; }; res(d); };
    r.onerror = () => { dbPromise = null; rej(r.error || new Error('Could not open browser storage')); };
    r.onblocked = () => toast('Close other chimiNES tabs to finish upgrading storage.', 'info');
  });
  return dbPromise;
}
async function dbOp(mode, fn, storeName = STORE) {
  const d = await openDB();
  return new Promise((res, rej) => {
    let result;
    try {
      const t = d.transaction(storeName, mode);
      const req = fn(t.objectStore(storeName));
      if (req) req.onsuccess = () => { result = req.result; };
      t.oncomplete = () => res(result);
      t.onerror = () => rej(t.error || new Error('Storage request failed'));
      t.onabort = () => rej(t.error || new Error('Storage request was aborted'));
    } catch (e) { rej(e); }
  });
}
const statesFor = name => dbOp('readonly', s => s.indexNames.contains('romName') ? s.index('romName').getAll(name) : s.getAll(), STATE_STORE)
  .then(list => list.filter(r => sameRom(r.romName, name)));
const sameRom = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const stripExt = n => String(n || '').replace(/\.nes$/i, '');
const fileBase = n => stripExt(n).replace(/[^a-z0-9._-]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'game';
const rtf = typeof Intl !== 'undefined' && Intl.RelativeTimeFormat ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }) : null;
function ago(ts) {
  const d = new Date(ts); if (Number.isNaN(d.getTime())) return 'unknown date';
  const s = (ts - Date.now()) / 1000;
  if (!rtf || Math.abs(s) > 7 * 86400) return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: Math.abs(s) > 300 * 86400 ? 'numeric' : undefined });
  if (Math.abs(s) < 45) return 'just now';
  for (const [u, n] of [['day', 86400], ['hour', 3600], ['minute', 60]]) if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), u);
  return 'just now';
}
function hueOf(name) { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h % 360; }
function initials(name) {
  const words = stripExt(name).replace(/\(.*?\)|\[.*?\]/g, '').split(/[\s_\-.]+/).filter(Boolean);
  return ((words[0] || '?')[0] + (words[1] ? words[1][0] : (words[0] || '')[1] || '')).toUpperCase();
}
function iconBtn(icon, label, onClick, extra = '') {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn btn-ghost icon-btn btn-sm ' + extra; b.title = label; b.setAttribute('aria-label', label);
  b.innerHTML = `<svg class="i"><use href="#i-${icon}"/></svg>`;
  b.addEventListener('click', e => { e.stopPropagation(); onClick(b); });
  return b;
}
function emptyList(icon, text) {
  const d = document.createElement('div'); d.className = 'empty-list';
  d.innerHTML = `<svg class="i"><use href="#i-${icon}"/></svg>`;
  const p = document.createElement('div'); p.textContent = text; d.append(p);
  return d;
}

/* ---------------- Save states ---------------- */
function portableState(r) { return { format: 'chimiNES-save-state', formatVersion: 1, romName: r.romName, createdAt: r.createdAt, state: r.state, thumb: r.thumb }; }
function downloadJSON(filename, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function makeThumb() {
  try {
    const c = document.createElement('canvas'); c.width = NES_W; c.height = NES_H;
    const cx = c.getContext('2d');
    cx.putImageData(new ImageData(new Uint8ClampedArray(frame.buffer.slice(0)), NES_W, NES_H), 0, 0);
    const t = document.createElement('canvas'); t.width = 128; t.height = 120;
    const tx = t.getContext('2d'); tx.imageSmoothingEnabled = true; tx.drawImage(c, 0, 0, 128, 120);
    const url = t.toDataURL('image/webp', 0.82);
    return url.startsWith('data:image/webp') ? url : t.toDataURL('image/jpeg', 0.82);
  } catch (_) { return null; }
}
function parseState(state) {
  let s = state;
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch (_) { throw new Error('This save state contains unreadable data.'); } }
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('This save state contains invalid emulator data.');
  return s;
}

/* ---------------- Library, saves & views ---------------- */
let roms = [], states = [];
let libQuery = '', libSort = ['name', 'fav'].includes(pref.get('sort', 'recent')) ? pref.get('sort', 'recent') : 'recent';
let heroName = null;
const displayName = item => (item && typeof item.title === 'string' && item.title.trim()) || stripExt(item && item.name);
const romByName = name => (roms || []).find(r => sameRom(r.name, name));
const titleOf = name => { const r = romByName(name); return r ? displayName(r) : stripExt(name); };
const THUMB_RE = /^data:image\/(webp|jpeg|png);base64,/;
const thumbOk = t => typeof t === 'string' && THUMB_RE.test(t);
const SGDB_CDN = /^https:\/\/cdn\d*\.steamgriddb\.com\/[\w\-./%]+$/;
const artOk = t => thumbOk(t) || (typeof t === 'string' && SGDB_CDN.test(t));
const byNewest = (a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
const statesOf = name => states.filter(s => sameRom(s.romName, name));
function coverFor(name) {
  let best = null;
  for (const s of states) if (sameRom(s.romName, name) && thumbOk(s.thumb) && (!best || (s.createdAt || 0) > (best.createdAt || 0))) best = s;
  return best ? best.thumb : null;
}
// Keep only lightweight metadata in memory; full snapshots are read on demand.
const meta = r => ({ id: r.id, romName: r.romName, createdAt: r.createdAt, autosave: !!r.autosave, autosaveVersion: r.autosaveVersion, thumb: r.thumb });
async function fullState(rec) { return rec.state ? rec : await dbOp('readonly', s => s.get(rec.id), STATE_STORE); }
async function refreshData() {
  try { roms = await dbOp('readonly', s => s.getAll()); } catch (e) { roms = null; }
  try { states = (await dbOp('readonly', s => s.getAll(), STATE_STORE)).map(meta); } catch (e) { states = null; }
  renderAll();
}
function renderAll() { renderLibrary(); renderSaves(); renderNowCard(); if (view === 'netplay' && typeof npFillGames === 'function') npFillGames(); }

function coverEl(name, cls) {
  const el = document.createElement('div'); el.className = 'cover ' + (cls || '');
  const r = romByName(name);
  if (r && artOk(r.cover)) { el.classList.add('has-art'); el.style.setProperty('--art', `url("${r.cover}")`); return el; }
  const t = states ? coverFor(name) : null;
  if (t) { el.classList.add('has-thumb'); el.style.backgroundImage = `url("${t}")`; }
  else { el.classList.add('gen'); el.style.setProperty('--h', hueOf(name)); const s = document.createElement('span'); s.className = 'cover-initials'; s.textContent = initials(titleOf(name)); el.append(s); }
  return el;
}
function visibleRoms() {
  if (!roms) return [];
  const q = libQuery.trim().toLowerCase();
  const list = roms.filter(r => !q || [displayName(r), r.name, r.genre, r.developer, r.year].some(v => v && String(v).toLowerCase().includes(q)));
  const recent = (a, b) => (b.savedAt || 0) - (a.savedAt || 0);
  const byName = (a, b) => displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base', numeric: true });
  return list.sort(libSort === 'name' ? byName : libSort === 'fav' ? (a, b) => (!!b.favorite - !!a.favorite) || recent(a, b) : recent);
}
const isCurrent = name => romLoaded && sameRom(name, currentName);
function playRom(item) {
  if (isCurrent(item.name)) { autoPaused = true; showView('play'); return; }
  loadBytes(new Uint8Array(item.bytes), item.name, true);
}
async function removeRom(item) {
  if (!confirm('Remove ' + displayName(item) + (signedIn() ? ' from this browser and your account backup?' : ' from this browser?') + ' Its save states are kept.')) return;
  try { await dbOp('readwrite', s => s.delete(item.name)); await refreshData(); toast('Removed ' + displayName(item)); cloud.changed(); }
  catch (e) { toast('Could not remove ROM: ' + errMsg(e), 'error'); }
}
function activate(el, fn) {
  el.tabIndex = 0; el.setAttribute('role', 'button');
  el.addEventListener('click', fn);
  el.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === el) { e.preventDefault(); fn(); } });
}

/* Home: PS5-style row of square Switch tiles; the selected game drives the scene */
let homeSel = null; // rom name, or '__add'
let tilePointer = false;
$('tileRow').addEventListener('pointerdown', () => { tilePointer = true; setTimeout(() => { tilePointer = false; }, 400); }, true);
const SORTS = { recent: 'Recent', fav: 'Favorites', name: 'A–Z' };
function setScene(item) {
  const layers = [...document.querySelectorAll('#scene .scene-layer')];
  const cur = layers.find(l => l.classList.contains('on')) || layers[1];
  const next = layers[0] === cur ? layers[1] : layers[0];
  let bg = null, blur = true;
  if (item) {
    if (artOk(item.banner)) { bg = item.banner; blur = false; }
    else if (artOk(item.cover)) bg = item.cover;
    else bg = states ? coverFor(item.name) : null;
  }
  const key = bg ? bg.slice(-64) + blur : 'gen' + (item ? hueOf(item.name) : 215);
  if (cur.dataset.key === key) return;
  next.className = 'scene-layer' + (bg ? (blur ? ' blur' : '') : ' gen');
  next.style.backgroundImage = bg ? `url("${bg}")` : '';
  next.style.setProperty('--h', item ? hueOf(item.name) : 215);
  next.dataset.key = key;
  requestAnimationFrame(() => { next.classList.add('on'); cur.classList.remove('on'); });
}
function tileFor(item) {
  const t = document.createElement('button'); t.type = 'button'; t.className = 'tile'; t.dataset.name = item.name;
  t.setAttribute('role', 'option'); t.title = displayName(item);
  const name = document.createElement('span'); name.className = 'tile-name'; name.textContent = displayName(item);
  t.append(coverEl(item.name));
  if (artOk(item.banner)) { const bn = document.createElement('span'); bn.className = 'tile-banner'; bn.style.backgroundImage = `url("${item.banner}")`; t.append(bn); }
  t.append(name);
  if (item.favorite) { const f = document.createElement('span'); f.className = 'tile-fav'; f.textContent = '★'; t.append(f); }
  if (isCurrent(item.name)) { const b = document.createElement('span'); b.className = 'tile-badge'; b.textContent = paused ? 'Paused' : 'Playing'; t.append(b); }
  t.addEventListener('click', () => { if (homeSel === item.name) playRom(item); else selectTile(item.name); });
  t.addEventListener('focus', () => { if (!tilePointer && homeSel !== item.name) selectTile(item.name, { scroll: false }); });
  t.addEventListener('contextmenu', e => { e.preventDefault(); openGameDialog(item.name); });
  t.addEventListener('dragover', e => { if ([...(e.dataTransfer.items || [])].some(i => i.type.startsWith('image/'))) { e.preventDefault(); e.stopPropagation(); t.classList.add('drop-target'); } });
  t.addEventListener('dragleave', () => t.classList.remove('drop-target'));
  t.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; t.classList.remove('drop-target'); if (f && f.type.startsWith('image/')) { e.preventDefault(); e.stopPropagation(); setCoverFromFile(item.name, f); } });
  return t;
}
function renderLibrary() {
  const row = $('tileRow');
  const list = visibleRoms();
  if (!homeSel || (homeSel !== '__add' && !list.some(r => sameRom(r.name, homeSel)))) homeSel = ((list.find(r => isCurrent(r.name)) || list[0]) || {}).name || '__add';
  const add = document.createElement('button'); add.type = 'button'; add.className = 'tile add'; add.dataset.name = '__add'; add.title = 'Add ROM';
  add.innerHTML = '<span class="cover"><svg class="i"><use href="#i-plus"/></svg></span><span class="tile-name">Add ROM</span>';
  add.addEventListener('click', () => { if (homeSel === '__add') openRomPicker(); else selectTile('__add'); });
  add.addEventListener('focus', () => { if (!tilePointer && homeSel !== '__add') selectTile('__add', { scroll: false }); });
  row.replaceChildren(...list.map(tileFor), add);
  markSelected();
  renderHomeInfo();
  $('sortLabel').textContent = SORTS[libSort];
}
function markSelected(scroll) {
  let selEl = null;
  const kids = [...$('tileRow').children];
  const si = Math.max(0, kids.findIndex(t => t.dataset.name === homeSel));
  kids.forEach((t, i) => { const on = i === si && t.dataset.name === homeSel; t.classList.toggle('sel', on); t.setAttribute('aria-selected', String(on)); t.style.setProperty('--off', i - si); t.style.setProperty('--z', 100 - Math.abs(i - si)); if (on) selEl = t; });
  if (selEl && scroll) {
    const center = ['coverflow', 'spotlight'].includes(document.body.dataset.layout);
    selEl.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', inline: center ? 'center' : 'nearest', block: 'nearest' });
  }
  return selEl;
}
function selectTile(name, { scroll = true, focus = false } = {}) {
  homeSel = name;
  const el = markSelected(scroll);
  if (focus && el) el.focus({ preventScroll: true });
  renderHomeInfo();
}
function renderHomeInfo() {
  const metaBox = $('heroMeta'); metaBox.replaceChildren();
  const chip = text => { const c = document.createElement('span'); c.className = 'chip'; c.textContent = text; metaBox.append(c); };
  const item = homeSel && homeSel !== '__add' ? romByName(homeSel) : null;
  heroName = item ? item.name : null;
  ['heroSave', 'heroInfo'].forEach(id => $(id).hidden = !item);
  const hc = $('heroCover');
  if (item) hc.replaceChildren(coverEl(item.name)); else { hc.innerHTML = '<div class="cover gen" style="--h:215"><svg class="i" style="width:48px;height:48px;color:#fff"><use href="#i-plus"/></svg></div>'; }
  if (!item) {
    setScene(null);
    $('heroEyebrow').textContent = roms === null ? 'Storage unavailable' : (roms && roms.length ? 'Library' : 'Get started');
    $('heroTitle').textContent = roms && roms.length ? 'Add a game' : 'Welcome to chimiNES';
    chip('.nes, .zip and folders'); chip('Saved in this browser'); if (sgdbReady()) chip('Artwork from SteamGridDB');
    $('heroDesc').hidden = false; $('heroDesc').textContent = 'Pick .nes ROMs, a .zip or a whole folder, or drop them anywhere on the page. They stay in your library for next time.';
    $('heroPlayLabel').textContent = 'Add ROM';
    $('heroPlay').onclick = openRomPicker;
    $('heroFolder').hidden = false;
    return;
  }
  setScene(item);
  $('heroFolder').hidden = true;
  const cur = isCurrent(item.name);
  $('heroEyebrow').textContent = cur ? (paused ? 'Paused' : 'Now playing') : (item.genre || 'Game');
  $('heroTitle').textContent = displayName(item);
  if (item.favorite) chip('★ Favorite');
  for (const v of [item.year, item.developer]) if (v) chip(v);
  if (item.savedAt) chip('Played ' + ago(item.savedAt));
  const fs = states ? statesOf(item.name) : [];
  const manual = fs.filter(s => !s.autosave).length;
  chip(manual + ' save' + (manual === 1 ? '' : 's'));
  $('heroDesc').hidden = !item.description; $('heroDesc').textContent = item.description || '';
  $('heroPlayLabel').textContent = cur ? 'Resume' : 'Play';
  $('heroPlay').onclick = () => playRom(item);
  const latest = fs.filter(s => !s.autosave).sort(byNewest)[0];
  $('heroSave').hidden = !latest;
  $('heroSave').onclick = () => latest && loadSaveMeta(latest);
}

// Manual saves plus only the newest autosave per game.
function shownStates(list) {
  const manual = list.filter(s => !s.autosave);
  const auto = new Map();
  for (const s of list) if (s.autosave) { const k = String(s.romName).toLowerCase(); const c = auto.get(k); if (!c || (s.createdAt || 0) > (c.createdAt || 0)) auto.set(k, s); }
  return [...manual, ...auto.values()].sort(byNewest);
}
/* Save States: RetroArch XMB — games across, saves down */
let xmbCat = 0, xmbItem = 0, xmbCatKey = null;
function xmbCategories() {
  const shown = shownStates(states || []);
  const cats = [];
  if (shown.length) cats.push({ key: '__recent', name: 'Recent', list: shown.slice(0, 20) });
  const groups = new Map();
  for (const s of shown) { const k = String(s.romName).toLowerCase(); if (!groups.has(k)) groups.set(k, { key: k, rom: s.romName, name: titleOf(s.romName), list: [] }); groups.get(k).list.push(s); }
  return cats.concat([...groups.values()]);
}
function renderSaves() {
  const catsBox = $('xmbCats'), listBox = $('xmbList');
  if (!states) { catsBox.replaceChildren(); listBox.replaceChildren(emptyList('save', 'Browser storage is unavailable, so save states can’t be kept here.')); $('xmbHint').hidden = true; return; }
  const cats = xmbCategories();
  $('xmbHint').hidden = !cats.length;
  if (!cats.length) { catsBox.replaceChildren(); listBox.replaceChildren(emptyList('save', 'No save states yet. Press F2 or open the Quick Menu while playing.')); return; }
  // Keep the same game selected across refreshes.
  const keep = cats.findIndex(c => c.key === xmbCatKey);
  xmbCat = keep >= 0 ? keep : clamp(xmbCat, 0, cats.length - 1);
  xmbCatKey = cats[xmbCat].key;
  const cat = cats[xmbCat];
  xmbItem = clamp(xmbItem, 0, cat.list.length - 1);
  catsBox.replaceChildren(...cats.map((c, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'xc' + (i === xmbCat ? ' sel' : '');
    if (c.key === '__recent') { const ic = document.createElement('div'); ic.className = 'xc-ico'; ic.innerHTML = '<svg class="i"><use href="#i-load"/></svg>'; b.append(ic); }
    else b.append(coverEl(c.rom, 'mini'));
    const s = document.createElement('span'); s.textContent = c.name; b.append(s);
    b.title = c.name + ' · ' + c.list.length + ' save' + (c.list.length === 1 ? '' : 's');
    b.addEventListener('click', () => { xmbCat = i; xmbCatKey = c.key; xmbItem = 0; renderSaves(); });
    return b;
  }));
  listBox.replaceChildren(...cat.list.map((rec, j) => {
    const row = document.createElement('div'); row.className = 'xi' + (j === xmbItem ? ' sel' : ''); row.tabIndex = -1;
    const cover = document.createElement('div'); cover.className = 'cover';
    if (thumbOk(rec.thumb)) cover.style.backgroundImage = `url("${rec.thumb}")`;
    const info = document.createElement('div'); info.style.minWidth = '0';
    const t = document.createElement('div'); t.className = 't'; t.textContent = cat.key === '__recent' ? titleOf(rec.romName) : ago(Number(rec.createdAt));
    if (rec.autosave) { const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = 'auto'; t.append(tag); }
    const m = document.createElement('div'); m.className = 'm';
    m.textContent = (cat.key === '__recent' ? ago(Number(rec.createdAt)) + ' · ' : '') + new Date(Number(rec.createdAt) || 0).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    info.append(t, m);
    const acts = document.createElement('div'); acts.className = 'acts';
    acts.append(
      iconBtn('download', 'Export', () => exportSave(rec)),
      iconBtn('trash', 'Delete', () => deleteSave(rec)));
    row.append(cover, info, acts);
    row.addEventListener('click', () => { if (xmbItem === j) loadSaveMeta(rec); else { xmbItem = j; renderSaves(); } });
    return row;
  }));
  const sel = catsBox.children[xmbCat]; if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (view === 'saves') { const r = listBox.children[xmbItem]; if (r) r.scrollIntoView({ block: 'nearest' }); }
}
async function exportSave(rec) {
  try { const full = await fullState(rec); downloadJSON(fileBase(rec.romName) + '-save-' + new Date(rec.createdAt || Date.now()).toISOString().replace(/[:.]/g, '-') + '.json', portableState(full)); }
  catch (e) { toast('Could not export: ' + errMsg(e), 'error'); }
}
async function deleteSave(rec) {
  if (!confirm('Delete this save state for ' + titleOf(rec.romName) + '?')) return;
  try { await dbOp('readwrite', s => s.delete(rec.id), STATE_STORE); await refreshData(); }
  catch (e) { toast('Could not delete: ' + errMsg(e), 'error'); }
}
function xmbMove(k) {
  const cats = xmbCategories(); if (!cats.length) return false;
  if (k === 'left' || k === 'right') { const n = clamp(xmbCat + (k === 'left' ? -1 : 1), 0, cats.length - 1); if (n === xmbCat) return true; xmbCat = n; xmbCatKey = cats[n].key; xmbItem = 0; }
  else if (k === 'up' || k === 'down') { const n = clamp(xmbItem + (k === 'up' ? -1 : 1), 0, cats[xmbCat].list.length - 1); if (n === xmbItem) return true; xmbItem = n; }
  else if (k === 'ok') { const rec = cats[xmbCat].list[xmbItem]; if (rec) loadSaveMeta(rec); return true; }
  else if (k === 'x') { const rec = cats[xmbCat].list[xmbItem]; if (rec) deleteSave(rec); return true; }
  else return false;
  sfx.play('move');
  renderSaves();
  return true;
}
async function loadSaveMeta(rec) {
  try { await restoreState(await fullState(rec)); } catch (e) { toast(errMsg(e), 'error'); }
}

/* ---------------- Game details (cover art, banner, metadata) ---------------- */
const gameDialog = $('gameDialog');
let editing = null; // { name, draft }
const GENRES = ['Action', 'Adventure', 'Platformer', 'RPG', 'Puzzle', 'Shooter', 'Sports', 'Racing', 'Fighting', 'Strategy', 'Beat ’em up', 'Homebrew'];
$('genreList').innerHTML = GENRES.map(g => `<option value="${g}">`).join('');

function readImage(file, maxW, maxH) {
  return new Promise((res, rej) => {
    if (!file || !/^image\//.test(file.type)) { rej(new Error('Choose an image file (PNG, JPG, WebP or GIF).')); return; }
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let d = c.toDataURL('image/webp', 0.86);
      if (!d.startsWith('data:image/webp')) d = c.toDataURL('image/jpeg', 0.88);
      res(d);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That image couldn’t be read.')); };
    img.src = url;
  });
}
// Upscale pixel art with nearest-neighbour so covers stay crisp.
function pixelUpscale(src) {
  return new Promise(res => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 480;
    const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
    if (src instanceof Uint32Array) {
      const t = document.createElement('canvas'); t.width = NES_W; t.height = NES_H;
      t.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(src.buffer.slice(0)), NES_W, NES_H), 0, 0);
      x.drawImage(t, 0, 0, 512, 480); res(c.toDataURL('image/png'));
    } else {
      const img = new Image(); img.onload = () => { x.drawImage(img, 0, 0, 512, 480); res(c.toDataURL('image/png')); }; img.onerror = () => res(null); img.src = src;
    }
  });
}
async function updateRom(name, patch) {
  patch = { ...patch, metaAt: Date.now() };
  await dbOp('readwrite', s => { const g = s.get(name); g.onsuccess = () => { if (g.result) s.put({ ...g.result, ...patch }); }; });
  await refreshData();
  if (patch.cover) unlockTrophy('art');
  cloud.changed();
}
async function setCoverFromFile(name, file) {
  try { await updateRom(name, { cover: await readImage(file, 600, 800) }); toast('Cover updated', 'ok'); }
  catch (e) { toast(errMsg(e), 'error'); }
}

function paintDraft() {
  const d = editing.draft;
  const cov = $('gdCover');
  cov.className = 'cover gd-cover'; cov.style.backgroundImage = ''; cov.replaceChildren();
  const thumb = coverFor(editing.name);
  cov.style.removeProperty('--art');
  if (artOk(d.cover)) { cov.classList.add('has-art'); cov.style.setProperty('--art', `url("${d.cover}")`); }
  else if (thumb) { cov.classList.add('has-thumb'); cov.style.backgroundImage = `url("${thumb}")`; }
  else { cov.classList.add('gen'); cov.style.setProperty('--h', hueOf(editing.name)); const s = document.createElement('span'); s.className = 'cover-initials'; s.textContent = initials($('gdName').value || stripExt(editing.name)); cov.append(s); }
  const ban = $('gdBanner');
  ban.style.backgroundImage = artOk(d.banner) ? `url("${d.banner}")` : '';
  $('gdBannerEmpty').hidden = artOk(d.banner);
  $('gdCoverReset').disabled = !d.cover; $('gdBannerReset').disabled = !d.banner;
  const cur = isCurrent(editing.name);
  $('gdCoverScreen').disabled = $('gdBannerScreen').disabled = !cur;
  $('gdCoverScreen').title = $('gdBannerScreen').title = cur ? 'Capture the game screen as it is now' : 'Start this game to capture its screen';
  $('gdCoverSave').disabled = !thumb;
}
function openGameDialog(name) {
  const item = romByName(name);
  if (!item) { toast('Add this game to your library first.'); return; }
  editing = { name: item.name, draft: { cover: item.cover || null, banner: item.banner || null, sgdbId: item.sgdbId || null } };
  $('gdName').value = item.title || '';
  $('gdName').placeholder = stripExt(item.name);
  $('gdDev').value = item.developer || '';
  $('gdYear').value = item.year || '';
  $('gdGenre').value = item.genre || '';
  $('gdDesc').value = item.description || '';
  $('gdFav').checked = !!item.favorite;
  $('gdFile').textContent = item.name + (item.bytes ? ' · ' + Math.round(item.bytes.byteLength / 1024) + ' KB' : '') + (item.savedAt ? ' · last played ' + ago(item.savedAt) : '');
  paintDraft();
  $('app').classList.remove('nav-open');
  releaseAllInput();
  gameDialog.showModal();
}
let imageTarget = null;
const pickImage = target => { imageTarget = target; $('imageFile').click(); };
$('imageFile').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (!f || !editing) return;
  try {
    if (imageTarget === 'cover') editing.draft.cover = await readImage(f, 600, 800);
    else editing.draft.banner = await readImage(f, 1800, 700);
    paintDraft();
  } catch (err) { toast(errMsg(err), 'error'); }
});
$('gdCoverUpload').addEventListener('click', () => pickImage('cover'));
$('gdBannerUpload').addEventListener('click', () => pickImage('banner'));
$('gdCoverScreen').addEventListener('click', async () => { editing.draft.cover = await pixelUpscale(frame); paintDraft(); });
$('gdBannerScreen').addEventListener('click', async () => { editing.draft.banner = await pixelUpscale(frame); paintDraft(); });
$('gdCoverSave').addEventListener('click', async () => { const t = coverFor(editing.name); if (t) { editing.draft.cover = await pixelUpscale(t); paintDraft(); } });
$('gdCoverReset').addEventListener('click', () => { editing.draft.cover = null; paintDraft(); });
$('gdBannerReset').addEventListener('click', () => { editing.draft.banner = null; paintDraft(); });
$('gdName').addEventListener('input', () => { if (!editing.draft.cover) paintDraft(); });
for (const [zone, key, w, h] of [['gdCover', 'cover', 600, 800], ['gdBanner', 'banner', 1800, 700]]) {
  const el = $(zone);
  el.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); el.classList.add('drag'); });
  el.addEventListener('dragleave', () => el.classList.remove('drag'));
  el.addEventListener('drop', async e => {
    e.preventDefault(); e.stopPropagation(); el.classList.remove('drag');
    try { editing.draft[key] = await readImage(e.dataTransfer.files[0], w, h); paintDraft(); } catch (err) { toast(errMsg(err), 'error'); }
  });
  el.addEventListener('click', () => pickImage(key));
}
const closeGameDialog = () => { gameDialog.close(); editing = null; };
$('gdClose').addEventListener('click', closeGameDialog);
$('gdCancel').addEventListener('click', closeGameDialog);
gameDialog.addEventListener('click', e => { if (e.target === gameDialog) closeGameDialog(); });
$('gdDelete').addEventListener('click', async () => { const item = romByName(editing.name); if (!item) return; closeGameDialog(); await removeRom(item); });
$('gameForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!editing) return;
  const year = $('gdYear').value.trim();
  if (year && !/^\d{4}$/.test(year)) { toast('Year should be four digits, like 1988.', 'error'); return; }
  const name = editing.name;
  const patch = {
    title: $('gdName').value.trim().slice(0, 80) || null,
    developer: $('gdDev').value.trim().slice(0, 60) || null,
    year: year || null,
    genre: $('gdGenre').value.trim().slice(0, 40) || null,
    description: $('gdDesc').value.trim().slice(0, 600) || null,
    favorite: $('gdFav').checked,
    cover: editing.draft.cover || null,
    banner: editing.draft.banner || null,
    sgdbId: editing.draft.sgdbId || null
  };
  closeGameDialog();
  try {
    await updateRom(name, patch);
    if (isCurrent(name)) { $('gameTitle').textContent = titleOf(name); document.title = titleOf(name) + ' · chimiNES'; }
    toast('Saved details for ' + titleOf(name), 'ok');
  } catch (err) { toast('Couldn’t save details: ' + errMsg(err), 'error'); }
});
$('heroInfo').addEventListener('click', () => { if (heroName) openGameDialog(heroName); });

/* ---------------- SteamGridDB artwork ---------------- */
// SteamGridDB can't be called directly from a web page (no CORS headers). By
// default chimiNES makes the request with libcurl.js through the same Wisp
// proxy as RetroAchievements (TLS end to end, so the proxy never sees the key).
// A custom relay (steamgriddb-proxy/) can be set under Settings → Artwork → Advanced.
const SGDB_API = 'https://www.steamgriddb.com/api/v2';
const sgdb = { key: pref.get('sgdbKey', ''), proxy: pref.get('sgdbProxy', '') };
const proxyBase = () => sgdb.proxy.trim().replace(/\/+$/, '');
const sgdbReady = () => !!(sgdb.key.trim() || sgdb.proxy.trim());
// fetch() through the custom relay if there is one, otherwise libcurl.js over Wisp.
async function sgdbFetch(url, headers = {}) {
  if (proxyBase()) return fetch(url, { headers });
  const lc = await withTimeout(loadCurl(), 30000, 'Loading libcurl.js');
  return withTimeout(lc.fetch(url, { headers }), 30000, 'The request');
}
async function sgdbGet(path) {
  if (!sgdbReady()) throw new Error('Add your free SteamGridDB API key in Settings → Artwork first.');
  const key = sgdb.key.trim();
  let r, text = '';
  try {
    r = await sgdbFetch((proxyBase() ? proxyBase() + '/api/v2' : SGDB_API) + path, key ? { Authorization: 'Bearer ' + key } : {});
    text = await r.text();
  } catch (e) {
    throw new Error(proxyBase() ? 'Couldn’t reach your custom SteamGridDB relay. Check the URL under Settings → Artwork → Advanced.'
      : 'Couldn’t reach SteamGridDB through the Wisp proxy (' + errMsg(e) + '). Try again, or pick another Wisp server under Account → Advanced.');
  }
  let body = null; try { body = JSON.parse(text); } catch (_) {}
  if (r.status === 401 || r.status === 403) throw new Error('SteamGridDB didn’t accept the API key. Check it in Settings → Artwork.');
  if (r.status === 404) return [];
  if (!r.ok || !body || body.success === false) throw new Error('SteamGridDB error' + (body && body.errors ? ': ' + body.errors.join(', ') : ' (' + r.status + ')'));
  return Array.isArray(body.data) ? body.data : [];
}
const sgdbSearch = term => sgdbGet('/search/autocomplete/' + encodeURIComponent(term));
const sgdbArt = (kind, id) => sgdbGet(kind === 'banner'
  ? `/heroes/game/${id}?types=static&nsfw=false&humor=false`
  : `/grids/game/${id}?dimensions=600x900,342x482,660x930&types=static&nsfw=false&humor=false`);
// "Super Mario Bros. 3 (USA) (Rev 1)" -> "Super Mario Bros. 3"
const cleanTitle = t => String(t || '').replace(/\.nes$/i, '').replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
const yearOf = g => g && g.release_date ? String(new Date(g.release_date * 1000).getUTCFullYear()) : '';
// Keep an embedded copy when possible (works offline); otherwise keep the CDN link.
async function fetchArt(url, kind) {
  if (!SGDB_CDN.test(url)) throw new Error('Unexpected artwork address.');
  const src = proxyBase() ? proxyBase() + '/img?url=' + encodeURIComponent(url) : url;
  try {
    const r = await sgdbFetch(src); if (!r.ok) throw new Error();
    const blob = new Blob([await r.arrayBuffer()], { type: (r.headers.get('content-type') || 'image/png').split(';')[0] });
    return await readImage(new File([blob], 'art', { type: blob.type || 'image/png' }), kind === 'banner' ? 1800 : 600, kind === 'banner' ? 700 : 900);
  } catch (_) { return url; }
}

/* Picker */
const sgdbDialog = $('sgdbDialog');
let picker = null; // { kind, games, gameId }
function sgdbStatus(msg, action) {
  const el = $('sgdbStatus'); el.replaceChildren(); el.hidden = !msg;
  if (!msg) return;
  const t = document.createElement('span'); t.textContent = msg; el.append(t);
  if (action) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-sm'; b.textContent = action[0]; b.addEventListener('click', action[1]); el.append(b); }
}
const openArtworkSettings = () => { sgdbDialog.close(); if (gameDialog.open) gameDialog.close(); openSettings(); document.querySelector('#settingsTabs [data-tab=artwork]').click(); };
function openSgdbPicker(kind) {
  if (!editing) return;
  const item = romByName(editing.name);
  picker = { kind, games: [], gameId: item && item.sgdbId || null };
  $('sgdbKind').textContent = kind === 'banner' ? 'banners' : 'covers';
  $('sgdbQuery').value = cleanTitle($('gdName').value || editing.name);
  $('sgdbGames').replaceChildren(); $('sgdbResults').replaceChildren();
  $('sgdbResults').className = 'sgdb-results ' + kind;
  sgdbDialog.showModal();
  if (!sgdbReady()) { sgdbStatus('Add your free SteamGridDB API key in Settings → Artwork to browse covers.', ['Open Artwork settings', openArtworkSettings]); return; }
  sgdbStatus('');
  runSgdbSearch();
}
async function runSgdbSearch() {
  const term = $('sgdbQuery').value.trim();
  if (!term) return;
  $('sgdbResults').replaceChildren(); $('sgdbGames').replaceChildren();
  sgdbStatus('Searching SteamGridDB…');
  try {
    const games = await sgdbSearch(term);
    if (!picker) return;
    picker.games = games.slice(0, 8);
    if (!games.length) { sgdbStatus('No games found for “' + term + '”. Try a shorter or different name.'); return; }
    const pick = picker.games.find(g => g.id === picker.gameId) || picker.games[0];
    renderSgdbGames(pick.id);
    loadSgdbArt(pick.id);
  } catch (e) { sgdbStatus(errMsg(e), sgdbReady() ? null : ['Open Artwork settings', openArtworkSettings]); }
}
function renderSgdbGames(activeId) {
  $('sgdbGames').replaceChildren(...picker.games.map(g => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'sgdb-game';
    b.setAttribute('aria-pressed', String(g.id === activeId));
    b.textContent = g.name; const y = yearOf(g);
    if (y) { const s = document.createElement('small'); s.textContent = y; b.append(s); }
    b.addEventListener('click', () => { renderSgdbGames(g.id); loadSgdbArt(g.id); });
    return b;
  }));
}
async function loadSgdbArt(gameId) {
  picker.gameId = gameId;
  $('sgdbResults').replaceChildren();
  sgdbStatus('Loading ' + (picker.kind === 'banner' ? 'banners' : 'covers') + '…');
  try {
    const art = (await sgdbArt(picker.kind, gameId)).filter(a => SGDB_CDN.test(a.url) && SGDB_CDN.test(a.thumb || a.url));
    if (!picker || picker.gameId !== gameId) return;
    if (!art.length) { sgdbStatus('No ' + (picker.kind === 'banner' ? 'banners' : 'covers') + ' for this game yet.'); return; }
    sgdbStatus('');
    $('sgdbResults').replaceChildren(...art.slice(0, 48).map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'sgdb-art';
      b.title = (a.style ? a.style + ' · ' : '') + a.width + '×' + a.height + (a.author && a.author.name ? ' · by ' + a.author.name : '');
      const img = document.createElement('img'); img.src = a.thumb || a.url; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
      const cap = document.createElement('span'); cap.textContent = a.author && a.author.name ? a.author.name : (a.style || '');
      b.append(img, cap);
      b.addEventListener('click', () => chooseSgdbArt(a, b));
      return b;
    }));
  } catch (e) { sgdbStatus(errMsg(e)); }
}
async function chooseSgdbArt(a, btn) {
  if (!editing || !picker) return;
  btn.classList.add('loading'); sgdbStatus('Downloading artwork…');
  const kind = picker.kind, game = picker.games.find(g => g.id === picker.gameId);
  const data = await fetchArt(a.url, kind);
  if (!editing) return;
  editing.draft[kind] = data;
  editing.draft.sgdbId = picker.gameId;
  if (game && !$('gdName').value.trim() && game.name) $('gdName').value = game.name;
  if (game && !$('gdYear').value.trim() && yearOf(game)) $('gdYear').value = yearOf(game);
  paintDraft();
  sgdbDialog.close(); picker = null;
  toast((kind === 'banner' ? 'Banner' : 'Cover') + ' selected — press Save to keep it', 'ok');
}
$('sgdbForm').addEventListener('submit', e => { e.preventDefault(); if (sgdbReady()) runSgdbSearch(); });
$('sgdbClose').addEventListener('click', () => { sgdbDialog.close(); picker = null; });
sgdbDialog.addEventListener('click', e => { if (e.target === sgdbDialog) { sgdbDialog.close(); picker = null; } });
$('gdCoverSgdb').addEventListener('click', () => openSgdbPicker('cover'));
$('gdBannerSgdb').addEventListener('click', () => openSgdbPicker('banner'));

/* Automatic lookup: best match's top-rated cover (and banner) */
async function autoArtwork(name, { quiet = false } = {}) {
  const item = romByName(name);
  if (!item || !sgdbReady()) return false;
  const games = await sgdbSearch(cleanTitle(item.title || item.name));
  if (!games.length) return false;
  const g = games.find(x => x.id === item.sgdbId) || games[0];
  const patch = { sgdbId: g.id };
  if (!item.title && g.name) patch.title = g.name;
  if (!item.year && yearOf(g)) patch.year = yearOf(g);
  if (!item.cover) { const grids = (await sgdbArt('cover', g.id)).filter(a => SGDB_CDN.test(a.url)); if (grids[0]) patch.cover = await fetchArt(grids[0].url, 'cover'); }
  if (!item.banner && pref.bool('sgdbBanners', true)) { const heroes = (await sgdbArt('banner', g.id)).filter(a => SGDB_CDN.test(a.url)); if (heroes[0]) patch.banner = await fetchArt(heroes[0].url, 'banner'); }
  await updateRom(name, patch);
  if (isCurrent(name)) { $('gameTitle').textContent = titleOf(name); document.title = titleOf(name) + ' · chimiNES'; }
  if (!quiet) toast('Artwork added for ' + titleOf(name), 'ok');
  return !!patch.cover;
}

/* Settings → Artwork */
{
  const key = $('sgdbKey'), proxy = $('sgdbProxy');
  key.value = sgdb.key; proxy.value = sgdb.proxy;
  key.addEventListener('input', () => { sgdb.key = key.value.trim(); pref.set('sgdbKey', sgdb.key); });
  proxy.addEventListener('input', () => { sgdb.proxy = proxy.value.trim(); pref.set('sgdbProxy', sgdb.proxy); });
  $('sgdbShowKey').addEventListener('click', () => { const show = key.type === 'password'; key.type = show ? 'text' : 'password'; $('sgdbShowKey').textContent = show ? 'Hide' : 'Show'; });
  bindPrefSwitch('sgdbAuto', 'sgdbAuto', true);
  bindPrefSwitch('sgdbBannersToggle', 'sgdbBanners', true);
  $('sgdbTest').addEventListener('click', async () => {
    const out = $('sgdbTestResult'); out.textContent = 'Testing…'; out.className = 'note';
    try { const r = await sgdbSearch('Super Mario Bros'); out.textContent = '✓ Connected — SteamGridDB returned ' + r.length + ' result' + (r.length === 1 ? '' : 's') + '.'; out.className = 'note ok-text'; }
    catch (e) { out.textContent = errMsg(e); out.className = 'note err-text'; }
  });
  $('sgdbBulk').addEventListener('click', async () => {
    const btn = $('sgdbBulk'), out = $('sgdbTestResult');
    if (!sgdbReady()) { out.textContent = 'Add your SteamGridDB API key first.'; out.className = 'note err-text'; return; }
    const todo = (roms || []).filter(r => !r.cover);
    if (!todo.length) { out.textContent = 'Every game already has cover art.'; out.className = 'note'; return; }
    btn.disabled = true; let found = 0, i = 0;
    for (const r of todo) {
      out.className = 'note'; out.textContent = `Looking up ${++i} of ${todo.length}: ${displayName(r)}…`;
      try { if (await autoArtwork(r.name, { quiet: true })) found++; }
      catch (e) { out.textContent = errMsg(e); out.className = 'note err-text'; btn.disabled = false; return; }
    }
    btn.disabled = false;
    out.textContent = `Done — found covers for ${found} of ${todo.length} game${todo.length === 1 ? '' : 's'}.`; out.className = 'note ok-text';
  });
}

/* Views */
let autoPaused = false;
const VIEW_TITLES = { library: 'Games', play: 'Now Playing', saves: 'Save States', trophies: 'Trophies', netplay: 'Netplay' };
function showView(v) {
  if (!VIEW_TITLES[v]) v = 'library';
  const leaving = view;
  view = v;
  document.body.dataset.view = v;
  if (qmOpen && v !== 'play') closeQuickMenu(false);
  document.querySelectorAll('[data-viewpane]').forEach(p => p.hidden = p.dataset.viewpane !== v);
  document.querySelectorAll('.cats [data-view]').forEach(b => { if (b.dataset.view === v) { b.setAttribute('aria-current', 'page'); const bar = b.parentElement; if (bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: b.offsetLeft - (bar.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' }); } else b.removeAttribute('aria-current'); });
  // In netplay the game keeps running when you look at another page, so the other player isn't stalled.
  if (v !== 'play' && leaving === 'play' && romLoaded && !paused && !np.running) { setPaused(true); autoPaused = true; }
  if (v === 'library' && leaving !== 'library' && romLoaded) homeSel = currentName;
  if (v === 'play') {
    layoutScreen();
    if (autoPaused && romLoaded && paused) setPaused(false);
    autoPaused = false;
  }
  if (v !== leaving) window.scrollTo(0, 0);
  renderAll();
  if (v === 'trophies') renderTrophies();
  if (v === 'netplay') renderNetplay(); else { try { npLobbySync(); } catch (_) { /* online features not set up yet */ } }
  if (v === 'library' && v !== leaving) requestAnimationFrame(() => { const s = markSelected(true); if (s && document.activeElement === document.body) s.focus({ preventScroll: true }); });
}
function renderNowCard() {
  $('tabPlay').classList.toggle('live', romLoaded);
  $('qmBtn').hidden = !romLoaded;
}
document.querySelectorAll('.cats [data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
$('homeBtn').addEventListener('click', () => showView('library'));
$('searchBtn').addEventListener('click', () => {
  const w = $('searchWrap'); w.hidden = !w.hidden;
  if (!w.hidden) $('sideSearch').focus(); else if (libQuery) { libQuery = ''; $('sideSearch').value = ''; renderLibrary(); }
});
$('sideSearch').addEventListener('input', e => { libQuery = e.target.value; homeSel = null; renderLibrary(); });
$('sideSearch').addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); $('searchBtn').click(); }
  if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); const s = markSelected(true); if (s) s.focus(); }
});
$('sortBtn').addEventListener('click', () => {
  const order = Object.keys(SORTS); libSort = order[(order.indexOf(libSort) + 1) % order.length];
  pref.set('sort', libSort); renderLibrary(); toast('Sorted by ' + SORTS[libSort].toLowerCase(), 'info', 'sort', 1200);
});
const openSettingsTab = tab => { openSettings(); document.querySelector(`#settingsTabs [data-tab=${tab}]`).click(); };

/* Quick Menu (RetroArch-style, inside the game screen) */
let qmOpen = false, qmSel = 0, qmWasRunning = false;
const PRESET_ORDER = ['clean', 'soft', 'crt', 'arcade'];
const PRESET_NAMES = { clean: 'Clean', soft: 'Soft CRT', crt: 'CRT', arcade: 'Arcade', custom: 'Custom' };
const SPEEDS = SPEED_OPTIONS;
const QM = [
  { id: 'resume', icon: 'play', label: 'Resume', run: () => closeQuickMenu(true) },
  { id: 'save', icon: 'save', label: 'Save state', run: () => { closeQuickMenu(true); quickSave(); } },
  { id: 'load', icon: 'load', label: 'Load latest state', run: () => { closeQuickMenu(false); quickLoad(); } },
  { id: 'reset', icon: 'reset', label: 'Reset game', run: () => { closeQuickMenu(false); resetGame(); } },
  { id: 'effect', icon: 'screen', label: 'Screen effect', value: () => PRESET_NAMES[display.preset] || 'Custom', step: d => {
      const i = PRESET_ORDER.indexOf(display.preset); const n = PRESET_ORDER[(Math.max(0, i) + d + PRESET_ORDER.length) % PRESET_ORDER.length];
      document.querySelector(`[data-preset=${n}]`).click(); } },
  { id: 'speed', icon: 'load', label: 'Speed', value: () => speed + '×', step: d => setSpeed(SPEEDS[clamp(SPEEDS.indexOf(speed) + d, 0, SPEEDS.length - 1)], false) },
  { id: 'anim', icon: 'screen', label: 'CRT animation', value: () => display.animate ? 'On' : 'Off', step: () => setAnimate(!display.animate) },
  { id: 'sound', icon: 'vol', label: 'Game audio', value: () => soundToggle.checked ? 'On' : 'Off', step: () => setSound(!soundToggle.checked) },
  { id: 'details', icon: 'edit', label: 'Game details', run: () => { closeQuickMenu(false); openGameDialog(currentName); } },
  { id: 'settings', icon: 'sliders', label: 'Settings', run: () => openSettings() }, // Quick Menu stays open underneath
  { id: 'full', icon: 'full', label: 'Fullscreen', run: () => { closeQuickMenu(true); toggleFullscreen(); } },
  { id: 'home', icon: 'home', label: 'Back to Home', run: () => { closeQuickMenu(false); autoPaused = qmWasRunning; showView('library'); } }
];
function renderQuickMenu() {
  $('qmTitle').textContent = titleOf(currentName);
  $('qmCover').replaceChildren(coverEl(currentName, 'mini'));
  $('qmList').replaceChildren(...QM.map((it, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.sfx = 'none'; b.setAttribute('role', 'menuitem');
    if (i === qmSel) b.className = 'sel';
    b.innerHTML = `<svg class="i"><use href="#i-${it.icon}"/></svg><span></span>`;
    b.querySelector('span').textContent = it.label;
    if (it.value) { const v = document.createElement('span'); v.className = 'v'; v.textContent = '‹ ' + it.value() + ' ›'; b.append(v); }
    b.addEventListener('mouseenter', () => { if (qmSel !== i) { qmSel = i; markQm(); sfx.play('hover', { gesture: false }); } });
    b.addEventListener('click', () => qmActivate(i));
    return b;
  }));
}
function markQm() { [...$('qmList').children].forEach((b, i) => b.classList.toggle('sel', i === qmSel)); }
function qmActivate(i) {
  const it = QM[i]; qmSel = i;
  if (it.step) { it.step(1); sfx.play('tab'); renderQuickMenu(); return; }
  sfx.play(it.id === 'resume' ? 'resume' : it.id === 'home' ? 'back' : 'select');
  it.run();
}
function openQuickMenu() {
  if (!romLoaded || qmOpen) return;
  if (view !== 'play') showView('play');
  qmWasRunning = !paused;
  if (!paused) setPaused(true);
  qmOpen = true; qmSel = 0;
  renderQuickMenu();
  $('qmenu').hidden = false; stage.classList.add('qm-open');
  sfx.play('open', { gesture: false });
}
function closeQuickMenu(resume) {
  if (!qmOpen) return;
  qmOpen = false; $('qmenu').hidden = true; stage.classList.remove('qm-open');
  if (resume && qmWasRunning && romLoaded) setPaused(false);
  else syncPlayUI();
}
function qmNav(k) {
  if (k === 'up' || k === 'down') { qmSel = (qmSel + (k === 'up' ? -1 : 1) + QM.length) % QM.length; markQm(); sfx.play('move'); return; }
  if ((k === 'left' || k === 'right') && QM[qmSel].step) { QM[qmSel].step(k === 'left' ? -1 : 1); sfx.play('tab'); renderQuickMenu(); return; }
  if (k === 'ok') { qmActivate(qmSel); return; }
  if (k === 'back' || k === 'home' || k === 'start') { sfx.play('resume'); closeQuickMenu(true); }
}
$('qmBtn').addEventListener('click', openQuickMenu);

/* Menu navigation for keyboard and gamepad (console-style) */
function homeFocusables() {
  return [...$('tileRow').children, ...[...document.querySelectorAll('.home-actions button, .home-dock .orb')].filter(b => !b.hidden)];
}
function homeNav(k) {
  if (k === 'x') { if (heroName) openGameDialog(heroName); return true; }
  if (k === 'y') { openLayouts(); return true; }
  if (k === 'start') { openSettings(); return true; }
  const tiles = [...$('tileRow').children];
  const a = document.activeElement;
  const all = homeFocusables();
  if (!all.includes(a)) {
    // Nothing focused yet: start from the selected tile.
    const s = markSelected(true); if (!s) return true;
    s.focus({ preventScroll: true });
    return true;
  }
  if (k === 'ok') { a.click(); return true; }
  if (!['up', 'down', 'left', 'right'].includes(k)) return false;
  let target = spatialNext(a, k, all);
  // Coming back up to the tiles lands on the selected game, not the nearest one.
  if (target && tiles.includes(target) && !tiles.includes(a)) target = tiles.find(t => t.dataset.name === homeSel) || target;
  if (target) {
    target.focus({ preventScroll: tiles.includes(target) });
    if (tiles.includes(target)) selectTile(target.dataset.name);
    else target.scrollIntoView({ block: 'nearest' });
  }
  return true;
}
function menuInput(k) {
  if (qmOpen) { qmNav(k); return true; }
  if (view === 'library') return homeNav(k);
  if (view === 'saves') { if (k === 'back') { showView('library'); return true; } return xmbMove(k); }
  if (view === 'trophies' || view === 'netplay') return pageNav(k);
  if (view === 'play' && (k === 'back' || k === 'home')) { if (romLoaded) openQuickMenu(); else showView('library'); return true; }
  if (view === 'play' && (k === 'start' || k === 'ok') && romLoaded && paused) { sfx.play('resume', { gesture: false }); setPaused(false); return true; }
  return false;
}
// Trophies / Netplay pages: arrows move between controls, OK presses, Back goes home.
function pageNav(k) {
  if (k === 'back') { showView('library'); return true; }
  const pane = document.querySelector(`[data-viewpane="${view}"]`);
  const items = [...pane.querySelectorAll('button:not([disabled]), [href], input:not([type=hidden]), select, textarea')].filter(el => el.offsetParent !== null);
  const a = pane.contains(document.activeElement) ? document.activeElement : null;
  if (k === 'ok') { if (a) a.click(); else if (items[0]) items[0].focus(); return true; }
  if (!['up', 'down', 'left', 'right'].includes(k)) return false;
  if (!a) { if (items[0]) items[0].focus(); return true; }
  const n = spatialNext(a, k, items);
  if (n) { n.focus(); n.scrollIntoView({ block: 'nearest' }); }
  return true;
}
const KEYMAP = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'ok', Escape: 'back', Backspace: 'back', Home: 'home' };
window.addEventListener('keydown', e => {
  if (listeningFor || e.ctrlKey || e.metaKey || e.altKey) return;
  if (anyDialogOpen()) return;
  const t = e.target;
  if ((e.key === 'F1' || e.code === 'Backquote') && view === 'play' && romLoaded && !isBound(e.key) && !isTyping(t)) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (qmOpen) { sfx.play('resume'); closeQuickMenu(true); } else openQuickMenu();
    return;
  }
  const k = KEYMAP[e.key]; if (!k) return;
  if (isTyping(t) || (t && t.type === 'range')) return;
  if (!qmOpen && view === 'play' && k !== 'back' && k !== 'home') return; // the game owns the keyboard
  if (view === 'library' && k === 'ok' && t && t.closest && t.closest('button') && !t.closest('#tileRow')) return; // native button press
  if (view === 'play' && !qmOpen && k === 'back' && e.key === 'Backspace') return;
  if (menuInput(k)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);

/* Gamepad: menus (D-pad/stick, A = OK, B = back, X = details, Start = settings),
   plus Start+Select (or the Home button) for the Quick Menu while playing. */
const menuPad = { prev: new Set(), dir: null, repeat: 0, active: false, hot: false };
function pollMenuPad(t, inGame) {
  const pads = gamepadList();
  $('padInd').hidden = !pads.length;
  if (!pads.length) { menuPad.active = false; return; }
  if (padListening) { capturePadBind(); menuPad.active = false; return; }
  const pad = pads[0], b = i => padPressed(pad, i);
  if (inGame) {
    const hot = (b(8) && b(9)) || b(16);
    if (hot && !menuPad.hot) openQuickMenu();
    menuPad.hot = hot; menuPad.active = false;
    return;
  }
  const now = new Set();
  const dirs = padDirs(pad);
  for (const k of ['up', 'down', 'left', 'right']) if (dirs[k]) now.add(k);
  if (b(0)) now.add('ok'); if (b(1)) now.add('back'); if (b(2)) now.add('x'); if (b(3)) now.add('y'); if (b(9)) now.add('start'); if (b(16)) now.add('home');
  if (!menuPad.active) { menuPad.active = true; menuPad.prev = now; menuPad.hot = (b(8) && b(9)) || b(16); return; } // ignore buttons held from gameplay
  const dialogs = anyDialogOpen();
  for (const k of now) {
    if (menuPad.prev.has(k)) continue;
    if (dialogs) { const d = topDialog(); if (d && ['up', 'down', 'left', 'right', 'ok', 'back'].includes(k)) dialogNav(d, k); if (['up', 'down', 'left', 'right'].includes(k)) { menuPad.dir = k; menuPad.repeat = t + 380; } continue; }
    if (menuInput(k) && ['up', 'down', 'left', 'right'].includes(k) && !qmOpen && view === 'library') sfx.play('move', { gesture: false });
    if (['up', 'down', 'left', 'right'].includes(k)) { menuPad.dir = k; menuPad.repeat = t + 380; }
  }
  if (menuPad.dir && now.has(menuPad.dir) && t >= menuPad.repeat) {
    if (dialogs) { const d = topDialog(); if (d) dialogNav(d, menuPad.dir); }
    else { menuInput(menuPad.dir); if (view === 'library') sfx.play('move', { gesture: false }); }
    menuPad.repeat = t + 120;
  }
  if (menuPad.dir && !now.has(menuPad.dir)) menuPad.dir = null;
  menuPad.prev = now;
}

/* RetroArch XMB ribbon background */
const ribbon = (() => {
  const cv = $('xmbBg'), cx = cv.getContext('2d');
  let w = 0, h = 0, d = 1, c1 = '#078cff', c2 = '#00c8ff', last = 0, still = false;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  function resize() { d = Math.min(window.devicePixelRatio || 1, 1.5); w = cv.width = Math.round(innerWidth * d); h = cv.height = Math.round(innerHeight * d); draw(last || 0); }
  function colors() { const cs = getComputedStyle(document.documentElement); c1 = cs.getPropertyValue('--accent').trim() || c1; c2 = cs.getPropertyValue('--accent-2').trim() || c2; draw(last || 0); }
  function wave(x, t, k, off) {
    const u = x / w, ph = k * 1.9;
    return h * (.6 + k * .012) + Math.sin(u * Math.PI * (2.2 + k * .25) + t * (0.00011 + k * .00002) + ph + off) * h * .055
      + Math.sin(u * Math.PI * 1.15 - t * 0.00007 + ph * .7) * h * .045;
  }
  function draw(t) {
    if (!w) return;
    cx.clearRect(0, 0, w, h);
    const step = w / 90;
    for (let k = 0; k < 5; k++) {
      const thick = h * (.018 + .014 * k);
      cx.beginPath();
      for (let x = 0; x <= w + step; x += step) cx.lineTo(x, wave(x, t, k, 0));
      for (let x = w + step; x >= -step; x -= step) cx.lineTo(x, wave(x, t, k, .5 + k * .12) + thick);
      cx.closePath();
      cx.globalAlpha = .045 + .02 * k; cx.fillStyle = k % 2 ? c1 : c2; cx.fill();
      cx.beginPath();
      for (let x = 0; x <= w + step; x += step) cx.lineTo(x, wave(x, t, k, 0));
      cx.globalAlpha = .16; cx.strokeStyle = c2; cx.lineWidth = d; cx.stroke();
    }
    cx.globalAlpha = 1;
  }
  function loop(t) {
    requestAnimationFrame(loop);
    const busy = document.hidden || view === 'play';
    if (busy || reduce.matches || t - last < 33) return;
    last = t; draw(t);
  }
  window.addEventListener('resize', resize);
  return { start() { resize(); colors(); requestAnimationFrame(loop); }, colors };
})();

/* Status bar: clock and controller */
function tickClock() { $('clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
tickClock(); setInterval(tickClock, 10000);

/* Layouts: one menu, many home-screen arrangements (all CSS-driven) */
// Preview shapes in a 100×60 box: [kind, x, y, w, h]. Kinds: t tile, s selected tile, x text,
// p play button, d dock button, r ribbon, b art backdrop, q side panel, g grid floor.
const LAYOUTS = [
  { id: 'console', name: 'Console', desc: 'PS5 row, Switch tiles, XMB ribbon', shapes: [['b'], ['r'], ['s', 6, 7, 9.4, 13], ['t', 22, 9, 7.2, 10], ['t', 34, 9, 7.2, 10], ['t', 46, 9, 7.2, 10], ['x', 6, 27, 30, 4], ['x', 6, 34, 18, 2], ['p', 6, 40, 15, 5], ['d', 38, 52], ['d', 46, 52], ['d', 54, 52]] },
  { id: 'switch', name: 'Switch', desc: 'Big tiles on a clean background', shapes: [['s', 6, 12, 15.1, 21], ['t', 30, 14, 13, 18], ['t', 51, 14, 13, 18], ['t', 72, 14, 13, 18], ['p', 6, 39, 15, 5], ['d', 38, 52], ['d', 46, 52], ['d', 54, 52]] },
  { id: 'ps5', name: 'PlayStation', desc: 'Small tiles, huge game art', shapes: [['b', 1], ['s', 6, 5, 5.8, 8], ['t', 16, 6, 5, 7], ['t', 25, 6, 5, 7], ['t', 34, 6, 5, 7], ['x', 6, 25, 46, 7], ['x', 6, 35, 24, 2], ['p', 6, 41, 17, 6]] },
  { id: 'xmb', name: 'XMB', desc: 'RetroArch-style vertical list', shapes: [['r'], ['t', 18, 6, 6, 6], ['s', 17, 15, 10, 10], ['t', 18, 29, 6, 6], ['t', 18, 38, 6, 6], ['x', 29, 18, 16, 3], ['x', 27, 8, 12, 2], ['x', 27, 31, 12, 2], ['x', 58, 22, 30, 4], ['p', 58, 30, 15, 5]] },
  { id: 'coverflow', name: 'Cover Flow', desc: '3D carousel with reflections', shapes: [['t', 12, 16, 10, 13], ['t', 25, 14, 11, 15], ['s', 40, 9, 20, 22], ['t', 63, 14, 11, 15], ['t', 77, 16, 10, 13], ['x', 34, 37, 32, 3], ['p', 42, 43, 16, 5]] },
  { id: 'grid', name: 'Library Grid', desc: 'Portrait covers in a grid', shapes: [['x', 6, 6, 30, 4], ['p', 6, 12, 13, 4], ['s', 6, 22, 9, 13], ['t', 18, 22, 9, 13], ['t', 30, 22, 9, 13], ['t', 42, 22, 9, 13], ['t', 54, 22, 9, 13], ['t', 66, 22, 9, 13], ['t', 6, 40, 9, 13], ['t', 18, 40, 9, 13]] },
  { id: 'shelf', name: 'Shelf', desc: 'Tall capsules in a row', shapes: [['b'], ['s', 6, 5, 13, 20], ['t', 22, 7, 11, 17], ['t', 36, 7, 11, 17], ['t', 50, 7, 11, 17], ['t', 64, 7, 11, 17], ['x', 6, 33, 30, 4], ['p', 6, 41, 15, 5]] },
  { id: 'banners', name: 'Big Picture', desc: 'Wide banner cards', shapes: [['b'], ['s', 6, 7, 30, 17], ['t', 39, 9, 26, 14], ['t', 68, 9, 26, 14], ['x', 6, 32, 30, 4], ['p', 6, 40, 15, 5]] },
  { id: 'list', name: 'List', desc: 'Compact playlist with a cover', shapes: [['t', 6, 8, 34, 5], ['s', 6, 15, 34, 6], ['t', 6, 23, 34, 5], ['t', 6, 30, 34, 5], ['t', 6, 37, 34, 5], ['t', 50, 8, 15, 20], ['x', 69, 10, 24, 4], ['p', 69, 18, 15, 5]] },
  { id: 'sidebar', name: 'Sidebar', desc: 'Games on the left, art on the right', shapes: [['b'], ['q', 0, 0, 34, 60], ['t', 4, 8, 26, 5], ['s', 4, 15, 26, 6], ['t', 4, 23, 26, 5], ['t', 4, 30, 26, 5], ['x', 42, 30, 34, 5], ['x', 42, 38, 20, 2], ['p', 42, 43, 15, 5]] },
  { id: 'spotlight', name: 'Spotlight', desc: 'One big game at a time', shapes: [['b'], ['s', 8, 6, 20, 27], ['x', 34, 10, 40, 6], ['x', 34, 20, 28, 2], ['p', 34, 26, 16, 5], ['t', 30, 45, 4.3, 6], ['t', 38, 45, 4.3, 6], ['t', 46, 45, 4.3, 6], ['t', 54, 45, 4.3, 6]] },
  { id: 'compact', name: 'Compact', desc: 'Dense grid of small tiles', shapes: [['s', 6, 6, 5, 7], ['t', 15, 6, 5, 7], ['t', 24, 6, 5, 7], ['t', 33, 6, 5, 7], ['t', 42, 6, 5, 7], ['t', 51, 6, 5, 7], ['t', 6, 15, 5, 7], ['t', 15, 15, 5, 7], ['x', 6, 30, 28, 4], ['p', 6, 38, 13, 5]] },
  { id: 'minimal', name: 'Minimal', desc: 'No background art or ribbon', shapes: [['s', 6, 9, 8.6, 12], ['t', 21, 10, 7.2, 10], ['t', 33, 10, 7.2, 10], ['t', 45, 10, 7.2, 10], ['x', 6, 30, 26, 4], ['p', 6, 38, 13, 5]] },
  { id: 'arcade', name: 'Arcade', desc: 'Neon cabinet with scanlines', shapes: [['g'], ['s', 6, 7, 9.4, 13], ['t', 22, 9, 7.2, 10], ['t', 34, 9, 7.2, 10], ['t', 46, 9, 7.2, 10], ['x', 6, 27, 34, 5], ['p', 6, 37, 15, 5]] }
];
function layoutSVG(shapes) {
  const out = [];
  for (const [k, x, y, w, h] of shapes) {
    if (k === 'b') out.push(`<rect class="lb" x="0" y="0" width="100" height="60" opacity="${x ? .75 : .4}"/>`);
    else if (k === 'r') out.push('<path class="lr" d="M0 40 C 25 32, 55 50, 100 38 L100 46 C 55 58, 25 42, 0 50Z"/><path class="lr2" d="M0 46 C 30 38, 60 56, 100 44"/>');
    else if (k === 'g') out.push('<path class="lg" d="M0 42H100M0 48H100M0 55H100M50 36L10 60M50 36L30 60M50 36L50 60M50 36L70 60M50 36L90 60"/>');
    else if (k === 'q') out.push(`<rect class="lq" x="${x}" y="${y}" width="${w}" height="${h}"/>`);
    else if (k === 'd') out.push(`<rect class="lt" x="${x}" y="${y}" width="5" height="5" rx="1.6"/>`);
    else if (k === 'x') out.push(`<rect class="lx" x="${x}" y="${y}" width="${w}" height="${h}" rx="1"/>`);
    else if (k === 'p') out.push(`<rect class="lp" x="${x}" y="${y}" width="${w}" height="${h}" rx="2"/>`);
    else out.push(`<rect class="${k === 's' ? 'ls' : 'lt'}" x="${x}" y="${y}" width="${w}" height="${h}" rx="2"/>`);
  }
  return `<svg viewBox="0 0 100 60" aria-hidden="true"><rect class="lbg" width="100" height="60"/>${out.join('')}</svg>`;
}
const layoutDialog = $('layoutDialog');
let layoutId = LAYOUTS.some(l => l.id === pref.get('layout', 'console')) ? pref.get('layout', 'console') : 'console';
function applyLayout(id, announce) {
  const l = LAYOUTS.find(x => x.id === id) || LAYOUTS[0];
  layoutId = l.id; pref.set('layout', l.id);
  document.body.dataset.layout = l.id;
  document.querySelectorAll('.layout-card').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.layout === l.id)));
  if (typeof renderLibrary === 'function' && roms !== undefined) { renderLibrary(); requestAnimationFrame(() => markSelected(true)); }
  if (announce) toast('Layout: ' + l.name, 'info', 'layout', 1300);
}
$('layoutGrid').append(...LAYOUTS.map(l => {
  const c = document.createElement('button'); c.type = 'button'; c.className = 'layout-card'; c.dataset.layout = l.id;
  c.innerHTML = layoutSVG(l.shapes) + '<b></b><small></small>';
  c.querySelector('b').textContent = l.name; c.querySelector('small').textContent = l.desc;
  c.addEventListener('click', () => applyLayout(l.id, true));
  return c;
}));
function openLayouts() {
  releaseAllInput();
  layoutDialog.showModal();
  const cur = layoutDialog.querySelector(`.layout-card[data-layout="${layoutId}"]`);
  if (cur) { cur.focus(); cur.scrollIntoView({ block: 'nearest' }); }
}
$('layoutBtn').addEventListener('click', openLayouts);
$('layoutClose').addEventListener('click', () => layoutDialog.close());
layoutDialog.addEventListener('click', e => { if (e.target === layoutDialog) layoutDialog.close(); });
applyLayout(layoutId, false);

/* Spatial navigation: move focus to the nearest control in a direction */
function spatialNext(from, dir, cands) {
  const r = from.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bestScore = Infinity;
  for (const c of cands) {
    if (c === from) continue;
    const q = c.getBoundingClientRect(); if (!q.width && !q.height) continue;
    const dx = q.left + q.width / 2 - cx, dy = q.top + q.height / 2 - cy;
    let main, cross;
    if (dir === 'right') { if (dx <= 4) continue; main = dx; cross = Math.abs(dy); }
    else if (dir === 'left') { if (dx >= -4) continue; main = -dx; cross = Math.abs(dy); }
    else if (dir === 'down') { if (dy <= 4) continue; main = dy; cross = Math.abs(dx); }
    else { if (dy >= -4) continue; main = -dy; cross = Math.abs(dx); }
    const score = main + cross * 2.2;
    if (score < bestScore) { bestScore = score; best = c; }
  }
  return best;
}
function anyDialogOpen() { return [settingsDialog, gameDialog, sgdbDialog, layoutDialog, accountDialog].some(d => d && d.open); }
function topDialog() { return [sgdbDialog, gameDialog, layoutDialog, accountDialog, settingsDialog].find(d => d && d.open); }
// Change a slider by 5% of its range, or step a drop-down to the next visible option.
function adjustControl(el, dir) {
  if (el.type === 'range') {
    const min = Number(el.min) || 0, max = Number(el.max) || 100, step = Number(el.step) || 1;
    const delta = Math.max(step, Math.round((max - min) / 20 / step) * step);
    const v = clamp(Number(el.value) + dir * delta, min, max);
    if (v === Number(el.value)) return true;
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  if (el.tagName === 'SELECT') {
    const opts = [...el.options];
    let i = el.selectedIndex;
    do { i += dir; } while (i >= 0 && i < opts.length && (opts[i].hidden || opts[i].disabled));
    if (i >= 0 && i < opts.length && i !== el.selectedIndex) { el.selectedIndex = i; el.dispatchEvent(new Event('change', { bubbles: true })); }
    return true;
  }
  return false;
}
function dialogNav(d, k) {
  const items = [...d.querySelectorAll('button:not([disabled]), [href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null || el.getClientRects().length);
  const a = d.contains(document.activeElement) ? document.activeElement : null;
  if (k === 'back') { d.close(); return; }
  if (k === 'ok') { if (a) a.click(); else if (items[0]) items[0].focus(); return; }
  if (!a) { if (items[0]) items[0].focus(); return; }
  if ((k === 'left' || k === 'right') && adjustControl(a, k === 'right' ? 1 : -1)) return;
  const n = spatialNext(a, k, items);
  if (n) { n.focus(); n.scrollIntoView({ block: 'nearest' }); sfx.play('move', { gesture: false }); }
}
layoutDialog.addEventListener('keydown', e => {
  const k = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
  if (!k || !e.target.closest('.layout-card')) return;
  e.preventDefault();
  const n = spatialNext(e.target, k, [...layoutDialog.querySelectorAll('.layout-card')]);
  if (n) { n.focus(); n.scrollIntoView({ block: 'nearest' }); }
});

let autosaveOn = true, autosaveMs = 5000, lastAutosave = 0, autosaveBusy = false;
async function saveState(isAuto = false) {
  if (!nes || !romLoaded) throw new Error('Load a game before saving.');
  const raw = nes.toJSON();
  const state = typeof raw === 'string' ? JSON.parse(raw) : JSON.parse(JSON.stringify(raw));
  const record = { format: 'chimiNES-save-state', formatVersion: 1, romName: currentName, createdAt: Date.now(), state, autosave: !!isAuto };
  if (isAuto) {
    const prev = (await statesFor(currentName)).filter(r => r.autosave).sort((a, b) => (Number(b.autosaveVersion) || 0) - (Number(a.autosaveVersion) || 0));
    record.autosaveVersion = (prev[0] ? Number(prev[0].autosaveVersion) || 0 : 0) + 1;
    record.thumb = makeThumb();
    await dbOp('readwrite', s => { const r = s.add(record); for (const old of prev.slice(2)) s.delete(old.id); return r; }, STATE_STORE);
  } else {
    record.thumb = makeThumb();
    await dbOp('readwrite', s => s.add(record), STATE_STORE);
  }
  await refreshData();
  onStateSaved(isAuto);
}
async function restoreState(record) {
  if (np.running && (!isHost() || !sameRom(currentName, record && record.romName))) { npGuard('Loading a save state' + (isHost() ? ' for a different game' : '')); return; }
  if (!record || !record.state) throw new Error('This save state is missing its emulator data.');
  const snapshot = parseState(record.state);
  if (!romLoaded || !sameRom(currentName, record.romName)) {
    let rom;
    try { rom = await dbOp('readonly', s => s.get(record.romName)); } catch (e) { throw new Error('Could not read the ROM library: ' + errMsg(e)); }
    if (!rom) throw new Error('This save belongs to “' + stripExt(record.romName) + '”. Add that ROM to your library first.');
    await loadBytes(new Uint8Array(rom.bytes), rom.name, false, true);
    if (!romLoaded || !sameRom(currentName, record.romName)) throw new Error('Could not load the ROM for this save.');
  }
  const backup = nes.toJSON();
  try { nes.fromJSON(snapshot); }
  catch (e) {
    try { nes.fromJSON(backup); } catch (_) {}
    throw new Error('This save state could not be restored (it may come from a different ROM or emulator version).');
  }
  clearAudio(); releaseAllInput();
  paused = false; lastTick = 0; acc = 0; lastAutosave = performance.now();
  resumeAudio(); syncPlayUI();
  if (view !== 'play') { autoPaused = false; showView('play'); }
  if (np.running) npHostSync('the host loaded a save state');
  if (!record.autosave) unlockTrophy('first-load');
  toast(record.autosave ? 'Resumed from autosave' : 'Save state loaded', 'ok', 'state');
}
async function quickSave() {
  if (!romLoaded) { toast('Load a game first.'); return; }
  try { await saveState(false); toast('State saved', 'ok', 'state'); } catch (e) { toast('Could not save: ' + errMsg(e), 'error'); }
}
async function quickLoad() {
  try {
    let records = romLoaded ? await statesFor(currentName) : await dbOp('readonly', s => s.getAll(), STATE_STORE);
    if (!records.length) { toast(romLoaded ? 'No save states for this game yet.' : 'No save states yet.'); return; }
    records.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    const pick = records.find(r => !r.autosave) || records[0];
    await restoreState(pick);
  } catch (e) { toast(errMsg(e), 'error'); }
}
async function exportAllStates() {
  const records = await dbOp('readonly', s => s.getAll(), STATE_STORE);
  if (!records.length) throw new Error('There are no save states to export yet.');
  records.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  downloadJSON('chimiNES-saves-' + new Date().toISOString().slice(0, 10) + '.json', { format: 'chimiNES-save-state-bundle', formatVersion: 1, exportedAt: new Date().toISOString(), states: records.map(portableState) });
  toast('Exported ' + records.length + ' save state' + (records.length === 1 ? '' : 's'), 'ok');
}
async function importStateFile(file) {
  let parsed;
  try { parsed = JSON.parse(await file.text()); } catch (_) { throw new Error('That file isn’t valid JSON.'); }
  const incoming = parsed && parsed.format === 'chimiNES-save-state-bundle' && Array.isArray(parsed.states) ? parsed.states : (parsed && parsed.state && parsed.romName ? [parsed] : []);
  if (!incoming.length) throw new Error('This file isn’t a chimiNES save state or backup.');
  const clean = incoming.map((item, i) => {
    if (!item || typeof item.romName !== 'string' || !item.romName.trim() || !item.state) throw new Error('Save ' + (i + 1) + ' is missing its game name or data.');
    const state = parseState(item.state);
    const ts = typeof item.createdAt === 'number' ? item.createdAt : Date.parse(item.createdAt);
    const rec = { format: 'chimiNES-save-state', formatVersion: 1, romName: item.romName, createdAt: Number.isFinite(ts) ? ts : Date.now(), state };
    if (typeof item.thumb === 'string' && /^data:image\/(webp|jpeg|png);base64,/.test(item.thumb)) rec.thumb = item.thumb;
    return rec;
  });
  await dbOp('readwrite', s => { let r; for (const rec of clean) r = s.add(rec); return r; }, STATE_STORE);
  await refreshData();
  showView('saves');
  toast('Imported ' + clean.length + ' save state' + (clean.length === 1 ? '' : 's'), 'ok');
}

/* ------------------------------------------------------------------
   Loading ROMs
   ------------------------------------------------------------------ */
let loadToken = 0;
async function loadBytes(bytes, name, save, skipAutoRestore = false) {
  if (np.running) { toast('End the netplay session (or leave the room) before loading another game.', 'info', 'npguard'); return; }
  const token = ++loadToken;
  try {
    if (bytes.length < 16 || bytes[0] !== 0x4e || bytes[1] !== 0x45 || bytes[2] !== 0x53 || bytes[3] !== 0x1a) throw new Error('This isn’t an iNES (.nes) ROM file.');
    // Autosave the game that is being replaced so switching titles never loses progress.
    if (romLoaded && nes && autosaveOn && !sameRom(name, currentName)) { try { await saveState(true); } catch (_) {} }
    resumeAudio();
    const next = newNES();
    let bin = '';
    for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 32768, bytes.length)));
    next.loadROM(bin);
    if (token !== loadToken) return;
    releaseAllInput();
    nes = next; input.reset(); romLoaded = true; currentName = name; currentSize = bytes.length;
    clearAudio(); frame.fill(0xff000000); frameDirty = true; clearAmbient();
    resetCheats();
    lastAutosave = performance.now();
    $('gameTitle').textContent = titleOf(name);
    document.title = titleOf(name) + ' · chimiNES';
    paused = !pref.bool('autostart', true);
    lastTick = 0; acc = 0;
    syncPlayUI();
    if (paused) $('veilText').textContent = 'Ready — press play';
    sfx.play('launch', { gesture: false });
    if (save) {
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      let isNew = false;
      try { await dbOp('readwrite', s => { const g = s.get(name); g.onsuccess = () => { isNew = !g.result; s.put({ ...(g.result || {}), name, bytes: buf, savedAt: Date.now() }); }; }); }
      catch (e) { toast('Game loaded, but it couldn’t be saved to your library: ' + errMsg(e), 'error'); }
    }
    autoPaused = false;
    await refreshData();
    onGameLaunched(name);
    raStartGame(name);
    if (save) cloud.changed();
    showView('play');
    if (save && sgdbReady() && pref.bool('sgdbAuto', true) && !(romByName(name) || {}).cover) autoArtwork(name).catch(e => toast('Couldn’t fetch artwork: ' + errMsg(e), 'error'));
    if (!skipAutoRestore && pref.bool('resumeAutosave', true)) {
      const auto = (await statesFor(name)).filter(r => r.autosave).sort((a, b) => (Number(b.autosaveVersion) || 0) - (Number(a.autosaveVersion) || 0))[0];
      if (auto && token === loadToken) {
        const wasPaused = paused;
        try { await restoreState(auto); if (wasPaused) setPaused(true); } catch (e) { toast('Couldn’t resume autosave: ' + errMsg(e), 'error'); }
        return;
      }
    }
    toast('Loaded ' + stripExt(name), 'ok', 'load');
  } catch (e) {
    if (token !== loadToken) return;
    toast('Couldn’t load ROM: ' + errMsg(e), 'error');
    if (!romLoaded) syncPlayUI();
  }
}
/* ---------------- Importing: .nes files, .zip archives and folders ---------------- */
const NES_MAGIC = b => b.length >= 16 && b[0] === 0x4e && b[1] === 0x45 && b[2] === 0x53 && b[3] === 0x1a;
const MAX_ROM_BYTES = 8 * 1024 * 1024; // bigger than any NES ROM
const baseName = p => String(p || '').split(/[\\/]/).pop();
const isJunkPath = p => /(^|\/)(__MACOSX\/|\.)/.test(p); // macOS resource forks, hidden files
// Reads the .nes files out of a zip (also from zips inside it, one level deep).
// Uses the browser's own DecompressionStream, so no library is needed.
async function unzipRoms(buf, zipName, depth = 0) {
  const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error(zipName + ' isn’t a readable zip file.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  if (p === 0xffffffff) throw new Error(zipName + ' is a ZIP64 archive, which isn’t supported.');
  const out = [], skipped = [];
  for (let n = 0; n < count && p + 46 <= u8.length && dv.getUint32(p, true) === 0x02014b50; n++) {
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const path = new TextDecoder(flags & 0x800 ? 'utf-8' : 'latin1').decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    const isNes = /\.nes$/i.test(path), isZip = /\.zip$/i.test(path) && depth < 1;
    if (path.endsWith('/') || isJunkPath(path) || (!isNes && !isZip)) continue;
    if (flags & 1) { skipped.push(baseName(path) + ' (password-protected)'); continue; }
    if (usize > (isZip ? 64 * 1024 * 1024 : MAX_ROM_BYTES)) { skipped.push(baseName(path) + ' (too big)'); continue; }
    if (local + 30 > u8.length || dv.getUint32(local, true) !== 0x04034b50) { skipped.push(baseName(path) + ' (damaged)'); continue; }
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = u8.subarray(start, start + csize);
    let data;
    try {
      if (method === 0) data = raw.slice();
      else if (method === 8) {
        if (typeof DecompressionStream === 'undefined') throw new Error('this browser can’t unzip files; update it or unzip first');
        data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      } else { skipped.push(baseName(path) + ' (unsupported compression)'); continue; }
    } catch (e) { skipped.push(baseName(path) + ' (' + errMsg(e) + ')'); continue; }
    if (isZip) { try { const inner = await unzipRoms(data.buffer, baseName(path), depth + 1); out.push(...inner.roms); skipped.push(...inner.skipped); } catch (e) { skipped.push(baseName(path) + ' (' + errMsg(e) + ')'); } }
    else out.push({ name: baseName(path), bytes: data });
  }
  return { roms: out, skipped };
}
// Turns picked/dropped files (any mix of .nes and .zip) into ROMs.
async function collectRoms(files, onProgress) {
  const roms = [], skipped = [];
  const list = files.filter(f => !isJunkPath(f.path || f.name) && /\.(nes|zip)$/i.test(f.name));
  let i = 0;
  for (const f of list) {
    onProgress && onProgress(++i, list.length, f.name);
    try {
      if (/\.zip$/i.test(f.name)) { const r = await unzipRoms(await f.arrayBuffer(), f.name); roms.push(...r.roms); skipped.push(...r.skipped); }
      else if (f.size > MAX_ROM_BYTES) skipped.push(f.name + ' (too big)');
      else roms.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    } catch (e) { skipped.push(f.name + ' (' + errMsg(e) + ')'); }
  }
  const good = [];
  for (const r of roms) (NES_MAGIC(r.bytes) ? good : skipped).push(NES_MAGIC(r.bytes) ? r : r.name + ' (not an iNES ROM)');
  return { roms: good, skipped, considered: list.length, ignored: files.length - list.length };
}
let importing = false;
async function importFiles(files) {
  files = [...(files || [])].filter(Boolean);
  if (!files.length) return;
  if (importing) { toast('Still adding the last batch of games…', 'info', 'import'); return; }
  // One plain .nes file: load and play it, as before.
  if (files.length === 1 && /\.nes$/i.test(files[0].name)) {
    const f = files[0];
    f.arrayBuffer().then(buf => loadBytes(new Uint8Array(buf), f.name, true)).catch(() => toast('Could not read that file.', 'error'));
    return;
  }
  importing = true;
  try {
    const { roms: found, skipped, considered } = await collectRoms(files, (i, n, name) => { if (n > 1) toast('Reading ' + i + ' of ' + n + ': ' + name, 'info', 'import', 60000); });
    if (!considered) { toast('No .nes or .zip files there.', 'error', 'import'); return; }
    if (!found.length) { toast('No NES ROMs found' + (skipped.length ? ' (skipped: ' + skipped.slice(0, 3).join(', ') + (skipped.length > 3 ? '…' : '') + ')' : '') + '.', 'error', 'import', 6000); return; }
    if (found.length === 1 && !np.running) { await loadBytes(found[0].bytes, found[0].name, true); if (skipped.length) toast('Loaded ' + stripExt(found[0].name) + ' · skipped ' + skipped.length + ' file' + (skipped.length === 1 ? '' : 's'), 'info', 'import'); return; }
    // Several: add them all to the library (identical ROMs are only added once).
    const local = await dbOp('readonly', s => s.getAll());
    const have = new Set(); for (const rec of local) have.add(await cloud.romHash(rec));
    let added = 0, dupes = 0; const addedNames = [];
    for (const r of found) {
      const hash = await sha1Hex(r.bytes);
      if (have.has(hash)) { dupes++; continue; }
      let name = /\.nes$/i.test(r.name) ? r.name : r.name + '.nes', n = 2;
      while (local.some(x => sameRom(x.name, name))) name = stripExt(r.name) + ' (' + n++ + ').nes';
      const buf = r.bytes.buffer.slice(r.bytes.byteOffset, r.bytes.byteOffset + r.bytes.byteLength);
      const rec = { name, bytes: buf, savedAt: Date.now(), sha1: hash };
      await dbOp('readwrite', s => s.put(rec));
      local.push(rec); have.add(hash); added++; addedNames.push(name);
      if (added % 10 === 0) toast('Adding games… ' + added + ' of ' + found.length, 'info', 'import', 60000);
    }
    await refreshData();
    if (added) { cloud.changed(); if (roms.length >= 5) unlockTrophy('library-5'); if (roms.length >= 25) unlockTrophy('library-25'); }
    const parts = [added ? 'Added ' + added + ' game' + (added === 1 ? '' : 's') : 'No new games'];
    if (dupes) parts.push(dupes + ' already in your library');
    if (skipped.length) parts.push(skipped.length + ' skipped');
    toast(parts.join(' · '), added ? 'ok' : 'info', 'import', 5000);
    if (skipped.length) console.info('chimiNES import skipped:', skipped);
    if (view !== 'library') showView('library');
    if (addedNames[0]) selectTile(addedNames[0]);
    // Covers for the new games, one at a time, if automatic artwork is on.
    if (added && sgdbReady() && pref.bool('sgdbAuto', true)) {
      (async () => { for (const name of addedNames.slice(0, 50)) { try { await autoArtwork(name, { quiet: true }); } catch (_) { break; } } })();
    }
  } catch (e) {
    toast('Couldn’t add those games: ' + errMsg(e), 'error', 'import');
  } finally { importing = false; }
}
// Dropped items can include folders: walk them (files inside, all the way down).
async function filesFromDrop(dt) {
  const entries = [...(dt.items || [])].map(it => it.kind === 'file' && it.webkitGetAsEntry ? it.webkitGetAsEntry() : null);
  if (!entries.some(Boolean)) return [...(dt.files || [])];
  const out = [];
  const fileOf = entry => new Promise((res, rej) => entry.file(res, rej));
  const readAll = reader => new Promise((res, rej) => { const all = []; const next = () => reader.readEntries(b => { if (!b.length) res(all); else { all.push(...b); next(); } }, rej); next(); });
  const walk = async (entry, path) => {
    if (out.length > 5000) return;
    if (entry.isFile) { const f = await fileOf(entry).catch(() => null); if (f) { f.path = path + entry.name; out.push(f); } }
    else if (entry.isDirectory) for (const e of await readAll(entry.createReader()).catch(() => [])) await walk(e, path + entry.name + '/');
  };
  for (const e of entries) if (e) await walk(e, '');
  return out;
}
function openRomPicker() { resumeAudio(); $('romFile').click(); }
function openFolderPicker() { resumeAudio(); $('romFolder').click(); }
$('romFile').addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; importFiles(fs); });
$('romFolder').addEventListener('change', e => { const fs = [...e.target.files]; for (const f of fs) f.path = f.webkitRelativePath || f.name; e.target.value = ''; importFiles(fs); });
$('emptyOpenBtn').addEventListener('click', openRomPicker);
$('emptyFolderBtn').addEventListener('click', openFolderPicker);
$('heroFolder').addEventListener('click', openFolderPicker);
let dragDepth = 0;
const dropFiles = e => { const dt = e.dataTransfer; if (!dt) return; resumeAudio(); filesFromDrop(dt).then(importFiles).catch(err => toast('Couldn’t read what you dropped: ' + errMsg(err), 'error')); };
stage.addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; stage.classList.add('drag-active'); });
stage.addEventListener('dragover', e => { e.preventDefault(); });
stage.addEventListener('dragleave', e => { e.preventDefault(); if (--dragDepth <= 0) { dragDepth = 0; stage.classList.remove('drag-active'); } });
stage.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); dragDepth = 0; stage.classList.remove('drag-active'); dropFiles(e); });
// Dropping anywhere else on the page adds the games instead of navigating away.
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer && (e.dataTransfer.files.length || e.dataTransfer.items.length)) dropFiles(e); });

/* ------------------------------------------------------------------
   Cheats
   ------------------------------------------------------------------ */
const ramCheats = new Map();
const genieCheats = [];
const hex = (v, w) => v.toString(16).toUpperCase().padStart(w, '0');
function cheatRow(text, onRemove) {
  const row = document.createElement('div'); row.className = 'cheat';
  const s = document.createElement('span'); s.textContent = text;
  row.append(s, iconBtn('x', 'Remove', onRemove));
  return row;
}
function renderCheats() {
  const list = $('cheatList');
  list.replaceChildren(...[...ramCheats].map(([a, v]) => cheatRow('$' + hex(a, 4) + ' = $' + hex(v, 2), () => { ramCheats.delete(a); renderCheats(); })));
  if (!ramCheats.size) { const d = document.createElement('div'); d.className = 'help'; d.style.padding = '0'; d.textContent = 'No RAM cheats active.'; list.append(d); }
}
function applyRamCheats() {
  if (!ramCheats.size || !nes || !nes.cpu || !nes.cpu.mem) return;
  const mem = nes.cpu.mem;
  for (const [a, v] of ramCheats) for (let m = a; m <= 0x1fff; m += 0x800) mem[m] = v;
}
function decodeGameGenie(raw) {
  const code = raw.toUpperCase().replace(/[-\s]/g, '');
  if (!/^[APZLGITYEOXUKSVN]{6}([APZLGITYEOXUKSVN]{2})?$/.test(code)) throw new Error('Game Genie codes are 6 or 8 letters from A P Z L G I T Y E O X U K S V N.');
  const n = [...code].map(c => 'APZLGITYEOXUKSVN'.indexOf(c));
  const address = 0x8000 | ((n[3] & 7) << 12) | ((n[5] & 7) << 8) | ((n[4] & 8) << 8) | ((n[2] & 7) << 4) | ((n[1] & 8) << 4) | (n[4] & 7) | (n[3] & 8);
  const value = ((n[1] & 7) << 4) | ((n[0] & 8) << 4) | (n[0] & 7) | ((n.length === 8 ? n[7] : n[5]) & 8);
  const compare = n.length === 8 ? (((n[7] & 7) << 4) | ((n[6] & 8) << 4) | (n[6] & 7) | (n[5] & 8)) : null;
  return { code, address, value, compare, injected: null, original: null };
}
function restoreGenieByte(c) {
  const mem = nes && nes.cpu && nes.cpu.mem;
  if (mem && c.injected !== null && mem[c.address] === c.injected) mem[c.address] = c.original;
  c.injected = c.original = null;
}
function applyGameGenie() {
  if (!genieCheats.length) return;
  const mem = nes && nes.cpu && nes.cpu.mem; if (!mem) return;
  for (const c of genieCheats) {
    if (c.injected !== null && mem[c.address] === c.injected) mem[c.address] = c.original;
    const orig = mem[c.address] & 255;
    if (c.compare === null || orig === c.compare) { c.original = orig; c.injected = c.value; mem[c.address] = c.value; }
    else c.injected = c.original = null;
  }
}
function renderGenie() {
  const list = $('gameGenieList');
  list.replaceChildren(...genieCheats.map(c => cheatRow(c.code + '  →  $' + hex(c.address, 4) + ' = $' + hex(c.value, 2) + (c.compare == null ? '' : ' (if $' + hex(c.compare, 2) + ')'), () => { restoreGenieByte(c); genieCheats.splice(genieCheats.indexOf(c), 1); renderGenie(); })));
  if (!genieCheats.length) { const d = document.createElement('div'); d.className = 'help'; d.style.padding = '0'; d.textContent = 'No Game Genie codes active.'; list.append(d); }
}
function resetCheats() { genieCheats.length = 0; ramCheats.clear(); renderCheats(); renderGenie(); }
$('addCheatBtn').addEventListener('click', () => {
  const m = /^\$?([0-9a-f]{1,4})=\$?([0-9a-f]{1,2})$/i.exec($('cheatInput').value.trim().replace(/\s+/g, ''));
  if (!m) { toast('Use address=value, e.g. $0003=$09', 'error'); return; }
  const a = parseInt(m[1], 16), v = parseInt(m[2], 16);
  if (a > 0x07ff) { toast('RAM cheats support addresses $0000–$07FF.', 'error'); return; }
  if (np.running) { npGuard('Cheats'); return; }
  ramCheats.set(a, v); $('cheatInput').value = ''; renderCheats(); toast('RAM cheat added', 'ok'); unlockTrophy('cheater');
});
$('addGameGenieBtn').addEventListener('click', () => {
  try {
    const c = decodeGameGenie($('gameGenieInput').value.trim());
    if (genieCheats.some(x => x.code === c.code)) { toast('That code is already active.'); return; }
    if (np.running) { npGuard('Cheats'); return; }
    genieCheats.push(c); $('gameGenieInput').value = ''; renderGenie(); toast('Game Genie code added', 'ok'); unlockTrophy('cheater');
  } catch (e) { toast(errMsg(e), 'error'); }
});
$('cheatInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('addCheatBtn').click(); });
$('gameGenieInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('addGameGenieBtn').click(); });
renderCheats(); renderGenie();

/* ------------------------------------------------------------------
   Online: small helpers shared by accounts, achievements and netplay
   ------------------------------------------------------------------ */
// Builds DOM safely: h('div', { class: 'x', onclick: fn }, 'text', child)
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const svgIcon = (name, cls = '') => { const d = document.createElement('span'); d.innerHTML = `<svg class="i ${cls}"><use href="#i-${name}"/></svg>`; return d.firstChild; };
const hexOf = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function sha1Hex(bytes) {
  if (!crypto.subtle) throw new Error('This page needs a secure (https) connection for backups and netplay.');
  return hexOf(await crypto.subtle.digest('SHA-1', bytes instanceof ArrayBuffer ? bytes : bytes.slice().buffer));
}
function md5(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const K = new Int32Array(64); for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  const len = bytes.length, words = new Int32Array((((len + 8) >>> 6) + 1) * 16);
  for (let i = 0; i < len; i++) words[i >> 2] |= bytes[i] << ((i % 4) * 8);
  words[len >> 2] |= 0x80 << ((len % 4) * 8);
  words[words.length - 2] = (len * 8) | 0; words[words.length - 1] = Math.floor(len / 0x20000000);
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  for (let o = 0; o < words.length; o += 16) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const sh = S[(i >> 4) * 4 + (i % 4)];
      F = (F + A + K[i] + words[o + g]) | 0;
      A = D; D = C; C = B; B = (B + ((F << sh) | (F >>> (32 - sh)))) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  return [a0, b0, c0, d0].map(v => { let s = ''; for (let i = 0; i < 4; i++) s += ((v >>> (i * 8)) & 255).toString(16).padStart(2, '0'); return s; }).join('');
}
function romBinary(bytes) { let bin = ''; for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 32768, bytes.length))); return bin; }
function bytesToB64(bytes) { return btoa(romBinary(bytes)); }
function b64ToBytes(s) { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
const fmtBytes = n => !n ? '0 KB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const fmtTime = ms => { const m = Math.floor(ms / 60000); return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min'; };

/* ------------------------------------------------------------------
   Accounts, backups, RetroAchievements and netplay without a server
   ------------------------------------------------------------------
   Everything here runs on a static host such as GitHub Pages:
   - an account is a profile kept in this browser;
   - backups are saved automatically in LocalStorage, and can be downloaded
     as a file to restore on another device (no cloud account);
   - an account password encrypts backups (AES-GCM, key from PBKDF2);
   - RetroAchievements is reached with libcurl.js over a Wisp proxy;
   - netplay connects players directly (WebRTC) through Trystero. */
const account = (() => {
  const a = pref.json('account', null);
  if (!a || !a.profile || typeof a.profile.username !== 'string') return { profile: null, keys: null, exportedAt: 0 };
  return { profile: a.profile, keys: a.keys || null, exportedAt: a.exportedAt || 0 };
})();
const signedIn = () => !!account.profile;
const hasPw = () => !!account.keys;
function saveAccount() { pref.setJson('account', account.profile ? account : null); renderAccountButton(); }
function clearAccount() { Object.assign(account, { profile: null, keys: null, exportedAt: 0 }); dek = null; dbOp('readwrite', s => s.delete('dek'), KV_STORE).catch(() => {}); pref.set('backupDirty', ''); saveAccount(); }

/* ---------------- Encryption ----------------
   A random data key encrypts backup files. The password only wraps that key
   (the wrapped key travels inside each backup file). */
const LOCKED = 'Backups are locked. Enter your account password on the Account page to unlock them.';
const ENC_MAGIC = [0x43, 0x48, 0x4d, 0x31]; // "CHM1"
const PBKDF2_ITER = 250000;
const te = new TextEncoder(), td = new TextDecoder();
async function kekFrom(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const isSealed = b => b.length > 16 && ENC_MAGIC.every((v, i) => b[i] === v);
async function aesSeal(key, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const out = new Uint8Array(16 + ct.length); out.set(ENC_MAGIC); out.set(iv, 4); out.set(ct, 16);
  return out;
}
const aesOpen = async (key, bytes) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(4, 16) }, key, bytes.subarray(16)));
async function wrapKey(password, raw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { v: 1, salt: bytesToB64(salt), iter: PBKDF2_ITER, wrapped: bytesToB64(await aesSeal(await kekFrom(password, salt, PBKDF2_ITER), raw)), at: Date.now() };
}
async function unwrapKey(keys, password) {
  const kek = await kekFrom(password, b64ToBytes(keys.salt), keys.iter || PBKDF2_ITER);
  try { return await aesOpen(kek, b64ToBytes(keys.wrapped)); } catch (_) { throw new Error('That password isn’t right.'); }
}
const KV_STORE = 'kv';
let dek = null; // { raw, key } while unlocked
async function loadDek() {
  if (!account.keys) return null;
  if (dek) return dek;
  const raw = await dbOp('readonly', s => s.get('dek'), KV_STORE).catch(() => null);
  if (raw) dek = { raw: new Uint8Array(raw), key: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']) };
  return dek;
}
async function setDek(raw) {
  dek = raw ? { raw, key: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']) } : null;
  await dbOp('readwrite', s => raw ? s.put(raw, 'dek') : s.delete('dek'), KV_STORE);
}
async function seal(bytes) {
  if (!account.keys) return bytes;
  const d = await loadDek(); if (!d) throw new Error(LOCKED);
  return aesSeal(d.key, bytes);
}
async function unseal(bytes, key) {
  if (!isSealed(bytes)) return bytes;
  const k = key || ((await loadDek()) || {}).key; if (!k) throw new Error(LOCKED);
  try { return await aesOpen(k, bytes); } catch (_) { throw new Error('This backup was encrypted with a different account key.'); }
}

/* ---------------- RetroAchievements transport: libcurl.js over Wisp ----------------
   retroachievements.org doesn't allow browser requests (no CORS) and only
   answers emulator clients. libcurl.js makes the HTTPS request from inside the
   page, tunnelled through a Wisp WebSocket proxy (the networking layer of
   Mercury Workshop's Scramjet). TLS is end-to-end, so the proxy only relays
   encrypted bytes and never sees your RetroAchievements password. */
const WISP_DEFAULT = 'wss://wisp.mercurywork.shop/';
const LIBCURL_URL = 'https://cdn.jsdelivr.net/npm/libcurl.js@0.7.5/libcurl_full.js';
const LIBCURL_SRI = 'sha384-3tdG8O0pBzLL/H5gcrzmrzTwUw8EXM6vr2qszHS0OBDWH6jFWCEVlK/QZREme5D8';
const wispUrl = () => pref.get('wispUrl', '').trim() || WISP_DEFAULT;
let curlP = null, curlWs = '';
function loadCurl() {
  if (!curlP) curlP = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = LIBCURL_URL; s.integrity = LIBCURL_SRI; s.crossOrigin = 'anonymous';
    s.onload = () => {
      // libcurl.js declares a global binding (not a window property).
      const lc = typeof libcurl !== 'undefined' ? libcurl : window.libcurl; // eslint-disable-line no-undef
      if (!lc) { rej(new Error('libcurl.js didn’t start')); return; }
      Promise.resolve().then(() => lc.load_wasm()).then(() => res(lc), rej);
    };
    s.onerror = () => rej(new Error('Couldn’t load libcurl.js'));
    document.head.append(s);
  }).catch(e => { curlP = null; throw e; });
  return curlP.then(lc => { const w = wispUrl(); if (w !== curlWs) { lc.set_websocket(w); curlWs = w; } return lc; });
}
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out')), ms))]);

/* ---------------- Avatars ---------------- */
function avatarEl(p, size = 42) {
  const el = h('span', { class: 'avatar' + (p ? '' : ' guest'), style: `--sz:${size}px` });
  if (p && p.color) el.style.setProperty('--c', p.color);
  else if (p) el.style.setProperty('--c', `hsl(${hueOf(p.username || p.name || '?')} 65% 45%)`);
  if (p && p.avatar && thumbOk(p.avatar)) el.append(h('img', { src: p.avatar, alt: '' }));
  else if (p) el.append(initials(p.displayName || p.name || p.username || '?'));
  else el.append(svgIcon('user'));
  return el;
}
function renderAccountButton() {
  const b = $('accountBtn');
  b.replaceChildren(avatarEl(signedIn() ? account.profile : null, 40), h('span', { class: 'sync-dot' }));
  b.dataset.sync = backupDue() ? 'remind' : '';
  b.title = signedIn() ? (account.profile.displayName + ' (@' + account.profile.username + ')') : 'Sign in or create an account';
}

/* ---------------- Local trophies, stats ---------------- */
const TROPHIES = [
  ['first-game', 'play', 'Press Start', 'Launch your first game.'],
  ['library-5', 'grid', 'Collector', 'Have 5 games in your library.'],
  ['library-25', 'grid', 'Archivist', 'Have 25 games in your library.'],
  ['play-1h', 'pad', 'One More Level', 'Play for an hour in total.'],
  ['play-10h', 'pad', 'Dedicated', 'Play for 10 hours in total.'],
  ['marathon', 'pad', 'Marathon', 'Play one game for an hour in a single sitting.'],
  ['night-owl', 'screen', 'Night Owl', 'Play between midnight and 4 a.m.'],
  ['first-save', 'save', 'Safety Net', 'Make a save state.'],
  ['save-50', 'save', 'Save Scummer', 'Make 50 save states.'],
  ['first-load', 'load', 'Second Chance', 'Load a save state.'],
  ['speedy', 'load', 'Fast Forward', 'Play at 2× speed or faster.'],
  ['cheater', 'edit', 'Up Up Down Down', 'Use a cheat code.'],
  ['art', 'image', 'Curator', 'Give a game custom cover art.'],
  ['themes', 'sliders', 'Interior Designer', 'Try a different theme.'],
  ['account', 'user', 'Player One', 'Create a chimiNES account.'],
  ['avatar', 'image', 'Say Cheese', 'Set a profile picture.'],
  ['password', 'lock', 'Locked Down', 'Protect your account with a password.'],
  ['backup', 'cloud', 'Safe Keeping', 'Back up a game with your account.'],
  ['netplay-host', 'globe', 'Open House', 'Host a netplay room.'],
  ['netplay-play', 'globe', 'Player Two Has Entered', 'Play a netplay game together for a minute.'],
  ['netplay-chat', 'chat', 'Trash Talk', 'Send a chat message in netplay.'],
  ['ra-link', 'trophy', 'Retro Linked', 'Sign in to RetroAchievements.'],
  ['ra-first', 'trophy', 'Achievement Get', 'Unlock a RetroAchievements achievement.'],
  ['ra-10', 'trophy', 'Point Hunter', 'Unlock 10 RetroAchievements achievements.']
].map(([id, icon, title, desc]) => ({ id, icon, title, desc }));
const TROPHY = Object.fromEntries(TROPHIES.map(t => [t.id, t]));
const achData = (() => { const a = pref.json('achievements', null); return { chimi: (a && a.chimi) || {}, ra: (a && a.ra) || {} }; })();
const stats = (() => { const s = pref.json('stats', null); return { games: (s && s.games) || {}, saves: (s && s.saves) || 0 }; })();
function saveAch() { pref.setJson('achievements', achData); cloud.changed(); if (view === 'trophies') renderTrophies(); }
function saveStats() { pref.setJson('stats', stats); }
function unlockTrophy(id) {
  if (achData.chimi[id] || !TROPHY[id]) return;
  achData.chimi[id] = Date.now(); saveAch();
  achPopup({ kind: 'chimiNES trophy', title: TROPHY[id].title, desc: TROPHY[id].desc, icon: TROPHY[id].icon });
}
const popQueue = []; let popBusy = false;
function achPopup(p) { popQueue.push(p); if (!popBusy) nextPop(); }
function nextPop() {
  const p = popQueue.shift(); if (!p) { popBusy = false; return; }
  popBusy = true;
  const el = $('achPop');
  const badge = h('div', { class: 'badge' }, p.badge ? h('img', { src: p.badge, alt: '' }) : svgIcon(p.icon || 'trophy'));
  el.replaceChildren(badge, h('div', {}, h('small', {}, p.kind + (p.points ? ' · ' + p.points + ' pts' : '')), h('b', {}, p.title), p.desc ? h('span', {}, p.desc) : null));
  sfx.play('trophy', { gesture: false });
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(nextPop, 450); }, popQueue.length ? 2600 : 4200);
}
const statKey = name => String(name || '').toLowerCase();
function gameStat(name) {
  const k = statKey(name);
  if (!stats.games[k]) stats.games[k] = { title: titleOf(name), playMs: 0, launches: 0, lastPlayed: 0 };
  return stats.games[k];
}
const totalPlayMs = () => Object.values(stats.games).reduce((s, g) => s + (Number(g.playMs) || 0), 0);
let playAcc = 0, sessionMs = 0, lastStatFlush = 0;
function trackPlay(dt, t) {
  if (!romLoaded) return;
  playAcc += dt; sessionMs += dt;
  if (t - lastStatFlush < 10000) return;
  lastStatFlush = t;
  flushPlay();
}
function flushPlay() {
  if (!romLoaded || !playAcc) return;
  const g = gameStat(currentName); g.playMs = (g.playMs || 0) + playAcc; g.lastPlayed = Date.now(); g.title = titleOf(currentName);
  playAcc = 0; saveStats(); localBackup.soon(30000);
  const total = totalPlayMs();
  if (total >= 3600e3) unlockTrophy('play-1h');
  if (total >= 36000e3) unlockTrophy('play-10h');
  if (sessionMs >= 3600e3) unlockTrophy('marathon');
  const hr = new Date().getHours(); if (hr >= 0 && hr < 4) unlockTrophy('night-owl');
  if (speed >= 2) unlockTrophy('speedy');
}
function onGameLaunched(name) {
  sessionMs = 0; playAcc = 0;
  const g = gameStat(name); g.launches = (g.launches || 0) + 1; g.lastPlayed = Date.now(); saveStats();
  unlockTrophy('first-game');
  const n = (roms || []).length;
  if (n >= 5) unlockTrophy('library-5');
  if (n >= 25) unlockTrophy('library-25');
}
function onStateSaved(isAuto) {
  if (isAuto) return;
  stats.saves = (stats.saves || 0) + 1; saveStats();
  unlockTrophy('first-save'); if (stats.saves >= 50) unlockTrophy('save-50');
}

/* ------------------------------------------------------------------
   Backup files: ROMs, game details, achievements and play time
   ------------------------------------------------------------------
   Nothing is uploaded anywhere: the player downloads a backup file and
   restores it on any device. With an account password the file is encrypted.
   A dot on the account button is a reminder when there's something new to back up. */
const META_KEYS = ['title', 'developer', 'year', 'genre', 'description', 'favorite', 'cover', 'banner', 'sgdbId'];
const HASH40 = /^[0-9a-f]{40}$/;
const BACKUP_NAG_MS = 3 * 864e5; // remind three days after the last backup if something changed
const backupDue = () => signedIn() && pref.get('backupDirty', '') === '1' && Date.now() - (account.exportedAt || 0) > BACKUP_NAG_MS;
const cloud = {
  // Something worth backing up changed (games, game details, trophies).
  changed() { if (!signedIn()) return; pref.set('backupDirty', '1'); $('accountBtn').dataset.sync = backupDue() ? 'remind' : ''; localBackup.soon(); },
  async romHash(rec) {
    if (rec.sha1 && HASH40.test(rec.sha1)) return rec.sha1;
    const hash = await sha1Hex(rec.bytes);
    rec.sha1 = hash;
    await dbOp('readwrite', s => { const g = s.get(rec.name); g.onsuccess = () => { if (g.result) s.put({ ...g.result, sha1: hash }); }; });
    return hash;
  },
  metaOf(rec) { const m = {}; for (const k of META_KEYS) if (rec[k] != null) m[k] = rec[k]; return m; }
};
function mergeLocalAch(remote) {
  let changed = false;
  for (const [id, ts] of Object.entries((remote && remote.chimi) || {})) if (!achData.chimi[id] || achData.chimi[id] > ts) { achData.chimi[id] = ts; changed = true; }
  for (const [id, r] of Object.entries((remote && remote.ra) || {})) if (!achData.ra[id]) { achData.ra[id] = r; changed = true; }
  return changed;
}
function mergeRemoteProgress(remote) {
  if (mergeLocalAch(remote.achievements)) pref.setJson('achievements', achData);
  for (const [k, g] of Object.entries((remote.stats && remote.stats.games) || {})) {
    const l = stats.games[k] || (stats.games[k] = { title: g.title, playMs: 0, launches: 0, lastPlayed: 0 });
    l.playMs = Math.max(l.playMs || 0, g.playMs || 0); l.launches = Math.max(l.launches || 0, g.launches || 0); l.lastPlayed = Math.max(l.lastPlayed || 0, g.lastPlayed || 0); if (!l.title) l.title = g.title;
  }
  stats.saves = Math.max(stats.saves || 0, (remote.stats && remote.stats.saves) || 0);
  saveStats();
}

/* ---------------- Backup files ---------------- */
// A backup is { format, v, username, created, keys, gz, data }: data is the
// payload as JSON, gzipped, encrypted when the account has a password, in base64.
const gzip = async bytes => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
const gunzip = async bytes => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
async function romEntries(order) {
  const local = await dbOp('readonly', s => s.getAll());
  const out = [];
  for (const rec of local) out.push({ rec, sha1: await cloud.romHash(rec) });
  if (order) out.sort((a, b) => (gameStat(b.rec.name).lastPlayed || b.rec.savedAt || 0) - (gameStat(a.rec.name).lastPlayed || a.rec.savedAt || 0));
  return out;
}
async function buildBackup(entries) {
  const key = await loadDek();
  if (hasPw() && !key) throw new Error(LOCKED);
  const roms = entries.map(({ rec, sha1 }) => ({ sha1, name: rec.name, added: rec.savedAt || 0, metaAt: rec.metaAt || 0, meta: cloud.metaOf(rec), b64: bytesToB64(new Uint8Array(rec.bytes)) }));
  const payload = { profile: account.profile, achievements: achData, stats: { games: stats.games, saves: stats.saves || 0 }, roms };
  return { format: 'chimiNES-backup', v: 1, username: account.profile.username, created: Date.now(), keys: account.keys || null, gz: true,
    data: bytesToB64(await seal(await gzip(te.encode(JSON.stringify(payload))))) };
}
async function openBackup(file, key) {
  let bytes = await unseal(b64ToBytes(file.data), key);
  if (file.gz) bytes = await gunzip(bytes);
  return JSON.parse(td.decode(bytes));
}
async function exportBackup() {
  const entries = await romEntries(false);
  const file = await buildBackup(entries);
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: 'chimiNES-' + account.profile.username + '-' + new Date().toISOString().slice(0, 10) + '.chimines.json' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  account.exportedAt = Date.now(); pref.set('backupDirty', ''); saveAccount();
  if (entries.length) unlockTrophy('backup');
  return entries.length;
}

async function readBackupFile(file) {
  let f; try { f = JSON.parse(await file.text()); } catch (_) { throw new Error('That isn’t a chimiNES backup file.'); }
  if (!f || f.format !== 'chimiNES-backup' || typeof f.data !== 'string') throw new Error('That isn’t a chimiNES backup file.');
  return f;
}

/* ---------------- Automatic backup in LocalStorage ----------------
   Every change is saved to localStorage (key chimiNES_localBackup) in the same
   format as a backup file. Browsers allow about 5 MB per site there, so the
   profile, trophies and play time always go in, and games are added most
   recently played first until it's full. */
const LS_BACKUP = 'chimiNES_localBackup';
const LS_MAX = 3.5e6; // characters; leaves room under the ~5 MB limit for chimiNES's other settings
const localBackup = {
  timer: null, busy: false, again: false,
  info: () => pref.json('localBackupInfo', null),
  read() { try { const f = JSON.parse(localStorage.getItem(LS_BACKUP) || 'null'); return f && f.format === 'chimiNES-backup' ? f : null; } catch (_) { return null; } },
  soon(ms = 4000) { if (!signedIn()) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.save().catch(() => {}), ms); },
  async save() {
    if (!signedIn()) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      if (hasPw() && !(await loadDek())) return; // locked: keep the last good copy
      const all = await romEntries(true);
      // Estimate each game's share of the file (gzipped, then base64), then take
      // games most recently played first, skipping any that no longer fit.
      const base = (await buildBackup([])).data.length + 4000;
      for (const e of all) if (!e.est) e.est = Math.ceil((await gzip(new Uint8Array(e.rec.bytes))).length * 1.5);
      let pick = [], used = base;
      for (const e of all) if (used + e.est <= LS_MAX) { pick.push(e); used += e.est; }
      let saved = null;
      while (true) {
        const text = JSON.stringify(await buildBackup(pick));
        localStorage.removeItem(LS_BACKUP);
        try {
          if (text.length > LS_MAX && pick.length) throw new Error('too big');
          localStorage.setItem(LS_BACKUP, text); saved = text; break;
        } catch (e) {
          if (!pick.length) throw new Error('This browser’s LocalStorage is full.');
          pick = pick.slice(0, -1); // the estimate was off (or storage is tight): drop the least recent and retry
        }
      }
      const n = pick.length, inSet = new Set(pick);
      pref.setJson('localBackupInfo', { at: Date.now(), games: n, total: all.length, bytes: saved.length, missing: all.filter(e => !inSet.has(e)).map(e => displayName(e.rec)).slice(0, 50) });
      if (n) unlockTrophy('backup');
    } finally {
      this.busy = false;
      const el = document.getElementById('accLocal'); if (el) el.replaceWith(localBackupLine());
      if (this.again) { this.again = false; this.soon(1000); }
    }
  }
};
function localBackupLine() {
  const i = localBackup.info();
  const text = !i ? 'Saving…' : 'Saved in this browser’s LocalStorage ' + ago(i.at) + ': profile, trophies, play time and ' + i.games + ' of ' + i.total + ' game' + (i.total === 1 ? '' : 's') + ' (' + fmtBytes(i.bytes) + ').'
    + (i.missing && i.missing.length ? ' Didn’t fit: ' + i.missing.slice(0, 5).join(', ') + (i.missing.length > 5 ? ' and ' + (i.missing.length - 5) + ' more' : '') + '. Download a backup file to keep those too.' : '');
  return h('p', { class: 'hint', id: 'accLocal', style: 'margin:0 0 12px' }, text);
}
// Adds a backup's games, trophies and play time to this browser (nothing local is removed).
async function applyBackupPayload(payload) {
  mergeRemoteProgress(payload);
  const local = await dbOp('readonly', s => s.getAll());
  const have = new Set(); for (const rec of local) have.add(await cloud.romHash(rec));
  let added = 0;
  for (const r of payload.roms || []) {
    if (have.has(r.sha1)) continue;
    const bytes = b64ToBytes(r.b64);
    if (await sha1Hex(bytes) !== r.sha1) continue;
    let name = r.name || r.sha1 + '.nes', n = 2;
    while (local.some(x => sameRom(x.name, name))) name = stripExt(r.name) + ' (' + n++ + ').nes';
    const rec = { name, bytes: bytes.buffer, savedAt: r.added || Date.now(), sha1: r.sha1, metaAt: r.metaAt || 0 };
    for (const k of META_KEYS) if (r.meta && r.meta[k] != null) rec[k] = r.meta[k];
    await dbOp('readwrite', s => s.put(rec)); local.push(rec); have.add(r.sha1); added++;
  }
  await refreshData();
  return added;
}

/* ------------------------------------------------------------------
   Account dialog: create (password optional), sign in, profile, password
   ------------------------------------------------------------------ */
const accountDialog = $('accountDialog');
let accMode = 'create', accDraftAvatar = undefined, avatarTarget = null;
$('wispUrl').value = pref.get('wispUrl', '');
$('wispUrl').addEventListener('change', () => {
  const v = $('wispUrl').value.trim();
  if (v && !/^wss?:\/\//.test(v)) { toast('The Wisp server URL should start with wss://', 'error'); return; }
  pref.set('wispUrl', v); toast(v ? 'Wisp server saved' : 'Using the default Wisp server', 'ok');
  if (raOn() && romLoaded) raStartGame(currentName);
});
function openAccount(mode) {
  if (mode) accMode = mode;
  accDraftAvatar = undefined;
  releaseAllInput();
  loadDek().catch(() => {}).then(() => { renderAccountDialog(); if (!accountDialog.open) accountDialog.showModal(); });
}
$('accountBtn').addEventListener('click', () => openAccount());
$('accClose').addEventListener('click', () => accountDialog.close());
accountDialog.addEventListener('click', e => { if (e.target === accountDialog) accountDialog.close(); });
$('avatarFile').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { accDraftAvatar = await squareImage(f, 192); if (avatarTarget) avatarTarget(); } catch (err) { toast(errMsg(err), 'error'); }
});
// Profile pictures are cropped to a centered square and stored as a small WebP/JPEG.
function squareImage(file, size) {
  return new Promise((res, rej) => {
    if (!file || !/^image\//.test(file.type)) { rej(new Error('Choose an image file (PNG, JPG, WebP or GIF).')); return; }
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const s = Math.min(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas'); c.width = c.height = size;
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
      x.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      let d = c.toDataURL('image/webp', 0.86); if (!d.startsWith('data:image/webp')) d = c.toDataURL('image/jpeg', 0.88);
      res(d);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That image couldn’t be read.')); };
    img.src = url;
  });
}
function fieldEl(label, input, hint) { return h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('small', { class: 'hint', style: 'margin:0' }, hint) : null); }
function busyBtn(btn, fn) {
  return async (...a) => {
    if (btn.disabled) return;
    btn.disabled = true;
    try { await fn(...a); } finally { btn.disabled = false; }
  };
}
function picPicker(getProfile, onChange) {
  const wrap = h('div', { class: 'acc-pic' });
  const paint = () => {
    const p = { ...getProfile() };
    if (accDraftAvatar !== undefined) p.avatar = accDraftAvatar;
    const av = avatarEl(p, 76); av.title = 'Change picture'; av.addEventListener('click', choose);
    wrap.replaceChildren(av, h('div', { class: 'btns' },
      h('button', { type: 'button', class: 'btn btn-sm', onclick: choose }, svgIcon('image'), p.avatar ? 'Change picture' : 'Add a picture'),
      p.avatar ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => { accDraftAvatar = null; paint(); onChange && onChange(); } }, 'Remove') : null));
  };
  const choose = () => { avatarTarget = () => { paint(); onChange && onChange(); }; $('avatarFile').click(); };
  paint();
  return wrap;
}
function renderAccountDialog() {
  const body = $('accBody');
  const err = h('p', { class: 'acc-err', role: 'alert' });
  const fail = e => { err.textContent = errMsg(e); sfx.play('error', { gesture: false }); };
  if (signedIn()) { renderProfilePane(body, err, fail); return; }
  $('accTitle').textContent = accMode === 'signin' ? 'Restore an account' : 'Create an account';
  const tabs = h('div', { class: 'seg acc-tabs', role: 'tablist' },
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(accMode === 'create'), onclick: () => { accMode = 'create'; renderAccountDialog(); } }, 'Create account'),
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(accMode === 'signin'), onclick: () => { accMode = 'signin'; renderAccountDialog(); } }, 'Restore'));
  if (accMode === 'signin') { renderRestorePane(body, tabs, err, fail); return; }
  // Create
  const user = h('input', { autocomplete: 'username', maxlength: 20, spellcheck: 'false', placeholder: 'letters, numbers, _' });
  const disp = h('input', { autocomplete: 'nickname', maxlength: 40, placeholder: 'Shown to other players' });
  const color = h('input', { type: 'color', value: '#078cff' });
  const pass = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 200, placeholder: 'Optional' });
  const pass2 = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 200, placeholder: 'Type it again' });
  const draft = () => ({ username: user.value || '?', displayName: disp.value || user.value || '?', color: color.value });
  let pic;
  const repaint = () => { const n = picPicker(draft, null); pic.replaceWith(n); pic = n; };
  pic = picPicker(draft, null);
  user.addEventListener('input', repaint); disp.addEventListener('input', repaint); color.addEventListener('input', repaint);
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Create account');
  const form = h('form', { novalidate: true }, err, pic,
    h('div', { class: 'field-row' }, fieldEl('Username', user), fieldEl('Colour', color)),
    fieldEl('Display name', disp),
    h('div', { class: 'field-row', style: 'grid-template-columns:1fr 1fr' }, fieldEl('Password', pass), fieldEl('Confirm password', pass2)),
    h('p', { class: 'hint', style: 'margin:-6px 2px 14px' }, 'The password is optional. It encrypts your backup files, and you need it to restore them. It can’t be recovered if you forget it.'),
    btn);
  form.addEventListener('submit', busyBtn(btn, async e => {
    e.preventDefault(); err.textContent = '';
    const u = user.value.trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(u)) { fail(new Error('Pick a username of 3–20 letters, numbers or underscores.')); user.focus(); return; }
    if (pass.value && pass.value.length < 6) { fail(new Error('Passwords need at least 6 characters.')); pass.focus(); return; }
    if (pass.value !== pass2.value) { fail(new Error('The two passwords don’t match.')); pass2.focus(); return; }
    try {
      const now = Date.now();
      account.profile = { username: u, displayName: disp.value.trim() || u, color: color.value, avatar: accDraftAvatar || null, bio: '', created: now, updated: now };
      if (pass.value) { const raw = crypto.getRandomValues(new Uint8Array(32)); account.keys = await wrapKey(pass.value, raw); await setDek(raw); }
      saveAccount(); accDraftAvatar = undefined;
      unlockTrophy('account'); if (account.profile.avatar) unlockTrophy('avatar'); if (hasPw()) unlockTrophy('password');
      toast('Account created. Hi, ' + account.profile.displayName + '!', 'ok', 'acct'); localBackup.soon(500);
      renderAccountDialog(); npFillName();
    } catch (e2) { fail(e2); }
  }));
  body.replaceChildren(tabs, h('p', { class: 'note', style: 'margin:0 0 14px;font-size:13px' }, 'Accounts are optional and live in this browser. You get a profile for netplay, and your games, game details, trophies and play time are backed up automatically in this browser’s LocalStorage. You can also download a backup file that restores on any device.'), form);
}
function renderRestorePane(body, tabs, err, fail) {
  const saved = localBackup.read();
  const src = saved ? pref.get('restoreFrom', 'local') : 'file';
  const pick = saved ? h('div', { class: 'seg', role: 'radiogroup', style: 'margin-bottom:14px' },
    ...[['local', 'From this browser'], ['file', 'From a backup file']].map(([k, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(src === k), 'aria-selected': String(src === k), onclick: () => { pref.set('restoreFrom', k); renderAccountDialog(); } }, label))) : null;
  const pass = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 200, placeholder: 'Only if the account has one' });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Restore account');
  const fileIn = h('input', { type: 'file', accept: '.json,application/json' });
  const form = h('form', { novalidate: true }, err,
    src === 'local' ? h('p', { class: 'hint', style: 'margin:0 0 12px' }, 'LocalStorage has a backup of @' + saved.username + ' from ' + ago(saved.created) + '.') : fieldEl('Backup file', fileIn, 'A .chimines.json file from Account → Download backup file.'),
    fieldEl('Account password', pass), btn);
  form.addEventListener('submit', busyBtn(btn, async e => {
    e.preventDefault(); err.textContent = '';
    try {
      let file;
      if (src === 'local') file = localBackup.read();
      else { const f = fileIn.files && fileIn.files[0]; if (!f) throw new Error('Choose a backup file.'); file = await readBackupFile(f); }
      if (!file) throw new Error('The backup is gone from LocalStorage.');
      let raw = null;
      if (file.keys) { if (!pass.value) { pass.focus(); throw new Error('This backup is encrypted. Enter the account password.'); } raw = await unwrapKey(file.keys, pass.value); }
      const key = raw ? await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']) : null;
      const payload = await openBackup(file, key);
      if (!payload || !payload.profile) throw new Error('The backup is missing its profile.');
      account.profile = payload.profile; account.keys = file.keys || null; account.exportedAt = src === 'local' ? (account.exportedAt || 0) : (file.created || Date.now());
      await setDek(raw); saveAccount();
      const added = await applyBackupPayload(payload);
      if (src === 'file') pref.set('backupDirty', ''); renderAccountButton(); localBackup.soon(500);
      toast('Welcome back, ' + account.profile.displayName + '! ' + added + ' game' + (added === 1 ? '' : 's') + ' restored.', 'ok', 'acct');
      renderAccountDialog(); npFillName(); if (view === 'trophies') renderTrophies();
    } catch (e2) { fail(e2); }
  }));
  body.replaceChildren(tabs, h('p', { class: 'note', style: 'margin:0 0 14px;font-size:13px' }, 'Restore an account from its backup. Its games, trophies and play time are added to this browser; nothing here is removed.'), ...(pick ? [pick] : []), form);
}
function renderProfilePane(body, err, fail) {
  const p = account.profile;
  $('accTitle').textContent = 'Your account';
  const unlocked = Object.keys(achData.chimi).length + Object.keys(achData.ra).length;
  const raPts = Object.values(achData.ra).reduce((s, r) => s + (r.points || 0), 0);
  const hero = h('div', { class: 'acc-hero' }, avatarEl(p, 72), h('div', { style: 'min-width:0' },
    h('h3', {}, p.displayName), h('div', { class: 'handle' }, '@' + p.username),
    p.bio ? h('p', { class: 'bio' }, p.bio) : null));
  const chips = h('div', { class: 'acc-stats' },
    h('span', { class: 'chip' }, svgIcon('trophy'), ' ' + unlocked + (unlocked === 1 ? ' trophy' : ' trophies')),
    raPts ? h('span', { class: 'chip' }, raPts + ' RA points') : null,
    h('span', { class: 'chip' }, fmtTime(totalPlayMs()) + ' played'),
    h('span', { class: 'chip' }, hasPw() ? '\u{1F512} Encrypted backups' : 'No password'));

  // Unlock (the key is missing from this browser's storage)
  let unlock = null;
  if (hasPw() && !dek) {
    const pw = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 200 });
    const ub = h('button', { class: 'btn btn-primary', type: 'submit' }, svgIcon('lock'), 'Unlock');
    unlock = h('form', { novalidate: true, class: 'acc-section' }, h('span', { class: 'flabel' }, 'Unlock backups'),
      h('p', { class: 'hint', style: 'margin:0 0 12px' }, 'This browser no longer has your backup key. Enter your password to make encrypted backups again.'), fieldEl('Password', pw), ub);
    unlock.addEventListener('submit', busyBtn(ub, async e => {
      e.preventDefault(); err.textContent = '';
      try { await setDek(await unwrapKey(account.keys, pw.value)); toast('Backups unlocked', 'ok', 'acct'); renderAccountDialog(); localBackup.soon(500); } catch (e2) { fail(e2); }
    }));
  }

  // Backup
  const backup = h('div', { class: 'acc-section' }, h('span', { class: 'flabel' }, 'Backup'));
  const fileBtn = h('button', { class: 'btn btn-sm', type: 'button' }, svgIcon('save'), 'Download backup file');
  fileBtn.addEventListener('click', busyBtn(fileBtn, async () => {
    err.textContent = '';
    try { const n = await exportBackup(); toast('Backup file downloaded (' + n + ' game' + (n === 1 ? '' : 's') + (hasPw() ? ', encrypted' : '') + ')', 'ok', 'acct'); renderAccountDialog(); }
    catch (e2) { fail(e2); }
  }));
  const changed = pref.get('backupDirty', '') === '1';
  backup.append(
    localBackupLine(),
    h('p', { class: 'hint', style: 'margin:0 0 12px' }, 'LocalStorage is erased if this browser’s site data is cleared, so also download a backup file now and then. It holds all your games, and you can restore it on any device from Account → Restore. ' + (hasPw() ? 'Backups are encrypted with your password.' : 'Set a password below to encrypt backups.')),
    h('div', { class: 'inline-actions' }, fileBtn),
    h('p', { class: 'hint', style: 'margin:10px 0 0' }, account.exportedAt ? 'Last backup file: ' + ago(account.exportedAt) + (changed ? ' · there are changes since then' : ' · up to date') : 'No backup file downloaded yet'));
  // Profile
  const disp = h('input', { maxlength: 40, value: p.displayName || '' });
  const bio = h('textarea', { rows: 3, maxlength: 300, placeholder: 'Favourite games, what you’re playing, anything.' }); bio.value = p.bio || '';
  const color = h('input', { type: 'color', value: p.color || '#078cff' });
  const pic = picPicker(() => ({ ...p, displayName: disp.value || p.username, color: color.value }), null);
  const saveBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save profile');
  const profForm = h('form', { novalidate: true, class: 'acc-section' }, h('span', { class: 'flabel' }, 'Profile'), pic,
    h('div', { class: 'field-row' }, fieldEl('Display name', disp), fieldEl('Colour', color)), fieldEl('About you', bio), saveBtn);
  profForm.addEventListener('submit', busyBtn(saveBtn, async e => {
    e.preventDefault(); err.textContent = '';
    const next = { ...p, displayName: disp.value.trim().slice(0, 40) || p.username, bio: bio.value.trim().slice(0, 300), color: /^#[0-9a-f]{6}$/i.test(color.value) ? color.value : p.color, updated: Date.now() };
    if (accDraftAvatar !== undefined) next.avatar = accDraftAvatar;
    account.profile = next; saveAccount(); accDraftAvatar = undefined;
    if (next.avatar) unlockTrophy('avatar');
    toast('Profile saved', 'ok', 'acct'); cloud.changed(); renderAccountDialog(); npFillName(); npAnnounceProfile();
  }));

  // Password
  const cur = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 200 });
  const np1 = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 200 });
  const np2 = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 200 });
  const pwBtn = h('button', { class: 'btn', type: 'submit' }, svgIcon('lock'), hasPw() ? 'Change password' : 'Set password');
  const pwForm = h('form', { novalidate: true, class: 'acc-section' }, h('span', { class: 'flabel' }, 'Password'),
    hasPw() ? fieldEl('Current password', cur) : h('p', { class: 'hint', style: 'margin:0 0 12px' }, 'Set a password to encrypt your backups. You’ll need it to restore them, and it can’t be recovered if you forget it. Files you already downloaded stay unencrypted.'),
    h('div', { class: 'field-row', style: 'grid-template-columns:1fr 1fr' }, fieldEl('New password', np1), fieldEl('Confirm', np2)), pwBtn);
  pwForm.addEventListener('submit', busyBtn(pwBtn, async e => {
    e.preventDefault(); err.textContent = '';
    if (np1.value.length < 6) { fail(new Error('Passwords need at least 6 characters.')); np1.focus(); return; }
    if (np1.value !== np2.value) { fail(new Error('The two passwords don’t match.')); np2.focus(); return; }
    try {
      const had = hasPw();
      let raw;
      if (had) raw = await unwrapKey(account.keys, cur.value);
      else raw = crypto.getRandomValues(new Uint8Array(32));
      account.keys = await wrapKey(np1.value, raw); await setDek(raw); saveAccount(); unlockTrophy('password');
      toast(had ? 'Password changed. Older backup files still open with the old password.' : 'Password set. Backups are now encrypted.', 'ok', 'acct'); renderAccountDialog(); localBackup.soon(300);
    } catch (e2) { fail(e2); }
  }));

  // Sign out / delete
  const out = h('button', { class: 'btn', type: 'button' }, 'Sign out');
  out.addEventListener('click', () => {
    const backed = !!account.exportedAt || !!localBackup.read();
    if (!confirm(backed ? 'Sign out of @' + p.username + '? Your games, trophies and play time stay in this browser. You can restore the account from its backup' + (hasPw() ? ' with your password.' : '.')
      : '@' + p.username + ' has no backup, so you can’t restore it after signing out. Your games stay in this browser. Sign out anyway?')) return;
    clearAccount(); toast('Signed out. Your games stay in this browser.', 'info', 'acct'); accMode = 'signin'; renderAccountDialog(); npFillName();
  });
  const delPw = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 200, placeholder: 'Your password' });
  const del = h('button', { class: 'btn btn-ghost danger', type: 'button' }, svgIcon('trash'), 'Delete account');
  del.addEventListener('click', busyBtn(del, async () => {
    err.textContent = '';
    try {
      if (hasPw()) await unwrapKey(account.keys, delPw.value);
      if (!confirm('Delete @' + p.username + ' and its LocalStorage backup? Games in this browser are kept, and backup files you downloaded still restore it. This can’t be undone.')) return;
      localStorage.removeItem(LS_BACKUP); pref.setJson('localBackupInfo', null);
      clearAccount(); toast('Account deleted', 'info', 'acct'); accMode = 'create'; renderAccountDialog(); npFillName();
    } catch (e2) { fail(e2); }
  }));
  const danger = h('div', { class: 'acc-section' }, h('span', { class: 'flabel' }, 'Account'),
    h('div', { class: 'inline-actions' }, out, hasPw() ? delPw : null, del));
  delPw.className = 'text-input plain'; delPw.style.cssText = 'height:36px;max-width:180px';
  body.replaceChildren(hero, chips, err, ...(unlock ? [unlock] : []), backup, profForm, pwForm, danger);
}

/* ------------------------------------------------------------------
   RetroAchievements: login, game lookup, rcheevos-style trigger runtime
   ------------------------------------------------------------------ */
const RA = {
  cfg: pref.json('ra', null), game: null, loading: 0, frameNo: 0, pingTimer: null,
  cur: new Uint8Array(0x10000), prev: new Uint8Array(0x10000), prior: new Map(), priorWatch: []
};
const raOn = () => !!(RA.cfg && RA.cfg.token && pref.bool('raEnabled', true));
const RA_URL = 'https://retroachievements.org/dorequest.php';
async function raCall(params) {
  let res, text = '';
  try {
    const lc = await withTimeout(loadCurl(), 30000, 'Loading libcurl.js');
    res = await withTimeout(lc.fetch(RA_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'chimiNES/2.0 (JSNES) rcheevos/12.0' }, body: new URLSearchParams(params).toString() }), 30000, 'The request');
    text = await res.text();
  } catch (e) { throw new Error('Couldn’t reach RetroAchievements through the Wisp proxy (' + errMsg(e) + '). Try again, or pick another Wisp server under Account → Advanced.'); }
  let data = null; try { data = JSON.parse(text); } catch (_) {}
  if (!data) throw new Error('RetroAchievements sent an unreadable reply (' + res.status + ').');
  if (data.Success === false || !res.ok) {
    const e = new Error(data.Error || data.error || 'RetroAchievements refused the request (' + res.status + ').'); e.code = data.Code;
    if (/token|credentials|login/i.test(e.message) && params.r !== 'login2') { RA.cfg = null; pref.setJson('ra', null); toast('RetroAchievements signed you out. Sign in again on the Trophies page.', 'error'); }
    throw e;
  }
  return data;
}
async function raLogin(user, password) {
  const d = await raCall({ r: 'login2', u: user, p: password });
  RA.cfg = { user: d.User, token: d.Token, score: d.Score || 0, softScore: d.SoftcoreScore || 0, avatar: d.AvatarUrl || null };
  pref.setJson('ra', RA.cfg);
  unlockTrophy('ra-link');
  if (romLoaded && nes) raStartGame(currentName);
}
function raLogout() { RA.cfg = null; pref.setJson('ra', null); raStopGame(); renderTrophies(); }
function raStopGame() { RA.game = null; RA.loading++; clearInterval(RA.pingTimer); RA.pingTimer = null; }
// The RetroAchievements hash for NES: MD5 of the ROM without its 16-byte iNES header.
const raHashOf = bytes => md5(bytes[0] === 0x4e && bytes[1] === 0x45 && bytes[2] === 0x53 && bytes[3] === 0x1a ? bytes.subarray(16) : bytes);
const raSetsCache = () => pref.json('raSets', {});
async function raStartGame(name) {
  raStopGame();
  if (!raOn()) { if (view === 'trophies') renderTrophies(); return; }
  const token = RA.loading;
  const rec = romByName(name);
  const bytes = rec && rec.bytes ? new Uint8Array(rec.bytes) : (np.rom && sameRom(np.romName, name) ? np.rom : null);
  if (!bytes) return;
  const hash = raHashOf(bytes);
  RA.game = { id: 0, hash, name, loading: true, list: [] };
  if (view === 'trophies') renderTrophies();
  try {
    const { user, token: t } = RA.cfg;
    const g = await raCall({ r: 'gameid', m: hash });
    if (token !== RA.loading) return;
    if (!g.GameID) { RA.game = { id: 0, hash, name, loading: false, list: [] }; if (view === 'trophies') renderTrophies(); return; }
    const [p, s] = await Promise.all([raCall({ r: 'patch', u: user, t, g: g.GameID }), raCall({ r: 'startsession', u: user, t, g: g.GameID, h: 0, m: hash, l: '12.0' })]);
    if (token !== RA.loading) return;
    const done = new Set([...(s.Unlocks || []), ...(s.HardcoreUnlocks || [])].map(u => Number(u.ID)));
    const pd = p.PatchData || {};
    const list = (pd.Achievements || []).filter(a => Number(a.Flags) === 3).map(a => {
      const item = { id: Number(a.ID), title: a.Title || '', desc: a.Description || '', points: Number(a.Points) || 0,
        badge: a.BadgeURL || ('https://media.retroachievements.org/Badge/' + a.BadgeName + '.png'),
        lockedBadge: a.BadgeLockedURL || ('https://media.retroachievements.org/Badge/' + a.BadgeName + '_lock.png'),
        unlocked: done.has(Number(a.ID)), trigger: null, error: null };
      if (done.has(item.id) && !achData.ra[item.id]) achData.ra[item.id] = { unlockedAt: Date.now(), gameId: pd.ID, game: pd.Title, title: item.title, description: item.desc, points: item.points, badge: item.badge };
      if (!item.unlocked) { try { item.trigger = raParseTrigger(String(a.MemAddr || '')); } catch (e) { item.error = errMsg(e); } }
      return item;
    });
    saveAch();
    RA.prior.clear(); RA.priorWatch = [];
    for (const a of list) if (a.trigger) raWatchPriors(a.trigger);
    RA.game = { id: pd.ID, title: pd.Title, icon: pd.ImageIconURL || null, hash, name, loading: false, list };
    const cache = raSetsCache();
    cache[pd.ID] = { title: pd.Title, icon: pd.ImageIconURL || null, list: list.map(({ id, title, desc, points, badge, lockedBadge }) => ({ id, title, desc, points, badge, lockedBadge })), seen: Date.now() };
    const keys = Object.keys(cache).sort((a, b) => cache[b].seen - cache[a].seen); for (const k of keys.slice(40)) delete cache[k];
    pref.setJson('raSets', cache);
    RA.cur.fill(0); RA.prev.fill(0); RA.frameNo = 0;
    const got = list.filter(a => a.unlocked).length;
    toast('RetroAchievements: ' + pd.Title + ' · ' + got + ' of ' + list.length + ' unlocked', 'info', 'ra', 3600);
    RA.pingTimer = setInterval(() => { if (RA.game && RA.game.id && raOn()) raCall({ r: 'ping', u: RA.cfg.user, t: RA.cfg.token, g: RA.game.id }).catch(() => {}); }, 120000);
    raFlushPending();
  } catch (e) {
    if (token !== RA.loading) return;
    RA.game = { id: 0, hash, name, loading: false, list: [], error: errMsg(e) };
    toast('RetroAchievements: ' + errMsg(e), 'error', 'ra');
  }
  if (view === 'trophies') renderTrophies();
}
async function raAward(a) {
  a.unlocked = true; a.trigger = null;
  const g = RA.game;
  achData.ra[a.id] = { unlockedAt: Date.now(), gameId: g.id, game: g.title, title: a.title, description: a.desc, points: a.points, badge: a.badge };
  saveAch();
  achPopup({ kind: 'Achievement unlocked', title: a.title, desc: a.desc, badge: a.badge, points: a.points });
  unlockTrophy('ra-first'); if (Object.keys(achData.ra).length >= 10) unlockTrophy('ra-10');
  const job = { a: a.id, m: g.hash, at: Date.now() };
  try { await raSendAward(job); }
  catch (e) {
    const q = pref.json('raPending', []); q.push(job); pref.setJson('raPending', q.slice(-200));
    toast('Achievement saved; it will be sent to RetroAchievements later (' + errMsg(e) + ')', 'error', 'ra');
  }
}
async function raSendAward(job) {
  const { user, token } = RA.cfg;
  const params = { r: 'awardachievement', u: user, t: token, a: job.a, h: 0, m: job.m };
  const secs = Math.floor((Date.now() - job.at) / 1000);
  if (secs > 10) { params.o = secs; params.v = md5(String(job.a) + user + '0' + String(job.a) + String(secs)); }
  else params.v = md5(String(job.a) + user + '0');
  try { await raCall(params); }
  catch (e) { if (/already/i.test(errMsg(e))) return; throw e; }
}
async function raFlushPending() {
  const q = pref.json('raPending', []); if (!q.length || !raOn()) return;
  const left = [];
  for (const job of q) { try { await raSendAward(job); } catch (_) { left.push(job); } }
  pref.setJson('raPending', left);
}

// ---- trigger parser (MemAddr syntax) ----
const RA_SIZE = { h: 8, x: 32, w: 24, m: 'b0', n: 'b1', o: 'b2', p: 'b3', q: 'b4', r: 'b5', s: 'b6', t: 'b7', l: 'lo', u: 'hi', k: 'bc', g: '32be', i: '16be', j: '24be' };
const RA_CMP = new Set(['=', '!=', '<', '<=', '>', '>=']);
const RA_MOD = new Set(['*', '/', '&', '^', '%', '+', '-']);
function raParseTrigger(src) {
  let i = 0;
  const s = src, fail = m => { throw new Error(m + ' (at ' + i + ')'); };
  const num = re => { const m = re.exec(s.slice(i)); if (!m) fail('Bad number'); i += m[0].length; return m[0]; };
  function operand() {
    const c = s[i];
    if (c === '{') { const e = s.indexOf('}', i); if (e < 0) fail('Bad variable'); const n = s.slice(i + 1, e).toLowerCase(); i = e + 1; if (n === 'recall') return { k: 'recall' }; fail('Unsupported variable'); }
    if (c === 'h' || c === 'H') { i++; return { k: 'c', v: parseInt(num(/^[0-9a-f]+/i), 16) >>> 0 }; }
    if ((c === 'f' || c === 'F') && !/[a-z]/i.test(s[i + 1] || '')) { i++; return { k: 'c', v: parseFloat(num(/^[-+]?\d+(\.\d+)?/)) }; }
    if (c === 'v' || c === 'V') { i++; return { k: 'c', v: parseInt(num(/^[-+]?\d+/), 10) }; }
    if (c === '+' || c === '-') return { k: 'c', v: parseInt(num(/^[-+]\d+/), 10) };
    if (/[0-9]/.test(c) && !(c === '0' && /[xX]/.test(s[i + 1] || ''))) return { k: 'c', v: Number(num(/^\d+/)) >>> 0 };
    let type = 'v';
    if (/[dpb~]/i.test(c)) { type = c.toLowerCase(); i++; }
    if ((s[i] === 'f' || s[i] === 'F')) fail('Floating-point memory isn’t used on the NES');
    if (!(s[i] === '0' && /[xX]/.test(s[i + 1] || ''))) fail('Bad operand');
    i += 2;
    let size;
    if (s[i] === ' ') { size = 16; i++; }
    else if (RA_SIZE[(s[i] || '').toLowerCase()] && !/[0-9a-f]/i.test(s[i]) ) { size = RA_SIZE[s[i].toLowerCase()]; i++; }
    else size = 16;
    return { k: 'm', type, size, addr: parseInt(num(/^[0-9a-f]+/i), 16) };
  }
  function condition() {
    const c = { flag: '', op1: null, op: null, op2: null, req: 0, hits: 0 };
    if (/[a-z]/i.test(s[i] || '') && s[i + 1] === ':') { c.flag = s[i].toUpperCase(); i += 2; }
    c.op1 = operand();
    const two = s.slice(i, i + 2), one = s[i];
    if (two === '!=' || two === '<=' || two === '>=' || two === '==') { c.op = two === '==' ? '=' : two; i += 2; }
    else if (one && ('=<>' + '*/&^%+-').includes(one)) { c.op = one; i++; }
    if (c.op) c.op2 = operand();
    if (s[i] === '(' || s[i] === '.') { const close = s[i] === '(' ? ')' : '.'; i++; c.req = Number(num(/^\d+/)); if (s[i] !== close) fail('Bad hit count'); i++; }
    return c;
  }
  const groups = [];
  let cur = [];
  if (s.length) {
    while (i <= s.length) {
      if (s[i] === 'S' && i === 0) { groups.push(cur); cur = []; i++; continue; }
      cur.push(condition());
      if (i >= s.length) break;
      if (s[i] === '_') { i++; continue; }
      if (s[i] === 'S') { groups.push(cur); cur = []; i++; continue; }
      fail('Unexpected “' + s[i] + '”');
    }
  }
  groups.push(cur);
  // Classify like rcheevos: whole chains (combining + final condition) go into pause / reset / hit-target / measured / other.
  const COMBINE = new Set(['A', 'B', 'I', 'C', 'D', 'N', 'O', 'K', 'Z']);
  const build = list => {
    const g = { pause: [], reset: [], hit: [], measured: [], other: [], paused: false, all: list };
    let chain = [];
    for (const c of list) {
      chain.push(c);
      if (COMBINE.has(c.flag)) continue;
      const cls = c.flag === 'P' ? 'pause' : c.flag === 'R' ? 'reset' : (c.flag === 'M' || c.flag === 'Q' || c.flag === 'G') ? 'measured' : c.req ? 'hit' : 'other';
      g[cls].push(...chain); chain = [];
    }
    g.other.push(...chain);
    return g;
  };
  const all = groups.map(build);
  return { core: all[0], alts: all.slice(1), state: 'waiting', hasHits: false, measured: 0, target: 0 };
}
function raWatchPriors(trig) {
  for (const g of [trig.core, ...trig.alts]) for (const c of g.all) for (const op of [c.op1, c.op2]) if (op && op.k === 'm' && op.type === 'p') RA.priorWatch.push(op);
}
// ---- memory ----
function raSnapshot() {
  const m = nes.cpu.mem, t = RA.prev; RA.prev = RA.cur; RA.cur = t;
  for (let a = 0; a < 0x800; a++) t[a] = m[a];
  for (let a = 0x6000; a < 0x8000; a++) t[a] = m[a];
}
function raByte(snap, a) {
  a &= 0xffff;
  if (a < 0x2000) return snap[a & 0x7ff];
  if (a >= 0x6000 && a < 0x8000) return snap[a];
  if (a >= 0x8000) return nes.cpu.mem[a] & 255;
  return 0;
}
function raSized(snap, a, size) {
  const b = x => raByte(snap, a + x);
  switch (size) {
    case 8: return b(0);
    case 16: return b(0) | (b(1) << 8);
    case 24: return b(0) | (b(1) << 8) | (b(2) << 16);
    case 32: return (b(0) | (b(1) << 8) | (b(2) << 16) | (b(3) << 24)) >>> 0;
    case '16be': return (b(0) << 8) | b(1);
    case '24be': return (b(0) << 16) | (b(1) << 8) | b(2);
    case '32be': return ((b(0) << 24) | (b(1) << 16) | (b(2) << 8) | b(3)) >>> 0;
    case 'lo': return b(0) & 15;
    case 'hi': return b(0) >> 4;
    case 'bc': { let v = b(0), n = 0; while (v) { n += v & 1; v >>= 1; } return n; }
    default: return (b(0) >> Number(size[1])) & 1; // b0..b7
  }
}
const RA_MASK = { 8: 0xff, 16: 0xffff, 24: 0xffffff, 32: 0xffffffff, '16be': 0xffff, '24be': 0xffffff, '32be': 0xffffffff, lo: 15, hi: 15, bc: 15 };
function raPriorOf(op, addr) {
  const key = op.size + ':' + addr;
  let e = RA.prior.get(key);
  const v = raSized(RA.cur, addr, op.size);
  if (!e) { e = { last: v, prior: 0, frame: RA.frameNo }; RA.prior.set(key, e); return 0; }
  if (e.frame !== RA.frameNo) { e.frame = RA.frameNo; if (v !== e.last) { e.prior = e.last; e.last = v; } }
  return e.prior;
}
function raRead(op, off, es) {
  if (!op) return 0;
  if (op.k === 'c') return op.v;
  if (op.k === 'recall') return es.recall;
  const addr = (op.addr + off) >>> 0;
  switch (op.type) {
    case 'd': return raSized(RA.prev, addr, op.size);
    case 'p': return raPriorOf(op, addr);
    case 'b': { let v = raSized(RA.cur, addr, op.size), out = 0, mul = 1; while (v) { out += (v & 15) * mul; mul *= 10; v >>>= 4; } return out; }
    case '~': return (~raSized(RA.cur, addr, op.size) & (RA_MASK[op.size] != null ? RA_MASK[op.size] : 1)) >>> 0;
    default: return raSized(RA.cur, addr, op.size);
  }
}
function raModify(c, v1, off, es) {
  if (!c.op || !RA_MOD.has(c.op)) return v1;
  const v2 = raRead(c.op2, off, es);
  switch (c.op) {
    case '*': return v1 * v2;
    case '/': return v2 ? Math.floor(v1 / v2) : 0;
    case '&': return (v1 & v2) >>> 0;
    case '^': return (v1 ^ v2) >>> 0;
    case '%': return v2 ? v1 % v2 : 0;
    case '+': return v1 + v2;
    case '-': return v1 - v2;
  }
  return v1;
}
function raCompare(a, b, op) {
  switch (op) { case '=': return a === b; case '!=': return a !== b; case '<': return a < b; case '<=': return a <= b; case '>': return a > b; case '>=': return a >= b; }
  return a !== 0;
}
// ---- condition evaluation (mirrors rcheevos' rc_condset.c) ----
function raNoAddHits(c, valid, es) {
  if (es.resetNext) { es.wasCondReset = es.wasCondReset || c.hits !== 0; c.hits = 0; valid = false; }
  else {
    valid = (valid && es.andNext) || es.orNext;
    if (valid) {
      es.hasHits = true;
      if (!c.req) c.hits++;
      else if (c.hits < c.req) { c.hits++; valid = c.hits === c.req; }
    } else if (c.hits > 0) { es.hasHits = true; valid = c.hits === c.req; }
  }
  es.andNext = true; es.orNext = false;
  return valid;
}
function raTotalHits(c, es) { let t = c.hits; if (c.req) t = Math.max(0, c.hits + es.addHits); es.addHits = 0; return t; }
function raEvalCond(c, valid, es) {
  let v = raNoAddHits(c, valid, es);
  if (es.addHits !== 0 && c.req) v = raTotalHits(c, es) >= c.req;
  es.resetNext = false;
  return v;
}
function raRun(list, es, shortCircuit) {
  let acc = 0, addr = 0;
  for (const c of list) {
    const off = addr; addr = 0;
    const v1 = raRead(c.op1, off, es);
    if (c.flag === 'I') { addr = raModify(c, v1, off, es) >>> 0; continue; }
    if (c.flag === 'A') { acc += raModify(c, v1, off, es); continue; }
    if (c.flag === 'B') { acc -= raModify(c, v1, off, es); continue; }
    if (c.flag === 'K') { es.recall = acc + raModify(c, v1, off, es); acc = 0; continue; }
    const left = acc + (c.op && RA_MOD.has(c.op) ? raModify(c, v1, off, es) : v1); acc = 0;
    const valid = c.op && RA_CMP.has(c.op) ? raCompare(left, raRead(c.op2, off, es), c.op) : left !== 0;
    switch (c.flag) {
      case 'P': {
        const v = raEvalCond(c, valid, es);
        if (v) { es.isPaused = true; es.isTrue = es.isPrimed = false; es.stop = true; }
        else if (!c.req) c.hits = 0;
        break;
      }
      case 'R': { if (raEvalCond(c, valid, es)) { es.isTrue = es.isPrimed = false; es.wasReset = true; es.stop = true; } break; }
      case 'T': { es.isTrue = raEvalCond(c, valid, es) && es.isTrue; break; }
      case 'M': case 'G': {
        if (!c.req) { const v = raEvalCond(c, valid, es); es.isTrue = es.isTrue && v; es.isPrimed = es.isPrimed && v; es.measured = left; es.target = c.op2 && c.op2.k === 'c' ? c.op2.v : 0; es.fromHits = false; }
        else { raNoAddHits(c, valid, es); const t = raTotalHits(c, es), v = t >= c.req; es.isTrue = es.isTrue && v; es.isPrimed = es.isPrimed && v; es.measured = t; es.target = c.req; es.fromHits = true; es.resetNext = false; }
        break;
      }
      case 'Q': { const v = raEvalCond(c, valid, es); es.isTrue = es.isTrue && v; es.isPrimed = es.isPrimed && v; es.canMeasure = es.canMeasure && v; break; }
      case 'C': raNoAddHits(c, valid, es); es.addHits += c.hits; es.resetNext = false; break;
      case 'D': raNoAddHits(c, valid, es); es.addHits -= c.hits; es.resetNext = false; break;
      case 'Z': es.resetNext = raNoAddHits(c, valid, es); break;
      case 'N': es.andNext = raNoAddHits(c, valid, es); break;
      case 'O': es.orNext = raNoAddHits(c, valid, es); break;
      default: { const v = raEvalCond(c, valid, es); es.isTrue = es.isTrue && v; es.isPrimed = es.isPrimed && v; }
    }
    if (es.stop && shortCircuit) break;
  }
}
function raTestGroup(g, es) {
  Object.assign(es, { measured: null, target: 0, fromHits: false, addHits: 0, isTrue: true, isPrimed: true, isPaused: false, canMeasure: true, andNext: true, orNext: false, resetNext: false, stop: false });
  if (g.pause.length) { raRun(g.pause, es, true); g.paused = es.isPaused; if (g.paused) return false; }
  if (g.reset.length) { es.stop = false; raRun(g.reset, es, false); }
  if (g.hit.length && !es.wasReset) raRun(g.hit, es, false);
  if (g.measured.length) {
    if (es.wasReset) for (const c of g.measured) c.hits = 0;
    raRun(g.measured, es, false);
    if (es.measured != null && (!es.canMeasure || (es.fromHits && es.wasReset))) es.measured = 0;
  }
  if (g.other.length && (es.isTrue || !es.wasReset)) raRun(g.other, es, false);
  return es.isTrue;
}
function raResetHits(t) { for (const g of [t.core, ...t.alts]) for (const c of g.all) c.hits = 0; }
function raTestTrigger(t) {
  if (t.state === 'triggered') return 'inactive';
  const es = { wasReset: false, hasHits: false, wasCondReset: false, recall: 0 };
  let ret = raTestGroup(t.core, es), paused = es.isPaused, primed = es.isPrimed;
  let measured = es.measured, target = es.target;
  if (t.alts.length) {
    let sub = false, subPaused = true, subPrimed = false;
    for (const g of t.alts) {
      if (raTestGroup(g, es)) sub = true;
      subPaused = subPaused && es.isPaused; subPrimed = subPrimed || es.isPrimed;
      if (es.measured != null && (measured == null || es.measured > measured)) { measured = es.measured; target = es.target; }
    }
    ret = ret && sub; primed = primed && subPrimed; paused = paused || subPaused;
  }
  if (!paused && measured != null) { t.measured = measured; t.target = target; }
  if (es.wasReset) {
    raResetHits(t);
    if (t.hasHits) { t.hasHits = false; if (t.state === 'primed') t.state = 'active'; return 'reset'; }
    es.hasHits = false; primed = false;
  } else if (ret) {
    if (t.state === 'waiting') { raResetHits(t); t.hasHits = false; return 'waiting'; }
    t.state = 'triggered'; return 'triggered';
  }
  t.hasHits = es.hasHits;
  t.state = paused ? 'paused' : primed ? 'primed' : 'active';
  return t.state;
}
// Runs after every emulated frame.
function raFrame() {
  const g = RA.game;
  if (!g || !g.list.length || !nes || !nes.cpu) return;
  RA.frameNo++;
  raSnapshot();
  if (RA.frameNo < 2) return; // need one frame of history for deltas
  for (const op of RA.priorWatch) raPriorOf(op, op.addr);
  if (cheatsActive()) return; // achievements pause while cheats are on
  for (const a of g.list) {
    if (a.unlocked || !a.trigger) continue;
    if (raTestTrigger(a.trigger) === 'triggered') raAward(a);
  }
}
const cheatsActive = () => (typeof genieCheats !== 'undefined' && genieCheats.length > 0) || (typeof ramCheats !== 'undefined' && ramCheats.size > 0);

/* ---------------- Trophies page ---------------- */
function trophyCard({ got, badge, icon, title, desc, when, points, progress }) {
  return h('div', { class: 'trophy' + (got ? ' got' : '') },
    h('div', { class: 'badge' }, badge ? h('img', { src: got ? badge : badge, alt: '', loading: 'lazy' }) : svgIcon(icon || 'trophy')),
    h('div', { style: 'min-width:0' },
      points ? h('span', { class: 'pts' }, points + ' pts') : null,
      h('b', {}, title), h('small', {}, desc),
      progress ? h('div', { class: 'prog', title: progress[0] + ' / ' + progress[1] }, h('i', { style: 'width:' + Math.min(100, progress[0] / progress[1] * 100) + '%' })) : null,
      when ? h('div', { class: 'when' }, 'Unlocked ' + ago(when)) : null));
}
function renderTrophies() {
  const chimiGot = TROPHIES.filter(t => achData.chimi[t.id]).length;
  const raList = Object.entries(achData.ra).map(([id, r]) => ({ id, ...r })).sort((a, b) => b.unlockedAt - a.unlockedAt);
  const raPts = raList.reduce((s, r) => s + (r.points || 0), 0);
  $('trophySummary').replaceChildren(
    h('span', { class: 'chip' }, chimiGot + ' / ' + TROPHIES.length + ' chimiNES'),
    h('span', { class: 'chip' }, raList.length + ' RetroAchievements'),
    h('span', { class: 'chip' }, raPts + ' points'),
    signedIn() && account.exportedAt ? h('span', { class: 'chip' }, svgIcon('cloud'), ' Backed up ' + ago(account.exportedAt)) : null);
  // RetroAchievements account card
  const card = $('raCard');
  if (RA.cfg && RA.cfg.token) {
    const on = h('input', { type: 'checkbox', class: 'switch', id: 'raEnabledToggle', checked: pref.bool('raEnabled', true) });
    on.addEventListener('change', () => { pref.set('raEnabled', on.checked ? '1' : '0'); if (on.checked && romLoaded) raStartGame(currentName); else if (!on.checked) { raStopGame(); renderTrophies(); } });
    card.replaceChildren(h('h3', {}, h('span', { style: 'display:flex;align-items:center;gap:10px' },
      RA.cfg.avatar ? h('img', { src: RA.cfg.avatar, alt: '', style: 'width:34px;height:34px;border-radius:8px' }) : svgIcon('trophy'),
      h('span', {}, 'RetroAchievements: ' + RA.cfg.user, h('small', { style: 'display:block;color:var(--muted);font-weight:500' }, 'Softcore mode · ' + (RA.cfg.softScore || 0) + ' points when you signed in'))),
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => { if (confirm('Sign out of RetroAchievements?')) raLogout(); } }, 'Sign out')),
      h('div', { class: 'group' }, h('div', { class: 'row' }, h('label', { for: 'raEnabledToggle' }, 'Earn achievements while playing', h('span', { class: 'desc' }, 'Unlocks are sent to retroachievements.org. Cheats pause them.')), on)));
  } else {
    const err = h('p', { class: 'acc-err' });
    const u = h('input', { autocomplete: 'username', maxlength: 40, spellcheck: 'false' }), p = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 200 });
    const btn = h('button', { class: 'btn btn-primary', type: 'submit', style: 'height:38px' }, 'Sign in');
    const form = h('form', { class: 'ra-form', novalidate: true }, fieldEl('RetroAchievements username', u), fieldEl('Password', p), btn);
    form.addEventListener('submit', busyBtn(btn, async e => {
      e.preventDefault(); err.textContent = '';
      try { await raLogin(u.value.trim(), p.value); toast('Signed in to RetroAchievements', 'ok'); renderTrophies(); }
      catch (e2) { err.textContent = errMsg(e2); sfx.play('error', { gesture: false }); }
    }));
    card.replaceChildren(h('h3', {}, h('span', {}, 'RetroAchievements')),
      h('p', { class: 'note', style: 'margin:0 0 12px' }, 'Sign in with a free ', h('a', { href: 'https://retroachievements.org/createaccount.php', target: '_blank', rel: 'noopener noreferrer' }, 'retroachievements.org'), ' account to earn real achievements in thousands of NES games. Requests travel through a Wisp proxy, encrypted end to end, so your password goes only to RetroAchievements. chimiNES keeps just a login token in this browser.'),
      form, err);
  }
  // Current game
  const cur = $('raCurrent');
  const g = RA.game;
  if (!romLoaded) cur.replaceChildren(emptyList('trophy', 'Start a game to see its achievements.'));
  else if (!raOn()) cur.replaceChildren(emptyList('trophy', RA.cfg ? 'Achievements are switched off.' : 'Sign in to RetroAchievements above to earn achievements in ' + titleOf(currentName) + '.'));
  else if (!g || g.loading) cur.replaceChildren(emptyList('trophy', 'Looking up ' + titleOf(currentName) + ' on RetroAchievements…'));
  else if (g.error) cur.replaceChildren(emptyList('trophy', 'Couldn’t load achievements: ' + g.error));
  else if (!g.id || !g.list.length) cur.replaceChildren(emptyList('trophy', 'RetroAchievements has no achievements for this exact ROM (hash ' + g.hash.slice(0, 8) + '…). Sets are made for specific ROM versions.'));
  else {
    const got = g.list.filter(a => a.unlocked);
    const head = h('div', { class: 'ra-game' }, g.icon ? h('img', { src: g.icon, alt: '' }) : null, h('div', {}, h('b', {}, g.title),
      h('small', {}, got.length + ' of ' + g.list.length + ' unlocked · ' + got.reduce((s, a) => s + a.points, 0) + ' / ' + g.list.reduce((s, a) => s + a.points, 0) + ' points' + (cheatsActive() ? ' · paused while cheats are on' : ''))));
    const sorted = [...g.list].sort((a, b) => (b.unlocked - a.unlocked));
    cur.replaceChildren(head, h('div', { class: 'trophy-grid' }, sorted.map(a => trophyCard({
      got: a.unlocked, badge: a.unlocked ? a.badge : a.lockedBadge, title: a.title, desc: a.desc + (a.error ? ' (unsupported: ' + a.error + ')' : ''), points: a.points,
      when: a.unlocked && achData.ra[a.id] ? achData.ra[a.id].unlockedAt : null,
      progress: !a.unlocked && a.trigger && a.trigger.target > 1 && a.trigger.measured > 0 ? [a.trigger.measured, a.trigger.target] : null }))));
  }
  $('raCurrentTitle').textContent = romLoaded ? titleOf(currentName) + ' · RetroAchievements' : 'This game · RetroAchievements';
  $('chimiGrid').replaceChildren(...TROPHIES.map(t => trophyCard({ got: !!achData.chimi[t.id], icon: t.icon, title: t.title, desc: t.desc, when: achData.chimi[t.id] })));
  $('raUnlocked').replaceChildren(...(raList.length ? raList.map(r => trophyCard({ got: true, badge: r.badge, title: r.title, desc: (r.game ? r.game + ' — ' : '') + (r.description || ''), points: r.points, when: r.unlockedAt })) : [emptyList('trophy', 'No RetroAchievements yet.')]));
}

/* ------------------------------------------------------------------
   Netplay: peer-to-peer rooms (Trystero), lockstep input sync
   ------------------------------------------------------------------
   Both players run the same ROM from the same state. Each frame, a player's
   input is sent for a frame a few frames ahead (the input delay); a frame is
   only emulated once both players' inputs for it are known, so every machine
   computes exactly the same game. A RAM hash is compared every 2 seconds and
   the host resends its state if anything drifts. */
const NP_HASH_EVERY = 120;
const np = {
  rt: null, tx: null, hostId: null, banned: new Set(), joinWait: null, connected: false, me: null, slot: 0, role: null, room: null, peers: [], code: null,
  running: false, sess: 0, frame: 0, delay: 4, p2: false, epochPaused: false,
  inputs: { 1: new Map(), 2: new Map() }, known: { 1: -1, 2: -1 }, pend: [], lastFlushFrame: 0,
  local: { 1: new Set(), 2: new Set() }, hashes: new Map(), remoteHashes: new Map(), lastResync: 0,
  rom: null, romName: '', romHash: '', romTitle: '', acks: new Map(), parts: new Map(), rtt: 0, peerRtt: new Map(),
  pingTimer: null, waitingSince: 0, playedMs: 0, applying: false, lastLobby: 0
};
const isHost = () => np.role === 'host';
const npIn = () => !!np.rt && np.role !== 'pending';
const npDefaultName = () => (account.profile && account.profile.displayName) || pref.get('npName', '') || 'Player';
function npFillName() { const el = $('npName'); if (!el) return; el.value = signedIn() ? account.profile.displayName : pref.get('npName', ''); el.disabled = signedIn(); el.title = signedIn() ? 'Your account’s display name' : ''; }
$('npName').addEventListener('change', () => pref.set('npName', $('npName').value.trim().slice(0, 32)));
function npSys(text) { npLog(null, text); }
function npLog(from, text) {
  const log = $('npLog');
  const row = from ? h('div', { class: 'np-msg' }, h('b', { style: from.color ? 'color:' + from.color : '' }, from.name), text) : h('div', { class: 'np-msg sys' }, text);
  log.append(row); while (log.children.length > 200) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  if (from && np.running) npHudLine(from.name + ': ' + text);
  else if (from && view !== 'netplay') toast(from.name + ': ' + text, 'info', null, 4000);
}
function npHudLine(text) {
  const hud = $('npHud'), line = h('div', { class: 'line' }, text);
  hud.append(line);
  const lines = hud.querySelectorAll('.line'); if (lines.length > 4) lines[0].remove();
  setTimeout(() => line.remove(), 8200);
}
function npStatus(text) { $('npStatus').textContent = text || ''; }
const peerById = id => np.peers.find(p => p.id === id);

// ---- transport: Trystero (WebRTC data channels, found through public Nostr relays) ----
// There's no room server: the host's browser keeps the player list and seats,
// and every message goes directly between the players' browsers.
const NP_APP = 'chimiNES-netplay-v1', NP_MAX = 8;
let trysteroP = null;
const loadTrystero = () => trysteroP || (trysteroP = import(new URL('vendor/trystero.min.mjs', document.baseURI).href).catch(e => { trysteroP = null; throw new Error('Couldn’t load the netplay library (' + errMsg(e) + ').'); }));
const npMeInfo = () => ({ name: npDefaultName(), user: signedIn() ? account.profile.username : null, color: (account.profile && account.profile.color) || null, avatar: (account.profile && account.profile.avatar) || null });
function npSend(msg) {
  if (!np.rt) return;
  if (isHost() && (msg.t === 'meta' || msg.t === 'kick' || msg.t === 'slot')) { npHostControl(msg); return; }
  np.tx(msg, msg.to ? { target: msg.to } : undefined).catch(() => {});
}
const npSendBig = npSend; // Trystero splits large messages itself
const npPublicPeers = () => np.peers.map(({ id, name, user, color, avatar, role, slot }) => ({ id, name, user, color, avatar, role, slot }));
function npHostBroadcastPeers(extra) {
  const msg = { t: 'peers', peers: npPublicPeers(), ...extra };
  npSend(msg); npOnMessage({ ...msg, from: np.me.id });
  npLobbyAnnounce();
}
// Host side of what a room server would do: seats, kicks, room details.
function npHostControl(msg) {
  if (msg.t === 'meta') {
    const r = np.room;
    if (typeof msg.name === 'string') r.name = msg.name.trim().slice(0, 48) || r.name;
    if (typeof msg.game === 'string') r.game = msg.game.slice(0, 120);
    if (typeof msg.public === 'boolean') r.public = msg.public;
    if (typeof msg.playing === 'boolean') r.playing = msg.playing;
    npSend({ t: 'room', room: r }); npOnMessage({ t: 'room', room: r, from: np.me.id });
    npLobbySync(); npLobbyAnnounce();
    return;
  }
  const target = np.peers.find(p => p.id === msg.id && p.role !== 'host'); if (!target) return;
  if (msg.t === 'kick') {
    np.banned.add(target.id);
    npSend({ t: 'kicked', to: target.id });
    np.peers = np.peers.filter(p => p !== target);
    npHostBroadcastPeers({ left: target.id });
  } else {
    const want = msg.slot === 2 ? 2 : 0;
    if (want === 2) for (const p of np.peers) if (p.slot === 2 && p !== target) p.slot = 0;
    target.slot = want;
    npHostBroadcastPeers();
  }
}
function npHostOnHello(msg, peerId) {
  if (np.banned.has(peerId)) { npSend({ t: 'refused', to: peerId, reason: 'The host removed you from this room.' }); return; }
  const existing = np.peers.find(p => p.id === peerId);
  if (!existing && np.peers.length >= NP_MAX) { npSend({ t: 'refused', to: peerId, reason: 'The room is full.' }); return; }
  const info = {
    id: peerId, name: String(msg.name || 'Player').trim().slice(0, 32) || 'Player',
    user: /^[A-Za-z0-9_]{3,20}$/.test(msg.user || '') ? msg.user : null,
    color: /^#[0-9a-f]{6}$/i.test(msg.color || '') ? msg.color : null,
    avatar: typeof msg.avatar === 'string' && msg.avatar.length < 60000 && /^data:image\/(webp|jpeg|png);base64,/.test(msg.avatar) ? msg.avatar : null,
    role: 'guest', slot: existing ? existing.slot : (!np.peers.some(p => p.slot === 2) && !msg.watch ? 2 : 0)
  };
  if (existing) Object.assign(existing, info); else np.peers.push(info);
  if (!existing) npSend({ t: 'welcome', to: peerId, you: peerId, slot: info.slot, role: 'guest', room: np.room, peers: npPublicPeers() });
  npHostBroadcastPeers(existing ? {} : { joined: peerId });
}
function npAnnounceProfile() {
  if (!np.rt) return;
  const me = np.peers.find(p => np.me && p.id === np.me.id);
  if (isHost()) { if (me) { Object.assign(me, npMeInfo()); npHostBroadcastPeers(); } }
  else if (np.hostId) npSend({ t: 'hello', to: np.hostId, ...npMeInfo(), watch: np.slot === 0 });
}
async function npConnect(code, { host = false, watch = false, roomName = '', game = '', isPublic = false } = {}) {
  const { joinRoom } = await loadTrystero();
  const rt = joinRoom({ appId: NP_APP, password: 'chimiNES room ' + code, identity: 'none', maxReceiveBytes: 16 * 1024 * 1024 }, 'room-' + code);
  const act = rt.makeAction('m');
  np.rt = rt; np.tx = act.send; np.code = code; np.banned = new Set(); np.hostId = null;
  const selfId = (await rt.getSelf()).peerId;
  act.onMessage((data, ctx) => {
    if (np.rt !== rt || !data || typeof data.t !== 'string') return;
    if (np.banned.has(ctx.peerId) && data.t !== 'hello') return; // a removed player only gets told no
    const msg = { ...data, from: ctx.peerId };
    const sender = peerById(ctx.peerId); msg.fromSlot = sender ? sender.slot : 0;
    if (data.t === 'hello') { if (isHost()) npHostOnHello(data, ctx.peerId); return; }
    if (data.t === 'ping') { npSend({ t: 'pong', to: ctx.peerId, ts: data.ts }); return; }
    // Only the host may speak for the room.
    if (['welcome', 'peers', 'room', 'kicked', 'closed', 'refused', 'sync', 'rom', 'romdata', 'end'].includes(data.t)) {
      if (isHost()) return;
      if (data.t === 'welcome' || data.t === 'refused') { if (np.hostId && np.hostId !== ctx.peerId) return; }
      else if (ctx.peerId !== np.hostId) return;
    }
    npOnMessage(msg);
  });
  rt.onPeerJoin(({ peerId }) => {
    if (np.rt !== rt) return;
    if (!isHost() && (!np.hostId || peerId === np.hostId)) npSend({ t: 'hello', to: peerId, ...npMeInfo(), watch });
  });
  rt.onPeerLeave(({ peerId }) => {
    if (np.rt !== rt) return;
    np.peerRtt.delete(peerId);
    if (isHost()) { if (np.peers.some(p => p.id === peerId)) { np.peers = np.peers.filter(p => p.id !== peerId); npHostBroadcastPeers({ left: peerId }); } }
    else if (peerId === np.hostId) npClosed('The host left the room.');
  });
  if (host) {
    np.role = 'host';
    np.room = { code, name: roomName.slice(0, 48), game: game.slice(0, 120), public: !!isPublic, hostName: npDefaultName(), created: Date.now(), playing: false };
    np.peers = [{ id: selfId, ...npMeInfo(), role: 'host', slot: 1 }];
    npOnMessage({ t: 'welcome', you: selfId, slot: 1, role: 'host', room: np.room, peers: npPublicPeers() });
    npLobbySync();
    return;
  }
  np.role = 'pending';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error('Couldn’t find room ' + code + '. Check the code, and that the host still has it open.')), 25000);
    const done = err => { clearTimeout(timer); np.joinWait = null; err ? reject(err) : resolve(); };
    np.joinWait = done;
  });
}
// The public room list: hosts of public rooms announce them in a shared lobby.
const npLobby = { rt: null, tx: null, rooms: new Map(), timer: null, joining: null };
function npLobbyWanted() { return (view === 'netplay' && !np.rt) || (isHost() && np.room && np.room.public); }
async function npLobbySync() {
  if (!npLobbyWanted()) {
    if (npLobby.rt) { const rt = npLobby.rt; npLobby.rt = null; clearInterval(npLobby.timer); npLobby.rooms.clear(); rt.leave().catch(() => {}); }
    return;
  }
  if (npLobby.rt || npLobby.joining) return;
  npLobby.joining = loadTrystero().then(({ joinRoom }) => {
    if (!npLobbyWanted() || npLobby.rt) return;
    const rt = joinRoom({ appId: NP_APP, identity: 'none', maxReceiveBytes: 65536 }, 'lobby');
    const act = rt.makeAction('ad');
    npLobby.rt = rt; npLobby.tx = act.send;
    act.onMessage((ad, ctx) => {
      if (npLobby.rt !== rt || !ad || typeof ad.code !== 'string' || !/^[A-HJ-NP-Z2-9]{6}$/.test(ad.code)) return;
      if (ad.closed || !ad.public) npLobby.rooms.delete(ad.code);
      else npLobby.rooms.set(ad.code, { ...ad, peer: ctx.peerId, at: Date.now() });
      if (view === 'netplay' && !np.rt) npRenderRooms();
    });
    rt.onPeerJoin(({ peerId }) => { if (npLobby.rt === rt) npLobbyAnnounce(peerId); });
    rt.onPeerLeave(({ peerId }) => { for (const [k, r] of npLobby.rooms) if (r.peer === peerId) npLobby.rooms.delete(k); if (view === 'netplay' && !np.rt) npRenderRooms(); });
    setTimeout(() => { if (npLobby.rt === rt && view === 'netplay' && !np.rt) npRenderRooms(); }, 3000); // give announcements a moment to arrive
    npLobby.timer = setInterval(() => {
      npLobbyAnnounce();
      for (const [k, r] of npLobby.rooms) if (Date.now() - r.at > 20000) npLobby.rooms.delete(k);
      if (view === 'netplay' && !np.rt) npRenderRooms();
    }, 6000);
  }).catch(e => { if (view === 'netplay' && !np.rt) $('npRooms').replaceChildren(h('p', { class: 'acc-err' }, errMsg(e))); })
    .finally(() => { npLobby.joining = null; });
}
function npLobbyAnnounce(target) {
  if (!npLobby.rt || !isHost() || !np.room) return;
  const r = np.room;
  npLobby.tx({ code: np.code, name: r.name, game: r.game, host: r.hostName, public: !!r.public, playing: !!r.playing,
    players: np.peers.filter(p => p.slot).length, watchers: np.peers.filter(p => !p.slot).length }, target ? { target } : undefined).catch(() => {});
}
function npRenderRooms() {
  const box = $('npRooms');
  const rooms = [...npLobby.rooms.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (!npLobby.rt) { box.replaceChildren(h('div', { class: 'np-sub' }, 'Looking for rooms…')); return; }
  box.replaceChildren(...(rooms.length ? rooms.map(r => h('div', { class: 'np-room' },
    h('div', { style: 'min-width:0' }, h('b', {}, String(r.name || 'Room').slice(0, 48)), h('small', {}, String(r.game || 'No game picked yet').slice(0, 120) + ' · hosted by ' + String(r.host || 'someone').slice(0, 32) + ' · ' + (r.players | 0) + '/2 players' + (r.watchers ? ' · ' + (r.watchers | 0) + ' watching' : '') + (r.playing ? ' · playing' : ''))),
    h('div', { class: 'inline-actions' },
      (r.players | 0) < 2 ? h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => npJoin(r.code) }, 'Join') : null,
      h('button', { type: 'button', class: 'btn btn-sm', onclick: () => npJoin(r.code, true) }, 'Watch')))) : [emptyList('globe', 'No public rooms right now. Host one!')]));
}
function npRefreshRooms() { npLobby.rooms.clear(); npRenderRooms(); if (npLobby.rt) { const rt = npLobby.rt; npLobby.rt = null; clearInterval(npLobby.timer); rt.leave().catch(() => {}); } npLobbySync(); }
const npNewCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(6)); return Array.from(r, b => A[b % A.length]).join(''); };
function npFillGames() {
  const opts = (roms || []).slice().sort((a, b) => displayName(a).localeCompare(displayName(b))).map(r => h('option', { value: r.name }, displayName(r)));
  for (const id of ['npGame', 'npRoomGameSel']) {
    const sel = $(id), prev = sel.value;
    sel.replaceChildren(...(opts.length ? opts.map(o => o.cloneNode(true)) : [h('option', { value: '' }, 'Add a game to your library first')]));
    sel.value = prev && romByName(prev) ? prev : (romLoaded && romByName(currentName) ? romByName(currentName).name : (opts[0] ? opts[0].value : ''));
  }
}
function renderNetplay() {
  npFillName(); npFillGames();
  const inRoom = npIn();
  $('npSetup').hidden = inRoom; $('npRoomView').hidden = !inRoom;
  if (!$('npRoomName').value) $('npRoomName').placeholder = npDefaultName() + '’s room';
  npLobbySync();
  if (!inRoom) { npRenderRooms(); return; }
  $('npRoomCode').textContent = np.code || '------';
  $('npRoomTitle').textContent = (np.room && np.room.name) || 'Room';
  $('npRoomGame').textContent = np.room && np.room.game ? 'Game: ' + np.room.game : 'No game picked yet';
  $('npHostControls').hidden = !isHost();
  if (isHost()) {
    $('npRoomPublic').checked = !!(np.room && np.room.public);
    $('npStartLabel').textContent = np.running ? 'Restart for everyone' : 'Start game';
    $('npEnd').hidden = !np.running;
    $('npFromState').disabled = !(romLoaded && nes);
  }
  $('npGoPlay').hidden = !np.running;
  npRenderPeers();
}
function npRenderPeers() {
  if (!npIn()) return;
  const box = $('npPeers');
  const sorted = [...np.peers].sort((a, b) => (a.slot || 9) - (b.slot || 9));
  box.replaceChildren(...sorted.map(p => {
    const av = avatarEl({ username: p.user || p.name, name: p.name, displayName: p.name, color: p.color, avatar: p.avatar }, 38);
    const rtt = p.id === (np.me && np.me.id) ? 0 : np.peerRtt.get(p.id);
    const slotTag = h('span', { class: 'np-slot' + (p.slot === 1 ? ' p1' : p.slot === 2 ? ' p2' : '') }, p.slot ? 'P' + p.slot : 'WATCH');
    const acts = h('div', { class: 'inline-actions' });
    if (isHost() && p.role !== 'host') {
      acts.append(p.slot === 2 ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => npSend({ t: 'slot', id: p.id, slot: 0 }) }, 'Make spectator')
        : h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => npSend({ t: 'slot', id: p.id, slot: 2 }) }, 'Make Player 2'),
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost danger', onclick: () => { if (confirm('Remove ' + p.name + ' from the room?')) npSend({ t: 'kick', id: p.id }); } }, 'Remove'));
    }
    return h('div', { class: 'np-peer' }, slotTag, av, h('div', { class: 'who' }, h('b', {}, p.name + (np.me && p.id === np.me.id ? ' (you)' : '')),
      h('small', {}, (p.role === 'host' ? 'Host' : p.slot === 2 ? 'Player 2' : 'Watching') + (p.user ? ' · @' + p.user : ' · guest') + (rtt ? ' · ' + Math.round(rtt) + ' ms' : ''))), acts);
  }));
}
async function npHost() {
  const game = romByName($('npGame').value);
  if (!game) { toast('Pick a game from your library to host.', 'error'); return; }
  if (!signedIn()) { const n = $('npName').value.trim(); if (!n) { toast('Enter a name so other players know who you are.', 'error'); $('npName').focus(); return; } pref.set('npName', n.slice(0, 32)); }
  try {
    const code = npNewCode();
    await npConnect(code, { host: true, roomName: $('npRoomName').value.trim() || npDefaultName() + '’s room', game: displayName(game), isPublic: $('npPublic').checked });
    $('npRoomGameSel').value = game.name;
    unlockTrophy('netplay-host');
    npSys('Room created. Share the code ' + code + ' or the invite link with a friend.');
    renderNetplay();
  } catch (e) { npReset(); toast(errMsg(e), 'error'); }
}
async function npJoin(code, watch = false) {
  code = String(code || '').trim().toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) { toast('Room codes are 6 letters and numbers.', 'error'); return; }
  if (np.rt) await npLeave(true);
  if (!signedIn() && !pref.get('npName', '')) { const n = ($('npName').value || '').trim() || prompt('What name should other players see?', 'Player'); if (!n) return; pref.set('npName', n.slice(0, 32)); }
  if (view !== 'netplay') showView('netplay');
  npStatus(''); $('npRooms').replaceChildren(h('div', { class: 'np-sub' }, 'Connecting to room ' + code + '…'));
  try { await npConnect(code, { watch }); npSys('Joined room ' + code + '.'); renderNetplay(); }
  catch (e) { npReset(); toast(errMsg(e), 'error'); renderNetplay(); }
}
async function npLeave(quiet) {
  const rt = np.rt;
  npStop(false);
  if (rt && isHost()) { npSend({ t: 'closed', reason: 'The host closed the room.' }); if (npLobby.rt) npLobby.tx({ code: np.code, closed: true }).catch(() => {}); await new Promise(r => setTimeout(r, 150)); }
  npReset();
  if (rt) rt.leave().catch(() => {});
  if (!quiet) toast('Left the room');
  renderNetplay();
}
function npReset() {
  clearInterval(np.pingTimer);
  if (np.joinWait) np.joinWait(new Error('Left the room.'));
  Object.assign(np, { rt: null, tx: null, hostId: null, joinWait: null, me: null, slot: 0, role: null, room: null, peers: [], code: null, running: false, pingTimer: null });
  $('npLog').replaceChildren(); npStatus('');
  $('tabNetplay').classList.remove('live');
  npSyncHud();
}
function npClosed(reason) {
  const wasRunning = np.running, rt = np.rt;
  npStop(false);
  npReset();
  if (rt) rt.leave().catch(() => {});
  npLobbySync();
  toast(reason, wasRunning ? 'error' : 'info');
  renderNetplay();
}
function npOnMessage(msg) {
  switch (msg.t) {
    case 'welcome':
      if (np.role === 'pending') { np.role = 'guest'; np.hostId = msg.from; }
      np.me = { id: msg.you }; np.slot = msg.slot; np.room = msg.room; np.peers = msg.peers;
      $('tabNetplay').classList.add('live');
      clearInterval(np.pingTimer);
      np.pingTimer = setInterval(() => npSend({ t: 'ping', ts: performance.now() }), 2000);
      npSend({ t: 'ping', ts: performance.now() });
      if (!isHost()) npStatus('Waiting for the host to start a game…');
      if (np.joinWait) np.joinWait();
      return;
    case 'refused': if (np.joinWait) np.joinWait(new Error(msg.reason || 'The host turned the request down.')); return;
    case 'pong': {
      // Direct round trip to each peer. The HUD shows the one that matters: host ↔ Player 2.
      const r = performance.now() - msg.ts, prev = np.peerRtt.get(msg.from);
      np.peerRtt.set(msg.from, prev ? prev * 0.7 + r * 0.3 : r);
      const other = isHost() ? (np.peers.find(p => p.slot === 2) || {}).id : np.hostId;
      np.rtt = np.peerRtt.get(other) || 0;
      npSyncHud(); if (view === 'netplay') npRenderPeers();
      return;
    }
    case 'room': np.room = msg.room; if (view === 'netplay') renderNetplay(); return;
    case 'peers': {
      const before = new Set(np.peers.map(p => p.id));
      const oldP2 = np.peers.find(p => p.slot === 2);
      np.peers = msg.peers;
      const mine = np.peers.find(p => np.me && p.id === np.me.id); if (mine) np.slot = mine.slot;
      for (const p of np.peers) if (!before.has(p.id) && before.size) npSys(p.name + ' joined' + (p.slot === 2 ? ' as Player 2.' : ' to watch.'));
      if (msg.left) { const name = (oldP2 && oldP2.id === msg.left) ? oldP2.name : 'A player'; npSys(name + ' left.'); }
      if (isHost() && np.running) {
        const p2 = np.peers.find(p => p.slot === 2);
        const changed = (!!p2 !== np.p2) || (oldP2 && p2 && oldP2.id !== p2.id);
        if (msg.joined) npOfferRom(msg.joined);
        else if (changed) { if (!p2) npSys('Player 2 left. You can keep playing; whoever becomes Player 2 joins in.'); npHostSync('players changed'); }
      }
      if (view === 'netplay') renderNetplay(); else npRenderPeers();
      npSyncHud();
      return;
    }
    case 'kicked': npClosed('The host removed you from the room.'); return;
    case 'closed': npClosed(msg.reason || 'The room closed.'); return;
    case 'chat': { const p = peerById(msg.from); npLog({ name: p ? p.name : 'Someone', color: p && p.color }, String(msg.text || '').slice(0, 300)); return; }
    case 'part': {
      const key = msg.from + ':' + msg.id; let e = np.parts.get(key);
      if (!e) { e = { n: msg.n, got: 0, d: new Array(msg.n) }; np.parts.set(key, e); }
      if (e.d[msg.i] == null) { e.d[msg.i] = msg.d; e.got++; }
      if (e.got === e.n) { np.parts.delete(key); let full; try { full = JSON.parse(e.d.join('')); } catch (_) { return; } full.from = msg.from; full.fromSlot = msg.fromSlot; npOnMessage(full); }
      return;
    }
    case 'rom': npOnRomOffer(msg); return;
    case 'romdata': npOnRomData(msg); return;
    case 'romack': npOnRomAck(msg); return;
    case 'needsync': if (isHost() && np.running && msg.sess === np.sess) npHostSync('a player is catching up'); return;
    case 'sync': npApplySync(msg); return;
    case 'in': npOnInputs(msg); return;
    case 'h': npOnHash(msg); return;
    case 'pause': if (msg.sess === np.sess && np.running) { np.applying = true; setPaused(!!msg.on); np.applying = false; const p = peerById(msg.from); npHudLine((p ? p.name : 'Someone') + (msg.on ? ' paused' : ' resumed')); } return;
    case 'end': if (msg.sess === np.sess) { npStop(true); npSys('The host ended the session.'); renderNetplay(); } return;
  }
}

// ---- starting a session (host) ----
async function npStartSession() {
  const game = romByName($('npRoomGameSel').value);
  if (!game) { toast('Pick a game from your library.', 'error'); return; }
  const fromState = $('npFromState').checked && romLoaded && nes && sameRom(currentName, game.name);
  if ($('npFromState').checked && !fromState) toast('“Continue my game” needs that game running. Starting fresh instead.', 'info');
  const bytes = new Uint8Array(game.bytes);
  const state = fromState ? JSON.parse(JSON.stringify(nes.toJSON())) : null;
  np.sess = (np.sess || 0) + 1 + Math.floor(Math.random() * 1000);
  np.rom = bytes; np.romName = game.name; np.romTitle = displayName(game); np.romHash = await sha1Hex(bytes);
  np.acks = new Map();
  npSend({ t: 'meta', game: np.romTitle, playing: true });
  const others = np.peers.filter(p => p.id !== np.me.id);
  npStatus(others.length ? 'Sending ' + np.romTitle + ' to the room…' : 'Starting…');
  for (const p of others) npOfferRom(p.id);
  // Wait for Player 2 (up to 45 s) so the game doesn't start without them.
  const p2 = np.peers.find(p => p.slot === 2);
  const t0 = Date.now();
  while (p2 && !np.acks.get(p2.id) && Date.now() - t0 < 45000 && np.rt) await new Promise(r => setTimeout(r, 150));
  if (!np.rt) return;
  if (p2 && !np.acks.get(p2.id)) toast(p2.name + ' isn’t ready yet; they’ll join in when the game arrives.', 'info');
  np.pendingState = state;
  npHostSync('start', true);
}
function npOfferRom(peerId) { npSend({ t: 'rom', to: peerId, sess: np.sess, hash: np.romHash, name: np.romName, title: np.romTitle, size: np.rom.length }); }
async function npOnRomOffer(msg) {
  np.sess = msg.sess;
  const have = await npFindRom(msg.hash);
  if (have) { np.rom = new Uint8Array(have.bytes); np.romName = have.name; np.romHash = msg.hash; np.romTitle = msg.title; npSend({ t: 'romack', to: msg.from, sess: msg.sess, have: true }); npStatus('Got ' + msg.title + '. Starting…'); }
  else { npStatus('Downloading ' + msg.title + ' from the host (' + fmtBytes(msg.size) + ')…'); npSend({ t: 'romack', to: msg.from, sess: msg.sess, have: false }); }
  np.offer = msg;
}
async function npFindRom(hash) {
  const all = await dbOp('readonly', s => s.getAll()).catch(() => []);
  for (const r of all) { try { if (await cloud.romHash(r) === hash) return r; } catch (_) {} }
  return null;
}
async function npOnRomData(msg) {
  try {
    const bytes = b64ToBytes(msg.b64);
    if (await sha1Hex(bytes) !== msg.hash) throw new Error('The game arrived damaged.');
    let name = msg.name;
    const clash = romByName(name);
    if (clash) name = stripExt(name) + ' (netplay).nes';
    await dbOp('readwrite', s => s.put({ name, bytes: bytes.buffer, savedAt: Date.now(), sha1: msg.hash, title: msg.title && msg.title !== stripExt(msg.name) ? msg.title : undefined }));
    await refreshData();
    np.rom = bytes; np.romName = name; np.romHash = msg.hash; np.romTitle = msg.title;
    npSend({ t: 'romack', to: msg.from, sess: msg.sess, have: true });
    npStatus('Got ' + msg.title + ' (added to your library). Starting…');
    cloud.changed();
  } catch (e) { npStatus('Couldn’t receive the game: ' + errMsg(e)); }
}
function npOnRomAck(msg) {
  if (!isHost() || msg.sess !== np.sess) return;
  if (msg.have) { np.acks.set(msg.from, true); if (np.running) npHostSync('a player joined'); return; }
  npSendBig({ t: 'romdata', to: msg.from, sess: np.sess, hash: np.romHash, name: np.romName, title: np.romTitle, b64: bytesToB64(np.rom), late: np.running });
}

// ---- sync (start, resync, late join): everybody reloads the same state at the same frame ----
function npAutoDelay() {
  const sel = $('npDelay').value;
  if (sel !== 'auto') return clamp(Number(sel) || 4, 1, 12);
  const p2 = np.peers.find(p => p.slot === 2);
  const rtt = (p2 && np.peerRtt.get(p2.id)) || 80; // players are connected directly, so one way is half the round trip
  return clamp(Math.ceil((rtt / 2 + 8) / (1000 / 60)) + 2, 2, 10);
}
function npRuns(slot, from, to) {
  const out = []; const m = np.inputs[slot];
  for (let f = from; f <= to; f++) { const v = m.get(f) || 0; if (out.length && out[out.length - 1][1] === v) out[out.length - 1][0] = f; else out.push([f, v]); }
  return out;
}
function npHostSync(reason, fresh = false) {
  if (!isHost() || !np.rom) return;
  const p2 = np.peers.find(p => p.slot === 2);
  let F, state;
  if (fresh) {
    np.delay = npAutoDelay();
    F = 0; state = np.pendingState || null; np.pendingState = null;
    np.inputs = { 1: new Map(), 2: new Map() }; np.known = { 1: -1, 2: -1 };
  } else {
    if (!np.running || !nes) return;
    if (performance.now() - np.lastResync < 400) { clearTimeout(np.resyncTimer); np.resyncTimer = setTimeout(() => npHostSync(reason), 450); return; }
    F = np.frame; state = JSON.parse(JSON.stringify(nes.toJSON()));
  }
  np.lastResync = performance.now();
  if (state) delete state.romData;
  const end = F + np.delay - 1;
  const inputs = {};
  for (const s of [1, 2]) {
    if (s === 2 && !p2) { inputs[s] = []; continue; }
    for (let f = Math.max(F, np.known[s] + 1); f <= end; f++) np.inputs[s].set(f, 0); // zero-fill so the new delay window is covered
    if (np.known[s] < end) np.known[s] = end;
    inputs[s] = npRuns(s, F, np.known[s]);
  }
  const msg = { t: 'sync', sess: np.sess, frame: F, state, delay: np.delay, p2: !!p2, inputs: { 1: inputs[1], 2: inputs[2] }, start: F, hash: np.romHash, name: np.romName, title: np.romTitle, reason, fresh };
  npSendBig(msg);
  msg.from = np.me.id;
  npApplySync(msg);
}
function npApplySync(msg) {
  if (!np.rom || msg.hash !== np.romHash) { if (!isHost()) npStatus('Waiting for the game to arrive…'); return; }
  const first = !np.running || msg.fresh;
  const prevFrame = np.running && !msg.fresh ? np.frame : msg.frame;
  try {
    const next = newNES(), bin = romBinary(np.rom);
    next.loadROM(bin);
    if (msg.state) { const st = JSON.parse(JSON.stringify(msg.state)); st.romData = bin; next.fromJSON(st); }
    releaseAllInput();
    nes = next; input.reset(); romLoaded = true; currentName = np.romName; currentSize = np.rom.length;
    clearAudio(); frameDirty = true; clearAmbient(); resetCheats();
  } catch (e) { toast('Netplay: couldn’t start the game: ' + errMsg(e), 'error'); return; }
  np.sess = msg.sess; np.delay = msg.delay; np.p2 = !!msg.p2;
  if (msg.fresh) { np.inputs = { 1: new Map(), 2: new Map() }; np.known = { 1: -1, 2: -1 }; }
  for (const s of [1, 2]) {
    let f = msg.start;
    for (const [end, mask] of msg.inputs[s] || []) { for (; f <= end; f++) np.inputs[s].set(f, mask); }
    if (f - 1 > np.known[s]) np.known[s] = f - 1;
  }
  np.frame = msg.frame; np.pend = []; np.lastFlushFrame = msg.frame;
  np.hashes.clear(); np.remoteHashes.clear();
  np.running = true; np.waitingSince = 0;
  // Catch up to where this machine already was (inputs for those frames are known).
  if (!msg.fresh && prevFrame > msg.frame) {
    for (let f = msg.frame; f < prevFrame && npReady(); f++) { npBeforeFrame(true); nes.frame(); np.frame++; }
  }
  lastTick = 0; acc = 0; speed = 1;
  if (first) {
    $('gameTitle').textContent = titleOf(np.romName); document.title = titleOf(np.romName) + ' · chimiNES';
    paused = false; syncPlayUI(); onGameLaunched(np.romName);
    raStartGame(np.romName);
    npStatus('Playing ' + np.romTitle + (np.slot ? ' as Player ' + np.slot : ' (watching)') + ' · input delay ' + np.delay + ' frames');
    npSys((msg.fresh ? 'Game started: ' : 'Synced: ') + np.romTitle + '.');
    autoPaused = false; showView('play');
    sfx.play('launch', { gesture: false });
    np.playedMs = 0;
  } else if (msg.reason === 'desync') npHudLine('Resynced with the host');
  syncPlayUI(); npSyncHud();
  if (view === 'netplay') renderNetplay();
}
function npStop(announce) {
  if (!np.running) return;
  np.running = false;
  if (nes && nes.controllers) for (const p of [1, 2]) nes.controllers[p].state.fill(0x40); // nothing stays held down
  input.reset(); releaseAllInput();
  if (isHost() && announce !== false && np.rt) { npSend({ t: 'end', sess: np.sess }); npSend({ t: 'meta', playing: false }); }
  if (romLoaded) setPaused(true);
  npStatus(isHost() ? 'Session ended. Start again whenever you like.' : 'Session ended. You can keep playing on your own from here.');
  npSyncHud();
}

// ---- inputs ----
const npMaskFrom = set => { let m = 0; for (const b of set) m |= 1 << b; return m; };
function npLocalMask() { return np.slot ? (npMaskFrom(np.local[1]) | npMaskFrom(np.local[2])) & 0xff : 0; }
function npReady() {
  const f = np.frame;
  if (np.known[1] < f) return false;
  if (np.p2 && np.known[2] < f) return false;
  return true;
}
function npOnInputs(msg) {
  if (msg.sess !== np.sess || !np.running) return;
  const s = msg.s === 2 ? 2 : 1;
  let f = msg.start;
  for (const [end, mask] of msg.r) {
    for (; f <= end; f++) if (f > np.known[s]) { np.inputs[s].set(f, mask); np.known[s] = f; }
  }
}
function npFlush() {
  if (!np.pend.length) return;
  npSend({ t: 'in', sess: np.sess, s: np.slot, start: np.pendStart, r: np.pend });
  np.pend = [];
}
// Called before each emulated frame: queue our input for frame + delay, then apply both players' inputs.
function npBeforeFrame(replay) {
  const f = np.frame;
  if (!replay && np.slot && (np.slot === 1 || np.p2)) {
    const target = f + np.delay, m = npLocalMask(), s = np.slot;
    for (let t = np.known[s] + 1; t <= target; t++) {
      np.inputs[s].set(t, m); np.known[s] = t;
      if (!np.pend.length) np.pendStart = t;
      const last = np.pend[np.pend.length - 1];
      if (last && last[1] === m) last[0] = t; else np.pend.push([t, m]);
    }
    if (np.pend.length > 1 || f - np.lastFlushFrame >= 2) { npFlush(); np.lastFlushFrame = f; }
  }
  for (const p of [1, 2]) {
    const m = p === 2 && !np.p2 ? 0 : (np.inputs[p].get(f) || 0);
    const st = nes.controllers[p].state;
    for (let b = 0; b < 8; b++) st[b] = (m >> b) & 1 ? 0x41 : 0x40;
  }
  if (!replay && f % NP_HASH_EVERY === 0 && f > 0) {
    const hsh = npStateHash();
    np.hashes.set(f, hsh);
    if (!isHost() && np.slot) npSend({ t: 'h', sess: np.sess, f, h: hsh });
    if (isHost()) { const r = np.remoteHashes.get(f); if (r != null && r !== hsh) npHostSync('desync'); }
    for (const k of np.hashes.keys()) if (k < f - 3600) np.hashes.delete(k);
  }
  if (f % 300 === 0) for (const p of [1, 2]) for (const k of np.inputs[p].keys()) { if (k < f - 600) np.inputs[p].delete(k); else break; }
}
function npStateHash() {
  const m = nes.cpu.mem; let x = 0x811c9dc5;
  for (let i = 0; i < 0x800; i++) { x ^= m[i]; x = Math.imul(x, 16777619); }
  const c = nes.cpu; for (const v of [c.REG_ACC, c.REG_X, c.REG_Y, c.REG_SP, c.REG_PC]) { x ^= v & 0xffff; x = Math.imul(x, 16777619); }
  return x >>> 0;
}
function npOnHash(msg) {
  if (!isHost() || msg.sess !== np.sess || !np.running) return;
  const mine = np.hashes.get(msg.f);
  if (mine == null) { np.remoteHashes.set(msg.f, msg.h); return; }
  if (mine !== msg.h) npHostSync('desync');
}
// How many frames to run this tick: catch up when behind the other player.
function npExtraFrames() {
  const other = np.slot === 2 ? 1 : 2;
  if (np.slot === 0 || (other === 2 && !np.p2)) return np.slot === 0 ? Math.max(0, np.known[1] - np.delay - np.frame) : 0;
  const theirFrame = np.known[other] - np.delay;
  return Math.max(0, theirFrame - np.frame - 1);
}
function npSyncHud() {
  const hud = $('npHud');
  const on = np.running;
  hud.hidden = !on;
  $('npChatBtn').hidden = !npIn();
  if (!on) { hud.replaceChildren(); return; }
  let bar = hud.querySelector('.bar');
  if (!bar) { bar = h('div', { class: 'bar' }, h('i'), h('span')); hud.prepend(bar); }
  const waiting = np.waitingSince && performance.now() - np.waitingSince > 250;
  bar.classList.toggle('wait', !!waiting);
  bar.lastChild.textContent = (np.slot ? 'P' + np.slot : 'Watching') + ' · ' + (np.rtt ? Math.round(np.rtt) + ' ms' : '…') + ' · delay ' + np.delay + (waiting ? ' · waiting for ' + (np.slot === 1 ? 'Player 2' : 'the host') + '…' : '');
}
let npHudT = 0;
function npTick(t, dt) {
  if (!np.running) return;
  if (t - npHudT > 250) { npHudT = t; npSyncHud(); }
  if (np.p2 && !paused) { np.playedMs += dt; if (np.playedMs > 60000) unlockTrophy('netplay-play'); }
}
// Chat
function npChat(text) {
  text = String(text || '').trim().slice(0, 300);
  if (!text || !npIn()) return;
  npSend({ t: 'chat', text });
  npLog({ name: npDefaultName(), color: account.profile && account.profile.color }, text);
  unlockTrophy('netplay-chat');
}
$('npChatForm').addEventListener('submit', e => { e.preventDefault(); npChat($('npChatInput').value); $('npChatInput').value = ''; });
$('npChatBtn').addEventListener('click', () => { const f = $('npInChat'); f.hidden = !f.hidden; if (!f.hidden) { releaseAllInput(); $('npInChatInput').focus(); } });
$('npInChat').addEventListener('submit', e => { e.preventDefault(); npChat($('npInChatInput').value); $('npInChatInput').value = ''; $('npInChat').hidden = true; $('npInChatInput').blur(); });
$('npInChatInput').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { $('npInChat').hidden = true; e.target.blur(); } });
$('npHostBtn').addEventListener('click', busyBtn($('npHostBtn'), npHost));
$('npJoinForm').addEventListener('submit', e => { e.preventDefault(); npJoin($('npCode').value); });
$('npCode').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
$('npRefresh').addEventListener('click', npRefreshRooms);
$('npLeave').addEventListener('click', () => { if (!np.running || confirm(isHost() ? 'Close the room for everyone?' : 'Leave the room?')) npLeave(); });
$('npGoPlay').addEventListener('click', () => showView('play'));
$('npStart').addEventListener('click', busyBtn($('npStart'), npStartSession));
$('npEnd').addEventListener('click', () => { npStop(true); renderNetplay(); });
$('npRoomPublic').addEventListener('change', () => npSend({ t: 'meta', public: $('npRoomPublic').checked }));
const inviteLink = () => location.origin + location.pathname + '?join=' + np.code;
const copyText = (text, what) => (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(what + ' copied', 'ok'), () => prompt('Copy this:', text));
$('npCopyCode').addEventListener('click', () => copyText(np.code, 'Room code'));
$('npCopyLink').addEventListener('click', () => copyText(inviteLink(), 'Invite link'));
window.addEventListener('pagehide', () => { if (np.rt) { if (isHost()) npSend({ t: 'closed', reason: 'The host closed the room.' }); np.rt.leave().catch(() => {}); } if (npLobby.rt) npLobby.rt.leave().catch(() => {}); });
// Blocks actions that would make the players' games different.
function npGuard(what) {
  if (!np.running) return false;
  toast(what + ' isn’t available during netplay' + (isHost() ? '' : ' (only the host can change the game)') + '.', 'info', 'npguard');
  return true;
}

/* ---------------- Boot for online features ---------------- */
renderAccountButton();
loadDek().catch(() => {}).then(() => { if (signedIn() && !localBackup.info()) localBackup.soon(3000); });
document.addEventListener('visibilitychange', () => { if (document.hidden) flushPlay(); });
raFlushPending();
{
  const join = new URLSearchParams(location.search).get('join');
  if (join) { history.replaceState(null, '', location.pathname); setTimeout(() => npJoin(join), 300); }
}
// For automated tests only: off unless localStorage chimiNES_debug is "1".
if (pref.get('debug', '') === '1') window.chimiDebug = { np, RA, achData, localBackup, get nes() { return nes; }, get paused() { return paused; } };

/* ------------------------------------------------------------------
   Input: keyboard, gamepads, touch, Zapper
   ------------------------------------------------------------------ */
const DEFAULT_KEYS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', a: 'z', b: 'x', start: 'Enter', select: 'Shift', p2Up: 'w', p2Down: 's', p2Left: 'a', p2Right: 'd', p2A: 'j', p2B: 'k', p2Start: 'u', p2Select: 'i', zapperFire: 'Mouse1', zapperReload: 'r' };
const BUTTONS = { up: 'BUTTON_UP', down: 'BUTTON_DOWN', left: 'BUTTON_LEFT', right: 'BUTTON_RIGHT', a: 'BUTTON_A', b: 'BUTTON_B', start: 'BUTTON_START', select: 'BUTTON_SELECT' };
const P1 = ['up', 'down', 'left', 'right', 'a', 'b', 'start', 'select'];
const P2 = ['p2Up', 'p2Down', 'p2Left', 'p2Right', 'p2A', 'p2B', 'p2Start', 'p2Select'];
const LABELS = { up: 'Up', down: 'Down', left: 'Left', right: 'Right', a: 'A', b: 'B', start: 'Start', select: 'Select' };
let keybinds = { ...DEFAULT_KEYS };
{ const saved = pref.json('keybinds', null); if (saved && typeof saved === 'object') for (const k of Object.keys(DEFAULT_KEYS)) if (typeof saved[k] === 'string' && saved[k]) keybinds[k] = saved[k]; }
const norm = k => k.length === 1 ? k.toLowerCase() : k;
const pretty = k => ({ ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ' ': 'Space', Escape: 'Esc', Control: 'Ctrl', Mouse1: 'Mouse 1' }[k] || (k.length === 1 ? k.toUpperCase() : k));
const btnCode = name => window.jsnes && jsnes.Controller ? jsnes.Controller[BUTTONS[name]] : null;
function bindingFor(key) {
  const n = norm(key);
  for (const action of P1) if (norm(keybinds[action]) === n) return { player: 1, button: btnCode(action) };
  for (let i = 0; i < P2.length; i++) if (norm(keybinds[P2[i]]) === n) return { player: 2, button: btnCode(P1[i]) };
  return null;
}
const isBound = key => Object.values(keybinds).some(v => norm(v) === norm(key));

// Build the key table.
{
  const table = $('keyTable');
  P1.forEach((a, i) => {
    const l = document.createElement('span'); l.textContent = LABELS[a];
    const b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'key'; b1.dataset.bind = a;
    const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'key'; b2.dataset.bind = P2[i];
    table.append(l, b1, b2);
  });
}
let listeningFor = null;
function renderKeybinds() { document.querySelectorAll('.key[data-bind]').forEach(b => { b.textContent = pretty(keybinds[b.dataset.bind]); b.classList.toggle('listening', b.dataset.bind === listeningFor); }); }
function stopListening(msg) { listeningFor = null; renderKeybinds(); if (msg) $('keybindHelp').textContent = msg; }
document.querySelectorAll('.key[data-bind]').forEach(b => b.addEventListener('click', () => {
  listeningFor = b.dataset.bind; renderKeybinds();
  $('keybindHelp').textContent = 'Press a key for ' + (b.dataset.bind.startsWith('zapper') ? 'the Zapper' : b.closest('.keys') ? 'this button' : b.dataset.bind) + '… (Esc cancels)';
}));
$('resetKeybinds').addEventListener('click', () => { keybinds = { ...DEFAULT_KEYS }; pref.setJson('keybinds', keybinds); stopListening('Default keys restored.'); });
renderKeybinds();

const heldKeys = new Map();
let zapperOn = false, zapperDown = false, zapperWasDown = false;
const isTyping = t => t && (t.isContentEditable || (t.tagName === 'INPUT' && !['checkbox', 'range', 'radio', 'button'].includes(t.type)) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
const settingsDialog = $('settings');

window.addEventListener('keydown', e => {
  if (listeningFor) {
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { stopListening('Change cancelled.'); return; }
    const chosen = norm(e.key);
    const dup = Object.keys(keybinds).find(k => k !== listeningFor && norm(keybinds[k]) === chosen);
    if (dup) { $('keybindHelp').textContent = '“' + pretty(e.key) + '” is already used. Pick another key or change that one first.'; return; }
    keybinds[listeningFor] = e.key; pref.setJson('keybinds', keybinds); stopListening('Saved.');
    return;
  }
  if (anyDialogOpen() || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  if ((view !== 'play' && !isFullscreen()) || qmOpen) return;
  const id = norm(e.key), code = e.code || id;
  if (zapperOn && keybinds.zapperFire !== 'Mouse1' && id === norm(keybinds.zapperFire)) { e.preventDefault(); if (!e.repeat) { zapperDown = true; zapperAt(null, true); } return; }
  if (zapperOn && id === norm(keybinds.zapperReload)) { e.preventDefault(); zapperDown = false; zapperAt(null, false, true); return; }
  const b = bindingFor(e.key);
  if (b && b.button != null) {
    e.preventDefault();
    if (nes && romLoaded && !paused && !heldKeys.has(code)) { heldKeys.set(code, b); input.press(b.player, b.button, 'k:' + code); }
    return;
  }
  if (e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); if (e.target && e.target.blur && e.target !== document.body) e.target.blur(); togglePause(); }
  else if (e.key === 'F2') { e.preventDefault(); quickSave(); }
  else if (e.key === 'F4') { e.preventDefault(); quickLoad(); }
  else if (id === 'f') { e.preventDefault(); toggleFullscreen(); }
  else if (id === 'm') { e.preventDefault(); setSound(!soundToggle.checked); }
});
window.addEventListener('keyup', e => {
  const id = norm(e.key), code = e.code || id;
  if (zapperOn && keybinds.zapperFire !== 'Mouse1' && id === norm(keybinds.zapperFire)) { zapperDown = false; zapperAt(null, false); }
  const b = heldKeys.get(code);
  if (b) { heldKeys.delete(code); input.release(b.player, b.button, 'k:' + code); }
});
// Stuck buttons were possible when focus left the page mid-press; release everything instead.
window.addEventListener('blur', () => releaseAllInput());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { releaseAllInput(); if (romLoaded && !paused && autosaveOn) saveState(true).catch(() => {}); }
  else { lastTick = 0; acc = 0; if (romLoaded && !paused) resumeAudio(); }
});
window.addEventListener('pagehide', () => { if (romLoaded && !paused && autosaveOn) saveState(true).catch(() => {}); });

/* Input manager: every source (keyboard, controller, touch, turbo) presses and releases
   through here. A NES button stays down while any source holds it, and opposite directions
   (left+right, up+down) resolve to the most recent one, like a real D-pad. */
const input = (() => {
  const held = { 1: new Map(), 2: new Map() };   // button -> Set of sources holding it
  const applied = { 1: new Set(), 2: new Set() }; // buttons currently down on the NES
  const since = { 1: new Map(), 2: new Map() };   // button -> time it was last pressed
  function sync(p) {
    if (!nes || !window.jsnes) return;
    const C = jsnes.Controller, want = new Set(held[p].keys());
    for (const [a, b] of [[C.BUTTON_LEFT, C.BUTTON_RIGHT], [C.BUTTON_UP, C.BUTTON_DOWN]])
      if (want.has(a) && want.has(b)) want.delete((since[p].get(a) || 0) >= (since[p].get(b) || 0) ? b : a);
    if (np.running) { np.local[p] = want; return; } // netplay applies inputs itself, frame by frame
    for (const b of [...applied[p]]) if (!want.has(b)) { nes.buttonUp(p, b); applied[p].delete(b); }
    for (const b of want) if (!applied[p].has(b)) { nes.buttonDown(p, b); applied[p].add(b); }
  }
  return {
    press(p, button, src) {
      if (button == null) return;
      let set = held[p].get(button);
      if (!set) { set = new Set(); held[p].set(button, set); since[p].set(button, performance.now()); }
      set.add(src); sync(p);
    },
    release(p, button, src) {
      const set = held[p].get(button); if (!set) return;
      set.delete(src); if (!set.size) held[p].delete(button);
      sync(p);
    },
    releaseAll() { for (const p of [1, 2]) { held[p].clear(); sync(p); } },
    reset() { for (const p of [1, 2]) { held[p].clear(); applied[p].clear(); since[p].clear(); } } // new console instance
  };
})();
function releaseAllInput() {
  input.releaseAll();
  heldKeys.clear(); padPrev.clear(); releaseTurbo();
  for (const [pid, entry] of touchHeld) { entry.el.classList.remove('on'); try { entry.el.releasePointerCapture(pid); } catch (_) {} }
  touchHeld.clear();
  if (zapperDown) { zapperDown = false; zapperAt(null, false); }
}

/* Gamepads: the first two real controllers drive players 1 and 2.
   Buttons are remappable; the D-pad, left stick and (on generic pads) the hat switch always steer. */
const PAD_ACTIONS = [['a', 'A'], ['b', 'B'], ['turboA', 'Turbo A'], ['turboB', 'Turbo B'], ['select', 'Select'], ['start', 'Start']];
const PAD_DIRS = { up: [12], down: [13], left: [14], right: [15] };
const PAD_PRESETS = {
  xbox: { a: [0], b: [2], turboA: [1], turboB: [3], select: [8], start: [9] },      // bottom = A, left = B
  nintendo: { a: [1], b: [0], turboA: [3], turboB: [2], select: [8], start: [9] }   // right = A, bottom = B (NES / RetroArch)
};
const PAD_NAMES = ['A / Cross', 'B / Circle', 'X / Square', 'Y / Triangle', 'LB / L1', 'RB / R1', 'LT / L2', 'RT / R2', 'View / Select', 'Menu / Start', 'Left stick', 'Right stick', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'Home'];
const padName = n => (PAD_NAMES[n] || 'Button') + ' · ' + n;
let padBinds = (() => {
  const b = { ...PAD_PRESETS.xbox }, saved = pref.json('padbinds', null);
  if (saved && typeof saved === 'object') for (const [k] of PAD_ACTIONS) if (Array.isArray(saved[k]) && saved[k].length && saved[k].every(n => Number.isInteger(n) && n >= 0 && n < 32)) b[k] = saved[k].slice(0, 2);
  return b;
})();
// Real controllers first: standard-mapped pads, then others; skip devices with almost no buttons.
function gamepadList() {
  if (!navigator.getGamepads) return [];
  let list = [];
  try { list = [...navigator.getGamepads()]; } catch (_) { return []; }
  return list.filter(p => p && p.connected && p.buttons && p.buttons.length >= 4)
    .sort((a, b) => ((b.mapping === 'standard') - (a.mapping === 'standard')) || a.index - b.index);
}
const padPressed = (pad, n) => { const b = pad.buttons[n]; return !!b && (b.pressed || b.value > 0.5); };
const stickState = new Map();
function padDirs(pad) {
  const ax = pad.axes || [], st = stickState.get(pad.index) || { l: false, r: false, u: false, d: false };
  const hyst = (was, v) => was ? v > 0.35 : v > 0.55; // press at 0.55, release below 0.35: no flicker at the edge
  st.l = hyst(st.l, -(ax[0] || 0)); st.r = hyst(st.r, ax[0] || 0); st.u = hyst(st.u, -(ax[1] || 0)); st.d = hyst(st.d, ax[1] || 0);
  stickState.set(pad.index, st);
  const d = { up: st.u, down: st.d, left: st.l, right: st.r };
  for (const k in PAD_DIRS) if (PAD_DIRS[k].some(n => padPressed(pad, n))) d[k] = true;
  // Generic (non-standard) USB pads report the D-pad as a hat switch on axis 9.
  if (pad.mapping !== 'standard' && ax.length >= 10 && ax[9] >= -1.05 && ax[9] <= 1.05) {
    const pos = Math.round((ax[9] + 1) / 0.2857); // 0 up, 1 up-right, 2 right, 3 down-right, 4 down, 5 down-left, 6 left, 7 up-left
    if ([7, 0, 1].includes(pos)) d.up = true; if ([1, 2, 3].includes(pos)) d.right = true;
    if ([3, 4, 5].includes(pos)) d.down = true; if ([5, 6, 7].includes(pos)) d.left = true;
  }
  return d;
}
const padPrev = new Map();     // "padIndex:player" -> Set of NES buttons currently held
const padBlocked = new Set();  // buttons still held from a menu; ignored until released
let padSeed = false, padStatusKey = '';
const turboHeld = { 1: { a: false, b: false }, 2: { a: false, b: false } };
const turboOn = { 1: { a: false, b: false }, 2: { a: false, b: false } };
let turboPhase = 0;
function updatePadStatus(pads) {
  const key = pads.map(p => p.index + p.id).join('|');
  if (key === padStatusKey) return;
  padStatusKey = key;
  const short = p => (p.id.split('(')[0].trim() || 'Controller').slice(0, 40);
  $('gamepadStatus').textContent = pads.length ? pads.slice(0, 2).map((p, i) => 'Player ' + (i + 1) + ': ' + short(p) + (p.mapping === 'standard' ? '' : ' (generic)')).join(' · ') : 'Connect a controller and press any button.';
}
function pollGamepads() {
  const pads = gamepadList();
  updatePadStatus(pads);
  const seen = new Set();
  pads.slice(0, 2).forEach((pad, i) => {
    const player = i + 1, key = pad.index + ':' + player;
    seen.add(key);
    const prev = padPrev.get(key) || new Set(), next = new Set();
    const dirs = padDirs(pad);
    const state = { up: dirs.up, down: dirs.down, left: dirs.left, right: dirs.right };
    for (const [k] of PAD_ACTIONS) state[k] = (padBinds[k] || []).some(n => padPressed(pad, n));
    for (const action in state) {
      const id = key + ':' + action, on = state[action];
      if (padSeed && on) padBlocked.add(id);
      if (padBlocked.has(id)) { if (!on) padBlocked.delete(id); if (action.startsWith('turbo')) turboHeld[player][action === 'turboA' ? 'a' : 'b'] = false; continue; }
      if (action === 'turboA') { turboHeld[player].a = on; continue; }
      if (action === 'turboB') { turboHeld[player].b = on; continue; }
      if (on) next.add(action);
      const c = btnCode(action);
      if (on && !prev.has(action)) input.press(player, c, 'p:' + key + ':' + action);
      else if (!on && prev.has(action)) input.release(player, c, 'p:' + key + ':' + action);
    }
    padPrev.set(key, next);
  });
  padSeed = false;
  // A controller that disappears mid-press must not leave buttons stuck down.
  for (const [key, set] of padPrev) if (!seen.has(key)) {
    const player = Number(key.split(':')[1]);
    for (const a of set) input.release(player, btnCode(a), 'p:' + key + ':' + a);
    padPrev.delete(key);
    turboHeld[player].a = turboHeld[player].b = false;
  }
}
// Turbo: 15 presses per second (2 frames on, 2 off), driven by emulated frames.
function applyTurbo() {
  if (!nes) return;
  turboPhase = (turboPhase + 1) % 4;
  for (const p of [1, 2]) for (const k of ['a', 'b']) {
    const want = turboHeld[p][k] && turboPhase < 2;
    if (want === turboOn[p][k]) continue;
    turboOn[p][k] = want;
    want ? input.press(p, btnCode(k), 'turbo:' + k) : input.release(p, btnCode(k), 'turbo:' + k);
  }
}
function releaseTurbo() {
  for (const p of [1, 2]) for (const k of ['a', 'b']) {
    if (turboOn[p][k]) input.release(p, btnCode(k), 'turbo:' + k);
    turboOn[p][k] = turboHeld[p][k] = false;
  }
}
window.addEventListener('gamepadconnected', e => { toast('Controller connected: ' + (e.gamepad.id.split('(')[0].trim() || 'gamepad'), 'ok'); padStatusKey = ''; updatePadStatus(gamepadList()); });
window.addEventListener('gamepaddisconnected', () => { padStatusKey = ''; if (romLoaded && !paused) pollGamepads(); else updatePadStatus(gamepadList()); });

/* Controller button remapping (Settings → Controls) */
let padListening = null, padListenPrev = null;
function renderPadBinds() {
  const t = $('padTable');
  t.replaceChildren(...PAD_ACTIONS.flatMap(([k, label]) => {
    const l = document.createElement('span'); l.textContent = label;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'key pad-key' + (padListening === k ? ' listening' : '');
    b.textContent = padListening === k ? 'Press a button…' : (padBinds[k] || []).map(padName).join(', ') || '—';
    b.addEventListener('click', () => { padListening = k; padListenPrev = null; renderPadBinds(); $('padHelp').textContent = 'Press the controller button for ' + label + '. Press Esc or click elsewhere to cancel.'; });
    return [l, b];
  }));
  const match = Object.keys(PAD_PRESETS).find(p => PAD_ACTIONS.every(([k]) => JSON.stringify(PAD_PRESETS[p][k]) === JSON.stringify(padBinds[k])));
  $('padPreset').value = match || 'custom';
  $('padPresetCustom').hidden = !!match;
}
function savePadBinds() { pref.setJson('padbinds', padBinds); renderPadBinds(); }
function cancelPadListen(msg) { if (!padListening) return; padListening = null; padListenPrev = null; renderPadBinds(); if (msg) $('padHelp').textContent = msg; }
function capturePadBind() {
  const pad = gamepadList()[0]; if (!pad) return;
  const now = new Set(pad.buttons.map((_, i) => i).filter(i => padPressed(pad, i)));
  if (padListenPrev === null) { padListenPrev = now; return; } // ignore whatever was already held
  const fresh = [...now].find(i => !padListenPrev.has(i));
  padListenPrev = now;
  if (fresh == null) return;
  const action = padListening;
  for (const [k] of PAD_ACTIONS) if (k !== action) padBinds[k] = (padBinds[k] || []).filter(n => n !== fresh); // a button does one thing
  padBinds[action] = [fresh];
  padListening = null; padListenPrev = null;
  savePadBinds();
  $('padHelp').textContent = 'Saved: ' + padName(fresh) + ' → ' + PAD_ACTIONS.find(a => a[0] === action)[1] + '.';
  sfx.play('success', { gesture: false });
}
$('padPreset').addEventListener('change', e => {
  const p = PAD_PRESETS[e.target.value]; if (!p) return;
  padBinds = { ...p }; savePadBinds(); $('padHelp').textContent = 'Layout applied.';
});
$('resetPadBinds').addEventListener('click', () => { padBinds = { ...PAD_PRESETS.xbox }; cancelPadListen(); savePadBinds(); $('padHelp').textContent = 'Controller buttons reset.'; });
document.addEventListener('pointerdown', e => { if (padListening && !e.target.closest('.pad-key')) cancelPadListen('Cancelled.'); }, true);
window.addEventListener('keydown', e => { if (padListening && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancelPadListen('Cancelled.'); } }, true);
renderPadBinds();

/* Touch controls */
const touchHeld = new Map();
const touchToggle = $('touchControlsToggle');
function setTouch(on) {
  touchToggle.checked = on; $('touchControls').hidden = !on; pref.set('touchControls', on ? '1' : '0');
  if (!on) releaseAllInput();
}
setTouch(pref.bool('touchControls', window.matchMedia('(pointer: coarse)').matches));
touchToggle.addEventListener('change', () => setTouch(touchToggle.checked));
document.querySelectorAll('[data-touch]').forEach(el => {
  const name = el.dataset.touch;
  const down = e => {
    e.preventDefault(); e.stopPropagation();
    if (!romLoaded || !nes || touchHeld.has(e.pointerId)) return;
    const value = btnCode(name); if (value == null) return;
    touchHeld.set(e.pointerId, { el, value });
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
    el.classList.add('on'); input.press(1, value, 't:' + e.pointerId);
    if (navigator.vibrate) try { navigator.vibrate(8); } catch (_) {}
  };
  const up = e => {
    const entry = touchHeld.get(e.pointerId); if (!entry) return;
    touchHeld.delete(e.pointerId);
    input.release(1, entry.value, 't:' + e.pointerId);
    if (![...touchHeld.values()].some(x => x.el === el)) el.classList.remove('on');
  };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', e => e.preventDefault());
});

/* Zapper */
const zapperToggle = $('zapperToggle');
function setZapper(on, announce = false) {
  zapperOn = on; zapperToggle.checked = on; stage.classList.toggle('zapper', on); pref.set('zapper', on ? '1' : '0');
  if (announce) toast(on ? 'Zapper on — aim and click the screen' : 'Zapper off');
}
function zapperAt(e, fire, offscreen = false) {
  if (!zapperOn || !romLoaded || !nes) return;
  let x = -1, y = -1;
  if (!offscreen) {
    const r = canvas.getBoundingClientRect();
    const cx = e ? e.clientX : r.left + r.width / 2, cy = e ? e.clientY : r.top + r.height / 2;
    x = clamp(Math.floor((cx - r.left) / r.width * NES_W), 0, NES_W - 1);
    y = clamp(Math.floor((cy - r.top) / r.height * NES_H), 0, NES_H - 1);
  }
  if (typeof nes.zapperMove === 'function') nes.zapperMove(x, y);
  if (fire && !zapperWasDown && typeof nes.zapperFireDown === 'function') nes.zapperFireDown();
  else if (!fire && zapperWasDown && typeof nes.zapperFireUp === 'function') nes.zapperFireUp();
  zapperWasDown = !!fire;
}
function attachCanvasEvents() {
  canvas.addEventListener('pointermove', e => { if (zapperOn) zapperAt(e, zapperDown); });
  canvas.addEventListener('pointerdown', e => {
    if (!zapperOn || e.button !== 0 || keybinds.zapperFire !== 'Mouse1') return;
    e.preventDefault(); zapperDown = true; zapperAt(e, true);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  });
  const up = e => { if (zapperDown && keybinds.zapperFire === 'Mouse1') { zapperDown = false; zapperAt(e, false); } };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('contextmenu', e => { if (zapperOn) e.preventDefault(); });
  canvas.addEventListener('dblclick', () => { if (!zapperOn && romLoaded) toggleFullscreen(); });
}
attachCanvasEvents();
setZapper(pref.bool('zapper', false));
zapperToggle.addEventListener('change', () => setZapper(zapperToggle.checked, true));

/* ------------------------------------------------------------------
   Dock controls
   ------------------------------------------------------------------ */
$('pauseBtn').addEventListener('click', () => { resumeAudio(); togglePause(); });
$('pauseVeil').addEventListener('click', () => { resumeAudio(); sfx.play('resume'); setPaused(false); });
function resetGame() {
  if (!nes || !romLoaded) return;
  if (np.running && !isHost()) { npGuard('Resetting'); return; }
  releaseAllInput(); clearAudio(); nes.reset();
  for (const c of genieCheats) c.injected = c.original = null;
  setPaused(false); toast('Console reset');
  if (np.running) npHostSync('the host reset the game');
}
$('exportStatesBtn').addEventListener('click', async () => { try { await exportAllStates(); } catch (e) { toast(errMsg(e), 'error'); } });
$('importStateBtn').addEventListener('click', () => $('stateFile').click());
$('stateFile').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
  try { await importStateFile(f); } catch (err) { toast('Import failed: ' + errMsg(err), 'error'); }
});

function setSpeed(v, announce) {
  if (np.running && Number(v) !== 1) { npGuard('Changing speed'); speed = 1; return; }
  speed = clamp(Number(v) || 1, 0.25, 4);
  if (!SPEED_OPTIONS.includes(speed)) speed = 1;
  pref.set('speed', speed); acc = 0;
  if (announce) toast('Speed ' + speed + '×', 'info', 'speed', 1400);
}
setSpeed(pref.get('speed', 1), false);

function setSound(on) {
  soundToggle.checked = on; pref.set('sound', on ? '1' : '0');
  if (on) { if (!resumeAudio()) toast('Web Audio isn’t available in this browser.', 'error'); }
  else clearAudio();
}
setSound(soundToggle.checked);
soundToggle.addEventListener('change', () => setSound(soundToggle.checked));
function paintRange(r) { const min = Number(r.min) || 0, max = Number(r.max) || 1; r.style.setProperty('--p', ((Number(r.value) - min) / (max - min) * 100) + '%'); }
volumeInput.addEventListener('input', () => { pref.set('volume', volumeInput.value); $('volumeOut').textContent = volumeInput.value; paintRange(volumeInput); applyVolume(); });
$('volumeOut').textContent = volumeInput.value; paintRange(volumeInput);

/* Fullscreen */
function toggleFullscreen() {
  const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  try {
    if (isFullscreen()) exit.call(document);
    else if (req) { const p = req.call(stage); if (p && p.catch) p.catch(() => toast('Fullscreen isn’t available here.', 'error')); }
    else toast('Fullscreen isn’t available in this browser.', 'error');
  } catch (_) { toast('Fullscreen isn’t available here.', 'error'); }
}
let uiTimer = 0;
function pokeFullscreenUI() {
  if (!isFullscreen()) return;
  stage.classList.add('show-ui'); stage.classList.remove('hide-cursor');
  clearTimeout(uiTimer);
  uiTimer = setTimeout(() => { stage.classList.remove('show-ui'); if (!qmOpen && !zapperOn) stage.classList.add('hide-cursor'); }, 2500);
}
stage.addEventListener('pointermove', pokeFullscreenUI);
stage.addEventListener('pointerdown', pokeFullscreenUI);
$('fsMenuBtn').addEventListener('click', e => { e.stopPropagation(); openQuickMenu(); });
function onFullscreenChange() {
  const on = isFullscreen();
  stage.classList.toggle('is-fs', on);
  if (on) {
    stage.append(toastBox); // notifications stay visible in fullscreen
    pokeFullscreenUI();
    // Keyboard Lock lets Esc open the Quick Menu instead of leaving fullscreen (hold Esc to exit).
    const hint = locked => toast(locked ? 'Quick Menu: Esc · Hold Esc to leave fullscreen' : 'Quick Menu: ` or F1 · Esc leaves fullscreen', 'info', 'fs', 3500);
    if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(['Escape']).then(() => hint(true), () => hint(false));
    else hint(false);
  } else {
    document.body.append(toastBox);
    if (navigator.keyboard && navigator.keyboard.unlock) try { navigator.keyboard.unlock(); } catch (_) {}
    clearTimeout(uiTimer); stage.classList.remove('show-ui', 'hide-cursor');
  }
  layoutScreen();
}
document.addEventListener('fullscreenchange', onFullscreenChange);
document.addEventListener('webkitfullscreenchange', onFullscreenChange);

/* ------------------------------------------------------------------
   Settings drawer
   ------------------------------------------------------------------ */
const openSettings = () => { $('app').classList.remove('nav-open'); settingsDialog.showModal(); releaseAllInput(); };
$('topSettingsBtn').addEventListener('click', openSettings);
$('closeSettings').addEventListener('click', () => settingsDialog.close());
settingsDialog.addEventListener('click', e => { if (e.target === settingsDialog) settingsDialog.close(); });
settingsDialog.addEventListener('close', () => { if (listeningFor) stopListening(); cancelPadListen(); });
document.querySelectorAll('#settingsTabs [data-tab]').forEach(tab => tab.addEventListener('click', () => {
  document.querySelectorAll('#settingsTabs [data-tab]').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
  document.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== tab.dataset.tab);
  settingsDialog.querySelector('.drawer-body').scrollTop = 0;
}));

// Effect sliders
function sliderRow(key, label, min, max, step, value, onInput) {
  const row = document.createElement('div'); row.className = 'row slider'; row.dataset.key = key;
  const id = 'fx_' + key;
  row.innerHTML = `<label for="${id}"></label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}"><output></output>`;
  row.querySelector('label').textContent = label;
  const input = row.querySelector('input'), out = row.querySelector('output');
  const show = () => { out.textContent = key === 'bright' || key === 'sat' ? Math.round(input.value * 100) + '%' : Math.round(input.value * 100); paintRange(input); };
  input.value = value; show();
  input.addEventListener('input', () => { show(); onInput(Number(input.value)); });
  row.set = v => { input.value = v; show(); };
  return row;
}
const fxRows = {};
for (const [k, label] of FX) {
  fxRows[k] = sliderRow(k, label, 0, 1, 0.01, display[k], v => { display[k] = v; display.preset = 'custom'; syncPresets(); saveDisplay(); needsDraw = true; });
  $('fxSliders').append(fxRows[k]);
}
for (const [k, label, min, max] of ADJUST) {
  fxRows[k] = sliderRow(k, label, min, max, 0.01, display[k], v => { display[k] = v; saveDisplay(); needsDraw = true; });
  $('adjustSliders').append(fxRows[k]);
}
for (const [k, label] of ANIM) {
  fxRows[k] = sliderRow(k, label, 0, 1, 0.01, display[k], v => { display[k] = v; saveDisplay(); needsDraw = true; });
  $('animSliders').append(fxRows[k]);
}
function setAnimate(on) {
  display.animate = !!on; $('fxAnimate').checked = display.animate; saveDisplay(); needsDraw = true; syncFxAvailability();
}
$('fxAnimate').checked = display.animate;
$('fxAnimate').addEventListener('change', () => setAnimate($('fxAnimate').checked));
function syncPresets() {
  document.querySelectorAll('[data-preset]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.preset === display.preset)));
  $('customTag').hidden = display.preset !== 'custom';
}
document.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
  const p = PRESETS[b.dataset.preset];
  Object.assign(display, p, { preset: b.dataset.preset });
  for (const k in p) fxRows[k].set(p[k]);
  syncPresets(); saveDisplay(); needsDraw = true;
}));
syncPresets();
function syncFxAvailability() {
  const full = renderer && renderer.supportsAll;
  for (const k of ['curve', 'mask', 'bloom', 'aberr']) fxRows[k].classList.toggle('disabled', !full);
  for (const [k] of ANIM) fxRows[k].classList.toggle('disabled', !display.animate || (!full && (k === 'aNoise' || k === 'aJitter')));
  $('fxNote').hidden = full;
  $('fxNote').textContent = 'Curvature, phosphor mask, bloom and color fringing need WebGPU. Your browser is using the Canvas 2D fallback; try a recent Chrome, Edge or Safari for the full effect set.';
}

function bindSelect(id, key, after) {
  const el = $(id); el.value = display[key];
  el.addEventListener('change', () => { display[key] = el.value; saveDisplay(); needsDraw = true; if (after) after(); });
}
bindSelect('filter', 'filter');
bindSelect('colorRendering', 'color');
bindSelect('scale', 'scale', layoutScreen);
bindSelect('aspect', 'aspect', layoutScreen);
function bindSwitch(id, key, after) {
  const el = $(id); el.checked = !!display[key];
  el.addEventListener('change', () => { display[key] = el.checked; saveDisplay(); if (after) after(); });
}
bindSwitch('ambientToggle', 'ambient', () => { if (display.ambient && romLoaded) updateAmbient(); else clearAmbient(); });
bindSwitch('fpsToggle', 'fps', () => { $('fpsOverlay').hidden = !display.fps; emuFrames = 0; fpsWindow = performance.now(); });
$('fpsOverlay').hidden = !display.fps;

// Play settings
function bindPrefSwitch(id, key, def, after) {
  const el = $(id); el.checked = pref.bool(key, def);
  el.addEventListener('change', () => { pref.set(key, el.checked ? '1' : '0'); if (after) after(el.checked); });
  return el.checked;
}
bindPrefSwitch('autostart', 'autostart', true);
bindPrefSwitch('resumeAutosave', 'resumeAutosave', true);
autosaveOn = bindPrefSwitch('autosaveToggle', 'autosave', true, on => { autosaveOn = on; lastAutosave = performance.now(); toast(on ? 'Autosave on' : 'Autosave off', 'info', 'autosave'); });
{
  const sel = $('autosaveInterval');
  const saved = Number(pref.get('autosave_interval', 5));
  const opts = [...sel.options].map(o => Number(o.value));
  const pick = opts.reduce((best, v) => Math.abs(v - saved) < Math.abs(best - saved) ? v : best, 5);
  sel.value = String(pick); autosaveMs = pick * 1000;
  sel.addEventListener('change', () => { autosaveMs = Number(sel.value) * 1000; pref.set('autosave_interval', sel.value); lastAutosave = performance.now(); });
}

/* ------------------------------------------------------------------
   Themes: full palettes (the original chimiNES set plus new ones)
   [id, name, bg, panel, line, accent, accent2, text, muted, light]
   ------------------------------------------------------------------ */
const THEMES = [
  ['default', 'Neon Blue', '#030916', '#06172a', '#075ba9', '#078cff', '#00c8ff', '#edf6ff', '#83b5ef'],
  ['steam', 'Steam Deck', '#171a21', '#1b2838', '#2a475e', '#1a9fff', '#66c0f4', '#e6edf3', '#8f98a0'],
  ['epic', 'Epic Night', '#0f0f12', '#18181c', '#2d2d33', '#26bbff', '#ffffff', '#f5f5f5', '#a0a0a8'],
  ['synthwave', 'Synthwave', '#0d0221', '#1b0a3a', '#6b2c91', '#ff2a6d', '#05d9e8', '#f9f1ff', '#c2a6e6'],
  ['famicom', 'Famicom', '#17110f', '#2a1f1b', '#7a2a2e', '#c8102e', '#e8c58a', '#f6ecdc', '#c9b7a0'],
  ['gameboy', 'Pocket Green', '#0f1a0f', '#1b2e1b', '#41692f', '#8bac0f', '#c7e86f', '#e8f5cc', '#a3c18a'],
  ['purple', 'Purple Haze', '#10091b', '#29143f', '#7543a6', '#9a5cff', '#d09aff', '#f7efff', '#c2a4e8'],
  ['forest', 'Forest', '#07130d', '#0d2a1b', '#28764b', '#20a85b', '#6bf0a2', '#edfff3', '#9bd6b1'],
  ['sunset', 'Sunset', '#1b0c0b', '#3c1b16', '#a64c32', '#f06c3d', '#ffc06b', '#fff4e9', '#e8b49a'],
  ['red', 'Arcade Red', '#190608', '#40101a', '#a3293a', '#ff334f', '#ff687b', '#fff0f2', '#e5a2ac'],
  ['orange', 'Electric Orange', '#1b1005', '#422509', '#a85a13', '#ff8b1f', '#ffd080', '#fff7eb', '#e8bf91'],
  ['pink', 'Hot Pink', '#1a0715', '#3b1240', '#a33b87', '#ed4fc2', '#ff9be6', '#fff0fb', '#e3a9d4'],
  ['ocean', 'Deep Ocean', '#04131c', '#0a3546', '#167d91', '#00a9cf', '#70f1ff', '#eaffff', '#92d2dc'],
  ['gold', 'Retro Gold', '#171105', '#3b2b0b', '#9a7620', '#d4a52c', '#ffe28a', '#fff9e6', '#d9c58b'],
  ['teal', 'Neon Teal', '#041513', '#0b3934', '#16877e', '#00b9a7', '#72ffe6', '#eafffa', '#9bd8ce'],
  ['amber', 'Amber Glow', '#191105', '#402b0b', '#a87518', '#e59b18', '#ffe09a', '#fff8e8', '#dec18b'],
  ['matrix', 'Matrix Green', '#020b04', '#09240e', '#17652a', '#20d84a', '#7dff91', '#e9ffec', '#8ccf98'],
  ['lavender', 'Soft Lavender', '#110e1b', '#2b2342', '#8976b8', '#aa92ff', '#e0d5ff', '#faf7ff', '#c1b4e6'],
  ['slate', 'Slate Gray', '#10151c', '#273442', '#526779', '#7b9bb6', '#c5e5ff', '#f0f6fb', '#a9bdce'],
  ['ice', 'Arctic Ice', '#07131d', '#14384b', '#397d9b', '#5ccaff', '#d5f4ff', '#f0fbff', '#9dc8d9'],
  ['copper', 'Copper Forge', '#1a0d08', '#482718', '#9c5738', '#d67d4e', '#ffc29b', '#fff3ec', '#d8a58e'],
  ['ultraviolet', 'Ultraviolet', '#10051c', '#39185b', '#7742b0', '#b66cff', '#e4c2ff', '#fbf3ff', '#c5a5df'],
  ['cream', 'Warm Cream', '#19170f', '#403b28', '#9c9163', '#d4c17e', '#fff0bd', '#fffbed', '#d2c9a7'],
  ['black', 'Midnight Black', '#050505', '#18181c', '#42424a', '#a8a8b8', '#f5f5ff', '#f5f5f7', '#b0b0bb'],
  ['vantablack', 'Vantablack', '#000000', '#080808', '#1c1c1c', '#d0d0d0', '#ffffff', '#f4f4f4', '#888888'],
  ['light', 'Light', '#eaf1f8', '#ffffff', '#9db6ce', '#2466c5', '#0758a8', '#172b40', '#4c6882', 1],
  ['paper', 'Paper', '#f3ede3', '#fffaf2', '#d6c6ab', '#d1492e', '#8a5a2b', '#2b2118', '#7a6a58', 1],
  ['snow', 'Snow', '#f2f4f7', '#ffffff', '#cfd5de', '#16181d', '#4b8dff', '#16181d', '#5f6573', 1]
];
let themeId = pref.get('theme', 'default');
let uiStyle = pref.get('uiStyle', 'gradient') === 'solid' ? 'flat' : 'glow';
function inkFor(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const lin = c => c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4);
  return (0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)) > 0.4 ? '#111' : '#fff';
}
function applyTheme() {
  const t = THEMES.find(x => x[0] === themeId) || THEMES[0];
  themeId = t[0];
  const root = document.documentElement;
  ['--bg', '--panel', '--line', '--accent', '--accent-2', '--text', '--muted'].forEach((v, i) => root.style.setProperty(v, t[i + 2]));
  root.style.setProperty('--accent-ink', inkFor(t[5]));
  if (t[9]) root.setAttribute('data-light', ''); else root.removeAttribute('data-light');
  root.setAttribute('data-style', uiStyle);
  document.querySelector('meta[name=theme-color]').content = t[2];
  ribbon.colors();
  document.querySelectorAll('.theme-card').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.theme === themeId)));
  document.querySelectorAll('#styleSeg [data-style]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.style === uiStyle)));
}
{
  const grid = $('themeGrid');
  for (const t of THEMES) {
    const c = document.createElement('button'); c.type = 'button'; c.className = 'theme-card'; c.dataset.theme = t[0];
    [['--tbg', 2], ['--tpanel', 3], ['--tline', 4], ['--tacc', 5], ['--tacc2', 6], ['--ttext', 7]].forEach(([v, i]) => c.style.setProperty(v, t[i]));
    c.innerHTML = '<span class="tprev"><i></i><span><b></b><b></b><em></em></span></span><span class="tname"></span>';
    c.querySelector('.tname').textContent = t[1];
    c.addEventListener('click', () => { themeId = t[0]; pref.set('theme', themeId); applyTheme(); unlockTrophy('themes'); });
    grid.append(c);
  }
}
document.querySelectorAll('#styleSeg [data-style]').forEach(b => b.addEventListener('click', () => { uiStyle = b.dataset.style; pref.set('uiStyle', uiStyle === 'flat' ? 'solid' : 'gradient'); applyTheme(); }));
applyTheme();

// Prefer the bundled favicon.png when it's available.
{ const probe = new Image(); probe.onload = () => { $('siteFavicon').href = probe.src; }; probe.src = new URL('favicon.png', document.baseURI).href; }

/* ------------------------------------------------------------------
   Wire menu sounds to the interface (event delegation)
   ------------------------------------------------------------------ */
{
  const CLOSE_IDS = new Set(['closeSettings', 'gdClose', 'gdCancel', 'sgdbClose']);
  const SILENT_IDS = new Set(['pauseBtn', 'pauseVeil']); // these play their own pause/resume sounds
  const usesIcon = (el, icon) => !!el.querySelector(`use[href="#i-${icon}"]`);
  function soundFor(el) {
    if (el.dataset.sfx) return el.dataset.sfx;
    if (SILENT_IDS.has(el.id)) return null;
    if (CLOSE_IDS.has(el.id)) return 'back';
    if (el.matches('.cats [data-view], .orb')) return 'nav';
    if (el.matches('.tile')) return el.classList.contains('sel') ? 'select' : 'move';
    if (el.matches('.xc')) return 'tab';
    if (el.matches('[role=tab], .seg button, .sgdb-game, .theme-card, .preset, .swatch')) return 'tab';
    if (usesIcon(el, 'trash')) return 'remove';
    if (el.matches('.card, .sg, .save-card, .sgdb-art, .now-card, #heroPlay, #nowResume, .btn-primary')) return 'select';
    if (el.matches('.key')) return 'move';
    return 'click';
  }
  const CLICKABLE = 'button, [role=button], summary, a[href], .sgdb-art';
  document.addEventListener('click', e => {
    const el = e.target.closest(CLICKABLE);
    if (!el || el.disabled || el.closest('.touch') || el.closest('.stage canvas')) return;
    const name = soundFor(el);
    if (name) sfx.play(name);
  }, true);
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('input.switch')) sfx.play(t.checked ? 'toggleOn' : 'toggleOff');
    else if (t.tagName === 'SELECT') sfx.play('tab');
  }, true);
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.type !== 'range') return;
    const min = Number(t.min) || 0, max = Number(t.max) || 1;
    sfx.play('tick', { pitch: .75 + (Number(t.value) - min) / (max - min) * .9 });
  }, true);
  // Quiet hover ticks on launcher tiles (mouse only, once audio has been unlocked by a click).
  const HOVERABLE = '.tile, .cats [data-view], .orb, .xc, .xi, .theme-card, .preset, .save-card, .sgdb-art, .sgdb-game';
  let lastHover = null;
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest(HOVERABLE);
    if (el === lastHover) return;
    lastHover = el;
    if (el) sfx.play('hover', { gesture: false });
  });
  // Keyboard focus moves between menu items.
  let keyNav = 0;
  document.addEventListener('keydown', e => { if (e.key === 'Tab' || e.key.startsWith('Arrow')) keyNav = performance.now(); }, true);
  document.addEventListener('focusin', e => {
    if (performance.now() - keyNav > 120) return;
    if (e.target.closest && e.target.closest('button, [role=button], select, input, summary, a[href]') && !e.target.closest('.stage')) sfx.play('move');
  });
  // Panels opening and closing.
  for (const d of [settingsDialog, gameDialog, sgdbDialog, layoutDialog]) {
    const show = d.showModal.bind(d);
    d.showModal = () => { show(); sfx.play('open'); };
    d.addEventListener('close', () => sfx.play('close'));
  }

  // Settings → Play → Menu sounds
  const on = $('uiSounds'), style = $('uiSoundStyle'), vol = $('uiVolume');
  on.checked = sfx.cfg.on; style.value = sfx.cfg.style; vol.value = sfx.cfg.vol;
  const syncRows = () => { $('uiSoundRows').classList.toggle('disabled', !sfx.cfg.on); $('uiVolumeOut').textContent = vol.value; paintRange(vol); };
  syncRows();
  on.addEventListener('change', () => { sfx.set('on', on.checked); syncRows(); if (on.checked) sfx.play('toggleOn'); });
  style.addEventListener('change', () => { sfx.set('style', style.value); sfx.play('select'); });
  vol.addEventListener('input', () => { sfx.set('vol', Number(vol.value)); syncRows(); });
  vol.addEventListener('change', () => sfx.play('success'));
}

/* ------------------------------------------------------------------
   Boot
   ------------------------------------------------------------------ */
syncPlayUI();
showView('library');
ribbon.start();
refreshData();
if (!window.jsnes) toast('The emulator core couldn’t load. Check your connection and reload.', 'error', null, 8000);
initRenderer(true).then(() => requestAnimationFrame(tick));
})();
