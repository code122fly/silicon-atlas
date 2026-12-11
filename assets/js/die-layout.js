/* ============================================================
   die-layout.js — 把 CPU 数据渲染成一张裸片版图
   · 标准单元行 / 电源轨 / SRAM 子阵列 / 多层金属 / 过孔阵列
   · 输出 canvas，可用于 Three.js 贴图，也可直接用于 2D 浏览
   ============================================================ */

(function () {
'use strict';

const STYLES = {
  pcore:  { base: '#0f3d49', accent: '#54e8ff', edge: 'rgba(84,232,255,0.55)' },
  ecore:  { base: '#123f3a', accent: '#57e0bd', edge: 'rgba(87,224,189,0.5)' },
  l3:     { base: '#152f52', accent: '#5b9dff', edge: 'rgba(91,157,255,0.5)' },
  gpu:    { base: '#2a2350', accent: '#9b8cff', edge: 'rgba(155,140,255,0.5)' },
  npu:    { base: '#3d2a12', accent: '#ffb454', edge: 'rgba(255,180,84,0.5)' },
  io:     { base: '#1b2830', accent: '#7fa4b8', edge: 'rgba(127,164,184,0.42)' },
  mem:    { base: '#3a2a12', accent: '#e0a45a', edge: 'rgba(224,164,90,0.45)' },
  fabric: { base: '#1a2b33', accent: '#69c8d8', edge: 'rgba(105,200,216,0.45)' },
  media:  { base: '#2c1c33', accent: '#d98cff', edge: 'rgba(217,140,255,0.45)' },
  phy:    { base: '#2a3016', accent: '#b9d45a', edge: 'rgba(185,212,90,0.42)' },
  misc:   { base: '#1e262c', accent: '#93a7b3', edge: 'rgba(147,167,179,0.4)' },
  cpu:    { base: '#0f3d49', accent: '#54e8ff', edge: 'rgba(84,232,255,0.55)' },
  alu:    { base: '#0f3d49', accent: '#54e8ff', edge: 'rgba(84,232,255,0.55)' },
  control:{ base: '#1a2b33', accent: '#69c8d8', edge: 'rgba(105,200,216,0.45)' },
  reg:    { base: '#152f52', accent: '#5b9dff', edge: 'rgba(91,157,255,0.5)' },
  rom:    { base: '#33281a', accent: '#e0b26a', edge: 'rgba(224,178,106,0.45)' },
  dsp:    { base: '#3a2350', accent: '#c98cff', edge: 'rgba(201,140,255,0.5)' },
  clock:  { base: '#1e2a20', accent: '#9ad46a', edge: 'rgba(154,212,106,0.42)' },
  bus:    { base: '#1a2b33', accent: '#69c8d8', edge: 'rgba(105,200,216,0.45)' },
  pad:    { base: '#1b2830', accent: '#7fa4b8', edge: 'rgba(127,164,184,0.42)' }
};

const LABELS = {
  pcore: 'P-CORE', ecore: 'E-CORE', l3: 'L3 CACHE', gpu: 'GPU TILE',
  npu: 'NPU', io: 'IO RING', mem: 'MEM PHY', fabric: 'FABRIC',
  media: 'MEDIA', phy: 'PHY', misc: 'MISC', cpu: 'CPU',
  alu: 'ALU', control: 'CTRL', reg: 'REGF', rom: 'ROM',
  dsp: 'MAC', clock: 'CLK', bus: 'BUS', pad: 'PAD'
};

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.round(Math.min(255, Math.max(0, r + 255 * amt)));
  g = Math.round(Math.min(255, Math.max(0, g + 255 * amt)));
  b = Math.round(Math.min(255, Math.max(0, b + 255 * amt)));
  return `rgb(${r},${g},${b})`;
}

function roundRect(g, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.lineTo(x + w - rr, y);
  g.quadraticCurveTo(x + w, y, x + w, y + rr);
  g.lineTo(x + w, y + h - rr);
  g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  g.lineTo(x + rr, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - rr);
  g.lineTo(x, y + rr);
  g.quadraticCurveTo(x, y, x + rr, y);
  g.closePath();
}

function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashBlock(b, i) {
  return ((Math.round(b.x * 9973) + Math.round(b.y * 7919) + i * 131) >>> 0) || 1;
}

/* ============================================================
   图案瓦片：用一次性绘制的小图平铺，保证 4096 贴图下依旧密集
   ============================================================ */

const TILE = 96;
const tileCache = {};

function tileOf(kind) {
  if (tileCache[kind]) return tileCache[kind];
  const c = document.createElement('canvas');
  c.width = c.height = TILE;
  const g = c.getContext('2d');
  const S = TILE;

  if (kind === 'stdcell') {
    // 标准单元行：上下电源轨 + 栅极条纹 + 鳍片 + M1 轨道 + 过孔
    g.fillStyle = 'rgba(126, 206, 226, 0.26)';
    g.fillRect(0, 0, S, 1.6);
    g.fillRect(0, S / 2, S, 1.6);

    g.fillStyle = 'rgba(150, 236, 255, 0.17)';
    for (let x = 1; x < S; x += 6) g.fillRect(x, 2, 1.3, S / 2 - 3.6);
    for (let x = 4; x < S; x += 6) g.fillRect(x, S / 2 + 2, 1.3, S / 2 - 3.6);

    g.fillStyle = 'rgba(96, 176, 196, 0.10)';
    for (let y = 4; y < S; y += 4) g.fillRect(0, y, S, 0.7);

    g.fillStyle = 'rgba(212, 170, 104, 0.11)';
    for (let y = 11; y < S; y += 16) g.fillRect(0, y, S, 0.9);

    g.fillStyle = 'rgba(238, 252, 255, 0.24)';
    for (let y = 9; y < S; y += 16) {
      for (let x = 3; x < S; x += 12) g.fillRect(x, y, 1.4, 1.4);
    }
  } else if (kind === 'sram') {
    // SRAM 位单元阵列：位线 / 字线 / 六管单元
    g.fillStyle = 'rgba(120, 180, 255, 0.15)';
    for (let x = 0; x < S; x += 8) g.fillRect(x, 0, 0.9, S);
    g.fillStyle = 'rgba(150, 200, 255, 0.20)';
    for (let y = 0; y < S; y += 12) g.fillRect(0, y, S, 0.9);
    g.fillStyle = 'rgba(205, 235, 255, 0.15)';
    for (let y = 3; y < S; y += 12) {
      for (let x = 3; x < S; x += 8) g.fillRect(x, y, 2.4, 2.4);
    }
  } else if (kind === 'io') {
    // IO 环：粗金属条 + 焊盘栅格
    g.fillStyle = 'rgba(160, 200, 215, 0.12)';
    for (let x = 0; x < S; x += 12) g.fillRect(x, 0, 5, S);
    g.fillStyle = 'rgba(230, 245, 255, 0.10)';
    for (let y = 6; y < S; y += 18) g.fillRect(0, y, S, 1);
  } else {
    // 交叉网格：fabric / misc
    g.strokeStyle = 'rgba(120, 210, 228, 0.13)';
    g.lineWidth = 0.8;
    for (let x = 0; x < S; x += 8) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, S); g.stroke();
    }
    for (let y = 0; y < S; y += 8) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke();
    }
    g.fillStyle = 'rgba(120, 210, 228, 0.16)';
    for (let y = 8; y < S; y += 16) {
      for (let x = 8; x < S; x += 16) g.fillRect(x - 1, y - 1, 2, 2);
    }
  }

  tileCache[kind] = c;
  return c;
}

function fillPattern(g, kind, x, y, w, h, alpha, scale) {
  if (w <= 0 || h <= 0) return;
  const pat = g.createPattern(tileOf(kind), 'repeat');
  if (!pat) return;
  if (scale && pat.setTransform && window.DOMMatrix) {
    try {
      pat.setTransform(new DOMMatrix([scale, 0, 0, scale, 0, 0]));
    } catch (e) { /* 老浏览器忽略缩放 */ }
  }
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = pat;
  g.fillRect(x, y, w, h);
  g.restore();
}

/* ============================================================
   全局布线层
   ============================================================ */

function traceWay(x, y, rand, grid, segs) {
  const pts = [{ x: x, y: y }];
  let cx = x, cy = y;
  let horiz = rand() < 0.5;
  for (let s = 0; s < segs; s++) {
    const len = (2 + Math.floor(rand() * 8)) * grid;
    const c = Math.min(len * 0.4, grid * 2.4);
    if (horiz) {
      const dir = rand() < 0.5 ? -1 : 1;
      const nx = cx + dir * len;
      pts.push({ x: nx - dir * c, y: cy });
      const dy = (rand() < 0.5 ? -1 : 1) * (c + grid * (1 + Math.floor(rand() * 3)));
      pts.push({ x: nx, y: cy + (dy > 0 ? c : -c) });
      cy += dy;
      pts.push({ x: nx, y: cy });
      cx = nx;
    } else {
      const dir = rand() < 0.5 ? -1 : 1;
      const ny = cy + dir * len;
      pts.push({ x: cx, y: ny - dir * c });
      const dx = (rand() < 0.5 ? -1 : 1) * (c + grid * (1 + Math.floor(rand() * 3)));
      pts.push({ x: cx + (dx > 0 ? c : -c), y: ny });
      cx += dx;
      pts.push({ x: cx, y: ny });
      cy = ny;
    }
    horiz = !horiz;
  }
  return pts;
}

function drawRouting(g, W, H, rand) {
  g.lineCap = 'butt';
  g.lineJoin = 'miter';

  const grid = Math.max(6, W / 300);
  const layers = [
    { n: Math.round((W * H) / 12000), w: 1.0, a: 0.05, col: '86,168,188' },
    { n: Math.round((W * H) / 22000), w: 1.4, a: 0.07, col: '108,198,218' },
    { n: Math.round((W * H) / 44000), w: 2.2, a: 0.085, col: '204,166,106' }
  ];

  for (let li = 0; li < layers.length; li++) {
    const L = layers[li];
    g.lineWidth = L.w;
    for (let i = 0; i < L.n; i++) {
      const pts = traceWay(rand() * W, rand() * H, rand, grid, 5 + rand() * 9);
      g.strokeStyle = `rgba(${L.col},${L.a.toFixed(3)})`;
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (let p = 1; p < pts.length; p++) g.lineTo(pts[p].x, pts[p].y);
      g.stroke();

      // 折角过孔
      g.fillStyle = `rgba(${L.col},${(L.a * 2.4).toFixed(3)})`;
      for (let p = 2; p < pts.length - 1; p += 3) {
        if (rand() < 0.4) g.fillRect(pts[p].x - 1, pts[p].y - 1, 2.4, 2.4);
      }
    }
  }

  // 等距总线束：多条平行走线 + 统一的 45° 折角
  const buses = Math.round(W / 110);
  for (let i = 0; i < buses; i++) {
    const horiz = rand() < 0.5;
    const n = 3 + Math.floor(rand() * 5);
    const gap = grid * (0.8 + rand() * 0.6);
    const sx = rand() * W;
    const sy = rand() * H;
    const len = (10 + rand() * 26) * grid;
    const bend = (rand() - 0.5) * len * 0.5;
    g.strokeStyle = `rgba(120,205,226,${(0.04 + rand() * 0.03).toFixed(3)})`;
    g.lineWidth = 1;
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * gap;
      g.beginPath();
      if (horiz) {
        g.moveTo(sx, sy + off);
        g.lineTo(sx + len * 0.6, sy + off);
        g.lineTo(sx + len * 0.6 + Math.abs(bend) * 0.35, sy + off + bend);
        g.lineTo(sx + len, sy + off + bend);
      } else {
        g.moveTo(sx + off, sy);
        g.lineTo(sx + off, sy + len * 0.6);
        g.lineTo(sx + off + bend, sy + len * 0.6 + Math.abs(bend) * 0.35);
        g.lineTo(sx + off + bend, sy + len);
      }
      g.stroke();
    }
  }

  // 焊盘与过孔
  const pads = Math.round((W * H) / 26000);
  for (let i = 0; i < pads; i++) {
    const px = rand() * W, py = rand() * H;
    const s = 3 + rand() * 5;
    g.fillStyle = 'rgba(150, 215, 230, 0.13)';
    g.fillRect(px, py, s, s);
    g.strokeStyle = 'rgba(150, 215, 230, 0.08)';
    g.lineWidth = 0.7;
    g.strokeRect(px, py, s, s);
  }
}

/* ============================================================
   区块内部细节
   ============================================================ */

function patternKind(t) {
  if (t === 'l3' || t === 'mem' || t === 'reg' || t === 'rom') return 'sram';
  if (t === 'io' || t === 'phy' || t === 'pad' || t === 'clock') return 'io';
  if (t === 'fabric' || t === 'misc' || t === 'control' || t === 'bus') return 'mesh';
  return 'stdcell';
}

function drawSubGrid(g, b, x, y, w, h, st, rand) {
  const cols = b.sub[0], rows = b.sub[1];
  const gap = Math.max(3, Math.min(w, h) * 0.026);
  const cw = (w - gap * (cols + 1)) / cols;
  const ch = (h - gap * (rows + 1)) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = x + gap + c * (cw + gap);
      const cy = y + gap + r * (ch + gap);

      g.fillStyle = shade(st.base, 0.09);
      roundRect(g, cx, cy, cw, ch, 2);
      g.fill();

      g.save();
      roundRect(g, cx, cy, cw, ch, 2);
      g.clip();
      fillPattern(g, 'stdcell', cx, cy, cw, ch, 0.5);

      const mc = 2, mr = 2;
      for (let rr = 0; rr < mr; rr++) {
        for (let cc = 0; cc < mc; cc++) {
          const mx = cx + (cc * cw) / mc + 1.5;
          const my = cy + (rr * ch) / mr + 1.5;
          const mw = cw / mc - 3;
          const mh = ch / mr - 3;
          g.fillStyle = 'rgba(0,0,0,0.22)';
          g.fillRect(mx, my, mw, mh);
          g.strokeStyle = 'rgba(150, 225, 240, 0.14)';
          g.lineWidth = 0.7;
          g.strokeRect(mx, my, mw, mh);
          g.fillStyle = 'rgba(255,255,255,0.05)';
          g.fillRect(mx + mw * 0.18, my + mh * 0.3, mw * 0.5, Math.max(1, mh * 0.12));

          // 位单元阵列：字线横纹、位线竖纹、中央灵敏放大器通道
          const wl = Math.max(1.4, mh / 34);
          g.strokeStyle = 'rgba(150, 220, 245, 0.13)';
          g.lineWidth = 0.55;
          g.beginPath();
          for (let yy = my + wl; yy < my + mh; yy += wl) {
            g.moveTo(mx, yy); g.lineTo(mx + mw, yy);
          }
          g.stroke();

          const bl = Math.max(1.4, mw / 30);
          g.strokeStyle = 'rgba(118, 192, 232, 0.10)';
          g.beginPath();
          for (let xx = mx + bl; xx < mx + mw; xx += bl) {
            g.moveTo(xx, my); g.lineTo(xx, my + mh);
          }
          g.stroke();

          g.fillStyle = 'rgba(205, 242, 255, 0.11)';
          g.fillRect(mx + mw * 0.47, my, Math.max(1, mw * 0.05), mh);
        }
      }
      g.restore();

      g.strokeStyle = 'rgba(150, 225, 240, 0.18)';
      g.lineWidth = 0.8;
      roundRect(g, cx, cy, cw, ch, 2);
      g.stroke();
    }
  }
}

function drawCoreFabric(g, b, x, y, w, h, st, rand) {
  const rows = b.t === 'ecore' ? 6 : 8;
  const rh = (h * 0.9) / rows;
  const y0 = y + h * 0.05;

  for (let i = 0; i < rows; i++) {
    const ry = y0 + i * rh;
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(x, ry, w, rh * 0.16);
    g.fillStyle = 'rgba(150, 236, 255, 0.14)';
    g.fillRect(x, ry, w, 1);

    // 鳍片与行内细纹：把标准单元行的密度再提一级
    g.strokeStyle = 'rgba(120, 210, 235, 0.09)';
    g.lineWidth = 0.6;
    const fin = Math.max(1.6, rh * 0.075);
    for (let yy = ry + rh * 0.24; yy < ry + rh * 0.92; yy += fin) {
      g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w * 0.74, yy); g.stroke();
    }

    let cx = x + w * 0.02;
    const end = x + w * 0.94;
    while (cx < end) {
      const mw = Math.min((w * 0.04) * (2 + Math.floor(rand() * 6)), end - cx);
      const mh = rh * (0.5 + rand() * 0.26);
      g.fillStyle = `rgba(255,255,255,${(0.02 + rand() * 0.05).toFixed(3)})`;
      g.fillRect(cx, ry + rh * 0.2, mw, mh);
      g.strokeStyle = 'rgba(150, 230, 245, 0.10)';
      g.lineWidth = 0.7;
      g.strokeRect(cx, ry + rh * 0.2, mw, mh);
      cx += mw + w * 0.006;
    }
  }

  // 寄存器堆 / 数据缓存切片
  const rw = w * 0.22;
  const rx = x + w * 0.76;
  const ry2 = y + h * 0.07;
  const rh2 = h * 0.86;
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(rx, ry2, rw, rh2);
  fillPattern(g, 'sram', rx, ry2, rw, rh2, 0.5);
  g.strokeStyle = 'rgba(150, 230, 245, 0.18)';
  g.lineWidth = 1;
  g.strokeRect(rx, ry2, rw, rh2);
}

function drawCacheArray(g, b, x, y, w, h, st, rand) {
  const cols = 8, rows = 6;
  const cw = w / cols, ch = h / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ax = x + c * cw, ay = y + r * ch;
      fillPattern(g, 'sram', ax + 2, ay + 2, cw - 4, ch - 4, 0.38 + rand() * 0.22);

      // 字线 / 位线：阵列内部再加密一层
      g.strokeStyle = 'rgba(130, 200, 255, 0.075)';
      g.lineWidth = 0.5;
      const wl = Math.max(1.8, (ch - 4) / 18);
      g.beginPath();
      for (let yy = ay + 2 + wl; yy < ay + ch - 2; yy += wl) {
        g.moveTo(ax + 2, yy); g.lineTo(ax + cw - 2, yy);
      }
      g.stroke();
      const bl = Math.max(1.8, (cw - 4) / 20);
      g.beginPath();
      for (let xx = ax + 2 + bl; xx < ax + cw - 2; xx += bl) {
        g.moveTo(xx, ay + 2); g.lineTo(xx, ay + ch - 2);
      }
      g.stroke();

      g.fillStyle = 'rgba(120, 180, 255, 0.10)';
      g.fillRect(ax, ay, cw, 1.2);
      g.fillRect(ax, ay, 1.2, ch);
    }
  }

  // 灵敏放大器通道
  g.fillStyle = 'rgba(190, 225, 255, 0.10)';
  for (let c = 1; c < cols; c++) g.fillRect(x + c * cw - 1.5, y, 3, h);
}

function drawNpu(g, b, x, y, w, h, st, rand) {
  const cols = 24, rowsN = 14;
  const cw = w / cols, ch = h / rowsN;

  for (let r = 0; r < rowsN; r++) {
    for (let c = 0; c < cols; c++) {
      if (rand() < 0.74) {
        g.fillStyle = `rgba(255,190,110,${(0.05 + rand() * 0.12).toFixed(3)})`;
        g.fillRect(
          x + (c + 0.26) * cw,
          y + (r + 0.26) * ch,
          cw * 0.48,
          ch * 0.48
        );
        g.fillStyle = 'rgba(255, 225, 170, 0.12)';
        g.fillRect(x + (c + 0.26) * cw, y + (r + 0.26) * ch, cw * 0.48, Math.max(1, ch * 0.1));
      }
    }
  }

  // 权重缓冲带
  g.fillStyle = 'rgba(255, 200, 130, 0.07)';
  for (let i = 0; i < 3; i++) {
    g.fillRect(x + w * 0.04, y + h * (0.12 + i * 0.28), w * 0.92, Math.max(2, h * 0.035));
  }
}

function drawGpu(g, b, x, y, w, h, st, rand) {
  const cols = 6, rows = 4;
  const cw = w / cols, ch = h / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ax = x + c * cw, ay = y + r * ch;
      fillPattern(g, 'stdcell', ax + 2, ay + 2, cw - 4, ch - 4, 0.42);
      g.strokeStyle = 'rgba(160, 140, 255, 0.14)';
      g.lineWidth = 1;
      g.strokeRect(ax + 2, ay + 2, cw - 4, ch - 4);

      // 执行单元通道
      g.fillStyle = 'rgba(155, 140, 255, 0.11)';
      for (let k = 0; k < 4; k++) {
        g.fillRect(ax + cw * 0.12, ay + ch * (0.16 + k * 0.19), cw * 0.7, Math.max(1, ch * 0.05));
      }
    }
  }
}

function drawIo(g, b, x, y, w, h, st, rand) {
  const cols = Math.max(8, Math.round(w / 14));
  const rows = Math.max(4, Math.round(h / 14));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = x + (c + 0.5) * (w / cols);
      const py = y + (r + 0.5) * (h / rows);
      const s = Math.min(w / cols, h / rows) * 0.42;
      g.fillStyle = `rgba(215, 230, 235, ${(0.06 + rand() * 0.1).toFixed(3)})`;
      g.fillRect(px - s / 2, py - s / 2, s, s);
    }
  }

  g.strokeStyle = 'rgba(160, 200, 215, 0.12)';
  g.lineWidth = 1;
  g.strokeRect(x + w * 0.06, y + h * 0.1, w * 0.88, h * 0.8);
}

function drawPhy(g, b, x, y, w, h, st, rand) {
  const rowsN = 16;
  for (let r = 0; r < rowsN; r++) {
    g.fillStyle = `rgba(255,210,150,${(0.02 + rand() * 0.05).toFixed(3)})`;
    g.fillRect(x + w * 0.04, y + r * (h / rowsN) + 1, w * 0.92, (h / rowsN) * 0.5);
  }

  // 底部焊盘排
  g.fillStyle = 'rgba(255,220,170,0.16)';
  for (let c = 0; c < 10; c++) {
    g.fillRect(x + w * 0.08 + c * (w * 0.085), y + h * 0.9, w * 0.045, h * 0.05);
  }
}

function drawFabric(g, b, x, y, w, h, st, rand) {
  g.strokeStyle = 'rgba(110, 210, 225, 0.14)';
  g.lineWidth = 1;
  for (let c = 0; c < w; c += 9) {
    g.beginPath(); g.moveTo(x + c, y); g.lineTo(x + c, y + h); g.stroke();
  }
  for (let r = 0; r < h; r += 9) {
    g.beginPath(); g.moveTo(x, y + r); g.lineTo(x + w, y + r); g.stroke();
  }

  // 交叉开关节点
  g.fillStyle = 'rgba(110, 210, 225, 0.12)';
  for (let r = 0; r < h; r += 27) {
    for (let c = 0; c < w; c += 27) {
      g.fillRect(x + c - 1, y + r - 1, 4, 4);
      g.strokeStyle = 'rgba(110, 210, 225, 0.08)';
      g.strokeRect(x + c - 4, y + r - 4, 10, 10);
    }
  }
}

function drawMedia(g, b, x, y, w, h, st, rand) {
  g.strokeStyle = 'rgba(217, 140, 255, 0.12)';
  g.lineWidth = 1;
  for (let k = -h; k < w; k += 8) {
    g.beginPath();
    g.moveTo(x + k, y + h);
    g.lineTo(x + k + h, y);
    g.stroke();
  }

  g.fillStyle = 'rgba(217, 140, 255, 0.07)';
  for (let r = 0; r < 4; r++) {
    g.fillRect(x + w * 0.06, y + h * (0.1 + r * 0.21), w * 0.88, Math.max(2, h * 0.05));
  }
}

function drawPinRing(g, x, y, w, h, st, rand) {
  const step = Math.max(7, Math.min(w, h) * 0.035);
  const pad = Math.max(2, step * 0.32);
  g.fillStyle = 'rgba(215, 240, 250, 0.15)';

  for (let px = x + step; px < x + w - step; px += step) {
    if (rand() < 0.18) continue;
    g.fillRect(px, y + 2, pad, pad);
    g.fillRect(px, y + h - 2 - pad, pad, pad);
  }
  for (let py = y + step; py < y + h - step; py += step) {
    if (rand() < 0.18) continue;
    g.fillRect(x + 2, py, pad, pad);
    g.fillRect(x + w - 2 - pad, py, pad, pad);
  }
}

function drawBlockLabel(g, b, x, y, w, h, index) {
  const fs = Math.max(8, Math.min(20, h * 0.055));
  if (fs < 8.5) return;

  g.save();
  g.font = '600 ' + fs.toFixed(1) + 'px "JetBrains Mono", Consolas, monospace';
  g.textBaseline = 'top';
  g.textAlign = 'left';
  g.fillStyle = 'rgba(200, 240, 250, 0.30)';
  g.fillText(b.l || LABELS[b.t] || 'BLOCK', x + w * 0.035, y + h * 0.035);

  g.textAlign = 'right';
  g.fillStyle = 'rgba(200, 240, 250, 0.20)';
  g.fillText((b.t === 'l3' ? 'BANK ' : 'BLK ') + String(index + 1).padStart(2, '0'), x + w * 0.965, y + h * 0.035);
  g.restore();

  // 右下角十字定位标记
  const cx = x + w * 0.93, cy = y + h * 0.9, s = Math.min(6, w * 0.02);
  g.strokeStyle = 'rgba(200, 240, 250, 0.18)';
  g.lineWidth = 0.8;
  g.beginPath();
  g.moveTo(cx - s, cy); g.lineTo(cx + s, cy);
  g.moveTo(cx, cy - s); g.lineTo(cx, cy + s);
  g.stroke();
}

function drawBlock(g, b, W, H, index) {
  const st = STYLES[b.t] || STYLES.misc;
  const rand = makeRng(hashBlock(b, index));
  const x = b.x * W;
  const y = b.y * H;
  const w = b.w * W;
  const h = b.h * H;
  const r = Math.min(10, Math.min(w, h) * 0.07);

  const grad = g.createLinearGradient(x, y, x + w * 0.45, y + h);
  grad.addColorStop(0, shade(st.base, 0.07));
  grad.addColorStop(1, shade(st.base, -0.4));
  roundRect(g, x, y, w, h, r);
  g.fillStyle = grad;
  g.fill();

  g.save();
  roundRect(g, x, y, w, h, r);
  g.clip();

  // 底层版图纹理
  fillPattern(g, patternKind(b.t), x, y, w, h, 0.58);

  if (b.sub) {
    drawSubGrid(g, b, x, y, w, h, st, rand);
  } else if (b.t === 'pcore' || b.t === 'ecore' || b.t === 'cpu' || b.t === 'alu') {
    drawCoreFabric(g, b, x, y, w, h, st, rand);
  } else if (b.t === 'l3' || b.t === 'reg' || b.t === 'rom') {
    drawCacheArray(g, b, x, y, w, h, st, rand);
  } else if (b.t === 'npu' || b.t === 'dsp') {
    drawNpu(g, b, x, y, w, h, st, rand);
  } else if (b.t === 'gpu') {
    drawGpu(g, b, x, y, w, h, st, rand);
  } else if (b.t === 'io' || b.t === 'misc' || b.t === 'pad') {
    drawIo(g, b, x, y, w, h, st, rand);
  } else if (b.t === 'phy' || b.t === 'mem' || b.t === 'clock') {
    drawPhy(g, b, x, y, w, h, st, rand);
  } else if (b.t === 'fabric' || b.t === 'control' || b.t === 'bus') {
    drawFabric(g, b, x, y, w, h, st, rand);
  } else if (b.t === 'media') {
    drawMedia(g, b, x, y, w, h, st, rand);
  }

  drawPinRing(g, x, y, w, h, st, rand);
  drawBlockLabel(g, b, x, y, w, h, index);

  g.restore();

  // 边框
  roundRect(g, x, y, w, h, r);
  g.strokeStyle = st.edge;
  g.lineWidth = 1.4;
  g.stroke();

  // 发光描边
  g.save();
  g.globalAlpha = 0.45;
  g.shadowColor = st.accent;
  g.shadowBlur = 14;
  roundRect(g, x, y, w, h, r);
  g.strokeStyle = st.accent;
  g.lineWidth = 0.9;
  g.stroke();
  g.restore();

  // 角标
  g.strokeStyle = 'rgba(220,250,255,0.3)';
  g.lineWidth = 1.2;
  const tick = Math.min(14, w * 0.12, h * 0.12);
  g.beginPath();
  g.moveTo(x + r, y + 4); g.lineTo(x + r + tick, y + 4);
  g.moveTo(x + 4, y + r); g.lineTo(x + 4, y + r + tick);
  g.stroke();
}

/* ============================================================
   全局结构：供电网络 / 密封环 / 划片道
   ============================================================ */

function drawPowerDelivery(g, W, H) {
  g.save();
  g.globalCompositeOperation = 'lighter';

  // 背面供电：竖向埋入式电源轨（BPR）
  const bpr = Math.max(10, W / 170);
  g.strokeStyle = 'rgba(110, 220, 255, 0.028)';
  g.lineWidth = Math.max(1, W * 0.0006);
  for (let x = 0; x < W; x += bpr) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke();
  }

  // 顶层 PDN 网格
  g.strokeStyle = 'rgba(110, 220, 255, 0.034)';
  g.lineWidth = 1;
  for (let x = 0; x < W; x += 26) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke();
  }
  for (let y = 0; y < H; y += 26) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
  }

  // 粗供电带
  g.strokeStyle = 'rgba(120, 230, 255, 0.06)';
  g.lineWidth = 1.6;
  for (let x = 0; x < W; x += 130) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke();
  }
  for (let y = 0; y < H; y += 130) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
  }

  // 供电交叉点的过孔堆叠
  g.fillStyle = 'rgba(150, 240, 255, 0.10)';
  const vs = Math.max(5, W * 0.0032);
  for (let x = 0; x < W; x += 130) {
    for (let y = 0; y < H; y += 130) {
      g.fillRect(x - vs / 2, y - vs / 2, vs, vs);
    }
  }

  g.restore();
}

function drawSealRing(g, W, H) {
  const inset = Math.max(8, W * 0.007);

  const rings = [
    { o: 0, lw: Math.max(2, W * 0.0018), a: 0.36 },
    { o: Math.max(5, W * 0.0038), lw: 1.2, a: 0.18 },
    { o: Math.max(9, W * 0.0066), lw: 0.9, a: 0.10 }
  ];

  rings.forEach((ring) => {
    const o = inset + ring.o;
    g.strokeStyle = 'rgba(84, 232, 255, ' + ring.a + ')';
    g.lineWidth = ring.lw;
    roundRect(g, o, o, W - o * 2, H - o * 2, 4);
    g.stroke();
  });

  // 环间密排短刻线
  const step = Math.max(9, W * 0.007);
  const o1 = inset + rings[1].o;
  const o2 = inset + rings[2].o;
  g.strokeStyle = 'rgba(84, 232, 255, 0.10)';
  g.lineWidth = 0.8;
  for (let x = o1; x < W - o1; x += step) {
    g.beginPath();
    g.moveTo(x, o1); g.lineTo(x, o2);
    g.moveTo(x, H - o1); g.lineTo(x, H - o2);
    g.stroke();
  }
  for (let y = o1; y < H - o1; y += step) {
    g.beginPath();
    g.moveTo(o1, y); g.lineTo(o2, y);
    g.moveTo(W - o1, y); g.lineTo(W - o2, y);
    g.stroke();
  }
}

function drawScribeAndMarks(g, W, H) {
  // 划片道虚线
  const m = Math.max(4, W * 0.003);
  g.strokeStyle = 'rgba(150, 200, 215, 0.10)';
  g.lineWidth = 1;
  g.setLineDash([6, 6]);
  g.strokeRect(m, m, W - m * 2, H - m * 2);
  g.setLineDash([]);

  // 四角对准标记
  const inset = Math.max(16, W * 0.018);
  const arm = Math.max(10, W * 0.008);
  g.strokeStyle = 'rgba(180, 230, 245, 0.22)';
  g.lineWidth = 1.2;
  const corners = [
    [inset, inset], [W - inset, inset],
    [inset, H - inset], [W - inset, H - inset]
  ];
  corners.forEach((c) => {
    g.strokeRect(c[0] - arm * 0.5, c[1] - arm * 0.5, arm, arm);
    g.beginPath();
    g.moveTo(c[0] - arm, c[1]); g.lineTo(c[0] + arm, c[1]);
    g.moveTo(c[0], c[1] - arm); g.lineTo(c[0], c[1] + arm);
    g.stroke();
  });
}

/* ============================================================
   主渲染
   ============================================================ */

function renderDie(cpu, width) {
  const W = width || 4096;
  const aspect = cpu.die.aspect || 1.3;
  const H = Math.round(W / aspect);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const rand = makeRng(cpu.seed || (20240117 + (cpu.id || '').length * 97));

  // 基底
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0a1014');
  bg.addColorStop(0.5, '#0c1519');
  bg.addColorStop(1, '#070c0f');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // 噪点
  g.fillStyle = 'rgba(255,255,255,0.02)';
  const noise = Math.round((W * H) / 2600);
  for (let i = 0; i < noise; i++) {
    g.fillRect(rand() * W, rand() * H, 1, 1);
  }

  drawRouting(g, W, H, rand);

  const blocks = cpu.die.blocks || [];
  for (let i = 0; i < blocks.length; i++) {
    drawBlock(g, blocks[i], W, H, i);
  }

  drawPowerDelivery(g, W, H);
  drawSealRing(g, W, H);
  drawScribeAndMarks(g, W, H);

  // 暗角
  const vig = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);

  return canvas;
}

/* ============================================================
   高度图：给法线贴图提供真实的台阶与走线起伏
   · 衬底最暗，区块抬升，子阵列再抬一级，走线与过孔最亮
   ============================================================ */

function renderDieHeight(cpu, width) {
  const W = width || 2048;
  const aspect = cpu.die.aspect || 1.3;
  const H = Math.round(W / aspect);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const rand = makeRng((cpu.seed || 1) ^ 0x2f6b1d);

  g.fillStyle = 'rgb(18,18,18)';
  g.fillRect(0, 0, W, H);

  (cpu.die.blocks || []).forEach((b) => {
    const x = b.x * W, y = b.y * H, w = b.w * W, h = b.h * H;
    if (w < 3 || h < 3) return;
    const r = Math.min(10, Math.min(w, h) * 0.07);

    // 区块本身是一级台阶
    g.fillStyle = 'rgb(92,92,92)';
    roundRect(g, x, y, w, h, r);
    g.fill();

    g.save();
    roundRect(g, x, y, w, h, r);
    g.clip();

    if (b.sub) {
      const cols = b.sub[0], rows = b.sub[1];
      const gap = Math.max(3, Math.min(w, h) * 0.026);
      const cw = (w - gap * (cols + 1)) / cols;
      const ch = (h - gap * (rows + 1)) / rows;
      for (let rr = 0; rr < rows; rr++) {
        for (let cc = 0; cc < cols; cc++) {
          const cx = x + gap + cc * (cw + gap);
          const cy = y + gap + rr * (ch + gap);

          g.fillStyle = 'rgb(150,150,150)';
          roundRect(g, cx, cy, cw, ch, 2);
          g.fill();

          // 字线 / 位线：bank 内部再抬一层
          g.fillStyle = 'rgb(192,192,192)';
          const wl = Math.max(1.5, ch / 30);
          for (let yy = cy + wl; yy < cy + ch; yy += wl) g.fillRect(cx, yy, cw, 0.8);
          const bl = Math.max(1.5, cw / 26);
          for (let xx = cx + bl; xx < cx + cw; xx += bl) g.fillRect(xx, cy, 0.8, ch);

          g.strokeStyle = 'rgb(214,214,214)';
          g.lineWidth = 1;
          roundRect(g, cx, cy, cw, ch, 2);
          g.stroke();
        }
      }
    } else {
      g.fillStyle = 'rgb(164,164,164)';
      const stepY = Math.max(2.5, h / 90);
      for (let yy = y; yy < y + h; yy += stepY) g.fillRect(x, yy, w, 1);
      g.fillStyle = 'rgb(148,148,148)';
      const stepX = Math.max(2.5, w / 120);
      for (let xx = x; xx < x + w; xx += stepX) g.fillRect(xx, y, 1, h);
      g.fillStyle = 'rgb(208,208,208)';
      const strap = Math.max(9, w / 26);
      for (let xx = x + strap * 0.5; xx < x + w; xx += strap) g.fillRect(xx, y, Math.max(2, w * 0.006), h);
    }

    // 过孔：整张高度图里最高的点
    g.fillStyle = 'rgb(246,246,246)';
    const vStep = Math.max(6, Math.min(w, h) / 34);
    for (let yy = y + vStep * 0.5; yy < y + h; yy += vStep) {
      for (let xx = x + vStep * 0.5; xx < x + w; xx += vStep) {
        if (rand() < 0.45) g.fillRect(xx, yy, 2, 2);
      }
    }

    g.restore();
  });

  // 密封环
  const inset = Math.max(8, W * 0.007);
  g.strokeStyle = 'rgb(232,232,232)';
  g.lineWidth = Math.max(2, W * 0.0022);
  roundRect(g, inset, inset, W - inset * 2, H - inset * 2, 4);
  g.stroke();

  return canvas;
}

/* ============================================================
   近景金属层细节层（透明，叠加在裸片之上，随镜头推近淡入）
   ============================================================ */

function renderDieMetal(cpu, width) {
  const W = width || 2048;
  const aspect = cpu.die.aspect || 1.3;
  const H = Math.round(W / aspect);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const rand = makeRng(cpu.seed ? cpu.seed + 77123 : 77123 + (cpu.id || '').length * 31);

  (cpu.die.blocks || []).forEach((b) => {
    const x = b.x * W, y = b.y * H, w = b.w * W, h = b.h * H;
    if (w < 4 || h < 4) return;

    g.save();
    roundRect(g, x, y, w, h, Math.min(8, Math.min(w, h) * 0.06));
    g.clip();

    // M1 标准单元行：最密的一层，暗影与亮线错开半像素，近景下形成沟槽
    const rowStep = Math.max(2.2, h / 160);
    g.lineWidth = 1;
    for (let yy = y; yy < y + h; yy += rowStep) {
      g.strokeStyle = 'rgba(0, 0, 0, 0.30)';
      g.beginPath(); g.moveTo(x, yy + 0.9); g.lineTo(x + w, yy + 0.9); g.stroke();
      g.strokeStyle = 'rgba(140, 220, 240, 0.085)';
      g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke();
    }

    // M2 水平走线：本体 + 下方投影 + 上方高光，读起来像抬离衬底的金属桥
    const stepY = Math.max(3, h / 78);
    for (let yy = y + stepY * 0.5; yy < y + h; yy += stepY) {
      const a = 0.10 + rand() * 0.06;
      g.lineWidth = 1.5;
      g.strokeStyle = 'rgba(0, 0, 0, 0.38)';
      g.beginPath(); g.moveTo(x, yy + 1.2); g.lineTo(x + w, yy + 1.2); g.stroke();
      g.lineWidth = 1.1;
      g.strokeStyle = 'rgba(160, 232, 250, ' + a.toFixed(3) + ')';
      g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke();
      g.lineWidth = 0.5;
      g.strokeStyle = 'rgba(240, 253, 255, ' + (a * 0.8).toFixed(3) + ')';
      g.beginPath(); g.moveTo(x, yy - 0.9); g.lineTo(x + w, yy - 0.9); g.stroke();
    }

    // M3 垂直走线
    const stepX = Math.max(3, w / 110);
    for (let xx = x + stepX * 0.5; xx < x + w; xx += stepX) {
      const a = 0.08 + rand() * 0.05;
      g.lineWidth = 1.5;
      g.strokeStyle = 'rgba(0, 0, 0, 0.34)';
      g.beginPath(); g.moveTo(xx + 1.2, y); g.lineTo(xx + 1.2, y + h); g.stroke();
      g.lineWidth = 1.1;
      g.strokeStyle = 'rgba(150, 226, 244, ' + a.toFixed(3) + ')';
      g.beginPath(); g.moveTo(xx, y); g.lineTo(xx, y + h); g.stroke();
    }

    // M4 电源 straps：更宽更高，是桥架的主梁
    const strap = Math.max(10, w / 30);
    for (let xx = x + strap * 0.5; xx < x + w; xx += strap) {
      const bw = Math.max(1.6, w * 0.0045);
      g.fillStyle = 'rgba(0, 0, 0, 0.32)';
      g.fillRect(xx + 1.3, y, bw, h);
      g.fillStyle = 'rgba(255, 205, 140, 0.15)';
      g.fillRect(xx, y, bw, h);
      g.fillStyle = 'rgba(255, 236, 202, 0.11)';
      g.fillRect(xx, y, Math.max(0.6, bw * 0.35), h);
    }

    // 45° 斜切桥接段：跨区块的短连线，打破纯正交的呆板
    g.strokeStyle = 'rgba(130, 214, 238, 0.09)';
    g.lineWidth = 1.2;
    const bridges = Math.max(2, Math.round(w / 90));
    for (let i = 0; i < bridges; i++) {
      const sx = x + rand() * w, sy = y + rand() * h;
      const len = Math.min(w, h) * (0.06 + rand() * 0.1);
      const dir = rand() < 0.5 ? 1 : -1;
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(sx + len, sy + len * dir);
      g.stroke();
    }

    // 过孔阵列：桥墩，落在 M2 / M3 交叉处
    g.fillStyle = 'rgba(240, 253, 255, 0.36)';
    const vStep = Math.max(5, Math.min(w, h) / 48);
    for (let yy = y + vStep * 0.5; yy < y + h; yy += vStep) {
      for (let xx = x + vStep * 0.5; xx < x + w; xx += vStep) {
        if (rand() < 0.5) g.fillRect(xx, yy, 1.6, 1.6);
      }
    }

    // 标准单元行边界
    g.strokeStyle = 'rgba(120, 220, 240, 0.16)';
    g.lineWidth = 1;
    const rows = Math.max(4, Math.round(h / 26));
    for (let r = 1; r < rows; r++) {
      const yy = y + (h / rows) * r;
      g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke();
    }

    // 宏单元边框
    g.strokeStyle = 'rgba(180, 240, 255, 0.14)';
    const mc = 3, mr = 2;
    for (let r = 0; r < mr; r++) {
      for (let c = 0; c < mc; c++) {
        g.strokeRect(x + c * (w / mc) + 2, y + r * (h / mr) + 2, w / mc - 4, h / mr - 4);
      }
    }

    g.restore();
  });

  return canvas;
}

/* ============================================================
   由亮度生成法线贴图，让金属层在近景下产生浮雕质感
   ============================================================ */

function luminanceToNormal(src, strength) {
  const w = Math.min(1024, src.width);
  const h = Math.max(1, Math.round(src.height * w / src.width));

  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const tg = tmp.getContext('2d');
  tg.drawImage(src, 0, 0, w, h);
  const data = tg.getImageData(0, 0, w, h).data;

  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    lum[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 255;
  }

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const og = out.getContext('2d');
  const img = og.createImageData(w, h);
  const s = strength || 2;

  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : y;
    const yp = y < h - 1 ? y + 1 : y;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : x;
      const xp = x < w - 1 ? x + 1 : x;
      const dx = (lum[y * w + xp] - lum[y * w + xm]) * s;
      const dy = (lum[yp * w + x] - lum[ym * w + x]) * s;
      const nx = -dx, ny = -dy, nz = 1;
      const len = Math.sqrt(nx * nx + ny * ny + 1);
      const idx = (y * w + x) * 4;
      img.data[idx] = (nx / len * 0.5 + 0.5) * 255;
      img.data[idx + 1] = (ny / len * 0.5 + 0.5) * 255;
      img.data[idx + 2] = (nz / len * 0.5 + 0.5) * 255;
      img.data[idx + 3] = 255;
    }
  }

  og.putImageData(img, 0, 0);
  return out;
}

/* ============================================================
   封装基板贴图
   ============================================================ */

function renderSubstrate(size) {
  const S = size || 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d');
  const rand = makeRng(88231);

  const bg = g.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#0d1a17');
  bg.addColorStop(0.5, '#0a1512');
  bg.addColorStop(1, '#07100e');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  // 基板细线
  g.lineWidth = 1;
  for (let i = 0; i < 1100; i++) {
    const x = rand() * S, y = rand() * S;
    const horizontal = rand() < 0.5;
    const len = 12 + rand() * 90;
    g.strokeStyle = `rgba(90, 160, 130, ${(0.04 + rand() * 0.08).toFixed(3)})`;
    g.beginPath();
    g.moveTo(x, y);
    if (horizontal) g.lineTo(x + len, y);
    else g.lineTo(x, y + len);
    g.stroke();
  }

  // 四周焊盘阵列
  const padStep = S / 34;
  for (let i = 0; i < 34; i++) {
    for (let ring = 0; ring < 3; ring++) {
      const off = S * 0.035 + ring * S * 0.028;
      const s = S * 0.009;
      g.fillStyle = 'rgba(205, 165, 95, 0.5)';
      g.fillRect(off + i * padStep, off, s, s);
      g.fillRect(off + i * padStep, S - off - s, s, s);
      g.fillRect(off, off + i * padStep, s, s);
      g.fillRect(S - off - s, off + i * padStep, s, s);
    }
  }

  // 中央裸片区域
  g.fillStyle = 'rgba(0,0,0,0.35)';
  roundRect(g, S * 0.18, S * 0.18, S * 0.64, S * 0.64, S * 0.01);
  g.fill();

  // 去耦电容
  for (let i = 0; i < 46; i++) {
    const edge = Math.floor(rand() * 4);
    let x, y;
    if (edge === 0) { x = S * (0.1 + rand() * 0.8); y = S * (0.075 + rand() * 0.05); }
    else if (edge === 1) { x = S * (0.1 + rand() * 0.8); y = S * (0.875 + rand() * 0.05); }
    else if (edge === 2) { x = S * (0.075 + rand() * 0.05); y = S * (0.1 + rand() * 0.8); }
    else { x = S * (0.875 + rand() * 0.05); y = S * (0.1 + rand() * 0.8); }
    g.save();
    g.translate(x, y);
    g.rotate(rand() < 0.5 ? 0 : Math.PI / 2);
    g.fillStyle = 'rgba(120, 95, 60, 0.85)';
    g.fillRect(-S * 0.012, -S * 0.006, S * 0.024, S * 0.012);
    g.fillStyle = 'rgba(215, 205, 180, 0.75)';
    g.fillRect(-S * 0.012, -S * 0.006, S * 0.006, S * 0.012);
    g.fillRect(S * 0.006, -S * 0.006, S * 0.006, S * 0.012);
    g.restore();
  }

  // 丝印
  g.save();
  g.fillStyle = 'rgba(150, 190, 180, 0.28)';
  g.font = `600 ${Math.round(S * 0.017)}px "JetBrains Mono", Consolas, monospace`;
  g.fillText('SILICON ATLAS', S * 0.055, S * 0.955);
  g.textAlign = 'right';
  g.fillText('RECONSTRUCTION', S * 0.945, S * 0.955);
  g.restore();

  // 边缘
  g.strokeStyle = 'rgba(120, 190, 160, 0.14)';
  g.lineWidth = 2;
  g.strokeRect(S * 0.02, S * 0.02, S * 0.96, S * 0.96);

  return canvas;
}

/* ============================================================
   顶盖丝印：品牌、型号、代号、工艺参数、批次码与数据矩阵
   aspect = 贴片宽高比，画布按此比例生成，文字不会被拉伸
   ============================================================ */

const IHS_COUNTRIES = [
  'MALAYSIA', 'VIETNAM', 'COSTA RICA', 'CHINA', 'TAIWAN',
  'KOREA', 'JAPAN', 'IRELAND', 'USA', 'PHILIPPINES'
];

const IHS_KEYS = {
  '核心 / 线程': 'CORES', '核心/线程': 'CORES', '核心': 'CORES', '核数': 'CORES', '内核': 'CORES',
  '制程': 'FAB', '工艺': 'FAB', '节点': 'FAB', '实现': 'PROC',
  '三级缓存': 'CACHE', '二级缓存': 'L2', '缓存': 'CACHE',
  '功耗': 'TDP', '功率': 'TDP', 'TDP': 'TDP',
  '接口': 'SOCKET', '插槽': 'SOCKET', '封装': 'PKG',
  '主频': 'CLOCK', '频率': 'CLOCK', '周期': 'CYCLE',
  '字长': 'WORD', '主存': 'MEM', '内存': 'MEM',
  '晶体管': 'TRANS', '电压': 'VCC', '架构': 'ARCH',
  '寻址': 'ADDR', '堆栈': 'STACK', '特性': 'FEAT'
};

function ihsCodes(cpu) {
  let a = (cpu.seed || 1) >>> 0;
  const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const pick = (s) => s[Math.floor(rnd() * s.length)];
  const dig = (n) => { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(rnd() * 10); return s; };
  const alnum = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
  const code = (n) => { let s = ''; for (let i = 0; i < n; i++) s += alnum[Math.floor(rnd() * alnum.length)]; return s; };
  const brand = String(cpu.brand || '').toUpperCase();
  return {
    sspec: brand.indexOf('AMD') >= 0 ? '100-' + dig(9) : 'SR' + code(3),
    fpo: pick('LMNXY') + dig(3) + pick('ABCDEFGHJK') + dig(3),
    country: pick(IHS_COUNTRIES),
    serial: dig(8),
    seed: (cpu.seed || 1) >>> 0
  };
}

function drawDataMatrix(g, x, y, size, seed, color) {
  const n = 12;
  const cell = size / n;
  let a = (Math.imul(seed, 2654435761) >>> 0) || 7;
  const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  g.fillStyle = color;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      // 左侧实边 + 底边实边，构成 DataMatrix 的 L 形定位图案
      const solid = c === 0 || r === n - 1;
      if (solid || rnd() > 0.52) g.fillRect(x + c * cell, y + r * cell, cell * 0.9, cell * 0.9);
    }
  }
}

function fitText(g, text, size, weight, family, maxW) {
  let s = size;
  g.font = weight + ' ' + Math.round(s) + 'px ' + family;
  while (s > 10 && g.measureText(text).width > maxW) {
    s *= 0.94;
    g.font = weight + ' ' + Math.round(s) + 'px ' + family;
  }
  return Math.round(s);
}

function renderIhsLabel(cpu, light, aspect) {
  const ar = Math.max(0.5, Math.min(4.8, aspect || 1));
  const W = 1024;
  const H = Math.max(256, Math.round(W / ar));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, W, H);

  const S = Math.min(W, H);
  const pad = Math.round(S * 0.075);
  const primary = light ? 'rgba(238, 245, 249, 0.92)' : 'rgba(18, 24, 28, 0.88)';
  const secondary = light ? 'rgba(238, 245, 249, 0.6)' : 'rgba(18, 24, 28, 0.55)';
  const faint = light ? 'rgba(238, 245, 249, 0.32)' : 'rgba(18, 24, 28, 0.3)';
  const MONO = '"JetBrains Mono", "Cascadia Mono", Consolas, monospace';
  const SANS = '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif';

  g.textAlign = 'left';
  g.textBaseline = 'top';
  const maxW = W - pad * 2;
  const codes = ihsCodes(cpu);

  let y = pad;

  // 品牌字标
  const brand = String(cpu.brand || '');
  const brandSize = fitText(g, brand, S * 0.064, 700, SANS, maxW);
  g.fillStyle = primary;
  g.font = '700 ' + brandSize + 'px ' + SANS;
  g.fillText(brand, pad, y);
  y += Math.round(brandSize * 1.3);

  // 型号
  const name = String(cpu.name || '');
  const nameSize = fitText(g, name, S * 0.09, 600, SANS, maxW);
  g.fillStyle = primary;
  g.font = '600 ' + nameSize + 'px ' + SANS;
  g.fillText(name, pad, y);
  y += Math.round(nameSize * 1.24);

  // 代号 · 年份
  const subSize = Math.max(11, Math.round(S * 0.031));
  g.fillStyle = secondary;
  g.font = '400 ' + subSize + 'px ' + MONO;
  const sub = [String(cpu.codename || '').toUpperCase(), cpu.year].filter(Boolean).join('   ·   ');
  g.fillText(sub, pad, y);
  y += Math.round(subSize * 2.0);

  // 分隔线
  g.strokeStyle = faint;
  g.lineWidth = Math.max(1, Math.round(S * 0.0016));
  g.beginPath();
  g.moveTo(pad, y);
  g.lineTo(W - pad, y);
  g.stroke();
  y += Math.round(S * 0.042);

  // 右下角数据矩阵
  const dm = Math.round(S * 0.135);
  const dmX = W - pad - dm;
  const dmY = H - pad - dm;
  drawDataMatrix(g, dmX, dmY, dm, codes.seed, primary);

  // 参数行
  const rows = [['S-SPEC', codes.sspec]];
  const seen = {};
  (cpu.specs || []).forEach((s) => {
    if (!s || !s.k || !s.v) return;
    const k = IHS_KEYS[s.k.trim()];
    if (!k || seen[k]) return;
    seen[k] = true;
    rows.push([k, String(s.v)]);
  });
  if (!seen.ARCH && cpu.arch && cpu.arch !== 'soc') rows.push(['ARCH', String(cpu.arch).toUpperCase()]);
  rows.push(['FPO', codes.fpo]);

  const specSize = Math.max(11, Math.round(S * 0.029));
  const bottom = dmY - Math.round(S * 0.03);
  const fitRows = Math.max(1, Math.min(rows.length, Math.floor((bottom - y) / (specSize * 1.5))));
  const lineH = Math.min(specSize * 2.6, (bottom - y) / Math.max(1, fitRows));
  const keyW = Math.round(Math.min(S * 0.3, maxW * 0.42));

  for (let i = 0; i < fitRows; i++) {
    const yy = y + i * lineH;
    g.fillStyle = secondary;
    g.font = '400 ' + specSize + 'px ' + MONO;
    g.fillText(rows[i][0], pad, yy);
    const vs = fitText(g, rows[i][1], specSize * 1.15, 500, MONO, maxW - keyW);
    g.fillStyle = primary;
    g.font = '500 ' + vs + 'px ' + MONO;
    g.fillText(rows[i][1], pad + keyW, yy);
  }

  // 左下角产地 / 序列号
  const smallSize = Math.max(10, Math.round(S * 0.025));
  const isBoard = cpu.pkg && cpu.pkg.type === 'board';
  g.fillStyle = secondary;
  g.font = '400 ' + smallSize + 'px ' + MONO;
  const by = dmY + Math.round(dm * 0.14);
  g.fillText(isBoard ? 'SILICON ATLAS · ' + cpu.year : 'MADE IN ' + codes.country, pad, by);
  g.fillText(isBoard ? 'ASSEMBLY ' + codes.serial : 'SN ' + codes.serial, pad, by + Math.round(smallSize * 1.8));

  if (H >= 420) {
    g.fillStyle = faint;
    g.font = '400 ' + Math.max(9, Math.round(S * 0.021)) + 'px ' + MONO;
    g.fillText('SILICON ATLAS · RECONSTRUCTION', pad, H - pad * 0.7);
  }

  return canvas;
}

/* ============================================================
   逻辑板贴图（1971 年以前的整机 / 模块）
   ============================================================ */

function renderBoard(cpu, width) {
  const S = width || 2048;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d');
  const rand = makeRng(cpu.seed ? cpu.seed + 3311 : 3311 + (cpu.id || '').length * 17);

  // 深绿阻焊层
  const bg = g.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#0d2a1e');
  bg.addColorStop(0.5, '#0a231a');
  bg.addColorStop(1, '#071a13');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  // 玻纤织纹
  g.globalAlpha = 0.045;
  g.strokeStyle = '#9fd8b0';
  g.lineWidth = 1;
  for (let i = 0; i < S; i += 9) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(S, i); g.stroke();
  }
  g.globalAlpha = 1;

  // 铺铜斑块
  for (let i = 0; i < 40; i++) {
    g.fillStyle = 'rgba(38, 96, 66, ' + (0.05 + rand() * 0.07).toFixed(3) + ')';
    const w = S * (0.05 + rand() * 0.16), h = S * (0.04 + rand() * 0.12);
    g.fillRect(rand() * S, rand() * S, w, h);
  }

  // 曼哈顿走线
  for (let i = 0; i < 460; i++) {
    let x = rand() * S, y = rand() * S;
    g.strokeStyle = 'rgba(96, 186, 132, ' + (0.05 + rand() * 0.1).toFixed(3) + ')';
    g.lineWidth = rand() < 0.8 ? 1.1 : 1.8;
    g.beginPath();
    g.moveTo(x, y);
    const steps = 2 + Math.floor(rand() * 3);
    for (let s = 0; s < steps; s++) {
      if (rand() < 0.5) x += (rand() - 0.5) * S * 0.16;
      else y += (rand() - 0.5) * S * 0.16;
      g.lineTo(x, y);
    }
    g.stroke();
  }

  // 过孔与测试点
  for (let i = 0; i < 260; i++) {
    const x = rand() * S, y = rand() * S, r = S * (0.0025 + rand() * 0.002);
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = 'rgba(206, 172, 96, 0.55)';
    g.fill();
    g.beginPath();
    g.arc(x, y, r * 0.45, 0, Math.PI * 2);
    g.fillStyle = 'rgba(8, 18, 14, 0.9)';
    g.fill();
  }

  // 功能区域：丝印框 + 元件脚印
  (cpu.die.blocks || []).forEach((b, i) => {
    const x = b.x * S, y = b.y * S, w = b.w * S, h = b.h * S;

    g.fillStyle = 'rgba(18, 52, 36, 0.45)';
    g.fillRect(x, y, w, h);

    g.strokeStyle = 'rgba(196, 226, 204, 0.34)';
    g.lineWidth = 1.4;
    g.setLineDash([S * 0.008, S * 0.005]);
    g.strokeRect(x + 1, y + 1, w - 2, h - 2);
    g.setLineDash([]);

    // 元件脚印：晶体管帽、电阻、电容
    const cols = Math.max(2, Math.round(w / (S * 0.042)));
    const rows = Math.max(2, Math.round(h / (S * 0.042)));
    const cw = w / cols, ch = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rand() < 0.22) continue;
        const cx = x + (c + 0.5) * cw, cy = y + (r + 0.5) * ch;
        const rr = Math.min(cw, ch) * 0.26;
        g.beginPath();
        g.arc(cx, cy, rr, 0, Math.PI * 2);
        g.fillStyle = 'rgba(176, 186, 190, 0.22)';
        g.fill();
        g.strokeStyle = 'rgba(214, 224, 228, 0.26)';
        g.lineWidth = 1;
        g.stroke();
        g.beginPath();
        g.moveTo(cx - rr * 0.4, cy - rr * 0.4);
        g.lineTo(cx + rr * 0.4, cy + rr * 0.4);
        g.stroke();
      }
    }

    // 区域丝印
    g.fillStyle = 'rgba(214, 236, 218, 0.34)';
    g.font = '600 ' + Math.max(10, Math.min(S * 0.011, h * 0.2)).toFixed(0) + 'px "JetBrains Mono", Consolas, monospace';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillText(b.l || LABELS[b.t] || '', x + w * 0.025, y + h * 0.03);

    // 编号
    g.textAlign = 'right';
    g.fillStyle = 'rgba(214, 236, 218, 0.2)';
    g.fillText('A' + String(i + 1).padStart(2, '0'), x + w * 0.975, y + h * 0.03);
  });

  // 金手指（底边）
  const fingerY = S * 0.945;
  const fingerW = S * 0.012, gap = S * 0.008;
  for (let x = S * 0.08; x < S * 0.92; x += fingerW + gap) {
    g.fillStyle = 'rgba(212, 176, 92, 0.72)';
    g.fillRect(x, fingerY, fingerW, S * 0.04);
  }
  g.strokeStyle = 'rgba(212, 176, 92, 0.3)';
  g.lineWidth = 1.4;
  g.strokeRect(S * 0.07, fingerY - S * 0.006, S * 0.86, S * 0.052);

  // 安装孔
  [[0.035, 0.035], [0.965, 0.035], [0.035, 0.9], [0.965, 0.9]].forEach((p) => {
    g.beginPath();
    g.arc(S * p[0], S * p[1], S * 0.017, 0, Math.PI * 2);
    g.fillStyle = 'rgba(8, 16, 12, 0.9)';
    g.fill();
    g.strokeStyle = 'rgba(200, 216, 206, 0.35)';
    g.lineWidth = 2;
    g.stroke();
  });

  // 丝印标题
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = 'rgba(206, 232, 212, 0.4)';
  g.font = '600 ' + Math.round(S * 0.017) + 'px "Inter", "PingFang SC", sans-serif';
  g.fillText(cpu.name, S * 0.06, S * 0.925);
  g.fillStyle = 'rgba(206, 232, 212, 0.26)';
  g.font = '400 ' + Math.round(S * 0.011) + 'px "JetBrains Mono", Consolas, monospace';
  g.fillText(String(cpu.brand) + '  ·  ' + cpu.year + '  ·  SILICON ATLAS', S * 0.06, S * 0.937);

  return canvas;
}

/* ============================================================
   纳米分层贴图
   镜头继续推近时，按当前窗口尺度重绘该倍率下的版图：
   0 金属桥架 → 1 标准单元行 → 2 鳍片/栅极 → 3 单器件。
   边缘做圆形羽化，和下层自然衔接。
   ============================================================ */

function patchMetal(g, W, rand) {
  const bg = g.createLinearGradient(0, 0, W, W);
  bg.addColorStop(0, '#0b1318');
  bg.addColorStop(1, '#070c10');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, W);

  // M1 标准单元级细纹
  g.fillStyle = 'rgba(120, 190, 210, 0.05)';
  for (let y = 0; y < W; y += 4) g.fillRect(0, y, W, 1);

  // M2 横向走线
  for (let y = 6; y < W; y += 13) {
    if (rand() < 0.12) continue;
    const len = W * (0.5 + rand() * 0.5);
    const x = rand() * (W - len);
    g.fillStyle = 'rgba(0, 0, 0, 0.4)';
    g.fillRect(x, y + 2, len, 2);
    g.fillStyle = 'rgba(150, 214, 232, ' + (0.16 + rand() * 0.1).toFixed(3) + ')';
    g.fillRect(x, y, len, 2);
  }

  // M3 纵向走线
  for (let x = 8; x < W; x += 17) {
    if (rand() < 0.15) continue;
    const len = W * (0.4 + rand() * 0.6);
    const y = rand() * (W - len);
    g.fillStyle = 'rgba(0, 0, 0, 0.36)';
    g.fillRect(x + 2, y, 2, len);
    g.fillStyle = 'rgba(138, 206, 226, ' + (0.13 + rand() * 0.09).toFixed(3) + ')';
    g.fillRect(x, y, 2, len);
  }

  // M5 电源主梁
  for (let x = 20; x < W; x += 86) {
    g.fillStyle = 'rgba(0, 0, 0, 0.45)';
    g.fillRect(x + 3, 0, 10, W);
    g.fillStyle = 'rgba(196, 148, 88, 0.16)';
    g.fillRect(x, 0, 8, W);
    g.fillStyle = 'rgba(255, 214, 160, 0.14)';
    g.fillRect(x, 0, 3, W);
  }

  // 过孔阵列
  g.fillStyle = 'rgba(238, 252, 255, 0.3)';
  for (let y = 12; y < W; y += 26) {
    for (let x = 12; x < W; x += 26) {
      if (rand() < 0.55) g.fillRect(x, y, 2.2, 2.2);
    }
  }
}

function patchCells(g, W, rand) {
  const rows = 150;
  const rh = W / rows;
  g.fillStyle = '#0a1218';
  g.fillRect(0, 0, W, W);

  // 标准单元行：行高约 1.4 µm，行上下缘是 M1 电源轨
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    g.fillStyle = r % 2 ? 'rgba(255, 255, 255, 0.022)' : 'rgba(255, 255, 255, 0.01)';
    g.fillRect(0, y, W, rh);
    g.fillStyle = 'rgba(96, 186, 255, 0.3)';
    g.fillRect(0, y, W, Math.max(1, rh * 0.16));
    g.fillStyle = 'rgba(150, 226, 255, 0.12)';
    g.fillRect(0, y + rh * 0.16, W, 0.8);

    // 行内单元边界
    g.strokeStyle = 'rgba(120, 200, 220, 0.1)';
    g.lineWidth = 0.7;
    let cx = rand() * W * 0.02;
    while (cx < W) {
      const cw = W * (0.004 + rand() * 0.02);
      g.strokeRect(cx, y + rh * 0.22, cw, rh * 0.62);
      cx += cw + W * 0.002;
    }
  }

  // 多晶硅栅极条
  g.fillStyle = 'rgba(180, 235, 255, 0.1)';
  const polyStep = Math.max(2, W / 340);
  for (let x = 0; x < W; x += polyStep) g.fillRect(x, 0, 1, W);

  // M2 垂直信号线
  const m2Step = Math.max(5, W / 85);
  for (let x = 5; x < W; x += m2Step) {
    g.fillStyle = 'rgba(0, 0, 0, 0.35)';
    g.fillRect(x + 2, 0, 2, W);
    g.fillStyle = 'rgba(150, 214, 232, 0.16)';
    g.fillRect(x, 0, 1.6, W);
  }

  // 接触孔
  g.fillStyle = 'rgba(240, 253, 255, 0.3)';
  const cStep = Math.max(4, W / 160);
  for (let y = rh * 0.5; y < W; y += rh * 2) {
    for (let x = 3; x < W; x += cStep) {
      if (rand() < 0.5) g.fillRect(x, y, 1.4, 1.4);
    }
  }
}

function patchFins(g, W, rand) {
  g.fillStyle = '#081014';
  g.fillRect(0, 0, W, W);

  // 阱区色块
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? 'rgba(80, 140, 190, 0.05)' : 'rgba(180, 140, 90, 0.045)';
    g.fillRect(0, (i / 6) * W, W, W / 6);
  }

  // 鳍片（水平密排）
  const finStep = W / 490;
  for (let y = 0; y < W; y += finStep) {
    g.fillStyle = 'rgba(0, 0, 0, 0.42)';
    g.fillRect(0, y + 1.2, W, 1.4);
    g.fillStyle = 'rgba(168, 206, 220, 0.3)';
    g.fillRect(0, y, W, 1.1);
    g.fillStyle = 'rgba(232, 250, 255, 0.18)';
    g.fillRect(0, y, W, 0.5);
  }

  // 栅极（垂直，压过鳍片）
  const gateStep = W / 245;
  for (let x = 0; x < W; x += gateStep) {
    g.fillStyle = 'rgba(0, 0, 0, 0.5)';
    g.fillRect(x + 2.5, 0, 2, W);
    g.fillStyle = 'rgba(190, 200, 210, 0.32)';
    g.fillRect(x, 0, 2.6, W);
    g.fillStyle = 'rgba(255, 255, 255, 0.14)';
    g.fillRect(x, 0, 0.9, W);
  }

  // 源漏接触孔
  g.fillStyle = 'rgba(240, 252, 255, 0.34)';
  for (let x = gateStep * 0.5; x < W; x += gateStep * 2) {
    for (let y = 0; y < W; y += finStep * 4) {
      g.fillRect(x, y, 1.6, 1.6);
    }
  }

  // M0 局部互连
  for (let x = 14; x < W; x += 120) {
    g.fillStyle = 'rgba(200, 150, 92, 0.14)';
    g.fillRect(x, 0, 6, W);
  }
}

function patchDevice(g, W, rand) {
  g.fillStyle = '#071013';
  g.fillRect(0, 0, W, W);

  for (let i = 0; i < 1400; i++) {
    g.fillStyle = 'rgba(255, 255, 255, ' + (0.01 + rand() * 0.02).toFixed(3) + ')';
    g.fillRect(rand() * W, rand() * W, 2, 2);
  }

  // 鳍片：单根更宽，带顶部高光
  const finStep = W / 300;
  for (let y = 0; y < W; y += finStep) {
    g.fillStyle = 'rgba(0, 0, 0, 0.5)';
    g.fillRect(0, y + 2, W, 2.2);
    g.fillStyle = 'rgba(170, 208, 222, 0.34)';
    g.fillRect(0, y, W, 1.8);
    g.fillStyle = 'rgba(240, 253, 255, 0.22)';
    g.fillRect(0, y, W, 0.7);
  }

  // 栅极 + 侧墙
  const gateStep = W / 150;
  for (let x = 0; x < W; x += gateStep) {
    g.fillStyle = 'rgba(90, 120, 135, 0.5)';
    g.fillRect(x - 2, 0, 9, W);
    g.fillStyle = 'rgba(198, 208, 216, 0.42)';
    g.fillRect(x, 0, 5, W);
    g.fillStyle = 'rgba(255, 255, 255, 0.2)';
    g.fillRect(x, 0, 1.4, W);
  }

  // 接触孔
  g.fillStyle = 'rgba(245, 253, 255, 0.5)';
  for (let x = gateStep * 0.5; x < W; x += gateStep) {
    for (let y = finStep * 2; y < W; y += finStep * 4) {
      g.fillRect(x, y, 3, 3);
    }
  }

  // 铜互连
  for (let x = 20; x < W; x += 150) {
    g.fillStyle = 'rgba(206, 156, 96, 0.18)';
    g.fillRect(x, 0, 10, W);
    g.fillStyle = 'rgba(255, 220, 170, 0.14)';
    g.fillRect(x, 0, 3, W);
  }
}

function renderZoomPatch(level, seed, px) {
  const W = px || 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = W;
  const g = canvas.getContext('2d');
  const rand = makeRng(((seed || 1) ^ (0x9e3779b9 * (level + 1))) >>> 0);

  if (level === 0) patchMetal(g, W, rand);
  else if (level === 1) patchCells(g, W, rand);
  else if (level === 2) patchFins(g, W, rand);
  else patchDevice(g, W, rand);

  const mask = g.createRadialGradient(W / 2, W / 2, W * 0.3, W / 2, W / 2, W * 0.5);
  mask.addColorStop(0, 'rgba(0, 0, 0, 1)');
  mask.addColorStop(0.74, 'rgba(0, 0, 0, 1)');
  mask.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = mask;
  g.fillRect(0, 0, W, W);
  g.globalCompositeOperation = 'source-over';

  return canvas;
}

/* ============================================================
   单元映射：把每个功能区块的标准单元行编码进一张 RGBA 贴图
   R = 单元密度，G = 行方向（0 横 / 1 竖），B = 行相位
   着色器按这张图给纳米级鳍片、栅极和局部互连定相位与朝向，
   晶体管排布跟随版图区块，而不是全片一张均匀网格
   ============================================================ */

const CELL_KINDS = {
  pcore: { w: 1.00, dir: 0 },
  ecore: { w: 0.95, dir: 0 },
  cpu: { w: 0.95, dir: 0 },
  gpu: { w: 0.90, dir: 0 },
  npu: { w: 0.86, dir: 0 },
  dsp: { w: 0.90, dir: 0 },
  alu: { w: 0.92, dir: 0 },
  control: { w: 0.88, dir: 0 },
  clock: { w: 0.62, dir: 0 },
  fabric: { w: 0.70, dir: 0 },
  media: { w: 0.80, dir: 1 },
  l3: { w: 0.76, dir: 1 },
  mem: { w: 0.72, dir: 1 },
  cache: { w: 0.76, dir: 1 },
  rom: { w: 0.70, dir: 1 },
  reg: { w: 0.80, dir: 1 },
  io: { w: 0.30, dir: 0 },
  phy: { w: 0.28, dir: 0 },
  bus: { w: 0.22, dir: 0 },
  pad: { w: 0.08, dir: 0 },
  misc: { w: 0.46, dir: 0 }
};

function renderCellMap(cpu, width) {
  const W = width || 1024;
  const aspect = cpu.die.aspect || 1.3;
  const H = Math.round(W / aspect);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, W, H);

  const blocks = cpu.die.blocks || [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const kind = CELL_KINDS[b.t] || CELL_KINDS.misc;
    // 相位由区块在行/列方向上的位置决定：同一排区块的单元行能对齐
    const axis = kind.dir ? b.x : b.y;
    const phase = Math.round(((axis * 7) % 1) * 255);
    g.fillStyle = 'rgb(' + Math.round(kind.w * 255) + ',' + (kind.dir ? 255 : 0) + ',' + phase + ')';
    g.fillRect(
      Math.round(b.x * W),
      Math.round(b.y * H),
      Math.max(1, Math.round(b.w * W)),
      Math.max(1, Math.round(b.h * H))
    );
  }
  return canvas;
}

window.DieLayout = {
  renderDie: renderDie,
  renderDieMetal: renderDieMetal,
  renderDieHeight: renderDieHeight,
  renderCellMap: renderCellMap,
  renderZoomPatch: renderZoomPatch,
  luminanceToNormal: luminanceToNormal,
  renderSubstrate: renderSubstrate,
  renderIhsLabel: renderIhsLabel,
  renderBoard: renderBoard
};

})();
