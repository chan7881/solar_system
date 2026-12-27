// 탐사선 모형 그리기 — 포일·금속·전지판 재질, 제 몸에 드리우는 그림자, 가까운 천체가 되비춘 빛.
// 본 장면 안에서 그린다(천체와 깊이를 나눈다). 자료·자세는 craft_data.js(순수 함수), 모형은 tools/bake_probes.py가 구운 것.
import * as THREE from 'three';
import { parseCraft, matOf, attitude, CRAFT } from './craft_data.js';

const DIR = 'textures/probes/baked/';
const SUN = Math.PI / 2;   // 햇빛 배율 — 이 재질·필름 곡선에 맞춘 해 세기 1.5π를 앱의 해(3)로 나눈 값
const SKY = 0.012;         // 하늘빛(거의 검정)
const SHADOW = 2048;       // 그림자 지도 한 변
const TURN = 0.002;        // 몸체에서 본 해 방향이 이만큼(라디안) 바뀌면 그림자를 다시 그린다

// 한 번 받은 것은 함께 쓰고, 실패하면 지워서 다음에 다시 받는다
const kept = {}, keep = (id, get) => (kept[id] ||= get().catch(e => { delete kept[id]; throw e; }));
const loader = new THREE.TextureLoader();
const mapOf = (id, srgb) => keep(id, () => loader.loadAsync(`${DIR}tex/${id}.jpg`).then(t => {
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false;
  return t;
}));

const VERT_HEAD = /* glsl */`
attribute float aO; uniform float uR; uniform vec3 uS; uniform mat4 uSh;
varying float vAO; varying vec3 vO, vNO, vS;
`;
const VERT = /* glsl */`#include <begin_vertex>
vAO = aO; vO = position * uR; vNO = normal;
// 그림자를 재는 점은 면에서 해 쪽으로 12mm — 두께 없는 면은 뒷면이 해를 볼 수도 있다
vS = (uSh * vec4(vO + normalize(normal) * sign(dot(normal, uS)) * 0.012, 1.0)).xyz * 0.5 + 0.5;`;
const FRAG_HEAD = /* glsl */`
uniform sampler2D fN; uniform highp sampler2DShadow tSh; uniform float uB, uSc, uBa; uniform vec3 uBd, uBc; uniform mat3 normalMatrix;
varying float vAO; varying vec3 vO, vNO, vS;
// 구겨진 포일 — 세 크기의 구김을 겹친다
vec2 crease(vec2 q) { return (texture2D(fN, q).xy * 2.0 - 1.0) + (texture2D(fN, q.yx * 2.7 + 0.37).xy * 2.0 - 1.0) * 0.55 + (texture2D(fN, q * 0.31 + 0.71).xy * 2.0 - 1.0) * 0.8; }
float selfShadow() {
  float s = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += texture(tSh, vec3(vS.xy + vec2(i, j) / ${SHADOW}.0, vS.z - 0.0006));
  return s / 9.0;
}
vec3 film(vec3 x) { // ACES 필름 곡선
  x = mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777) * x;
  x = (x * (x + .0245786) - .000090537) / (x * (.983729 * x + .4329510) + .238081);
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602) * x, 0.0, 1.0);
}
`;
const FRAG = [
  ['#include <color_fragment>', /* glsl */`#include <color_fragment>
#ifdef K_CELL
{ // 전지판: 7×4cm 칸 무늬. 뒷면은 어두운 판
  vec2 c0 = vO.CELL_AX / vec2(0.0697, 0.0403), g = abs(fract(c0) - 0.5), w = fwidth(c0);
  vec2 l = smoothstep(0.465 - w, 0.465 + w * 0.2, g) * clamp(1.2 - w * 1.6, 0.0, 1.0);
  float r = fract(sin(dot(floor(c0), vec2(12.9898, 78.233))) * 43758.5453);
  diffuseColor.rgb *= mix(1.0, 0.7 + 0.6 * r, clamp(1.0 - w.x, 0.0, 1.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.19, 0.17), max(l.x, l.y) * 0.75 + 0.06);
  if (vNO.CELL_N < 0.0) diffuseColor.rgb = vec3(0.055, 0.045, 0.035);
}
#endif
#ifdef K_FOIL
diffuseColor.rgb *= 0.82 + 0.36 * texture2D(fN, vO.xy * 0.23 + vO.zx * 0.17).x;
#endif`],
  ['#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
#ifdef CREASE
{ // 구김 법선을 세 방향에서 입힌다(uv 없이). 멀어서 무늬가 화소보다 작아지면 옅게
  vec3 n = normalize(vNO), a = pow(abs(n), vec3(4.0)); a /= a.x + a.y + a.z;
  float far = 1.0 / (1.0 + 4.5 * length(fwidth(vO)) * uSc);
  vec2 x = crease(vO.zy * uSc), y = crease(vO.xz * uSc), z = crease(vO.xy * uSc);
  vec3 d = vec3(0.0, x.y, x.x) * a.x + vec3(y.x, 0.0, y.y) * a.y + vec3(z.x, z.y, 0.0) * a.z;
  vec3 vn = normalize(normalMatrix * normalize(n + d * uB * far));
  normal = dot(vn, normal) < 0.0 ? -vn : vn;
}
#endif`],
  ['#include <lights_physical_fragment>', /* glsl */`{ vec3 dx = dFdx(normal), dy = dFdy(normal); // 반짝임이 떨리지 않게 법선이 급히 바뀌는 곳은 거칠게
  roughnessFactor = sqrt(clamp(roughnessFactor * roughnessFactor + min(0.18, 0.35 * (dot(dx, dx) + dot(dy, dy))), 0.0, 1.0)); }
#include <lights_physical_fragment>`],
  ['#include <lights_fragment_begin>', /* glsl */`#include <lights_fragment_begin>
{ float s = selfShadow() * ${SUN.toFixed(4)}; reflectedLight.directDiffuse *= s; reflectedLight.directSpecular *= s; }`],
  ['#include <aomap_fragment>', /* glsl */`{ // 하늘빛 + 가까운 천체(겉보기 반지름 uBa인 원반)가 되비춘 빛, 가려진 정도
  vec3 D = normalize((viewMatrix * vec4(uBd, 0.0)).xyz), r = reflect(-geometryViewDir, normal);
  float sa = sin(uBa), blur = 0.08 + 1.2 * material.roughness;
  float dif = sa * sa * clamp((dot(normal, D) + sa) / (1.0 + sa), 0.0, 1.0);
  float spe = (1.0 - smoothstep(max(0.0, uBa - blur), uBa + blur, acos(clamp(dot(r, D), -1.0, 1.0)))) * min(1.0, sa * sa / (blur * blur));
  reflectedLight.indirectDiffuse += material.diffuseColor * (SKY + uBc * dif);
  reflectedLight.indirectSpecular += material.specularColor * (SKY + uBc * spe);
  float ao = vAO * vAO * (1.6 - 0.6 * vAO);
  reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= clamp(pow(ao + 0.05, 0.8), 0.0, 1.0); }`],
  ['#include <opaque_fragment>', 'gl_FragColor = vec4(film(min(outgoingLight, vec3(24.0))), 1.0);'],
];

function material(d, map, shared) {
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...d.c, THREE.LinearSRGBColorSpace), metalness: d.m, roughness: d.r, side: THREE.DoubleSide, map });
  m.defines = { ...m.defines, ['K_' + d.t.toUpperCase()]: 1, SKY: SKY.toFixed(4), CELL_AX: d.ax ?? 'xy', CELL_N: d.ax === 'xz' ? 'y' : 'z' };
  if (d.b >= 0.1) m.defines.CREASE = 1;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared, { uB: { value: d.b }, uSc: { value: d.s } });
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <begin_vertex>', VERT);
    sh.fragmentShader = FRAG_HEAD + FRAG.reduce((s, [a, b]) => s.replace(a, () => b), sh.fragmentShader);
  };
  m.customProgramCacheKey = () => 'craft'; // 나머지 차이는 defines가 가른다
  return m;
}

const shadowMat = new THREE.ShaderMaterial({ side: THREE.DoubleSide,
  vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }' });

// 모형 자료 — 같은 파일이면 함께 쓴다(보이저 1·2호)
const load = name => keep(name + '.bin', async () => {
  const res = await fetch(`${DIR}${name}.bin`);
  if (!res.ok) throw new Error(`${name}.bin ${res.status}`);
  const h = parseCraft(await res.arrayBuffer());
  const g = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(h.pos, 4);
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0, true));
  g.setAttribute('aO', new THREE.InterleavedBufferAttribute(ib, 1, 3, true));
  g.setAttribute('normal', new THREE.BufferAttribute(h.nrm, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(h.uv, 2, true));
  g.setIndex(new THREE.BufferAttribute(h.index, 1));
  h.groups.forEach((q, i) => g.addGroup(q.s, q.c, i));
  let R = 0; // 원점에서 가장 먼 꼭짓점(m)
  for (let i = 0; i < h.n; i++) R = Math.max(R, Math.hypot(h.pos[4 * i], h.pos[4 * i + 1], h.pos[4 * i + 2]));
  return { h, g, R: R * h.R / 32767 };
});

// 모형 하나(탐사선마다 따로 — 자세·그림자가 다르다). mesh는 km 단위 장면에 그대로 넣는다
export async function makeCraft(name, renderer) {
  const { h, g, R } = await load(name);
  const defs = h.groups.map(g => { const d = matOf(name, g.m); if (!d) throw new Error(`재질 없음: ${name} ${g.m}`); return d; });
  const [fN, ...tex] = await Promise.all([mapOf('foil', false), ...defs.map(d => (d.map ? mapOf(d.map, true) : null))]);

  const depth = new THREE.DepthTexture(SHADOW, SHADOW, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const rt = new THREE.WebGLRenderTarget(SHADOW, SHADOW, { depthTexture: depth, format: THREE.RedFormat }); // 색은 쓰지 않는다 — 가장 작은 형식
  const U = { fN: { value: fN }, tSh: { value: depth }, uR: { value: h.R }, uS: { value: new THREE.Vector3(0, 1, 0) }, uSh: { value: new THREE.Matrix4() },
    uBd: { value: new THREE.Vector3(0, 1, 0) }, uBc: { value: new THREE.Color(0, 0, 0) }, uBa: { value: 0 } };
  const made = new Map(), mats = defs.map((d, i) => { if (!made.has(d)) made.set(d, material(d, tex[i], U)); return made.get(d); });
  const mesh = new THREE.Mesh(g, mats);
  mesh.scale.setScalar(h.R * 0.001);
  mesh.frustumCulled = false;

  const sScene = new THREE.Scene(), sMesh = new THREE.Mesh(g, defs.map(() => shadowMat));
  sMesh.scale.setScalar(h.R); sMesh.frustumCulled = false; sScene.add(sMesh);
  const cam = new THREE.OrthographicCamera(-R, R, R, -R, R * 0.5, R * 3.5), last = new THREE.Vector3(), S = new THREE.Vector3(), q = new THREE.Quaternion(), basis = new THREE.Matrix4();
  function shadow() {
    last.copy(S); U.uS.value.copy(S);
    cam.position.copy(S).multiplyScalar(2 * R);
    if (Math.abs(S.y) > 0.95) cam.up.set(1, 0, 0); else cam.up.set(0, 1, 0);
    cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const old = renderer.getRenderTarget();
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sScene, cam); renderer.setRenderTarget(old);
    U.uSh.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  }

  const spec = CRAFT[name], NORTH = [0, 1, 0];
  // dirs: 탐사선에서 본 방향(장면 좌표) { sun, earth, body } · body가 없으면 해 쪽을 대신 쓴다. glow: { ang 겉보기 반지름, col 선형 색 } | null
  function update(dirs, glow) {
    const to = k => (k === 'north' ? NORTH : dirs[k] ?? dirs.sun);
    const [x, y, z] = attitude(spec.aim[0], to(spec.aim[1]), spec.up[0], to(spec.up[1]));
    basis.set(x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1);
    mesh.quaternion.setFromRotationMatrix(basis);
    S.fromArray(dirs.sun).normalize().applyQuaternion(q.copy(mesh.quaternion).invert());
    if (!last.lengthSq() || last.angleTo(S) > TURN) shadow();
    U.uBa.value = glow ? glow.ang : 0;
    if (glow) { U.uBd.value.fromArray(dirs.body); U.uBc.value.setRGB(...glow.col, THREE.LinearSRGBColorSpace); } else U.uBc.value.setRGB(0, 0, 0);
  }
  // 안 보일 때 그림자 지도(약 20MB)를 놓는다 — 다시 보이면 update가 새로 그린다
  function release() { if (last.lengthSq()) { rt.dispose(); depth.dispose(); last.set(0, 0, 0); } }
  return { mesh, update, release };
}
