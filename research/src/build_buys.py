"""Build the buy-decision dataset for one wallet folder.

usage: python src/build_buys.py <dir>   (e.g. w or w2)  ->  data/tilt/buys_<dir>.pkl, wallets_<dir>.pkl

One row per buy trade. Every feature is computed from the wallet's own trades *before* that buy
(point-in-time). The outcome is the lot return r = V/px - 1, where V is the token's exit value per unit
bought, (total_buy_usd + realized + unrealized PnL) / total_buy_token_amount, from the PnL endpoint.
Only lots of tokens whose whole buy history lies inside the 90-day window get an outcome (has_r).
"""
import json, glob, os, sys, numpy as np, pandas as pd
from collections import deque, defaultdict

D = 'data/tilt'
SOL = 'So11111111111111111111111111111111111111112'
STABLE = {'USDC', 'USDT', 'USD1', 'PYUSD', 'USDS', 'USDH', 'UXD', 'EURC'}
MAX_TPD = 100          # bot filter: more than 100 trades per active day
MIN_TRADES = 20
MIN_PREV_BUYS = 5      # trailing median needs at least this many previous buys


def f(x):
    try: return float(x)
    except (TypeError, ValueError): return np.nan


def wallet_rows(wid, j):
    t = pd.DataFrame(j['trades'])
    if j['capped']: return None, dict(wid=wid, n=len(t), status='capped')
    if len(t) < MIN_TRADES: return None, dict(wid=wid, n=len(t), status='few')
    if not j['pnl']: return None, dict(wid=wid, n=len(t), status='no_pnl')
    t = t[~t.get('is_anomalous', False).astype(bool)].copy()
    t['ts'] = pd.to_datetime(t.block_timestamp, utc=True)
    span_days = max((t.ts.max() - t.ts.min()).total_seconds() / 86400, 1)
    tpd = len(t) / span_days
    if tpd > MAX_TPD: return None, dict(wid=wid, n=len(t), status='bot_tpd', tpd=tpd)
    pn = {p['address']: p for p in j['pnl']}
    stable = {a for a, p in pn.items() if (p.get('symbol') or '').upper() in STABLE}
    buy = t.kind == 'buy'
    t['token'] = np.where(buy, t.to_token_address, t.from_token_address)
    t['units'] = np.where(buy, t.to_token_amount, t.from_token_amount)
    t['px'] = np.where(buy, t.price_to_in_usd, t.price_from_in_usd)
    t['units'] = t.units.map(f); t['px'] = t.px.map(f); t['usd'] = t.volume_in_usd.map(f)
    # deterministic order: time, then buys before sells inside the same block (multi-hop swaps buy an
    # intermediate token before selling it), then oldest-first API position (the API lists newest first)
    t['_k'] = (t.kind != 'buy').astype(int); t['_i'] = -np.arange(len(t))
    t = t[(t.token != SOL) & (~t.token.isin(stable)) & (t.usd > 0) & (t.px > 0) & (t.units > 0)]
    t = t.sort_values(['ts', '_k', '_i'], kind='mergesort')
    if len(t) < MIN_TRADES: return None, dict(wid=wid, n=len(t), status='few')

    # which tokens have a full in-window history (first trade is a buy and window buys match the PnL endpoint)
    exitV = {}; lotR = {}; nbuy = defaultdict(int)
    for tok, g in t.groupby('token'):
        p = pn.get(tok)
        if p is None or g.iloc[0].kind != 'buy': continue
        tb, tu = f(p.get('total_buy_usd')), f(p.get('total_buy_token_amount'))
        wb = g[g.kind == 'buy'].usd.sum()
        if not (tb > 0 and tu > 0) or wb < 5 or abs(tb - wb) / tb > 0.2: continue
        pnl = (f(p.get('realized_pnl_usd')) if p.get('realized_pnl_usd') is not None else 0) + \
              (f(p.get('unrealized_pnl_usd')) if p.get('unrealized_pnl_usd') is not None else 0)
        exitV[tok] = max((tb + pnl) / tu, 0.0)
        # lot-level exit: every sell takes a pro-rata share of each open lot; what is left is marked at the
        # current price implied by the PnL endpoint, p_now = (buy_usd + pnl - sell_usd) / remaining units
        tsu, tst = f(p.get('total_sell_usd')) or 0.0, f(p.get('total_sell_token_amount')) or 0.0
        tsu = 0.0 if tsu != tsu else tsu; tst = 0.0 if tst != tst else tst
        rem = tu - tst
        p_now = max(tb + pnl - tsu, 0.0) / rem if rem > 0.005 * tu else 0.0
        # lot = [open units, proceeds, usd, buy time, units bought, early units/proceeds for 15 and 60 min]
        lots = []
        for y in g.itertuples():
            if y.kind == 'buy': lots.append([y.units, 0.0, y.usd, y.ts, y.units, 0.0, 0.0, 0.0, 0.0])
            else:
                op = sum(l[0] for l in lots)
                if op <= 0: continue
                fr = min(1.0, y.units / op)
                for l in lots:
                    q = l[0] * fr; l[1] += q * y.px; l[0] -= q
                    dt = (y.ts - l[3]).total_seconds()
                    if dt <= 900: l[5] += q; l[6] += q * y.px
                    if dt <= 3600: l[7] += q; l[8] += q * y.px
        out = []
        for l in lots:
            val = l[1] + l[0] * p_now; u0 = l[4]
            rec = [val / l[2] - 1]
            for eu, ep in ((l[5], l[6]), (l[7], l[8])):
                e = min(eu / u0, 1.0) if u0 > 0 else np.nan
                rec += [e, (val - ep) / (u0 - eu) if u0 - eu > 1e-9 * u0 else np.nan]
            out.append(rec)
        lotR[tok] = out

    hold = defaultdict(float); cost = defaultdict(float); peak = defaultdict(float)
    first_px = {}; ep_real = defaultdict(float); known = set(); dirty = set()
    prev_buys = []; closes = []; loss_sells = deque(); recent = deque()
    rows = []
    for x in t.itertuples():
        ts = x.ts; tok = x.token
        while recent and (ts - recent[0]).total_seconds() > 3600: recent.popleft()
        while loss_sells and (ts - loss_sells[0][0]).total_seconds() > 86400: loss_sells.popleft()
        if x.kind == 'buy':
            med = float(np.median(prev_buys[-50:])) if len(prev_buys) >= MIN_PREV_BUYS else np.nan
            addon = tok in known and hold[tok] > 0
            streak = 0
            for c in reversed(closes):
                if c < 0: streak += 1
                else: break
            other = [ (ts - a).total_seconds() / 60 for a, b, l in loss_sells if b != tok ]
            rows.append(dict(wid=wid, ts=ts, token=tok, pool=x.pool_address, usd=x.usd, px=x.px,
                n_prev_buys=len(prev_buys), trail_med=med, size_ratio=x.usd / med if med == med else np.nan,
                addon=int(addon), addon_rel=x.px / first_px[tok] if addon else np.nan,
                mins_since_loss_other=min(other) if other else np.nan,
                loss24_rel=sum(l for a, b, l in loss_sells) / med if med == med else np.nan,
                n_closes=len(closes), streak=streak, burst=len(recent), hour=ts.hour,
                r_v=exitV[tok] / x.px - 1 if tok in exitV else np.nan,
                **(dict(zip(('r', 'e15', 'vl15', 'e60', 'vl60'), lotR[tok][nbuy[tok]])) if tok in lotR else {'r': np.nan})))
            nbuy[tok] += 1
            if tok not in known and tok not in dirty:
                known.add(tok)
            if hold[tok] <= 0: first_px[tok] = x.px; ep_real[tok] = 0.0; peak[tok] = 0.0
            hold[tok] += x.units; cost[tok] += x.usd; peak[tok] = max(peak[tok], hold[tok])
            prev_buys.append(x.usd)
        else:
            if tok not in known: dirty.add(tok)
            elif hold[tok] > 0:
                q = min(x.units, hold[tok]); avg = cost[tok] / hold[tok]
                real = q * (x.px - avg)
                ep_real[tok] += real; cost[tok] -= q * avg; hold[tok] -= q
                if real < 0: loss_sells.append((ts, tok, -real))
                if hold[tok] <= 0.01 * peak[tok]:
                    closes.append(ep_real[tok]); hold[tok] = 0.0; cost[tok] = 0.0
        recent.append(ts)
    return rows, dict(wid=wid, n=len(t), status='used', tpd=tpd)


def main(sub):
    files = sorted(glob.glob(f'{D}/{sub}/*.json'))
    # anonymise: wallet id = index in sorted file list; the address map stays local in data/
    amap = {os.path.basename(fn)[:-5]: f'{sub}_{i:04d}' for i, fn in enumerate(files)}
    json.dump(amap, open(f'{D}/addrmap_{sub}.json', 'w'))
    rows, ws = [], []
    for fn in files:
        r, s = wallet_rows(amap[os.path.basename(fn)[:-5]], json.load(open(fn)))
        ws.append(s); rows += r or []
    B = pd.DataFrame(rows); W = pd.DataFrame(ws)
    B['r'] = B.r.clip(lower=-1); B['r_v'] = B.r_v.clip(lower=-1)
    B.to_pickle(f'{D}/buys_{sub}.pkl'); W.to_pickle(f'{D}/wallets_{sub}.pkl')
    print(W.status.value_counts().to_dict())
    print('buys', len(B), 'with outcome', int(B.r.notna().sum()), 'wallets with outcome lots', B[B.r.notna()].wid.nunique())


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'w')
