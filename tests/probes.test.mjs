// 탐사선 위치(src/probes.js) — 받은 마디를 잇는 식이 Horizons와 맞는지(tests/horizons_probes.json, tools/fetch_probes.py check),
// 영역 경계에서 섞는 규칙, 마일스톤 목록(src/probe_list.js).
// 허용치: 구간 중심 기준 거리 r의 1%(태양 기준은 0.01%) + 0.01km — 만들 때 쓴 기준(fetch_probes.py REL)과 같다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { kepler, interpNode, makeProbe, segRel, probePos, rv2eq, eq2r, smooth } from '../src/probes.js';
import { PROBES, milestoneMs, yearsText, HUYGENS_LANDING_MS, modelFileAt, MATERIAL_FIX } from '../src/probe_list.js';
import { julianDateTT, ttMinusUtc as appTtMinusUtc, utcMsOfTT } from '../src/ephemeris.js';
import { secOfJd, flybyView, FLYBY_FILL, FLYBY_MAX_ZOOM_OUT } from '../src/probes.js';

const dir = new URL('../textures/probes/', import.meta.url);
const centers = JSON.parse(fs.readFileSync(new URL('centers.json', dir), 'utf8'));
const H = JSON.parse(fs.readFileSync(new URL('./horizons_probes.json', import.meta.url), 'utf8'));
const load = key => {
  const meta = JSON.parse(fs.readFileSync(new URL(`${key}.json`, dir), 'utf8'));
  const b = fs.readFileSync(new URL(`${key}.bin`, dir));
  return makeProbe(meta, new Float64Array(b.buffer, b.byteOffset, b.length / 8), centers);
};
const len = v => Math.hypot(...v);

test('케플러: 원 궤도 반 바퀴 뒤 반대편, 직선(mu≈0)은 등속', () => {
  const mu = 398600.4, r = 7000, v = Math.sqrt(mu / r), P = 2 * Math.PI * Math.sqrt(r ** 3 / mu);
  const p = kepler([r, 0, 0, 0, v, 0], 0, P / 2, mu);
  assert.ok(Math.abs(p[0] + r) < 1e-3 && Math.abs(p[1]) < 1e-3, `${p}`);
  const q = kepler([r, 0, 0, 0, v, 0], 0, P / 4, mu); // 반시계(+y로 출발) — 사분의 일 바퀴 뒤 +y
  assert.ok(Math.abs(q[1] - r) < 1e-3 && Math.abs(q[0]) < 1e-3, `${q}`);
  assert.deepEqual(kepler([1, 2, 3, 0.5, 0, -1], 0, 10, 0), [6, 2, -7]);
  // 쌍곡선: 근점에서 속도가 탈출 속도의 1.5배 — 시간을 거꾸로 돌려도 대칭
  const vh = 1.5 * Math.sqrt(2 * mu / r);
  const a = kepler([r, 0, 0, 0, vh, 0], 0, 3600, mu), b = kepler([r, 0, 0, 0, vh, 0], 0, -3600, mu);
  assert.ok(Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] + b[1]) < 1e-6 && a[1] > 0);
});

test('춘분점 요소 왕복(적도·원 궤도 포함)', () => {
  const mu = 42828.37;
  for (const s of [[7000, 100, -300, 0.2, 2.1, 1.0], [5000, 0, 0, 0, Math.sqrt(mu / 5000), 0], [-4000, 3000, 1000, -1.2, -1.9, 0.3]]) {
    const r = eq2r(rv2eq(s, 0, mu));
    assert.ok(len([r[0] - s[0], r[1] - s[1], r[2] - s[2]]) < 1e-6, `${s} → ${r}`);
  }
});

test('마디 위에서는 마디 값 그대로', () => {
  const pr = load('lro');
  const s = pr.segs.find(q => q.c === 'moon');
  for (const i of [s.i + 3, s.i + 1000]) {
    const t = pr.data[i * 7];
    const p = segRel(pr, s, t);
    assert.ok(len([p[0] - pr.data[i * 7 + 1], p[1] - pr.data[i * 7 + 2], p[2] - pr.data[i * 7 + 3]]) < 1e-6);
  }
});

for (const key of Object.keys(H)) {
  test(`${key}: 임의 시각 ${H[key].length}개가 Horizons와 맞는다(가장 안쪽 구간 중심 기준)`, () => {
    const pr = load(key);
    let worst = 0;
    for (const [t, c, x, y, z] of H[key]) {
      const segs = pr.segs.filter(s => s.c === c && t >= s.t0 && t <= s.t1);
      assert.equal(segs.length, 1, `${key} ${t} ${c} 구간 ${segs.length}개`);
      const p = segRel(pr, segs[0], t);
      const err = len([p[0] - x, p[1] - y, p[2] - z]), tol = (c === 'sun' ? 1e-4 : 1e-2) * len([x, y, z]) + 0.01;
      worst = Math.max(worst, err / tol);
      assert.ok(err <= tol, `${key} t=${t} ${c}: 차이 ${err.toFixed(3)}km > ${tol.toFixed(3)}`);
    }
  });
}

test('영역 경계: R/2 안은 안쪽 중심만, R 밖 자료는 없음, 사이는 거리로 섞음', () => {
  // 가짜 자료 — 태양 기준 정지 점 하나, 행성 기준 구간이 겹친다
  const cen = { sun: { gm: 0, R: null, parent: null }, pl: { gm: 0, R: 1000, parent: 'sun' } };
  const mk = rel => [0, ...rel, 0, 0, 0, 100, ...rel, 0, 0, 0];
  const data = new Float64Array([...mk([5000, 0, 0]), ...mk([700, 0, 0])]);
  const pr = makeProbe({ t0: 0, t1: 100, segs: [{ c: 'sun', i: 0, n: 2 }, { c: 'pl', i: 2, n: 2 }] }, data, cen);
  const abs = (c) => (c === 'pl' ? [4000, 0, 0] : [0, 0, 0]); // 앱 행성 위치는 Horizons보다 300km 어긋났다고 하자 → 안쪽 4700, 바깥 5000
  const w = smooth((1000 - 700) / 500);
  const p = probePos(pr, 50, abs);
  assert.equal(p.center, 'pl');
  assert.ok(Math.abs(p.abs[0] - (5000 * (1 - w) + 4700 * w)) < 1e-9, `${p.abs}`);
  // 안쪽 R/2 안: 안쪽만
  data[2 * 7 + 1] = data[3 * 7 + 1] = 400;
  assert.equal(probePos(pr, 50, abs).abs[0], 4400);
  // 기간 밖은 없음
  assert.equal(probePos(pr, 101, abs), null);
});

test('마일스톤 77개 · 시각이 궤적 안 · 착륙 시각', () => {
  assert.equal(PROBES.reduce((n, p) => n + p.milestones.length, 0), 77);
  const range = [Date.UTC(1997, 9, 15, 9, 30), Date.UTC(2017, 8, 15, 10, 31)];
  const cas = PROBES.find(p => p.key === 'cassini').milestones;
  assert.equal(milestoneMs(cas[0], range), range[0]);
  assert.equal(milestoneMs(cas.at(-1), range), range[1] - 600e3);
  assert.equal(milestoneMs(cas[9], range), Date.UTC(2005, 6, 14, 19, 55, 21));
  assert.equal(milestoneMs(cas[11], range), Date.UTC(2013, 6, 19, 12));
  for (const p of PROBES) for (let i = 1; i < p.milestones.length; i++) {
    assert.ok(milestoneMs(p.milestones[i], [0, 4e12]) >= milestoneMs(p.milestones[i - 1], [0, 4e12]) || p.milestones[i][3] === 'end', `${p.key} ${i} 순서`);
  }
  assert.equal(new Date(HUYGENS_LANDING_MS).toISOString(), '2005-01-14T11:38:11.000Z');
});

// 근접 비행 마일스톤(시각·km가 적힌 것): 그 시각이 궤적의 최근접이고 적힌 거리가 그 최근접 거리다.
// 처음 표는 TDB 시각을 UTC로 적어 40~140초 늦었다 — 포보스 근접은 그 사이 3km/s로 멀어져 59km가 188km로 보였다.
// 기준 천체가 궤적 구간 중심인 것만(소행성·트리톤은 앱에 중심 구간이 없다). 시각은 궤적 최근접과 10초 안(먼 근접은 바닥이 평평해 보간 오차로 최근접 시각이 수십 초 흔들린다 —
// 그때는 그 시각 거리가 최근접의 1만분의 1 안이면 된다(카시니 토성 궤도 진입은 엔진 분사 중이라 보간이 0.26% 어긋나 최근접이 39초 밀림 — 그 시각 차 4.5km). 옛 해왕성 시각은 0.2% 차), 거리는 1%+1km
// 실제 TT − UTC(윤초 표, 1977~) — 앱의 ttMinusUtc와 따로 적어 대조한다(예전 앱은 69.184초 고정이라 1980년에 18초 밀렸다)
const LEAPS = [[1977, 0, 16], [1978, 0, 17], [1979, 0, 18], [1980, 0, 19], [1981, 6, 20], [1982, 6, 21], [1983, 6, 22], [1985, 6, 23],
  [1988, 0, 24], [1990, 0, 25], [1991, 0, 26], [1992, 6, 27], [1993, 6, 28], [1994, 6, 29], [1996, 0, 30], [1997, 6, 31], [1999, 0, 32],
  [2006, 0, 33], [2009, 0, 34], [2012, 6, 35], [2015, 6, 36], [2017, 0, 37]];
const ttMinusUtc = ms => 32.184 + LEAPS.filter(([y, mo]) => ms >= Date.UTC(y, mo, 1)).at(-1)[2];
test('TT − UTC: 1977년부터 윤초 표와 같고, 그 전은 ΔT 다항식(1972년에 이어짐), 역변환', () => {
  for (const [y, mo, s] of LEAPS) {
    const at = Date.UTC(y, mo, 1);
    assert.equal(appTtMinusUtc(at), 32.184 + s, `${y}-${mo + 1}`);
    assert.equal(appTtMinusUtc(at - 1000), 32.184 + s - 1, `${y}-${mo + 1} 직전`);
  }
  for (let ms = Date.UTC(1977, 0, 1); ms < Date.UTC(2050, 0, 1); ms += 37 * 864e5) assert.equal(appTtMinusUtc(ms), ttMinusUtc(ms));
  // 다항식 상수항 — 1800 13.72 · 1900 −2.79 · 1950 29.07 s, 1972 직전과 1972-01-01(42.184)이 0.1 s 안
  const near = (y, v, tol) => { const d = appTtMinusUtc(Date.UTC(y, 0, 1)); assert.ok(Math.abs(d - v) < tol, `${y}: ${d}`); };
  near(1800, 13.72, 0.01); near(1900, -2.79, 0.1); near(1950, 29.07, 0.01);
  // 다항식 구간마다 관측 ΔT(NASA 「Historical values of ΔT」 표) — 0.5 s 안
  for (const [y, v] of [[1820, 12.0], [1840, 5.7], [1860, 7.8], [1880, -5.4], [1910, 10.4], [1920, 21.2], [1930, 24.0], [1940, 24.3], [1955, 31.1], [1960, 33.2], [1970, 40.2]]) near(y, v, 0.5);
  assert.ok(Math.abs(appTtMinusUtc(Date.UTC(1972, 0, 1) - 1) - 42.184) < 0.1);
  for (const ms of [Date.UTC(1830, 4, 3, 7), Date.UTC(1980, 10, 12, 5, 40, 22), Date.UTC(2026, 10, 30)])
    assert.ok(Math.abs(utcMsOfTT(julianDateTT(ms)) - ms) < 1, `${new Date(ms).toISOString()}`);
});
test('근접 비행 마일스톤: 적힌 시각이 최근접, 적힌 거리가 그 거리', () => {
  let n = 0;
  for (const p of PROBES) {
    let pr = null;
    for (const m of p.milestones) {
      const km = /([\d,]+)km/.exec(m[1]);
      if (m[3] || !km || !/\d\d:\d\d/.test(m[0])) continue;
      pr ??= load(p.key);
      const segs = pr.segs.filter(s => s.c === m[2]);
      if (!segs.length) continue;
      const dist = t => { for (const s of segs) if (t >= s.t0 && t <= s.t1) { const r = segRel(pr, s, t); if (r) return len(r); } return Infinity; };
      const ms = milestoneMs(m, [0, 4e12]), t0 = secOfJd(julianDateTT(ms));
      let min = Infinity, at = 0;
      for (let dt = -600; dt <= 600; dt++) { const d = dist(t0 + dt); if (d < min) { min = d; at = dt; } }
      // 소행성 넷은 Horizons 궤도 해가 탐사선 항법으로 다듬어지지 않아 거리가 문헌과 몇 % 다르다(탐사선목록.md — 적힌 거리는 그대로 둠).
      //   그 넷은 시각만 엄격히, 거리는 5% 안. 아로코스는 NH로 다듬은 해(fetch_probes.py SMALL)라 다른 근접 비행과 같이 1%
      const loose = ['gaspra', 'ida', 'steins', 'lutetia'].includes(m[2]);
      const said = +km[1].replace(/,/g, ''), tol = (loose ? 0.05 : 0.01) * min + 1;
      assert.ok(Math.abs(at) <= 10 || dist(t0) - min < 1e-4 * min + 0.05, `${p.key} ${m[0]} ${m[1]}: 최근접이 ${at}초 뒤(그 시각 ${dist(t0).toFixed(1)}km, 최근접 ${min.toFixed(1)}km)`);
      assert.ok(Math.abs(said - min) < tol, `${p.key} ${m[1]}: 적힌 ${said}km, 궤적 ${min.toFixed(1)}km`);
      n++;
    }
  }
  assert.ok(n >= 30, `확인한 마일스톤 ${n}개`);
});

test('목록 옆 기간 문구', () => {
  assert.equal(yearsText([Date.UTC(1977, 8, 5), Date.UTC(2050, 11, 31)], true), '1977~');
  assert.equal(yearsText([Date.UTC(1989, 9, 19), Date.UTC(2003, 8, 21)], false), '1989–2003');
});

test('카시니 모델: 하위헌스 분리(2004-12-25 02:01) 전에는 붙은 모델, 뒤에는 뗀 모델', () => {
  const c = PROBES.find(p => p.key === 'cassini');
  assert.equal(modelFileAt(c, Date.UTC(2004, 11, 25, 2, 0)), 'cassini_huygens.glb');
  assert.equal(modelFileAt(c, Date.UTC(2004, 11, 25, 2, 2)), 'cassini.glb');
  assert.equal(modelFileAt(PROBES[0], 0), 'voyager.glb');
});

test('궤적 창: 자료 끝에 붙으면 atEnd', async () => {
  const { trailTimes } = await import('../src/probes.js');
  const pr = load('lro');
  const w = trailTimes(pr, pr.t1 + 1e6, 20000);
  assert.ok(w.atEnd && !w.atStart && Math.abs(w.to - pr.t1) < 1);
  const w0 = trailTimes(pr, pr.t0 - 1e6, 20000);
  assert.ok(w0.atStart && !w0.atEnd);
});

test('궤적 창: 행성을 도는 동안은 앞뒤 한 바퀴씩, 태양을 도는 항해는 처음부터', async () => {
  const { trailTimes } = await import('../src/probes.js');
  const pr = load('cassini');
  const sec = ms => (ms - Date.UTC(2000, 0, 1, 11, 58, 55, 816)) / 1000; // J2000 TDB ≈ UTC 11:58:55.816
  const DAY = 86400;
  // 2008-06: 토성 둘레 궤도 주기 약 16일 — 창은 앞뒤 한 바퀴(두 주기 안팎), 13년 투어 전부가 아니다
  const t = sec(Date.UTC(2008, 5, 1));
  const w = trailTimes(pr, t);
  // 그 시각 토성 기준 궤도 주기(가장 가까운 마디의 활력 방정식)
  const sg = pr.segs.find(q => q.c === 'saturn' && t >= q.t0 && t <= q.t1), d = pr.data;
  let k = sg.i; while (k < sg.i + sg.n - 1 && d[(k + 1) * 7] <= t) k++;
  const r = Math.hypot(d[k * 7 + 1], d[k * 7 + 2], d[k * 7 + 3]), v = Math.hypot(d[k * 7 + 4], d[k * 7 + 5], d[k * 7 + 6]);
  const P = 2 * Math.PI * Math.sqrt((1 / (2 / r - v * v / sg.gm)) ** 3 / sg.gm);
  const ahead = (w.to - t) / P, behind = (t - w.from) / P; // 도는 각을 |v|/r로 세므로 한 주기와 정확히 같지는 않다
  assert.ok(ahead > 0.85 && ahead < 1.35 && behind > 0.85 && behind < 1.35, `주기 ${(P / DAY).toFixed(1)}일, 앞 ${ahead.toFixed(2)} 뒤 ${behind.toFixed(2)}`);
  assert.ok(w.from < t && w.to > t && !w.whole && !w.atStart && !w.atEnd);
  // 1999-08(지구 근접): 태양 둘레 항해 — 발사부터 다 그린다, 앞으로는 토성 도착 뒤 한 바퀴에서 끊긴다
  const c = trailTimes(pr, sec(Date.UTC(1999, 7, 18)));
  assert.ok(c.atStart && Math.abs(c.from - pr.t0) < 1, `${c.from - pr.t0}`);
  assert.ok(!c.atEnd && c.to < sec(Date.UTC(2004, 11, 1)) && c.to > sec(Date.UTC(2004, 6, 1)), `${new Date(c.to * 1000 + Date.UTC(2000, 0, 1, 12)).toISOString()}`);
  // 시간 방향: 창 안 점은 오름차순
  assert.ok(w.times.every((x, i) => i === 0 || x > w.times[i - 1]));
});

test('근접 마일스톤 카메라: 탐사선 방향에 수직·해 쪽, 탐사선이 화면 안, 먼 근접은 기본 보기', () => {
  const half = 0.3, vd = 100;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // 포보스처럼 기본 보기 거리보다 안쪽을 지나는 탐사선 — 해는 +x·+y 사이, 탐사선은 +x
  const v = flybyView([20, 0, 0], [1e8, 1e8, 0], [0, 0, 1], vd, half);
  assert.ok(Math.abs(dot(v.dir, [1, 0, 0])) < 1e-12, `수직 아님 ${v.dir}`);
  assert.ok(v.dir[1] > 0.999, `해 쪽(+y)이 아님 ${v.dir}`);
  assert.equal(v.dist, vd); // 이미 들어오면 기본 거리 그대로
  // 탐사선이 화면 가운데에서 보이는 각 — 반화각의 75% 안
  const cam = v.dir.map(x => x * v.dist), toP = [20 - cam[0], -cam[1], -cam[2]];
  const ang = Math.acos(dot(toP, cam.map(x => -x)) / (Math.hypot(...toP) * v.dist));
  assert.ok(ang <= half * FLYBY_FILL + 1e-12, `${ang}`);
  // 조금 더 멀면 물러나서 담는다 — 탐사선이 정확히 75% 자리
  const w = flybyView([0, 0, 60], [0, 5, 0], [1, 0, 0], vd, half);
  assert.ok(Math.abs(w.dist - 60 / Math.tan(half * FLYBY_FILL)) < 1e-9 && w.dist > vd);
  assert.ok(w.dir[1] > 0.999 && Math.abs(w.dir[2]) < 1e-12);
  // 해가 탐사선과 거의 같은 방향이면 지금 카메라 방향(수직 성분)을 쓴다
  const z = flybyView([10, 0, 0], [1, 0.01, 0], [0.5, 0, -2], vd, half);
  assert.ok(z.dir[2] < -0.999 && Math.abs(z.dir[0]) < 1e-12, `${z.dir}`);
  // 기본 거리의 FLYBY_MAX_ZOOM_OUT배를 넘게 물러나야 하면 null
  const far = FLYBY_MAX_ZOOM_OUT * vd * Math.tan(half * FLYBY_FILL);
  assert.ok(flybyView([far * 0.99, 0, 0], [0, 1, 0], [0, 0, 1], vd, half));
  assert.equal(flybyView([far * 1.01, 0, 0], [0, 1, 0], [0, 0, 1], vd, half), null);
});

// 궤적 흐림 — 탐사선이 화면에서 작으면 다 보이고, 다가가 커질수록 옅어져 사라진다(2026-12-01)
import { trailFade } from '../src/probes.js';
test('탐사선 궤적: 다가가면 서서히 옅어진다', () => {
  assert.equal(trailFade(0.5), 1);
  assert.equal(trailFade(3), 1);
  assert.equal(trailFade(28), 0);
  assert.equal(trailFade(200), 0);
  const a = trailFade(8), b = trailFade(15), c = trailFade(22);
  assert.ok(a > b && b > c && c > 0 && a < 1, '가까울수록(화면에서 클수록) 작아야 한다');
});

// 모델 재질 — 이름에 black·dark·grey·silver가 든 재질은 (고친 뒤) 무채색이어야 한다(갈릴레오 bus:black이 파랗던 것)
test('탐사선 모델: 검정·회색·은색 재질은 무채색', () => {
  const dir = new URL('../textures/probes/models/', import.meta.url);
  let n = 0;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.glb'))) {
    const b = fs.readFileSync(new URL(f, dir));
    const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
    for (const m of j.materials ?? []) {
      const c = MATERIAL_FIX[m.name] ?? m.pbrMetallicRoughness?.baseColorFactor;
      if (!c || !/black|dark|grey|gray|silver/i.test(m.name ?? '')) continue;
      n++;
      const chroma = Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
      assert.ok(chroma < 0.06, `${f} ${m.name} 색 ${c.slice(0, 3).map(v => v.toFixed(3))}`);
    }
  }
  assert.ok(n >= 10, `검사한 재질 ${n}개`);
  assert.deepEqual(MATERIAL_FIX['bus:black'], [0.184, 0.184, 0.184]);
});

// 궤적 기준 천체(2026-12-01 사용자 결정) — 붙잡혀 도는 천체와 보는 천체의 관계로 정한다
import { boundCenter, trailFrame } from '../src/probes.js';
test('붙잡혀 도는 천체: 카시니 엔셀라두스 근접은 토성 · 보이저 항해는 없음 · LRO는 달 · 카시니 순항은 없음', () => {
  const sec = ms => secOfJd(julianDateTT(ms));
  assert.equal(boundCenter(load('cassini'), sec(Date.UTC(2005, 6, 14, 19, 55, 21))), 'saturn');
  assert.equal(boundCenter(load('cassini'), sec(Date.UTC(2000, 11, 30, 10, 4, 22))), null); // 목성 근접 비행(쌍곡선)
  assert.equal(boundCenter(load('voyager1'), sec(Date.UTC(1990, 0, 1))), null);
  assert.equal(boundCenter(load('voyager1'), sec(Date.UTC(1980, 10, 12, 5, 41))), null); // 타이탄 근접 — 토성에도 쌍곡선
  assert.equal(boundCenter(load('galileo'), sec(Date.UTC(1996, 5, 27, 6, 29))), 'jupiter'); // 가니메데 근접
  assert.equal(boundCenter(load('lro'), sec(Date.UTC(2015, 0, 1))), 'moon');
});
test('궤적 기준: 보는 천체가 붙잡힌 천체·그 위성이면 붙잡힌 천체, 그 행성이면 행성, 아니면 태양', () => {
  const parent = { enceladus: 'saturn', titan: 'saturn', moon: 'earth' };
  const pOf = k => parent[k];
  assert.equal(trailFrame('saturn', 'saturn', pOf), 'saturn');
  assert.equal(trailFrame('saturn', 'enceladus', pOf), 'saturn');
  assert.equal(trailFrame('moon', 'earth', pOf), 'earth');
  assert.equal(trailFrame('moon', 'moon', pOf), 'moon');
  assert.equal(trailFrame('saturn', 'earth', pOf), 'sun');
  assert.equal(trailFrame('saturn', 'sun', pOf), 'sun');
  assert.equal(trailFrame(null, 'jupiter', pOf), 'sun');
  assert.equal(trailFrame('moon', 'saturn', pOf), 'sun');
});
