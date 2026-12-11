/* ============================================================
   main.js — 页面装配
   ============================================================ */

(function () {

const CPUS = (window.CPU_MODELS && window.CPU_MODELS.length) ? window.CPU_MODELS : (window.CPUS || []);
const { renderDie, renderBoard } = window.DieLayout;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const stage = $('#stage');
const splitEl = $('#stage-split');
const panel = $('#info-panel');
const hotspotLayer = $('#hotspot-layer');
const listEl = $('#cpu-list');
const filtersEl = $('#cpu-filters');
const searchEl = $('#cpu-search');
const countEl = $('#cpu-count');

let viewer = null;
let fallback = null;
let currentCpu = CPUS[0];
let currentMode = 'explode';
let depth = 'class';
let presentOn = false;
let presentSteps = [];
let presentIndex = 0;
let presentPrevMode = 'explode';
let presentScrollY = 0;
let tourTimer = null;
let tourSteps = [];
let tourIndex = 0;
let compareOn = false;
let compareA = null;
let compareB = null;
let viewerB = null;
let viewerClass = null;
let compareRaf = 0;
let comparePrevView = null;
let bookmarkTimer = 0;

const BK_KEY = 'silicon-atlas-bookmark-v1';

const depthSwitch = $('#depth-switch');
const presentBtn = $('#stage-present');
const tourBtn = $('#stage-tour');
const compareBtn = $('#stage-compare');
const presentBar = $('#present-bar');
const pbIndex = $('#pb-index');
const pbName = $('#pb-name');
const compareBar = $('#compare-bar');
const cbA = $('#cb-a');
const cbB = $('#cb-b');
const stageB = $('#stage-b');
const stageTagA = $('#stage-tag-a');
const stageTagB = $('#stage-tag-b');
const bEmpty = $('#stage-b-empty');

/* ---------------- 背景 ---------------- */

let field = null;
if (window.CircuitField) {
  field = new window.CircuitField($('#circuit-bg'), { hoverRadius: 112 });
}

/* ---------------- 导航 & 入场动画 ---------------- */

const nav = $('#site-nav');
const navProgress = $('#nav-progress');
const navLinks = $$('.nav-links a');
const navSections = navLinks
  .map((a) => ({ a: a, el: document.querySelector(a.getAttribute('href')) }))
  .filter((item) => item.el);

// 导航：滚动后加毛玻璃底、更新阅读进度、高亮当前区块
const syncNav = () => {
  const y = window.scrollY;
  nav.classList.toggle('scrolled', y > 40);
  const max = document.documentElement.scrollHeight - window.innerHeight;
  if (navProgress) {
    navProgress.style.width = (max > 0 ? Math.min(1, Math.max(0, y / max)) * 100 : 0).toFixed(2) + '%';
  }
  const probe = y + window.innerHeight * 0.35;
  let active = null;
  navSections.forEach((item) => {
    if (item.el.offsetTop <= probe) active = item.a;
  });
  navLinks.forEach((a) => a.classList.toggle('on', a === active));
};
// 滚动事件很密，合并到每帧一次，避免重复读取布局
let navTick = false;
const onScrollNav = () => {
  if (navTick) return;
  navTick = true;
  requestAnimationFrame(() => {
    navTick = false;
    syncNav();
  });
};
window.addEventListener('scroll', onScrollNav, { passive: true });
window.addEventListener('resize', syncNav);
syncNav();

const revealIO = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (entry.isIntersecting) {
      entry.target.classList.add('in');
      revealIO.unobserve(entry.target);
    }
  });
}, { threshold: 0.1, rootMargin: '0px 0px -60px 0px' });
$$('.reveal').forEach((el) => revealIO.observe(el));

if (field) {
  const stageIO = new IntersectionObserver((entries) => {
    const e = entries[0];
    field.setThrottle(e.isIntersecting && e.intersectionRatio > 0.12);
  }, { threshold: [0, 0.12, 0.4] });
  stageIO.observe(stage);
}

/* ---------------- 数据手册标签页 ---------------- */

const dsTabs = $$('.ds-tabs [data-ds]');
if (dsTabs.length) {
  const dsSource = $('#ds-source');
  const DS_SOURCE = {
    pin: '来源：Intel 8085A Datasheet · Pin Configuration',
    timing: '来源：Intel 8085A Datasheet · Instruction Cycle Timing',
    opcode: '来源：Intel 8080 Assembly Language Programming Manual · Opcode Encoding',
    electric: '来源：Intel 8085A Datasheet · DC Characteristics',
    package: '来源：Intel 8085A Datasheet · Package Mechanical Data'
  };

  const activateDs = (key) => {
    dsTabs.forEach((tab) => {
      const on = tab.dataset.ds === key;
      tab.classList.toggle('on', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
    });
    $$('.ds-panel').forEach((p) => { p.hidden = p.dataset.panel !== key; });
    $$('.ds-note').forEach((n) => { n.hidden = n.dataset.notes !== key; });
    if (dsSource && DS_SOURCE[key]) dsSource.textContent = DS_SOURCE[key];
  };

  dsTabs.forEach((tab, i) => {
    tab.addEventListener('click', () => activateDs(tab.dataset.ds));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const next = dsTabs[(i + step + dsTabs.length) % dsTabs.length];
      activateDs(next.dataset.ds);
      next.focus();
    });
  });

  const initial = dsTabs.find((t) => t.classList.contains('on')) || dsTabs[0];
  activateDs(initial.dataset.ds);
}

/* ---------------- 手册全量索引 ---------------- */

const archiveDocs = window.MANUAL_ARCHIVE || [];
if (archiveDocs.length) {
  const KIND_LABEL = {
    datasheet: '数据手册',
    programmer: '编程手册',
    arch: '架构/参考',
    user: '用户手册',
    quick: '速查',
    errata: '勘误',
    app: '应用笔记',
    compiler: '编译器',
    doc: '文档'
  };
  const FAMILY_LABEL = {
    'PDP-4∕7∕9∕15': 'PDP-4/7/9/15',
    'loongarch': 'LoongArch',
    'zArchitecture': 'z/Architecture'
  };
  const famLabel = (f) => FAMILY_LABEL[f] || f;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (n) => n.toLocaleString('zh-CN');

  const docListEl = $('#ds-doc-list');
  const docSearchEl = $('#ds-doc-search');
  const docFamilyEl = $('#ds-doc-family');
  const docFootEl = $('#ds-doc-foot');

  const totalPages = archiveDocs.reduce((s, d) => s + (d.pages || 0), 0);
  const totalKB = archiveDocs.reduce((s, d) => s + (d.sizeKB || 0), 0);
  const families = Array.from(new Set(archiveDocs.map((d) => d.family)))
    .sort((a, b) => famLabel(a).localeCompare(famLabel(b)));

  $('#ds-doc-count').textContent = fmt(archiveDocs.length);
  $('#ds-fam-count').textContent = fmt(families.length);
  $('#ds-page-count').textContent = fmt(totalPages);
  $('#ds-size-total').textContent = totalKB >= 1024 * 1024
    ? (totalKB / 1024 / 1024).toFixed(1) + ' GB'
    : Math.round(totalKB / 1024) + ' MB';

  docFamilyEl.innerHTML = '<option value="">全部族 · ' + archiveDocs.length + '</option>' +
    families.map((f) => {
      const n = archiveDocs.filter((d) => d.family === f).length;
      return '<option value="' + esc(f) + '">' + esc(famLabel(f)) + ' · ' + n + '</option>';
    }).join('');

  let docQuery = '';
  let docFamily = '';
  let visibleRows = [];

  const highlight = (text, q) => {
    if (!q) return esc(text);
    const idx = text.toLowerCase().indexOf(q);
    if (idx === -1) return esc(text);
    return esc(text.slice(0, idx)) + '<mark>' + esc(text.slice(idx, idx + q.length)) + '</mark>' + esc(text.slice(idx + q.length));
  };

  /* ---- 每份手册的五页读法 ---- */

  const READS = window.MANUAL_READS || {};
  const unitTotal = archiveDocs.reduce((s, d) => {
    const r = READS[d.file];
    return s + (r && r.cov ? r.cov : 0);
  }, 0);
  const unitEl = $('#ds-unit-count');
  if (unitEl) unitEl.textContent = fmt(unitTotal);
  const RD_KEYS = ['pin', 'timing', 'opcode', 'electric', 'package'];
  const RD_NAME = { pin: '引脚', timing: '时序', opcode: '指令编码', electric: '电气', package: '封装' };
  const hitLabel = (u) => {
    if (!u) return '—';
    if (u.k === 'near') return '近似页';
    if (u.k === 'kw') return '关键词定位' + (u.n ? ' · 全文 ' + fmt(u.n) + ' 页' : '');
    if (u.k === 'head') return '章节命中' + (u.n ? ' · 全文 ' + fmt(u.n) + ' 页' : '');
    return '全文命中 ' + fmt(u.n) + ' 页';
  };
  const readerEl = $('#ds-reader');
  const rdTabs = $$('.dsr-tabs [data-rd]');
  const rdFamEl = $('#dsr-fam');
  const rdTitleEl = $('#dsr-title');
  const rdMetaEl = $('#dsr-meta');
  const rdRefEl = $('#dsr-ref');
  const rdHitEl = $('#dsr-hit');
  const rdTextEl = $('#dsr-text');
  const rdNoteEl = $('#dsr-note');
  const rdPrevEl = $('#dsr-prev');
  const rdNextEl = $('#dsr-next');
  const rdShotEl = $('#dsr-shot');
  const rdImgEl = $('#dsr-img');
  const rdImgLinkEl = $('#dsr-img-link');
  const rdSibEl = $('#dsr-sib');
  let readerIdx = -1;
  let readerTab = 'pin';

  const KIND_NOTE = {
    arch: '架构/规范类文档只定义指令集与编程模型，通常不含引脚、电气与封装章节。',
    programmer: '编程手册聚焦指令与编程模型，通常不含电气与封装章节。',
    quick: '快速参考只列指令与寄存器速查，不含电气与封装章节。',
    user: '用户手册以操作与编程为主，硬件章节可能不完整。',
    errata: '勘误与附录只记录修订条目，不含完整的五类章节。',
    datasheet: '该文档为附录、勘误或分册，未覆盖完整的五类章节。'
  };

  const rdRec = (i) => (i >= 0 && i < archiveDocs.length ? READS[archiveDocs[i].file] || null : null);

  const hideShot = () => {
    if (!rdShotEl) return;
    rdShotEl.hidden = true;
    rdImgEl.removeAttribute('src');
    rdImgLinkEl.removeAttribute('href');
  };

  const headCount = (r) => (r && r.reads)
    ? RD_KEYS.filter((k) => r.reads[k] && (!r.reads[k].k || r.reads[k].k === 'head')).length
    : 0;

  const renderSibs = (i) => {
    if (!rdSibEl) return;
    const fam = archiveDocs[i].family;
    const sibs = archiveDocs
      .map((x, j) => ({ x, j, r: READS[x.file] }))
      .filter((o) => o.j !== i && o.x.family === fam && o.r)
      .sort((a, b) => headCount(b.r) - headCount(a.r) || a.x.pages - b.x.pages)
      .slice(0, 3);
    if (!sibs.length) {
      rdSibEl.hidden = true;
      rdSibEl.innerHTML = '';
      return;
    }
    rdSibEl.innerHTML = '<span>同族手册</span>' + sibs.map((o) =>
      '<button type="button" data-idx="' + o.j + '">' + esc(o.x.title) + ' · ' + headCount(o.r) + '/5 章节</button>'
    ).join('');
    rdSibEl.hidden = false;
  };

  const paintRd = () => {
    if (readerIdx < 0) return;
    const d = archiveDocs[readerIdx];
    const rec = rdRec(readerIdx);
    const reads = rec && rec.reads ? rec.reads : null;
    const total = d.pages || (rec && rec.pages) || 0;

    rdTabs.forEach((t) => {
      const u = reads ? reads[t.dataset.rd] : null;
      const b = t.querySelector('b');
      if (b) b.textContent = u ? (u.n ? fmt(u.n) : '·') : '—';
    });

    if (!rec) {
      hideShot();
      rdRefEl.textContent = '—';
      rdHitEl.textContent = '无索引';
      rdTextEl.textContent = '这份文档暂未建立五页读法索引。';
      rdNoteEl.textContent = '索引由本地 PDF 批量提取生成；无法解析文本的文件只保留归档信息。';
      rdNoteEl.classList.add('is-warn');
      return;
    }

    if (rec.scanned) {
      const u = reads ? reads[readerTab] : null;
      if (u && u.img) {
        rdShotEl.hidden = false;
        rdImgEl.src = u.img;
        rdImgEl.alt = d.title + ' 第 ' + u.p + ' 页扫描原件';
        rdImgLinkEl.href = u.img;
        rdRefEl.textContent = '第 ' + fmt(u.p) + ' 页 / 共 ' + fmt(total) + ' 页';
        rdHitEl.textContent = RD_NAME[readerTab] + ' · ' + hitLabel(u);
        rdTextEl.textContent = u.t ? ('OCR 识别片段（可能存在误差）\n' + u.t) : '这页没识别出文字，看原件。';
        rdNoteEl.textContent = u.k === 'near'
          ? 'OCR 没找到该章节标题，显示内容最接近的一页原件。'
          : '扫描件没有文本层，按 OCR 定位章节并显示原件页；图片可单独打开。';
        rdNoteEl.classList.remove('is-warn');
        return;
      }
      hideShot();
      rdRefEl.textContent = '共 ' + fmt(total) + ' 页';
      rdHitEl.textContent = rec.ocr ? '扫描件 · OCR 未命中' : '扫描件 · 无文本层';
      rdTextEl.textContent = rec.ocr
        ? '这份扫描件做过 OCR，没找到「' + RD_NAME[readerTab] + '」对应的章节。'
        : '这份 PDF 是扫描图像，没有 OCR 索引，无法按关键词定位章节；页码与归档信息仍然有效。';
      rdNoteEl.textContent = rec.ocr
        ? '扫描件用 OCR 定位章节；未命中通常说明手册没有这一维度。'
        : '五页读法依赖 PDF 文本层，扫描件只能保留索引。';
      rdNoteEl.classList.add('is-warn');
      return;
    }

    hideShot();
    rdNoteEl.classList.remove('is-warn');

    const u = reads ? reads[readerTab] : null;
    if (!u) {
      rdRefEl.textContent = '第 — 页 / 共 ' + fmt(total) + ' 页';
      rdHitEl.textContent = '未命中 · ' + RD_NAME[readerTab];
      rdNoteEl.textContent = '五页读法依赖 PDF 文本层，无法解析的文件只保留页码与归档信息。';
      if (!rec.cov) {
        rdTextEl.textContent = '这份文档没有检索到五类章节标题。' +
          (KIND_NOTE[d.kind] || '它可能不是完整的数据手册。') +
          ' 同族手册里可以换一份覆盖更完整的。';
        rdNoteEl.classList.add('is-warn');
      } else {
        rdTextEl.textContent = '这份手册里没有「' + RD_NAME[readerTab] + '」对应的章节。';
      }
      return;
    }
    rdRefEl.textContent = '第 ' + fmt(u.p) + ' 页 / 共 ' + fmt(total) + ' 页';
    rdHitEl.textContent = RD_NAME[readerTab] + ' · ' + hitLabel(u);
    rdTextEl.textContent = u.t;
    if (u.k === 'near') {
      rdNoteEl.textContent = '没找到「' + RD_NAME[readerTab] + '」章节，显示内容最接近的一页。';
      rdNoteEl.classList.add('is-warn');
    } else if (u.k === 'kw') {
      rdNoteEl.textContent = '没找到章节标题，按关键词定位到最相关的一页。页码为 PDF 物理页序。';
    } else {
      rdNoteEl.textContent = '按章节标题截取的原文片段，页码为 PDF 物理页序。';
    }
  };

  const setRdTab = (key) => {
    readerTab = key;
    rdTabs.forEach((t) => {
      const on = t.dataset.rd === key;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
    });
    paintRd();
  };

  const openReader = (i) => {
    if (i < 0 || i >= archiveDocs.length) return;
    readerIdx = i;
    const d = archiveDocs[i];
    const rec = rdRec(i);
    const sizeTxt = d.sizeKB >= 1024 ? (d.sizeKB / 1024).toFixed(1) + ' MB' : d.sizeKB + ' KB';
    let meta = (KIND_LABEL[d.kind] || '文档') + ' · ' + fmt(d.pages) + ' 页 · ' + sizeTxt;
    if (rec && rec.reads) {
      const us = RD_KEYS.map((k) => rec.reads[k]).filter(Boolean);
      const heads = us.filter((u) => !u.k || u.k === 'head').length;
      const kws = us.filter((u) => u.k === 'kw').length;
      const nears = us.filter((u) => u.k === 'near').length;
      meta += ' · 五页：' + heads + ' 页章节命中 · ' + kws + ' 页关键词' + (nears ? ' · ' + nears + ' 页近似' : '');
    }
    rdFamEl.textContent = famLabel(d.family);
    rdTitleEl.textContent = d.title;
    rdMetaEl.textContent = meta;
    readerEl.hidden = false;
    renderSibs(i);
    $$('.ds-doc').forEach((b) => {
      b.setAttribute('aria-current', Number(b.dataset.idx) === i ? 'true' : 'false');
    });

    let start = 'pin';
    if (rec && rec.reads) {
      const head = RD_KEYS.find((k) => rec.reads[k] && rec.reads[k].k !== 'near' && rec.reads[k].k !== 'kw');
      const solid = RD_KEYS.find((k) => rec.reads[k] && rec.reads[k].k !== 'near');
      const any = RD_KEYS.find((k) => rec.reads[k]);
      start = head || solid || any || 'pin';
    }
    setRdTab(start);

    const pos = visibleRows.indexOf(i);
    rdPrevEl.disabled = pos <= 0;
    rdNextEl.disabled = pos === -1 || pos >= visibleRows.length - 1;
    readerEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const closeReader = () => {
    readerEl.hidden = true;
    readerIdx = -1;
    hideShot();
    if (rdSibEl) {
      rdSibEl.hidden = true;
      rdSibEl.innerHTML = '';
    }
    $$('.ds-doc').forEach((b) => b.removeAttribute('aria-current'));
  };

  const stepReader = (dir) => {
    if (readerIdx < 0) return;
    const pos = visibleRows.indexOf(readerIdx);
    if (pos === -1) return;
    const next = pos + dir;
    if (next < 0 || next >= visibleRows.length) return;
    openReader(visibleRows[next]);
    const btn = $$('.ds-doc').find((b) => Number(b.dataset.idx) === visibleRows[next]);
    if (btn) btn.scrollIntoView({ block: 'nearest' });
  };

  const renderDocs = () => {
    const q = docQuery.trim().toLowerCase();
    const rows = archiveDocs.filter((d) => {
      if (docFamily && d.family !== docFamily) return false;
      if (!q) return true;
      return (d.title + ' ' + d.family + ' ' + KIND_LABEL[d.kind]).toLowerCase().indexOf(q) !== -1;
    });
    visibleRows = rows.map((d) => archiveDocs.indexOf(d));

    docListEl.innerHTML = rows.map((d) => {
      const i = archiveDocs.indexOf(d);
      const meta = (d.pages ? fmt(d.pages) + ' 页 · ' : '') +
        (d.sizeKB >= 1024 ? (d.sizeKB / 1024).toFixed(1) + ' MB' : d.sizeKB + ' KB');
      return '<button type="button" class="ds-doc" data-idx="' + i + '"' +
        (i === readerIdx ? ' aria-current="true"' : '') + '>' +
        '<span class="ds-doc-fam">' + esc(famLabel(d.family)) + '</span>' +
        '<span class="ds-doc-title">' + highlight(d.title, q) + '</span>' +
        '<span class="ds-doc-kind" data-kind="' + d.kind + '">' + (KIND_LABEL[d.kind] || '文档') + '</span>' +
        '<span class="ds-doc-meta">' + meta + '</span>' +
        '<span class="ds-doc-open">五页读法</span>' +
        '</button>';
    }).join('') || '<p class="ds-doc-empty">没有匹配的手册，换个关键词试试。</p>';

    docFootEl.textContent = (q || docFamily)
      ? '显示 ' + rows.length + ' / ' + archiveDocs.length + ' 份'
      : '全部 ' + archiveDocs.length + ' 份 · 共 ' + fmt(totalPages) + ' 页';
  };

  docListEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.ds-doc');
    if (btn) openReader(Number(btn.dataset.idx));
  });

  rdTabs.forEach((tab, i) => {
    tab.addEventListener('click', () => setRdTab(tab.dataset.rd));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const next = rdTabs[(i + step + rdTabs.length) % rdTabs.length];
      setRdTab(next.dataset.rd);
      next.focus();
    });
  });

  rdPrevEl.addEventListener('click', () => stepReader(-1));
  rdNextEl.addEventListener('click', () => stepReader(1));
  $('#dsr-close').addEventListener('click', closeReader);
  if (rdSibEl) {
    rdSibEl.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-idx]');
      if (b) openReader(Number(b.dataset.idx));
    });
  }
  readerEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeReader(); });

  docSearchEl.addEventListener('input', () => { docQuery = docSearchEl.value; renderDocs(); });
  docFamilyEl.addEventListener('change', () => { docFamily = docFamilyEl.value; renderDocs(); });
  renderDocs();
}

/* ---------------- 统计数字 ---------------- */

const statModels = $('#stat-models');
if (statModels) statModels.textContent = String(CPUS.length).padStart(2, '0');

/* ---------------- 处理器列表：分类筛选 + 检索 ---------------- */

const CAT_ORDER = ['pioneer', 'mainframe', 'mcu8', 'mcu16', 'cisc', 'risc', 'vliw', 'soc'];

const catList = [];
CAT_ORDER.forEach((id) => {
  if (CPUS.some((c) => c.cat === id)) catList.push(id);
});
CPUS.forEach((c) => {
  if (c.cat && catList.indexOf(c.cat) === -1) catList.push(c.cat);
});

let activeCat = 'all';
let query = '';
let sortKey = 'power';

const yearOf = (c) => {
  const m = String(c.year || '').match(/\d{4}/);
  return m ? +m[0] : 9999;
};

function sortModels(items) {
  const list = items.slice();
  if (sortKey === 'year') {
    return list.sort((a, b) => yearOf(a) - yearOf(b) || (b.power || 0) - (a.power || 0));
  }
  return list.sort((a, b) => (b.power || 0) - (a.power || 0) || yearOf(a) - yearOf(b));
}

function catLabel(id) {
  const hit = CPUS.find((c) => c.cat === id);
  return (hit && hit.catLabel) || window.CPU_MODEL_CATS && window.CPU_MODEL_CATS[id] || id;
}

function buildFilters() {
  if (!filtersEl) return;
  const total = CPUS.length;
  const rows = ['<button type="button" class="cpu-filter on" data-cat="all">全部<b>' + total + '</b></button>'];
  catList.forEach((id) => {
    const n = CPUS.filter((c) => c.cat === id).length;
    rows.push('<button type="button" class="cpu-filter" data-cat="' + id + '">' + catLabel(id) + '<b>' + n + '</b></button>');
  });
  filtersEl.innerHTML = rows.join('');
  filtersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.cpu-filter');
    if (!btn) return;
    activeCat = btn.dataset.cat;
    $$('.cpu-filter', filtersEl).forEach((b) => b.classList.toggle('on', b === btn));
    renderList();
  });
}

function matchesQuery(c) {
  if (!query) return true;
  const hay = (c.name + ' ' + (c.brand || '') + ' ' + (c.codename || '') + ' ' + (c.year || '') + ' ' + (c.tagline || '')).toLowerCase();
  return hay.indexOf(query) !== -1;
}

function visibleModels() {
  return CPUS.filter((c) => (activeCat === 'all' || c.cat === activeCat) && matchesQuery(c));
}

function renderList() {
  const items = sortModels(visibleModels());
  listEl.innerHTML = '';
  items.forEach((cpu) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cpu-item' + (cpu.id === currentCpu.id ? ' active' : '') +
      (compareOn && compareB && cpu.id === compareB.id ? ' b-pick' : '');
    btn.dataset.id = cpu.id;
    btn.innerHTML =
      '<span class="cpu-swatch" style="--c:' + cpu.color + '"></span>' +
      '<span class="cpu-meta"><b>' + cpu.name + '</b>' +
      '<i>' + cpu.brand + ' · ' + cpu.year + '</i></span>' +
      (cpu.pkg ? '<span class="cpu-pkg">' + String(cpu.pkg.type).toUpperCase() + '</span>' : '');
    btn.addEventListener('click', () => selectCpu(cpu, btn));
    listEl.appendChild(btn);
  });
  if (!items.length) {
    listEl.innerHTML = '<p class="cpu-empty">没有匹配的芯片。可以搜「8080」「ARM」。</p>';
  }
  if (countEl) countEl.textContent = items.length + ' / ' + CPUS.length + ' 颗';
}

if (searchEl) {
  let timer = 0;
  searchEl.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      query = searchEl.value.trim().toLowerCase();
      renderList();
    }, 120);
  });
}

/* ---------------- 排序：算力 / 年代 ---------------- */

function captureListPositions() {
  const map = {};
  $$('.cpu-item', listEl).forEach((el) => {
    const r = el.getBoundingClientRect();
    map[el.dataset.id] = { x: r.left, y: r.top };
  });
  return map;
}

// 重排后用 FLIP 让每个条目从旧位置滑到新位置，避免列表瞬间跳变
function animateListReorder(prev) {
  $$('.cpu-item', listEl).forEach((el) => {
    const from = prev[el.dataset.id];
    if (!from) return;
    const r = el.getBoundingClientRect();
    const dx = from.x - r.left;
    const dy = from.y - r.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    el.style.transition = 'none';
    el.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
    requestAnimationFrame(() => {
      el.style.transition = 'transform 0.46s cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = '';
      el.addEventListener('transitionend', () => {
        el.style.transition = '';
        el.style.transform = '';
      }, { once: true });
    });
  });
}

const sortEl = $('#cpu-sort');
if (sortEl) {
  sortEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-sort]');
    if (!btn || btn.dataset.sort === sortKey) return;
    sortKey = btn.dataset.sort;
    $$('button', sortEl).forEach((b) => b.classList.toggle('on', b === btn));
    const prev = captureListPositions();
    renderList();
    animateListReorder(prev);
  });
}

buildFilters();
renderList();

/* ---------------- 面板内容 ---------------- */

function renderOverview(cpu) {
  panel.innerHTML =
    '<h3 class="info-title">' + cpu.name + '</h3>' +
    '<p class="info-sub">' + cpu.brand + ' · ' + cpu.codename + ' · ' + cpu.year + '</p>' +
    (cpu.catLabel ? '<p class="info-cat">' + cpu.catLabel + '</p>' : '') +
    '<p class="info-desc">' + cpu.overview + '</p>' +
    '<div class="info-specs">' +
      cpu.specs.map((s) => '<div><span>' + s.k + '</span><b>' + s.v + '</b></div>').join('') +
    '</div>' +
    '<div class="info-tip">点裸片上的标记，看这块功能区负责什么。</div>';
  panel.scrollTop = 0;
}

function renderHotspot(h) {
  panel.innerHTML =
    '<button type="button" class="info-back" id="info-back">← 返回概览</button>' +
    '<div class="info-kicker">' + h.label + '</div>' +
    '<h3 class="info-title">' + h.title + '</h3>' +
    '<p class="info-sub">' + h.sub + '</p>' +
    '<p class="info-desc">' + h.desc + '</p>' +
    '<div class="info-specs">' +
      h.specs.map((s) => '<div><span>' + s.k + '</span><b>' + s.v + '</b></div>').join('') +
    '</div>' +
    (h.layout
      ? '<div class="info-layout"><b>版图注解 · LAYOUT</b><p>' + h.layout + '</p></div>'
      : '');

  const back = $('#info-back');
  if (back) {
    back.addEventListener('click', () => {
      renderOverview(currentCpu);
      if (viewer) viewer.resetView();
    });
  }
  panel.scrollTop = 0;
  if (window.innerWidth < 1120) {
    panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

/* ---------------- 规格条 ---------------- */

function renderSpecStrip(cpu) {
  // 舞台下方只放四个关键数字，完整参数在右侧面板
  $('#spec-strip').innerHTML = cpu.specs.slice(0, 4)
    .map((s) => '<span class="spec"><i>' + s.k + '</i><b>' + s.v + '</b></span>')
    .join('');
}

/* ---------------- 2D 降级浏览 ---------------- */

function createFallback() {
  hotspotLayer.style.display = 'none';
  $('#stage-toolbar').style.display = 'none';
  $('#reset-view').style.display = 'none';
  const hint = $('.stage-hint');
  if (hint) hint.textContent = '拖拽平移 · 滚轮推近 · 点标记看区域';

  const mount = $('#viewer-mount');
  mount.innerHTML =
    '<div class="die2d" id="die2d">' +
      '<div class="die2d-pan" id="die2d-pan">' +
        '<canvas id="die2d-canvas"></canvas>' +
        '<div class="die2d-hot" id="die2d-hot"></div>' +
      '</div>' +
    '</div>' +
    '<div class="die2d-zoom">' +
      '<button type="button" data-z="in" aria-label="放大">+</button>' +
      '<button type="button" data-z="out" aria-label="缩小">−</button>' +
    '</div>';

  const box = $('#die2d');
  const pan = $('#die2d-pan');
  const canvas = $('#die2d-canvas');
  const hot = $('#die2d-hot');

  let scale = 1, tx = 0, ty = 0;
  let dragging = false, startX = 0, startY = 0, baseX = 0, baseY = 0;

  const apply = () => {
    pan.style.transform =
      'translate(-50%,-50%) translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')';
  };

  const zoomBy = (f) => {
    scale = Math.min(8, Math.max(0.65, scale * f));
    apply();
  };

  box.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1.12 : 0.89);
  }, { passive: false });

  box.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.hotspot')) return;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    baseX = tx;
    baseY = ty;
    box.classList.add('dragging');
    box.setPointerCapture(e.pointerId);
  });

  box.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    tx = baseX + (e.clientX - startX);
    ty = baseY + (e.clientY - startY);
    apply();
  });

  const stopDrag = (e) => {
    dragging = false;
    box.classList.remove('dragging');
    if (e.pointerId !== undefined && box.hasPointerCapture(e.pointerId)) {
      box.releasePointerCapture(e.pointerId);
    }
  };
  box.addEventListener('pointerup', stopDrag);
  box.addEventListener('pointercancel', stopDrag);

  $$('.die2d-zoom button', mount).forEach((btn) => {
    btn.addEventListener('click', () => zoomBy(btn.dataset.z === 'in' ? 1.25 : 0.8));
  });

  function load(cpu) {
    const res = 2400;
    canvas.width = res;
    canvas.height = Math.round(res / (cpu.die.aspect || 1.3));
    const ctx = canvas.getContext('2d');
    const tex = (cpu.pkg && cpu.pkg.type === 'board') ? renderBoard(cpu, res) : renderDie(cpu, res);
    ctx.drawImage(tex, 0, 0);

    scale = 1; tx = 0; ty = 0;
    apply();

    hot.innerHTML = '';
    cpu.die.hotspots.forEach((h) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'hotspot';
      el.setAttribute('aria-label', h.title);
      el.style.left = (h.u * 100) + '%';
      el.style.top = (h.v * 100) + '%';
      el.style.transform = 'translate(-50%,-50%)';
      el.innerHTML =
        '<span class="hs-ring"></span><span class="hs-core"></span>' +
        '<span class="hs-label">' + h.label + '</span>';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        renderHotspot(h);
        const w = pan.offsetWidth;
        const hh = pan.offsetHeight;
        scale = 3.0;
        tx = -(h.u - 0.5) * w * scale;
        ty = -(h.v - 0.5) * hh * scale;
        apply();
        $$('.hotspot', hot).forEach((n) => n.classList.remove('active'));
        el.classList.add('active');
      });
      hot.appendChild(el);
    });
  }

  return { load };
}

/* ---------------- 放大比例尺 ---------------- */

const zoomEl = $('#stage-zoom');
const zoomMagEl = $('#zoom-mag');
const zoomBarEl = $('#zoom-bar');
const zoomLabelEl = $('#zoom-label');

function updateZoomHud(info) {
  if (!zoomEl) return;
  zoomEl.classList.toggle('on', !!info.active);
  if (!info.active) return;
  zoomMagEl.textContent = '×' + info.mag;
  zoomBarEl.style.width = info.barPx + 'px';
  zoomLabelEl.textContent = info.label;
}

/* ---------------- 3D 初始化 ---------------- */

async function initViewer() {
  // file:// 下浏览器禁止加载模块脚本，直接走 2D 视图，避免控制台报错
  if (location.protocol === 'file:') return false;
  try {
    const mod = await import('./viewer.js?v=20261211f');
    viewerClass = mod.CpuViewer;
    viewer = new viewerClass($('#viewer-mount'), hotspotLayer, {
      onSelect: renderHotspot,
      onZoom: updateZoomHud,
      onViewChange: scheduleBookmarkSave,
      tagLayer: $('#layer-tags')
    });
    return true;
  } catch (err) {
    console.warn('[SILICON ATLAS] 3D 模块加载失败，已切换到 2D 裸片浏览。', err);
    return false;
  }
}

/* ---------------- 选择处理器 ---------------- */

function displayCpu(cpu, opts) {
  opts = opts || {};
  if (tourTimer) stopTour();
  const keep = opts.keepView && viewer ? viewer.getView() : null;
  const mode = opts.mode || (opts.keepView ? currentMode : 'explode');

  currentCpu = cpu;
  $$('.cpu-item').forEach((el) => el.classList.toggle('active', el.dataset.id === cpu.id));
  renderSpecStrip(cpu);
  renderOverview(cpu);

  // 逻辑板没有分层结构，三种视图无区别，直接显示形态标签
  const isBoard = !!cpu.pkg && cpu.pkg.type === 'board';
  const modeNote = $('#stage-mode-note');
  $$('#stage-toolbar button').forEach((b) => {
    b.hidden = isBoard;
    b.classList.toggle('on', b.dataset.mode === mode);
  });
  if (modeNote) modeNote.hidden = !isBoard;
  currentMode = isBoard ? 'explode' : mode;

  try {
    if (viewer) {
      viewer.load(cpu);
      stage.classList.add('is-ready');
    } else if (fallback) {
      fallback.load(cpu);
      stage.classList.add('is-ready');
    }
  } catch (err) {
    console.error('[SILICON ATLAS] 模型构建失败，切换到 2D 模式。', err);
    if (viewer) {
      viewer.dispose();
      viewer = null;
    }
    fallback = createFallback();
    fallback.load(cpu);
    stage.classList.add('is-ready');
  }

  if (viewer && !isBoard && currentMode !== 'explode') viewer.setMode(currentMode, true);
  if (viewer && keep) viewer.setView(keep);

  updateCompareBar();
  if (presentOn && viewer) {
    presentSteps = viewer.presentSteps();
    presentIndex = 0;
    applyPresentStep();
  }
  scheduleBookmarkSave();
}

function selectCpu(cpu, btn) {
  // 对比模式下，左侧列表选择的是右侧 B 画布，不改变当前芯片 A
  if (compareOn && compareA) {
    if (cpu.id === compareA.id) return;
    compareB = cpu;
    loadCompareB(cpu);
    updateCompareBar();
    return;
  }
  displayCpu(cpu);
}

/* ---------------- 工具栏 ---------------- */

window.selectCpuById = function (id) {
  const cpu = CPUS.find((c) => c.id === id);
  if (!cpu) return false;
  if (visibleModels().indexOf(cpu) === -1) {
    activeCat = 'all';
    query = '';
    if (searchEl) searchEl.value = '';
    $$('.cpu-filter', filtersEl).forEach((b) => b.classList.toggle('on', b.dataset.cat === 'all'));
    renderList();
  }
  const btn = $$('.cpu-item').find((b) => b.dataset.id === id) || null;
  selectCpu(cpu, btn);
  const lab = $('#lab');
  if (lab) lab.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return true;
};

$$('#stage-toolbar button').forEach((btn) => {
  btn.addEventListener('click', () => {
    $$('#stage-toolbar button').forEach((b) => b.classList.toggle('on', b === btn));
    currentMode = btn.dataset.mode;
    if (viewer) viewer.setMode(currentMode);
    if (compareOn && viewerB) viewerB.setMode(currentMode, true);
    scheduleBookmarkSave();
  });
});

$('#reset-view').addEventListener('click', () => {
  if (viewer) viewer.resetView();
  if (compareOn && viewer) viewer.fitCompare();
  renderOverview(currentCpu);
});

/* ---------------- 舞台全屏 ---------------- */
const fsBtn = $('#stage-fs');
let fsFallback = false;
let fsUIOn = false;

function fsActive() {
  return fsFallback;
}

function syncFsUI(on) {
  const changed = on !== fsUIOn;
  fsUIOn = on;
  // 对比模式下铺满整块分屏，两颗芯片一起全屏；单画布时仍只铺满舞台
  const target = (compareOn && splitEl) ? splitEl : stage;
  // 在切换类名之前调用：此时画布还是切换前的尺寸，正好作为缩放动画的起点
  const fsScale = compareOn ? 1 : undefined;
  if (changed && viewer) viewer.scaleChip(on, undefined, fsScale);
  if (changed && compareOn && viewerB) viewerB.scaleChip(on, undefined, fsScale);
  target.classList.toggle('is-fs', on);
  target.classList.toggle('is-fs-fallback', on && fsFallback);
  fsBtn.setAttribute('aria-label', on ? '退出全屏' : '全屏查看');
  fsBtn.title = on ? '退出全屏' : '全屏查看';
  // 立刻同步一次画布尺寸，避免跳变当帧出现画面拉伸；移动端视口尺寸落定后再补一次
  if (viewer) viewer.resize();
  if (compareOn && viewerB) viewerB.resize();
  setTimeout(() => {
    if (viewer) viewer.resize();
    if (compareOn && viewerB) viewerB.resize();
  }, 120);
}

function exitFs() {
  fsFallback = false;
  document.body.classList.remove('fs-lock');
  syncFsUI(false);
}

function toggleFs() {
  if (fsActive()) { exitFs(); return; }
  // 直接用 CSS 铺满视口：原生全屏会附带浏览器自己的缩放/淡入过渡，
  // 与芯片缩放叠加会产生二次跳变，这里只保留一条连续的缩放动画
  fsFallback = true;
  document.body.classList.add('fs-lock');
  syncFsUI(true);
}

if (fsBtn) fsBtn.addEventListener('click', toggleFs);

/* ---------------- 讲解深度 ---------------- */

function applyDepth(d) {
  depth = d;
  document.body.classList.remove('depth-pop', 'depth-class', 'depth-pro');
  document.body.classList.add('depth-' + d);
  if (depthSwitch) {
    $$('button[data-depth]', depthSwitch).forEach((b) => b.classList.toggle('on', b.dataset.depth === d));
  }
  scheduleBookmarkSave();
}

if (depthSwitch) {
  depthSwitch.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-depth]');
    if (btn) applyDepth(btn.dataset.depth);
  });
}

/* ---------------- 讲解模式 ---------------- */

function syncModeButtons() {
  const isBoard = currentCpu && currentCpu.pkg && currentCpu.pkg.type === 'board';
  $$('#stage-toolbar button').forEach((b) => {
    b.hidden = !!isBoard;
    b.classList.toggle('on', !isBoard && b.dataset.mode === currentMode);
  });
}

function applyPresentStep() {
  const step = presentSteps[presentIndex];
  if (!step) return;
  if (pbIndex) pbIndex.textContent = (presentIndex + 1) + ' / ' + presentSteps.length;
  if (pbName) pbName.textContent = step.name;
  if (viewer) viewer.presentStep(step.key);
  if (step.key === 'hotspot' || step.key === 'board-close') {
    const h = currentCpu.die.hotspots[0];
    if (h) renderHotspot(h);
  } else {
    renderOverview(currentCpu);
  }
  if (viewer) currentMode = viewer.mode;
  syncModeButtons();
}

function enterPresent() {
  if (presentOn || !viewer) return;
  if (compareOn) exitCompare();
  if (tourTimer) stopTour();
  presentOn = true;
  presentPrevMode = currentMode;
  presentScrollY = window.scrollY || window.pageYOffset || 0;
  presentSteps = viewer.presentSteps();
  presentIndex = 0;
  document.body.classList.add('present-mode');
  if (presentBar) presentBar.hidden = false;
  applyPresentStep();
  setTimeout(() => { if (viewer) viewer.resize(); }, 360);
}

function exitPresent() {
  if (!presentOn) return;
  presentOn = false;
  document.body.classList.remove('present-mode');
  if (presentBar) presentBar.hidden = true;
  if (viewer) {
    const back = presentPrevMode || 'explode';
    currentMode = back;
    // 非静默切换会顺带把镜头带回该层级的标准取景
    viewer.setMode(back);
  }
  renderOverview(currentCpu);
  syncModeButtons();
  // 讲解模式下页面被压成单屏，滚动位置会被浏览器夹到 0，
  // 退出后恢复进入前的滚动位置，否则会跳回首屏
  const backY = presentScrollY;
  const root = document.documentElement;
  const prevSB = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  window.scrollTo(0, backY);
  requestAnimationFrame(() => {
    window.scrollTo(0, backY);
    root.style.scrollBehavior = prevSB;
    if (viewer) viewer.resize();
  });
  scheduleBookmarkSave();
}

function nextPresent(step) {
  if (!presentOn || !presentSteps.length) return;
  presentIndex = (presentIndex + step + presentSteps.length) % presentSteps.length;
  applyPresentStep();
}

if (presentBtn) presentBtn.addEventListener('click', enterPresent);
if ($('#pb-prev')) $('#pb-prev').addEventListener('click', () => nextPresent(-1));
if ($('#pb-next')) $('#pb-next').addEventListener('click', () => nextPresent(1));
if ($('#pb-exit')) $('#pb-exit').addEventListener('click', exitPresent);

/* ---------------- 导览 ---------------- */

function runTourStep() {
  const step = tourSteps[tourIndex % tourSteps.length];
  if (!step || !viewer) return;
  viewer.presentStep(step.key);
  currentMode = viewer.mode;
  syncModeButtons();
  if (step.key === 'hotspot' || step.key === 'board-close') {
    const h = currentCpu.die.hotspots[0];
    if (h) renderHotspot(h);
  } else {
    renderOverview(currentCpu);
  }
}

function startTour() {
  if (!viewer || tourTimer) return;
  if (presentOn) exitPresent();
  if (compareOn) exitCompare();
  tourSteps = viewer.presentSteps();
  tourIndex = 0;
  document.body.classList.add('tour-on');
  if (tourBtn) {
    tourBtn.classList.add('on');
    tourBtn.textContent = '停止';
  }
  runTourStep();
  tourTimer = setInterval(() => {
    tourIndex = (tourIndex + 1) % tourSteps.length;
    runTourStep();
  }, 7000);
}

function stopTour() {
  if (tourTimer) {
    clearInterval(tourTimer);
    tourTimer = null;
  }
  document.body.classList.remove('tour-on');
  if (tourBtn) {
    tourBtn.classList.remove('on');
    tourBtn.textContent = '导览';
  }
}

if (tourBtn) {
  tourBtn.addEventListener('click', () => {
    if (tourTimer) stopTour(); else startTour();
  });
}

// 观众接管画面时停下自动巡游，避免镜头和鼠标抢方向
stage.addEventListener('pointerdown', (e) => {
  if (!tourTimer) return;
  if (e.target.closest('.stage-toolbar, .stage-actions, .compare-bar')) return;
  stopTour();
}, true);
stage.addEventListener('wheel', () => { if (tourTimer) stopTour(); }, { passive: true, capture: true });

/* ---------------- A/B 并排对比 ---------------- */

function updateCompareBar() {
  if (!compareBar) return;
  if (cbA) {
    cbA.textContent = 'A · ' + (compareA ? compareA.name : '—');
    cbA.classList.toggle('on', !!compareOn);
  }
  if (cbB) {
    cbB.textContent = 'B · ' + (compareB ? compareB.name : '从左侧列表选择');
    cbB.classList.toggle('on', !!compareOn);
  }
}

function markComparePicks() {
  $$('.cpu-item').forEach((el) => {
    const id = el.dataset.id;
    el.classList.toggle('active', !!compareA && id === compareA.id);
    el.classList.toggle('b-pick', compareOn && !!compareB && id === compareB.id);
  });
}

function ensureViewerB() {
  if (viewerB || !viewerClass) return;
  const mount = $('#viewer-mount-b');
  const layer = $('#hotspot-layer-b');
  if (!mount || !layer) return;
  try {
    viewerB = new viewerClass(mount, layer, {
      mirror: true,
      lowRes: true,
      active: false
    });
  } catch (err) {
    console.warn('[SILICON ATLAS] 对比画布初始化失败。', err);
    viewerB = null;
  }
}

// 右侧画布是镜像视图：每帧把主画布的相机状态同步过去，
// 两颗芯片始终同一机位、同一缩放
function startCompareSync() {
  if (compareRaf) return;
  const loop = () => {
    compareRaf = requestAnimationFrame(loop);
    if (!compareOn || !viewer || !viewerB) return;
    viewerB.mirrorFrom(viewer);
  };
  compareRaf = requestAnimationFrame(loop);
}

function stopCompareSync() {
  if (compareRaf) cancelAnimationFrame(compareRaf);
  compareRaf = 0;
}

function loadCompareB(cpu) {
  if (!viewerB) return;
  try {
    viewerB.setActive(true);
    viewerB.load(cpu);
    viewerB.setMode(currentMode, true);
    viewerB.mirrorFrom(viewer);
    if (bEmpty) bEmpty.hidden = true;
    if (stageTagB) {
      stageTagB.hidden = false;
      stageTagB.textContent = 'B · ' + cpu.name;
    }
  } catch (err) {
    console.warn('[SILICON ATLAS] 对比芯片加载失败。', err);
  }
  markComparePicks();
}

function enterCompare() {
  if (!viewer || !viewerClass) return;
  if (tourTimer) stopTour();
  if (presentOn) exitPresent();
  if (fsActive()) exitFs();
  compareOn = true;
  compareA = currentCpu;
  compareB = null;
  comparePrevView = viewer.getView();
  document.body.classList.add('compare-on');
  if (stageB) stageB.hidden = false;
  if (compareBar) compareBar.hidden = false;
  if (compareBtn) compareBtn.classList.add('on');
  if (stageTagA) {
    stageTagA.hidden = false;
    stageTagA.textContent = 'A · ' + compareA.name;
  }
  if (stageTagB) stageTagB.hidden = true;
  if (bEmpty) bEmpty.hidden = false;
  ensureViewerB();
  if (viewerB) {
    viewerB.setActive(true);
    viewerB.clearModel();
    viewerB.resize();
  }
  updateCompareBar();
  markComparePicks();
  // 等分栏布局生效后再按新的画幅取景，否则仍按单栏宽度计算
  requestAnimationFrame(() => {
    if (!compareOn) return;
    if (viewer) {
      viewer.resize();
      viewer.fitCompare();
    }
    if (viewerB) viewerB.resize();
    startCompareSync();
  });
  scheduleBookmarkSave();
}

function exitCompare() {
  if (!compareOn) return;
  // 对比全屏铺的是整块分屏，退出对比前先把全屏收掉，否则右侧画布隐藏后只剩一块被锁死
  if (fsActive()) exitFs();
  compareOn = false;
  stopCompareSync();
  document.body.classList.remove('compare-on');
  if (stageB) stageB.hidden = true;
  if (compareBar) compareBar.hidden = true;
  if (compareBtn) compareBtn.classList.remove('on');
  if (stageTagA) stageTagA.hidden = true;
  if (stageTagB) stageTagB.hidden = true;
  if (bEmpty) bEmpty.hidden = true;
  if (viewerB) {
    viewerB.clearModel();
    viewerB.setActive(false);
  }
  compareA = null;
  compareB = null;
  if (viewer) {
    viewer.resize();
    // 恢复进入对比前的取景，退出后不会停在拉远的分屏视角
    if (comparePrevView) {
      viewer.setView(comparePrevView);
      comparePrevView = null;
    }
  }
  updateCompareBar();
  markComparePicks();
  scheduleBookmarkSave();
}

function swapCompare() {
  if (!compareOn || !compareB || !viewer) return;
  const oldA = compareA;
  compareA = compareB;
  compareB = oldA;
  displayCpu(compareA, { keepView: true });
  loadCompareB(compareB);
  if (stageTagA) stageTagA.textContent = 'A · ' + compareA.name;
  updateCompareBar();
  markComparePicks();
}

if (compareBtn) {
  compareBtn.addEventListener('click', () => {
    if (compareOn) exitCompare(); else enterCompare();
  });
}
if ($('#cb-swap')) $('#cb-swap').addEventListener('click', swapCompare);
if ($('#cb-exit')) $('#cb-exit').addEventListener('click', exitCompare);

/* ---------------- 书签 ---------------- */

function scheduleBookmarkSave() {
  clearTimeout(bookmarkTimer);
  bookmarkTimer = setTimeout(saveBookmark, 600);
}

function saveBookmark() {
  if (!currentCpu) return;
  try {
    localStorage.setItem(BK_KEY, JSON.stringify({
      id: currentCpu.id,
      mode: currentMode,
      depth: depth,
      view: viewer ? viewer.getView() : null,
      t: Date.now()
    }));
  } catch (err) {
    // 隐私模式下 localStorage 不可写，忽略即可
  }
}

function readBookmark() {
  try {
    const raw = localStorage.getItem(BK_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

/* ---------------- 键盘 ---------------- */

document.addEventListener('keydown', (e) => {
  const tag = (e.target && e.target.tagName) || '';
  const typing = tag === 'INPUT' || tag === 'TEXTAREA';

  if (e.key === 'Escape') {
    if (fsFallback) { exitFs(); return; }
    if (presentOn) { exitPresent(); return; }
    if (compareOn) { exitCompare(); return; }
    if (tourTimer) { stopTour(); return; }
    if (viewer) {
      viewer.resetView();
      renderOverview(currentCpu);
    }
    return;
  }

  if (typing) return;

  if (presentOn) {
    if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault();
      nextPresent(1);
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      nextPresent(-1);
    }
    return;
  }

  if (compareOn && e.code === 'Space') {
    e.preventDefault();
    swapCompare();
  }
});

/* ---------------- 启动 ---------------- */

(async function boot() {
  const ok = await initViewer();
  if (!ok) fallback = createFallback();

  const bk = readBookmark();
  applyDepth(bk && bk.depth ? bk.depth : 'class');

  let first = CPUS[0];
  if (bk && bk.id) {
    const hit = CPUS.find((c) => c.id === bk.id);
    if (hit) first = hit;
  }
  displayCpu(first);

  // 续上上次的视图层级与镜头位置
  if (viewer && bk) {
    const isBoard = first.pkg && first.pkg.type === 'board';
    if (!isBoard && bk.mode && bk.mode !== 'explode') {
      viewer.setMode(bk.mode, true);
      currentMode = bk.mode;
    }
    if (bk.view) viewer.setView(bk.view);
    syncModeButtons();
  }

  if (!ok) {
    [presentBtn, tourBtn, compareBtn].forEach((b) => { if (b) b.hidden = true; });
  }

  if (!ok && location.protocol === 'file:') {
    const hint = $('.stage-hint');
    if (hint) hint.textContent = '2D 视图：拖拽平移 · 滚轮推近 · 点标记看区域（双击「启动预览.bat」可启用 3D）';
  }

  setTimeout(() => stage.classList.add('is-ready'), 600);
})();

})();
