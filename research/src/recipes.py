"""Tilt states, interventions and the per-wallet evaluation against same-capital uniform downsizing.
Definitions follow the pre-registration in RESULTS.md section 1."""
import numpy as np, pandas as pd

SPLIT = pd.Timestamp('2026-11-02', tz='UTC')
MIN_LOTS = 5

STATES = {
    'avgdown': lambda L: (L.addon == 1) & (L.addon_rel < 0.9),
    'pyramid': lambda L: (L.addon == 1) & (L.addon_rel > 1.1),
    'big':     lambda L: L.size_ratio > 2,
    'streak':  lambda L: L.streak >= 3,
    'revenge': lambda L: L.mins_since_loss_other < 30,
    'loss24':  lambda L: L.loss24_rel > 5,
    'burst':   lambda L: L.burst >= 20,
    'pump1h':  lambda L: L.pump1h > 0.5,
    'pump24':  lambda L: L.pump24 > 2.0,
    'young':   lambda L: L.age_h < 1,
}
INTERVENTIONS = ['block', 'capmed', 'cap25', 'cap50', 'cap75', 'cool15', 'cool60']


def apply(L, mask, iv):
    """Return (usd', r') arrays after the intervention on lots in mask."""
    usd = L.usd.values.copy(); r = L.r.values.copy(); m = mask.values.astype(bool)
    if iv == 'block': usd[m] = 0
    elif iv == 'capmed':
        med = L.trail_med.values
        ok = m & ~np.isnan(med); usd[ok] = np.minimum(usd[ok], med[ok])
    elif iv.startswith('cap'): usd[m] *= int(iv[3:]) / 100
    elif iv.startswith('cool'):
        # the delayed lot buys the same dollars at px_N; the share of the original lot that was sold inside the
        # cooldown cannot happen and is treated as bought and sold at px_N (return 0); the rest gets the
        # original lot's later exits. Prices more than 20x away from the buy price are treated as bad ticks.
        N = iv[4:]; px = L.px.values; pxn = L[f'px{N}'].values; e = L[f'e{N}'].values; vl = L[f'vl{N}'].values
        ok = m & ~np.isnan(pxn) & (pxn > px / 20) & (pxn < px * 20) & ~np.isnan(e)
        late = np.where(np.isnan(vl), 0.0, vl / np.where(pxn > 0, pxn, np.nan) - 1)
        # same PnL written as capital actually at risk (usd * (1 - e)) times the return of the late part, so the
        # same-capital uniform baseline is scaled to the capital the cooldown really leaves in the market
        usd[ok] = usd[ok] * (1 - e[ok]); r[ok] = np.where(e[ok] >= 1 - 1e-9, 0.0, late[ok])
    return usd, r


def maxdd(x):
    c = np.cumsum(x); peak = np.maximum.accumulate(np.concatenate([[0], c]))[1:]
    return float(np.max(peak - c)) if len(c) else 0.0


def per_wallet(L, mask, iv):
    """One row per wallet with >= MIN_LOTS lots. L must be sorted by (wid, ts)."""
    usd2, r2 = apply(L, mask, iv)
    a = L.usd.values * L.r.values; b = usd2 * r2
    df = pd.DataFrame({'wid': L.wid.values, 'a': a, 'b': b, 'c': L.usd.values, 'c2': usd2,
                       'hit': mask.values.astype(int), 'ts': L.ts.values})
    rows = []
    for wid, g in df.groupby('wid', sort=False):
        if len(g) < MIN_LOTS: continue
        A, R, C, C2 = g.a.sum(), g.b.sum(), g.c.sum(), g.c2.sum()
        k = C2 / C if C > 0 else 1.0
        dA, dR = maxdd(g.a.values), maxdd(g.b.values)
        weeks = max((g.ts.max() - g.ts.min()) / np.timedelta64(7, 'D'), 1 / 7)
        rows.append(dict(wid=wid, lots=len(g), hits=int(g.hit.sum()), touched=int(g.hit.sum() > 0),
                         capital=C, k=k, A=A, R=R, U=k * A, ddA=dA, ddR=dR, ddU=k * dA,
                         per_week=g.hit.sum() / weeks))
    W = pd.DataFrame(rows)
    if W.empty: return W
    W['delta'] = (W.R - W.U) / W.capital
    W['beat'] = ((W.R > W.U) & (W.ddR < W.ddU)).astype(int)
    W['beat_usd'] = (W.R > W.U).astype(int)
    W['beat_dd'] = (W.ddR < W.ddU).astype(int)
    return W


def wins(x, lo=1, hi=99):
    if len(x) < 3: return x
    a, b = np.percentile(x, [lo, hi]); return np.clip(x, a, b)


def boot_ci(x, n=2000, seed=0):
    x = wins(np.asarray(x, float))
    if len(x) < 3: return np.nan, np.nan, np.nan
    rng = np.random.default_rng(seed)
    m = x[rng.integers(0, len(x), (n, len(x)))].mean(1)
    return x.mean(), np.percentile(m, 2.5), np.percentile(m, 97.5)


def summarize(W):
    if W.empty: return {}
    T = W[W.touched == 1]
    mean, lo, hi = boot_ci(T.delta.values) if len(T) else (np.nan,) * 3
    return dict(wallets=len(W), coverage=T.shape[0] / len(W), touched=len(T),
                beat=T.beat.mean(), beat_usd=T.beat_usd.mean(), beat_dd=T.beat_dd.mean(),
                delta_mean=mean, delta_lo=lo, delta_hi=hi, delta_med=T.delta.median(),
                usd_vs_actual=(T.R - T.A).sum(), usd_vs_uniform=(T.R - T.U).sum(),
                med_usd_vs_uniform=(T.R - T.U).median(),
                worst_vs_actual=(T.R - T.A).min(), worst_vs_uniform=(T.R - T.U).min(),
                pnl_dd_recipe=(T.R / T.ddR.replace(0, np.nan)).median(),
                pnl_dd_actual=(T.A / T.ddA.replace(0, np.nan)).median(),
                med_ddA=T.ddA.median(), med_ddR=T.ddR.median(), med_ddU=T.ddU.median(),
                capital_kept=T.capital.mul(T.k).sum() / T.capital.sum(),
                per_week=T.per_week.median())


def evaluate(L, mask, iv, moonshot=True):
    s = summarize(per_wallet(L, mask, iv))
    if moonshot and s:
        cut = L.r.quantile(0.99); keep = L.r <= cut
        m = summarize(per_wallet(L[keep], mask[keep], iv))
        s.update({f'ms_{k}': m.get(k) for k in ('beat', 'delta_mean', 'delta_lo', 'delta_hi', 'usd_vs_uniform')})
    return s
