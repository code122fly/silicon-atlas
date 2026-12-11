/* ============================================================
   archive.js — 芯片族谱：筛选、检索、档案弹层、数据通路示意
   ============================================================ */
(function () {
  'use strict';

  const DATA = window.CHIP_ARCHIVE || [];
  const $ = (s, r = document) => r.querySelector(s);

  const CATS = [
    { id: 'all', label: '全部' },
    { id: 'pioneer', label: '早期计算' },
    { id: 'mainframe', label: '大型机' },
    { id: 'mcu8', label: '8 位与 MCU' },
    { id: 'mcu16', label: '16 位 MCU' },
    { id: 'cisc', label: 'CISC' },
    { id: 'risc', label: 'RISC' },
    { id: 'vliw', label: 'DSP · VLIW' },
    { id: 'soc', label: '现代 SoC' }
  ];

  const CAT_LABEL = {};
  CATS.forEach((c) => { CAT_LABEL[c.id] = c.label; });

  /* ---------------- 数据通路示意模板 ---------------- */

  const DIAGRAMS = {
    accumulator: {
      blocks: [
        [3, 5, 20, 17, '控制与时序', '译码 PLA'],
        [25, 5, 16, 17, '指令寄存器', 'IR'],
        [43, 5, 18, 17, '算术逻辑', 'ALU'],
        [63, 5, 15, 17, '累加器', 'ACC'],
        [80, 5, 17, 17, '寄存器组', '通用'],
        [3, 36, 22, 12, '定时与中断', '计数器'],
        [27, 36, 22, 12, '并行接口', 'I/O 端口'],
        [51, 36, 22, 12, '串行接口', '移位器'],
        [75, 36, 22, 12, '地址锁存', '总线接口'],
        [3, 52, 45, 8, '时钟发生与复位', ''],
        [50, 52, 47, 8, '外部存储器接口 · 64 KB', '']
      ],
      bus: [25, 7, '片内数据总线 8-bit · 地址总线 16-bit']
    },
    mcu: {
      blocks: [
        [3, 5, 26, 26, 'CPU 核', 'ALU + 寄存器'],
        [31, 5, 32, 26, '程序存储器', 'Flash / ROM'],
        [65, 5, 32, 26, '数据存储器', 'SRAM'],
        [3, 46, 20, 13, '定时器', 'PWM'],
        [25, 46, 20, 13, '串行口', 'UART / SPI'],
        [47, 46, 20, 13, 'ADC', '采样'],
        [69, 46, 28, 13, 'GPIO 与中断', '端口']
      ],
      bus: [35, 7, '系统总线 / 外设总线']
    },
    cisc: {
      blocks: [
        [3, 5, 23, 13, '指令预取', 'Prefetch'],
        [28, 5, 23, 13, '译码器', 'Decode'],
        [53, 5, 21, 13, '微码 ROM', 'Microcode'],
        [76, 5, 21, 13, '微码定序', 'Sequencer'],
        [3, 22, 22, 14, '寄存器堆', 'GPR'],
        [27, 22, 22, 14, '执行单元', 'ALU'],
        [51, 22, 21, 14, '分段单元', 'Segment'],
        [74, 22, 23, 14, '分页单元', 'MMU · TLB'],
        [3, 51, 28, 9, 'L1 指令缓存', ''],
        [33, 51, 28, 9, 'L1 数据缓存', ''],
        [63, 51, 34, 9, '总线接口 · 一致性', '']
      ],
      bus: [40, 7, '内部总线 / 微码总线']
    },
    risc: {
      blocks: [
        [3, 5, 17, 13, 'IF 取指', ''],
        [22, 5, 17, 13, 'ID 译码', ''],
        [41, 5, 17, 13, 'EX 执行', ''],
        [60, 5, 17, 13, 'MEM 访存', ''],
        [79, 5, 18, 13, 'WB 写回', ''],
        [3, 22, 24, 13, '寄存器堆', '32 个'],
        [29, 22, 22, 13, '控制单元', '冒险检测'],
        [53, 22, 22, 13, '分支单元', '预测 / 延迟槽'],
        [77, 22, 20, 13, '乘除单元', ''],
        [3, 50, 30, 10, 'I-Cache', '取指'],
        [35, 50, 30, 10, 'D-Cache', '数据'],
        [67, 50, 30, 10, 'MMU / 总线接口', '']
      ],
      bus: [39, 7, '32 / 64 位数据通路'],
      arrows: [[20.4, 11.5, 21.6, 11.5], [39.4, 11.5, 40.6, 11.5], [58.4, 11.5, 59.6, 11.5], [77.4, 11.5, 78.6, 11.5]]
    },
    superscalar: {
      blocks: [
        [3, 4, 38, 11, '取指 · 分支预测', ''],
        [43, 4, 24, 11, '译码', 'µop 生成'],
        [69, 4, 28, 11, 'µop 缓存', '循环流'],
        [3, 19, 30, 12, '调度器', '发射队列'],
        [35, 19, 32, 12, '执行端口阵列', 'ALU · AGU · FP'],
        [69, 19, 28, 12, 'ROB', '重排序缓冲'],
        [3, 35, 22, 10, 'L1I', ''],
        [27, 35, 22, 10, 'L1D', ''],
        [51, 35, 24, 10, 'L2 slice', ''],
        [77, 35, 20, 10, '环形总线', ''],
        [3, 49, 30, 10, '内存控制器', ''],
        [35, 49, 30, 10, '片间互连', ''],
        [67, 49, 30, 10, 'I/O 与显示', '']
      ]
    },
    stack: {
      blocks: [
        [3, 5, 22, 14, '指令预取', ''],
        [27, 5, 22, 14, '译码', ''],
        [51, 5, 20, 14, 'ALU', ''],
        [73, 5, 24, 14, '栈顶寄存器', 'TOS'],
        [3, 23, 28, 17, '数据栈', '操作数'],
        [33, 23, 26, 17, '返回栈', '调用链'],
        [61, 23, 36, 17, '描述符与标签', ''],
        [3, 54, 45, 6, 'I/O 通道', ''],
        [50, 54, 47, 6, '主存接口', '']
      ],
      bus: [44, 7, '主存总线 / 段式寻址']
    },
    mainframe: {
      blocks: [
        [3, 5, 20, 15, 'CPU 0', ''],
        [25, 5, 20, 15, 'CPU 1', ''],
        [47, 5, 21, 15, '系统控制', ''],
        [70, 5, 27, 15, '缓存', 'L2'],
        [3, 24, 30, 12, '主存控制器', ''],
        [35, 24, 30, 12, '通道子系统', ''],
        [67, 24, 30, 12, '向量 / 加密', ''],
        [3, 50, 45, 10, '存储控制器', ''],
        [50, 50, 47, 10, 'I/O 通道处理器', '']
      ],
      bus: [40, 7, '存储总线 / 通道总线']
    },
    dsp: {
      blocks: [
        [3, 5, 26, 17, '程序存储器', ''],
        [31, 5, 21, 17, '数据存储器 X', ''],
        [54, 5, 21, 17, '数据存储器 Y', ''],
        [77, 5, 20, 17, '地址生成', 'AGU'],
        [3, 26, 26, 12, '取指 / 译码', ''],
        [31, 26, 30, 12, 'MAC 阵列', '乘加'],
        [63, 26, 34, 12, '扩展精度累加器', '40–56 位'],
        [3, 52, 28, 8, '串行音频口', ''],
        [33, 52, 28, 8, '主机接口', ''],
        [63, 52, 34, 8, 'DMA / 循环缓冲', '']
      ],
      bus: [42, 7, '双哈佛数据通路']
    },
    vliw: {
      blocks: [
        [3, 5, 24, 12, '取指', ''],
        [29, 5, 26, 12, '宽指令分发', ''],
        [57, 5, 40, 12, '大寄存器堆', ''],
        [3, 21, 20, 14, '整数 ALU', ''],
        [25, 21, 20, 14, '浮点单元', ''],
        [47, 21, 20, 14, '乘法 / 累加', ''],
        [69, 21, 28, 14, '地址 / 访存', ''],
        [3, 50, 30, 10, '数据缓存', ''],
        [35, 50, 30, 10, '指令缓存', ''],
        [67, 50, 30, 10, 'DMA / 图形接口', '']
      ],
      bus: [39, 7, '长指令字 / 多执行通道']
    },
    softcore: {
      blocks: [
        [3, 5, 20, 13, '取指', ''],
        [25, 5, 20, 13, '译码', ''],
        [47, 5, 20, 13, '执行', ''],
        [69, 5, 28, 13, '可选 FPU / DSP', ''],
        [3, 22, 26, 13, '寄存器堆', ''],
        [31, 22, 66, 13, '片上总线', 'AXI / Wishbone'],
        [3, 39, 22, 11, '定时器', ''],
        [27, 39, 22, 11, '中断控制', ''],
        [51, 39, 22, 11, '调试接口', 'JTAG'],
        [75, 39, 22, 11, '外设', ''],
        [3, 53, 44, 7, '指令 / 数据 BRAM', ''],
        [49, 53, 48, 7, 'GPIO 与外设总线', '']
      ]
    },
    epic: {
      blocks: [
        [3, 5, 30, 13, '指令束缓冲', 'Bundle'],
        [35, 5, 24, 13, '模板译码', ''],
        [61, 5, 36, 13, '分支与推测', ''],
        [3, 22, 22, 14, '整数执行', ''],
        [27, 22, 22, 14, '浮点执行', ''],
        [51, 22, 22, 14, '访存执行', ''],
        [75, 22, 22, 14, '寄存器堆', '128 个'],
        [3, 51, 30, 9, 'L1I', ''],
        [35, 51, 30, 9, 'L1D', ''],
        [67, 51, 30, 9, '总线 / 内存', '']
      ],
      bus: [40, 7, '128 位指令束 / 数据通路']
    },
    soc: {
      blocks: [
        [3, 5, 30, 10, 'CPU 集群', 'P 核 / E 核'],
        [35, 5, 20, 10, '系统缓存', 'L2 / SLC'],
        [57, 5, 40, 10, 'GPU 阵列', '多核统一内存'],
        [3, 18, 26, 10, 'NPU', '矩阵引擎'],
        [31, 18, 24, 10, 'ISP', '图像流水'],
        [57, 18, 18, 10, '媒体引擎', '编解码'],
        [77, 18, 20, 10, '显示控制', ''],
        [3, 40, 24, 9, '内存控制器', 'LPDDR / DDR'],
        [29, 40, 24, 9, '片上互连', 'NoC / 环形'],
        [55, 40, 20, 9, '安全岛', ''],
        [77, 40, 20, 9, '电源管理', ''],
        [3, 52, 30, 8, '内存 PHY', ''],
        [35, 52, 30, 8, 'I/O 与 SerDes', ''],
        [67, 52, 30, 8, '封装接口', '']
      ],
      bus: [31, 6, '片上网络 / 系统总线 · 统一地址空间']
    }
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
  ));

  function diagramSVG(item) {
    const t = DIAGRAMS[item.arch] || DIAGRAMS.risc;
    const labels = item.labels || {};
    const out = [];

    out.push('<svg viewBox="0 0 100 64" role="img" aria-label="' + esc(item.name) + ' 数据通路示意">');
    out.push('<defs><pattern id="adGrid" width="4" height="4" patternUnits="userSpaceOnUse">' +
      '<path d="M4 0H0V4" fill="none" stroke="rgba(120,200,225,0.07)" stroke-width="0.18"/></pattern></defs>');
    out.push('<rect class="ad-die" x="1.5" y="1.5" width="97" height="61" rx="2.4"/>');
    out.push('<rect x="1.5" y="1.5" width="97" height="61" rx="2.4" fill="url(#adGrid)" stroke="none"/>');
    out.push('<rect class="ad-seal" x="3" y="3" width="94" height="58" rx="1.8"/>');

    const bus = t.bus;

    if (bus) {
      const above = t.blocks.filter((b) => b[1] + b[3] <= bus[0]);
      const below = t.blocks.filter((b) => b[1] >= bus[0] + bus[1]);
      const edgeAbove = above.length ? Math.max.apply(null, above.map((b) => b[1] + b[3])) : null;
      const edgeBelow = below.length ? Math.min.apply(null, below.map((b) => b[1])) : null;
      out.push('<g class="ad-conn">');
      above.forEach((b) => {
        if (Math.abs(b[1] + b[3] - edgeAbove) > 0.01) return;
        const cx = b[0] + b[2] / 2;
        out.push('<line x1="' + cx + '" y1="' + (b[1] + b[3]) + '" x2="' + cx + '" y2="' + bus[0] + '"/>');
      });
      below.forEach((b) => {
        if (Math.abs(b[1] - edgeBelow) > 0.01) return;
        const cx = b[0] + b[2] / 2;
        out.push('<line x1="' + cx + '" y1="' + (bus[0] + bus[1]) + '" x2="' + cx + '" y2="' + b[1] + '"/>');
      });
      out.push('</g>');
    }

    t.blocks.forEach((b) => {
      const title = labels[b[4]] || b[4];
      const sub = labels[b[5]] || b[5];
      const cx = b[0] + b[2] / 2;
      const cy = b[1] + b[3] / 2;
      out.push('<g class="ad-b">');
      out.push('<rect x="' + b[0] + '" y="' + b[1] + '" width="' + b[2] + '" height="' + b[3] + '" rx="1.1"/>');
      if (sub) {
        out.push('<text class="ad-t" x="' + cx + '" y="' + (cy - 0.2) + '">' + esc(title) + '</text>');
        out.push('<text class="ad-s" x="' + cx + '" y="' + (cy + 2.6) + '">' + esc(sub) + '</text>');
      } else {
        out.push('<text class="ad-t" x="' + cx + '" y="' + (cy + 0.75) + '">' + esc(title) + '</text>');
      }
      out.push('</g>');
    });

    if (bus) {
      out.push('<g class="ad-bus">');
      out.push('<rect x="4" y="' + bus[0] + '" width="92" height="' + bus[1] + '" rx="0.8"/>');
      out.push('<text x="50" y="' + (bus[0] + bus[1] / 2 + 0.65) + '">' + esc(bus[2]) + '</text>');
      out.push('</g>');
    }

    if (t.arrows) {
      out.push('<g class="ad-arrow">');
      t.arrows.forEach((a) => {
        out.push('<path d="M' + a[0] + ' ' + a[1] + 'H' + a[2] + 'l-0.7 -0.8v1.6z"/>');
      });
      out.push('</g>');
    }

    out.push('</svg>');
    return out.join('');
  }

  /* ---------------- 卡片 ---------------- */

  const grid = $('#arch-grid');
  const countEl = $('#arch-count');
  const filtersEl = $('#arch-filters');
  const searchEl = $('#arch-search');

  let cat = 'all';
  let query = '';
  let visible = [];

  const matches = (item) => {
    if (cat !== 'all' && item.cat !== cat) return false;
    if (!query) return true;
    const hay = (item.name + ' ' + item.vendor + ' ' + item.isa + ' ' + item.tag + ' ' + item.year).toLowerCase();
    return hay.indexOf(query) !== -1;
  };

  const modelOf = (item) => {
    const map = window.CPU_MODEL_MAP;
    if (!map) return null;
    return map[item.model || item.id] || null;
  };

  function cardHTML(item) {
    const brief = item.brief || [];
    const model = modelOf(item);
    const modeled = !!model;
    return '' +
      '<button type="button" class="arch-card' + (modeled ? ' is-model' : '') + '" data-id="' + item.id + '">' +
        (model
          ? '<span class="arch-thumb"><canvas class="arch-thumb-canvas" data-model="' + model.id + '" aria-hidden="true"></canvas></span>'
          : '') +
        '<span class="arch-card-top">' +
          '<span class="arch-year">' + item.year + '</span>' +
          '<span class="arch-cat">' + esc(CAT_LABEL[item.cat] || item.cat) + '</span>' +
        '</span>' +
        '<span class="arch-card-name">' + esc(item.name) + '</span>' +
        '<span class="arch-card-vendor">' + esc(item.vendor.toUpperCase()) + ' · ' + esc(item.isa) + '</span>' +
        '<span class="arch-card-tag">' + esc(item.tag) + '</span>' +
        '<span class="arch-card-specs">' + brief.map((b) => '<i>' + esc(b) + '</i>').join('') + '</span>' +
        '<span class="arch-card-foot">' +
          '<span class="arch-open">查看档案 →</span>' +
          (modeled ? '<span class="arch-badge">3D 解剖</span>' : '') +
        '</span>' +
      '</button>';
  }

  function paintThumbs() {
    if (!window.renderChipPreview) return;
    const map = window.CPU_MODEL_MAP || {};
    grid.querySelectorAll('canvas.arch-thumb-canvas').forEach((cv) => {
      const m = map[cv.dataset.model];
      if (m) window.renderChipPreview(cv, m);
    });
  }

  function render() {
    visible = DATA.filter(matches);
    if (!visible.length) {
      grid.innerHTML = '<div class="arch-empty">没有匹配的架构。可以搜「8085」「RISC」「IBM」。</div>';
    } else {
      grid.innerHTML = visible.map(cardHTML).join('');
      paintThumbs();
    }
    countEl.textContent = '共 ' + visible.length + ' 份档案' +
      (visible.length !== DATA.length ? ' / 总计 ' + DATA.length : '');
  }

  function renderFilters() {
    filtersEl.innerHTML = CATS.map((c) => {
      const n = c.id === 'all' ? DATA.length : DATA.filter((d) => d.cat === c.id).length;
      return '<button type="button" class="arch-filter' + (c.id === cat ? ' on' : '') + '" data-cat="' + c.id + '">' +
        c.label + '<b>' + n + '</b></button>';
    }).join('');
  }

  filtersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.arch-filter');
    if (!btn) return;
    cat = btn.dataset.cat;
    filtersEl.querySelectorAll('.arch-filter').forEach((b) => b.classList.toggle('on', b === btn));
    render();
  });

  let searchTimer = 0;
  searchEl.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      query = searchEl.value.trim().toLowerCase();
      render();
    }, 120);
  });

  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.arch-card');
    if (card) openById(card.dataset.id);
  });

  /* ---------------- 档案弹层 ---------------- */

  const modal = $('#arch-modal');
  const diagramEl = $('#arch-diagram');
  const titleEl = $('#arch-modal-title');
  const vendorEl = $('#arch-vendor');
  const tagEl = $('#arch-tag');
  const summaryEl = $('#arch-summary');
  const specsEl = $('#arch-specs');
  const notesEl = $('#arch-notes');
  const layoutEl = $('#arch-layout');
  const legacyEl = $('#arch-legacy');
  const labLink = $('#arch-lab-link');
  const indexEl = $('#arch-index');

  let current = -1;
  let lastFocus = null;

  function paint(item) {
    diagramEl.innerHTML = diagramSVG(item);
    titleEl.textContent = item.name;
    vendorEl.textContent = item.vendor.toUpperCase() + ' · ' + item.year + ' · ' + item.isa;
    tagEl.textContent = item.tag;
    summaryEl.textContent = item.summary;
    specsEl.innerHTML = (item.specs || [])
      .map((s) => '<div><span>' + esc(s[0]) + '</span><b>' + esc(s[1]) + '</b></div>').join('');
    notesEl.innerHTML = (item.notes || []).map((n) => '<p>' + esc(n) + '</p>').join('');
    layoutEl.textContent = item.layout;
    legacyEl.textContent = item.legacy;
    indexEl.textContent = String(current + 1).padStart(2, '0') + ' / ' + visible.length;

    const model = modelOf(item);
    if (model) {
      labLink.hidden = false;
      labLink.dataset.model = model.id;
      labLink.textContent = '在实验室拆开看 ' + model.name + ' →';
    } else {
      labLink.hidden = true;
      labLink.removeAttribute('data-model');
    }
  }

  function openById(id) {
    const i = visible.findIndex((d) => d.id === id);
    if (i < 0) return;
    current = i;
    lastFocus = document.activeElement;
    paint(visible[i]);
    modal.hidden = false;
    document.body.classList.add('modal-open');
    modal.querySelector('.arch-modal-panel').scrollTop = 0;
    $('.arch-modal-close').focus();
  }

  function close() {
    modal.hidden = true;
    document.body.classList.remove('modal-open');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function step(dir) {
    if (!visible.length) return;
    current = (current + dir + visible.length) % visible.length;
    paint(visible[current]);
    modal.querySelector('.arch-modal-grid').scrollTop = 0;
  }

  modal.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
  });

  $('#arch-prev').addEventListener('click', () => step(-1));
  $('#arch-next').addEventListener('click', () => step(1));

  labLink.addEventListener('click', () => {
    if (window.selectCpuById && labLink.dataset.model) window.selectCpuById(labLink.dataset.model);
    close();
  });

  document.addEventListener('keydown', (e) => {
    if (modal.hidden) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });

  /* ---------------- 启动 ---------------- */

  if (!DATA.length) return;

  renderFilters();
  render();

  let thumbTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(paintThumbs, 180);
  });

  const stat = $('#stat-arch');
  if (stat) stat.textContent = String(DATA.length);
})();
