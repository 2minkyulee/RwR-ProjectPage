'use strict';
(() => {
  const NAMES = ['AnyUp', 'NAF', 'PixelUp', 'RwR'];
  const VENUE = { AnyUp: 'ICLR 2026', NAF: 'CVPR 2026', PixelUp: 'arXiv 26.08', RwR: 'Ours' };
  const UNSEEN3 = 'DINOv2-reg-B, Franca-B, RADIOv2.5-B';
  const UNSEEN8 = UNSEEN3 + ', SigLIP2-B/16, ClearCLIP-B/16, DeiT-III-B/16, Swin-B, ConvNeXt-B';
  const sign = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
  const bars = (rows, fmt = sign) => {
    const lo = Math.min(0, ...rows.map(r => r[1])), hi = Math.max(0, ...rows.map(r => r[1])), span = hi - lo || 1;
    const zero = 100 * -lo / span;
    return `<div class="bars">${rows.map(([name, v, ours, score]) => {
      const left = 100 * (Math.min(v, 0) - lo) / span, width = Math.max(.8, 100 * Math.abs(v) / span);
      return `<span class="lbl${ours ? ' ours' : ''}">${name}${VENUE[name] ? ` <span class="venue">(${VENUE[name]})</span>` : ''}</span><span class="track">${lo < 0 ? `<i class="zero" style="left:${zero}%"></i>` : ''}<span class="bar${ours ? ' ours' : ''}${v < 0 ? ' neg' : ''}" style="left:${left.toFixed(1)}%;width:${width.toFixed(1)}%"></span></span><span class="val${ours ? ' ours' : ''}">${fmt(v)}</span><span class="score${ours ? ' ours' : ''}">${score}</span>`;
    }).join('')}</div>`;
  };
  const desc = (task, metric, basis) => `<p class="what"><b>${task}</b> · ${metric}</p><p class="basis">${basis}</p><div class="chart">`;
  const vfms = (seen, unseen) => `<span>Seen: ${seen}</span><span>Unseen (mean): ${unseen}</span>`;
  const card = (host, title, body, cls = '') => { const el = document.createElement('article'); el.className = `bench ${cls}`.trim(); el.innerHTML = `<h3>${title}</h3>${body}</div>`; host.append(el); };

  const accCard = (title, task, metric, basis, base, scores, gains) => {
    card(grid, title, desc(task, metric, basis) +
      `<p class="big"><span class="num">${scores[3].toFixed(2)}</span><span class="gain">${sign(gains[3])} pp over Bilinear (${base.toFixed(2)})</span></p>` +
      bars(gains.map((g, i) => [NAMES[i], g, i === 3, scores[i].toFixed(2)])) +
      '<div class="axis">gain over Bilinear (pp) · score</div>');
  };
  const grid = document.getElementById('bench-grid');
  if (grid) {
    accCard('PASCAL VOC', 'Semantic segmentation', 'mIoU', vfms('DINOv3-B', UNSEEN8), 71.66, [75.08, 74.77, 75.79, 80.59], [3.42, 3.11, 4.13, 8.93]);
    accCard('ADE20K', 'Semantic segmentation', 'mIoU', vfms('DINOv3-B', UNSEEN3), 42.07, [43.18, 44.25, 44.40, 45.97], [1.11, 2.18, 2.33, 3.90]);
    accCard('NYUv2', 'Depth estimation', 'δ<sub>1</sub>', vfms('DINOv3-B', UNSEEN3), 81.94, [83.45, 83.40, 82.93, 84.82], [1.51, 1.46, 0.99, 2.88]);
    accCard('RADSeg', 'Open-vocabulary segmentation', 'mIoU', '<span>Frozen C-RADIOv3-B + SigLIP2, no task probe</span><span>Mean of VOC, Cityscapes, ADE20K, KITTI</span>', 50.87, [51.00, 52.14, 53.48, 54.46], [0.13, 1.27, 2.61, 3.59]);
    accCard('COD10K', 'Camouflaged object segmentation', 'foreground IoU', vfms('DINOv3-B', UNSEEN3), 76.03, [76.49, 79.18, 80.05, 82.02], [0.46, 3.15, 4.02, 5.99]);
    accCard('DIS5K', 'Dichotomous image segmentation', 'foreground IoU', vfms('DINOv3-B', UNSEEN3), 61.16, [65.15, 67.12, 69.20, 71.99], [3.99, 5.95, 8.04, 10.83]);

    accCard('Object Boundary Score (PASCAL VOC)', 'Semantic segmentation within 4 px of GT boundaries', 'mIoU@4', vfms('DINOv3-B', UNSEEN3), 54.29, [65.98, 67.71, 68.87, 73.31], [11.69, 13.42, 14.58, 19.02]);
    accCard('Object Boundary Score (NYUv2)', 'Depth estimation within 4 px of GT boundaries', 'δ<sub>1</sub>@4', vfms('DINOv3-B', UNSEEN3), 67.98, [72.11, 72.32, 71.50, 73.89], [4.13, 4.34, 3.52, 5.91]);

    const fps = [6.57, 12.89, 16.99, 19.24];
    card(grid, 'Speed', desc('Upsampler only, 28×28 → 448×448', 'frames per second', '<span>RTX 3090, batch 1</span>') +
      `<p class="big"><span class="num">${fps[3].toFixed(2)} FPS</span><span class="gain">${(fps[3] / fps[0]).toFixed(2)}× AnyUp (${fps[0].toFixed(2)} FPS)</span></p>` +
      bars(fps.map((v, i) => [NAMES[i], v / fps[0], i === 3, `${v.toFixed(2)}`]), v => `${v.toFixed(2)}×`) +
      '<div class="axis">speed-up over AnyUp (×) · FPS</div>', 'green');
  }
})();
