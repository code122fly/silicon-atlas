/* ============================================================
   chip-preview.js — 芯片族谱卡片顶部的预览图
   · 按模型里的真实封装（逻辑板 / DIP / QFP / PGA / BGA / LGA / MCM）绘制俯视产品图
   · 引脚、焊球、金属盖板、陶瓷本体、去耦电容均按封装类型区分
   · 无盖板封装直接露出裸片，按真实版图区块铺出核心、缓存、I/O
   · 裸片上叠加细密虹彩衍射，金属盖板带拉丝与高光
   ============================================================ */
(function () {
  'use strict';

  const MONO = '"JetBrains Mono", "SFMono-Regular", Consolas, monospace';

  const BLOCK = {
    pcore: { b: '#0f3d49', a: '#54e8ff' },
    ecore: { b: '#123f3a', a: '#57e0bd' },
    l3: { b: '#152f52', a: '#5b9dff' },
    gpu: { b: '#2a2350', a: '#9b8cff' },
    npu: { b: '#3d2a12', a: '#ffb454' },
    io: { b: '#1b2830', a: '#7fa4b8' },
    mem: { b: '#3a2a12', a: '#e0a45a' },
    fabric: { b: '#1a2b33', a: '#69c8d8' },
    media: { b: '#2c1c33', a: '#d98cff' },
    phy: { b: '#2a3016', a: '#b9d45a' },
    misc: { b: '#1e262c', a: '#93a7b3' },
    cpu: { b: '#0f3d49', a: '#54e8ff' },
    alu: { b: '#0f3d49', a: '#54e8ff' },
    control: { b: '#1a2b33', a: '#69c8d8' },
    reg: { b: '#152f52', a: '#5b9dff' },
    rom: { b: '#33281a', a: '#e0b26a' },
    dsp: { b: '#3a2350', a: '#c98cff' },
    clock: { b: '#1e2a20', a: '#9ad46a' },
    bus: { b: '#1a2b33', a: '#69c8d8' },
    pad: { b: '#1b2830', a: '#7fa4b8' }
  };

  const PKG_NAME = {
    dip: 'DIP', qfp: 'QFP', pga: 'CPGA', bga: 'FC-BGA', lga: 'LGA', mcm: 'MCM'
  };

  /* ---------------- 小工具 ---------------- */

  function hexA(hex, a) {
    const h = String(hex || '#54e8ff').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(full, 16) || 0;
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function makeRng(seed) {
    let s = (seed >>> 0) || 0x9e3779b9;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  function rr(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function pkgShort(pkg) {
    if (!pkg) return '';
    if (pkg.type === 'board') return 'LOGIC BOARD';
    const t = PKG_NAME[pkg.type] || String(pkg.type || '').toUpperCase();
    return pkg.pins ? t + '-' + pkg.pins : t;
  }

  /* ---------------- 背景舞台 ---------------- */

  function stage(ctx, w, h, model, rnd) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#07151d');
    g.addColorStop(0.58, '#050d13');
    g.addColorStop(1, '#03080b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    const rg = ctx.createRadialGradient(w * 0.5, h * 0.6, 2, w * 0.5, h * 0.6, Math.max(w, h) * 0.62);
    rg.addColorStop(0, hexA(model.color, 0.16));
    rg.addColorStop(0.45, hexA(model.color, 0.05));
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);

    // 点阵
    ctx.fillStyle = 'rgba(120, 200, 225, 0.07)';
    for (let y = 6; y < h; y += 9) {
      for (let x = 6; x < w; x += 9) {
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // 背景走线
    ctx.strokeStyle = 'rgba(110, 190, 215, 0.055)';
    ctx.lineWidth = 1;
    const lanes = 5;
    for (let i = 0; i < lanes; i++) {
      const y0 = 8 + rnd() * (h - 16);
      const x0 = -10;
      const x1 = w * (0.25 + rnd() * 0.3);
      const y1 = y0 + (rnd() < 0.5 ? -1 : 1) * (4 + rnd() * 8);
      const x2 = w + 10;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y0);
      ctx.lineTo(x1 + 6, y1);
      ctx.lineTo(x2, y1);
      ctx.stroke();
    }

    // 底部渐暗
    const vg = ctx.createLinearGradient(0, h * 0.55, 0, h);
    vg.addColorStop(0, 'rgba(3, 8, 11, 0)');
    vg.addColorStop(1, 'rgba(3, 8, 11, 0.7)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, h * 0.55, w, h * 0.45);
  }

  /* ---------------- 裸片 ---------------- */

  function drawDie(ctx, x, y, w, h, model, rnd) {
    // 衬底与街区缝隙
    ctx.fillStyle = '#050d11';
    ctx.fillRect(x, y, w, h);

    const blocks = (model.die && model.die.blocks) || [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const st = BLOCK[b.t] || BLOCK.misc;
      const gap = 0.5;
      const bx = x + b.x * w + gap;
      const by = y + b.y * h + gap;
      const bw = Math.max(0.6, b.w * w - gap * 2);
      const bh = Math.max(0.6, b.h * h - gap * 2);

      ctx.fillStyle = st.b;
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = hexA(st.a, 0.1);
      ctx.fillRect(bx, by, bw, bh);

      if (b.sub && bw > 3 && bh > 3) {
        const cols = Math.max(1, b.sub[0] | 0);
        const rows = Math.max(1, b.sub[1] | 0);
        const sg = Math.max(0.5, Math.min(bw, bh) * 0.03);
        const cw = (bw - sg * (cols + 1)) / cols;
        const ch = (bh - sg * (rows + 1)) / rows;
        if (cw > 0.4 && ch > 0.4) {
          ctx.fillStyle = hexA(st.a, 0.14);
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              ctx.fillRect(bx + sg + c * (cw + sg), by + sg + r * (ch + sg), cw, ch);
            }
          }
        }
      }

      // 存储阵列 / 标准单元行的暗纹
      if (bh > 2.6 && bw > 2.6) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
        const rowsN = Math.max(2, Math.min(8, Math.round(bh / 3)));
        for (let r = 1; r < rowsN; r++) {
          ctx.fillRect(bx + bw * 0.06, by + (bh * r) / rowsN, bw * 0.88, 0.35);
        }
        ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
        for (let r = 0; r < rowsN; r++) {
          ctx.fillRect(bx + bw * 0.06, by + (bh * (r + 0.5)) / rowsN, bw * 0.88, 0.3);
        }
      }

      if (bw > 1.6 && bh > 1.6) {
        ctx.strokeStyle = hexA(st.a, 0.36);
        ctx.lineWidth = 0.45;
        ctx.strokeRect(bx + 0.2, by + 0.2, bw - 0.4, bh - 0.4);
      }
    }

    // 密封环
    ctx.strokeStyle = 'rgba(150, 180, 190, 0.42)';
    ctx.lineWidth = Math.max(0.6, Math.min(w, h) * 0.018);
    ctx.strokeRect(x + 0.6, y + 0.6, w - 1.2, h - 1.2);

    // 虹彩衍射：只在裸片电路上叠加细密条纹
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    const ir = ctx.createLinearGradient(x, y, x + w, y + h);
    ir.addColorStop(0, 'hsla(186, 100%, 62%, 0.12)');
    ir.addColorStop(0.28, 'hsla(262, 100%, 70%, 0.1)');
    ir.addColorStop(0.52, 'hsla(320, 100%, 68%, 0.08)');
    ir.addColorStop(0.74, 'hsla(48, 100%, 64%, 0.09)');
    ir.addColorStop(1, 'hsla(150, 100%, 60%, 0.1)');
    ctx.fillStyle = ir;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    const step = Math.max(1.1, w / 64);
    for (let sx = x; sx < x + w; sx += step) {
      ctx.fillRect(sx, y, step * 0.32, h);
    }
    ctx.restore();
  }

  /* ---------------- 各封装 ---------------- */

  function drawDip(ctx, cx, cy, pw, pd, pkg, rnd) {
    const perSide = Math.max(6, Math.min(32, Math.round((pkg.pins || 40) / 2)));
    const legLen = pd * 0.17;
    const pitch = pw / (perSide + 1);
    const legW = Math.max(0.7, pitch * 0.44);

    // 引脚
    for (let i = 0; i < perSide; i++) {
      const lx = cx - pw / 2 + pitch * (i + 1) - legW / 2;
      const grad = ctx.createLinearGradient(0, cy - pd / 2 - legLen, 0, cy + pd / 2 + legLen);
      grad.addColorStop(0, '#cfd8dc');
      grad.addColorStop(0.5, '#8d989e');
      grad.addColorStop(1, '#5d686e');
      ctx.fillStyle = grad;
      ctx.fillRect(lx, cy - pd / 2 - legLen, legW, legLen);
      ctx.fillRect(lx, cy + pd / 2, legW, legLen);
    }

    // 本体
    const ceramic = pkg.lid === 'ceramic';
    const g = ctx.createLinearGradient(cx - pw / 2, cy - pd / 2, cx + pw * 0.4, cy + pd / 2);
    if (ceramic) {
      g.addColorStop(0, '#d8d5c9');
      g.addColorStop(0.45, '#bcb9ab');
      g.addColorStop(1, '#8d8a7d');
    } else {
      g.addColorStop(0, '#2a3033');
      g.addColorStop(0.5, '#161b1e');
      g.addColorStop(1, '#0c1013');
    }
    ctx.fillStyle = g;
    rr(ctx, cx - pw / 2, cy - pd / 2, pw, pd, pd * 0.08);
    ctx.fill();

    // 顶面高光与底边阴影
    ctx.strokeStyle = ceramic ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(cx - pw / 2 + pd * 0.1, cy - pd / 2 + 0.6);
    ctx.lineTo(cx + pw / 2 - pd * 0.1, cy - pd / 2 + 0.6);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.moveTo(cx - pw / 2 + pd * 0.1, cy + pd / 2 - 0.6);
    ctx.lineTo(cx + pw / 2 - pd * 0.1, cy + pd / 2 - 0.6);
    ctx.stroke();

    // 端部缺口
    ctx.fillStyle = 'rgba(4, 9, 12, 0.85)';
    ctx.beginPath();
    ctx.arc(cx - pw / 2, cy, pd * 0.16, -Math.PI / 2, Math.PI / 2);
    ctx.fill();

    // 1 脚标记
    ctx.fillStyle = ceramic ? 'rgba(60,70,60,0.55)' : 'rgba(220,235,240,0.35)';
    ctx.beginPath();
    ctx.arc(cx - pw / 2 + pd * 0.34, cy + pd * 0.26, Math.max(0.9, pd * 0.05), 0, Math.PI * 2);
    ctx.fill();

    // 丝印
    ctx.fillStyle = ceramic ? 'rgba(50,55,45,0.32)' : 'rgba(200,225,235,0.18)';
    const barW = pw * (0.16 + rnd() * 0.1);
    ctx.fillRect(cx - barW / 2, cy - pd * 0.1, barW, Math.max(0.7, pd * 0.035));
    ctx.fillRect(cx - barW * 0.32, cy + pd * 0.06, barW * 0.64, Math.max(0.6, pd * 0.028));
  }

  function drawQfp(ctx, cx, cy, pw, pd, pkg, rnd) {
    const perSide = Math.max(6, Math.min(36, Math.round((pkg.pins || 64) / 4)));
    const legLen = Math.min(pw, pd) * 0.11;
    const x0 = cx - pw / 2;
    const y0 = cy - pd / 2;

    ctx.fillStyle = '#aab4b9';
    const stepX = pw / (perSide + 1);
    const stepY = pd / (perSide + 1);
    const lw = Math.max(0.5, stepX * 0.4);
    const lh = Math.max(0.5, stepY * 0.4);

    for (let i = 0; i < perSide; i++) {
      // 上下
      ctx.fillRect(x0 + stepX * (i + 1) - lw / 2, y0 - legLen, lw, legLen);
      ctx.fillRect(x0 + stepX * (i + 1) - lw / 2, y0 + pd, lw, legLen);
      // 左右
      ctx.fillRect(x0 - legLen, y0 + stepY * (i + 1) - lh / 2, legLen, lh);
      ctx.fillRect(x0 + pw, y0 + stepY * (i + 1) - lh / 2, legLen, lh);
    }

    const g = ctx.createLinearGradient(x0, y0, x0 + pw * 0.6, y0 + pd);
    g.addColorStop(0, '#23282b');
    g.addColorStop(0.5, '#12171a');
    g.addColorStop(1, '#080c0e');
    ctx.fillStyle = g;
    rr(ctx, x0, y0, pw, pd, Math.min(pw, pd) * 0.05);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 0.6;
    ctx.stroke();

    // 模压纹理
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.beginPath();
    for (let i = 1; i < 6; i++) {
      ctx.moveTo(x0 + pw * 0.08, y0 + (pd * i) / 6);
      ctx.lineTo(x0 + pw * 0.92, y0 + (pd * i) / 6);
    }
    ctx.stroke();

    // 1 脚
    ctx.fillStyle = 'rgba(225,240,245,0.4)';
    ctx.beginPath();
    ctx.arc(x0 + Math.min(pw, pd) * 0.16, y0 + Math.min(pw, pd) * 0.16, Math.max(0.8, Math.min(pw, pd) * 0.035), 0, Math.PI * 2);
    ctx.fill();

    // 激光刻字
    ctx.fillStyle = 'rgba(210,235,245,0.16)';
    const tw = pw * (0.34 + rnd() * 0.12);
    ctx.fillRect(cx - tw / 2, cy - pd * 0.06, tw, Math.max(0.7, pd * 0.035));
    ctx.fillRect(cx - tw * 0.28, cy + pd * 0.07, tw * 0.56, Math.max(0.6, pd * 0.028));
  }

  function drawCaps(ctx, x, y, w, h, rnd) {
    const n = Math.max(5, Math.round(w / 13));
    for (let i = 0; i < n; i++) {
      const cw = Math.max(1.1, w * 0.011);
      const ch = Math.max(0.9, h * 0.016);
      const px = x + (w * (i + 0.5)) / n - cw / 2;
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(196, 168, 122, 0.72)' : 'rgba(38, 44, 48, 0.9)';
      ctx.fillRect(px, y, cw, ch);
      ctx.fillRect(px, y + h - ch, cw, ch);
    }
    for (let i = 0; i < n; i++) {
      const cw = Math.max(0.9, h * 0.016);
      const ch = Math.max(1.1, w * 0.011);
      const py = y + (h * (i + 0.5)) / n - ch / 2;
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(196, 168, 122, 0.72)' : 'rgba(38, 44, 48, 0.9)';
      ctx.fillRect(x, py, cw, ch);
      ctx.fillRect(x + w - cw, py, cw, ch);
    }
  }

  function drawCeramicPga(ctx, cx, cy, pw, pd, pkg) {
    const cut = Math.min(pw, pd) * 0.1;
    const x0 = cx - pw / 2;
    const y0 = cy - pd / 2;

    ctx.beginPath();
    ctx.moveTo(x0, y0 + cut);
    ctx.lineTo(x0 + cut, y0);
    ctx.lineTo(x0 + pw - cut, y0);
    ctx.lineTo(x0 + pw, y0 + cut);
    ctx.lineTo(x0 + pw, y0 + pd - cut);
    ctx.lineTo(x0 + pw - cut, y0 + pd);
    ctx.lineTo(x0 + cut, y0 + pd);
    ctx.lineTo(x0, y0 + pd - cut);
    ctx.closePath();
    const g = ctx.createLinearGradient(x0, y0, x0 + pw, y0 + pd);
    g.addColorStop(0, '#e2ded1');
    g.addColorStop(0.4, '#c3bfae');
    g.addColorStop(1, '#8f8c7d');
    ctx.fillStyle = g;
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // 陶瓷颗粒
    ctx.fillStyle = 'rgba(120, 115, 100, 0.16)';
    for (let i = 0; i < 26; i++) {
      ctx.fillRect(x0 + 2 + ((i * 37) % (pw - 4)), y0 + 2 + ((i * 61) % (pd - 4)), 0.7, 0.7);
    }

    // 密封环
    const inset = Math.min(pw, pd) * 0.09;
    ctx.strokeStyle = 'rgba(186, 150, 90, 0.55)';
    ctx.lineWidth = Math.max(0.7, Math.min(pw, pd) * 0.012);
    ctx.strokeRect(x0 + inset, y0 + inset, pw - inset * 2, pd - inset * 2);

    // 1 脚三角
    ctx.fillStyle = 'rgba(186, 150, 90, 0.9)';
    ctx.beginPath();
    ctx.moveTo(x0 + inset * 1.5, y0 + inset * 2.4);
    ctx.lineTo(x0 + inset * 2.4, y0 + inset * 1.5);
    ctx.lineTo(x0 + inset * 1.5, y0 + inset * 1.5);
    ctx.closePath();
    ctx.fill();

    // 刻字
    ctx.fillStyle = 'rgba(70, 72, 62, 0.35)';
    const tw = pw * 0.3;
    ctx.fillRect(cx - tw / 2, cy - pd * 0.05, tw, Math.max(0.7, pd * 0.03));
    ctx.fillRect(cx - tw * 0.24, cy + pd * 0.06, tw * 0.48, Math.max(0.6, pd * 0.024));
  }

  function metalLid(ctx, x, y, w, h, rnd) {
    const g = ctx.createLinearGradient(x, y, x + w * 0.85, y + h);
    g.addColorStop(0, '#7c8891');
    g.addColorStop(0.22, '#b6c2c9');
    g.addColorStop(0.4, '#e6eef2');
    g.addColorStop(0.58, '#a4b1b9');
    g.addColorStop(0.8, '#727e86');
    g.addColorStop(1, '#525d64');
    ctx.fillStyle = g;
    rr(ctx, x, y, w, h, Math.min(w, h) * 0.06);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 0.6;
    ctx.stroke();

    // 拉丝
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 0.4;
    ctx.beginPath();
    for (let ly = y + 1.5; ly < y + h; ly += 1.7) {
      ctx.moveTo(x + 1, ly);
      ctx.lineTo(x + w - 1, ly);
    }
    ctx.stroke();

    // 盖板边缘的凹槽
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.lineWidth = 0.5;
    rr(ctx, x + w * 0.02, y + h * 0.02, w * 0.96, h * 0.96, Math.min(w, h) * 0.045);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    rr(ctx, x + w * 0.028, y + h * 0.028, w * 0.944, h * 0.944, Math.min(w, h) * 0.04);
    ctx.stroke();

    // 高光斜带
    ctx.save();
    rr(ctx, x, y, w, h, Math.min(w, h) * 0.06);
    ctx.clip();
    const sg = ctx.createLinearGradient(x, y + h, x + w * 0.7, y);
    sg.addColorStop(0, 'rgba(255,255,255,0)');
    sg.addColorStop(0.45, 'rgba(255,255,255,0.02)');
    sg.addColorStop(0.52, 'rgba(255,255,255,0.15)');
    sg.addColorStop(0.59, 'rgba(255,255,255,0.02)');
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    // 刻线
    ctx.fillStyle = 'rgba(60, 72, 80, 0.32)';
    const tw = w * (0.26 + rnd() * 0.08);
    ctx.fillRect(x + w / 2 - tw / 2, y + h * 0.46, tw, Math.max(0.6, h * 0.022));
    ctx.fillRect(x + w / 2 - tw * 0.22, y + h * 0.54, tw * 0.44, Math.max(0.5, h * 0.018));
  }

  function drawLidded(ctx, cx, cy, pw, pd, pkg, rnd) {
    const x0 = cx - pw / 2;
    const y0 = cy - pd / 2;

    // 基板
    const g = ctx.createLinearGradient(x0, y0, x0 + pw, y0 + pd);
    g.addColorStop(0, '#14252b');
    g.addColorStop(0.5, '#0b171c');
    g.addColorStop(1, '#060e12');
    ctx.fillStyle = g;
    rr(ctx, x0, y0, pw, pd, Math.min(pw, pd) * 0.04);
    ctx.fill();

    // LGA 触点
    if (pkg.type === 'lga') {
      ctx.fillStyle = 'rgba(206, 168, 96, 0.75)';
      const n = Math.max(8, Math.round(pw / 12));
      for (let i = 0; i < n; i++) {
        const cw = Math.max(0.8, pw * 0.008);
        const px = x0 + (pw * (i + 0.5)) / n;
        ctx.fillRect(px, y0 + 0.8, cw, Math.max(1, pd * 0.014));
        ctx.fillRect(px, y0 + pd - 0.8 - Math.max(1, pd * 0.014), cw, Math.max(1, pd * 0.014));
      }
    }

    // 去耦电容
    const m = Math.min(pw, pd) * 0.06;
    drawCaps(ctx, x0 + m * 0.6, y0 + m * 0.5, pw - m * 1.2, pd - m, rnd);

    // 盖板
    const inset = Math.min(pw, pd) * (pkg.type === 'mcm' ? 0.1 : 0.07);
    metalLid(ctx, x0 + inset, y0 + inset, pw - inset * 2, pd - inset * 2, rnd);
  }

  function drawExposedDie(ctx, cx, cy, pw, pd, pkg, model, rnd) {
    const x0 = cx - pw / 2;
    const y0 = cy - pd / 2;

    const g = ctx.createLinearGradient(x0, y0, x0 + pw, y0 + pd);
    g.addColorStop(0, '#16302a');
    g.addColorStop(0.5, '#0c1d18');
    g.addColorStop(1, '#071310');
    ctx.fillStyle = g;
    rr(ctx, x0, y0, pw, pd, Math.min(pw, pd) * 0.05);
    ctx.fill();

    ctx.strokeStyle = 'rgba(120, 200, 225, 0.16)';
    ctx.lineWidth = 0.6;
    ctx.stroke();

    const dw = pw * 0.66;
    const dh = pd * 0.66;
    const dx = cx - dw / 2;
    const dy = cy - dh / 2;

    // 加强环
    ctx.fillStyle = '#98a3aa';
    const bar = Math.max(1, Math.min(pw, pd) * 0.03);
    ctx.fillRect(dx - bar, dy - bar, dw + bar * 2, bar);
    ctx.fillRect(dx - bar, dy + dh, dw + bar * 2, bar);
    ctx.fillRect(dx - bar, dy, bar, dh);
    ctx.fillRect(dx + dw, dy, bar, dh);

    drawDie(ctx, dx, dy, dw, dh, model, rnd);

    // 裸片边缘反光
    ctx.strokeStyle = 'rgba(200, 235, 245, 0.35)';
    ctx.lineWidth = 0.5;
    ctx.strokeRect(dx, dy, dw, dh);

    drawCaps(ctx, x0 + pw * 0.04, y0 + pd * 0.04, pw * 0.92, pd * 0.92, rnd);
  }

  function drawBoard(ctx, cx, cy, pw, pd, model, rnd) {
    const x0 = cx - pw / 2;
    const y0 = cy - pd / 2;

    const g = ctx.createLinearGradient(x0, y0, x0 + pw, y0 + pd);
    g.addColorStop(0, '#164033');
    g.addColorStop(0.5, '#0f2c23');
    g.addColorStop(1, '#0a1e18');
    ctx.fillStyle = g;
    rr(ctx, x0, y0, pw, pd, Math.min(pw, pd) * 0.03);
    ctx.fill();

    ctx.strokeStyle = 'rgba(190, 210, 190, 0.22)';
    ctx.lineWidth = 0.6;
    ctx.stroke();

    // 走线
    ctx.strokeStyle = 'rgba(198, 166, 96, 0.3)';
    ctx.lineWidth = 0.5;
    for (let i = 0; i < 12; i++) {
      const sy = y0 + pd * (0.1 + rnd() * 0.8);
      const ex = x0 + pw * (0.15 + rnd() * 0.7);
      ctx.beginPath();
      ctx.moveTo(x0 + 2, sy);
      ctx.lineTo(ex, sy);
      ctx.lineTo(ex + 3, sy + (rnd() < 0.5 ? -2 : 2));
      ctx.lineTo(x0 + pw - 2, sy + (rnd() < 0.5 ? -2 : 2));
      ctx.stroke();
    }

    // 金手指
    ctx.fillStyle = 'rgba(214, 178, 100, 0.85)';
    const fingers = Math.max(10, Math.round(pw / 5));
    for (let i = 0; i < fingers; i++) {
      ctx.fillRect(x0 + (pw * (i + 0.5)) / fingers, y0 + pd - Math.max(1.4, pd * 0.03), Math.max(0.8, pw * 0.012), Math.max(1.4, pd * 0.03));
    }

    // 螺钉
    const holes = [[x0 + pw * 0.08, y0 + pd * 0.08], [x0 + pw * 0.92, y0 + pd * 0.08],
      [x0 + pw * 0.08, y0 + pd * 0.92], [x0 + pw * 0.92, y0 + pd * 0.92]];
    holes.forEach((hp) => {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath();
      ctx.arc(hp[0], hp[1], Math.max(1.2, pw * 0.022), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(190, 205, 210, 0.55)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    });

    // 分立元件
    const count = 9;
    for (let i = 0; i < count; i++) {
      const kind = rnd();
      const bw = pw * (0.1 + rnd() * 0.12);
      const bh = pd * (0.06 + rnd() * 0.05);
      const bx = x0 + pw * (0.14 + rnd() * 0.66);
      const by = y0 + pd * (0.12 + rnd() * 0.62);

      if (kind < 0.45) {
        // DIP
        ctx.fillStyle = '#161b1e';
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = 'rgba(200, 210, 214, 0.75)';
        const legs = Math.max(4, Math.round(bw / 2.4));
        for (let k = 0; k < legs; k++) {
          const lx = bx + (bw * (k + 0.5)) / legs - 0.4;
          ctx.fillRect(lx, by - 1.2, 0.8, 1.2);
          ctx.fillRect(lx, by + bh, 0.8, 1.2);
        }
      } else if (kind < 0.72) {
        // 电阻
        ctx.fillStyle = '#c2a377';
        ctx.fillRect(bx, by, bw * 0.72, bh * 0.7);
        ctx.fillStyle = 'rgba(30, 34, 36, 0.85)';
        ctx.fillRect(bx, by, bw * 0.14, bh * 0.7);
        ctx.fillRect(bx + bw * 0.58, by, bw * 0.14, bh * 0.7);
      } else {
        // 电容 / 晶体管
        ctx.fillStyle = 'rgba(120, 132, 138, 0.9)';
        ctx.beginPath();
        ctx.arc(bx + bw * 0.2, by + bh * 0.35, Math.max(1, bh * 0.36), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(190, 200, 205, 0.45)';
        ctx.beginPath();
        ctx.arc(bx + bw * 0.2, by + bh * 0.35, Math.max(0.5, bh * 0.18), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /* ---------------- 主绘制 ---------------- */

  function draw(canvas, model) {
    if (!canvas || !model) return;
    const cw = Math.round(canvas.clientWidth);
    const ch = Math.round(canvas.clientHeight);
    if (!cw || !ch) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(cw * dpr);
    const H = Math.round(ch * dpr);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const pkg = model.pkg || { type: 'lga', body: [45, 37.5], lid: 'metal', pins: 0 };
    const body = pkg.body || [45, 37.5];
    const rnd = makeRng(model.seed || 1);

    stage(ctx, cw, ch, model, rnd);

    const bw = body[0];
    const bd = body[1];
    let ohx = 0;
    let ohy = 0;
    if (pkg.type === 'dip') ohx = bd * 0.17;
    else if (pkg.type === 'qfp') { ohx = bw * 0.11; ohy = bd * 0.11; }

    const s = Math.min((cw * 0.72) / (bw + ohx * 2), (ch * 0.78) / (bd + ohy * 2));
    const pw = Math.max(6, bw * s);
    const pd = Math.max(4, bd * s);
    const cx = cw * 0.5;
    const cy = ch * 0.5;

    // 投影
    ctx.save();
    if (typeof ctx.filter === 'string') ctx.filter = 'blur(' + Math.max(2.5, pd * 0.09) + 'px)';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + pd * 0.46, pw * 0.46, Math.max(2.5, pd * 0.1), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 轮廓辉光
    ctx.save();
    ctx.shadowColor = hexA(model.color, 0.4);
    ctx.shadowBlur = Math.max(6, Math.min(pw, pd) * 0.16);
    ctx.strokeStyle = hexA(model.color, 0.2);
    ctx.lineWidth = 0.8;
    rr(ctx, cx - pw / 2, cy - pd / 2, pw, pd, Math.min(pw, pd) * 0.05);
    ctx.stroke();
    ctx.restore();

    if (pkg.type === 'board') {
      drawBoard(ctx, cx, cy, pw, pd, model, rnd);
    } else if (pkg.type === 'dip') {
      drawDip(ctx, cx, cy, pw, pd, pkg, rnd);
    } else if (pkg.type === 'qfp') {
      drawQfp(ctx, cx, cy, pw, pd, pkg, rnd);
    } else if (pkg.type === 'pga' && pkg.lid === 'ceramic') {
      drawCeramicPga(ctx, cx, cy, pw, pd, pkg);
    } else if (pkg.type === 'bga' && pkg.lid === 'none') {
      drawExposedDie(ctx, cx, cy, pw, pd, pkg, model, rnd);
    } else {
      drawLidded(ctx, cx, cy, pw, pd, pkg, rnd);
    }

    // 顶光
    ctx.save();
    rr(ctx, cx - pw / 2, cy - pd / 2, pw, pd, Math.min(pw, pd) * 0.05);
    ctx.clip();
    const lg = ctx.createLinearGradient(cx - pw / 2, cy - pd / 2, cx + pw * 0.2, cy + pd * 0.7);
    lg.addColorStop(0, 'rgba(255,255,255,0.1)');
    lg.addColorStop(0.4, 'rgba(255,255,255,0.02)');
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = lg;
    ctx.fillRect(cx - pw / 2, cy - pd / 2, pw, pd);
    ctx.restore();

    // 封装标注
    const label = pkgShort(pkg);
    if (label) {
      ctx.font = '8px ' + MONO;
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = 'rgba(150, 182, 196, 0.5)';
      ctx.fillText(label, 9, ch - 8);
    }

    // 四角暗角
    const vg = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.25, cw / 2, ch / 2, Math.max(cw, ch) * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, cw, ch);
  }

  window.renderChipPreview = draw;
})();
