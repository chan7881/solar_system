// 탐사선 화면 — 위치·이름표·3D 모델·궤적 선. 계산은 probes.js(순수 함수), 목록·마일스톤은 probe_list.js.
// 탐사선은 byKey에 천체처럼 넣는다(flyTo·초점이 pos·reach·mesh를 쓴다). bodies 배열에는 넣지 않는다.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/loaders/GLTFLoader.js';
import { DRACOLoader } from '../vendor/three/loaders/DRACOLoader.js';
import { makeProbe, probePos, trailTimes, trailFade, secOfJd, J2000_JD } from './probes.js';
import { PROBES, HUYGENS, MODEL_SCALE, modelFileAt } from './probe_list.js';
import { julianDateTT, utcMsOfTT } from './ephemeris.js';

const secOfMs = ms => secOfJd(julianDateTT(ms));
const msOfSec = t => utcMsOfTT(J2000_JD + t / 86400); // TT−UTC가 해마다 달라 secOfMs의 역은 이것으로

const DIR = 'textures/probes/';
const TRAIL_COLOR = 0x8a8785;       // 이름표·목록 점 색 — 혜성 궤도선과 같은 회색(혜성 핵 색을 흰색 쪽으로 35%)
const LINE_COLOR = 0xffffff;        // 궤적 선은 흰색(2026-12-01 사용자 결정)
const PAST_A = 1.0, FUTURE_A = 0.5; // 지나온 길 · 앞길
const DEFAULT_REACH = 0.01;         // km — 모델을 받기 전 크기(약 10m)
const MODEL_NEAR_KM = 2e4;          // 이보다 가까우면 모델을 받는다
// 궤적을 이 중심 기준으로 볼 때만 그린다(없으면 어디서나) — LRO는 달 둘레만
const TRAIL_FRAMES = { lro: ['moon'] };

export function initProbes({ scene, camera, byKey, labelLayer, uiAlpha, toScene, absPos, bodyAxes, onPick }) {
  const draco = new DRACOLoader().setDecoderPath('vendor/three/draco/');
  const gltf = new GLTFLoader().setDRACOLoader(draco);
  const models = {}; // 파일 → Promise<Object3D>
  const loadModel = file => (models[file] ||= new Promise((ok, no) => gltf.load(DIR + 'models/' + file, g => ok(g.scene), undefined, no)));

  const entries = [...PROBES, { ...HUYGENS, hidden: true }];
  const probes = {};
  let centers = null;
  const ready = fetch(DIR + 'centers.json').then(r => r.json()).then(c => { centers = c; });

  for (const p of entries) {
    const group = new THREE.Group();
    group.visible = false;
    scene.add(group);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'label probe';
    el.innerHTML = `<span class="ring"></span><span class="name">${p.name}</span>`;
    el.style.display = 'none';
    el.addEventListener('click', () => onPick(p.key));
    labelLayer.appendChild(el);
    const o = { ...p, isProbe: true, color: TRAIL_COLOR, reach: DEFAULT_REACH, pos: [0, 0, 0], mesh: group, label: el,
      albedo: byKey.earth.albedo, data: null, loading: null, center: null, modelFile: null, modelObj: null };
    probes[p.key] = o;
    byKey[p.key] = o;
  }

  // 자료 받기 — 한 번만. meta(기간·구간)는 목록 옆 연도에 쓰려고 먼저 받을 수 있다
  const metas = {};
  const meta = key => (metas[key] ||= fetch(DIR + key + '.json').then(r => r.json()));
  function load(key) {
    const o = probes[key];
    return (o.loading ||= Promise.all([ready, meta(key), fetch(DIR + key + '.bin').then(r => r.arrayBuffer())])
      .then(([, m, buf]) => { o.data = makeProbe(m, new Float64Array(buf), centers); return o; }));
  }
  const loadAll = () => Promise.all(entries.map(p => load(p.key)));
  // 기간(ms) — 목록 옆 연도와 마일스톤 시각이 쓴다
  const rangeMs = key => meta(key).then(m => [msOfSec(m.t0), msOfSec(m.t1), !!m.hold]); // hold: 끝 뒤에도 마지막 궤도에 둔다(돈)

  // ---------- 위치 ----------
  const cache = new Map(); // 한 시각의 중심 위치
  const centerAbs = (c, t) => {
    if (c === 'sun') return [0, 0, 0];
    const k = c + '@' + t;
    let v = cache.get(k);
    if (!v) { v = absPos(c, J2000_JD + t / 86400); cache.set(k, v); }
    return v;
  };
  // 시각 t(J2000 TDB 초)의 태양 중심 위치(황도 km) — 기간 밖이면 null
  const absAt = (o, t) => {
    if (!o.data) return null;
    if (o.key === 'huygens' && t > o.data.t1) return landed(o, t);
    return probePos(o.data, t, centerAbs);
  };
  // 하위헌스 착륙 뒤 — 착륙 시각(t1)의 타이탄 중심 위치를 타이탄 고정 좌표로 바꿔 두고, 타이탄 자전을 따라 돌린다
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function landed(o, t) {
    if (!o.site) {
      const s = o.data.segs.find(q => q.c === 'titan' && q.t1 >= o.data.t1);
      if (!s) return null; // 끝이 타이탄 구간이 아니면(자료를 다시 받아 나뉨이 바뀌면) 착륙 뒤는 숨긴다
      const d = o.data.data, k = (s.i + s.n - 1) * 7, rel = [d[k + 1], d[k + 2], d[k + 3]];
      const ax = bodyAxes('titan', J2000_JD + o.data.t1 / 86400);
      o.site = [dot3(rel, ax.prime), dot3(rel, ax.east), dot3(rel, ax.pole)];
    }
    const ax = bodyAxes('titan', J2000_JD + t / 86400), c = centerAbs('titan', t), [a, b, z] = o.site;
    return { abs: [0, 1, 2].map(i => c[i] + a * ax.prime[i] + b * ax.east[i] + z * ax.pole[i]), center: 'titan' };
  }

  // 하위헌스는 분리~착륙 사이만, 카시니 모델은 분리 전에 하위헌스가 붙은 것
  const huy = probes.huygens;
  const modelFileOf = (o, t) => modelFileAt(o, msOfSec(t));

  // ---------- 궤적 선 ----------
  // 궤적 재질 — 탐사선마다 따로(지금 시각 uNow가 줄마다 기준이 달라서)
  function lineMaterial() {
    const mat = uiAlpha(new THREE.LineBasicMaterial({ color: LINE_COLOR, transparent: true, depthWrite: false }));
    const uNow = { value: 0 }, prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      sh.uniforms.uNow = uNow;
      sh.vertexShader = 'attribute float aT; varying float vT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvT = aT;');
      sh.fragmentShader = 'uniform float uNow; varying float vT;\n' + sh.fragmentShader.replace('#include <color_fragment>',
        `#include <color_fragment>\ndiffuseColor.a *= vT <= uNow ? ${PAST_A.toFixed(2)} : ${FUTURE_A.toFixed(2)};`);
      prev?.(sh, r); // 화면 표시용 투명도 보정(uiAlpha)은 맨 뒤에
    };
    mat.customProgramCacheKey = () => 'probe-trail';
    return { mat, uNow };
  }
  const trails = {}; // key → { line, frame, base, from, to, whole }
  function trailLine(key) {
    let t = trails[key];
    if (!t) {
      const { mat, uNow } = lineMaterial();
      const line = new THREE.Line(new THREE.BufferGeometry(), mat);
      line.frustumCulled = false;
      line.renderOrder = 2;
      line.visible = false;
      scene.add(line);
      t = trails[key] = { line, uNow, frame: null, from: 0, to: 0, whole: false, base: 0 };
    }
    return t;
  }
  function buildTrail(o, frame, tNow) {
    const tr = trailLine(o.key);
    const { times, from, to, whole, atStart, atEnd } = trailTimes(o.data, tNow);
    const base = tNow;
    const pos = new Float32Array(times.length * 3), at = new Float32Array(times.length);
    let n = 0;
    for (const t of times) {
      const p = absAt(o, t);
      if (!p) continue;
      const f = frame === 'sun' ? [0, 0, 0] : centerAbs(frame, t);
      const s = toScene([p.abs[0] - f[0], p.abs[1] - f[1], p.abs[2] - f[2]]);
      pos.set(s, n * 3); at[n] = t - base; n++;
    }
    cache.clear();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 3), 3));
    g.setAttribute('aT', new THREE.BufferAttribute(at.subarray(0, n), 1));
    tr.line.geometry.dispose();
    tr.line.geometry = g;
    Object.assign(tr, { frame, from, to, whole, atStart, atEnd, base });
  }

  // ---------- 매 그림 틀 ----------
  let selected = null; // 궤적을 보일 탐사선
  let frameKey = 'sun'; // 궤적을 그릴 기준 천체
  const tmp = new THREE.Vector3();
  // 위치만 — main.js가 천체 위치를 옮긴 바로 뒤, 초점 위치(focusPosition)를 재기 전에 부른다
  function place(jd, { layerOn, focus, flyFrom }) {
    const t = secOfJd(jd);
    cache.clear();
    for (const o of Object.values(probes)) {
      const want = o.key === focus || o.key === flyFrom || o.key === selected || layerOn;
      let p = null;
      if (want && o.data) p = absAt(o, t);
      if (want && !o.data && !o.loading) load(o.key).catch(e => console.warn('탐사선 자료를 못 받음', o.key, e));
      o.active = !!p;
      if (!p) continue;
      o.center = p.center;
      o.pos = toScene(p.abs);
    }
  }
  function update(jd, fp, { focus, pxPerRad }) {
    const t = secOfJd(jd);
    for (const o of Object.values(probes)) {
      if (!o.active) { o.mesh.visible = false; continue; }
      o.mesh.position.set(o.pos[0] - fp[0], o.pos[1] - fp[1], o.pos[2] - fp[2]);
      o.mesh.visible = true;
      // 모델 — 가까울 때 받고, 화면에서 1.5px보다 크면 보인다
      const dist = o.mesh.position.distanceTo(camera.position);
      const file = modelFileOf(o, t);
      if (dist < MODEL_NEAR_KM && o.modelFile !== file) {
        o.modelFile = file;
        loadModel(file).then(src => {
          if (o.modelFile !== file) return;
          const m = src.clone();
          const ext = new THREE.Box3().setFromObject(src).getSize(new THREE.Vector3());
          m.scale.setScalar(MODEL_SCALE * (o.size ? o.size / Math.max(ext.x, ext.y, ext.z) : 1));
          m.traverse(c => { if (c.material) { c.material = c.material.clone(); c.material.metalness = Math.min(c.material.metalness ?? 0, 0.3); } });
          if (o.modelObj) o.mesh.remove(o.modelObj);
          o.mesh.add(m);
          o.modelObj = m;
          o.reach = new THREE.Box3().setFromObject(m).getBoundingSphere(new THREE.Sphere()).radius;
        }, e => console.warn('탐사선 모델을 못 불러옴', file, e));
      }
      if (o.modelObj) o.modelObj.visible = (o.reach / dist) * pxPerRad > 1.5;
    }
    // 가까운 탐사선을 볼 때는 카메라 가까운 면을 당긴다(모델이 수 m — 평소 0.5km면 잘린다)
    const fo = probes[focus];
    const near = fo ? Math.min(0.5, Math.max(1e-6, camera.position.length() * 0.01)) : 0.5;
    if (Math.abs(camera.near - near) > near * 0.2) { camera.near = near; camera.updateProjectionMatrix(); }
    // 궤적 — 고른 탐사선(카시니면 분리 뒤 하위헌스도)
    const show = new Set();
    if (selected && probes[selected].data) {
      show.add(selected);
      if (selected === 'cassini' && huy.data && huy.active) show.add('huygens');
    }
    for (const [k, tr] of Object.entries(trails)) if (!show.has(k)) tr.line.visible = false;
    for (const k of show) {
      const o = probes[k];
      const okFrame = !TRAIL_FRAMES[k] || TRAIL_FRAMES[k].includes(frameKey);
      const tr = trailLine(k);
      if (!okFrame) { tr.line.visible = false; continue; }
      const span = tr.to - tr.from;
      // 창(긴 궤도선은 지금 시각 둘레만)이 자료 처음·끝에 붙어 있으면 그쪽으로는 다시 만들지 않는다 — 안 그러면 매 틀마다 다시 만든다
      const early = t < tr.from + span / 4 && !tr.atStart, late = t > tr.to - span / 4 && !tr.atEnd;
      if (tr.frame !== frameKey || (!tr.whole && (early || late))) buildTrail(o, frameKey, t);
      tr.uNow.value = t - tr.base;
      // 탐사선에 다가가면(모델이 화면에서 커지면) 궤적을 서서히 옅게 해 숨긴다
      const fade = o.mesh.visible ? trailFade((o.reach / o.mesh.position.distanceTo(camera.position)) * pxPerRad) : 1;
      tr.line.material.opacity = fade;
      tr.line.visible = fade > 0.01;
      if (!tr.line.visible) continue;
      const F = byKey[frameKey];
      tr.line.position.copy(F.mesh.position);
    }
  }

  // ---------- 이름표 ----------
  // placed: 천체 이름표가 차지한 상자들 — 겹치면 탐사선 이름을 숨긴다(보고 있는 탐사선·고른 탐사선은 늘)
  function updateLabels(placed, { stageW, stageH, viewH, focus, labels, icons, pxPerRad }) {
    const order = Object.values(probes).sort((a, b) => (b.key === focus) - (a.key === focus) || (b.key === selected) - (a.key === selected));
    for (const o of order) {
      if (!o.mesh.visible || (!labels && !icons)) { o.label.style.display = 'none'; continue; }
      tmp.copy(o.mesh.position).applyMatrix4(camera.matrixWorldInverse);
      const front = tmp.z < 0;
      const dist = o.mesh.position.distanceTo(camera.position);
      tmp.applyMatrix4(camera.projectionMatrix);
      const x = (tmp.x + 1) / 2 * stageW, y = (1 - tmp.y) / 2 * stageH;
      const pr = (o.reach / dist) * pxPerRad;
      const nameW = o.nameW || o.name.length * 15;
      const box = [x - 7, y - 9, x + 22 + nameW, y + 9];
      const must = o.key === focus || o.key === selected;
      const clash = placed.some(q => box[0] < q[2] + 4 && q[0] < box[2] + 4 && box[1] < q[3] + 4 && q[1] < box[3] + 4);
      if (!front || Math.abs(tmp.x) > 1.02 || y < 0 || y > viewH || pr > 30 || (clash && !must)) { o.label.style.display = 'none'; continue; }
      placed.push(box);
      o.label.style.display = '';
      o.label.style.transform = `translate(${x}px, ${y}px)`;
      o.label.classList.toggle('focus', o.key === focus);
      const ring = o.label.firstChild, nm = o.label.lastChild;
      ring.style.width = ring.style.height = '14px';
      ring.style.display = icons ? '' : 'none';
      nm.style.display = labels ? '' : 'none';
      nm.style.transform = 'translate(13px, -50%)';
      if (labels) o.nameW ||= nm.offsetWidth;
    }
    return placed;
  }

  return {
    probes, load, loadAll, rangeMs, place, update, updateLabels,
    get selected() { return selected; },
    select(key) { selected = key; },
    setFrame(key) { frameKey = key; },
    get frame() { return frameKey; },
    activeIn: (range, ms) => ms >= range[0] && (range[2] || ms <= range[1]),
  };
}
