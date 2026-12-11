/* ============================================================
   viewer.js — CPU 三维封装查看器
   · 基板 / 裸片 / 散热顶盖三层结构
   · 拆解、裸片两种视图
   · 裸片上的 HTML 热点标记，随相机投影
   ============================================================ */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const { renderDie, renderDieMetal, renderDieHeight, renderCellMap, luminanceToNormal, renderSubstrate, renderIhsLabel, renderBoard } = window.DieLayout;

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const sstep = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const DEFAULT_PKG = { type: 'lga', body: [45, 37.5], thick: 1.0, lid: 'metal', pins: 0, label: 'LGA-1700 · 45 × 37.5 mm · 金属盖板' };

/* ---------------- 版图浮雕 ----------------
   每种区块抬升成一块有厚度的台阶，块与块之间留出沟槽；
   存储类区块再用细边框围出子阵列，近景下能看到真实的层次与阴影。
   ------------------------------------------ */

const SLAB_H = {
  cpu: 0.058, alu: 0.052, dsp: 0.052, npu: 0.052, gpu: 0.05,
  control: 0.046, reg: 0.042, l3: 0.04, mem: 0.038, rom: 0.034,
  media: 0.038, fabric: 0.032, io: 0.03, phy: 0.028, clock: 0.03,
  pad: 0.016, bus: 0.012
};

function buildSlabs(cpu, dieW, dieD, baseY, hScale) {
  const side = { p: [], n: [], uv: [], i: [] };
  const top = { p: [], n: [], uv: [], i: [] };
  const pads = [];
  let maxH = 0;
  const inset = 0.0045;

  const addSide = (v0, v1, v2, v3, nx, ny, nz, tris) => {
    const o = side.p.length / 3;
    side.p.push(v0[0], v0[1], v0[2], v1[0], v1[1], v1[2], v2[0], v2[1], v2[2], v3[0], v3[1], v3[2]);
    for (let k = 0; k < 4; k++) side.n.push(nx, ny, nz);
    side.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let k = 0; k < tris.length; k++) side.i.push(o + tris[k]);
  };

  (cpu.die.blocks || []).forEach((b) => {
    const h = (SLAB_H[b.t] || 0.03) * hScale;
    const nx1 = b.x + inset, nx2 = b.x + b.w - inset;
    const ny1 = b.y + inset, ny2 = b.y + b.h - inset;
    if (nx2 - nx1 < 0.006 || ny2 - ny1 < 0.006) return;

    const x1 = nx1 * dieW - dieW / 2, x2 = nx2 * dieW - dieW / 2;
    const z1 = ny1 * dieD - dieD / 2, z2 = ny2 * dieD - dieD / 2;
    const y0 = baseY, y1 = baseY + h;
    maxH = Math.max(maxH, h);

    // 四个侧面
    addSide([x1, y1, z1], [x2, y1, z1], [x2, y0, z1], [x1, y0, z1], 0, 0, -1, [0, 1, 3, 1, 2, 3]);
    addSide([x2, y1, z2], [x1, y1, z2], [x1, y0, z2], [x2, y0, z2], 0, 0, 1, [0, 1, 3, 1, 2, 3]);
    addSide([x1, y1, z1], [x1, y0, z1], [x1, y1, z2], [x1, y0, z2], -1, 0, 0, [0, 1, 2, 2, 1, 3]);
    addSide([x2, y1, z1], [x2, y1, z2], [x2, y0, z2], [x2, y0, z1], 1, 0, 0, [0, 1, 3, 1, 2, 3]);

    // 顶面：UV 对齐整张版图，块内纹理与底层完全连续
    const o = top.p.length / 3;
    top.p.push(x1, y1, z1, x2, y1, z1, x2, y1, z2, x1, y1, z2);
    for (let k = 0; k < 4; k++) top.n.push(0, 1, 0);
    top.uv.push(nx1, 1 - ny1, nx2, 1 - ny1, nx2, 1 - ny2, nx1, 1 - ny2);
    top.i.push(o, o + 3, o + 1, o + 1, o + 3, o + 2);

    // 子阵列：细边框围出每一块 bank
    if (b.sub) {
      const cols = b.sub[0], rows = b.sub[1];
      const padH = 0.006 * hScale;
      const cw = (nx2 - nx1) / cols, ch = (ny2 - ny1) / rows;
      const t = Math.min(cw, ch) * 0.18;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const ax1 = nx1 + c * cw + cw * 0.06, ax2 = nx1 + (c + 1) * cw - cw * 0.06;
          const ay1 = ny1 + r * ch + ch * 0.06, ay2 = ny1 + (r + 1) * ch - ch * 0.06;
          const bars = [
            [ax1, ay1, ax2, ay1 + t],
            [ax1, ay2 - t, ax2, ay2],
            [ax1, ay1 + t, ax1 + t, ay2 - t],
            [ax2 - t, ay1 + t, ax2, ay2 - t]
          ];
          for (let k = 0; k < 4; k++) {
            const bar = bars[k];
            pads.push({
              x: ((bar[0] + bar[2]) / 2) * dieW - dieW / 2,
              z: ((bar[1] + bar[3]) / 2) * dieD - dieD / 2,
              w: Math.max(0.004, (bar[2] - bar[0]) * dieW),
              d: Math.max(0.004, (bar[3] - bar[1]) * dieD),
              y: y1,
              h: padH
            });
          }
          maxH = Math.max(maxH, h + padH);
        }
      }
    }
  });

  const positions = side.p.concat(top.p);
  const normals = side.n.concat(top.n);
  const uvs = side.uv.concat(top.uv);
  const offset = side.p.length / 3;
  const indices = side.i.concat(top.i.map((v) => v + offset));

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.addGroup(0, side.i.length, 0);
  geo.addGroup(side.i.length, top.i.length, 1);

  return { geometry: geo, pads: pads, maxH: maxH };
}

/* ---------------- 显微级互连浮雕 ----------------
   六层金属：M1 细走线、M2 横向、M3 纵向、M4 长高架、M5 电源主梁、M6 拱桥，
   层间用通孔与桥墩支起；高度、长度、走向都随机错落，近景才整体显形。
   ------------------------------------------------ */

const MICRO_LAYERS = [
  { color: 0x74899a, roughness: 0.44, metalness: 0.86 }, // M1
  { color: 0x93a8b6, roughness: 0.34, metalness: 0.92 }, // M2
  { color: 0x8298a8, roughness: 0.32, metalness: 0.92 }, // M3
  { color: 0x9d9282, roughness: 0.36, metalness: 0.9 },  // M4
  { color: 0xb08e5c, roughness: 0.38, metalness: 0.88 }, // M5
  { color: 0xc9a877, roughness: 0.34, metalness: 0.9 }   // M6
];

function buildMicroRelief(cpu, dieW, dieD, baseY, hScale) {
  const layers = [[], [], [], [], [], []];
  const blocks = cpu.die.blocks || [];
  const seed = cpu.seed || 1;
  let count = 0;
  // 桥架尺寸随裸片等比缩放，否则 4.5 mm 的小裸片上会堆出几微米粗的“钢梁”
  const sz = dieW / 6;
  const S = (v) => v * sz;

  blocks.forEach((b, bi) => {
    if (b.t === 'pad' || b.t === 'bus') return;
    const top = baseY + (SLAB_H[b.t] || 0.03) * hScale;
    const x1 = (b.x + 0.008) * dieW - dieW / 2;
    const x2 = (b.x + b.w - 0.008) * dieW - dieW / 2;
    const z1 = (b.y + 0.008) * dieD - dieD / 2;
    const z2 = (b.y + b.h - 0.008) * dieD - dieD / 2;
    const w = x2 - x1, d = z2 - z1;
    if (w < S(0.03) || d < S(0.03)) return;

    let a = (seed + bi * 7919) >>> 0;
    const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    // 桥墩：从上层垂到下层，把各层金属真正支成桥架，而不是贴在表面上
    const pier = (x, z, yTop, yBase, s) => {
      if (yTop - yBase <= 0) return;
      layers[1].push({ x, y: yBase, z, sx: s, sy: yTop - yBase, sz: s, ry: 0 });
      count++;
    };

    // M1：贴衬底的细走线，少量随机抬高成零星小桥，打破整齐的横平竖直
    const m1Step = Math.max(S(0.0046), d / 150);
    for (let z = z1 + m1Step * 0.5; z < z2; z += m1Step) {
      if (rnd() < 0.1) continue;
      const len = w * (0.28 + rnd() * 0.72);
      const sx = x1 + rnd() * (w - len);
      const lifted = rnd() < 0.1;
      layers[0].push({
        x: sx + len / 2, z,
        y: top + (lifted ? S(0.0044 + rnd() * 0.002) : S(0.0009 + rnd() * 0.0024)),
        sx: len, sy: S(0.0026), sz: S(0.0028), ry: 0
      });
      count++;
    }

    // M2：横向信号层，长度与高度都随机，桥面高低错落
    const m2Step = Math.max(S(0.0092), d / 88);
    for (let z = z1 + m2Step * 0.5; z < z2; z += m2Step) {
      if (rnd() < 0.14) continue;
      const len = w * (0.3 + rnd() * 0.65);
      const sx = x1 + rnd() * (w - len);
      const tall = rnd() < 0.22;
      layers[1].push({
        x: sx + len / 2, z,
        y: top + S(0.0042 + rnd() * 0.0042),
        sx: len, sy: S(tall ? 0.0072 : 0.004), sz: S(tall ? 0.0062 : 0.0046), ry: 0
      });
      count++;
      if (rnd() < 0.18) pier(sx + len * (0.15 + rnd() * 0.7), z, top + S(0.004), top + S(0.0006), S(0.003));
    }

    // M3：纵向走线，四分之一是 45° 斜切跨接
    const m3Step = Math.max(S(0.0102), w / 80);
    for (let x = x1 + m3Step * 0.5; x < x2; x += m3Step) {
      if (rnd() < 0.13) continue;
      const diag = rnd() < 0.24;
      let px = x, pz, len;
      if (diag) {
        // 45° 斜梁绕 Y 旋转后，横纵投影都是 len/√2。长度与落点都必须收在区块内，
        // 否则窄高区块上会伸出边界、跨过沟槽，看起来像一根悬空飞线
        const foot = Math.min(w, d) * (0.26 + rnd() * 0.24);
        len = foot * Math.SQRT2;
        px = x1 + foot / 2 + rnd() * Math.max(0.001, w - foot);
        pz = z1 + foot / 2 + rnd() * Math.max(0.001, d - foot);
      } else {
        len = d * (0.32 + rnd() * 0.6);
        pz = z1 + rnd() * Math.max(0.001, d - len) + len / 2;
      }
      layers[2].push({
        x: px, y: top + S(0.0098 + rnd() * 0.0052), z: pz,
        sx: S(diag ? 0.0038 : 0.0042), sy: S(0.0052), sz: len,
        ry: diag ? (rnd() < 0.5 ? Math.PI / 4 : -Math.PI / 4) : 0
      });
      count++;
    }

    // M4：贯通区块的长高架，底下按随机位置补 1~3 根桥墩
    const m4Step = Math.max(S(0.03), d / 17);
    for (let z = z1 + m4Step * 0.5; z < z2; z += m4Step) {
      if (rnd() < 0.14) continue;
      const len = w * (0.5 + rnd() * 0.5);
      const sx = x1 + rnd() * (w - len);
      const y = top + S(0.0152 + rnd() * 0.006);
      layers[3].push({ x: sx + len / 2, y, z, sx: len, sy: S(0.0046), sz: S(0.0058), ry: 0 });
      count++;
      const piers = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < piers; k++) {
        pier(sx + len * (0.1 + rnd() * 0.8), z, y, top + S(0.0006), S(0.0034));
      }
    }

    // M5：纵向电源主梁，最高的一层桥面
    const m5Step = Math.max(S(0.072), w / 8.5);
    for (let x = x1 + m5Step * 0.5; x < x2; x += m5Step) {
      const y = top + S(0.0245 + rnd() * 0.0065);
      layers[4].push({ x, y, z: (z1 + z2) / 2, sx: S(0.011 + rnd() * 0.005), sy: S(0.009), sz: d, ry: 0 });
      count++;
      const pierStep = Math.max(S(0.06), d / 9);
      for (let z = z1 + pierStep * 0.5; z < z2; z += pierStep) {
        pier(x, z, y, top + S(0.0008), S(0.0082));
      }
    }

    // M6：跨整块的拱桥，只在少数位置出现，拉开天际线的层次
    const m6Step = Math.max(S(0.15), w / 4);
    for (let x = x1 + m6Step * 0.5; x < x2; x += m6Step) {
      if (rnd() < 0.2) continue;
      const y = top + S(0.035 + rnd() * 0.009);
      layers[5].push({
        x, y, z: (z1 + z2) / 2,
        sx: S(0.0052), sy: S(0.0042), sz: d * (0.6 + rnd() * 0.4), ry: 0
      });
      count++;
      pier(x, z1 + d * 0.12, y, top + S(0.001), S(0.0042));
      pier(x, z2 - d * 0.12, y, top + S(0.001), S(0.0042));
    }

    // 通孔：层间随机打点
    const viaStep = Math.max(S(0.024), Math.min(w, d) / 18);
    for (let z = z1 + viaStep * 0.5; z < z2; z += viaStep) {
      for (let x = x1 + viaStep * 0.5; x < x2; x += viaStep) {
        if (rnd() < 0.62) continue;
        layers[1].push({ x, y: top + S(0.0092), z, sx: S(0.0044), sy: S(0.0048), sz: S(0.0044), ry: 0 });
        count++;
      }
    }
  });

  if (!count) return null;

  const group = new THREE.Group();
  const mats = [];
  const dummy = new THREE.Object3D();

  layers.forEach((list, i) => {
    if (!list.length) return;
    const style = MICRO_LAYERS[i];
    const mat = new THREE.MeshStandardMaterial({
      color: style.color,
      roughness: style.roughness,
      metalness: style.metalness,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      envMapIntensity: 1.0
    });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, list.length);
    // 实例包围球按单位盒子计算，近景推到边缘时会被误裁剪，直接关掉视锥剔除
    mesh.frustumCulled = false;
    list.forEach((it, k) => {
      dummy.position.set(it.x, it.y + it.sy / 2, it.z);
      dummy.rotation.set(0, it.ry || 0, 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    mats.push(mat);
  });

  return { group, mats };
}

/* ---------------- 衍射炫光 ----------------
   薄膜干涉的简化近似，模拟真实裸片：彩色只出现在铺了电路的区块上，
   沟槽、划片道保持暗沉；条纹由版图纹理与高频干涉共同产生，非常细密。
   uGlare 由相机角速度驱动，转动视角时色带随结构流动。
   材质全局复用，避免每次切换芯片都重新编译着色器。
   ------------------------------------------ */

const GLARE_BODY = `
  {
    vec3 gBase = diffuseColor.rgb;
    float gLum = dot(gBase, vec3(0.2126, 0.7152, 0.0722));
    // 只有真正铺了电路的区域才起炫光，基底与沟槽不参与
    float gStruct = smoothstep(0.008, 0.026, gLum);
    // 金属层细节的覆盖率，用来把条纹打碎成贴著走线的细纹
    float gFine = texture2D(uDetail, vMapUv).a;
    float gMask = clamp(gStruct * (0.4 + 2.2 * gFine), 0.0, 1.0);

    vec3 gV = normalize(vViewPosition);
    float gNdv = clamp(dot(normalize(normal), gV), 0.0, 1.0);
    float gFres = pow(1.0 - gNdv, 1.7);

    vec3 gW = normalize(cameraPosition - vGlarePos);
    float gAng = dot(gW, vec3(0.0, 1.0, 0.0));

    // 高频交叉条纹 + 区块本色 + 细节覆盖，三者叠加出细窄的干涉纹
    float gStripe = sin(vMapUv.x * 268.0 + vMapUv.y * 41.0)
                  + sin(vMapUv.y * 197.0 - vMapUv.x * 33.0);
    float gPhase = gAng * 7.5
                 + dot(gBase, vec3(120.0, 55.0, 78.0))
                 + gFine * 16.0
                 + gStripe * 0.55;
    vec3 gRain = 0.5 + 0.5 * cos(6.28318 * (gPhase + vec3(0.0, 0.31, 0.63)));

    float gAmp = (0.16 + 0.84 * gFres) * gMask * uGlare * uGlareBoost * 0.62;
    outgoingLight += gRain * gAmp;
  }
`;

/* ---------------- 纳米级版图细节 ----------------
   不再往视角中央贴一张“放大镜窗口”，而是在裸片表面按世界坐标直接生成
   当前尺度下的电路：金属布线 → 标准单元行 → 鳍片/栅极 → 单器件。
   细节画在真实的区块表面上，随镜头推近逐级接管，任何位置都有电路，
   也不会出现窗口边缘与周围断层的割裂感。
   ------------------------------------------------ */

const NANO_PARS = `
uniform vec4 uNanoW;
uniform float uNanoBump;
uniform sampler2D uCellMap;
uniform float uCellMix;

// 线宽与间距都以毫米为单位，pix 是当前像素覆盖的世界尺寸，用来做抗锯齿与亚像素淡出
float nanoLine(float c, float pix, float pitch, float halfW) {
  float f = fract(c / pitch);
  float dist = min(f, 1.0 - f) * pitch;
  float aa = pix * 0.9 + 1e-7;
  float line = 1.0 - smoothstep(halfW - aa, halfW + aa, dist);
  return line * smoothstep(1.15, 3.2, pitch / max(pix, 1e-7));
}

float nanoDot(vec2 c, float pitch, float radius, float pix) {
  vec2 d = abs(fract(c / pitch) - 0.5) * pitch;
  float r = length(d);
  float disc = 1.0 - smoothstep(radius - pix, radius + pix, r);
  return disc * smoothstep(1.6, 4.5, radius / max(pix, 1e-7));
}
`;

const NANO_BODY = `
  vec2 nP = mod(vGlarePos.xz, 0.5);
  float nPixX = max(fwidth(vGlarePos.x), 1e-7);
  float nPixZ = max(fwidth(vGlarePos.z), 1e-7);

  // 单元映射：按功能区块给出单元行方向、相位与密度，
  // 晶体管与局部互连跟着区块排布，不再是一张全片均匀网格
  vec4 cm = texture2D(uCellMap, vMapUv);
  float cellOn = cm.a * uCellMix;
  float cellDir = step(0.5, cm.g);
  float cellPhase = cm.b;
  float cellKind = cm.r;
  vec2 nL = mix(nP, nP.yx, cellDir);
  float pX = mix(nPixX, nPixZ, cellDir);
  float pZ = mix(nPixZ, nPixX, cellDir);
  // 区块内单元完整，布线通道只留一点底噪，避免出现生硬的空白方块
  float cellShape = smoothstep(0.02, 0.10, cellOn) * (0.45 + 0.55 * cellKind);
  float cellMask = mix(1.0, max(0.14, cellShape), uCellMix);

  float nCov = 0.0;
  float nCu = 0.0;

  if (uNanoW.x > 0.002) {
    float mH = nanoLine(nL.y + cellPhase * 0.0125, pZ, 0.0125, 0.0010);
    float mV = nanoLine(nL.x + 0.00625 + cellPhase * 0.0125, pX, 0.0125, 0.0010);
    float strap = nanoLine(nL.x + 0.0125 + cellPhase * 0.1, pX, 0.1, 0.0050);
    float via = nanoDot(nL + 0.00625 + cellPhase * 0.0125, 0.0125, 0.0006, max(pX, pZ));
    nCov += uNanoW.x * (mH * 0.75 + mV * 0.75 + strap * 0.85 + via * 0.6);
    nCu += uNanoW.x * strap * 0.85;
  }
  if (uNanoW.y > 0.002) {
    float rail = nanoLine(nL.y + cellPhase * 0.00125, pZ, 0.00125, 0.00009);
    float edge = nanoLine(nL.x + 0.0003125 + cellPhase * 0.000625, pX, 0.000625, 0.000012);
    float poly = nanoLine(nL.x + cellPhase * 0.00025, pX, 0.00025, 0.000030);
    float m2 = nanoLine(nL.x + 0.000125 + cellPhase * 0.0005, pX, 0.0005, 0.000040);
    nCov += uNanoW.y * cellMask * (rail * 0.8 + edge * 0.3 + poly * 0.7 + m2 * 0.55);
  }
  if (uNanoW.z > 0.002) {
    float fin = nanoLine(nL.y + cellPhase * 0.00004, pZ, 0.00004, 0.000011);
    float gate = nanoLine(nL.x + cellPhase * 0.00008, pX, 0.00008, 0.000015);
    float ct = nanoDot(nL + 0.00004 + cellPhase * 0.00004, 0.00008, 0.000014, max(pX, pZ));
    nCov += uNanoW.z * cellMask * (fin * 0.8 + gate * 0.9 + ct * 0.45);
  }
  if (uNanoW.w > 0.002) {
    float fin = nanoLine(nL.y + cellPhase * 0.00004, pZ, 0.00004, 0.000013);
    float gate = nanoLine(nL.x + cellPhase * 0.00008, pX, 0.00008, 0.000017);
    float ct = nanoDot(nL + 0.00004 + cellPhase * 0.00004, 0.00008, 0.000018, max(pX, pZ));
    float m0 = nanoLine(nL.x + 0.0004 + cellPhase * 0.00125, pX, 0.00125, 0.00006);
    nCov += uNanoW.w * cellMask * (fin + gate + ct * 0.7 + m0 * 0.5);
    nCu += uNanoW.w * cellMask * m0 * 0.5;
  }

  // 只在实际铺了电路的区块上起细节，划片道与基底保持干净
  float nBase = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float nMask = smoothstep(0.006, 0.032, nBase);
  nMask *= 0.55 + 0.85 * texture2D(uDetail, vMapUv).a;
  // 多层叠加走饱和并集，四层同时出现时也不会把表面冲成一片白
  float nK = (1.0 - exp(-nCov)) * nMask;
  float nH = clamp(nK * 0.62 + nCu * nMask * 0.5, 0.0, 1.0);

  // 只在有细节时提亮走线，nK 为 0 时保持底层版图原样
  diffuseColor.rgb *= 1.0 + 0.52 * nK;
  diffuseColor.rgb += vec3(0.14, 0.24, 0.28) * nK * 0.30
                    + vec3(0.32, 0.22, 0.12) * nCu * nMask * 0.22;
`;

const NANO_NORMAL = `
  {
    vec3 nViewPos = (viewMatrix * vec4(vGlarePos, 1.0)).xyz;
    vec3 nDX = dFdx(nViewPos);
    vec3 nDY = dFdy(nViewPos);
    vec3 nR1 = cross(nDY, normal);
    vec3 nR2 = cross(normal, nDX);
    float nDet = dot(nDX, nR1);
    vec3 nGrad = sign(nDet) * (dFdx(nH) * nR1 + dFdy(nH) * nR2);
    normal = normalize(abs(nDet) * normal - nGrad * uNanoBump);
  }
`;

function solidTexture(r, g, b, a) {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

// 未启用单元映射时的空贴图：所有芯片共用，不参与释放
const EMPTY_CELL_TEX = solidTexture(0, 0, 0, 0);

// 每个查看器实例持有独立的裸片材质：对比模式下两颗芯片要同时显示各自的版图，
// 共用一个材质会让后加载的贴图覆盖先加载的芯片
function createDieMaterial() {
  const uniforms = {
    uGlare: { value: 0 },
    uGlareBoost: { value: 1 },
    uDetail: { value: solidTexture(0, 0, 0, 0) },
    uDetailMix: { value: 0 },
    uNanoW: { value: new THREE.Vector4(0, 0, 0, 0) },
    uNanoBump: { value: 0.001 },
    uCellMap: { value: EMPTY_CELL_TEX },
    uCellMix: { value: 0 }
  };

  const mat = new THREE.MeshPhysicalMaterial({
    map: solidTexture(255, 255, 255, 255),
    normalMap: solidTexture(128, 128, 255, 255),
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughness: 0.34,
    metalness: 0.62,
    clearcoat: 0.3,
    clearcoatRoughness: 0.3,
    envMapIntensity: 0.85
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlare = uniforms.uGlare;
    shader.uniforms.uGlareBoost = uniforms.uGlareBoost;
    shader.uniforms.uDetail = uniforms.uDetail;
    shader.uniforms.uDetailMix = uniforms.uDetailMix;
    shader.uniforms.uNanoW = uniforms.uNanoW;
    shader.uniforms.uNanoBump = uniforms.uNanoBump;
    shader.uniforms.uCellMap = uniforms.uCellMap;
    shader.uniforms.uCellMix = uniforms.uCellMix;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGlarePos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlarePos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>',
        '#include <common>\nvarying vec3 vGlarePos;\nuniform float uGlare;\nuniform float uGlareBoost;\nuniform sampler2D uDetail;\nuniform float uDetailMix;' +
        NANO_PARS)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + NANO_BODY)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + NANO_NORMAL)
      .replace('#include <opaque_fragment>',
        GLARE_BODY +
        '\noutgoingLight += texture2D(uDetail, vMapUv).rgb * uDetailMix * 0.42;\n' +
        '#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'silicon-die-glare';

  return { mat, uniforms };
}

const LID_STYLE = {
  metal:   { color: 0xb6c0c8, metalness: 0.96, roughness: 0.3, env: 0.9, lightLabel: false },
  ceramic: { color: 0xd2d5cb, metalness: 0.05, roughness: 0.72, env: 0.26, lightLabel: false },
  plastic: { color: 0x171c1f, metalness: 0.14, roughness: 0.86, env: 0.2, lightLabel: true }
};

// 拆解标记里对引脚的叫法随封装类型变化
const PIN_NAMES = {
  dip: '引脚',
  pga: '针脚阵列',
  qfp: '鸥翼引脚',
  bga: '焊球阵列',
  lga: '触点阵列'
};

function roundedBoxGeometry(w, h, depth, radius) {
  const shape = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  const r = Math.min(radius, w / 2, h / 2);
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.07,
    bevelSegments: 3,
    curveSegments: 10
  });
  geo.center();
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  // 芯片正下方压暗的接触阴影：中心最深，向外柔和散开
  const rg = g.createRadialGradient(256, 256, 0, 256, 256, 238);
  rg.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  rg.addColorStop(0.52, 'rgba(0, 0, 0, 0.42)');
  rg.addColorStop(0.78, 'rgba(0, 0, 0, 0.14)');
  rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 512, 512);
  // 外圈冷光：底板把环境光反上来的一圈微弱亮边，让芯片不像是剪贴上去的
  const halo = g.createRadialGradient(256, 256, 118, 256, 256, 250);
  halo.addColorStop(0, 'rgba(90, 210, 255, 0)');
  halo.addColorStop(0.62, 'rgba(90, 220, 255, 0.16)');
  halo.addColorStop(0.85, 'rgba(60, 170, 210, 0.07)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 地面冷光池：芯片底部的环境反光，加法混合叠在接触阴影之上
function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  rg.addColorStop(0, 'rgba(110, 228, 255, 0.34)');
  rg.addColorStop(0.32, 'rgba(70, 190, 225, 0.17)');
  rg.addColorStop(0.62, 'rgba(40, 140, 175, 0.06)');
  rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 金属顶盖的拉丝纹理：一组细密横向划痕，同时用作粗糙度与凹凸
function brushedMetalMaps() {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d');
  g.fillStyle = '#8a8a8a';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2400; i++) {
    const y = Math.random() * S;
    const a = (0.02 + Math.random() * 0.1).toFixed(3);
    g.strokeStyle = (Math.random() < 0.5 ? 'rgba(255,255,255,' : 'rgba(0,0,0,') + a + ')';
    g.lineWidth = 0.6 + Math.random() * 1.4;
    const x0 = Math.random() * S;
    const len = S * (0.2 + Math.random() * 0.8);
    g.beginPath();
    g.moveTo(x0, y);
    g.lineTo(x0 + len, y + (Math.random() - 0.5) * 0.8);
    g.stroke();
  }
  const rough = new THREE.CanvasTexture(canvas);
  const bump = new THREE.CanvasTexture(canvas);
  // 挤出几何的顶面 UV 以形状坐标为单位，超出 0–1，必须重复包裹
  [rough, bump].forEach((tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
  });
  return { rough, bump };
}

export class CpuViewer {
  constructor(mount, hotspotLayer, opts = {}) {
    this.mount = mount;
    this.layer = hotspotLayer;
    this.tagLayer = opts.tagLayer || null;
    this.onSelect = opts.onSelect || function () {};
    this.cpu = null;
    this.model = null;
    this.markers = [];
    this.layers = null;
    this.layerTargets = {};
    this.layerClock = 0;
    this.layerTags = [];
    this.markerLayer = null;
    this.explodeSpread = 3;
    // 逐层展开的起始延迟：从上往下依次开合
    this.layerDelay = { lid: 0, die: 0.05, caps: 0.12, pins: 0.2, sub: 0, comp: 0 };
    this.mode = 'explode';
    this.fly = null;
    // 全屏进出时只缩放芯片本体，镜头保持不动
    this.chipScale = 1;
    this.chipScaleTween = null;
    this.fsChipScale = 1.14;
    this.fsApparent = null;
    this.fsSettleUntil = 0;
    // 全屏切换期间（含切换刚结束的尺寸稳定期）画布尺寸变化都要保持芯片视觉尺寸连续
    this.fsGuardUntil = 0;
    this.ihsTargetY = 4.6;
    this.ihsTargetZ = -0.8;
    this.ihsSeatedY = 0.44;
    this.ihsLift = 4.16;
    this.ihsShown = true;
    this.ihsOpacity = 1;
    this.lidMats = [];
    this.lidLabels = [];
    this.dieTopY = 0.14;
    this.slabTopY = 0.14;
    this.sceneScale = 1;
    this.pkg = DEFAULT_PKG;
    this.detailMix = null;
    this.detailOpacity = 0;
    this.microMats = [];
    this.microGroup = null;
    this.blocks = null;
    this.hScale = 1;
    this.dieMM = 6;
    this.zoomStamp = 0;
    this.onZoom = opts.onZoom || null;
    this.onViewChange = opts.onViewChange || null;
    this.glareLevel = 0.12;
    this.spin = 0;
    this.lastDir = new THREE.Vector3();
    this.hasDir = false;
    this.ownedTextures = [];
    // 每个实例独立的裸片材质与炫光 uniform，对比模式下两颗芯片互不覆盖
    this.dieMat = null;
    this.glareUniforms = null;
    // 镜像模式：B 画布不接收交互，相机由 A 每帧同步过来
    this.mirror = !!opts.mirror;
    this.active = opts.active !== false;
    this.lowRes = !!opts.lowRes;
    this.clock = new THREE.Clock();

    this.initScene();
    this.observeResize();

    this._tick = this._tick.bind(this);
    this.raf = requestAnimationFrame(this._tick);
  }

  initScene() {
    const w = this.mount.clientWidth || 800;
    const h = this.mount.clientHeight || 600;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    // 显示尺寸交给 CSS（100% 撑满挂载容器），这里只设绘图缓冲区
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.mount.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.03, 220);
    this.camera.position.set(0, 9.6, 16.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.2, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.minDistance = 0.006;
    this.controls.maxDistance = 36;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minPolarAngle = 0.12;
    this.controls.enablePan = true;
    this.controls.panSpeed = 0.7;
    this.controls.enableZoom = false;
    this.controls.rotateSpeed = 0.62;
    this.controls.zoomSpeed = 0.75;
    // 镜像画布只做展示，交互全部交给主画布
    if (this.mirror) this.controls.enabled = false;
    this.controls.addEventListener('start', () => {
      this.fly = null;
    });
    this.controls.addEventListener('end', () => {
      this.emitViewChange();
    });

    // 滚轮缩放需要先点击画面，避免抢占页面滚动
    this.rotating = false;
    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      this.controls.enableZoom = true;
      // 左键拖拽旋转期间冻结对焦点的自动跟随，旋转基准点才不会跟着跑
      if (e.button === 0) this.rotating = true;
    });
    const endDrag = () => { this.rotating = false; };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    this.mount.addEventListener('pointerleave', () => {
      this.controls.enableZoom = false;
    });

    // 环境光照
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;

    const hemi = new THREE.HemisphereLight(0x9fd8ff, 0x05080a, 0.85);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(7, 14, 9);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0x6fd8ff, 1.2);
    fill.position.set(-9, 7, -7);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0xffb070, 0.45);
    rim.position.set(2, -6, 9);
    this.scene.add(rim);

    this.group = new THREE.Group();
    this.scene.add(this.group);

    // 接地贴片：芯片下方的接触阴影 + 底板反光，尺寸随封装实际外形缩放
    this.glow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: glowTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.9
      })
    );
    this.glow.rotation.x = -Math.PI / 2;
    this.glow.position.y = -0.42;
    this.glow.renderOrder = 1;
    this.scene.add(this.glow);

    // 冷光池在阴影之前绘制，阴影压在上面，芯片才像真的落在地面上
    this.halo = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: haloTexture(),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.62
      })
    );
    this.halo.rotation.x = -Math.PI / 2;
    this.halo.position.y = -0.43;
    this.halo.renderOrder = 0;
    this.scene.add(this.halo);
  }

  observeResize() {
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.mount);
    this.resize();
  }

  // 容器的尺寸变化不一定都会触发 ResizeObserver（首屏布局、字体回流等），
  // 每帧对比一次，保证相机宽高比与画布始终一致，否则画面会被横向拉伸
  resize() {
    const w = this.mount.clientWidth;
    const h = this.mount.clientHeight;
    if (!w || !h) return;
    if (this._w === w && this._h === h) return;
    const prevH = this._h || h;
    this._w = w;
    this._h = h;
    const aspect = w / h;
    if (Math.abs(this.camera.aspect - aspect) > 0.001) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    // 只更新绘图缓冲区，显示尺寸始终由 CSS 100% 撑满容器。
    // 全屏时画布面积会翻数倍，按像素总量上限压低像素比，避免缓冲重分配与填充率过载掉帧
    const ratio = Math.min(
      Math.min(window.devicePixelRatio || 1, 2),
      Math.max(1, Math.sqrt(2.6e6 / (w * h)))
    );
    if (Math.abs(ratio - this.renderer.getPixelRatio()) > 0.01) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    // 全屏切换时画布尺寸会瞬间跳变。芯片缩放补间以「屏幕视觉尺寸」为单位，
    // 这里先把当前视觉尺寸按新旧高度换算回来，再把补间目标换算到新高度，
    // 保证切换当帧以及之后每一帧在屏幕上看到的芯片大小都是连续的
    const tw = this.chipScaleTween;
    const apparent = prevH * this.chipScale;
    if (tw && tw.fs) {
      this.chipScale = apparent / h;
      const to = h * tw.s1;
      if (Math.abs(to - tw.a1) > 1) {
        const k = Math.min(1, tw.t);
        this.chipScaleTween = {
          t: 0,
          dur: Math.max(0.2, tw.dur * (1 - k)),
          a0: apparent,
          a1: to,
          s1: tw.s1,
          fs: true
        };
      }
    } else if (this.fsApparent != null || performance.now() < this.fsGuardUntil) {
      if (Math.abs(h - prevH) / prevH < 0.15) {
        // 切换刚结束、浏览器仍在微调画布尺寸：保持芯片视觉尺寸不变，避免二次跳动
        this.chipScale = apparent / h;
        if (this.fsApparent != null) this.fsApparent = h * this.chipScale;
      } else {
        // 幅度超过 15% 视为真正的窗口缩放：结束稳定期，芯片随视口等比变化
        this.fsApparent = null;
        this.fsGuardUntil = 0;
      }
    }
  }

  /* ---------------- 模型 ---------------- */

  load(cpu) {
    this.clearModel();
    this.cpu = cpu;
    this.mode = 'explode';

    const pkg = cpu.pkg || DEFAULT_PKG;
    this.pkg = pkg;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    // 数据手册里的真实尺寸（mm）统一折算进场景：最长边固定 9.3 个单位。
    // 裸片与封装体保持真实比例，不再用固定百分比推导
    const realW = pkg.body[0];
    const realD = pkg.body[1];
    const k = 9.3 / Math.max(realW, realD);
    const bodyW = realW * k;
    const bodyD = realD * k;
    const thick = Math.max(0.14, (pkg.thick || 1) * k);
    const isBoard = pkg.type === 'board';
    const aspect = cpu.die.aspect || 1.3;

    this.displayK = k;
    this.sceneScale = 1;
    this.bodyW = bodyW;
    this.bodyD = bodyD;
    this.thickVal = thick;
    this.lidT = 0;
    // 分层拆解的纵向展开幅度，与顶盖抬升同一量级
    this.explodeSpread = THREE.MathUtils.clamp(Math.min(bodyW, bodyD) * 0.5, 1.4, 4.0);

    const model = new THREE.Group();
    // 结构化拆解用的分层容器：每层独立成组，拆解视图里各自沿 Y 轴上下移动
    const gSub = new THREE.Group();   // 封装基板 / 逻辑板本体
    const gDie = new THREE.Group();   // 裸片 + 版图浮雕 + 显微互连
    const gCaps = new THREE.Group();  // 去耦电容
    const gPins = new THREE.Group();  // 引脚 / 焊球 / 触点
    const gComp = new THREE.Group();  // 逻辑板上的分立元件

    /* ---- 底座：逻辑板 or 封装本体 ---- */
    if (isBoard) {
      const boardTex = new THREE.CanvasTexture(renderBoard(cpu, 2048));
      boardTex.colorSpace = THREE.SRGBColorSpace;
      boardTex.anisotropy = maxAniso;
      this.ownedTextures.push(boardTex);
      const boardTop = new THREE.MeshStandardMaterial({
        map: boardTex, roughness: 0.88, metalness: 0.14, envMapIntensity: 0.28
      });
      const boardSide = new THREE.MeshStandardMaterial({ color: 0x0c2419, roughness: 0.86, metalness: 0.12 });
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(bodyW, thick, bodyD),
        [boardSide, boardSide, boardTop, boardSide, boardSide, boardSide]
      );
      board.position.y = -thick / 2;
      gSub.add(board);
      this.organicBody = false;
      this.buildBoardParts(gComp, gSub, cpu, bodyW, bodyD, k);
    } else {
      // BGA/LGA/芯粒的底座才是有机基板；DIP/PGA/QFP 的本体是陶瓷或塑封料，
      // 画上焊盘阵列会变成“芯片底下垫了一块 PCB”的错误形态
      const organic = pkg.type === 'bga' || pkg.type === 'lga' || pkg.type === 'mcm';
      let topMat;
      let sideMat;
      if (organic) {
        const subTex = new THREE.CanvasTexture(renderSubstrate(1024));
        subTex.colorSpace = THREE.SRGBColorSpace;
        subTex.anisotropy = maxAniso;
        this.ownedTextures.push(subTex);
        topMat = new THREE.MeshStandardMaterial({
          map: subTex, roughness: 0.82, metalness: 0.18, envMapIntensity: 0.35
        });
        sideMat = new THREE.MeshStandardMaterial({ color: 0x0b1613, roughness: 0.9, metalness: 0.08 });
      } else {
        const ceramic = pkg.lid !== 'plastic';
        const bodyColor = new THREE.Color(ceramic ? 0x8d9089 : 0x14181a);
        topMat = new THREE.MeshStandardMaterial({
          color: bodyColor, roughness: 0.74, metalness: 0.1, envMapIntensity: 0.28
        });
        sideMat = new THREE.MeshStandardMaterial({
          color: bodyColor.clone().multiplyScalar(0.55), roughness: 0.82, metalness: 0.08
        });
      }
      const substrate = new THREE.Mesh(
        new THREE.BoxGeometry(bodyW, thick, bodyD),
        [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
      );
      substrate.position.y = -thick / 2;
      gSub.add(substrate);
      this.organicBody = organic;
    }

    /* ---- 裸片尺寸：取数据手册中的真实面积，按教学版图长宽比展开 ---- */
    let dieW;
    let dieD;
    let dieMM;
    if (isBoard) {
      // 逻辑板没有单颗裸片，整块板就是主体
      dieW = bodyW;
      dieD = bodyD;
      dieMM = realW;
    } else if (cpu.die.size) {
      dieW = cpu.die.size[0] * k;
      dieD = cpu.die.size[1] * k;
      dieMM = cpu.die.size[0];
    } else {
      const inner = Math.min(bodyW, bodyD);
      const ratio = pkg.type === 'dip' ? 0.30 : pkg.type === 'qfp' ? 0.38 : 0.55;
      dieW = inner * ratio;
      dieD = dieW / aspect;
      dieMM = dieW / k;
    }
    this.dieW = dieW;
    this.dieD = dieD;
    // 比例尺使用真实毫米：场景已被 displayK 归一化，dieMM 保留数据手册尺寸
    this.dieMM = dieMM;

    // 裸片厚度按真实硅片厚度折算（0.775 mm），随封装比例一起缩放
    const dieH = isBoard ? 0 : THREE.MathUtils.clamp(0.775 * k, 0.07, 0.2);
    const dieTopY = isBoard ? 0 : dieH;
    this.dieTopY = dieTopY;
    this.slabTopY = dieTopY;

    if (!isBoard) {
    // 裸片：高分辨率版图 + 由高度图推导的法线贴图，近景放大时保留金属浮雕
    // 自动生成的芯片数量多，贴图降一档以换取更快的切换速度；
    // 对比画布尺寸只有一半，再降一档，两张画布同时渲染也不至于爆显存
    const small = this.lowRes || window.innerWidth < 900;
    const hiRes = cpu.generated ? (small ? 2048 : 4096) : (small ? 3072 : 4096);
    const dieCanvas = renderDie(cpu, hiRes);
    const dieTex = new THREE.CanvasTexture(dieCanvas);
    dieTex.colorSpace = THREE.SRGBColorSpace;
    dieTex.anisotropy = maxAniso;

    // 法线来自专门的高度图：区块台阶、bank、走线、过孔各自有真实高差
    const nrmCanvas = luminanceToNormal(renderDieHeight(cpu, small ? 1024 : 2048), 3.2);
    const nrmTex = new THREE.CanvasTexture(nrmCanvas);
    nrmTex.colorSpace = THREE.NoColorSpace;
    nrmTex.anisotropy = maxAniso;

    // 细金属层不再贴在一张悬空的平面上，而是作为细节贴图直接叠在浮雕表面
    const detailRes = small ? (cpu.generated ? 1024 : 1536) : (cpu.generated ? 2048 : 3072);
    const detailTex = new THREE.CanvasTexture(renderDieMetal(cpu, detailRes));
    detailTex.colorSpace = THREE.SRGBColorSpace;
    detailTex.anisotropy = maxAniso;

    if (!this.dieMat) {
      const dm = createDieMaterial();
      this.dieMat = dm.mat;
      this.glareUniforms = dm.uniforms;
    }
    const dieSurface = this.dieMat;
    dieSurface.map = dieTex;
    dieSurface.normalMap = nrmTex;
    this.glareUniforms.uDetail.value = detailTex;
    this.glareUniforms.uDetailMix.value = 0;
    this.detailMix = this.glareUniforms.uDetailMix;
    this.detailOpacity = 0;
    this.ownedTextures.push(dieTex, nrmTex, detailTex);

    // 单元映射：默认对所有带版图区块的芯片启用，个别芯片可用 cells: false 关闭
    if (cpu.die && cpu.die.blocks && cpu.die.blocks.length && cpu.die.cells !== false) {
      const cellTex = new THREE.CanvasTexture(renderCellMap(cpu, small ? 512 : 1024));
      cellTex.colorSpace = THREE.NoColorSpace;
      cellTex.anisotropy = maxAniso;
      cellTex.minFilter = THREE.LinearMipmapLinearFilter;
      cellTex.magFilter = THREE.LinearFilter;
      this.glareUniforms.uCellMap.value = cellTex;
      this.glareUniforms.uCellMix.value = 1;
      this.ownedTextures.push(cellTex);
    } else {
      this.glareUniforms.uCellMap.value = EMPTY_CELL_TEX;
      this.glareUniforms.uCellMix.value = 0;
    }

    const dieSide = new THREE.MeshStandardMaterial({ color: 0x0a1216, roughness: 0.62, metalness: 0.5, envMapIntensity: 0.6 });
    const dieGeo = new THREE.BoxGeometry(dieW, dieH, dieD);
    const die = new THREE.Mesh(dieGeo, [dieSide, dieSide, dieSurface, dieSide, dieSide, dieSide]);
    die.position.y = dieH / 2;
    gDie.add(die);

    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(dieGeo),
      new THREE.LineBasicMaterial({ color: 0x35d6ee, transparent: true, opacity: 0.45 })
    );
    edge.position.y = dieH / 2;
    gDie.add(edge);

    /* ---- 版图浮雕：每个功能区抬升成台阶，存储子阵列再围出 bank 边框 ---- */
    // 台阶高度按裸片尺寸等比缩放：小裸片（如 8080 的 4.5 mm）不会出现夸张的高台
    const hScale = THREE.MathUtils.clamp(dieW / 6, 0.1, 1.15);
    const slabData = buildSlabs(cpu, dieW, dieD, dieTopY, hScale);
    this.slabTopY = dieTopY + slabData.maxH;

    const slabSideMat = new THREE.MeshStandardMaterial({
      color: 0x081419, roughness: 0.38, metalness: 0.72, envMapIntensity: 0.7
    });
    const slabs = new THREE.Mesh(slabData.geometry, [slabSideMat, dieSurface]);
    gDie.add(slabs);

    if (slabData.pads.length) {
      const padGeo = new THREE.BoxGeometry(1, 1, 1);
      const padMat = new THREE.MeshStandardMaterial({
        color: 0x0d2029, roughness: 0.34, metalness: 0.78, envMapIntensity: 0.8
      });
      const pads = new THREE.InstancedMesh(padGeo, padMat, slabData.pads.length);
      const dummy = new THREE.Object3D();
      slabData.pads.forEach((p, i) => {
        dummy.position.set(p.x, p.y + p.h / 2, p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(p.w, p.h, p.d);
        dummy.updateMatrix();
        pads.setMatrixAt(i, dummy.matrix);
      });
      gDie.add(pads);
    }

    /* ---- 显微级互连：近景才淡入的金属桥架 ---- */
    const micro = buildMicroRelief(cpu, dieW, dieD, dieTopY, hScale);
    this.microMats = micro ? micro.mats : [];
    this.microGroup = micro ? micro.group : null;
    if (micro) gDie.add(micro.group);

    // 裸片版图数据留给着色器与相机对焦使用
    this.blocks = cpu.die.blocks || [];
    this.hScale = hScale;

    /* ---- 引脚 / 焊球 / 焊盘 ---- */
    this.buildPins(gPins, pkg, bodyW, bodyD, thick);

    /* ---- 裸片周围的加强环（BGA 裸片封装） ---- */
    if (pkg.type === 'bga' && pkg.lid === 'none') {
      const ringMat = new THREE.MeshStandardMaterial({ color: 0x9aa4ab, metalness: 0.9, roughness: 0.36 });
      const bar = 0.34;
      const h = 0.1;
      const fw = dieW + bar * 2;
      const fd = dieD + bar * 2;
      const make = (w, d, x, z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), ringMat);
        m.position.set(x, h / 2, z);
        gDie.add(m);
      };
      make(fw, bar, 0, -(dieD / 2 + bar / 2));
      make(fw, bar, 0, dieD / 2 + bar / 2);
      make(bar, fd, -(dieW / 2 + bar / 2), 0);
      make(bar, fd, dieW / 2 + bar / 2, 0);
    }

    /* ---- 顶盖 ---- */
    const lidKind = pkg.lid || 'none';
    this.lidMats = [];
    this.lidLabels = [];
    // 顶盖升起的高度跟封装尺寸走，小封装（DIP/QFP）不至于被顶出画面
    this.ihsLift = THREE.MathUtils.clamp(Math.min(bodyW, bodyD) * 0.52, 1.6, 4.16);

    if (lidKind !== 'none') {
      const style = LID_STYLE[lidKind] || LID_STYLE.metal;
      const lidW = bodyW * 0.94;
      const lidD = bodyD * 0.94;
      const lidT = pkg.type === 'dip' ? 0.3 : 0.4;
      const radius = Math.min(lidW, lidD) * 0.06;

      const lidMat = new THREE.MeshPhysicalMaterial({
        color: style.color,
        metalness: style.metalness,
        roughness: style.roughness,
        envMapIntensity: style.env,
        transparent: true,
        opacity: 1
      });
      // 金属盖板加一层细密拉丝：高光沿一个方向散开，近景不再像一块光滑塑料
      if (lidKind === 'metal') {
        const bm = brushedMetalMaps();
        lidMat.roughnessMap = bm.rough;
        lidMat.roughness = Math.min(1, style.roughness * 2.1);
        lidMat.bumpMap = bm.bump;
        lidMat.bumpScale = 0.006;
        this.ownedTextures.push(bm.rough, bm.bump);
      }
      this.lidMats.push(lidMat);

      const lidGroup = new THREE.Group();
      // 整块盖板：芯粒封装同样由一块 IHS 覆盖全部 die，不拆分
      const lidGeo = roundedBoxGeometry(lidW, lidD, lidT, radius);
      lidGeo.computeBoundingBox();
      const lidMesh = new THREE.Mesh(lidGeo, lidMat);
      lidGroup.add(lidMesh);

      const lw = lidW * 0.8;
      const lh = lidD * 0.8;
      const labelTex = new THREE.CanvasTexture(renderIhsLabel(cpu, style.lightLabel, lw / lh));
      labelTex.colorSpace = THREE.SRGBColorSpace;
      labelTex.anisotropy = maxAniso;
      this.ownedTextures.push(labelTex);

      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(lw, lh),
        new THREE.MeshBasicMaterial({ map: labelTex, transparent: true, opacity: 0.82, depthWrite: false })
      );
      label.material.userData.baseOpacity = 0.82;
      label.rotation.x = -Math.PI / 2;
      // 盖板是带倒角的挤出体，贴片高度取几何真实顶面，避免被埋在盖板内部
      label.position.set(0, lidGeo.boundingBox.max.y + 0.008, 0);
      lidGroup.add(label);
      this.lidLabels.push(label);

      // 顶盖直接坐在封装体顶面：真实 IHS 底部压在基板上，而不是浮在裸片上方
      this.ihsSeatedY = lidT / 2 + 0.006;
      this.lidT = lidT;
      lidGroup.position.set(0, this.ihsSeatedY + this.ihsLift, -0.8 * this.sceneScale);
      model.add(lidGroup);
      this.ihs = lidGroup;
    } else {
      this.ihs = null;
      this.ihsSeatedY = dieTopY + 0.09;
    }

    /* ---- 无盖板封装：把芯片信息直接打在基板边缘 ---- */
    if (lidKind === 'none' && !isBoard) {
      const markAspect = 4.4;
      let mw = bodyW * 0.82;
      let mh = mw / markAspect;
      const dieHalf = this.dieD / 2;
      const avail = bodyD / 2 - dieHalf - bodyD * 0.045;
      if (mh > avail) {
        mh = Math.max(0.45, avail);
        mw = mh * markAspect;
      }
      const markTex = new THREE.CanvasTexture(renderIhsLabel(cpu, true, markAspect));
      markTex.colorSpace = THREE.SRGBColorSpace;
      markTex.anisotropy = maxAniso;
      this.ownedTextures.push(markTex);
      const mark = new THREE.Mesh(
        new THREE.PlaneGeometry(mw, mh),
        new THREE.MeshBasicMaterial({ map: markTex, transparent: true, opacity: 0.9, depthWrite: false })
      );
      mark.rotation.x = -Math.PI / 2;
      mark.position.set(0, 0.006, dieHalf + mh / 2 + bodyD * 0.014);
      gSub.add(mark);
    }

    this.ihsOpacity = 1;

    /* ---- 去耦电容（只在有空间的方形封装上摆） ---- */
    if (pkg.type === 'lga' || pkg.type === 'mcm') {
      const capGeo = new THREE.BoxGeometry(0.24, 0.1, 0.13);
      const capMat = new THREE.MeshStandardMaterial({ color: 0x7a5732, roughness: 0.55, metalness: 0.25 });
      const capCount = pkg.type === 'mcm' ? 44 : 64;
      const caps = new THREE.InstancedMesh(capGeo, capMat, capCount);
      const dummy = new THREE.Object3D();
      const halfW = bodyW / 2 - 0.55;
      const halfD = bodyD / 2 - 0.55;
      const safeX = dieW / 2 + 0.5;
      const safeZ = dieD / 2 + 0.5;
      let placed = 0;
      let guard = 0;
      while (placed < capCount && guard < 900) {
        guard++;
        const x = (Math.random() * 2 - 1) * halfW;
        const z = (Math.random() * 2 - 1) * halfD;
        if (Math.abs(x) < safeX && Math.abs(z) < safeZ) continue;
        dummy.position.set(x, 0.05, z);
        dummy.rotation.y = Math.random() < 0.5 ? 0 : Math.PI / 2;
        dummy.updateMatrix();
        caps.setMatrixAt(placed, dummy.matrix);
        placed++;
      }
      caps.count = placed;
      gCaps.add(caps);
    }
    }

    // 分层容器统一挂到模型根节点：拆解时各组独立位移
    model.add(gSub, gDie, gCaps, gPins, gComp);
    this.layers = { sub: gSub, die: gDie, caps: gCaps, pins: gPins, comp: gComp };
    this.markerLayer = isBoard ? gComp : gDie;
    this.layerTargets = { sub: 0, die: 0, caps: 0, pins: 0, comp: 0 };

    this.model = model;
    model.scale.setScalar(this.chipScale);
    this.group.add(model);

    this.glowBaseY = isBoard ? -0.34 : -(thick / 2) - 0.1;
    // 贴片略大于封装外形，阴影核心正好落在芯片正下方，边缘与反光晕开
    this.groundW = bodyW * 2.0;
    this.groundD = bodyD * 2.0;
    this.haloW = bodyW * 2.1;
    this.haloD = bodyD * 2.1;
    this.glow.position.y = this.glowBaseY * this.chipScale;
    this.glow.scale.set(this.groundW * this.chipScale, this.groundD * this.chipScale, 1);
    if (this.halo) {
      this.halo.position.y = (this.glowBaseY - 0.01) * this.chipScale;
      this.halo.scale.set(this.haloW * this.chipScale, this.haloD * this.chipScale, 1);
    }

    this.buildMarkers(cpu);
    this.buildLayerTags(cpu);
    this.setMode('explode', true);
    this.resetView(true);
  }

  /* ---------------- 引脚 / 焊球 / 焊盘 ---------------- */

  buildPins(model, pkg, bodyW, bodyD, thick) {
    const pins = pkg.pins || 0;
    const k = this.displayK || 0.2;
    const metal = new THREE.MeshStandardMaterial({ color: 0xc6ccd0, metalness: 0.95, roughness: 0.34 });
    const dummy = new THREE.Object3D();

    if (pkg.type === 'dip' && pins > 0) {
      const per = Math.max(4, Math.round(pins / 2));
      // 引脚按 2.54 mm 间距排布，长度按真实约 2.6 mm 折算
      const pinLen = Math.max(0.2, 2.6 * k);
      const geo = new THREE.BoxGeometry(Math.max(0.05, 0.5 * k), pinLen, Math.max(0.08, 0.9 * k));
      const mesh = new THREE.InstancedMesh(geo, metal, per * 2);
      const span = (per - 1) * 2.54 * k;
      for (let i = 0; i < per; i++) {
        const x = -span / 2 + (per === 1 ? 0 : (span / (per - 1)) * i);
        for (let s = 0; s < 2; s++) {
          dummy.position.set(x, -thick / 2 - pinLen / 2 + 0.08, (s ? 1 : -1) * (bodyD / 2 + 0.7 * k));
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i * 2 + s, dummy.matrix);
        }
      }
      model.add(mesh);
      return;
    }

    if (pkg.type === 'pga' && pins > 0) {
      // 针栅阵列按真实阵列尺寸生成：132 针是 14 × 14 阵列、内部 8 × 8 无针
      const grid = { 84: 10, 132: 14, 169: 13, 256: 16, 413: 21, 431: 23 }[pins] || Math.ceil(Math.sqrt(pins));
      const hole = pins === 132 ? 8 : 0;
      const r = THREE.MathUtils.clamp(0.25 * k, 0.032, 0.075);
      const pinLen = Math.max(0.16, 2.5 * k);
      const geo = new THREE.CylinderGeometry(r, r, pinLen, 6);
      const spanX = (grid - 1) * 2.54 * k;
      const spanZ = (grid - 1) * 2.54 * k;
      const total = grid * grid - (hole ? Math.pow(grid - hole * 2, 2) : 0);
      const mesh = new THREE.InstancedMesh(geo, metal, total);
      let n = 0;
      for (let i = 0; i < grid; i++) {
        for (let j = 0; j < grid; j++) {
          if (hole && i >= hole && i < grid - hole && j >= hole && j < grid - hole) continue;
          dummy.position.set(
            -spanX / 2 + (grid > 1 ? (spanX / (grid - 1)) * i : 0),
            -thick / 2 - pinLen / 2 + 0.06,
            -spanZ / 2 + (grid > 1 ? (spanZ / (grid - 1)) * j : 0)
          );
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(n++, dummy.matrix);
        }
      }
      mesh.count = n;
      model.add(mesh);
      return;
    }

    if (pkg.type === 'qfp' && pins > 0) {
      const per = Math.max(4, Math.round(pins / 4));
      const geo = new THREE.BoxGeometry(0.08, 0.09, 0.44);
      const mesh = new THREE.InstancedMesh(geo, metal, per * 4);
      const spanX = bodyW * 0.86;
      const spanZ = bodyD * 0.86;
      const outX = bodyW / 2 + 0.16;
      const outZ = bodyD / 2 + 0.16;
      let n = 0;
      for (let i = 0; i < per; i++) {
        const t = per === 1 ? 0 : -0.5 + i / (per - 1);
        // 南北两侧：引脚沿 Z 向外
        for (let s = 0; s < 2; s++) {
          dummy.position.set(t * spanX, -thick / 2 + 0.02, (s ? 1 : -1) * outZ);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(n++, dummy.matrix);
        }
        // 东西两侧：旋转 90°
        for (let s = 0; s < 2; s++) {
          dummy.position.set((s ? 1 : -1) * outX, -thick / 2 + 0.02, t * spanZ);
          dummy.rotation.set(0, Math.PI / 2, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(n++, dummy.matrix);
        }
      }
      model.add(mesh);
      return;
    }

    if (pkg.type === 'bga') {
      // 焊球按 0.8 mm 级间距铺满整个底面
      const side = 32;
      const geo = new THREE.SphereGeometry(Math.max(0.045, 0.4 * k), 8, 6);
      const ballMat = new THREE.MeshStandardMaterial({ color: 0xd4dbe0, metalness: 0.9, roughness: 0.26 });
      const mesh = new THREE.InstancedMesh(geo, ballMat, side * side);
      const spanX = bodyW * 0.86;
      const spanZ = bodyD * 0.86;
      for (let i = 0; i < side; i++) {
        for (let j = 0; j < side; j++) {
          dummy.position.set(
            -spanX / 2 + (spanX / (side - 1)) * i,
            -thick / 2 - 0.03,
            -spanZ / 2 + (spanZ / (side - 1)) * j
          );
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i * side + j, dummy.matrix);
        }
      }
      model.add(mesh);
      return;
    }

    if (pkg.type === 'lga') {
      // LGA-1700 的触点阵列：约 1 mm 间距，整面铺满 40 × 33 个焊盘
      const cols = 40;
      const rows = 33;
      const geo = new THREE.BoxGeometry(Math.max(0.05, 0.5 * k), 0.03, Math.max(0.05, 0.5 * k));
      const padMat = new THREE.MeshStandardMaterial({ color: 0xc9a463, metalness: 0.9, roughness: 0.32 });
      const mesh = new THREE.InstancedMesh(geo, padMat, cols * rows);
      const spanX = bodyW * 0.88;
      const spanZ = bodyD * 0.86;
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          dummy.position.set(
            -spanX / 2 + (spanX / (cols - 1)) * i,
            -thick / 2 - 0.012,
            -spanZ / 2 + (spanZ / (rows - 1)) * j
          );
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i * rows + j, dummy.matrix);
        }
      }
      model.add(mesh);
    }
  }

  /* ---- 逻辑板：按功能区块铺分立元件，避免只剩一块空 PCB ---- */
  buildBoardParts(model, baseModel, cpu, bodyW, bodyD, k) {
    const blocks = (cpu.die && cpu.die.blocks) || [];
    let seed = 24601 + (cpu.id ? cpu.id.length * 131 : 0) + (cpu.seed || 0);
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed % 100000) / 100000;
    };

    const dips = [];
    const pins = [];
    const cans = [];
    const resistors = [];
    const caps = [];

    const step = Math.max(0.5, 12 * k);
    const dipW = 19 * k;
    const dipD = 6.4 * k;
    const dipH = 3.2 * k;

    blocks.forEach((b) => {
      if (b.t === 'bus' || b.t === 'pad') return;
      const x0 = (b.x - 0.5) * bodyW;
      const z0 = (b.y - 0.5) * bodyD;
      const bw = b.w * bodyW;
      const bh = b.h * bodyD;
      const cols = Math.max(1, Math.floor(bw / step));
      const rows = Math.max(1, Math.floor(bh / step));
      const cw = bw / cols;
      const ch = bh / rows;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = x0 + (c + 0.5) * cw;
          const z = z0 + (r + 0.5) * ch;
          const rot = rnd() < 0.5 ? 0 : Math.PI / 2;
          const roll = rnd();
          const room = Math.min(cw, ch);

          if (roll < 0.48 && room > dipD * 1.1) {
            const along = rot ? ch : cw;
            const across = rot ? cw : ch;
            const w = Math.min(dipW, along * 0.9);
            const d = Math.min(dipD, across * 0.86);
            dips.push({ x, z, rot, w, d });
            for (let i = 0; i < 7; i++) {
              const lx = (i / 6 - 0.5) * w * 0.76;
              [-1, 1].forEach((side) => {
                const lz = side * d * 0.5;
                pins.push({
                  x: x + (rot ? lz : lx),
                  z: z + (rot ? -lx : lz),
                  rot
                });
              });
            }
          } else if (roll < 0.72) {
            cans.push({ x, z, r: Math.min(4.8 * k, room * 0.3), h: 4 * k });
          } else if (roll < 0.9) {
            resistors.push({ x, z, rot, w: Math.min(9.5 * k, room * 0.6), h: 2.5 * k });
          } else {
            caps.push({ x, z, r: Math.min(4 * k, room * 0.26), h: 7 * k });
          }
        }
      }
    });

    const dummy = new THREE.Object3D();
    const addInstanced = (geo, mat, items, place) => {
      if (!items.length) return;
      const mesh = new THREE.InstancedMesh(geo, mat, items.length);
      mesh.frustumCulled = false;
      items.forEach((it, i) => {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        place(dummy, it);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      model.add(mesh);
    };

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const canGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
    const capGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);

    addInstanced(boxGeo, new THREE.MeshStandardMaterial({ color: 0x101317, roughness: 0.62, metalness: 0.18 }), dips, (d, it) => {
      d.position.set(it.x, dipH / 2 + 0.01, it.z);
      d.rotation.y = it.rot;
      d.scale.set(it.w, dipH, it.d);
    });
    addInstanced(boxGeo, new THREE.MeshStandardMaterial({ color: 0xb7c0c6, roughness: 0.34, metalness: 0.86 }), pins, (d, it) => {
      d.position.set(it.x, 0.014, it.z);
      d.rotation.y = it.rot;
      d.scale.set(0.035, 0.03, Math.max(0.06, dipD * 0.55));
    });
    addInstanced(canGeo, new THREE.MeshStandardMaterial({ color: 0xaeb7bd, roughness: 0.3, metalness: 0.88 }), cans, (d, it) => {
      d.position.set(it.x, it.h / 2, it.z);
      d.scale.set(it.r * 2, it.h, it.r * 2);
    });
    addInstanced(boxGeo, new THREE.MeshStandardMaterial({ color: 0xc2a173, roughness: 0.68, metalness: 0.1 }), resistors, (d, it) => {
      d.position.set(it.x, it.h / 2 + 0.006, it.z);
      d.rotation.y = it.rot;
      d.scale.set(it.w, it.h, Math.max(0.1, it.w * 0.42));
    });
    addInstanced(capGeo, new THREE.MeshStandardMaterial({ color: 0x2f5f96, roughness: 0.5, metalness: 0.2 }), caps, (d, it) => {
      d.position.set(it.x, it.h / 2, it.z);
      d.scale.set(it.r * 2, it.h, it.r * 2);
    });

    // 板边金手指与四角螺钉
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xc8a35f, roughness: 0.32, metalness: 0.92 });
    const edgeDepth = Math.max(0.06, 2.4 * k);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.86, 0.022, edgeDepth), goldMat);
    edge.position.set(0, 0.011, bodyD / 2 - edgeDepth * 0.7);
    baseModel.add(edge);

    const screwGeo = new THREE.CylinderGeometry(Math.max(0.05, 2.2 * k), Math.max(0.05, 2.2 * k), 0.05, 12);
    const screwMat = new THREE.MeshStandardMaterial({ color: 0x9aa3a9, roughness: 0.35, metalness: 0.9 });
    [[0.035, 0.035], [0.965, 0.035], [0.035, 0.9], [0.965, 0.9]].forEach((p) => {
      const m = new THREE.Mesh(screwGeo, screwMat);
      m.position.set((p[0] - 0.5) * bodyW, 0.025, (p[1] - 0.5) * bodyD);
      baseModel.add(m);
    });
  }

  buildMarkers(cpu) {
    this.layer.innerHTML = '';
    this.markers = [];
    const dieW = this.dieW;
    const dieD = this.dieD;
    // 逻辑板上元件有实际高度，标记要抬到元件顶面之上，否则会被埋在元件里
    const markerY = (this.pkg && this.pkg.type === 'board') ? 0.46 : this.slabTopY + 0.03;

    cpu.die.hotspots.forEach((h) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'hotspot';
      el.setAttribute('aria-label', h.title);
      el.innerHTML =
        '<span class="hs-ring"></span><span class="hs-core"></span>' +
        '<span class="hs-label">' + h.label + '</span>';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.focus(h);
        this.onSelect(h);
        this.layer.querySelectorAll('.hotspot').forEach((n) => n.classList.remove('active'));
        el.classList.add('active');
      });
      this.layer.appendChild(el);

      this.markers.push({
        el,
        h,
        pos: new THREE.Vector3((h.u - 0.5) * dieW, markerY, (h.v - 0.5) * dieD)
      });
    });
  }

  /* ---- 拆解标记：给每一层贴一个 3D 投影标签 ---- */
  buildLayerTags(cpu) {
    const host = this.tagLayer;
    if (!host) return;
    host.innerHTML = '';
    this.layerTags = [];
    if (!this.layers) return;

    const pkg = this.pkg || DEFAULT_PKG;
    const isBoard = pkg.type === 'board';
    const lidKind = pkg.lid || 'none';
    const x = this.bodyW / 2 + 0.35;
    const z = this.bodyD / 2 * 0.9;

    const defs = [];
    if (isBoard) {
      defs.push({ key: 'comp', name: '分立元件', en: 'PCB', y: 0.5 });
    } else {
      if (lidKind !== 'none') defs.push({ key: 'lid', name: '散热顶盖', en: 'IHS', y: 0 });
      defs.push({ key: 'die', name: '裸片', en: 'DIE', y: this.slabTopY });
      if (this.layers.caps && this.layers.caps.children.length) {
        defs.push({ key: 'caps', name: '去耦电容', en: 'CAPS', y: 0.12 });
      }
      defs.push({
        key: 'sub',
        name: this.organicBody ? '封装基板' : '封装本体',
        en: this.organicBody ? 'SUBSTRATE' : 'BODY',
        y: 0
      });
      if (this.layers.pins && this.layers.pins.children.length) {
        defs.push({
          key: 'pins',
          name: PIN_NAMES[pkg.type] || '引脚',
          en: 'PINS',
          y: -this.thickVal / 2 - 0.2
        });
      }
    }

    defs.forEach((d, i) => {
      const el = document.createElement('div');
      el.className = 'layer-tag';
      el.innerHTML =
        '<span class="lt-line"></span>' +
        '<span class="lt-chip">' +
          '<span class="lt-idx">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<span class="lt-name">' + d.name + '</span>' +
          '<span class="lt-en">' + d.en + '</span>' +
        '</span>';
      host.appendChild(el);
      this.layerTags.push({ el, key: d.key, baseY: d.y, x, z });
    });
  }

  updateLayerTags() {
    if (!this.layerTags.length) return;
    const rect = this.mount.getBoundingClientRect();
    const v = new THREE.Vector3();
    const on = this.mode === 'explode';
    let lastPy = -Infinity;

    for (let i = 0; i < this.layerTags.length; i++) {
      const t = this.layerTags[i];
      let y;
      let z = t.z;
      if (t.key === 'lid') {
        if (!this.ihs) { t.el.style.opacity = '0'; continue; }
        y = this.ihs.position.y + this.lidT / 2 + 0.02;
        z += this.ihs.position.z;
      } else {
        const g = this.layers && this.layers[t.key];
        y = t.baseY + (g ? g.position.y : 0);
      }

      const cs = this.chipScale;
      v.set(t.x * cs, y * cs, z * cs).project(this.camera);
      const rawX = (v.x * 0.5 + 0.5) * rect.width;
      let py = (-v.y * 0.5 + 0.5) * rect.height;
      // 相邻层在屏幕上可能挤在一起：保底间距，避免文字互相压住
      if (py < lastPy + 30) py = lastPy + 30;
      py = THREE.MathUtils.clamp(py, 24, Math.max(24, rect.height - 20));
      lastPy = py;
      // 舞台会裁掉溢出内容：标签左端夹在可视范围内，避免整条被切掉
      const px = THREE.MathUtils.clamp(rawX, 8, Math.max(8, rect.width - 170));
      let op = on ? 1 : 0;
      if (t.key === 'lid') op *= this.ihsOpacity;
      const vis = v.z < 1 && px > -80 && px < rect.width + 80 && py > -50 && py < rect.height + 50;
      t.el.style.transform = 'translate(' + px.toFixed(1) + 'px,' + py.toFixed(1) + 'px) translateY(-50%)';
      t.el.style.opacity = vis ? op.toFixed(2) : '0';
    }
  }

  clearModel() {
    if (this.model) {
      this.group.remove(this.model);
      const shared = this.dieMat ? [this.dieMat] : [];
      this.model.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            if (shared.indexOf(m) === -1) m.dispose();
          });
        }
      });
      this.model = null;
    }
    // 先把 uniform 指回共享空贴图，再释放本芯片的贴图，避免采样已释放的纹理
    if (this.glareUniforms) {
      this.glareUniforms.uNanoW.value.set(0, 0, 0, 0);
      this.glareUniforms.uCellMap.value = EMPTY_CELL_TEX;
      this.glareUniforms.uCellMix.value = 0;
    }
    (this.ownedTextures || []).forEach((t) => t.dispose());
    this.ownedTextures = [];
    this.detailMix = null;
    this.detailOpacity = 0;
    this.microMats = [];
    this.microGroup = null;
    this.blocks = null;
    this.ihs = null;
    this.lidMats = [];
    this.lidLabels = [];
    this.layers = null;
    this.layerTargets = {};
    this.layerTags = [];
    this.markerLayer = null;
    if (this.tagLayer) this.tagLayer.innerHTML = '';
    this.layer.innerHTML = '';
    this.markers = [];
  }

  /* ---------------- 视图控制 ---------------- */

  setMode(mode, silent) {
    // 逻辑板没有单颗裸片，裸片视图退化为拆解视图
    if (this.pkg && this.pkg.type === 'board' && mode === 'die') mode = 'explode';
    this.mode = mode;
    const lift = this.ihsLift;
    const s = this.sceneScale || 1;
    const spread = this.explodeSpread || 3;
    const isBoard = this.pkg && this.pkg.type === 'board';

    if (mode === 'full') {
      this.ihsTargetY = this.ihsSeatedY;
      this.ihsTargetZ = 0;
      // 只有被顶盖盖住的芯片才需要在完整视图里收起热点
      this.layer.classList.toggle('hidden', !!this.ihs);
    } else {
      this.ihsTargetY = this.ihsSeatedY + lift;
      this.ihsTargetZ = -0.8 * s;
      this.layer.classList.remove('hidden');
    }
    this.ihsShown = mode !== 'die';

    // 分层位移目标：拆解时从上到下逐层拉开，其余视图全部归位
    if (this.layerTargets) {
      if (!isBoard && mode === 'explode') {
        this.layerTargets.die = spread * 0.46;
        this.layerTargets.caps = spread * 0.16;
        this.layerTargets.pins = -spread * 0.52;
      } else {
        this.layerTargets.die = 0;
        this.layerTargets.caps = 0;
        this.layerTargets.pins = 0;
      }
      this.layerTargets.sub = 0;
      this.layerTargets.comp = 0;
    }
    // 重新计时，让各层按 delay 依次开合
    this.layerClock = 0;

    if (!silent) {
      if (mode === 'die') {
        // 裸片视图按裸片自身尺寸取景：小裸片（4.5 mm）不会被当成大芯片拍成一个小点
        const dd = Math.max(this.dieW || 4, this.dieD || 4);
        this.flyTo(
          new THREE.Vector3(0, dd * 1.35, dd * 1.32),
          new THREE.Vector3(0, this.dieTopY + dd * 0.02, 0),
          0.9
        );
      } else if (mode === 'full') {
        this.flyTo(new THREE.Vector3(0, 9.4 * s, 16.0 * s), new THREE.Vector3(0, 0.6 * s, 0), 0.9);
      } else {
        this.resetView();
      }
    }
  }

  resetView(instant) {
    const s = this.sceneScale || 1;
    // 拆解视图的纵向跨度更大，镜头相应拉远并抬高，保证引脚与顶盖都留在画面内
    const exploded = this.mode === 'explode';
    const spread = this.explodeSpread || 3;
    const pos = exploded
      ? new THREE.Vector3(0, (9.6 + spread * 0.45) * s, (16.2 + spread * 1.15) * s)
      : new THREE.Vector3(0, 9.6 * s, 16.2 * s);
    const target = new THREE.Vector3(0, (exploded ? spread * 0.4 : 1.2) * s, 0);
    if (instant) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.fly = null;
    } else {
      this.flyTo(pos, target, 0.9);
    }
    this.layer.querySelectorAll('.hotspot').forEach((n) => n.classList.remove('active'));
  }

  focus(h) {
    const x = (h.u - 0.5) * this.dieW;
    const z = (h.v - 0.5) * this.dieD;
    const target = new THREE.Vector3(x, this.surfaceTopAt(x, z), z);
    if (this.pkg && this.pkg.type === 'board') {
      target.y = 0.2;
    } else if (this.markerLayer) {
      // 拆解视图里裸片被抬起，热点与对焦目标要跟着这一层走
      target.y += this.markerLayer.position.y;
    }
    const dir = new THREE.Vector3(0.18, 0.92, 0.72).normalize();
    // 镜头距离按裸片尺寸折算，小裸片也能真正推近到区块表面；逻辑板按板宽取近景
    const dd = Math.max(this.dieW || 6, this.dieD || 6);
    const dist = (this.pkg && this.pkg.type === 'board')
      ? Math.max(2.2, dd * 0.42)
      : Math.max(0.18, dd * (0.85 + (h.zoom - 5) * 0.12));
    const pos = target.clone().add(dir.multiplyScalar(dist));
    this.flyTo(pos, target, 0.95);
  }

  // 目标点落在哪个功能区的顶面上：深倍率下相机对焦与表面细节才对得准
  surfaceTopAt(x, z) {
    if (!this.blocks || !this.dieW) return this.slabTopY;
    const u = x / this.dieW + 0.5;
    const v = z / this.dieD + 0.5;
    let h = 0;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      if (u >= b.x && u <= b.x + b.w && v >= b.y && v <= b.y + b.h) {
        const bh = SLAB_H[b.t] || 0.03;
        if (bh > h) h = bh;
      }
    }
    return this.dieTopY + h * this.hScale;
  }

  flyTo(pos, target, dur) {
    this.fly = {
      t: 0,
      dur: dur || 0.9,
      fromP: this.camera.position.clone(),
      toP: pos.clone(),
      fromT: this.controls.target.clone(),
      toT: target.clone()
    };
  }

  emitViewChange() {
    if (this.onViewChange) this.onViewChange(this.getView());
  }

  getView() {
    return {
      p: this.camera.position.toArray(),
      t: this.controls.target.toArray(),
      mode: this.mode,
      scale: this.chipScale
    };
  }

  setView(v) {
    if (!v || !v.p || !v.t) return;
    this.fly = null;
    this.camera.position.fromArray(v.p);
    this.controls.target.fromArray(v.t);
    this.camera.lookAt(this.controls.target);
    if (typeof v.scale === 'number' && !this.chipScaleTween) this.chipScale = v.scale;
  }

  /* ---------------- 对比模式 ---------------- */

  setActive(on) {
    this.active = !!on;
    if (on) this.clock.getDelta();
  }

  // 把主画布的相机状态原样复制过来：位置、目标、视场与近裁剪面保持一致，
  // 两颗芯片才会以完全相同的机位呈现
  mirrorFrom(src) {
    if (!src || !src.camera) return;
    this.camera.position.copy(src.camera.position);
    this.controls.target.copy(src.controls.target);
    this.camera.fov = src.camera.fov;
    this.camera.near = src.camera.near;
    this.camera.far = src.camera.far;
    if (Math.abs(this.camera.aspect - src.camera.aspect) > 0.001) {
      this.camera.aspect = src.camera.aspect;
    }
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.controls.target);
  }

  // 分屏后横向视野变窄，必要时把镜头拉远，保证整颗芯片留在画面里
  fitCompare() {
    if (!this.camera) return;
    const a = Math.max(0.2, this.camera.aspect || 1);
    // 10.6 是芯片的横向跨度，额外留出一成余量，分屏后两颗芯片都不会贴边
    const need = 11.7 / a;
    const dNeed = need / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    const t = this.controls.target;
    const dir = this.camera.position.clone().sub(t);
    if (dir.length() < dNeed) {
      dir.setLength(dNeed);
      this.camera.position.copy(t).add(dir);
      this.camera.lookAt(t);
      this.fly = null;
    }
  }

  // 讲解/导览的镜头序列：从外到内，按封装形态决定有没有顶盖这一步
  presentSteps() {
    if (this.pkg && this.pkg.type === 'board') {
      return [
        { key: 'board', name: '逻辑板' },
        { key: 'board-parts', name: '元件布局' },
        { key: 'board-close', name: '元件近景' }
      ];
    }
    const steps = [{ key: 'full', name: '整体封装' }];
    if (this.pkg && this.pkg.lid && this.pkg.lid !== 'none') {
      steps.push({ key: 'lid', name: '散热顶盖' });
    }
    steps.push(
      { key: 'explode', name: '分层拆解' },
      { key: 'die', name: '裸片版图' },
      { key: 'hotspot', name: '功能区' },
      { key: 'interconnect', name: '互连细节' }
    );
    return steps;
  }

  presentStep(key) {
    const isBoard = this.pkg && this.pkg.type === 'board';
    const dd = Math.max(this.dieW || 6, this.dieD || 6);

    if (isBoard) {
      if (key === 'board') {
        this.setMode('explode');
      } else if (key === 'board-parts') {
        this.setMode('explode', true);
        const bw = Math.max(this.bodyW || 9, this.bodyD || 9);
        this.flyTo(
          new THREE.Vector3(bw * 0.52, bw * 0.58, bw * 0.72),
          new THREE.Vector3(0, 0.2, 0),
          1.0
        );
      } else {
        const h = this.cpu && this.cpu.die.hotspots[0];
        if (h) this.focus(h); else this.resetView();
      }
      return;
    }

    if (key === 'full') {
      this.setMode('full');
    } else if (key === 'lid') {
      // 顶盖会从拆解位置落回本体，镜头直接对焦到闭合后的顶面高度
      this.setMode('full', true);
      const y = this.ihs ? this.ihsSeatedY + (this.lidT || 0) / 2 : 0;
      const d = Math.min(this.bodyW || 9, this.bodyD || 9);
      this.flyTo(
        new THREE.Vector3(d * 0.4, y + d * 0.5, d * 0.62),
        new THREE.Vector3(0, y, 0),
        1.0
      );
    } else if (key === 'explode') {
      this.setMode('explode');
    } else if (key === 'die') {
      this.setMode('die');
    } else if (key === 'hotspot') {
      this.setMode('die', true);
      const h = this.cpu && this.cpu.die.hotspots[0];
      if (h) this.focus(h); else this.resetView();
    } else if (key === 'interconnect') {
      this.setMode('die', true);
      const x = (this.dieW || 6) * 0.28;
      const z = (this.dieD || 6) * 0.26;
      const lift = this.markerLayer ? this.markerLayer.position.y : 0;
      const target = new THREE.Vector3(x, this.surfaceTopAt(x, z) + lift, z);
      const dir = new THREE.Vector3(0.16, 0.88, 0.46).normalize();
      const dist = Math.max(0.24, dd * 0.2);
      this.flyTo(target.clone().add(dir.multiplyScalar(dist)), target, 1.0);
    }
  }

  // 全屏进出：只改变芯片本体的缩放，镜头角度与距离保持不变。
  // 补间对象是「屏幕视觉尺寸」= 画布高度 × 芯片缩放，每帧再按当前画布高度反算 chipScale。
  // 这样无论画布何时跳变成全屏尺寸，屏幕上看到的芯片大小都是连续的
  scaleChip(on, dur, scaleOn) {
    const hNow = this.mount.clientHeight || this._h || 600;
    // 对比模式下画幅已经贴边，再放大 14% 会裁掉芯片左右边缘，按调用方要求保持原比例
    const s1 = on ? (scaleOn == null ? this.fsChipScale : scaleOn) : 1;
    this.fsApparent = null;
    // 覆盖整个切换过程 + 结束后的尺寸稳定期：期间任何画布尺寸变化都按比例修正，视觉尺寸不跳
    this.fsGuardUntil = performance.now() + 2600;
    this.chipScaleTween = {
      t: 0,
      dur: dur || 1.1,
      // 起点取切换前的画布高度：画布变尺寸后 resize() 会把起点换算到新高度，画面保持连续
      a0: hNow * this.chipScale,
      a1: hNow * s1,
      s1: s1,
      fs: true
    };
  }

  updateChipScale(dt) {
    const tw = this.chipScaleTween;
    // 用 resize() 维护的尺寸，避免每帧读取 clientHeight 触发同步布局
    const h = this._h || this.mount.clientHeight || 600;
    if (tw) {
      tw.t += dt / tw.dur;
      const k = Math.min(1, tw.t);
      const e = easeInOut(k);
      this.chipScale = (tw.a0 + (tw.a1 - tw.a0) * e) / h;
      if (k >= 1) {
        this.chipScale = tw.a1 / h;
        // 原生全屏的布局尺寸可能晚于补间结束才生效，留一段窗口继续维持视觉尺寸
        this.fsApparent = tw.a1;
        this.fsSettleUntil = performance.now() + 1800;
        this.chipScaleTween = null;
      }
    } else if (this.fsApparent != null) {
      if (Math.abs(this.chipScale * h - this.fsApparent) > 0.5) {
        this.chipScale = this.fsApparent / h;
      }
      if (performance.now() > this.fsSettleUntil) this.fsApparent = null;
    }
    if (this.model && Math.abs(this.model.scale.x - this.chipScale) > 1e-5) {
      this.model.scale.setScalar(this.chipScale);
    }
    if (this.glow) {
      const base = this.glowBaseY == null ? this.glow.position.y : this.glowBaseY;
      this.glow.position.y = base * this.chipScale;
      // 阴影贴片跟着封装外形一起缩放，芯片推近时不会露出一块过大的黑斑
      if (this.groundW) {
        this.glow.scale.set(this.groundW * this.chipScale, this.groundD * this.chipScale, 1);
      }
      if (this.halo && this.haloW) {
        this.halo.position.y = (base - 0.01) * this.chipScale;
        this.halo.scale.set(this.haloW * this.chipScale, this.haloD * this.chipScale, 1);
      }
    }
  }

  updateFly(dt) {
    if (!this.fly) return;
    this.fly.t += dt / this.fly.dur;
    const k = Math.min(1, this.fly.t);
    const e = easeInOut(k);
    this.camera.position.lerpVectors(this.fly.fromP, this.fly.toP, e);
    this.controls.target.lerpVectors(this.fly.fromT, this.fly.toT, e);
    if (k >= 1) {
      this.fly = null;
      this.emitViewChange();
    }
  }

  updateIhs(dt) {
    if (!this.ihs) return;
    const k = Math.min(1, dt * 5);
    this.ihs.position.y += (this.ihsTargetY - this.ihs.position.y) * k;
    this.ihs.position.z += (this.ihsTargetZ - this.ihs.position.z) * k;

    // 拆解视图里顶盖悬在裸片正上方：镜头一推近就会整块挡在眼前，
    // 所以按相机距离让它自动淡出，退出近景后再淡回来。
    let target = 1;
    if (this.mode === 'explode') {
      const s = this.sceneScale || 1;
      const d = this.camera.position.distanceTo(this.controls.target);
      const t = THREE.MathUtils.clamp((d - 7.8 * s) / (3.6 * s), 0, 1);
      target = t * t * (3 - 2 * t);
    }
    this.ihsOpacity += (target - this.ihsOpacity) * Math.min(1, dt * 8);

    const op = this.ihsOpacity;
    for (let i = 0; i < this.lidMats.length; i++) {
      this.lidMats[i].opacity = op;
      this.lidMats[i].depthWrite = op > 0.6;
    }
    this.ihs.visible = this.ihsShown && op > 0.02;
    for (let i = 0; i < this.lidLabels.length; i++) {
      const lb = this.lidLabels[i];
      lb.material.opacity = (lb.material.userData.baseOpacity || 0.82) * op;
      lb.visible = op > 0.08;
    }
  }

  // 各分层沿 Y 轴缓动到目标位置：按 layerDelay 依次起步，形成逐层打开的顺序
  updateLayers(dt) {
    if (!this.layers) return;
    this.layerClock += dt;
    const k = Math.min(1, dt * 4.2);
    for (const key in this.layerTargets) {
      const g = this.layers[key];
      if (!g) continue;
      const delay = (this.layerDelay && this.layerDelay[key]) || 0;
      if (this.layerClock < delay) continue;
      const t = this.layerTargets[key];
      if (Math.abs(t - g.position.y) < 1e-4) {
        g.position.y = t;
        continue;
      }
      g.position.y += (t - g.position.y) * k;
    }
  }

  updateDetail(dt) {
    if (!this.detailMix || !this.glareUniforms) return;
    // 镜头越近，细金属走线越清晰；远景时完全隐藏避免糊成一片
    const s = this.sceneScale || 1;
    const d = this.camera.position.distanceTo(this.controls.target);
    const t = THREE.MathUtils.clamp((6.4 * s - d) / (3.8 * s), 0, 1);
    const target = t * t * (3 - 2 * t) * 0.9;
    this.detailOpacity += (target - this.detailOpacity) * Math.min(1, dt * 6);

    // 一像素覆盖多少毫米：每一层都以它为准判断“此刻能不能看清”。
    // 谁可分辨谁就上，层与层之间始终有重叠，不会在某个倍率上突然没电路。
    const viewH = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * d;
    const px = viewH / Math.max(1, this.mount.clientHeight);
    const ramp = (pitch) => sstep(1.3, 2.8, pitch / Math.max(px, 1e-9));
    const wMetal = ramp(0.0125) * (1 - sstep(0.08, 0.14, d)); // M2/M3 布线
    const wCell = ramp(0.000625);  // 标准单元行
    const wFin = ramp(0.00004);    // 鳍片 / 栅极
    const wDev = ramp(0.00008);    // 接触孔 / 单器件
    this.glareUniforms.uNanoW.value.set(wMetal, wCell, wFin, wDev);

    // 深倍率下宏观法线贴图会糊成一片起伏，压平它让程序化细节主导
    const closeK = 1 - sstep(0.12, 0.6, d);
    const ns = 1.35 - 0.9 * closeK;
    this.dieMat.normalScale.set(ns, ns);
    this.detailMix.value = this.detailOpacity * (1 - 0.7 * closeK);

    // 凹凸强度按“一个像素覆盖多少毫米”换算，保证各倍率下浮雕观感一致
    this.glareUniforms.uNanoBump.value = px * 1.2;

    // 单元/器件级细节接管后，三维桥架让位，避免两层结构叠在一起
    const bridgeKeep = sstep(0.3, 0.55, d);
    const op = this.detailOpacity * 0.96 * bridgeKeep;
    for (let i = 0; i < this.microMats.length; i++) {
      const m = this.microMats[i];
      m.opacity = op;
      m.depthWrite = op > 0.72;
    }
    if (this.microGroup) this.microGroup.visible = op > 0.012;
  }

  /* ---------------- 放大比例尺 ---------------- */

  getZoomInfo() {
    const rect = this.mount.getBoundingClientRect();
    if (!rect.width || !rect.height || !this.dieMM) return null;

    // 按“相机到目标点的距离 + 垂直视场角”直接折算比例：
    // 投影裸片左右边缘在深倍率下会把点甩到相机背后，数值会失真卡住
    const dist = this.camera.position.distanceTo(this.controls.target);
    if (dist < 0.0005) return null;
    const viewH = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * dist;
    const pxPerMM = rect.height / viewH;
    if (!isFinite(pxPerMM) || pxPerMM <= 0) return null;

    const steps = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
    let um = steps[0];
    for (let i = 0; i < steps.length; i++) {
      if ((steps[i] / 1000) * pxPerMM <= 108) um = steps[i];
    }
    const label = um >= 1000
      ? (um / 1000) + ' mm'
      : um >= 1 ? String(um) + ' µm' : Math.round(um * 1000) + ' nm';

    const mag = Math.round(pxPerMM / 3.78);
    return {
      mag: mag < 100 ? mag : mag < 1000 ? Math.round(mag / 10) * 10 : Math.round(mag / 100) * 100,
      barPx: Math.max(8, Math.round((um / 1000) * pxPerMM)),
      label: label,
      active: mag >= 30
    };
  }

  updateZoomHud() {
    if (!this.onZoom) return;
    const now = performance.now();
    if (now - this.zoomStamp < 90) return;
    this.zoomStamp = now;
    const info = this.getZoomInfo();
    if (info) this.onZoom(info);
  }

  updateGlare(dt) {
    if (!this.glareUniforms) return;
    // 用相机绕目标转动的角速度驱动炫光强度：转得越快彩虹越亮，停下后缓慢回落
    const cam = this.camera.position;
    const tgt = this.controls.target;
    const nx = cam.x - tgt.x, ny = cam.y - tgt.y, nz = cam.z - tgt.z;
    const len = Math.hypot(nx, ny, nz) || 1;
    const dx = nx / len, dy = ny / len, dz = nz / len;

    if (!this.hasDir) {
      this.lastDir.set(dx, dy, dz);
      this.hasDir = true;
    }
    const dot = THREE.MathUtils.clamp(dx * this.lastDir.x + dy * this.lastDir.y + dz * this.lastDir.z, -1, 1);
    this.lastDir.set(dx, dy, dz);

    const rate = Math.min(8, Math.acos(dot) / Math.max(dt, 0.0016));
    this.spin += (rate - this.spin) * Math.min(1, dt * 7);

    const target = 0.16 + Math.min(0.5, this.spin * 0.2);
    this.glareLevel += (target - this.glareLevel) * Math.min(1, dt * 9);
    this.glareUniforms.uGlare.value = this.glareLevel;
  }

  updateMarkers() {
    if (!this.markers.length) return;
    const rect = this.mount.getBoundingClientRect();
    const v = new THREE.Vector3();

    for (let i = 0; i < this.markers.length; i++) {
      const m = this.markers[i];
      v.copy(m.pos);
      // 热点贴在裸片表面：裸片层被抬起时同步偏移，否则标记会留在原位
      if (this.markerLayer) v.y += this.markerLayer.position.y;
      // 芯片本体整体缩放时，标记跟着一起缩放
      if (this.chipScale !== 1) v.multiplyScalar(this.chipScale);
      v.project(this.camera);
      const x = (v.x * 0.5 + 0.5) * rect.width;
      const y = (-v.y * 0.5 + 0.5) * rect.height;
      const visible = v.z < 1 && x > -30 && x < rect.width + 30 && y > -30 && y < rect.height + 30;
      m.el.style.transform = 'translate(-50%,-50%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      m.el.style.opacity = visible ? '1' : '0';
      m.el.style.pointerEvents = visible ? 'auto' : 'none';
    }
  }

  /* ---------------- loop ---------------- */

  // 焦点平面（世界坐标）：裸片顶面 + 拆解抬升 + 全屏缩放。
  // 完整封装视图里顶盖盖住裸片，以盖板顶面为准，避免镜头钻进盖板
  focusPlaneY(x, z) {
    if (!this.dieW) return 0;
    const cs = this.chipScale || 1;
    const lift = this.layers && this.layers.die ? this.layers.die.position.y : 0;
    let local = this.surfaceTopAt(x / cs, z / cs) + lift;
    if (this.ihs && this.mode === 'full' && this.ihsOpacity > 0.5) {
      local = Math.max(local, this.ihs.position.y + (this.lidT || 0) / 2);
    }
    return local * cs;
  }

  updateCameraLens(dt) {
    const tgt = this.controls.target;
    const cam = this.camera.position;
    const d = cam.distanceTo(tgt);

    // 镜头不能沉到芯片表面以下：在裸片投影范围内保持一段净空，
    // 否则大倍率下镜头会钻到芯片里，看起来像穿过了蚀刻电路
    let floorY = null;
    if (this.dieW) {
      const cs = this.chipScale || 1;
      const hw = this.dieW * 0.5 * cs;
      const hd = this.dieD * 0.5 * cs;
      if (Math.abs(cam.x) <= hw && Math.abs(cam.z) <= hd) {
        floorY = this.focusPlaneY(cam.x, cam.z);
        const floor = floorY + 0.002;
        if (cam.y < floor) {
          cam.y = floor;
          // 抬高后立即重新对准焦点，否则这一帧的朝向还停在抬高前的基准点上
          this.camera.lookAt(tgt);
        }
      }
    }

    // 近裁剪面：远景按镜头距离取，保证深度精度；贴近表面时按净空收窄，
    // 否则大倍率下近裁剪面会切掉眼前的芯片表面，露出内部
    const nearCap = floorY == null ? 0.4 : Math.max(0.00015, (cam.y - floorY) * 0.45);
    const near = THREE.MathUtils.clamp(Math.min(d * 0.05, nearCap), 0.00015, 0.4);
    if (Math.abs(near - this.camera.near) > this.camera.near * 0.1) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }

    // 推近后把焦点压到实体顶面：跟随目标点所在功能区的真实顶面，
    // 否则深倍率下相机会对着矮区块上方的空气对焦。
    // 左键旋转期间冻结，保证基准点固定，不会绕着移动的点乱飞
    if (d < 2.4 && this.dieW && !this.rotating) {
      const k = Math.min(1, dt * 5);
      tgt.y += (this.focusPlaneY(tgt.x, tgt.z) - tgt.y) * k;
    }
    // 平移范围限制在封装内；推到裸片尺度后进一步收进裸片，避免焦点跑到封装空处
    if (this.bodyW) {
      const onDie = d < 1.5 && this.dieW;
      const mx = onDie ? Math.max(0, this.dieW * 0.5 - 0.01) : this.bodyW * 0.5 - 0.05;
      const mz = onDie ? Math.max(0, this.dieD * 0.5 - 0.01) : this.bodyD * 0.5 - 0.05;
      tgt.x = THREE.MathUtils.clamp(tgt.x, -mx, mx);
      tgt.z = THREE.MathUtils.clamp(tgt.z, -mz, mz);
    }

    // 远景步进更大，近景略收，从整颗芯片推到纳米窗口大约几十格滚轮
    this.controls.zoomSpeed = d > 3 ? 3.2 : 2.1;
  }

  _tick() {
    this.raf = requestAnimationFrame(this._tick);
    if (!this.active) return;
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (!this.mirror) {
      this.updateFly(dt);
      this.controls.update();
      this.updateCameraLens(dt);
    }
    this.updateChipScale(dt);
    this.updateIhs(dt);
    this.updateLayers(dt);
    this.updateDetail(dt);
    this.updateGlare(dt);
    this.renderer.render(this.scene, this.camera);
    this.updateMarkers();
    this.updateLayerTags();
    this.updateZoomHud();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    if (this.ro) this.ro.disconnect();
    this.clearModel();
    if (this.envRT) this.envRT.dispose();
    if (this.glow) {
      this.glow.geometry.dispose();
      if (this.glow.material.map) this.glow.material.map.dispose();
      this.glow.material.dispose();
    }
    if (this.halo) {
      this.halo.geometry.dispose();
      if (this.halo.material.map) this.halo.material.map.dispose();
      this.halo.material.dispose();
    }
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
