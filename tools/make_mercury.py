"""수성 질감 — MESSENGER MDIS 흑백 전구 지도(BDR, 750nm, 166m)를 2048×1024로 넓이 평균해 줄인다.

원본은 4.2GB 무압축 BigTIFF(92160×46080, 8비트, 한 줄 = 한 스트립, 줄이 연속)라
받아 두지 않고 출력 한 줄(원본 45줄)씩 구간 요청으로 흘려 받아 45×45 칸 평균을 낸다. 값 0 = 자료 없음(평균에서 뺀다).
좌표: 왼쪽 끝 −180°, 가운데 0°(GeoTIFF 기준점 x = −πR 으로 확인) → make_textures.py와 같은 규약.
색: 흑백 반사율 그대로 두고 TINT(전체 평균 색)를 곱한다 — 무늬는 실측, 색은 한 가지.
쓰는 법: python tools/make_mercury.py   (약 15~45분, 받는 양 4.2GB)
"""
import struct, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image

URL = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_166m.tif'
W, H = 92160, 46080
OUT_W, OUT_H = 2048, 1024
F = W // OUT_W  # 45
FIRST = 738101  # 첫 줄 위치(스트립 표에서 읽은 값, 아래 check_header가 다시 확인)
TINT = (1.0, 0.986, 0.949)  # 달 지도(LROC) 평균 색 비 — 수성 B−V 0.93 ≈ 달 0.92
POLE_ROWS = 2  # 출력 0·1번 줄 = 북위 89.8° 이상
OUT = Path(__file__).resolve().parent.parent / 'textures' / 'mercury_2k.jpg'


def get(a, n, tries=5):
    for k in range(tries):
        try:
            r = urllib.request.Request(URL, headers={'Range': f'bytes={a}-{a + n - 1}'})
            b = urllib.request.urlopen(r, timeout=120).read()
            if len(b) == n:
                return b
        except Exception as e:
            err = e
        time.sleep(2 + 3 * k)
    raise SystemExit(f'받기 실패 {a}: {err if "err" in dir() else "길이 불일치"}')


def check_header():
    h = get(0, 16)
    assert h[:4] == b'II+\x00', '리틀엔디언 BigTIFF가 아님'
    off = struct.unpack('<Q', h[8:16])[0]
    n = struct.unpack('<Q', get(off, 8))[0]
    d = get(off + 8, n * 20)
    tags = {}
    for i in range(n):
        t, ty, c = struct.unpack('<HHQ', d[i * 20:i * 20 + 12])
        tags[t] = (ty, c, d[i * 20 + 12:i * 20 + 20])
    val = lambda t: struct.unpack('<Q', tags[t][2])[0] if tags[t][0] == 16 or tags[t][1] > 1 else struct.unpack({3: '<H', 4: '<I'}[tags[t][0]], tags[t][2][:{3: 2, 4: 4}[tags[t][0]]])[0]
    assert (val(256), val(257), val(258), val(259)) == (W, H, 8, 1), '크기·비트·압축이 예상과 다름'
    so = struct.unpack('<2Q', get(val(273), 16))
    assert so == (FIRST, FIRST + W), f'줄 위치가 다름 {so}'
    tie = struct.unpack('<6d', get(struct.unpack('<Q', tags[33922][2])[0], 48))
    assert abs(tie[3] + np.pi * 2439400) < 2000, f'왼쪽 끝이 −180°가 아님 {tie}'


def row(j):
    b = get(FIRST + j * F * W, F * W)
    a = np.frombuffer(b, np.uint8).reshape(F, OUT_W, F).astype(np.float64)
    ok = a > 0
    s, c = (a * ok).sum((0, 2)), ok.sum((0, 2))
    return j, s, c


if __name__ == '__main__':
    check_header()
    S = np.zeros((OUT_H, OUT_W)); C = np.zeros((OUT_H, OUT_W))
    t0 = time.time(); done = 0
    with ThreadPoolExecutor(4) as ex:
        for j, s, c in ex.map(row, range(OUT_H)):
            S[j], C[j] = s, c; done += 1
            if done % 64 == 0:
                print(f'{done}/{OUT_H} 줄 {time.time() - t0:.0f}s', flush=True)
    empty = (C == 0).sum()
    g = np.where(C > 0, S / np.maximum(C, 1), 0)
    if empty:  # 빈 칸은 같은 줄 평균으로
        rm = np.array([g[j][C[j] > 0].mean() if (C[j] > 0).any() else 0 for j in range(OUT_H)])
        g = np.where(C > 0, g, rm[:, None])
    g[:POLE_ROWS] = g[POLE_ROWS].mean()  # 원본 북극 0.3° 안이 하얗게 차 있다(0번 줄 전부 254) → 극은 한 점이니 바로 아래 줄 평균으로
    rgb = np.clip(g[..., None] * np.array(TINT), 0, 255).round().astype(np.uint8)
    Image.fromarray(rgb, 'RGB').save(OUT, quality=88, optimize=True, progressive=True)
    print(f'{OUT.name}: 빈 칸 {empty}개, 회색 평균 {g.mean():.1f}, {OUT.stat().st_size // 1024}KB, {time.time() - t0:.0f}s')
