// 소행성 카테고리 6개 자세(IAU 2015, 아로코스는 NH SPICE nh_arrokoth_002) 검사 — 기준값: JPL Horizons
//   horizons_asteroids_rot.txt · _vec.txt(tools/fetch_rot_smallworlds.py asteroids). 방식은 smallworlds_rot.test.mjs와 같다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bodyLonLat } from '../src/ephemeris.js';

const JD = { '1950-Jun-18': 2433450.5, '2000-Jan-01': 2451544.5, '2015-Jul-14': 2457217.5, '2026-Nov-21': 2461365.5, '2046-Mar-01': 2468405.5 };
const lines = f => readFileSync(new URL(f, import.meta.url), 'utf8').split(/\r?\n/).filter(l => l.trim());
const radii = {};
for (const l of lines('./horizons_asteroids_rot.txt').filter(l => l.startsWith('# radii'))) {
  const [, , k, a, b, c] = l.trim().split(/\s+/); radii[k] = { A: +a, B: +b, C: +c };
}
const data = f => lines(f).filter(l => !l.startsWith('#')).map(l => l.trim().split(/\s+/));
const rows = data('./horizons_asteroids_rot.txt').map(([key, obs, date, time, lonE, lat, lt]) => {
  if (!(date in JD)) throw new Error(`JD 표에 없는 날짜: ${date}`);
  const [h, m, s] = time.split(':').map(Number);
  return { key, jd: JD[date] + (h + m / 60 + s / 3600) / 24, lonE: +lonE, latG: +lat, lt: +lt };
});
const vec = data('./horizons_asteroids_vec.txt').map(([key, jp, x, y, z]) => ({ key, jp: +jp, r: [+x, +y, +z] }));
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
// 자세만(Horizons 위치로 방향을 잡음) 댄다. 2026-12-01 실측:
//   루테티아·이다·가스프라·스테인스 — 동경 차 0.00003° 안(100년에 걸친 5개 날짜 — 극과 W가 다르면 동경도 어긋난다).
//   위도는 Horizons 「측지 위도」가 길쭉한 소행성에서 (a,a,c)·(a,b,c) 어느 환산과도 맞지 않아(이다 앱 중심 −22.2° 대 Horizons −83.2°)
//   부호만 본다.
//   베스타는 Horizons가 다른 판 자전 모형을 쓴다(반지름도 284.62·277.24·226.33으로 pck00011의 289·280·229와 다름) — 동경 차 최대 4.00°(1950년),
//   앱은 IAU 2015(pck00011)를 쓴다. 아로코스는 Horizons가 NH 2024 값(nh_arrokoth_002)이 아닌 모형이라 대조하지 않는다 — 아래 따로.
const EXACT = ['lutetia', 'ida', 'gaspra', 'steins'];
const err = r => {
  const v = vec.find(x => x.key === r.key && Math.abs(x.jp - (r.jd - r.lt / 1440)) < 1e-6);
  assert.ok(v, '같은 시각 위치 자료');
  const p = bodyLonLat(r.key, v.jp, v.r.map(x => -x));
  return { lon: angDiff(p.lonE, r.lonE), sameSign: Math.sign(p.lat) === Math.sign(r.latG) };
};

test('기준값이 천체 6 × 날짜 5', () => { assert.equal(rows.length, 30); assert.equal(vec.length, 30); });
for (const r of rows.filter(r => EXACT.includes(r.key))) {
  test(`${r.key} JD ${r.jd} — Horizons 위치로 잰 태양 직하점 동경이 0.001° 안, 위도 부호가 같다`, () => {
    const e = err(r);
    assert.ok(e.lon < 0.001, `동경 오차 ${e.lon.toFixed(5)}`);
    assert.ok(e.sameSign, '위도 부호');
  });
}
test('베스타: Horizons(다른 판 자전 모형)와 동경 4.5° 안 · 위도 부호 같음', () => {
  for (const r of rows.filter(r => r.key === 'vesta')) { const e = err(r); assert.ok(e.lon < 4.5 && e.sameSign, `${r.jd} ${e.lon}`); }
});

// 아로코스: NH SPICE nh_arrokoth_002.tpc 값을 그대로 옮겼는지 — 근접 비행(2019-01-01 05:33:22 UTC ≈ JD TDB 2458484.7321) 자전각
import { rotationAngles } from '../src/ephemeris.js';
test('아로코스: 극 RA 319.3685820° · Dec −25.5875063°, 근접 비행 때 W = 71.9541475 + 559.3936173·d (mod 360)', () => {
  const jd = 2458484.5 + (5 + 34.5 / 60) / 24, d = jd - 2451545.0;
  const a = rotationAngles('arrokoth', jd);
  assert.ok(Math.abs(a.ra - 319.3685820) < 1e-9 && Math.abs(a.dec + 25.5875063) < 1e-9);
  const W = (71.9541475 + 559.393617318826386509 * d) % 360;
  assert.ok(angDiff(((a.W % 360) + 360) % 360, W) < 1e-6, `${a.W % 360} 대 ${W}`);
  assert.ok(Math.abs(W - 233.904) < 0.01, `W ${W}`); // 2021년 판(184.4589 + 542.7774·d)으로도 234.44° — 근접 비행 때 두 판이 0.5° 안
});
