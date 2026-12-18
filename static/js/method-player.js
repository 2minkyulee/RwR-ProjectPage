'use strict';
(() => {
  const root = document.getElementById('method-player');
  if (!root) return;
  const video = root.querySelector('video');
  const bar = root.querySelector('.player');
  const pp = bar.querySelector('.pp'), track = bar.querySelector('.track'), fill = bar.querySelector('.fill');
  const labels = bar.querySelector('.sections'), time = bar.querySelector('.time');
  const sections = JSON.parse(root.dataset.sections);
  const total = () => (isFinite(video.duration) && video.duration > 0 ? video.duration : +root.dataset.duration);
  const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  sections.forEach((sec, i) => {
    const end = i + 1 < sections.length ? sections[i + 1].start : +root.dataset.duration;
    const pct = 100 * sec.start / +root.dataset.duration, width = 100 * (end - sec.start) / +root.dataset.duration;
    if (i) { const tick = document.createElement('span'); tick.className = 'tick'; tick.style.left = pct + '%'; track.append(tick); }
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = sec.label; b.style.width = width + '%';
    b.addEventListener('click', () => { video.currentTime = sec.start + .01; video.play().catch(() => {}); });
    labels.append(b);
  });

  function update() {
    const t = video.currentTime;
    fill.style.width = (100 * t / total()) + '%';
    time.textContent = fmt(t) + ' / ' + fmt(total());
    const cur = sections.reduce((k, s, i) => (t >= s.start ? i : k), 0);
    labels.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === cur));
    pp.innerHTML = video.paused ? '&#9654;' : '&#10074;&#10074;';
    pp.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
  }
  let raf = 0;
  const tick = () => { update(); raf = video.paused ? 0 : requestAnimationFrame(tick); };
  video.addEventListener('play', () => { if (!raf) raf = requestAnimationFrame(tick); });
  pp.addEventListener('click', () => (video.paused ? video.play().catch(() => {}) : video.pause()));
  video.addEventListener('click', () => (video.paused ? video.play().catch(() => {}) : video.pause()));
  ['timeupdate', 'play', 'pause', 'loadedmetadata', 'seeked'].forEach(ev => video.addEventListener(ev, update));

  const seekTo = e => {
    const r = track.getBoundingClientRect();
    video.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * total();
    update();
  };
  track.addEventListener('pointerdown', e => { track.setPointerCapture(e.pointerId); seekTo(e); });
  track.addEventListener('pointermove', e => { if (e.buttons) seekTo(e); });
  track.addEventListener('keydown', e => {
    const d = { ArrowLeft: -2, ArrowRight: 2 }[e.key];
    if (d) { e.preventDefault(); video.currentTime = Math.max(0, Math.min(total(), video.currentTime + d)); }
  });
  bar.hidden = false;
  update();
  if (!video.paused && !raf) raf = requestAnimationFrame(tick);

  fetch(video.currentSrc || video.src).then(r => (r.ok ? r.blob() : Promise.reject())).then(blob => {
    const t = video.currentTime, playing = !video.paused;
    video.src = URL.createObjectURL(blob);
    video.addEventListener('loadedmetadata', () => {
      video.currentTime = t;
      if (playing) video.play().catch(() => {});
    }, { once: true });
  }).catch(() => {});
})();
