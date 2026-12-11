/* ============================================================
   layer-visuals.js — 解剖板块三层示意图
   IHS：拉丝金属顶盖，高光随指针移动
   DIE：复用真实裸片版图，叠加缓慢平移与扫描线
   SUB：封装基板扇出排线，信号脉冲沿走线流动
   ============================================================ */

(function () {

const DPR = Math.min(2, window.devicePixelRatio || 1);
const TAU = Math.PI * 2;
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function makeRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function roundRect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

function segDist2(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = x1 + dx * t - px, qy = y1 + dy * t - py;
  return qx * qx + qy * qy;
}

/* ---------------- IHS ---------------- */

function drawIhsBase(g, w, h) {
  const rand = makeRng(9137);

  const base = g.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#2b343a');
  base.addColorStop(0.26, '#b9c6cd');
  base.addColorStop(0.5, '#5b686f');
  base.addColorStop(0.72, '#a2afb6');
  base.addColorStop(1, '#39434a');
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);

  // 拉丝纹理
  for (let i = 0; i < 280; i++) {
    const y = rand() * h;
    const x = rand() * w;
    const len = w * (0.12 + rand() * 0.9);
    g.strokeStyle = rand() < 0.5
      ? 'rgba(255,255,255,' + (0.016 + rand() * 0.05).toFixed(3) + ')'
      : 'rgba(0,0,0,' + (0.018 + rand() * 0.048).toFixed(3) + ')';
    g.lineWidth = rand() < 0.82 ? 0.6 : 1.1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + len, y + (rand() - 0.5) * 1.4);
    g.stroke();
  }

  // 中央平台
  const px = w * 0.085, py = h * 0.155, pw = w * 0.83, ph = h * 0.69;
  const pr = Math.min(pw, ph) * 0.1;
  const plate = g.createLinearGradient(px, py, px + pw * 0.6, py + ph);
  plate.addColorStop(0, 'rgba(255,255,255,0.17)');
  plate.addColorStop(0.42, 'rgba(255,255,255,0.02)');
  plate.addColorStop(0.72, 'rgba(0,0,0,0.09)');
  plate.addColorStop(1, 'rgba(255,255,255,0.07)');
  g.fillStyle = plate;
  roundRect(g, px, py, pw, ph, pr);
  g.fill();

  g.strokeStyle = 'rgba(255,255,255,0.28)';
  g.lineWidth = 1;
  roundRect(g, px, py, pw, ph, pr);
  g.stroke();

  g.strokeStyle = 'rgba(0,0,0,0.22)';
  roundRect(g, px + 1, py + 1.5, pw - 2, ph - 2, pr);
  g.stroke();

  // 内圈蚀刻线
  g.strokeStyle = 'rgba(0,0,0,0.09)';
  roundRect(g, px + 8, py + 7, pw - 16, ph - 14, pr * 0.8);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.09)';
  roundRect(g, px + 9, py + 8, pw - 16, ph - 14, pr * 0.8);
  g.stroke();

  // 排气微孔
  const holeR = Math.max(1.6, h * 0.013);
  g.beginPath();
  g.arc(w * 0.905, h * 0.135, holeR, 0, TAU);
  g.fillStyle = 'rgba(0,0,0,0.32)';
  g.fill();
  g.beginPath();
  g.arc(w * 0.905, h * 0.135 - 0.7, holeR * 0.85, 0, TAU);
  g.strokeStyle = 'rgba(255,255,255,0.26)';
  g.lineWidth = 0.8;
  g.stroke();

  // 边缘倒角与暗角
  const edge = g.createLinearGradient(0, 0, 0, h);
  edge.addColorStop(0, 'rgba(255,255,255,0.20)');
  edge.addColorStop(0.13, 'rgba(255,255,255,0)');
  edge.addColorStop(0.87, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.28)');
  g.fillStyle = edge;
  g.fillRect(0, 0, w, h);

  const vg = g.createRadialGradient(w * 0.42, h * 0.3, Math.min(w, h) * 0.2, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.20)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);
}

function renderIhs(s) {
  const g = s.g, w = s.w, h = s.h;
  g.clearRect(0, 0, w, h);
  g.drawImage(s.base.c, 0, 0, w, h);

  const drift = 0.5 + Math.sin(s.t * 0.33) * 0.5;
  const x = (s.px * 0.65 + drift * 0.35) * w;

  const sheen = g.createLinearGradient(x - w * 0.42, 0, x + w * 0.42, 0);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,' + (0.045 + s.amt * 0.13).toFixed(3) + ')');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, w, h);
}

/* ---------------- DIE ---------------- */

function buildDieSource() {
  if (!window.DieLayout || !window.CPUS || !window.CPUS.length) return null;
  try {
    return window.DieLayout.renderDie(window.CPUS[0], 1280);
  } catch (err) {
    return null;
  }
}

function renderDie(s) {
  const g = s.g, w = s.w, h = s.h;

  g.clearRect(0, 0, w, h);
  g.fillStyle = '#071015';
  g.fillRect(0, 0, w, h);

  if (s.src) {
    const dw = s.src.width, dh = s.src.height;

    // 底图：放大的同一张版图，压暗后补满两侧
    const cover = Math.max(w / dw, h / dh) * 1.2;
    g.globalAlpha = 0.5;
    g.drawImage(s.src, (w - dw * cover) / 2, (h - dh * cover) / 2, dw * cover, dh * cover);
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(5,12,16,0.58)';
    g.fillRect(0, 0, w, h);

    // 前景：完整裸片，轻微推拉
    const fit = Math.min(w / dw, h / dh) * 1.16;
    const rw = dw * fit, rh = dh * fit;
    const panY = Math.sin(s.t * 0.21) * 0.5 + Math.sin(s.t * 0.067) * 0.5;
    const panX = Math.sin(s.t * 0.13 + 1.2);
    const maxPanX = Math.min(9, Math.abs(rw - w) * 0.12);
    const maxPanY = Math.min(8, Math.abs(rh - h) * 0.3);
    g.drawImage(
      s.src,
      (w - rw) / 2 + panX * maxPanX,
      (h - rh) / 2 + panY * maxPanY,
      rw, rh
    );
  } else {
    // 兜底：细网格
    g.strokeStyle = 'rgba(84,232,255,0.14)';
    g.lineWidth = 1;
    for (let x = 0; x < w; x += 8) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    }
    for (let y = 0; y < h; y += 11) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
    }
  }

  // 扫描线
  const sy = ((s.t * 0.11) % 1) * (h + 60) - 30;
  const scan = g.createLinearGradient(0, sy - 26, 0, sy + 26);
  scan.addColorStop(0, 'rgba(84,232,255,0)');
  scan.addColorStop(0.5, 'rgba(84,232,255,0.10)');
  scan.addColorStop(1, 'rgba(84,232,255,0)');
  g.fillStyle = scan;
  g.fillRect(0, sy - 26, w, 52);

  // 指针光斑
  if (s.amt > 0.01) {
    const px = s.px * w, py = s.py * h;
    const rad = Math.max(w, h) * 0.42;
    const rg = g.createRadialGradient(px, py, 0, px, py, rad);
    rg.addColorStop(0, 'rgba(120,240,255,' + (0.11 * s.amt).toFixed(3) + ')');
    rg.addColorStop(0.55, 'rgba(120,240,255,' + (0.035 * s.amt).toFixed(3) + ')');
    rg.addColorStop(1, 'rgba(120,240,255,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, w, h);
  }

  // 暗角
  const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.24, w / 2, h / 2, Math.max(w, h) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.52)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);
}

/* ---------------- SUB ---------------- */

function fanRoute(sx, sy, ex, ey, side, rand) {
  const out = 9 + rand() * 15;
  const pts = [{ x: sx, y: sy }];

  if (side === 'top' || side === 'bottom') {
    const dir = side === 'top' ? -1 : 1;
    const p1 = { x: sx, y: sy + dir * out };
    pts.push(p1);
    const dx = ex - sx;
    const k = Math.min(Math.abs(dx), Math.max(0, Math.abs(ey - p1.y) - 3));
    pts.push({ x: sx + Math.sign(dx) * k, y: p1.y + dir * k });
  } else {
    const dir = side === 'left' ? -1 : 1;
    const p1 = { x: sx + dir * out, y: sy };
    pts.push(p1);
    const dy = ey - sy;
    const k = Math.min(Math.abs(dy), Math.max(0, Math.abs(ex - p1.x) - 3));
    pts.push({ x: p1.x + dir * k, y: sy + Math.sign(dy) * k });
  }

  pts.push({ x: ex, y: ey });
  return pts;
}

function routeMetrics(route) {
  let total = 0;
  const cum = [0];
  for (let i = 1; i < route.length; i++) {
    total += Math.hypot(route[i].x - route[i - 1].x, route[i].y - route[i - 1].y);
    cum.push(total);
  }
  return { total, cum };
}

function pointOnRoute(route, cum, d) {
  if (d <= 0) return route[0];
  for (let i = 1; i < route.length; i++) {
    if (d <= cum[i]) {
      const segLen = cum[i] - cum[i - 1] || 1;
      const t = (d - cum[i - 1]) / segLen;
      return {
        x: route[i - 1].x + (route[i].x - route[i - 1].x) * t,
        y: route[i - 1].y + (route[i].y - route[i - 1].y) * t
      };
    }
  }
  return route[route.length - 1];
}

function strokeRoute(g, route) {
  g.beginPath();
  g.moveTo(route[0].x, route[0].y);
  for (let i = 1; i < route.length; i++) g.lineTo(route[i].x, route[i].y);
  g.stroke();
}

function layoutSub(s, w, h) {
  const rand = makeRng(4412);
  const pad = Math.max(6, Math.min(w, h) * 0.06);
  const dieW = w * 0.28, dieH = h * 0.44;
  const dieX = (w - dieW) / 2, dieY = (h - dieH) / 2;

  const pads = [];
  const padW = Math.max(2.6, w * 0.012), padH = Math.max(2, h * 0.017);

  const nx = Math.max(8, Math.round(w / 15));
  for (let i = 0; i < nx; i++) {
    const x = pad + (i + 0.5) * ((w - pad * 2) / nx) - padW / 2;
    pads.push({ x, y: pad, w: padW, h: padH, side: 'top' });
    pads.push({ x, y: h - pad - padH, w: padW, h: padH, side: 'bottom' });
  }
  const ny = Math.max(5, Math.round(h / 16));
  for (let i = 0; i < ny; i++) {
    const y = pad + (i + 0.5) * ((h - pad * 2) / ny) - padW / 2;
    pads.push({ x: pad, y, w: padH, h: padW, side: 'left' });
    pads.push({ x: w - pad - padH, y, w: padH, h: padW, side: 'right' });
  }

  const routes = [];
  pads.forEach((p) => {
    let sx, sy;
    if (p.side === 'top') {
      sx = clamp(p.x + padW / 2 + (rand() - 0.5) * 10, dieX + 3, dieX + dieW - 3);
      sy = dieY;
    } else if (p.side === 'bottom') {
      sx = clamp(p.x + padW / 2 + (rand() - 0.5) * 10, dieX + 3, dieX + dieW - 3);
      sy = dieY + dieH;
    } else if (p.side === 'left') {
      sx = dieX;
      sy = clamp(p.y + padW / 2 + (rand() - 0.5) * 10, dieY + 3, dieY + dieH - 3);
    } else {
      sx = dieX + dieW;
      sy = clamp(p.y + padW / 2 + (rand() - 0.5) * 10, dieY + 3, dieY + dieH - 3);
    }
    const route = fanRoute(sx, sy, p.x + p.w / 2, p.y + p.h / 2, p.side, rand);
    const m = routeMetrics(route);
    routes.push({ pts: route, cum: m.cum, total: m.total });
  });

  s.sub = {
    pad, dieX, dieY, dieW, dieH, pads, routes,
    pulses: [], spawn: 0.4
  };
}

function drawSubBase(g, w, h, s) {
  const sub = s.sub;
  const rand = makeRng(7719);

  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#123028');
  bg.addColorStop(0.5, '#0d241d');
  bg.addColorStop(1, '#081713');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);

  // 玻纤编织
  for (let i = -h; i < w; i += 6) {
    g.strokeStyle = 'rgba(90,160,130,0.045)';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke();
  }
  for (let i = 0; i < w + h; i += 6) {
    g.strokeStyle = 'rgba(60,120,95,0.04)';
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i - h, h); g.stroke();
  }

  // 扇出走线
  g.lineCap = 'round';
  for (const r of sub.routes) {
    g.strokeStyle = 'rgba(105,175,145,0.20)';
    g.lineWidth = 1.1;
    strokeRoute(g, r.pts);
    g.strokeStyle = 'rgba(160,225,195,0.10)';
    g.lineWidth = 0.55;
    strokeRoute(g, r.pts);
  }

  // 过孔
  for (const r of sub.routes) {
    for (let i = 1; i < r.pts.length - 1; i++) {
      g.beginPath();
      g.arc(r.pts[i].x, r.pts[i].y, 1.25, 0, TAU);
      g.fillStyle = 'rgba(200,220,190,0.30)';
      g.fill();
      g.strokeStyle = 'rgba(10,25,20,0.55)';
      g.lineWidth = 0.6;
      g.stroke();
    }
  }

  // 裸片贴装区
  g.fillStyle = 'rgba(3,9,7,0.55)';
  roundRect(g, sub.dieX, sub.dieY, sub.dieW, sub.dieH, 4);
  g.fill();
  g.strokeStyle = 'rgba(120,190,160,0.28)';
  g.lineWidth = 1;
  roundRect(g, sub.dieX, sub.dieY, sub.dieW, sub.dieH, 4);
  g.stroke();

  // 裸片凸点阵列
  const bx = sub.dieW / 18, by = sub.dieH / 11;
  for (let ix = 1; ix < 18; ix++) {
    for (let iy = 1; iy < 11; iy++) {
      g.beginPath();
      g.arc(sub.dieX + ix * bx, sub.dieY + iy * by, 0.9, 0, TAU);
      g.fillStyle = 'rgba(205,170,105,0.30)';
      g.fill();
    }
  }

  // 边缘焊盘
  for (const p of sub.pads) {
    g.fillStyle = 'rgba(214,175,108,0.62)';
    roundRect(g, p.x, p.y, p.w, p.h, 0.8);
    g.fill();
    g.strokeStyle = 'rgba(255,230,180,0.28)';
    g.lineWidth = 0.5;
    g.stroke();
  }

  // 去耦电容
  for (let i = 0; i < 14; i++) {
    const vertical = rand() < 0.5;
    const cw = vertical ? 4.5 : 2.6, ch = vertical ? 2.6 : 4.5;
    let cx, cy;
    if (rand() < 0.5) {
      cx = sub.pad + rand() * (w - sub.pad * 2 - cw);
      cy = rand() < 0.5 ? sub.pad + 6 : h - sub.pad - 6 - ch;
    } else {
      cx = rand() < 0.5 ? sub.pad + 6 : w - sub.pad - 6 - cw;
      cy = sub.pad + rand() * (h - sub.pad * 2 - ch);
    }
    g.fillStyle = 'rgba(120,92,58,0.9)';
    g.fillRect(cx, cy, cw, ch);
    g.fillStyle = 'rgba(222,212,188,0.85)';
    g.fillRect(cx, cy, cw * 0.28, ch);
    g.fillRect(cx + cw * 0.72, cy, cw * 0.28, ch);
  }

  // 丝印
  g.fillStyle = 'rgba(150,190,180,0.20)';
  g.font = '500 ' + Math.max(7, Math.round(h * 0.055)) + 'px "JetBrains Mono", Consolas, monospace';
  g.fillText('PKG-01', sub.pad + 2, h - sub.pad - 2);
  g.textAlign = 'right';
  g.fillText('SUBSTRATE', w - sub.pad - 2, h - sub.pad - 2);
  g.textAlign = 'left';

  // 暗角
  const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.8);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);
}

function spawnPulse(s) {
  const sub = s.sub;
  if (!sub.routes.length) return;
  const r = sub.routes[Math.floor(Math.random() * sub.routes.length)];
  sub.pulses.push({ r, d: 0, speed: 36 + Math.random() * 30, age: 0, life: 2.2 });
  if (sub.pulses.length > 6) sub.pulses.shift();
}

function renderSub(s, dt) {
  const g = s.g, w = s.w, h = s.h;
  const sub = s.sub;

  g.clearRect(0, 0, w, h);
  g.drawImage(s.base.c, 0, 0, w, h);

  // 指针附近走线提亮
  if (s.amt > 0.02) {
    const px = s.px * w, py = s.py * h;
    const R2 = 52 * 52;
    g.lineWidth = 1.4;
    for (const r of sub.routes) {
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1], b = r.pts[i];
        const d2 = segDist2(px, py, a.x, a.y, b.x, b.y);
        if (d2 > R2) continue;
        const k = 1 - Math.sqrt(d2) / 52;
        g.strokeStyle = 'rgba(150,255,225,' + (k * k * 0.42 * s.amt).toFixed(3) + ')';
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
    }
  }

  // 信号脉冲
  sub.spawn -= dt;
  if (sub.spawn <= 0) {
    spawnPulse(s);
    sub.spawn = 0.35 + Math.random() * 0.55;
  }

  for (let i = sub.pulses.length - 1; i >= 0; i--) {
    const p = sub.pulses[i];
    p.d += p.speed * dt;
    p.age += dt;

    if (p.d >= p.r.total || p.age > p.life) {
      sub.pulses.splice(i, 1);
      continue;
    }

    const fade = Math.min(1, p.age * 4) * Math.min(1, (p.r.total - p.d) / 26);
    const head = pointOnRoute(p.r.pts, p.r.cum, p.d);
    const tail = pointOnRoute(p.r.pts, p.r.cum, Math.max(0, p.d - 24));

    const grad = g.createLinearGradient(tail.x, tail.y, head.x, head.y);
    grad.addColorStop(0, 'rgba(120,240,210,0)');
    grad.addColorStop(1, 'rgba(190,255,230,' + (0.55 * fade).toFixed(3) + ')');
    g.strokeStyle = grad;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(tail.x, tail.y);
    g.lineTo(head.x, head.y);
    g.stroke();

    g.fillStyle = 'rgba(200,255,235,' + (0.85 * fade).toFixed(3) + ')';
    g.beginPath();
    g.arc(head.x, head.y, 1.5, 0, TAU);
    g.fill();

    g.fillStyle = 'rgba(120,240,210,' + (0.18 * fade).toFixed(3) + ')';
    g.beginPath();
    g.arc(head.x, head.y, 4.5, 0, TAU);
    g.fill();
  }
}

/* ---------------- 装配 ---------------- */

const items = [];
let raf = 0;
let last = 0;
let acc = 0;
let visible = false;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  acc += dt;
  // 三块画布都很小，但没必要跟着 60Hz 跑，30Hz 足够顺滑
  if (acc >= 0.032) {
    for (let i = 0; i < items.length; i++) items[i].tick(acc);
    acc = 0;
  }
  if (visible) raf = requestAnimationFrame(frame);
  else raf = 0;
}

function start() {
  if (REDUCED) return;
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

function stop() {
  if (raf) {
    cancelAnimationFrame(raf);
    raf = 0;
  }
}

function makeBase(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * DPR);
  c.height = Math.round(h * DPR);
  const g = c.getContext('2d');
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  return { c, g };
}

function createItem(el) {
  const type = el.dataset.layerVisual;
  const canvas = el.querySelector('canvas');
  if (!canvas) return null;

  const s = {
    el, type, canvas,
    g: canvas.getContext('2d'),
    w: 0, h: 0, t: 0,
    px: 0.5, py: 0.5, tx: 0.5, ty: 0.5,
    amt: 0, target: 0,
    base: null, sub: null, src: null
  };

  s.resize = function () {
    const rect = el.getBoundingClientRect();
    const w = Math.max(60, Math.round(rect.width));
    const h = Math.max(40, Math.round(rect.height));
    if (w === s.w && h === s.h) return;
    s.w = w;
    s.h = h;
    s.canvas.width = Math.round(w * DPR);
    s.canvas.height = Math.round(h * DPR);
    s.g.setTransform(DPR, 0, 0, DPR, 0, 0);

    if (type === 'ihs' || type === 'sub') {
      s.base = makeBase(w, h);
      if (type === 'ihs') drawIhsBase(s.base.g, w, h);
      else {
        layoutSub(s, w, h);
        drawSubBase(s.base.g, w, h, s);
      }
    }
    s.tick(0.016);
  };

  s.tick = function (dt) {
    s.t += dt;
    s.amt += (s.target - s.amt) * Math.min(1, dt * 7);
    s.px += (s.tx - s.px) * Math.min(1, dt * 9);
    s.py += (s.ty - s.py) * Math.min(1, dt * 9);

    if (type === 'ihs') renderIhs(s);
    else if (type === 'die') renderDie(s);
    else renderSub(s, dt);
  };

  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    s.tx = clamp((e.clientX - r.left) / r.width, 0, 1);
    s.ty = clamp((e.clientY - r.top) / r.height, 0, 1);
    s.target = 1;
    if (REDUCED) s.tick(0.016);
  });
  el.addEventListener('pointerleave', () => {
    s.target = 0;
    if (REDUCED) s.tick(0.016);
  });
  // 触屏没有 pointerleave，抬手时收掉高光
  const release = (e) => {
    if (e.pointerType !== 'mouse') s.target = 0;
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);

  if (type === 'die') s.src = null;

  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => s.resize());
    ro.observe(el);
  } else {
    window.addEventListener('resize', s.resize);
  }

  s.resize();
  return s;
}

function init() {
  const nodes = Array.from(document.querySelectorAll('[data-layer-visual]'));
  nodes.forEach((el) => {
    const item = createItem(el);
    if (item) items.push(item);
  });

  const section = document.getElementById('anatomy');
  const buildDie = () => {
    items.forEach((it) => {
      if (it.type === 'die' && !it.src) {
        it.src = buildDieSource();
        it.tick(0.016);
      }
    });
  };

  if (!section || REDUCED) {
    buildDie();
    return;
  }

  const io = new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    if (visible) {
      buildDie();
      start();
    } else {
      stop();
    }
  }, { threshold: 0.05 });
  io.observe(section);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

})();
