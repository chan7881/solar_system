"""소행성 카테고리 모양 모형 → textures/<이름>_shape.bin (형식은 tools/make_shapes.py와 같다)

원본(git 밖, 원본/asteroids — 주소는 textures/출처.md):
  루테티아 ROS_LU_K098_OSPCLAM_N_V1.OBJ — Rosetta OSIRIS, LAM SPC, 꼭짓점 4.9만 · 면 9.8만, LUTETIA_FIXED(PCK 좌표계)
  스테인스 ROS_ST_K020_OSPCLAM_N_V1.OBJ — Rosetta OSIRIS, LAM SPC, 꼭짓점 10242 · 면 20480, STEINS_FIXED(PCK 좌표계)
    둘 다 ESA SPICE Service ROSETTA/kernels/dsk. 좌표계는 자전 상수(PCK)로 정의된다 — 스테인스 ROS_STEINS_V05는
    IAU 2015와 같고, 루테티아 ROS_LUTETIA_RSOC_V03(극 51.80°·10.83°)은 IAU 2015(52°·12°)와 1.2° 차이. 앱은 IAU 2015를 쓴다.
  아로코스 arrokoth_porter_2024_v01.obj — New Horizons LORRI, Porter et al. 2024, 꼭짓점 20484 · 면 40960, IAU_ARROKOTH
    (자전 상수는 NH SPICE nh_arrokoth_002.tpc — 이 모양과 짝). 두 덩이가 붙은 모양이라 가운데에서 본 별 모양이 아니다 →
    다시 뽑지 않고 원본 그물을 그대로 쓴다(질감을 입히지 않으니 shapeUV가 필요 없다).
  베스타 vesta_dtm.tif — Vesta Dawn HAMO DTM DLR Global 48ppd(USGS Astrogeology, 17280×8640, 값은 중심에서 잰 반지름 m) ·
    vesta_mosaic.tif — Vesta Dawn FC HAMO Mosaic Global 74ppd(같은 곳, 26704×13352, 8비트, 0 = 관측 없음).
    둘 다 단순 원통 도법·행성 중심 위도·동경+·가장자리 −180°(가운데 0°). USGS 설명: 「Claudia 충돌구가 146°E가 되도록 150° 동쪽으로
    옮긴 판 — IAU가 승인한 Claudia Double Prime 체계」 = IAU 2015(pck00011 W0 285.39°)와 같은 기준.
    모양: 정이십면체 방향 40962개(레벨 6)에서 반지름을 겹선형으로 읽는다(반지름 격자라 늘 별 모양).
    지도: textures/vesta_2k.jpg(빈 곳은 make_pluto.fill).
  이다 243ida.tab · 가스프라 951gaspra.tab — Thomas, PDS SBN ast-sat.thomas.shape-models_V1_0(Galileo SSI). 2° 격자 반지름 표
    (행성 중심 위도·경도, km). 이다 라벨: 극 348.76°·+87.10°(북쪽 극), 동경, 역행 — IAU 2015(극 168.76°·−87.12°)와
    좌표축이 (x, −y, −z)로 이어진다(두 자전 모형을 여러 시각에 맞대 늘 같은 회전임을 확인) → IAU 위도 = −φ, 동경 = −λ.
    가스프라 라벨: 서경, 순행 → IAU 동경 = −λ서, 위도 그대로. 정이십면체 레벨 5 방향에서 겹선형으로 읽는다.
루테티아·스테인스는 make_shapes.py와 같이 정이십면체 방향 10242개로 다시 뽑는다.

쓰는 법: python tools/make_asteroids.py [이름…]  (없으면 전부)
"""
import sys
from pathlib import Path

import numpy as np
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_shapes import read_obj, resample, write_bin, report, icosphere_dirs  # noqa: E402
from make_pluto import fill, save  # noqa: E402
from PIL import Image  # noqa: E402

Image.MAX_IMAGE_PIXELS = None

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / '원본' / 'asteroids'

SOURCES = {
    'lutetia': ('ROS_LU_K098_OSPCLAM_N_V1.OBJ', True),
    'steins': ('ROS_ST_K020_OSPCLAM_N_V1.OBJ', True),
    'arrokoth': ('arrokoth_porter_2024_v01.obj', False),  # 별 모양이 아니라 그대로
}


def sample(grid, lon, lat):
    """단순 원통 격자(가장자리 −180°·북 90°, 칸 가운데 표본)에서 겹선형으로 읽는다 — 경도는 감아 돈다"""
    H, W = grid.shape
    x = (lon + 180) / 360 * W - 0.5
    y = (90 - lat) / 180 * H - 0.5
    x0 = np.floor(x).astype(int); y0 = np.clip(np.floor(y).astype(int), 0, H - 2)
    fx = x - x0; fy = np.clip(y - y0, 0, 1)
    xa, xb = x0 % W, (x0 + 1) % W
    return ((1 - fy) * ((1 - fx) * grid[y0, xa] + fx * grid[y0, xb]) + fy * ((1 - fx) * grid[y0 + 1, xa] + fx * grid[y0 + 1, xb]))


def vesta():
    im = Image.open(RAW / 'vesta_dtm.tif')
    if im.mode != 'F' or im.size != (17280, 8640):
        sys.exit(f'베스타 DTM 형식이 다름: {im.mode} {im.size}')
    g = np.asarray(im.resize((4320, 2160), Image.BOX), float) / 1000  # km, 1/12°
    if not (200 < g.min() and g.max() < 300):
        sys.exit(f'베스타 반지름 범위 이상: {g.min()}~{g.max()}')
    d, f = icosphere_dirs(6)
    lon = np.degrees(np.arctan2(d[:, 1], d[:, 0])); lat = np.degrees(np.arcsin(np.clip(d[:, 2], -1, 1)))
    v = d * sample(g, lon, lat)[:, None]
    m = trimesh.Trimesh(v, f, process=False)
    report('vesta 저장', m)
    print(f'  가장 먼 점 {np.linalg.norm(v, axis=1).max():.3f}km(src/shapes.js SHAPE_REACH와 맞출 것)')
    if not m.is_watertight or m.volume <= 0:
        sys.exit('vesta: 닫히지 않았거나 면 방향이 안쪽')
    write_bin(ROOT / 'textures' / 'vesta_shape.bin', v, f)
    mo = Image.open(RAW / 'vesta_mosaic.tif')
    if mo.mode != 'L':
        sys.exit(f'베스타 모자이크가 8비트 흑백이 아님({mo.mode})')
    a = np.asarray(mo.resize((4096, 2048), Image.BOX), float)[..., None]
    a, frac = fill(a)
    print(f'베스타 모자이크 {mo.size} 메운 곳 {frac:.1%}')
    save(a[..., 0], 'vesta_2k.jpg')


THOMAS = {  # 이름: (파일, IAU 방향 → 표의 (위도, 경도))
    'ida': ('243ida.tab', lambda lat, lon: (-lat, -lon)),
    'gaspra': ('951gaspra.tab', lambda lat, lon: (lat, -lon)),
}


def thomas(name):
    fname, to_tab = THOMAS[name]
    a = np.loadtxt(RAW / fname)
    if a.shape != (16471, 3):
        sys.exit(f'{fname} 행 수가 다름: {a.shape}')
    g = np.full((91, 180), np.nan)  # 위도 90→−90, 경도 0→358 (360은 0과 같다)
    i = np.rint((90 - a[:, 0]) / 2).astype(int); j = np.rint(a[:, 1] / 2).astype(int) % 180
    g[i, j] = a[:, 2]
    if np.isnan(g).any():
        sys.exit(f'{fname} 격자에 빈 칸')
    d, f = icosphere_dirs(5)
    lat, lon = to_tab(np.degrees(np.arcsin(np.clip(d[:, 2], -1, 1))), np.degrees(np.arctan2(d[:, 1], d[:, 0])))
    y = (90 - lat) / 2; x = (lon % 360) / 2
    y0 = np.clip(np.floor(y).astype(int), 0, 89); fy = y - y0
    x0 = np.floor(x).astype(int) % 180; fx = x - np.floor(x); x1 = (x0 + 1) % 180
    r = (1 - fy) * ((1 - fx) * g[y0, x0] + fx * g[y0, x1]) + fy * ((1 - fx) * g[y0 + 1, x0] + fx * g[y0 + 1, x1])
    v = d * r[:, None]
    m = trimesh.Trimesh(v, f, process=False)
    report(f'{name} 저장', m)
    R = np.linalg.norm(v, axis=1)
    print(f'  가장 먼 점 {R.max():.3f}km · 그 방향 IAU 위도 {np.degrees(np.arcsin(v[R.argmax(), 2] / R.max())):.1f}° 동경 {np.degrees(np.arctan2(v[R.argmax(), 1], v[R.argmax(), 0])):.1f}°')
    if not m.is_watertight or m.volume <= 0:
        sys.exit(f'{name}: 닫히지 않았거나 면 방향이 안쪽')
    write_bin(ROOT / 'textures' / f'{name}_shape.bin', v, f)


def build(name):
    if name == 'vesta':
        return vesta()
    if name in THOMAS:
        return thomas(name)
    obj, star = SOURCES[name]
    v0, f0 = read_obj(RAW / obj)
    full = trimesh.Trimesh(v0, f0, process=False)
    report(f'{name} 원본', full)
    if star:
        v, f = resample(full, 5)
    else:
        used = np.unique(f0)  # 면이 안 쓰는 꼭짓점은 뺀다
        remap = -np.ones(len(v0), int)
        remap[used] = np.arange(len(used))
        v, f = v0[used], remap[f0]
    m = trimesh.Trimesh(v, f, process=False)
    report(f'{name} 저장', m)
    print(f'  부피 차 {100 * (m.volume / full.volume - 1):+.2f}% · 가장 먼 점 {np.linalg.norm(v, axis=1).max():.3f}km(src/shapes.js SHAPE_REACH와 맞출 것)')
    if not m.is_watertight or m.volume <= 0:
        sys.exit(f'{name}: 닫히지 않았거나 면 방향이 안쪽(부피 {m.volume:.1f})')
    write_bin(ROOT / 'textures' / f'{name}_shape.bin', v, f)


if __name__ == '__main__':
    for n in sys.argv[1:] or [*SOURCES, 'vesta', *THOMAS]:
        build(n)
