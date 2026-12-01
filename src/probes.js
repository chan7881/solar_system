// 탐사선 위치 — 화면(three.js) 없는 순수 함수. 자료는 tools/fetch_probes.py가 만든다(textures/probes/).
// 마디 사이를 잇는 식은 tools/probe_kepler.py와 같다(한쪽을 고치면 둘 다). 테스트는 tests/probes.test.mjs.
//
// 자료: <key>.bin = Float64 [t(J2000 TDB부터 초), x, y, z, vx, vy, vz] × 마디 — J2000 황도, km·km/s, 구간 중심 기준
//       <key>.json = { t0, t1, hold, segs: [{ c: 중심, i: 첫 마디, n: 마디 수 }] } · centers.json = { 중심: { gm, R, parent } }
// 구간은 중심 천체의 「영역」(R) 안에 있는 동안의 자료다. 영역 경계 R ~ R/2에서는 바깥 중심 자료와 거리로 섞는다.

const TWO_PI = 2 * Math.PI;
export const J2000_JD = 2451545.0;
export const secOfJd = jd => (jd - J2000_JD) * 86400;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => Math.hypot(a[0], a[1], a[2]);
export const smooth = u => u * u * (3 - 2 * u);

// ---------- 케플러(2체) — 범용 변수 ----------
function stumpff(z) {
  if (z > 1e-6) { const s = Math.sqrt(z); return [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (s * s * s)]; }
  if (z < -1e-6) { const s = Math.sqrt(-z); return [(Math.cosh(s) - 1) / -z, (Math.sinh(s) - s) / (s * s * s)]; }
  return [1 / 2 - z / 24 + z * z / 720, 1 / 6 - z / 120 + z * z / 5040];
}

// 상태 s(길이 6 이상, off부터)에서 dt초 뒤 위치. mu가 아주 작으면 직선
export function kepler(s, off, dt, mu) {
  const r0 = [s[off], s[off + 1], s[off + 2]], v0 = [s[off + 3], s[off + 4], s[off + 5]];
  if (mu < 1e-6) return [r0[0] + v0[0] * dt, r0[1] + v0[1] * dt, r0[2] + v0[2] * dt];
  const rn = norm(r0), rv = dot(r0, v0), alpha = 2 / rn - dot(v0, v0) / mu, sm = Math.sqrt(mu);
  let x = alpha > 1e-9 ? sm * alpha * dt : sm * dt / rn;
  for (let k = 0; k < 60; k++) {
    const z = alpha * x * x, [c, sz] = stumpff(z);
    const F = rv / sm * x * x * c + (1 - alpha * rn) * x * x * x * sz + rn * x - sm * dt;
    const dF = rv / sm * x * (1 - z * sz) + (1 - alpha * rn) * x * x * c + rn;
    const dx = F / dF;
    x -= dx;
    if (Math.abs(dx) < 1e-10 * (1 + Math.abs(x))) break;
  }
  const z = alpha * x * x, [c, sz] = stumpff(z);
  const f = 1 - x * x / rn * c, g = dt - x * x * x / sm * sz;
  return [f * r0[0] + g * v0[0], f * r0[1] + g * v0[1], f * r0[2] + g * v0[2]];
}

// ---------- 춘분점 궤도 요소(a, h, k, p, q, λ) — 원·적도 궤도에서도 특이점이 없다 ----------
function frame(p, q) {
  const d = 1 + p * p + q * q;
  return [[(1 - p * p + q * q) / d, 2 * p * q / d, -2 * p / d], [2 * p * q / d, (1 + p * p - q * q) / d, 2 * q / d]];
}
export function rv2eq(s, off, mu) {
  const r = [s[off], s[off + 1], s[off + 2]], v = [s[off + 3], s[off + 4], s[off + 5]];
  const rn = norm(r), H = cross(r, v), hn = norm(H), W = [H[0] / hn, H[1] / hn, H[2] / hn];
  const p = W[0] / (1 + W[2]), q = -W[1] / (1 + W[2]);
  const [f, g] = frame(p, q);
  const vh = cross(v, H), ev = [vh[0] / mu - r[0] / rn, vh[1] / mu - r[1] / rn, vh[2] / mu - r[2] / rn];
  const k = dot(ev, f), h = dot(ev, g), a = 1 / (2 / rn - dot(v, v) / mu);
  const X = dot(r, f), Y = dot(r, g), sq = Math.sqrt(1 - h * h - k * k), b = 1 / (1 + sq);
  const sF = h + ((1 - h * h * b) * Y - h * k * b * X) / (a * sq);
  const cF = k + ((1 - k * k * b) * X - h * k * b * Y) / (a * sq);
  const F = Math.atan2(sF, cF);
  return [a, h, k, p, q, F + h * Math.cos(F) - k * Math.sin(F)];
}
export function eq2r([a, h, k, p, q, lam]) {
  let F = lam;
  for (let i = 0; i < 30; i++) F -= (F - k * Math.sin(F) + h * Math.cos(F) - lam) / (1 - k * Math.cos(F) - h * Math.sin(F));
  const sq = Math.sqrt(1 - h * h - k * k), b = 1 / (1 + sq);
  const X = a * ((1 - h * h * b) * Math.cos(F) + h * k * b * Math.sin(F) - k);
  const Y = a * ((1 - k * k * b) * Math.sin(F) + h * k * b * Math.cos(F) - h);
  const [f, g] = frame(p, q);
  return [X * f[0] + Y * g[0], X * f[1] + Y * g[1], X * f[2] + Y * g[2]];
}

// 궤도 요소 보간을 쓸 구간인가 — 두 마디 모두 타원(e < 0.9)이고 구간이 시작 마디 주기의 절반보다 길 때
function useElements(t0, d, o0, t1, o1, mu) {
  if (mu < 1e-3) return null;
  const semi = o => 1 / (2 / Math.hypot(d[o], d[o + 1], d[o + 2]) - (d[o + 3] ** 2 + d[o + 4] ** 2 + d[o + 5] ** 2) / mu);
  const a0 = semi(o0), a1 = semi(o1);
  if (!(a0 > 0 && a1 > 0)) return null;
  if (t1 - t0 <= 0.5 * TWO_PI * Math.sqrt(a0 ** 3 / mu)) return null;
  const e0 = rv2eq(d, o0, mu), e1 = rv2eq(d, o1, mu);
  if (Math.hypot(e0[1], e0[2]) >= 0.9 || Math.hypot(e1[1], e1[2]) >= 0.9) return null;
  return [e0, e1];
}

// 마디 i·i+1(자료 d, 7개씩) 사이 시각 t의 위치
export function interpNode(d, i, t, mu) {
  const o0 = i * 7, o1 = o0 + 7, t0 = d[o0], t1 = d[o1];
  const u = (t - t0) / (t1 - t0), w = smooth(u);
  const el = useElements(t0, d, o0 + 1, t1, o1 + 1, mu);
  if (el) {
    const [e0, e1] = el;
    const out = e0.map((x, k) => x * (1 - w) + e1[k] * w);
    const n0 = Math.sqrt(mu / e0[0] ** 3), n1 = Math.sqrt(mu / e1[0] ** 3);
    const kk = Math.round((e0[5] + (n0 + n1) / 2 * (t1 - t0) - e1[5]) / TWO_PI);
    out[5] = e0[5] + (e1[5] + TWO_PI * kk - e0[5]) * u;
    return eq2r(out);
  }
  const a = kepler(d, o0 + 1, t - t0, mu), b = kepler(d, o1 + 1, t - t1, mu);
  return [a[0] * (1 - w) + b[0] * w, a[1] * (1 - w) + b[1] * w, a[2] * (1 - w) + b[2] * w];
}

// ---------- 탐사선 자료 ----------
// meta: <key>.json, data: Float64Array(<key>.bin), centers: centers.json
export function makeProbe(meta, data, centers) {
  const segs = meta.segs.map(s => ({ ...s, t0: data[s.i * 7], t1: data[(s.i + s.n - 1) * 7], gm: centers[s.c].gm }));
  const depth = c => (centers[c].parent ? 1 + depth(centers[c].parent) : 0);
  for (const s of segs) s.depth = depth(s.c);
  return { meta, data, segs, centers, t0: meta.t0, t1: meta.t1, hold: !!meta.hold };
}

// 구간 s 안 시각 t의 중심 기준 위치(구간 밖이면 null). hold면 마지막 마디 뒤를 케플러로 잇는다
export function segRel(pr, s, t, extend = false) {
  if (t < s.t0) return null;
  const d = pr.data;
  if (t >= s.t1) {
    if (t === s.t1) { const o = (s.i + s.n - 1) * 7; return [d[o + 1], d[o + 2], d[o + 3]]; }
    return extend ? kepler(d, (s.i + s.n - 1) * 7 + 1, t - s.t1, s.gm) : null;
  }
  let lo = s.i, hi = s.i + s.n - 1; // d[lo*7] <= t < d[hi*7]
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m * 7] <= t) lo = m; else hi = m; }
  return interpNode(d, lo, t, s.gm);
}

// 보이는 기간인가(hold면 끝이 없다)
export const probeActive = (pr, t) => t >= pr.t0 && (pr.hold || t <= pr.t1);

// 시각 t의 태양 중심 위치(J2000 황도 km)와 가장 안쪽 중심. centerAbs(key, t) → 그 천체의 태양 중심 위치(앱 천체력).
// 기간 밖이면 null
export function probePos(pr, t, centerAbs) {
  if (!probeActive(pr, t)) return null;
  const hold = pr.hold && t > pr.t1;
  const tt = hold ? pr.t1 : t;
  let best = null;
  for (const s of pr.segs) if (tt >= s.t0 && tt <= s.t1 && (!best || s.depth > best.depth)) best = s;
  if (!best) return null;
  const at = (s, c) => {
    const rel = segRel(pr, s, t, hold);
    if (!rel) return null;
    const ca = centerAbs(c, t);
    return { rel, abs: [ca[0] + rel[0], ca[1] + rel[1], ca[2] + rel[2]] };
  };
  const posIn = s => {
    const here = at(s, s.c);
    if (!here) return null;
    const R = pr.centers[s.c].R, parent = pr.centers[s.c].parent;
    if (!R || !parent) return here.abs;
    const w = smooth(Math.min(1, Math.max(0, (R - norm(here.rel)) / (R / 2))));
    if (w >= 1) return here.abs;
    const ps = pr.segs.find(q => q.c === parent && tt >= q.t0 && tt <= q.t1);
    const outer = ps && posIn(ps);
    if (!outer) return here.abs;
    return outer.map((x, k) => x * (1 - w) + here.abs[k] * w);
  };
  const abs = posIn(best);
  return abs && { abs, center: best.c };
}

// 시각 t에 탐사선이 붙잡혀 도는(중심에 대한 에너지 < 0) 가장 안쪽 천체 — 항해·근접 비행 중이면 null.
// 안쪽 영역부터 바깥으로(엔셀라두스 → 토성) 본다. 위성 영역 안에서는 행성 구간이 없으므로(영역은 겹치지 않는다)
// 시각이 가장 가까운 그 행성 구간 끝 마디의 에너지로 판정한다 — 카시니가 엔셀라두스를 스쳐 가면 토성, 보이저 1호 타이탄 근접은 null
export function boundCenter(pr, t) {
  if (!probeActive(pr, t)) return null;
  const tt = pr.hold && t > pr.t1 ? pr.t1 : t, d = pr.data;
  let best = null;
  for (const s of pr.segs) if (tt >= s.t0 && tt <= s.t1 && (!best || s.depth > best.depth)) best = s;
  for (let c = best?.c; c && c !== 'sun'; c = pr.centers[c].parent) {
    let s = null, node = 0, gap = Infinity;
    for (const q of pr.segs) {
      if (q.c !== c) continue;
      const g = tt < q.t0 ? q.t0 - tt : tt > q.t1 ? tt - q.t1 : 0;
      if (g < gap) { gap = g; s = q; }
    }
    if (!s) continue;
    if (tt <= s.t0) node = s.i;
    else if (tt >= s.t1) node = s.i + s.n - 1;
    else {
      let lo = s.i, hi = s.i + s.n - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m * 7] <= tt) lo = m; else hi = m; }
      node = lo;
    }
    const o = node * 7, r = Math.hypot(d[o + 1], d[o + 2], d[o + 3]), v = Math.hypot(d[o + 4], d[o + 5], d[o + 6]);
    if (v * v / 2 - s.gm / r < 0) return c;
  }
  return null;
}
// 궤적 기준 천체(2026-12-01 사용자 결정). bound: 탐사선이 붙잡혀 도는 천체(boundCenter), focus: 카메라가 보는 천체
// (탐사선을 보면 그 탐사선의 bound를 넘긴다), parentOf(k): 위성 → 행성.
// 보는 천체가 bound이거나 bound의 위성이면 bound(카시니: 토성·엔셀라두스를 봐도 토성), bound가 보는 천체의 위성이면 보는 천체
// (LRO: 지구를 보면 지구), 그 밖(항해·근접 비행·상관없는 천체)은 태양
export function trailFrame(bound, focus, parentOf) {
  if (!bound || !focus) return 'sun';
  const up = k => { const a = []; for (let x = k; x && a.length < 5; x = parentOf(x)) a.push(x); return a; };
  if (up(focus).includes(bound)) return bound;
  if (up(bound).includes(focus)) return focus;
  return 'sun';
}

// ---------- 궤적 선 ----------
// 선을 그릴 시각들 — 마디 구간마다 중심 둘레로 도는 각(약 |v|Δt/r)을 4°씩 나눈다(1~2000점).
// 행성·위성에 붙잡혀 도는 구간(타원)은 tNow 앞뒤로 각각 turns바퀴(도는 각 2π·turns)만 — 카시니 토성 궤도 294바퀴를
// 타이탄 기준으로 다 그리면 거미줄이 된다. 태양을 도는 항해·근접 비행(쌍곡선)은 각을 세지 않아 다 그린다.
// 그래도 budget점을 넘으면 tNow 둘레에서 budget만큼만 — { times, from, to, whole, atStart, atEnd }
export function trailTimes(pr, tNow, budget = 60000, turns = 1) {
  const d = pr.data, all = [];
  for (const s of pr.segs) {
    for (let i = s.i; i < s.i + s.n - 1; i++) {
      const o = i * 7, dt = d[o + 7] - d[o];
      const r = Math.hypot(d[o + 1], d[o + 2], d[o + 3]), v = Math.hypot(d[o + 4], d[o + 5], d[o + 6]);
      const th = v * dt / r;
      const bound = s.c !== 'sun' && v * v / 2 - s.gm / r < 0; // 붙잡혀 도는 궤도만 바퀴를 센다(근접 비행 쌍곡선은 아님)
      all.push([d[o], d[o + 7], th / dt, bound ? th / dt : 0]); // [시작, 끝, 각속도(점 수용), 각속도(바퀴 세기용)]
    }
  }
  all.sort((a, b) => a[0] - b[0]);
  // 바퀴 창 [wa, wb] — tNow에서 앞뒤로 세는 각이 2π·turns가 될 때까지
  const T0 = all[0][0], T1 = all.reduce((m, p) => Math.max(m, p[1]), -Infinity);
  const tc = Math.min(Math.max(tNow, T0), T1);
  const lim = 2 * Math.PI * turns;
  let wb = T1, rem = lim, cur = tc;
  for (const [a, b, , w] of all) {
    const lo = Math.max(a, cur);
    if (b <= lo) continue;
    if (w * (b - lo) >= rem) { wb = lo + rem / w; break; }
    rem -= w * (b - lo); cur = b;
  }
  let wa = T0; rem = lim; cur = tc;
  for (let j = all.length - 1; j >= 0; j--) {
    const [a, b, , w] = all[j];
    const hi = Math.min(b, cur);
    if (hi <= a) continue;
    if (w * (hi - a) >= rem) { wa = hi - rem / w; break; }
    rem -= w * (hi - a); cur = a;
  }
  const per = [];
  let total = 0;
  for (const [a, b, w] of all) {
    const a2 = Math.max(a, wa), b2 = Math.min(b, wb);
    if (b2 <= a2 && !(a === b && a >= wa && a <= wb)) continue;
    const k = Math.min(2000, Math.max(1, Math.ceil(w * (b2 - a2) / (4 * Math.PI / 180))));
    per.push([a2, b2, k]);
    total += k;
  }
  let lo = 0, hi = per.length; // 쓸 구간 [lo, hi)
  if (total > budget) {
    let c = per.findIndex(p => p[1] >= tNow);
    if (c < 0) c = per.length - 1;
    lo = c; hi = c + 1;
    let n = per[c][2];
    while (n < budget && (lo > 0 || hi < per.length)) { // 양쪽으로 번갈아 넓힌다
      if (lo > 0) { lo--; n += per[lo][2]; }
      if (hi < per.length && n < budget) { n += per[hi][2]; hi++; }
    }
  }
  const times = [];
  for (let j = lo; j < hi; j++) {
    const [a, b, k] = per[j];
    for (let m = 0; m < k; m++) times.push(a + (b - a) * m / k);
  }
  if (hi > lo) times.push(per[hi - 1][1]);
  // 겹치는 구간(영역 경계)에서 같은 시각을 두 번 넣지 않게 — 정렬 뒤 거의 같은 시각을 뺀다
  times.sort((x, y) => x - y);
  const out = times.filter((t, i) => i === 0 || t - times[i - 1] > 1e-3);
  // atStart·atEnd: 창이 자료 처음·끝에 붙어 있다 — 그쪽으로는 더 밀어 봐야 같은 창이다
  const atStart = lo === 0 && wa <= T0, atEnd = hi === per.length && wb >= T1;
  return { times: out, from: out[0], to: out.at(-1), whole: atStart && atEnd, atStart, atEnd };
}

// ---------- 근접 마일스톤 카메라 ----------
// 근접 장면은 천체와 탐사선이 한 화면에 들게 — 천체 중심을 보되, 천체→탐사선 방향(rel)에 수직인 쪽에서 본다
// (그래야 탐사선이 천체 옆에 서고 카메라 옆을 스쳐 가지 않는다). 수직 방향 중 해 쪽(sun: 천체→해)을 고르고,
// 해가 rel과 거의 나란하면 지금 카메라 방향(back: 천체→카메라)을 쓴다.
// 거리는 기본 보기(viewDist)와, 탐사선이 화면 가운데에서 반화각(half)의 75% 안에 드는 거리 중 큰 것.
// 그 거리가 기본 보기의 5배를 넘으면(천체가 화면의 약 12%보다 작아짐) null — 먼 근접 비행은 기본 보기로 둔다.
export const FLYBY_FILL = 0.75, FLYBY_MAX_ZOOM_OUT = 5;
export function flybyView(rel, sun, back, viewDist, half) {
  const r = Math.hypot(...rel);
  if (!(r > 0)) return null;
  const dist = Math.max(viewDist, r / Math.tan(half * FLYBY_FILL));
  if (dist > viewDist * FLYBY_MAX_ZOOM_OUT) return null;
  const u = rel.map(v => v / r);
  const perp = v => { const k = v[0] * u[0] + v[1] * u[1] + v[2] * u[2]; return v.map((x, i) => x - k * u[i]); };
  let dir = perp(sun);
  const sl = Math.hypot(...sun);
  if (Math.hypot(...dir) < 0.2 * sl) dir = perp(back);
  if (Math.hypot(...dir) < 1e-9) dir = perp(Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
  const n = Math.hypot(...dir);
  return { dir: dir.map(v => v / n), dist };
}

// 궤적 투명도 — 탐사선이 화면에서 px 화소 크기일 때. 3px까지 1, 28px부터 0(천체 궤도선과 같은 꼴)
export function trailFade(px) {
  return Math.min(1, Math.max(0, 1 - (px - 3) / 25));
}
