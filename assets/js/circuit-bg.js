/* ============================================================
   CircuitField — 程序化生成的硅片走线背景
   · 精密曼哈顿走线 + 45° 折角 + 过孔 / 焊盘阵列
   · 指针靠近时电流高亮，并沿整条网络流动
   · 指针轨迹残留辉光，点击产生向外扩散的通电脉冲
   · 致密排线在强光下产生的衍射虹彩（彩色纹路）
   ============================================================ */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;

  function segDist2(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var l2 = dx * dx + dy * dy;
    var t = l2 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    var qx = x1 + t * dx, qy = y1 + t * dy;
    return (px - qx) * (px - qx) + (py - qy) * (py - qy);
  }

  // 把直角折点替换成 45° 斜切，得到更接近真实版图的走线
  function chamfer(way, c) {
    var pts = [];
    for (var i = 0; i < way.length; i++) {
      var p = way[i];
      if (i === 0 || i === way.length - 1) {
        pts.push({ x: p.x, y: p.y });
        continue;
      }
      var prev = way[i - 1], next = way[i + 1];
      var inH = Math.abs(p.x - prev.x) >= Math.abs(p.y - prev.y);
      var outH = Math.abs(next.x - p.x) >= Math.abs(next.y - p.y);
      if (inH === outH) {
        pts.push({ x: p.x, y: p.y });
        continue;
      }
      var dInX = Math.sign(p.x - prev.x), dInY = Math.sign(p.y - prev.y);
      var dOutX = Math.sign(next.x - p.x), dOutY = Math.sign(next.y - p.y);
      var lenIn = Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
      var lenOut = Math.abs(next.x - p.x) + Math.abs(next.y - p.y);
      var cc = Math.min(c, lenIn * 0.5, lenOut * 0.5);
      if (cc < 1.5) {
        pts.push({ x: p.x, y: p.y });
        continue;
      }
      pts.push({ x: p.x - dInX * cc, y: p.y - dInY * cc });
      pts.push({ x: p.x + dOutX * cc, y: p.y + dOutY * cc });
    }
    return pts;
  }

  // 粒子头部用预渲染的径向辉光贴图代替实心圆点，叠在 lighter 混合下会自然发光
  function makeGlowSprite() {
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var g = c.getContext('2d');
    var rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(236, 255, 255, 0.92)');
    rg.addColorStop(0.22, 'rgba(150, 246, 255, 0.5)');
    rg.addColorStop(0.55, 'rgba(64, 214, 255, 0.16)');
    rg.addColorStop(1, 'rgba(40, 180, 255, 0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    return c;
  }

  // 细颗粒噪点：暗部大色块容易出现色带，铺一层极淡的噪点把过渡打散
  function makeGrainTile() {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d');
    var img = g.createImageData(128, 128);
    for (var i = 0; i < img.data.length; i += 4) {
      var v = (Math.random() * 255) | 0;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  function CircuitField(canvas, options) {
    this.canvas = canvas;
    this.glowSprite = makeGlowSprite();
    this.grain = makeGrainTile();
    this.hoverCands = [];
    this.hoverKey = '';
    this.hoverSpawn = 0;
    this.ctx = canvas.getContext('2d');
    this.opt = Object.assign({
      hoverRadius: 112,
      idle: true,
      trail: true,
      maxSegments: 18000
    }, options || {});

    this.dpr = Math.min(global.devicePixelRatio || 1, 2);
    this.w = 0;
    this.h = 0;

    this.pointer = { x: -9999, y: -9999, active: false };
    this.lastMove = 0;
    this.wasMoving = false;
    this.hoverAmt = 0;
    this.trail = [];
    this.pulses = [];
    this.particles = [];
    this.nets = [];
    this.segs = [];
    this.pads = [];
    this.vias = [];

    this.time = 0;
    this.idleIn = 1.4;
    this.throttle = false;
    this.frame = 0;
    this.paused = false;
    this.resizeTimer = 0;
    this.staticCanvas = null;

    this._bind();
    this.resize();

    this.last = performance.now();
    this._loop = this._loop.bind(this);
    this.raf = requestAnimationFrame(this._loop);
  }

  CircuitField.prototype._bind = function () {
    var self = this;

    this._onMove = function (e) {
      var p = self.pointer;
      p.x = e.clientX;
      p.y = e.clientY;
      p.active = true;
      var now = performance.now();
      self.lastMove = now;
      var last = self.trail[self.trail.length - 1];
      if (!last || Math.abs(p.x - last.x) + Math.abs(p.y - last.y) > 2.5) {
        self.trail.push({ x: p.x, y: p.y, t: now });
        if (self.trail.length > 28) self.trail.shift();
      }
    };

    this._onDown = function (e) {
      if (e.target && e.target.closest && e.target.closest('.no-pulse')) return;
      self.pulse(e.clientX, e.clientY);
    };

    this._onLeave = function () {
      self.pointer.active = false;
    };

    this._onResize = function () {
      clearTimeout(self.resizeTimer);
      self.resizeTimer = setTimeout(function () { self.resize(); }, 180);
    };

    this._onVisibility = function () {
      self.paused = document.hidden;
      if (!self.paused) {
        self.last = performance.now();
        if (!self.w || !self.h || self.w !== global.innerWidth || self.h !== global.innerHeight) {
          self.resize();
        }
      }
    };

    global.addEventListener('pointermove', this._onMove, { passive: true });
    global.addEventListener('pointerdown', this._onDown, { passive: true });
    document.addEventListener('pointerleave', this._onLeave);
    global.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', this._onVisibility);
  };

  /* ---------------- geometry generation ---------------- */

  CircuitField.prototype.resize = function () {
    var w = global.innerWidth || document.documentElement.clientWidth || 0;
    var h = global.innerHeight || document.documentElement.clientHeight || 0;

    // 视口尺寸不可用（隐藏标签页 / 布局尚未完成）时延迟重试，避免生成空背景
    if (w < 2 || h < 2) {
      var self = this;
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(function () { self.resize(); }, 250);
      return;
    }

    this.w = w;
    this.h = h;
    this.hoverKey = '';
    this.hoverCands = [];
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';

    this.staticCanvas = document.createElement('canvas');
    this.staticCanvas.width = this.canvas.width;
    this.staticCanvas.height = this.canvas.height;

    this.build();
    this.drawStatic();
  };

  CircuitField.prototype.build = function () {
    var w = this.w, h = this.h;
    var small = w < 780;
    this.cell = small ? 30 : 24;

    this.nets = [];
    this.segs = [];
    this.pads = [];
    this.vias = [];

    var haulCount = Math.max(6, Math.round((w + h) / 200));
    var busCount = Math.round((w * h) / (small ? 22000 : 11000));
    var fillCount = Math.round((w * h) / (small ? 6200 : 2800));

    for (var i = 0; i < haulCount; i++) this.addHaul();
    for (var j = 0; j < busCount; j++) this.addBus();
    for (var k = 0; k < fillCount; k++) this.addSignalNet();
  };

  // 跨越大半个视口的长走线，建立宏观骨架
  CircuitField.prototype.addHaul = function () {
    var w = this.w, h = this.h;
    var cell = this.cell * 2;
    var horiz = Math.random() < 0.5;
    var x = Math.random() * w;
    var y = Math.random() * h;
    var len = (horiz ? w : h) * (0.55 + Math.random() * 0.4);
    var n = 3 + Math.floor(Math.random() * 3);
    var step = len / n;
    var cx = x, cy = y;
    var way = [{ x: cx, y: cy }];

    for (var i = 0; i < n; i++) {
      if (horiz) cx += step; else cy += step;
      way.push({ x: cx, y: cy });
      if (i < n - 1) {
        var jog = cell * (2 + Math.floor(Math.random() * 4)) * (Math.random() < 0.5 ? 1 : -1);
        if (horiz) cy += jog; else cx += jog;
        way.push({ x: cx, y: cy });
      }
    }

    this.addNet(chamfer(way, cell * 1.4), 'haul', 0.5 + Math.random() * 0.5);
  };

  CircuitField.prototype.addBus = function () {
    var w = this.w, h = this.h;
    var cell = this.cell;
    var horiz = Math.random() < 0.5;
    var lines = 3 + Math.floor(Math.random() * 6);
    var gap = cell * (0.42 + Math.random() * 0.22);
    var len = (horiz ? w : h) * (0.18 + Math.random() * 0.5);
    var sx = horiz
      ? w * 0.02 + Math.random() * w * 0.6
      : w * 0.03 + Math.random() * w * 0.9;
    var sy = horiz
      ? h * 0.03 + Math.random() * h * 0.9
      : h * 0.02 + Math.random() * h * 0.6;

    var n = 2 + Math.floor(Math.random() * 3);
    var step = len / n;
    var cx = 0, cy = 0;
    var way = [{ x: 0, y: 0 }];

    for (var i = 0; i < n; i++) {
      if (horiz) cx += step; else cy += step;
      way.push({ x: cx, y: cy });
      if (i < n - 1) {
        var jog = cell * (1 + Math.floor(Math.random() * 3)) * (Math.random() < 0.5 ? 1 : -1);
        if (horiz) cy += jog; else cx += jog;
        way.push({ x: cx, y: cy });
      }
    }

    var base = chamfer(way, cell * 1.1);
    var copper = Math.random() < 0.09;
    // 少数总线束带虹彩色散，模拟密集金属线在强光下的衍射
    var irid = Math.random() < 0.14;
    var hue0 = Math.random() * 360;

    for (var k = 0; k < lines; k++) {
      var off = (k - (lines - 1) / 2) * gap;
      var pts = [];
      for (var p = 0; p < base.length; p++) {
        pts.push({
          x: base[p].x + sx + (horiz ? 0 : off),
          y: base[p].y + sy + (horiz ? off : 0)
        });
      }
      var net = this.addNet(pts, copper ? 'copper' : 'bus', 0.4 + Math.random() * 0.6);
      if (irid && net) net.hue = (hue0 + k * 26 + Math.random() * 18) % 360;
    }
  };

  CircuitField.prototype.addSignalNet = function () {
    var cell = this.cell;
    var x = Math.random() * this.w;
    var y = Math.random() * this.h;
    var way = [{ x: x, y: y }];
    var steps = 3 + Math.floor(Math.random() * 4);
    var horiz = Math.random() < 0.5;

    for (var i = 0; i < steps; i++) {
      var d = cell * (1 + Math.floor(Math.random() * 4));
      var dir = Math.random() < 0.5 ? 1 : -1;
      if (horiz) x += d * dir; else y += d * dir;
      way.push({ x: x, y: y });
      horiz = !horiz;
    }

    this.addNet(chamfer(way, cell * 0.8), Math.random() < 0.1 ? 'copper' : 'trace', 0.2 + Math.random() * 0.8);
  };

  CircuitField.prototype.addNet = function (pts, kind, tone) {
    if (this.segs.length > this.opt.maxSegments) return null;

    var net = { pts: pts, kind: kind, tone: tone, len: 0, segs: [], cum: [0] };
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      var dx = b.x - a.x, dy = b.y - a.y;
      var l = Math.sqrt(dx * dx + dy * dy);
      if (l < 1.5) continue;
      net.segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      net.len += l;
      net.cum.push(net.len);
    }
    if (!net.segs.length) return null;

    for (var s = 0; s < net.segs.length; s++) {
      net.segs[s].net = net;
      net.segs[s].a0 = net.cum[s];
      net.segs[s].sl = net.cum[s + 1] - net.cum[s];
      this.segs.push(net.segs[s]);
    }
    this.nets.push(net);

    // 端点焊盘
    if (Math.random() < 0.36) {
      var e = pts[pts.length - 1];
      var last = net.segs[net.segs.length - 1];
      var horiz = Math.abs(last.x2 - last.x1) >= Math.abs(last.y2 - last.y1);
      var pw = 6 + Math.random() * 6;
      var ph = 3 + Math.random() * 3;
      this.pads.push({ x: e.x, y: e.y, w: horiz ? pw : ph, h: horiz ? ph : pw });
    }

    // 折角过孔
    for (var v = 1; v < pts.length - 1; v++) {
      if (Math.random() < 0.42) {
        this.vias.push({ x: pts[v].x, y: pts[v].y, r: 1.5 + Math.random() * 1.3 });
      }
    }

    return net;
  };

  CircuitField.prototype.pointAt = function (net, dist) {
    var cum = net.cum, segs = net.segs;
    if (dist <= 0) {
      var f = segs[0];
      return { x: f.x1, y: f.y1 };
    }
    if (dist >= net.len) {
      var l = segs[segs.length - 1];
      return { x: l.x2, y: l.y2 };
    }
    for (var i = 1; i < cum.length; i++) {
      if (cum[i] >= dist) {
        var span = cum[i] - cum[i - 1] || 1;
        var t = (dist - cum[i - 1]) / span;
        var s = segs[i - 1];
        return { x: s.x1 + (s.x2 - s.x1) * t, y: s.y1 + (s.y2 - s.y1) * t };
      }
    }
    return null;
  };

  /* ---------------- static layer ---------------- */

  CircuitField.prototype.drawStatic = function () {
    var g = this.staticCanvas.getContext('2d');
    var w = this.w, h = this.h;

    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    var bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#03090f');
    bg.addColorStop(0.5, '#05141d');
    bg.addColorStop(1, '#02070b');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    var wash = g.createRadialGradient(w * 0.5, h * 0.38, 0, w * 0.5, h * 0.38, Math.max(w, h) * 0.8);
    wash.addColorStop(0, 'rgba(24, 104, 132, 0.26)');
    wash.addColorStop(0.55, 'rgba(10, 48, 62, 0.07)');
    wash.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = wash;
    g.fillRect(0, 0, w, h);

    // 微网格点
    g.fillStyle = 'rgba(120, 210, 235, 0.11)';
    for (var gy = 0; gy < h; gy += 34) {
      for (var gx = 0; gx < w; gx += 34) {
        g.fillRect(gx, gy, 1, 1);
      }
    }

    // 宏观结构块（低对比，制造层次）
    g.lineWidth = 1;
    for (var m = 0; m < 8; m++) {
      var bw = 150 + Math.random() * 300;
      var bh = 90 + Math.random() * 170;
      var bx = Math.random() * (w - bw);
      var by = Math.random() * (h - bh);
      g.strokeStyle = 'rgba(110, 215, 240, 0.07)';
      g.fillStyle = 'rgba(130, 225, 245, 0.018)';
      g.beginPath();
      g.rect(bx, by, bw, bh);
      g.fill();
      g.stroke();

      // 引脚刻线
      for (var t = 0; t < 14; t++) {
        var tx = bx + 10 + t * ((bw - 20) / 14);
        g.beginPath();
        g.moveTo(tx, by);
        g.lineTo(tx, by + 7);
        g.moveTo(tx, by + bh - 7);
        g.lineTo(tx, by + bh);
        g.stroke();
      }
      // 内部分区
      g.strokeStyle = 'rgba(110, 215, 240, 0.045)';
      g.beginPath();
      g.moveTo(bx + bw * 0.42, by);
      g.lineTo(bx + bw * 0.42, by + bh);
      g.moveTo(bx, by + bh * 0.55);
      g.lineTo(bx + bw, by + bh * 0.55);
      g.stroke();
    }

    // 衍射虹彩：致密平行排线在强光下的彩色纹路
    this.drawDiffraction(g, w, h);

    // 走线
    g.lineCap = 'butt';
    g.lineJoin = 'miter';
    for (var i = 0; i < this.nets.length; i++) {
      var net = this.nets[i];

      if (net.hue != null) {
        g.strokeStyle = 'hsla(' + net.hue.toFixed(0) + ', 100%, 60%, ' + (0.18 + net.tone * 0.12).toFixed(3) + ')';
        g.lineWidth = 1.2;
      } else if (net.kind === 'copper') {
        g.strokeStyle = 'hsla(28, 92%, 60%, ' + (0.14 + net.tone * 0.12).toFixed(3) + ')';
        g.lineWidth = 1.2;
      } else if (net.kind === 'haul') {
        g.strokeStyle = 'hsla(190, 85%, 62%, ' + (0.10 + net.tone * 0.09).toFixed(3) + ')';
        g.lineWidth = 1.3;
      } else if (net.kind === 'bus') {
        g.strokeStyle = 'hsla(190, 92%, 60%, ' + (0.15 + net.tone * 0.13).toFixed(3) + ')';
        g.lineWidth = 1.1;
      } else {
        g.strokeStyle = 'hsla(192, 90%, 62%, ' + (0.09 + net.tone * 0.10).toFixed(3) + ')';
        g.lineWidth = 0.9;
      }

      g.beginPath();
      var pts = net.pts;
      g.moveTo(pts[0].x, pts[0].y);
      for (var p = 1; p < pts.length; p++) g.lineTo(pts[p].x, pts[p].y);
      g.stroke();

      // 虹彩走线额外叠加一层色散辉光
      if (net.hue != null) {
        g.strokeStyle = 'hsla(' + net.hue.toFixed(0) + ', 100%, 62%, ' + (0.09 + net.tone * 0.06).toFixed(3) + ')';
        g.lineWidth = 3.4;
        g.stroke();
      }
    }

    // 过孔：外环 + 中心孔
    for (var v = 0; v < this.vias.length; v++) {
      var vi = this.vias[v];
      g.beginPath();
      g.arc(vi.x, vi.y, vi.r, 0, TAU);
      g.fillStyle = 'hsla(190, 95%, 70%, 0.34)';
      g.fill();
      g.beginPath();
      g.arc(vi.x, vi.y, Math.max(0.6, vi.r * 0.4), 0, TAU);
      g.fillStyle = 'rgba(6, 14, 18, 0.9)';
      g.fill();
    }

    // 焊盘
    for (var pd = 0; pd < this.pads.length; pd++) {
      var pad = this.pads[pd];
      var px = pad.x - pad.w / 2;
      var py = pad.y - pad.h / 2;
      g.fillStyle = 'hsla(190, 92%, 72%, 0.30)';
      g.fillRect(px, py, pad.w, pad.h);
      g.strokeStyle = 'hsla(190, 95%, 76%, 0.24)';
      g.lineWidth = 0.8;
      g.strokeRect(px, py, pad.w, pad.h);
      g.fillStyle = 'rgba(10, 20, 24, 0.55)';
      g.fillRect(px + pad.w * 0.32, py + pad.h * 0.32, pad.w * 0.36, pad.h * 0.36);
    }

    // 噪点：让大面积暗部有细微质感，避免渐变出现横向色带
    var grainPat = g.createPattern(this.grain, 'repeat');
    if (grainPat) {
      g.save();
      g.globalCompositeOperation = 'overlay';
      g.globalAlpha = 0.055;
      g.fillStyle = grainPat;
      g.fillRect(0, 0, w, h);
      g.restore();
    }

    // 边缘压暗
    var vig = g.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.32, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(0.75, 'rgba(3, 7, 10, 0.34)');
    vig.addColorStop(1, 'rgba(2, 5, 8, 0.8)');
    g.fillStyle = vig;
    g.fillRect(0, 0, w, h);
  };

  // 两组交叉的彩色光栅，模拟密集金属线产生的衍射条纹
  CircuitField.prototype.drawDiffraction = function (g, w, h) {
    var diag = Math.sqrt(w * w + h * h);

    g.save();
    g.globalCompositeOperation = 'lighter';

    var angles = [-0.36, 1.16];
    for (var a = 0; a < angles.length; a++) {
      g.save();
      g.translate(w * 0.5, h * 0.42);
      g.rotate(angles[a]);
      var spacing = a === 0 ? 6 : 9;
      for (var i = -diag / 2; i < diag / 2; i += spacing) {
        var t = (i + diag / 2) / diag;
        var hue = (185 + Math.sin(t * Math.PI * 2.2) * 105 + a * 40) % 360;
        g.strokeStyle = 'hsla(' + hue.toFixed(0) + ', 100%, 62%, 0.032)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(i, -diag / 2);
        g.lineTo(i, diag / 2);
        g.stroke();
      }
      g.restore();
    }

    // 宽幅彩虹带
    var band = g.createLinearGradient(0, h, w, 0);
    var stops = 8;
    for (var s = 0; s <= stops; s++) {
      var k = s / stops;
      var hh = (190 + k * 250) % 360;
      band.addColorStop(k, 'hsla(' + hh.toFixed(0) + ', 100%, 60%, 0.028)');
    }
    g.fillStyle = band;
    g.fillRect(0, 0, w, h);

    g.restore();
  };

  /* ---------------- interaction ---------------- */

  CircuitField.prototype.pulse = function (x, y) {
    this.pulses.push({ x: x, y: y, age: 0 });
    if (this.pulses.length > 4) this.pulses.shift();

    var cands = [];
    var R = 150;
    for (var i = 0; i < this.nets.length; i++) {
      var net = this.nets[i];
      var best = Infinity, bestAlong = 0, acc = 0;
      for (var s = 0; s < net.segs.length; s++) {
        var sg = net.segs[s];
        var d2 = segDist2(x, y, sg.x1, sg.y1, sg.x2, sg.y2);
        var segLen = Math.sqrt((sg.x2 - sg.x1) * (sg.x2 - sg.x1) + (sg.y2 - sg.y1) * (sg.y2 - sg.y1));
        if (d2 < best) {
          best = d2;
          var dx = sg.x2 - sg.x1, dy = sg.y2 - sg.y1;
          var l2 = dx * dx + dy * dy;
          var t = l2 ? ((x - sg.x1) * dx + (y - sg.y1) * dy) / l2 : 0;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          bestAlong = acc + segLen * t;
        }
        acc += segLen;
      }
      if (best < R * R) cands.push({ net: net, d: bestAlong });
    }

    // 打散后取若干条，形成向四周通电的感觉
    for (var k = cands.length - 1; k > 0; k--) {
      var j = (Math.random() * (k + 1)) | 0;
      var tmp = cands[k]; cands[k] = cands[j]; cands[j] = tmp;
    }
    var count = Math.min(cands.length, 10);
    for (var c = 0; c < count; c++) {
      this.particles.push({
        net: cands[c].net,
        d: cands[c].d,
        dir: Math.random() < 0.5 ? 1 : -1,
        speed: 240 + Math.random() * 300,
        age: 0,
        life: 0.8 + Math.random() * 0.8
      });
    }
  };

  // 指针停下的一刻：把残留电荷交给粒子，让它沿网络向两端慢慢流走
  CircuitField.prototype.shed = function () {
    var px = this.pointer.x, py = this.pointer.y;
    if (px < -1000) return;

    // 轻微抖动也会触发停止，加一个冷却避免反复堆叠电荷
    var t = performance.now();
    if (t - (this.shedAt || 0) < 240) return;
    this.shedAt = t;

    var R = this.opt.hoverRadius * 0.8;
    var R2 = R * R;
    var cands = [];

    for (var i = 0; i < this.nets.length; i++) {
      var net = this.nets[i];
      if (net.len < 50) continue;
      var best = Infinity, bestAlong = 0, acc = 0;
      for (var s = 0; s < net.segs.length; s++) {
        var sg = net.segs[s];
        var d2 = segDist2(px, py, sg.x1, sg.y1, sg.x2, sg.y2);
        if (d2 < best) {
          best = d2;
          var dx = sg.x2 - sg.x1, dy = sg.y2 - sg.y1;
          var l2 = dx * dx + dy * dy;
          var t = l2 ? ((px - sg.x1) * dx + (py - sg.y1) * dy) / l2 : 0;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          bestAlong = acc + Math.sqrt(l2) * t;
        }
        acc += Math.sqrt((sg.x2 - sg.x1) * (sg.x2 - sg.x1) + (sg.y2 - sg.y1) * (sg.y2 - sg.y1));
      }
      if (best < R2) cands.push({ net: net, d: bestAlong, dist: Math.sqrt(best) });
    }

    cands.sort(function (a, b) { return a.dist - b.dist; });

    var count = Math.min(cands.length, 6);
    for (var c = 0; c < count; c++) {
      var cand = cands[c];
      // 越靠近指针的节点带出的电荷越亮、走得越远
      var strength = 1 - cand.dist / R;
      for (var dir = -1; dir <= 1; dir += 2) {
        // 端点附近只朝还有余量的那一侧放电
        if (dir < 0 && cand.d < 18) continue;
        if (dir > 0 && cand.net.len - cand.d < 18) continue;
        this.particles.push({
          net: cand.net,
          d: cand.d,
          dir: dir,
          speed: 55 + Math.random() * 65 + strength * 40,
          age: 0,
          life: 1.5 + strength * 0.9 + Math.random() * 0.6,
          shed: true
        });
      }
    }

    while (this.particles.length > 90) this.particles.shift();
  };

  CircuitField.prototype.setThrottle = function (on) {
    this.throttle = !!on;
  };

  /* ---------------- update ---------------- */

  CircuitField.prototype.update = function (dt) {
    this.time += dt;
    this.frame++;

    var now = performance.now();

    // 指针移动时通电；一旦停下，把电荷交给沿网络扩散的粒子，再缓慢熄灭
    var moving = this.pointer.active && now - this.lastMove < 150;
    if (this.wasMoving && !moving) this.shed();
    this.wasMoving = moving;
    var target = moving ? 1 : 0;
    var rate = target > this.hoverAmt ? 9 : 4.2;
    this.hoverAmt += (target - this.hoverAmt) * Math.min(1, dt * rate);

    if (this.trail.length && now - this.trail[0].t > 700) {
      this.trail = this.trail.filter(function (p) { return now - p.t < 700; });
    }

    for (var i = 0; i < this.pulses.length; i++) this.pulses[i].age += dt;
    if (this.pulses.length) {
      this.pulses = this.pulses.filter(function (p) { return p.age < 1.55; });
    }

    for (var j = 0; j < this.particles.length; j++) {
      var p = this.particles[j];
      p.d += p.speed * dt * p.dir;
      p.age += dt;
    }
    if (this.particles.length) {
      this.particles = this.particles.filter(function (p) {
        return p.age < p.life && p.d > 0 && p.d < p.net.len;
      });
    }

    if (this.opt.idle) {
      this.idleIn -= dt;
      if (this.idleIn <= 0 && this.nets.length) {
        this.idleIn = 0.6 + Math.random() * 1.5;
        var net = this.nets[(Math.random() * this.nets.length) | 0];
        this.particles.push({
          net: net,
          d: Math.random() * net.len,
          dir: Math.random() < 0.5 ? 1 : -1,
          speed: 110 + Math.random() * 160,
          age: 0,
          life: 1.4 + Math.random()
        });
      }
    }

    // 悬停时从指针所在的那段走线上持续送出电荷，像电路被光标激活后自己在跑信号
    if (this.hoverAmt > 0.3 && this.hoverCands.length && this.particles.length < 80) {
      this.hoverSpawn -= dt;
      if (this.hoverSpawn <= 0) {
        this.hoverSpawn = 0.16 + Math.random() * 0.2;
        var hc = this.hoverCands[(Math.random() * Math.min(3, this.hoverCands.length)) | 0];
        var hDir = Math.random() < 0.5 ? 1 : -1;
        // 靠近端点时改朝另一侧，避免粒子一出生就出界
        if (hDir < 0 && hc.along < 26) hDir = 1;
        if (hDir > 0 && hc.net.len - hc.along < 26) hDir = -1;
        if (hc.net.len > 52) {
          this.particles.push({
            net: hc.net,
            d: hc.along,
            dir: hDir,
            speed: 80 + Math.random() * 90,
            age: 0,
            life: 1.0 + Math.random() * 0.6,
            shed: true
          });
        }
      }
    }
  };

  /* ---------------- render ---------------- */

  // 缓慢旋转的虹彩光带，让致密排线呈现薄膜般的彩色反光
  CircuitField.prototype.drawSheen = function (g) {
    var w = this.w, h = this.h;
    var t = this.time * 0.05;
    var ang = -0.5 + Math.sin(t * 0.6) * 0.22;
    var cx = w * 0.5 + Math.cos(t * 0.7) * w * 0.18;
    var cy = h * 0.42 + Math.sin(t * 0.9) * h * 0.14;
    var rad = Math.max(w, h) * 0.75;

    g.save();
    g.globalCompositeOperation = 'lighter';
    g.translate(cx, cy);
    g.rotate(ang);

    var grad = g.createLinearGradient(-rad, 0, rad, 0);
    var stops = 7;
    for (var i = 0; i <= stops; i++) {
      var k = i / stops;
      var hue = (185 + k * 260 + Math.sin(t * 2 + k * 3) * 14) % 360;
      var a = Math.sin(k * Math.PI) * 0.062;
      grad.addColorStop(k, 'hsla(' + hue.toFixed(0) + ', 100%, 62%, ' + a.toFixed(4) + ')');
    }
    g.fillStyle = grad;
    g.fillRect(-rad, -rad, rad * 2, rad * 2);
    g.restore();
  };

  // 找出指针附近的走线网络，记录沿线距离，供高亮窗口与悬停粒子共用
  CircuitField.prototype.findHoverCands = function (px, py, R) {
    var R2 = R * R;
    var cands = [];

    for (var ni = 0; ni < this.nets.length; ni++) {
      var net = this.nets[ni];
      var best = Infinity;
      var along = 0;
      for (var si = 0; si < net.segs.length; si++) {
        var sg = net.segs[si];
        var sd2 = segDist2(px, py, sg.x1, sg.y1, sg.x2, sg.y2);
        if (sd2 < best) {
          best = sd2;
          var ex = sg.x2 - sg.x1, ey = sg.y2 - sg.y1;
          var l2 = ex * ex + ey * ey;
          var tt = l2 ? ((px - sg.x1) * ex + (py - sg.y1) * ey) / l2 : 0;
          if (tt < 0) tt = 0; else if (tt > 1) tt = 1;
          along = net.cum[si] + Math.sqrt(l2) * tt;
        }
      }
      if (best < R2) cands.push({ net: net, dist: Math.sqrt(best), along: along });
    }

    cands.sort(function (a, b) { return a.dist - b.dist; });
    return cands;
  };

  CircuitField.prototype.render = function () {
    // 视口尚未就绪时 staticCanvas 还不存在，跳过绘制，等 resize 完成后恢复
    if (!this.staticCanvas) return;

    var g = this.ctx;
    var w = this.w, h = this.h;
    var now = performance.now();

    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, w, h);
    g.drawImage(this.staticCanvas, 0, 0, w, h);

    g.globalCompositeOperation = 'lighter';

    this.drawSheen(g);

    g.lineCap = 'round';
    g.lineJoin = 'round';

    var px = this.pointer.x;
    var py = this.pointer.y;
    var hover = this.hoverAmt;

    /* --- 悬停高亮：沿电路网络点亮指针附近的一段走线 ---
       亮度按“沿线距离”衰减而不是直线距离，形状顺着线路分支展开，
       不会再围成一个圆形光斑。 */
    if (hover > 0.01 && px > -1000) {
      var R = this.opt.hoverRadius;
      // 候选网络只在指针移动超过 3px 时重算；指针停住后的余晖阶段直接复用上一帧结果
      var hKey = ((px / 3) | 0) + ',' + ((py / 3) | 0);
      if (hKey !== this.hoverKey) {
        this.hoverKey = hKey;
        this.hoverCands = this.findHoverCands(px, py, R);
      }
      var cands = this.hoverCands;
      var cnt = Math.min(cands.length, 7);

      for (var ci = 0; ci < cnt; ci++) {
        var cd = cands[ci];
        var net2 = cd.net;
        var near = 1 - cd.dist / R;
        var ext = 40 + near * 110;
        var base = 0.22 + near * near * 0.86;
        var ws = cd.along - ext;
        var we = cd.along + ext;

        for (var s2 = 0; s2 < net2.segs.length; s2++) {
          var seg = net2.segs[s2];
          var a0 = net2.cum[s2];
          var segLen = net2.cum[s2 + 1] - a0;
          if (segLen <= 0.0001) continue;

          // 把线段裁到窗口内，长总线也只亮靠近指针的一截
          var u0 = (ws - a0) / segLen;
          var u1 = (we - a0) / segLen;
          if (u1 <= 0 || u0 >= 1) continue;
          if (u0 < 0) u0 = 0;
          if (u1 > 1) u1 = 1;

          var arcMid = a0 + segLen * ((u0 + u1) * 0.5);
          var kk = 1 - Math.abs(arcMid - cd.along) / ext;
          kk = kk * kk;
          var al = base * kk;
          if (al < 0.02) continue;

          var x0 = seg.x1 + (seg.x2 - seg.x1) * u0;
          var y0 = seg.y1 + (seg.y2 - seg.y1) * u0;
          var x1 = seg.x1 + (seg.x2 - seg.x1) * u1;
          var y1 = seg.y1 + (seg.y2 - seg.y1) * u1;

          g.beginPath();
          g.moveTo(x0, y0);
          g.lineTo(x1, y1);
          // 外圈柔光 → 中层亮线 → 内芯高光，叠出电流通过的灼亮感
          g.strokeStyle = 'rgba(70, 225, 255, ' + (al * 0.18 * hover).toFixed(3) + ')';
          g.lineWidth = 9;
          g.stroke();
          g.strokeStyle = 'rgba(96, 240, 255, ' + (al * 0.52 * hover).toFixed(3) + ')';
          g.lineWidth = 5;
          g.stroke();
          g.strokeStyle = 'rgba(214, 255, 255, ' + (al * 0.98 * hover).toFixed(3) + ')';
          g.lineWidth = 1.7;
          g.stroke();
        }

        // 短网络再补一道流动虚线，读起来像信号正在通过
        if (net2.len < 520) {
          g.beginPath();
          var npts = net2.pts;
          g.moveTo(npts[0].x, npts[0].y);
          for (var kp = 1; kp < npts.length; kp++) g.lineTo(npts[kp].x, npts[kp].y);
          g.setLineDash([9, 180]);
          g.lineDashOffset = -this.time * 190;
          g.strokeStyle = 'rgba(210, 255, 255, ' + (0.36 * base * hover).toFixed(3) + ')';
          g.lineWidth = 1.5;
          g.stroke();
          g.setLineDash([]);
        }
      }
    }

    /* --- 指针轨迹 --- */
    if (this.opt.trail && this.trail.length > 1) {
      for (var t = 1; t < this.trail.length; t++) {
        var a1 = this.trail[t - 1], b1 = this.trail[t];
        var age = 1 - (now - b1.t) / 700;
        if (age <= 0) continue;
        var k2 = t / this.trail.length;
        var alpha = age * k2 * 0.5;
        g.beginPath();
        g.moveTo(a1.x, a1.y);
        g.lineTo(b1.x, b1.y);
        g.strokeStyle = 'rgba(84, 232, 255, ' + (alpha * 0.62).toFixed(3) + ')';
        g.lineWidth = 6 + k2 * 3;
        g.stroke();
        g.strokeStyle = 'rgba(220, 255, 255, ' + (alpha * 1.0).toFixed(3) + ')';
        g.lineWidth = 1.5 + k2 * 1.5;
        g.stroke();
      }
    }

    /* --- 点击脉冲 --- */
    for (var pI = 0; pI < this.pulses.length; pI++) {
      var pulse = this.pulses[pI];
      var r = pulse.age * 950;
      var fade = 1 - pulse.age / 1.55;
      var band = 120;

      for (var sI = 0; sI < this.segs.length; sI++) {
        var sg = this.segs[sI];
        var dd = Math.sqrt(segDist2(pulse.x, pulse.y, sg.x1, sg.y1, sg.x2, sg.y2));
        if (dd > r || r - dd > band) continue;
        var aa = (1 - (r - dd) / band) * fade;
        if (aa < 0.03) continue;
        g.beginPath();
        g.moveTo(sg.x1, sg.y1);
        g.lineTo(sg.x2, sg.y2);
        g.strokeStyle = 'rgba(110, 240, 255, ' + (aa * 0.32).toFixed(3) + ')';
        g.lineWidth = 6;
        g.stroke();
        g.strokeStyle = 'rgba(160, 252, 255, ' + (aa * 0.95).toFixed(3) + ')';
        g.lineWidth = 2.2;
        g.stroke();

        // 冲击波前沿顺带甩出几粒电荷，扩散不止是一条亮线
        if (sg.net && sg.sl > 6 && this.particles.length < 72 && Math.random() < 0.02) {
          this.particles.push({
            net: sg.net,
            d: sg.a0 + sg.sl * Math.random(),
            dir: Math.random() < 0.5 ? 1 : -1,
            speed: 120 + Math.random() * 160,
            age: 0,
            life: 0.55 + Math.random() * 0.5,
            shed: true
          });
        }
      }

    }

    /* --- 电流粒子 --- */
    for (var q = 0; q < this.particles.length; q++) {
      var pa = this.particles[q];
      var head = this.pointAt(pa.net, pa.d);
      if (!head) continue;
      var ramp = pa.shed ? 2.4 : 6;
      var life = Math.min(1, pa.age * ramp) * Math.max(0, 1 - pa.age / pa.life);
      if (life <= 0) continue;
      var dim = pa.shed ? 0.55 : 1;
      var tail = this.pointAt(pa.net, pa.d - pa.dir * (pa.shed ? 46 : 30));

      if (tail) {
        var grad = g.createLinearGradient(tail.x, tail.y, head.x, head.y);
        grad.addColorStop(0, 'rgba(84, 232, 255, 0)');
        grad.addColorStop(1, 'rgba(205, 255, 255, ' + (life * 1.0 * dim).toFixed(3) + ')');
        g.strokeStyle = grad;
        g.lineWidth = pa.shed ? 1.9 : 2.4;
        g.beginPath();
        g.moveTo(tail.x, tail.y);
        g.lineTo(head.x, head.y);
        g.stroke();
      }

      // 头部改用柔光贴图：中心白热、外圈青蓝，lighter 叠加下自然泛光
      var gr = pa.shed ? 10 : 14;
      g.globalAlpha = Math.min(1, life * 0.55 * dim);
      g.drawImage(this.glowSprite, head.x - gr, head.y - gr, gr * 2, gr * 2);
      g.globalAlpha = 1;

      g.fillStyle = 'rgba(238, 255, 255, ' + (life * 1.0 * dim).toFixed(3) + ')';
      g.beginPath();
      g.arc(head.x, head.y, pa.shed ? 1.8 : 2.4, 0, TAU);
      g.fill();
    }

    g.globalCompositeOperation = 'source-over';
  };

  /* ---------------- loop ---------------- */

  CircuitField.prototype._loop = function (now) {
    this.raf = requestAnimationFrame(this._loop);
    if (this.paused) return;

    var dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;

    if (this.throttle && (this.frame & 1)) {
      this.frame++;
      return;
    }

    this.update(dt);
    this.render();
  };

  CircuitField.prototype.destroy = function () {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.retryTimer);
    clearTimeout(this.resizeTimer);
    global.removeEventListener('pointermove', this._onMove);
    global.removeEventListener('pointerdown', this._onDown);
    document.removeEventListener('pointerleave', this._onLeave);
    global.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVisibility);
  };

  global.CircuitField = CircuitField;

})(window);
