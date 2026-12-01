"""탐사선 궤적을 JPL Horizons에서 받아 textures/probes/<key>.bin·.json 과 textures/probes/centers.json 으로 만든다.

방식(src/probes.js가 같은 규칙으로 읽는다):
- 「영역」: 태양 → 행성·명왕성·세레스·67P·소행성 6개(SOI·고정 R) → 위성(max(힐 반지름, 반지름×20, 궤도 반지름×0.05)).
  탐사선이 어떤 영역 안(r < R)에 있으면 그 천체 중심 좌표로 저장한다 — 앱의 천체 위치(Standish·맞춘 식)가
  Horizons와 수백~수천 km 다르므로, 근접 비행은 천체 중심으로 저장해야 앱의 천체와 제대로 스친다.
- 영역 경계(R ~ R/2)에서는 바깥 좌표와 안쪽 좌표를 거리로 섞는다(w = smoothstep((R − r)/(R/2))).
  그래서 바깥 영역 자료는 안쪽 영역의 r > R/2 인 동안에도 있다(겹침).
- 한 구간 안은 「마디」(시각·위치·속도). 마디 사이는 probe_kepler.interp — 케플러 두 쪽 섞기 또는 궤도 요소 보간.
  마디는 오차가 tol = relTol·r + 0.01km 안에 들 때까지 반으로 나눠 넣는다(검사점 7개/구간, Horizons TLIST).
- 시간은 TDB, J2000부터 초. 좌표는 J2000 황도, km·km/s.

받은 원본은 원본/probes/cache(git 밖). 실행: python tools/fetch_probes.py [탐사선 key …]
"""
import sys, json, time, hashlib, re, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from probe_kepler import interp

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / '원본' / 'probes' / 'cache'
OUT = ROOT / 'textures' / 'probes'
J2000 = 2451545.0
DAY = 86400.0

# 탐사선: Horizons ID · 기간(UTC, 끝은 임무 끝 — 그 뒤 자료는 쓰지 않는다) · hold: 끝 뒤에 마지막 마디로 케플러 운동을 계속
PROBES = {
    'voyager1':  {'id': '-31',  'start': '1977-09-05 14:00', 'end': '2050-12-31'},
    'voyager2':  {'id': '-32',  'start': '1977-08-20 15:00', 'end': '2050-12-31'},
    'galileo':   {'id': '-77',  'start': '1989-10-19', 'end': '2003-09-21 18:57'},
    'cassini':   {'id': '-82',  'start': '1997-10-15 09:30', 'end': '2017-09-15 10:31'},
    'huygens':   {'id': '-150', 'start': '2004-12-25 02:01', 'end': '2005-01-14 11:38:11'},
    'messenger': {'id': '-236', 'start': '2004-08-03 07:16', 'end': '2015-04-30 19:26'},
    'dawn':      {'id': '-203', 'start': '2007-09-27 11:35', 'end': '2018-11-01', 'hold': True},
    'newhorizons': {'id': '-98', 'start': '2006-01-19 19:30', 'end': '2050-01-01'},
    'lro':       {'id': '-85',  'start': '2009-06-18 22:30', 'end': '2028-04-16'},
    'rosetta':   {'id': '-226', 'start': '2004-03-02 07:30', 'end': '2016-09-30 10:39'},
    'marsexpress': {'id': '-41', 'start': '2003-06-02 18:00', 'end': '2032-12-31'},  # Horizons 자료 끝 — 2025년 무렵 뒤는 예측
}

GM_SUN = 132712440041.939
PLANETS = {  # key: (Horizons, GM, 궤도 장반경 km)
    'mercury': ('199', 22031.868, 57.909e6), 'venus': ('299', 324858.592, 108.209e6),
    'earth': ('399', 398600.435, 149.598e6), 'mars': ('499', 42828.37, 227.956e6),
    'jupiter': ('599', 126686531.9, 778.479e6), 'saturn': ('699', 37931206.2, 1432.041e6),
    'uranus': ('799', 5793951.3, 2867.043e6), 'neptune': ('899', 6835099.5, 4514.953e6),
    'pluto': ('999', 869.3, 5906.38e6),
}
SMALL = {  # 중심으로 쓸 수 없어 태양 기준 벡터의 차로 잰다: (Horizons 명령, GM, R)
    'ceres': ("1;", 62.6284, 77000.0),
    'churyumov': ("DES=1000012; CAP;", 6.67e-7, 50000.0),  # 67P — 로제타 혜성 근처 비행(약 1,500km 안) 전부
    # 소행성 카테고리(2026-12-01) — 앱 위치(1년 간격 요소)가 근접 시각에 Horizons와 75~67,000km(이다) 달라서 R은 그 몇 배로 크게.
    #   GM: 베스타 Konopliv et al. 2014 · 루테티아 Pätzold et al. 2011(1.70e18kg) · 이다 Belton et al. 1995(4.2e16kg) ·
    #   가스프라·스테인스는 모양 부피 × 2.7g/cm³, 아로코스는 부피 × 0.235g/cm³(Spencer et al. 2020) 추정 — 마디 사이 케플러 잇기에만 쓴다
    'vesta': ("4;", 17.288, 300000.0), 'lutetia': ("21;", 0.1135, 300000.0), 'ida': ("243;", 0.00280, 300000.0),
    'gaspra': ("951;", 1.7e-4, 300000.0), 'steins': ("2867;", 1.37e-5, 300000.0), 'arrokoth': ("2486958", 6.5e-5, 300000.0),  # 아로코스는 NH 항법으로 다듬은 해(NH_merged, 2017~2021) — 「486958;」(JPL#3)은 근접 때 2.2만km 어긋나 탐사선이 1.4만km 밖을 지난다
}
SPAN = {'arrokoth': (2457754.5, 2459580.5)}  # NH_merged 해를 쓰는 기간(2017~2021, JD) — 그 밖은 Horizons가 거절
MOONS = {  # Horizons · 모행성 · 반지름 · GM · 궤도 장반경(km)
    'moon': ('301', 'earth', 1737.4, 4902.800, 384400), 'phobos': ('401', 'mars', 11.08, 0.0007087, 9376),
    'deimos': ('402', 'mars', 6.2, 0.0000962, 23463), 'io': ('501', 'jupiter', 1821.49, 5959.915, 421700),
    'europa': ('502', 'jupiter', 1560.8, 3202.712, 671034), 'ganymede': ('503', 'jupiter', 2631.2, 9887.833, 1070412),
    'callisto': ('504', 'jupiter', 2410.3, 7179.283, 1882709), 'mimas': ('601', 'saturn', 198.2, 2.50349, 185539),
    'enceladus': ('602', 'saturn', 252.1, 7.21037, 238042), 'tethys': ('603', 'saturn', 531.1, 41.21353, 294672),
    'dione': ('604', 'saturn', 561.4, 73.11607, 377415), 'rhea': ('605', 'saturn', 763.5, 153.94175, 527068),
    'titan': ('606', 'saturn', 2574.76, 8978.1371, 1221870), 'hyperion': ('607', 'saturn', 135.0, 0.37049, 1481010),
    'iapetus': ('608', 'saturn', 734.3, 120.51511, 3560820), 'miranda': ('705', 'uranus', 235.8, 4.3, 129390),
    'ariel': ('701', 'uranus', 578.9, 83.5, 191020), 'umbriel': ('702', 'uranus', 584.7, 85.1, 266300),
    'titania': ('703', 'uranus', 788.9, 226.9, 435910), 'oberon': ('704', 'uranus', 761.4, 205.3, 583520),
    'triton': ('801', 'neptune', 1352.6, 1428.495, 354759), 'charon': ('901', 'pluto', 606.0, 106.1, 19591),
}


def centers():
    c = {'sun': {'hz': '10', 'gm': GM_SUN, 'R': float('inf'), 'parent': None}}
    for k, (hz, gm, a) in PLANETS.items():
        c[k] = {'hz': hz, 'gm': gm, 'R': a * (gm / GM_SUN) ** 0.4, 'parent': 'sun'}
    for k, (cmd, gm, R) in SMALL.items():
        c[k] = {'diff': cmd, 'gm': gm, 'R': R, 'parent': 'sun'}
    for k, (hz, p, rad, gm, a) in MOONS.items():
        hill = a * (gm / (3 * c[p]['gm'])) ** (1 / 3)
        c[k] = {'hz': hz, 'gm': gm, 'R': max(hill, 20 * rad, 0.05 * a), 'parent': p}
    return c


CEN = centers()


# ---------- Horizons ----------
def _req(params):
    key = hashlib.sha1(json.dumps(params, sort_keys=True).encode()).hexdigest()[:20]
    f = CACHE / f'{key}.npy'
    if f.exists():
        return np.load(f)
    base = {'format': 'text', 'EPHEM_TYPE': 'VECTORS', 'REF_PLANE': 'ECLIPTIC', 'REF_SYSTEM': 'ICRF',
            'OUT_UNITS': 'KM-S', 'VEC_TABLE': '2', 'CSV_FORMAT': 'YES', 'TIME_TYPE': 'TDB', 'OBJ_DATA': 'NO'}
    data = urllib.parse.urlencode({**base, **params}).encode()
    for attempt in range(8):
        try:
            t = urllib.request.urlopen('https://ssd.jpl.nasa.gov/api/horizons.api', data=data, timeout=300).read().decode()
            break
        except Exception as e:  # 서버가 가끔 끊는다
            print('  다시 시도', e); time.sleep(15)
    else:
        raise RuntimeError('Horizons 응답 없음')
    if '$$SOE' not in t:
        raise RuntimeError(t[-600:])
    rows = []
    for line in t.split('$$SOE')[1].split('$$EOE')[0].strip().splitlines():
        c = line.split(',')
        rows.append([float(c[0])] + [float(x) for x in c[2:8]])
    a = np.array(rows)
    CACHE.mkdir(parents=True, exist_ok=True)
    np.save(f, a)
    return a


def hz_range(cmd, center, jd0, jd1, step_min):
    """고른 간격 — 5만 줄씩 나눠 받는다"""
    out = []
    span = 50000 * step_min / 1440
    a = jd0
    while a < jd1 - 1e-9:
        b = min(jd1, a + span)
        out.append(_req({'COMMAND': f"'{cmd}'", 'CENTER': f"'500@{center}'", 'START_TIME': f"'JD{a:.6f}'",
                         'STOP_TIME': f"'JD{b:.6f}'", 'STEP_SIZE': f"'{step_min} min'"}))
        a = b
    a = np.concatenate(out)
    _, i = np.unique(a[:, 0], return_index=True)
    return a[i]


def hz_list(cmd, center, jds):
    """정한 시각들(JD TDB) — 만 개씩"""
    jds = np.asarray(jds, float)
    order = np.argsort(jds, kind='stable')  # Horizons는 시각 순으로 돌려준다
    if not np.all(order == np.arange(len(jds))):
        a = hz_list(cmd, center, jds[order])
        back = np.empty_like(order); back[order] = np.arange(len(order))
        return a[back]
    out = []
    for i in range(0, len(jds), 10000):
        tl = '\n'.join(f'{j:.9f}' for j in jds[i:i + 10000])
        out.append(_req({'COMMAND': f"'{cmd}'", 'CENTER': f"'500@{center}'", 'TLIST': tl, 'TLIST_TYPE': 'JD'}))
    a = np.concatenate(out) if out else np.zeros((0, 7))
    assert len(a) == len(jds) and np.allclose(a[:, 0], jds, atol=2e-6), (len(a), len(jds))
    return a


def rel_states(probe, ckey, jds=None, rng=None):
    """탐사선의 ckey 중심 상태 — (JD, (N,6)). rng=(jd0, jd1, step_min) 또는 jds"""
    c = CEN[ckey]
    get = (lambda cmd, ctr: hz_list(cmd, ctr, jds)) if jds is not None else (lambda cmd, ctr: hz_range(cmd, ctr, *rng))
    if 'diff' in c:
        a = get(probe, '10'); b = get(c['diff'], '10')
        assert np.allclose(a[:, 0], b[:, 0])
        return a[:, 0], a[:, 1:] - b[:, 1:]
    a = get(probe, c['hz'])
    return a[:, 0], a[:, 1:]


# ---------- 영역 경계 찾기 ----------
def hermite_r(t, S, sub=12):
    """고른 간격 상태(t: JD, S: (N,6))를 3차 에르미트로 잘게 — (t, r)"""
    h = (t[1:] - t[:-1]) * DAY
    u = np.linspace(0, 1, sub, endpoint=False)
    h00 = 2 * u**3 - 3 * u**2 + 1; h10 = u**3 - 2 * u**2 + u; h01 = -2 * u**3 + 3 * u**2; h11 = u**3 - u**2
    p = (h00[None, :, None] * S[:-1, None, :3] + h10[None, :, None] * h[:, None, None] * S[:-1, None, 3:]
         + h01[None, :, None] * S[1:, None, :3] + h11[None, :, None] * h[:, None, None] * S[1:, None, 3:])
    tt = (t[:-1, None] + u[None, :] * (t[1:] - t[:-1])[:, None]).ravel()
    return np.append(tt, t[-1]), np.append(np.linalg.norm(p, axis=2).ravel(), np.linalg.norm(S[-1, :3]))


def runs(mask):
    """참인 연속 구간의 (시작 i, 끝 i) — 끝 포함"""
    m = np.concatenate([[False], mask, [False]]).astype(int)
    d = np.diff(m)
    return list(zip(np.where(d == 1)[0], np.where(d == -1)[0] - 1))


def refine_edge(probe, ckey, a, b, level):
    """[a, b] 안에서 r가 level을 지나는 시각 — 600점씩 세 번 좁힌다. a·b에서 r−level 부호가 달라야 한다"""
    for _ in range(3):
        if (b - a) * DAY < 0.5:
            break
        ft = np.linspace(a, b, 600)
        _, S = rel_states(probe, ckey, jds=ft)
        r = np.linalg.norm(S[:, :3], axis=1) - level
        k = np.where(np.sign(r[:-1]) != np.sign(r[1:]))[0]
        if not len(k):
            return None
        a, b = ft[k[0]], ft[k[0] + 1]
    return (a + b) / 2


def crossings(probe, ckey, jd0, jd1, coarse_min, margin):
    """[jd0, jd1] 안의 ckey 영역 방문들 [(t_in, t_out, half_in, half_out)] (JD). half: r < R/2 인 첫·마지막 시각(없으면 None).
    거친 간격 자료 + 에르미트로 후보를 고르고, 경계는 refine_edge로 잰다. 기간 시작·끝에 안에 있으면 그 시각."""
    R = CEN[ckey]['R']
    if ckey in SPAN:  # 궤도 해가 짧은 기간만 있는 중심
        jd0, jd1 = max(jd0, SPAN[ckey][0]), min(jd1, SPAN[ckey][1])
        if jd1 <= jd0:
            return []
    t, S = rel_states(probe, ckey, rng=(jd0, jd1, coarse_min))
    if t[-1] < jd1 - 1e-6:  # 끝 조각
        t2, S2 = rel_states(probe, ckey, jds=[jd1]); t = np.append(t, t2); S = np.vstack([S, S2])
    tt, rr = hermite_r(t, S)
    vmax = np.linalg.norm(S[:, 3:], axis=1).max()
    slack = margin * vmax * coarse_min * 60  # 에르미트 오차 여유
    visits = []
    for i0, i1 in runs(rr < R + slack):
        a, b = tt[max(i0 - 1, 0)], tt[min(i1 + 1, len(tt) - 1)]
        # 후보 구간을 거친 자료 간격의 1/40로 다시 받아 안팎을 가린다(길면 2만 점)
        n = int(min(20000, max(200, (b - a) * 1440 / coarse_min * 40)))
        ft = np.linspace(a, b, n)
        _, Sf = rel_states(probe, ckey, jds=ft)
        rf = np.linalg.norm(Sf[:, :3], axis=1)
        for j0, j1 in runs(rf < R):
            tin = ft[j0] if j0 == 0 else refine_edge(probe, ckey, ft[max(j0 - 1, 0)], ft[j0], R)
            tout = ft[j1] if j1 == n - 1 else refine_edge(probe, ckey, ft[j1], ft[min(j1 + 1, n - 1)], R)
            tin = ft[j0] if tin is None else tin; tout = ft[j1] if tout is None else tout
            h = np.where(rf[j0:j1 + 1] < R / 2)[0]
            hi = ho = None
            if len(h):
                k0, k1 = j0 + h[0], j0 + h[-1]
                hi = ft[k0] if k0 == 0 else (refine_edge(probe, ckey, ft[k0 - 1], ft[k0], R / 2) or ft[k0])
                ho = ft[k1] if k1 == n - 1 else (refine_edge(probe, ckey, ft[k1], ft[k1 + 1], R / 2) or ft[k1])
            visits.append((tin, tout, hi, ho))
    return visits


def tree_visits(probe, jd0, jd1):
    """모든 영역 방문 — {center: [(t_in, t_out, half_in, half_out)]}"""
    out = {}
    for ck, c in CEN.items():
        if c['parent'] != 'sun':
            continue
        coarse = 1440 if jd1 - jd0 > 60 else 10
        vis = crossings(probe, ck, jd0, jd1, coarse, 0.6)
        if not vis:
            continue
        out[ck] = vis
        print(f'  {ck}: {len(vis)}번', [f'{a - J2000:.2f}~{b - J2000:.2f}' for a, b, _, _ in vis][:6])
        for mk, m in CEN.items():  # 그 안에서 위성 — 5분 간격(짧으면 1분). 한 시간 간격이면 여유(slack)가 수천 km라
            # 행성을 몇 시간마다 도는 탐사선(마스 익스프레스)은 바퀴마다 후보가 되어 요청이 바퀴 수만큼 늘었다
            if m['parent'] != ck:
                continue
            mv = []
            for a, b, _, _ in vis:
                mv += crossings(probe, mk, a, b, 5 if b - a > 2 else 1, 0.4)
            if mv:
                out[mk] = mv
                print(f'    {mk}: {len(mv)}번')
    return out


def frame_spans(visits, jd0, jd1):
    """중심마다 자료가 필요한 시간 구간들 — 자기 방문 안에서, 자식 방문의 (half_in, half_out)은 뺀다"""
    def need(ck, a, b):
        cut = []
        for kk, vs in visits.items():
            if CEN[kk]['parent'] != ck:
                continue
            for ti, to, hi, ho in vs:
                if hi is not None and hi < b and ho > a:
                    cut.append((max(hi, a), min(ho, b)))
        cut.sort()
        out, s = [], a
        for x, y in cut:
            if x > s:
                out.append((s, x))
            s = max(s, y)
        if s < b:
            out.append((s, b))
        return out
    spans = {'sun': need('sun', jd0, jd1)}
    for ck, vs in visits.items():
        spans[ck] = sum((need(ck, max(ti, jd0), min(to, jd1)) for ti, to, _, _ in vs), [])
    return {k: [s for s in v if s[1] - s[0] > 1e-7] for k, v in spans.items()}


# ---------- 마디 넣기 ----------
REL = {'sun': 1e-4}  # 그 밖은 1e-2 — 궤도선은 J2 짧은 주기 흔들림 때문에 더 조이면 마디가 수십 배
INIT_STEP = {'sun': 8.0}  # 일 — 그 밖은 1일


def fit_span(probe, ck, a, b):
    """[a, b](JD) 구간의 마디 — 오차가 tol 안에 들 때까지 반으로 나눈다"""
    mu = CEN[ck]['gm']
    rel = REL.get(ck, 1e-2)
    n = max(1, int(np.ceil((b - a) / INIT_STEP.get(ck, 1.0))))
    tN, SN = rel_states(probe, ck, jds=np.linspace(a, b, n + 1))
    nodes = dict(zip(tN.tolist(), SN))
    todo = list(zip(tN[:-1].tolist(), tN[1:].tolist()))
    fr = np.array([1, 2, 3, 5, 6, 7]) / 8
    rnd = np.random.default_rng(int(a * 1000) % 2**32)
    rounds = 0
    while todo:
        rounds += 1
        j = rnd.uniform(-1 / 16, 1 / 16, (len(todo), 6))
        f = np.concatenate([np.full((len(todo), 1), 0.5), fr + j], 1)
        t0 = np.array([x for x, _ in todo]); t1 = np.array([y for _, y in todo])
        tc = (t0[:, None] + f * (t1 - t0)[:, None]).ravel()
        _, Sc = rel_states(probe, ck, jds=tc)
        S0 = np.repeat(np.array([nodes[x] for x in t0]), 7, 0); S1 = np.repeat(np.array([nodes[x] for x in t1]), 7, 0)
        T0 = np.repeat(t0, 7); T1 = np.repeat(t1, 7)
        p = interp((T0 - J2000) * DAY, S0, (T1 - J2000) * DAY, S1, (tc - J2000) * DAY, mu)
        err = np.linalg.norm(p - Sc[:, :3], axis=1)
        tol = rel * np.linalg.norm(Sc[:, :3], axis=1) + 0.01
        bad = (err > tol).reshape(-1, 7).any(1)
        mids = tc.reshape(-1, 7)[:, 0]; Smid = Sc.reshape(-1, 7, 6)[:, 0]
        new = []
        for k in np.where(bad)[0]:
            if (t1[k] - t0[k]) * DAY < 2:  # 2초보다 잘게는 나누지 않는다
                continue
            nodes[mids[k]] = Smid[k]
            new += [(t0[k], mids[k]), (mids[k], t1[k])]
        todo = new
    ts = np.array(sorted(nodes))
    print(f'    {ck} {a - J2000:.2f}~{b - J2000:.2f}: 마디 {len(ts)} ({rounds}회)')
    return ts, np.array([nodes[x] for x in ts])


LEAPS = [(1978, 48), (1979, 49), (1980, 50), (1981.5, 51), (1982.5, 52), (1983.5, 53), (1985.5, 54), (1988, 55), (1990, 56),
         (1991, 57), (1992.5, 58), (1993.5, 59), (1994.5, 60), (1996, 61), (1997.5, 62), (1999, 63), (2006, 64), (2009, 65),
         (2012.5, 66), (2015.5, 67), (2017, 68)]


def jd_of(s):
    """UTC 문자열 → JD(TDB≈TT), 윤초 반영"""
    fmt = {2: '%Y-%m-%d %H:%M:%S', 1: '%Y-%m-%d %H:%M', 0: '%Y-%m-%d'}[s.count(':')]
    d = datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
    y = d.year + (d.month - 1) / 12
    tai = 47
    for yy, v in LEAPS:
        if y >= yy:
            tai = v
    return 2440587.5 + (d.timestamp() + tai + 32.184 - 0) / DAY


def coverage(pid, jd0, jd1):
    """Horizons 자료가 있는 범위로 줄인다"""
    for _ in range(3):
        try:
            hz_list(pid, '10', [jd0, jd1])
            return jd0, jd1
        except RuntimeError as e:
            m = re.search(r'prior to A\.D\. (\S+ \S+) TDB', str(e))
            n = re.search(r'after A\.D\. (\S+ \S+) TDB', str(e))
            if not (m or n):
                raise
            to = lambda g: 2440587.5 + datetime.strptime(g[:20], '%Y-%b-%d %H:%M:%S').replace(tzinfo=timezone.utc).timestamp() / DAY
            if m:
                jd0 = to(m.group(1)) + 120 / DAY
            if n:
                jd1 = to(n.group(1)) - 120 / DAY
    raise RuntimeError('범위를 못 정함')


def build(key):
    p = PROBES[key]
    jd0, jd1 = coverage(p['id'], jd_of(p['start']), jd_of(p['end']))
    print(key, f'{jd0 - J2000:.3f} ~ {jd1 - J2000:.3f}')
    vis = tree_visits(p['id'], jd0, jd1)
    spans = frame_spans(vis, jd0, jd1)
    segs, blobs = [], []
    for ck in spans:
        for a, b in spans[ck]:
            ts, S = fit_span(p['id'], ck, a, b)
            segs.append({'c': ck})
            blobs.append(np.column_stack([(ts - J2000) * DAY, S]))
    order = sorted(range(len(blobs)), key=lambda k: blobs[k][0, 0])
    i = 0
    out_segs = []
    for k in order:
        out_segs.append({'c': segs[k]['c'], 'i': i, 'n': len(blobs[k])})
        i += len(blobs[k])
    OUT.mkdir(parents=True, exist_ok=True)
    np.concatenate([blobs[k] for k in order]).astype('<f8').tofile(OUT / f'{key}.bin')
    sec = lambda x: None if x is None else round((x - J2000) * DAY, 3)
    meta = {'id': p['id'], 't0': sec(jd0), 't1': sec(jd1), 'hold': p.get('hold', False), 'segs': out_segs,
            'visits': {k: [[sec(x) for x in v] for v in vs] for k, vs in vis.items()}}
    (OUT / f'{key}.json').write_text(json.dumps(meta, ensure_ascii=False), encoding='utf-8')
    print(key, '마디', i, f'{i * 56 / 1e6:.2f}MB', '구간', len(out_segs))


def write_centers():
    OUT.mkdir(parents=True, exist_ok=True)
    c = {k: {'gm': v['gm'], 'R': (v['R'] if np.isfinite(v['R']) else None), 'parent': v['parent']} for k, v in CEN.items()}
    (OUT / 'centers.json').write_text(json.dumps(c, ensure_ascii=False), encoding='utf-8')


def write_check(keys, n=60):
    """tests/horizons_probes.json — 탐사선마다 임의 시각 n개의 「가장 안쪽 구간 중심」 기준 Horizons 위치(앱 보간과 대조)"""
    f = ROOT / 'tests' / 'horizons_probes.json'
    out = json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}
    rng = np.random.default_rng(7)
    for key in keys:
        meta = json.loads((OUT / f'{key}.json').read_text(encoding='utf-8'))
        d = np.fromfile(OUT / f'{key}.bin', '<f8').reshape(-1, 7)
        depth = lambda c: 0 if CEN[c]['parent'] is None else 1 + depth(CEN[c]['parent'])
        rows = []
        for t in np.sort(rng.uniform(meta['t0'], meta['t1'], n)):
            segs = [s_ for s_ in meta['segs'] if d[s_['i'], 0] <= t <= d[s_['i'] + s_['n'] - 1, 0]]
            c = max(segs, key=lambda s_: depth(s_['c']))['c']
            _, S = rel_states(PROBES[key]['id'], c, jds=[J2000 + t / DAY])
            rows.append([round(t, 3), c] + [round(x, 4) for x in S[0, :3]])
        out[key] = rows
    f.write_text(json.dumps(out, ensure_ascii=False), encoding='utf-8')


if __name__ == '__main__':
    if 'check' in sys.argv:
        write_check([k for k in sys.argv[2:]] or [p.stem for p in OUT.glob('*.bin')])
        sys.exit()
    write_centers()
    for k in (sys.argv[1:] or PROBES):
        build(k)
