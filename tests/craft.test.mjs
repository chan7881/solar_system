// 탐사선 모형 — 구운 파일의 실제 치수 · 재질표 · 자세 방향
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseCraft, matOf, attitude, CRAFT, litDir, LIT_ANGLE } from '../src/craft_data.js';
import { PROBES, HUYGENS } from '../src/probe_list.js';

const BAKED = new URL('../textures/probes/baked/', import.meta.url);
const load = n => { const b = fs.readFileSync(new URL(n + '.bin', BAKED)); return parseCraft(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const FILES = [...new Set([...PROBES, HUYGENS].flatMap(p => [p.model, p.modelAfter?.[1]]).filter(Boolean))];
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b}`);
// 재질(정규식)에 드는 꼭짓점들(m)
const points = (h, re = /./) => h.groups.filter(g => re.test(g.m) || re.source === '.').flatMap(g => Array.from(h.index.subarray(g.s, g.s + g.c), i => [0, 1, 2].map(k => h.pos[4 * i + k] / 32767 * h.R)));
const span = (P, k) => { let a = Infinity, b = -Infinity; for (const p of P) { a = Math.min(a, p[k]); b = Math.max(b, p[k]); } return b - a; };

test('모형 11개: 파일·자세·재질·질감이 모두 있다', () => {
  assert.equal(FILES.length, 11);
  for (const f of FILES) {
    const h = load(f);
    assert.ok(CRAFT[f]?.view > 0, f + ' 자세·크기');
    assert.equal(h.groups.reduce((s, g) => s + g.c, 0), h.ni, f + ' 묶음 합');
    assert.ok(h.index.reduce((m, i) => Math.max(m, i), 0) < h.n, f + ' 색인');
    // 법선은 모두 길이 1, 남는 칸은 0, AO는 0 이상
    let good = 0;
    for (let i = 0; i < h.n; i++) if (Math.abs(Math.hypot(h.nrm[4 * i], h.nrm[4 * i + 1], h.nrm[4 * i + 2]) / 127 - 1) < 0.02 && h.nrm[4 * i + 3] === 0 && h.pos[4 * i + 3] >= 0) good++;
    assert.equal(good, h.n, `${f} 법선`);
    for (const g of h.groups) {
      const m = matOf(f, g.m);
      assert.ok(m, `${f} 재질 「${g.m}」`);
      if (m.map) assert.ok(fs.existsSync(new URL(`tex/${m.map}.jpg`, BAKED)), m.map);
      if (/black|dark|grey|gray|silver/i.test(g.m) && !m.map) assert.ok(Math.max(...m.c) - Math.min(...m.c) < 0.06, `${f} ${g.m} 무채색`);
    }
  }
});

test('실제 치수(m)', () => {
  // 보이저 고이득 안테나 지름 3.66
  const dish = points(load('voyager')).filter(p => p[1] > 1 && p[1] < 1.7).map(p => Math.hypot(p[0], p[2])).filter(r => r < 1.95);
  near(2 * Math.max(...dish), 3.66, 0.05, '보이저 안테나');
  near(Math.max(...points(load('galileo')).map(p => Math.hypot(p[0], p[1]))), 11, 0.05, '갈릴레오 자력계 막대');
  const lro = points(load('lro'), /solarpanel-\d$/);
  near(span(lro, 2), 4.27, 0.03, 'LRO 전지판 폭'); near(span(lro, 0), 3.0, 0.25, 'LRO 전지판 길이(3.21)');
  near(span(points(load('marsexpress')), 0), 12, 0.05, '마스 익스프레스 전지판'); near(span(points(load('marsexpress')), 2), 40, 2.5, 'MARSIS 안테나');
  near(span(points(load('rosetta')), 0), 32, 0.1, '로제타 전지판'); near(span(points(load('dawn')), 0), 19.7, 0.1, '돈 전지판');
  near(span(points(load('messenger'), /heatshield/), 1), 2.5, 0.2, '메신저 가리개');
  near(span(points(load('cassini'), /dish/), 0), 4, 0.1, '카시니 안테나');
  near(span(points(load('newhorizons'), /AO_dish/), 0), 2.1, 0.1, '뉴호라이즌스 안테나');
});

test('자세: aim 축은 목표를 정확히, up 축은 그쪽을, 뒤집힘 없이', () => {
  const u = [0.3, -0.2, 0.9], v = [0, 1, 0], l = Math.hypot(...u);
  for (const [k, c] of Object.entries(CRAFT)) {
    const a = c.aim[0], b = c.up[0], [x, y, z] = attitude(a, u, b, v);
    const turn = p => [0, 1, 2].map(i => x[i] * p[0] + y[i] * p[1] + z[i] * p[2]);
    turn(a).forEach((w, i) => near(w, u[i] / l, 1e-12, `${k} aim`));
    assert.ok(turn(b)[1] > 0.9, `${k} up`);
    near(x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0]), 1, 1e-12, `${k} 거울상 아님`);
  }
  for (const w of attitude([0, 1, 0], [0, 1, 0], [0, 0, 1], [0, 1, 0]).flat()) assert.ok(Number.isFinite(w), '두 방향이 나란할 때');
});

test('자세: 안테나 쪽이 aim 축, 전지판은 해에 수직', () => {
  // 안테나 접시(재질 이름에 dish)는 몸체 원점에서 aim 쪽에 있다
  for (const f of ['cassini', 'cassini_huygens', 'newhorizons']) {
    const P = points(load(f), /dish/i), k = CRAFT[f].aim[0].indexOf(1);
    assert.ok(P.reduce((s, p) => s + p[k], 0) / P.length > 0.3, f);
  }
  // 전지판은 aim(해) 방향으로 얇다
  for (const [f, re] of [['dawn', /shiny_panel/], ['rosetta', /shiny_panel/], ['lro', /solarpanel-\d$/]]) {
    assert.equal(CRAFT[f].aim[1], 'sun');
    assert.ok(span(points(load(f), re), CRAFT[f].aim[0].indexOf(1)) < 0.6, f);
  }
  // 메신저 가리개는 해 쪽 끝에 있다
  const s = points(load('messenger'), /heatshield/); assert.ok(Math.min(...s.map(p => p[0])) > 0.4);
  assert.deepEqual(CRAFT.messenger.aim, [[1, 0, 0], 'sun']);
});

test('날아갈 때 보는 방향: 해에서 정해진 각만큼 비낀 밝은 쪽, 지금 카메라가 있는 옆, 조금 위', () => {
  for (const sun of [[1, 0, 0], [-0.4, 0.1, 0.9], [0, 1, 0]]) for (const back of [[0, 0, 1], [0.2, -0.5, -1]]) {
    const d = litDir(sun, back), l = Math.hypot(...sun), c = d.reduce((s, x, i) => s + x * sun[i] / l, 0);
    near(Math.acos(c), LIT_ANGLE, 1e-9, '해와의 각'); near(Math.hypot(...d), 1, 1e-12, '길이');
  }
  assert.ok(litDir([1, 0, 0], [0, 0, 1])[2] > 0 && litDir([1, 0, 0], [0, 0, -1])[2] < 0, '카메라 쪽');
  assert.ok(litDir([1, 0, 0], [0, 0, 1])[1] > 0.2, '위');
});
