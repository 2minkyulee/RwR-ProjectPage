'use strict';
(() => {
  const root = document.getElementById('swipe');
  if (!root) return;
  const grid = root.querySelector('.swipe-grid');
  const pair = [...root.querySelectorAll('video')], slider = root.querySelector('input[type=range]');
  const autoBtn = root.querySelector('.swipe-auto');
  const SEQ = [1, 2, 0, 1];
  const MAX = 150, END = 100, HOLD = 1500, SWEEP = 1400, START = 'swin';
  let video = pair[0], visible = false, meta = null, order = [], value = 0, dirty = true, tiles = [];
  let vfm = START, auto = autoBtn ? autoBtn.getAttribute('aria-pressed') === 'true' : false;
  const poster = new Image();
  const url = key => `static/video/swipe/${key}.mp4?v=${meta.version || 0}`;
  const nextVfm = key => order[(order.indexOf(key) + 1) % order.length];

  function draw() {
    dirty = false;
    if (!meta) return;
    const src = video.readyState >= 2 ? video : poster.complete && poster.naturalWidth ? poster : null;
    if (!src) return;
    const H = meta.height, [tw, th] = meta.tile;
    const v = value >= MAX ? 0 : value, s = Math.min(2, Math.floor(v / 50)), split = (v - 50 * s) / 50;
    const prev = SEQ[s], next = SEQ[s + 1], cut = Math.round(tw * split);
    for (const { ctx, x, y } of tiles) {
      if (cut < tw) ctx.drawImage(src, x + cut, y + prev * H, tw - cut, th, cut, 0, tw - cut, th);
      if (cut > 0) ctx.drawImage(src, x, y + next * H, cut, th, 0, 0, cut, th);
      if (cut > 0 && cut < tw) { ctx.fillStyle = '#fff'; ctx.fillRect(cut - 1, 0, 3, th); }
    }
  }

  let swapId = 0, swapping = false;
  const standby = () => (pair[0] === video ? pair[1] : pair[0]);
  function preload(key) {
    const s = standby(), u = url(key);
    if (s.getAttribute('src') === u) return;
    s.preload = 'auto'; s.src = u; s.load();
  }
  function switchTo(key) {
    const id = ++swapId, next = standby(), u = url(key);
    vfm = key; swapping = true; syncButtons();
    const go = () => { if (id === swapId) next.currentTime = Math.min(video.currentTime || 0, (next.duration || 5) - .05); };
    const onSeeked = () => {
      if (id !== swapId) return;
      next.removeEventListener('seeked', onSeeked);
      next.playbackRate = 10 / meta.fps;
      if (visible) next.play().catch(() => {});
      const old = video; video = next; dirty = true; swapping = false;
      old.pause();
      preload(nextVfm(vfm));
    };
    next.addEventListener('seeked', onSeeked);
    if (next.getAttribute('src') === u && next.readyState >= 1) go();
    else { next.addEventListener('loadedmetadata', go, { once: true }); next.preload = 'auto'; next.src = u; next.load(); }
  }

  const ease = t => t * t * (3 - 2 * t);
  let clock = 0, last = 0, switchedAt = -1;
  function stepAuto(now) {
    const dt = last ? Math.min(100, now - last) : 0; last = now;
    if (!auto || !visible || !meta) return;
    const period = HOLD + SWEEP, s = Math.floor(clock / period) % 3, local = clock % period;
    if (s === 2 && local < HOLD && switchedAt !== Math.floor(clock / (3 * period))) {
      switchedAt = Math.floor(clock / (3 * period));
      switchTo(nextVfm(vfm));
    }
    if (s === 2 && swapping) clock = Math.min(clock + dt, clock - local + HOLD - 1);
    else clock += dt;
    const p = Math.floor(clock / period) % 3, q = clock % period;
    value = 50 * p + 50 * ease(Math.max(0, Math.min(1, (q - HOLD) / SWEEP)));
    showSlider();
    dirty = true;
  }
  function setAuto(on) {
    auto = on;
    if (autoBtn) autoBtn.setAttribute('aria-pressed', String(on));
    if (on) {
      const period = HOLD + SWEEP, s = Math.min(2, Math.floor((value % MAX) / 50));
      const frac = ((value % MAX) - 50 * s) / 50;
      clock = s * period + (frac > 0 ? HOLD + SWEEP * frac : 0); last = 0;
      switchedAt = -1;
    }
  }
  autoBtn?.addEventListener('click', () => setAuto(!auto));

  const tick = now => { stepAuto(now); if (dirty || !video.paused) draw(); requestAnimationFrame(tick); };

  function showSlider() { slider.value = String(Math.round(Math.min(value, END) * 10) / 10); }
  function setValue(v) { value = Math.max(0, Math.min(END, v)); showSlider(); dirty = true; }
  slider.addEventListener('input', () => { setAuto(false); value = Number(slider.value); dirty = true; });
  let drag = null;
  grid.addEventListener('pointerdown', e => {
    const c = e.target.closest('canvas'); if (!c) return;
    setAuto(false);
    c.setPointerCapture?.(e.pointerId); drag = { x: e.clientX, v: value, w: c.getBoundingClientRect().width };
  });
  grid.addEventListener('pointermove', e => { if (drag && e.buttons) setValue(drag.v + 50 * (e.clientX - drag.x) / drag.w); });
  grid.addEventListener('pointerup', () => { drag = null; });

  const seg = document.getElementById('swipe-vfm');
  function syncButtons() { seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === vfm))); }

  fetch('static/data/swipe.json', { cache: 'no-cache' }).then(r => r.json()).then(m => {
    meta = m; order = Object.keys(m.vfms);
    if (!order.includes(vfm)) vfm = order[0];
    const [tw, th] = m.tile;
    grid.style.setProperty('--cols', m.cols);
    tiles = Array.from({ length: m.cols * m.rows }, (_, k) => {
      const fig = document.createElement('figure'), c = document.createElement('canvas');
      c.width = tw; c.height = th;
      fig.append(c); grid.append(fig);
      return { ctx: c.getContext('2d'), x: (k % m.cols) * (tw + m.gap), y: Math.floor(k / m.cols) * (th + m.gap) };
    });
    for (const [key, label] of Object.entries(m.vfms)) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.v = key; b.textContent = label;
      seg.append(b);
    }
    syncButtons();
    seg.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.dataset.v === vfm) return;
      switchTo(b.dataset.v);
    });
    pair.forEach(v => {
      v.defaultPlaybackRate = v.playbackRate = 10 / m.fps;
      v.addEventListener('loadeddata', () => { v.playbackRate = 10 / m.fps; if (v === video) dirty = true; });
    });
    poster.onload = () => { dirty = true; };
    poster.src = `static/img/swipe/${vfm}.jpg?v=${m.version || 0}`;
    setValue(0); setAuto(auto);
    const start = () => {
      visible = true;
      if (!video.getAttribute('src')) { video.preload = 'auto'; video.src = url(vfm); preload(nextVfm(vfm)); }
      video.play().catch(() => {});
    };
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => { if (e.isIntersecting) start(); else { visible = false; video.pause(); } }, { rootMargin: '200px 0px' }).observe(root);
    } else start();
    requestAnimationFrame(tick);
  }).catch(err => console.error(err));
})();
