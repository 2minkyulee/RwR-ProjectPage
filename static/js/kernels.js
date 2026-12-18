'use strict';
(() => {
  const root = document.getElementById('explorer');
  if (!root) return;
  const DATA = 'static/data/explorer/';
  const SIZE = 448;
  const METHODS = [
    { key: 'RwR', label: 'RwR (Ours)', ours: true },
    { key: 'PixelUp', label: 'PixelUp' },
    { key: 'NAF', label: 'NAF' },
    { key: 'AnyUp', label: 'AnyUp' }];
  const SAMPLES = [
    { id: 'example', vfms: ['dinov2r'], queries: [[63, 189], [245, 203], [231, 357], [91, 371]] },
  ];
  const GRID = [];
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) GRID.push([63 + 14 * x, 63 + 14 * y]);
  const nearest = ([px, py]) => Math.max(0, Math.min(23, Math.round((py - 63) / 14))) * 24 + Math.max(0, Math.min(23, Math.round((px - 63) / 14)));

  const state = { sample: 0, vfm: 'dinov2r', hover: null, data: null, epoch: 0, frame: 0 };
  globalThis.VIEWER_BUNDLES = globalThis.VIEWER_BUNDLES || Object.create(null);
  globalThis.VIEWER_RGB = globalThis.VIEWER_RGB || Object.create(null);
  const cache = new Map(), scripts = new Map();

  function loadScript(path, registry, key) {
    if (scripts.has(path)) return scripts.get(path);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = path;
      s.onload = () => { const v = registry[key]; delete registry[key]; s.remove(); v ? resolve(v) : reject(new Error('missing ' + key)); };
      s.onerror = () => { s.remove(); reject(new Error('could not load ' + path)); };
      document.head.append(s);
    });
    scripts.set(path, p);
    p.finally(() => scripts.delete(path)).catch(() => {});
    return p;
  }
  const readImage = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  function decode(value, kind, valueType) {
    const bin = atob(value), bytes = Uint8Array.from(bin, c => c.charCodeAt(0)), view = new DataView(bytes.buffer);
    if (kind === 'values' && valueType === 'float16') {
      const out = new Float32Array(bytes.length / 2);
      for (let i = 0; i < out.length; i++) {
        const b = view.getUint16(i * 2, true), e = (b >>> 10) & 31, f = b & 1023;
        out[i] = (b & 32768 ? -1 : 1) * (e ? (1024 + f) * 2 ** (e - 25) : f * 2 ** -24);
      }
      return out;
    }
    const stride = kind === 'indices' ? 2 : 4;
    const out = kind === 'values' ? new Float32Array(bytes.length / stride) : new Uint32Array(bytes.length / stride);
    for (let i = 0; i < out.length; i++) out[i] = kind === 'values' ? view.getFloat32(i * stride, true) : stride === 2 ? view.getUint16(i * stride, true) : view.getUint32(i * stride, true);
    return out;
  }
  function load(id, vfm) {
    const key = `${id}/${vfm}`;
    if (cache.has(key)) return cache.get(key);
    const job = (async () => {
      const [raw, rgb] = await Promise.all([
        loadScript(`${DATA}${id}_${vfm}.js`, globalThis.VIEWER_BUNDLES, key),
        loadScript(`${DATA}${id}_rgb.js`, globalThis.VIEWER_RGB, id)]);
      const images = { rgb: await readImage(rgb) };
      await Promise.all(Object.entries(raw.images).map(async ([k, v]) => { images[k] = await readImage(v); }));
      for (const m of METHODS) for (const kind of ['offsets', 'indices', 'values']) raw.kernels[m.key][kind] = decode(raw.kernels[m.key][kind], kind, raw.kernels[m.key].valueType);
      return { images, kernels: raw.kernels };
    })();
    cache.set(key, job);
    job.catch(() => cache.delete(key));
    while (cache.size > 6) cache.delete(cache.keys().next().value);
    return job;
  }

  const cubic = x => { x = Math.abs(x); return x <= 1 ? 1.5 * x ** 3 - 2.5 * x * x + 1 : x < 2 ? -.5 * x ** 3 + 2.5 * x * x - 4 * x + 2 : 0; };
  const lookups = new Map();
  function lookup(side) {
    if (lookups.has(side)) return lookups.get(side);
    const idx = new Int32Array(SIZE * 4), w = new Float64Array(SIZE * 4);
    for (let x = 0; x < SIZE; x++) {
      const s = (x + .5) * side / SIZE - .5, b = Math.floor(s);
      for (let t = 0; t < 4; t++) { idx[x * 4 + t] = Math.max(0, Math.min(side - 1, b + t - 1)); w[x * 4 + t] = cubic(s - b - t + 1); }
    }
    const l = { idx, w }; lookups.set(side, l); return l;
  }
  const heat = document.createElement('canvas'); heat.width = heat.height = SIZE;
  const heatCtx = heat.getContext('2d'), heatImg = heatCtx.createImageData(SIZE, SIZE);
  function drawHeat(k, queries) {
    const side = k.side, cell = SIZE / side, values = new Float32Array(side * side), boxes = [];
    for (const q of queries) {
      const [qx, qy] = GRID[q];
      const cx = Math.min(side - 1, Math.floor(qx / cell)), cy = Math.min(side - 1, Math.floor(qy / cell));
      const x0 = Math.max(0, cx - 4), x1 = Math.min(side - 1, cx + 4), y0 = Math.max(0, cy - 4), y1 = Math.min(side - 1, cy + 4);
      let max = 0;
      for (let i = k.offsets[q]; i < k.offsets[q + 1]; i++) {
        const j = k.indices[i], x = j % side, y = Math.floor(j / side);
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) max = Math.max(max, k.values[i]);
      }
      for (let i = k.offsets[q]; i < k.offsets[q + 1]; i++) {
        const j = k.indices[i], x = j % side, y = Math.floor(j / side);
        if (max > 0 && x >= x0 && x <= x1 && y >= y0 && y <= y1) values[j] = Math.max(values[j], k.values[i] / max);
      }
      boxes.push([x0 * cell, y0 * cell, (x1 - x0 + 1) * cell, (y1 - y0 + 1) * cell]);
    }
    const { idx, w } = lookup(side), h = new Float64Array(side * SIZE);
    for (let y = 0; y < side; y++) for (let x = 0; x < SIZE; x++) { let v = 0; for (let t = 0; t < 4; t++) v += values[y * side + idx[x * 4 + t]] * w[x * 4 + t]; h[y * SIZE + x] = v; }
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      let v = 0; for (let t = 0; t < 4; t++) v += h[idx[y * 4 + t] * SIZE + x] * w[y * 4 + t];
      v = Math.max(0, Math.min(1, v)); const o = (y * SIZE + x) * 4;
      for (let ch = 0; ch < 3; ch++) heatImg.data[o + ch] = Math.round(255 * v * Math.max(0, Math.min(1, 1.5 - Math.abs(4 * v - (3 - ch)))));
      heatImg.data[o + 3] = 255;
    }
    heatCtx.putImageData(heatImg, 0, 0);
    return boxes;
  }
  function cross(ctx, q) {
    const [x, y] = GRID[q];
    ctx.save(); ctx.beginPath(); ctx.lineCap = 'round';
    ctx.moveTo(x - 11, y + .5); ctx.lineTo(x + 11, y + .5); ctx.moveTo(x + .5, y - 11); ctx.lineTo(x + .5, y + 11);
    ctx.strokeStyle = '#14232d'; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = '#72edff'; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
  }

  const grid = document.getElementById('ex-grid');
  const panels = [];
  for (const [rowName, label] of [['pca', 'Feature PCA'], ['kernel', 'Kernel']]) {
    const head = document.createElement('span'); head.className = 'rowhead'; head.textContent = label; grid.append(head);
    [{ label: rowName === 'pca' ? 'Raw feature' : 'RGB' }, ...METHODS].forEach(m => {
      const f = document.createElement('figure'); if (m.ours) f.className = 'ours';
      const c = document.createElement('canvas'); c.width = c.height = SIZE;
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${m.label} ${label.toLowerCase()}`);
      f.append(c); grid.append(f);
      c.addEventListener('pointermove', move);
      c.addEventListener('pointerdown', e => { c.setPointerCapture?.(e.pointerId); move(e); });
      c.addEventListener('pointerleave', () => { if (state.hover !== null) { state.hover = null; schedule(); } });
      panels.push({ canvas: c, row: rowName, method: m.key });
    });
  }
  const queries = () => state.hover !== null ? [state.hover] : SAMPLES[state.sample].queries.map(nearest);

  function paint() {
    state.frame = 0;
    if (!state.data) return;
    const { images, kernels } = state.data, qs = queries();
    panels.forEach(p => {
      const ctx = p.canvas.getContext('2d');
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = p.row === 'kernel';
      if (!p.method) {
        ctx.drawImage(p.row === 'kernel' ? images.rgb : images.input, 0, 0, SIZE, SIZE);
      } else if (p.row === 'pca') {
        ctx.drawImage(images[p.method], 0, 0, SIZE, SIZE);
      } else {
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, SIZE, SIZE);
        ctx.globalAlpha = .55; ctx.drawImage(images.rgb, 0, 0, SIZE, SIZE);
        const boxes = drawHeat(kernels[p.method], qs);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'screen'; ctx.drawImage(heat, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1.5;
        boxes.forEach(b => ctx.strokeRect(...b));
      }
      qs.forEach(q => cross(ctx, q));
    });
  }
  const schedule = () => { if (!state.frame) state.frame = requestAnimationFrame(paint); };
  function move(e) {
    if (!state.data || (e.pointerType !== 'mouse' && e.type === 'pointermove' && !e.buttons)) return;
    const r = e.currentTarget.getBoundingClientRect();
    const q = nearest([(e.clientX - r.left) * SIZE / r.width, (e.clientY - r.top) * SIZE / r.height]);
    if (q !== state.hover) { state.hover = q; schedule(); }
  }

  const vfmButtons = [...document.querySelectorAll('#ex-vfm button')];
  function syncVfm() {
    const s = SAMPLES[state.sample];
    if (!s.vfms.includes(state.vfm)) state.vfm = s.vfms[0];
    vfmButtons.forEach(b => {
      b.disabled = !s.vfms.includes(b.dataset.v);
      b.title = b.disabled ? 'Not available for this example' : '';
      b.setAttribute('aria-pressed', String(b.dataset.v === state.vfm));
    });
  }
  async function select() {
    const epoch = ++state.epoch, s = SAMPLES[state.sample];
    syncVfm();
    root.setAttribute('aria-busy', 'true');
    try {
      const data = await load(s.id, state.vfm);
      if (epoch !== state.epoch) return;
      state.data = data; root.setAttribute('aria-busy', 'false'); paint();
    } catch (err) { console.error(err); }
  }

  document.getElementById('ex-vfm')?.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled || b.dataset.v === state.vfm) return;
    state.vfm = b.dataset.v; select();
  });

  select();
})();
