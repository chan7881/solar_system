"""탐사선 궤적 잇기 — 두 마디의 상태에서 각각 케플러(2체) 운동으로 밀고, smoothstep 무게로 섞는다.
같은 식이 src/probes.js에 있다(한쪽을 고치면 둘 다). 마디에서 위치·속도가 그대로 맞는다."""
import numpy as np

def stumpff(z):
    c = np.empty_like(z); s = np.empty_like(z)
    p = z > 1e-6; n = z < -1e-6; m = ~(p | n)
    sz = np.sqrt(z[p]); c[p] = (1 - np.cos(sz)) / z[p]; s[p] = (sz - np.sin(sz)) / sz**3
    sz = np.sqrt(-z[n]); c[n] = (np.cosh(sz) - 1) / -z[n]; s[n] = (np.sinh(sz) - sz) / (-z[n])**1.5
    zz = z[m]; c[m] = 1/2 - zz/24 + zz*zz/720; s[m] = 1/6 - zz/120 + zz*zz/5040
    return c, s

def kepler(r0, v0, dt, mu):
    """r0,v0: (N,3) km·km/s, dt: (N,) s → (N,3) 위치. mu가 아주 작으면 직선."""
    r0 = np.atleast_2d(r0); v0 = np.atleast_2d(v0); dt = np.atleast_1d(dt).astype(float)
    if mu < 1e-6:
        return r0 + v0 * dt[:, None]
    rn = np.linalg.norm(r0, axis=1); vn2 = (v0 * v0).sum(1); rv = (r0 * v0).sum(1)
    alpha = 2 / rn - vn2 / mu
    sm = np.sqrt(mu)
    x = sm * np.abs(alpha) * dt  # 타원 첫 추정
    h = alpha <= 1e-9
    x[h] = sm * dt[h] / rn[h]
    for _ in range(60):
        z = alpha * x * x
        c, s = stumpff(z)
        F = rv / sm * x * x * c + (1 - alpha * rn) * x**3 * s + rn * x - sm * dt
        dF = rv / sm * x * (1 - z * s) + (1 - alpha * rn) * x * x * c + rn
        dx = F / dF
        x -= dx
        if np.all(np.abs(dx) < 1e-10 * (1 + np.abs(x))): break
    z = alpha * x * x; c, s = stumpff(z)
    f = 1 - x * x / rn * c
    g = dt - x**3 / sm * s
    return f[:, None] * r0 + g[:, None] * v0

def blend(t0, s0, t1, s1, t, mu):
    """마디 (t0,s0)·(t1,s1) 사이 시각 t(배열, 초)의 위치. s: (6,) 또는 (N,6)"""
    t = np.atleast_1d(t).astype(float); n = len(t)
    s0 = np.broadcast_to(s0, (n, 6)); s1 = np.broadcast_to(s1, (n, 6))
    t0 = np.broadcast_to(t0, (n,)); t1 = np.broadcast_to(t1, (n,))
    a = kepler(s0[:, :3], s0[:, 3:], t - t0, mu)
    b = kepler(s1[:, :3], s1[:, 3:], t - t1, mu)
    u = (t - t0) / (t1 - t0); w = u * u * (3 - 2 * u)
    return a * (1 - w)[:, None] + b * w[:, None]


# ---------- 궤도 요소 보간(타원 궤도가 여러 바퀴 도는 구간) ----------
# 춘분점 요소(a, h, k, p, q, λ) — 원 궤도·적도 궤도에서도 특이점이 없다(Broucke & Cefola 1972). i = 180°만 안 된다.
def _frame(p, q):
    d = 1 + p * p + q * q
    f = np.stack([1 - p * p + q * q, 2 * p * q, -2 * p], 1) / d[:, None]
    g = np.stack([2 * p * q, 1 + p * p - q * q, 2 * q], 1) / d[:, None]
    return f, g

def rv2eq(r, v, mu):
    """(N,3),(N,3) → (N,6) [a, h, k, p, q, λ]"""
    rn = np.linalg.norm(r, axis=1); H = np.cross(r, v); hn = np.linalg.norm(H, axis=1); W = H / hn[:, None]
    p = W[:, 0] / (1 + W[:, 2]); q = -W[:, 1] / (1 + W[:, 2])
    f, g = _frame(p, q)
    ev = np.cross(v, H) / mu - r / rn[:, None]
    k = (ev * f).sum(1); h = (ev * g).sum(1)
    a = 1 / (2 / rn - (v * v).sum(1) / mu)
    X, Y = (r * f).sum(1), (r * g).sum(1)
    s = np.sqrt(1 - h * h - k * k); b = 1 / (1 + s)
    sF = h + ((1 - h * h * b) * Y - h * k * b * X) / (a * s)
    cF = k + ((1 - k * k * b) * X - h * k * b * Y) / (a * s)
    F = np.arctan2(sF, cF)
    return np.stack([a, h, k, p, q, F + h * np.cos(F) - k * np.sin(F)], 1)

def eq2r(el, mu):
    a, h, k, p, q, lam = el.T
    F = lam.copy()
    for _ in range(30):
        F -= (F - k * np.sin(F) + h * np.cos(F) - lam) / (1 - k * np.cos(F) - h * np.sin(F))
    s = np.sqrt(1 - h * h - k * k); b = 1 / (1 + s)
    X = a * ((1 - h * h * b) * np.cos(F) + h * k * b * np.sin(F) - k)
    Y = a * ((1 - k * k * b) * np.sin(F) + h * k * b * np.cos(F) - h)
    f, g = _frame(p, q)
    return X[:, None] * f + Y[:, None] * g

def wrap(x): return (x + np.pi) % (2 * np.pi) - np.pi

def blend_el(t0, s0, t1, s1, t, mu):
    """궤도 요소 보간 — 모양(a·h·k·p·q)은 smoothstep 무게로, 평균 경도 λ는 두 마디 사이를 고른 빠르기로.
    바퀴 수는 두 마디의 평균 운동으로 어림한다(접촉 a의 짧은 주기 흔들림이 여러 바퀴에 쌓이지 않게). 모두 (N,…) 배열"""
    e0 = rv2eq(s0[:, :3], s0[:, 3:], mu); e1 = rv2eq(s1[:, :3], s1[:, 3:], mu)
    u = (t - t0) / (t1 - t0); w = u * u * (3 - 2 * u)
    out = e0 * (1 - w)[:, None] + e1 * w[:, None]
    n0 = np.sqrt(mu / e0[:, 0]**3); n1 = np.sqrt(mu / e1[:, 0]**3)
    lam0 = e0[:, 5]; lam1 = e1[:, 5]
    k = np.round((lam0 + (n0 + n1) / 2 * (t1 - t0) - lam1) / (2 * np.pi))
    out[:, 5] = lam0 + (lam1 + 2 * np.pi * k - lam0) * u
    return eq2r(out, mu)


def use_elements(t0, s0, t1, s1, mu):
    """궤도 요소 보간을 쓸 구간인가 — 두 마디 모두 타원(e < 0.9)이고 구간이 시작 마디 주기의 절반보다 길 때"""
    ok = np.zeros(len(t0), bool)
    if mu < 1e-3:
        return ok
    r0 = np.linalg.norm(s0[:, :3], axis=1); r1 = np.linalg.norm(s1[:, :3], axis=1)
    a0 = 1 / (2 / r0 - (s0[:, 3:]**2).sum(1) / mu); a1 = 1 / (2 / r1 - (s1[:, 3:]**2).sum(1) / mu)
    good = (a0 > 0) & (a1 > 0)
    e0 = np.ones(len(t0)); e1 = np.ones(len(t0))
    if good.any():
        q0 = rv2eq(s0[good, :3], s0[good, 3:], mu); q1 = rv2eq(s1[good, :3], s1[good, 3:], mu)
        e0[good] = np.hypot(q0[:, 1], q0[:, 2]); e1[good] = np.hypot(q1[:, 1], q1[:, 2])
    P0 = np.where(good, 2 * np.pi * np.sqrt(np.abs(a0)**3 / mu), np.inf)
    return good & (e0 < 0.9) & (e1 < 0.9) & ((t1 - t0) > 0.5 * P0)


def interp(t0, s0, t1, s1, t, mu):
    """마디 쌍마다(배열) 시각 t의 위치 — 구간 성격에 따라 요소 보간 또는 케플러 두 쪽 섞기"""
    t0, t1, t = (np.asarray(x, float) for x in (t0, t1, t))
    s0 = np.asarray(s0, float); s1 = np.asarray(s1, float)
    m = use_elements(t0, s0, t1, s1, mu)
    out = np.empty((len(t), 3))
    if (~m).any():
        out[~m] = blend(t0[~m], s0[~m], t1[~m], s1[~m], t[~m], mu)
    if m.any():
        out[m] = blend_el(t0[m], s0[m], t1[m], s1[m], t[m], mu)
    return out
