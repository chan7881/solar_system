// 탐사선 모형 — 구운 파일 읽기 · 재질표 · 자세. three.js 없는 순수 함수(tests/craft.test.mjs). 그리기는 craft.js.

// 구운 파일(tools/bake_probes.html): uint32 머리 길이 → JSON {n 꼭짓점, ni 색인, big, R, box, groups:[{m 재질, s, c}]}
//   → int16 (x, y, z, AO)×n → int8 법선(4칸) → uint16 uv(2칸) → 색인(uint16, big이면 uint32). xyz/32767×R = m(실제 크기)
export function parseCraft(buf) {
  const hl = new DataView(buf).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const o = 4 + hl, n = h.n;
  return { ...h, pos: new Int16Array(buf, o, 4 * n), nrm: new Int8Array(buf, o + 8 * n, 4 * n), uv: new Uint16Array(buf, o + 12 * n, 2 * n),
    index: h.big ? new Uint32Array(buf, o + 16 * n, h.ni) : new Uint16Array(buf, o + 16 * n, h.ni) };
}

// ---------- 자세 ----------
// 몸체 축 a가 방향 u를 정확히 보고, a에 수직인 축 b는 되도록 v 쪽을 본다. 돌려주는 값: 장면 방향으로 옮긴 몸체 x·y·z축
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = p => { const l = Math.hypot(...p); return p.map(x => x / l); };
export function attitude(a, u, b, v) {
  const U = unit(u);
  const flat = w => { const k = dot(w, U); return w.map((x, i) => x - k * U[i]); };
  let V = flat(unit(v));
  if (Math.hypot(...V) < 1e-4) V = flat(Math.abs(U[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]); // 두 방향이 나란하면 아무 쪽이나
  V = unit(V);
  const c = cross(a, b), W = cross(U, V);
  return [0, 1, 2].map(j => [0, 1, 2].map(i => U[i] * a[j] + V[i] * b[j] + W[i] * c[j]));
}

// 임무 동안의 대표 자세(근접 비행 때의 실제 자세 기록은 쓰지 않는다): aim 축 → 향하는 곳, up 축 → 되도록 향하는 곳
//   earth·sun·body(붙잡혀 도는 천체)·north(황도 북쪽). view: 바라보는 거리를 정하는 크기(m) — 긴 막대·안테나는 뺀다
export const CRAFT = {
  voyager: { aim: [[0, 1, 0], 'earth'], up: [[0, 0, 1], 'north'], view: 6 },
  cassini: { aim: [[0, 1, 0], 'earth'], up: [[0, 0, 1], 'north'], view: 7 },
  cassini_huygens: { aim: [[0, 1, 0], 'earth'], up: [[0, 0, 1], 'north'], view: 7 },
  newhorizons: { aim: [[0, 1, 0], 'earth'], up: [[0, 0, 1], 'north'], view: 2.2 },
  galileo: { aim: [[0, 0, 1], 'earth'], up: [[0, 1, 0], 'north'], view: 7 },
  messenger: { aim: [[1, 0, 0], 'sun'], up: [[0, 1, 0], 'north'], view: 4.2 }, // 햇빛 가리개가 늘 해를 막는다
  dawn: { aim: [[0, 0, 1], 'sun'], up: [[0, 1, 0], 'north'], view: 9.9 },
  rosetta: { aim: [[0, 0, 1], 'sun'], up: [[0, 1, 0], 'north'], view: 16 },
  marsexpress: { aim: [[0, 1, 0], 'sun'], up: [[0, 0, 1], 'north'], view: 6.5 },
  lro: { aim: [[0, 1, 0], 'sun'], up: [[1, 0, 0], 'body'], view: 3.7 },
  huygens: { aim: [[1, 0, 0], 'body'], up: [[0, 1, 0], 'north'], view: 1.5 }, // 방열판이 타이탄 쪽(아래)
};

// 탐사선으로 날아갈 때 볼 방향(장면 좌표) — 등진 쪽은 거의 검으므로 해에서 LIT_ANGLE만큼 비낀 밝은 쪽에서, 살짝 위로.
// 해의 왼쪽·오른쪽은 지금 카메라(back)가 있는 쪽으로 고른다
export const LIT_ANGLE = 55 * Math.PI / 180;
export function litDir(sun, back) {
  const S = unit(sun);
  let side = cross([0, 1, 0], S);
  side = Math.hypot(...side) < 1e-4 ? [1, 0, 0] : unit(side);
  if (dot(side, back) < 0) side = side.map(x => -x);
  const up = cross(S, side), k = up[1] < 0 ? -1 : 1;
  const off = unit(side.map((x, i) => x + 0.5 * k * up[i]));
  return S.map((x, i) => x * Math.cos(LIT_ANGLE) + off[i] * Math.sin(LIT_ANGLE));
}

// ---------- 재질 ----------
// t 종류(foil 포일 · tex 질감 · metal 금속 · paint 도료 · cell 전지판) · c 색(선형) · m 금속성 · r 거칠기 · b 구김 · s 구김 무늬 크기(1/m) · map 질감
const KAP = [0.86, 0.54, 0.22], SIL = [0.80, 0.80, 0.78], BLK = [0.035, 0.035, 0.04], ALU = [0.62, 0.62, 0.63], WHT = [0.78, 0.78, 0.75];
const foil = (c = KAP, o = {}) => ({ t: 'foil', c, m: 0.92, r: 0.30, b: 1.5, s: 1.1, ...o });
const tex = (map, o = {}) => ({ t: 'tex', map, c: [1, 1, 1], m: 0, r: 0.55, b: 0, s: 1, ...o });
const metal = (c = ALU, o = {}) => ({ t: 'metal', c, m: 0.85, r: 0.42, b: 0.12, s: 3, ...o });
const paint = (c = WHT, o = {}) => ({ t: 'paint', c, m: 0, r: 0.62, b: 0.04, s: 2, ...o });
const cell = (o = {}) => ({ t: 'cell', c: [0.012, 0.018, 0.055], m: 0.05, r: 0.45, b: 0.02, s: 1, ax: 'xy', ...o });
const cassini = { aluminum: metal(), black_krinkle: foil(BLK, { m: 0.2, r: 0.45 }), dish_AO: tex('cas2', { r: 0.6, c: [0.92, 0.92, 0.9] }), foil_gold: foil(), foil_gold_2: foil(),
  plastic_dark: metal([0.10, 0.10, 0.105], { m: 0.5, r: 0.5 }), plastic_white: paint(), tex_01: paint() };
export const MAT = {
  voyager: { tex_01: tex('voy1', { c: [2.0, 1.95, 1.85], r: 0.42, m: 0.35, b: 0.5, s: 2.4 }), tex_02_AO: tex('voy2', { c: [1.15, 1.15, 1.12], r: 0.62 }), tex_02_AO_dark: tex('voy2', { c: [0.25, 0.25, 0.26], r: 0.7 }) },
  cassini, cassini_huygens: cassini,
  newhorizons: { AO_1: tex('nh0'), AO_dish: tex('nh1', { c: [0.9, 0.9, 0.88], r: 0.6 }), foil_gold: foil([0.86, 0.57, 0.25], { s: 1.5, b: 1.7 }), tex_01: tex('nh2', { r: 0.5, m: 0.1 }), tex_02: tex('nh3', { r: 0.45, m: 0.2 }) },
  dawn: { black_krinkle: foil(BLK, { m: 0.3, r: 0.42 }), foil_gold: foil(), foil_silver: foil(SIL), foil_silver_2: foil(SIL), tex_01: tex('dawn1', { r: 0.35 }), shiny_panel: cell() },
  rosetta: { black_krinkle: foil([0.05, 0.05, 0.055], { m: 0.4, r: 0.4 }), dish_AO: paint(), tex_01: metal([0.30, 0.30, 0.31], { r: 0.5 }), parts_AO: metal([0.4, 0.4, 0.41]), parts2_AO: tex('ros2', { r: 0.5, m: 0.2 }),
    parts3_AO: tex('ros3', { r: 0.5, m: 0.2 }), foil_gold: foil(), foil_silver: foil(SIL), shiny_panel: cell(), 'tex_01.001': foil([0.06, 0.06, 0.065], { m: 0.4, r: 0.42 }) },
  galileo: { 'rtga_top:gold_fo': foil(), 'bus:black': foil(BLK, { m: 0.3, r: 0.45 }), 'nozzles:silver': metal(), 'ribs:gold_mesh': metal([0.75, 0.5, 0.2], { r: 0.5 }) },
  messenger: { AO_heatshield: tex('mes_shield', { r: 0.8 }), AO_other: tex('mes_ao1'), AO_other2: tex('mes_ao2'), foil_gold: foil(), foil_silver: foil(SIL), Mess_tex_01: tex('mes_1', { r: 0.35, m: 0.1 }), Mess_tex_02: tex('mes_2', { r: 0.5 }),
    Mess_tex_black: metal([0.05, 0.05, 0.055], { m: 0.4, r: 0.5 }), Mess_tex_darkgrey: metal([0.15, 0.15, 0.155], { m: 0.5, r: 0.5 }), Mess_slv: metal() },
  marsexpress: { '': tex('mex', { r: 0.45, m: 0.2 }) },
  huygens: { foil_gold: foil(), tex_01: paint() },
};
// LRO는 재질 이름이 30여 개라 이름으로 가른다
const LRO_RULE = [[/solarpanel-(\d)$/, cell({ ax: 'xz' })], [/solarpanel-bak/, metal([0.10, 0.10, 0.12], { m: 0.3, r: 0.5 })], [/mainbox|thermal/, foil()], [/[Bb]ronze/, metal([0.62, 0.50, 0.28])],
  [/[Gg]old/, foil()], [/[Bb]lack/, metal([0.05, 0.05, 0.055], { m: 0.4, r: 0.5 })], [/[Dd]ish|Default/, paint()], [/silver/, metal()], [/radiator|[Gg]rey/, metal([0.35, 0.35, 0.37], { r: 0.5 })]];
export const matOf = (craft, name) => (craft === 'lro' ? LRO_RULE.find(([re]) => re.test(name))?.[1] : MAT[craft]?.[name]) ?? null;
