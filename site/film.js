/* Sophr explainer: a 30-second motion graphic of the extension flow.
 * Every frame is a pure function of time (render(t)), so the same code plays on the landing page, scrubs from the
 * chapter rail, and renders frame by frame to video (site/film.html?export, store/film.js).
 * Illustration: the wallet, prices and trades are examples. The research figure (−83% for add-ons above 2×) is
 * the holdout median from extension/ui/stats.js.
 */
(() => {
  const DUR = 30;
  const CHAPTERS = [
    { t: 0, end: 3.6, label: 'Connect', h: 'Connect your wallet', s: 'Sophr picks up your public address. No keys, no account.' },
    { t: 3.6, end: 9, label: 'History', h: 'It reads your history', s: 'Your last 90 days of trades, from CoinGecko. It learns your habits: your size, your pace, your first entries.' },
    { t: 9, end: 11.2, label: 'Swap', h: 'You hit Swap', s: 'More BONKE. It is up 140% since your first buy.' },
    { t: 11.2, end: 15.2, label: 'Check', h: 'Checked before your wallet opens', s: 'Sophr reads which token the buy touches and holds the wallet popup back.' },
    { t: 15.2, end: 20.6, label: 'Decide', h: 'You decide', s: 'Cancel is the default. Buying anyway takes a reason.' },
    { t: 20.6, end: 26, label: 'Score', h: 'Then it keeps score', s: 'A day later the log shows what that buy would have done.' },
  ];
  const OUTRO = 26;

  // ---------- markup
  const LOGO = '<svg viewBox="0 0 60 76" aria-hidden="true"><g fill="currentColor"><path d="M0 27 Q0 25 1.85 24.23 L60 0 L60 13 L0 38 Z"/><path d="M0 50.5 L60 25.5 L60 36.5 Q60 38.5 58.15 39.27 L0 63.5 Z"/><path d="M17.5 68.7 L45.5 57 L45.5 67 L30.5 76 Z"/></g></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const CURSOR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l14 8.2-6.1 1.4L10 19z" fill="#f4f7f4" stroke="#050807" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  const CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path class="hand" d="M12 12V6.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 12l3.4 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path class="pl" d="M5 3.2v9.6l7.8-4.8z" fill="currentColor"/><g class="pa" fill="currentColor"><rect x="4" y="3" width="2.8" height="10" rx="1"/><rect x="9.2" y="3" width="2.8" height="10" rx="1"/></g></svg>';

  // chart: an example price path, first entry at index 8, the card at index 44 (2.4x), 24 h later at 59 (-41%)
  const N = 60, I0 = 8, IC = 44;
  const price = (i) => {
    if (i <= I0) return 1.02 + 0.05 * Math.sin(i * 1.7);
    if (i <= IC) { const p = (i - I0) / (IC - I0); return 1 + 1.4 * Math.pow(p, 1.35) + 0.09 * Math.sin(i * 1.9) * (1 - p * 0.4) + 0.05 * Math.sin(i * 4.3); }
    const q = (i - IC) / (N - 1 - IC); return 2.4 * (1 - 0.41 * Math.pow(q, 0.8)) + 0.06 * Math.sin(i * 3.1) * (1 - q);
  };
  const X = (i) => 20 + (i / (N - 1)) * 600, Y = (v) => 196 - ((v - 0.8) / 1.8) * 176;
  const pts = Array.from({ length: N }, (_, i) => [X(i), Y(i === IC ? 2.4 : i === N - 1 ? 2.4 * 0.59 : price(i))]);
  const path = (a, b) => pts.slice(a, b + 1).map((p, k) => (k ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');

  const html = `
<div class="film"><div class="fStage" aria-hidden="true">
  <div class="fBg"><i class="fGlow"></i><i class="fGlow b"></i></div>
  <span class="fTag">Illustration</span>
  <div class="fCaps">${CHAPTERS.map((c, i) => `<div class="fCap" data-i="${i}"><b class="fCh">${c.label}</b><h3>${c.h}</h3><p>${c.s}</p></div>`).join('')}</div>

  <div class="fWin">
    <div class="fBar"><i></i><i></i><i></i><span class="fUrl">Any Solana dApp</span>
      <span class="fWallet"><i class="dot"></i>7xKX…a91F</span>
      <span class="fExt"><span class="fExtIcon">${LOGO}</span><i class="fExtPing"></i></span>
    </div>
    <div class="fBody">
      <div class="fSwap">
        <div class="fSwapHead">Swap</div>
        <div class="fField"><span>You pay</span><b>0.5 <em>SOL</em></b></div>
        <div class="fField"><span>You receive</span><b>4.21M <em>BONKE</em></b></div>
        <div class="fSwapBtn">Swap</div>
      </div>

      <div class="fHist">
        <div class="fHistHead"><b>Your trades</b><span>last 90 days</span></div>
        <ol class="fRows">
          <li class="hl"><span class="k buy">Buy</span><b>BONKE</b><span class="v">$48</span><span class="d">12 Nov</span><span class="fFirst">First entry</span></li>
          <li><span class="k">Sell</span><b>WIF</b><span class="v neg">−$21</span><span class="d">14 Nov</span></li>
          <li><span class="k buy">Buy</span><b>POPCAT</b><span class="v">$52</span><span class="d">18 Nov</span></li>
          <li><span class="k">Sell</span><b>POPCAT</b><span class="v g">+$12</span><span class="d">21 Nov</span></li>
          <li><span class="k buy">Buy</span><b>MEW</b><span class="v">$40</span><span class="d">29 Nov</span></li>
        </ol>
        <span class="fSrc">Data provided by CoinGecko</span>
      </div>

      <div class="fChart">
        <span class="fChartHead"><b>BONKE</b><span class="fClock">${CLOCK}<em>24 h later</em></span></span>
        <svg viewBox="0 0 640 220">
          <line class="fEntry" x1="20" x2="620" y1="${Y(1).toFixed(1)}" y2="${Y(1).toFixed(1)}"/>
          <path class="fPre" d="${path(0, IC)}" pathLength="1"/>
          <path class="fPost" d="${path(IC, N - 1)}" pathLength="1"/>
          <circle class="fDotE" cx="${pts[I0][0]}" cy="${pts[I0][1]}" r="5"/>
          <circle class="fDotC" cx="${pts[IC][0]}" cy="${pts[IC][1]}" r="6"/>
          <circle class="fDotL" cx="${pts[N - 1][0]}" cy="${pts[N - 1][1]}" r="6"/>
        </svg>
        <span class="fLbl fLblE" style="left:${pts[I0][0] - 8}px;top:${Y(1) + 34}px">First entry</span>
        <span class="fLbl fLblC" style="left:${pts[IC][0] - 70}px;top:${pts[IC][1] - 2}px"><b>+140%</b></span>
        <span class="fLbl fLblX" style="left:${pts[IC][0] - 46}px;top:${pts[IC][1] - 2}px">You cancelled here</span>
        <span class="fLbl fLblL" style="left:${pts[N - 1][0] - 86}px;top:${pts[N - 1][1] + 32}px"><b>−41%</b> in 24 h</span>
      </div>

      <div class="fTx">
        <div class="fTxHead">Transaction<span>4 accounts</span></div>
        <ol>
          <li><code>JUP6…aV4</code><span>router</span></li>
          <li><code>So11…112</code><span>SOL</span></li>
          <li class="hit"><code>DezX…B263</code><span>BONKE</span><i class="fHit">${CHECK}You hold this</i></li>
          <li><code>Toke…Q5DA</code><span>token program</span></li>
        </ol>
        <i class="fScan"></i>
      </div>

      <div class="fGauge">
        <div class="fGaugeHead"><span>Price vs your first buy</span><b class="fGaugeX num">1.0×</b></div>
        <div class="fTrack"><span></span><span></span><span></span><span></span><i class="fMark"></i></div>
        <div class="fTicks"><span style="left:6.7%">1.1×</span><span style="left:33.3%">1.5×</span><span style="left:66.7%">2×</span></div>
      </div>

      <div class="fPop">
        <div class="fPopHead"><i></i>Wallet</div>
        <b>Approve transaction</b>
        <span class="fPopRow">Swap 0.5 SOL</span>
        <div class="fPopBtns"><span>Reject</span><span class="ok">Approve</span></div>
        <div class="fHold"><i class="fHoldSpin"></i>Waiting for Sophr</div>
      </div>

      <div class="fCard">
        <div class="fCardIn">
          <div class="fCardTop"><span class="fCardBrand">${LOGO}Sophr</span><span class="fRed"><i></i>Far above entry</span></div>
          <div class="fBig"><b class="num">+140%</b><span>vs your first buy</span></div>
          <h4>You already hold BONKE</h4>
          <p>Adding now buys it at a worse price.</p>
          <div class="fRowsC">
            <div><span>Typical add-on above 2×</span><b class="neg num">−83%</b></div>
            <div><span>Your add-ons</span><b class="num">12/21 lost</b></div>
          </div>
          <div class="fBtns"><span class="fCancel">Cancel buy</span><span class="fAnyway">Buy anyway</span></div>
          <span class="fCardFoot">Read-only · Data provided by CoinGecko</span>
        </div>
        <div class="fDone"><span class="fDoneIcon">${CHECK}</span><b>Buy cancelled</b><span>Nothing was signed. Your wallet never opened.</span></div>
      </div>

      <div class="fLog">
        <div class="fLogHead">${LOGO}<b>Sophr log</b></div>
        <div class="fLogRow">
          <span class="when">5 Dec, 16:19</span>
          <span class="what"><b>BONKE <em>+140% vs first buy</em></b><i>Adding to a winner</i></span>
          <span class="fDec">Cancelled</span>
          <span class="out">24 h later <b class="neg">−41%</b><br><span>≈ −$19.68 at your usual size</span></span>
        </div>
      </div>

      <div class="fCursor">${CURSOR}<i class="fRipple"></i></div>
    </div>
  </div>

  <div class="fOutro">
    <span class="fOutroMark">${LOGO}</span>
    <h3>Your worst habits,<br>caught before the trade.</h3>
    <p>Read-only. Never signs. Fails open.</p>
    <span class="fOutroUrl">sophr.vercel.app</span>
  </div>

  <div class="fRail">${CHAPTERS.map((c, i) => `<button type="button" class="fStep" data-i="${i}" tabindex="-1"><span>${c.label}</span><i><b></b></i></button>`).join('')}</div>
</div></div>
<div class="fUi">
  <button type="button" class="fPlay" aria-label="Pause">${PLAY}</button>
  <div class="fSteps" role="group" aria-label="Chapters">${CHAPTERS.map((c, i) => `<button type="button" data-i="${i}" aria-label="${c.label}: ${c.h}"><i><b></b></i><span>${c.label}</span></button>`).join('')}</div>
  <button type="button" class="fNext" aria-label="Skip to the next part">Next<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
</div>
<div class="fMobile" aria-hidden="true"><b class="fMCh"></b><h3 class="fMH"></h3><p class="fMS"></p></div>
<p class="fSr">${CHAPTERS.map((c) => `${c.h}. ${c.s}`).join(' ')} Read-only. Never signs. Fails open.</p>`;

  // ---------- tiny timeline engine
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ease = {
    out: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
    io: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    lin: (t) => t,
    back: (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2),
  };
  const seg = (t, a, b, e = 'out') => ease[e](clamp((t - a) / (b - a)));
  const lerp = (a, b, p) => a + (b - a) * p;
  const BASE = { o: 1, x: 0, y: 0, s: 1, b: 0, r: 0 };

  /** keys: [[time, props, ease]] -> props at t (each prop holds its last value until changed) */
  function at(keys, t) {
    let prev = { ...BASE, ...keys[0][1] };
    if (t <= keys[0][0]) return prev;
    for (let k = 1; k < keys.length; k++) {
      const [t1, p1, e = 'out', d = 0.6] = keys[k];
      const next = { ...prev, ...p1 };
      const t0 = Math.max(keys[k - 1][0], t1 - d);
      if (t < t1 - d) return prev;
      if (t < t1) { const p = ease[e](clamp((t - t0) / (t1 - t0))); const v = {}; for (const key in next) v[key] = lerp(prev[key], next[key], p); return v; }
      prev = next;
    }
    return prev;
  }
  function put(el, v) {
    if (!el) return;
    el.style.opacity = v.o.toFixed(3);
    el.style.transform = `translate3d(${v.x.toFixed(2)}px,${v.y.toFixed(2)}px,0) scale(${v.s.toFixed(4)}) rotate(${v.r.toFixed(2)}deg)`;
    el.style.filter = v.b > 0.05 ? `blur(${v.b.toFixed(2)}px)` : 'none';
    el.style.visibility = v.o < 0.004 ? 'hidden' : 'visible';
  }

  function mount(root, opts = {}) {
    root.classList.add('filmWrap'); root.innerHTML = html;
    const $ = (s) => root.querySelector(s), $$ = (s) => [...root.querySelectorAll(s)];
    const st = $('.fStage');
    const caps = $$('.fCap'), rows = $$('.fRows li');
    const E = {
      win: $('.fWin'), wallet: $('.fWallet'), ext: $('.fExt'), ping: $('.fExtPing'), swap: $('.fSwap'), swapBtn: $('.fSwapBtn'),
      hist: $('.fHist'), first: $('.fFirst'), chart: $('.fChart'), pre: $('.fPre'), post: $('.fPost'), entry: $('.fEntry'),
      dotE: $('.fDotE'), dotC: $('.fDotC'), dotL: $('.fDotL'), lblE: $('.fLblE'), lblC: $('.fLblC'), lblX: $('.fLblX'), lblL: $('.fLblL'),
      clock: $('.fClock'), hand: $('.fClock .hand'), tx: $('.fTx'), hit: $('.fTx li.hit'), hitTag: $('.fHit'), scan: $('.fScan'),
      gauge: $('.fGauge'), mark: $('.fMark'), gx: $('.fGaugeX'), pop: $('.fPop'), hold: $('.fHold'),
      card: $('.fCard'), cardIn: $('.fCardIn'), done: $('.fDone'), doneIcon: $('.fDoneIcon path'), cancel: $('.fCancel'),
      log: $('.fLog'), logRow: $('.fLogRow'), cursor: $('.fCursor'), ripple: $('.fRipple'), outro: $('.fOutro'),
      outroMark: $('.fOutroMark'), outroH: $('.fOutro h3'), outroP: $('.fOutro p'), outroU: $('.fOutroUrl'), glow: $('.fGlow'),
      steps: $$('.fRail .fStep'), uiSteps: $$('.fSteps button'), mob: { ch: $('.fMCh'), h: $('.fMH'), s: $('.fMS'), el: $('.fMobile') },
    };

    // tracks: [time, props, ease, duration]
    const T = new Map();
    const track = (el, keys) => T.set(el, keys);
    track(E.win, [[0, { o: 0, y: 26, s: 0.965, b: 12 }], [0.9, { o: 1, y: 0, s: 1, b: 0 }, 'out', 0.9], [OUTRO + 1, { o: 0, s: 0.93, b: 14, y: 10 }, 'io', 0.9]]);
    track(E.swap, [[0, { o: 0, y: 18 }], [1.0, { o: 1, y: 0 }, 'out', 0.7], [4.1, { o: 0, s: 0.96, b: 8 }, 'out', 0.5], [9.5, { o: 1, s: 1, b: 0 }, 'out', 0.6], [11.7, { o: 0, s: 0.96, b: 8, y: -6 }, 'out', 0.5]]);
    track(E.wallet, [[0, { o: 0, x: 14, s: 0.9 }], [1.9, { o: 1, x: 0, s: 1 }, 'back', 0.5]]);
    track(E.ext, [[0, { s: 1 }], [2.5, { s: 1.22 }, 'out', 0.25], [2.85, { s: 1 }, 'out', 0.35]]);
    track(E.hist, [[0, { o: 0, x: -24, b: 10 }], [4.3, { o: 1, x: 0, b: 0 }, 'out', 0.7], [9.2, { o: 0, x: -20, b: 8 }, 'out', 0.5]]);
    rows.forEach((r, i) => track(r, [[0, { o: 0, x: -16, b: 6 }], [4.6 + i * 0.32, { o: 1, x: 0, b: 0 }, 'out', 0.55]]));
    track(E.first, [[0, { o: 0, s: 0.7 }], [6.6, { o: 1, s: 1 }, 'back', 0.45]]);
    // chart: small in History, big in Score
    track(E.chart, [[0, { o: 0, x: 352, y: 92, s: 0.52, b: 8 }], [5.0, { o: 1, b: 0 }, 'out', 0.6], [9.2, { o: 0, b: 8, y: 80 }, 'out', 0.5], [21.0, { o: 0, x: 40, y: 56, s: 1, b: 10 }, 'lin', 0.01], [21.6, { o: 1, b: 0 }, 'out', 0.6], [OUTRO, { o: 1 }]]);
    track(E.lblE, [[0, { o: 0, y: 6 }], [6.9, { o: 1, y: 0 }, 'out', 0.4], [20.9, { o: 0 }, 'lin', 0.01], [21.8, { o: 1 }, 'out', 0.4]]);
    track(E.lblC, [[0, { o: 0, y: 8, s: 0.8 }], [8.4, { o: 1, y: 0, s: 1 }, 'back', 0.45], [20.9, { o: 0 }, 'lin', 0.01]]);
    track(E.lblX, [[0, { o: 0, y: 8 }], [22.2, { o: 1, y: 0 }, 'out', 0.45]]);
    track(E.lblL, [[0, { o: 0, y: 8 }], [23.7, { o: 1, y: 0 }, 'back', 0.45]]);
    track(E.clock, [[0, { o: 0, x: -10 }], [21.8, { o: 1, x: 0 }, 'out', 0.5]]);
    // check scene
    track(E.tx, [[0, { o: 0, y: 22, b: 10 }], [11.9, { o: 1, y: 0, b: 0 }, 'out', 0.6], [15.4, { o: 0, x: -30, b: 10 }, 'out', 0.5]]);
    track(E.hitTag, [[0, { o: 0, x: -8 }], [13.1, { o: 1, x: 0 }, 'back', 0.4]]);
    track(E.gauge, [[0, { o: 0, y: 22, b: 10 }], [12.6, { o: 1, y: 0, b: 0 }, 'out', 0.6], [15.4, { o: 0, x: -30, b: 10 }, 'out', 0.5]]);
    track(E.pop, [[0, { o: 0, y: 300 }], [11.8, { o: 1, y: 90 }, 'out', 0.7], [12.5, { y: 150, b: 3 }, 'io', 0.6], [18.9, { o: 0, y: 330, b: 6 }, 'out', 0.6]]);
    track(E.hold, [[0, { o: 0 }], [12.6, { o: 1 }, 'out', 0.4]]);
    track(E.card, [[0, { o: 0, y: 30, s: 0.92, b: 14 }], [15.9, { o: 1, y: 0, s: 1, b: 0 }, 'out', 0.75], [21.0, { o: 0, s: 0.95, b: 10, y: -10 }, 'out', 0.5]]);
    track(E.cardIn, [[0, { o: 1 }], [18.75, { o: 0, b: 6, s: 0.98 }, 'out', 0.35]]);
    track(E.done, [[0, { o: 0, s: 0.9, b: 8 }], [19.2, { o: 1, s: 1, b: 0 }, 'back', 0.5]]);
    track(E.log, [[0, { o: 0, y: 40, b: 10 }], [23.2, { o: 1, y: 0, b: 0 }, 'out', 0.7]]);
    track(E.logRow, [[0, { o: 0, x: 30 }], [23.6, { o: 1, x: 0 }, 'out', 0.6]]);
    // cursor: rests, then Swap (click 10.3), then Cancel (click 18.3)
    track(E.cursor, [[0, { o: 0, x: 560, y: 470 }], [8.9, { o: 1 }, 'out', 0.4], [10.1, { x: 350, y: 342 }, 'io', 1.0], [10.3, { s: 0.86 }, 'out', 0.12], [10.5, { s: 1 }, 'out', 0.2], [11.4, { o: 0, x: 372, y: 380 }, 'out', 0.5],
      [16.8, { o: 1, x: 520, y: 470 }, 'out', 0.4], [18.1, { x: 276, y: 341 }, 'io', 1.1], [18.3, { s: 0.86 }, 'out', 0.12], [18.5, { s: 1 }, 'out', 0.2], [19.6, { o: 0 }, 'out', 0.5]]);
    // outro
    track(E.outro, [[0, { o: 0 }], [OUTRO + 0.9, { o: 1 }, 'out', 0.5]]);
    track(E.outroMark, [[0, { o: 0, s: 0.6, r: -12, b: 10 }], [OUTRO + 1.5, { o: 1, s: 1, r: 0, b: 0 }, 'back', 0.8]]);
    track(E.outroH, [[0, { o: 0, y: 22, b: 10 }], [OUTRO + 1.9, { o: 1, y: 0, b: 0 }, 'out', 0.8]]);
    track(E.outroP, [[0, { o: 0, y: 14 }], [OUTRO + 2.3, { o: 1, y: 0 }, 'out', 0.7]]);
    track(E.outroU, [[0, { o: 0, y: 10 }], [OUTRO + 2.6, { o: 1, y: 0 }, 'out', 0.7]]);
    caps.forEach((c, i) => {
      const ch = CHAPTERS[i];
      track(c, [[0, { o: 0, y: 22, b: 12 }], [ch.t + 0.7, { o: 1, y: 0, b: 0 }, 'out', 0.7], [ch.end, { o: 0, y: -14, b: 8 }, 'out', 0.4]]);
    });

    function render(t) {
      for (const [el, keys] of T) put(el, at(keys, t));
      // glow drifts with the story
      E.glow.style.transform = `translate3d(${(Math.sin(t * 0.35) * 60).toFixed(1)}px, ${(Math.cos(t * 0.27) * 40).toFixed(1)}px, 0)`;
      // chart drawing
      E.pre.style.strokeDashoffset = (1 - seg(t, 5.2, 8.4, 'io')).toFixed(4);
      E.post.style.strokeDashoffset = (1 - seg(t, 22.0, 23.7, 'io')).toFixed(4);
      E.entry.style.strokeDashoffset = (1 - seg(t, 5.6, 6.8, 'out')) * 600 + '';
      E.dotE.style.opacity = seg(t, 6.4, 6.8).toFixed(3);
      E.dotC.style.opacity = seg(t, 8.2, 8.5).toFixed(3);
      E.dotL.style.opacity = seg(t, 23.5, 23.8).toFixed(3);
      E.hand.style.transform = `rotate(${(seg(t, 21.8, 23.7, 'io') * 720).toFixed(1)}deg)`;
      // extension ping when it finds the wallet
      const pg = seg(t, 2.4, 3.4, 'out');
      E.ping.style.opacity = (pg > 0 && pg < 1 ? 1 - pg : 0).toFixed(3);
      E.ping.style.transform = `scale(${(1 + pg * 2.4).toFixed(3)})`;
      // swap button press
      const press = seg(t, 10.25, 10.4) - seg(t, 10.4, 10.7);
      E.swapBtn.style.transform = `scale(${(1 - press * 0.05).toFixed(4)})`;
      E.swapBtn.classList.toggle('on', t > 10.3 && t < 11.6);
      // scan across the transaction, then the hit
      const sc = seg(t, 12.2, 13.2, 'io');
      E.scan.style.transform = `translateX(${(sc * 330).toFixed(1)}px)`;
      E.scan.style.opacity = (sc > 0 && sc < 1 ? 1 : 0) + '';
      E.hit.classList.toggle('on', t > 12.9);
      // gauge: 1.0x -> 2.4x
      const gp = seg(t, 13.3, 14.6, 'io'), gxv = 1 + 1.4 * gp;
      E.mark.style.left = (clamp((gxv - 1) / 1.5) * 100).toFixed(2) + '%';
      E.gx.textContent = gxv.toFixed(1) + '×';
      E.gx.classList.toggle('red', gxv > 2);
      // cancel press + ripple
      const cp = seg(t, 18.25, 18.4) - seg(t, 18.4, 18.7);
      E.cancel.style.transform = `scale(${(1 - cp * 0.05).toFixed(4)})`;
      E.doneIcon.style.strokeDashoffset = (1 - seg(t, 19.3, 19.8)).toFixed(3);
      const rp = Math.max(seg(t, 10.3, 10.9) * (t < 11 ? 1 : 0), seg(t, 18.3, 18.9) * (t > 18 ? 1 : 0));
      E.ripple.style.opacity = (rp > 0 && rp < 1 ? 1 - rp : 0).toFixed(3);
      E.ripple.style.transform = `translate(-50%,-50%) scale(${(0.3 + rp * 1.6).toFixed(3)})`;
      // rail
      let cur = CHAPTERS.length - 1;
      CHAPTERS.forEach((c, i) => {
        const p = clamp((t - c.t) / (c.end - c.t));
        if (t >= c.t && t < c.end) cur = i;
        for (const s of [E.steps[i], E.uiSteps[i]]) {
          s.classList.toggle('on', t >= c.t && t < c.end);
          s.classList.toggle('done', t >= c.end);
          s.querySelector('b').style.transform = `scaleX(${p.toFixed(4)})`;
        }
      });
      // caption mirror for narrow screens
      const c = t >= OUTRO ? null : CHAPTERS[cur];
      const key = c ? c.label : 'outro';
      if (E.mob.el.dataset.k !== key) {
        E.mob.el.dataset.k = key;
        E.mob.ch.textContent = c ? c.label : 'Sophr';
        E.mob.h.textContent = c ? c.h : 'Your worst habits, caught before the trade.';
        E.mob.s.textContent = c ? c.s : 'Read-only. Never signs. Fails open.';
        E.mob.el.classList.remove('swap'); void E.mob.el.offsetWidth; E.mob.el.classList.add('swap');
      }
    }

    // ---------- fit the 1280x720 stage to the container
    function fit() {
      const w = root.clientWidth, narrow = w < 760 && !opts.export;
      root.classList.toggle('narrow', narrow);
      if (narrow) { const s = w / 740; st.style.transform = `translate(${(-486 * s).toFixed(1)}px, ${(-46 * s).toFixed(1)}px) scale(${s.toFixed(4)})`; root.style.setProperty('--fh', (580 * s).toFixed(1) + 'px'); }
      else { const s = w / 1280; st.style.transform = `scale(${s.toFixed(4)})`; root.style.setProperty('--fh', (720 * s).toFixed(1) + 'px'); }
    }
    fit();
    if (window.ResizeObserver) new ResizeObserver(fit).observe(root);

    // ---------- playback
    const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let t = reduced ? CHAPTERS[0].end - 0.05 : 0, playing = false, visible = false, last = 0, raf = 0, wantPlay = !reduced;
    const playBtn = root.querySelector('.fPlay');
    const setBtn = () => { playBtn.classList.toggle('paused', !playing); playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play'); };
    function frame(now) {
      if (!playing) return;
      t += Math.min(0.1, (now - last) / 1000); last = now;
      if (t >= DUR) t = 0;
      render(t);
      raf = requestAnimationFrame(frame);
    }
    function play() { if (playing) return; playing = true; last = performance.now(); setBtn(); raf = requestAnimationFrame(frame); }
    function pause() { playing = false; cancelAnimationFrame(raf); setBtn(); }
    const sync = () => (wantPlay && visible && !document.hidden ? play() : pause());
    playBtn.addEventListener('click', () => { wantPlay = !playing; sync(); });
    const seekTo = (i) => { t = reduced && !wantPlay ? CHAPTERS[i].end - 0.05 : CHAPTERS[i].t + 0.01; render(t); };
    // a jump dims the frame, moves, and lets the new part's own entrances bring it back in
    let jumpT = 0;
    const jump = (i) => {
      if (reduced) return seekTo(i);
      clearTimeout(jumpT); st.classList.add('jump');
      jumpT = setTimeout(() => { seekTo(i); st.classList.remove('jump'); }, 220);
    };
    const current = () => { let k = -1; CHAPTERS.forEach((c, i) => { if (t >= c.t) k = i; }); return k; };
    for (const b of [...E.uiSteps, ...E.steps]) b.addEventListener('click', () => jump(+b.dataset.i));
    root.querySelector('.fNext').addEventListener('click', () => { const k = current(); jump(k + 1 < CHAPTERS.length && t < OUTRO ? k + 1 : 0); });
    render(t); setBtn();
    if (opts.export) { window.__seek = (x) => render(x); window.__dur = DUR; return; }
    if (window.IntersectionObserver) new IntersectionObserver((es) => { visible = es[0].isIntersecting; sync(); }, { threshold: 0.35 }).observe(root);
    else { visible = true; sync(); }
    document.addEventListener('visibilitychange', sync);
  }

  window.SophrFilm = { mount, DUR };
  for (const el of document.querySelectorAll('[data-film]')) mount(el, { export: el.hasAttribute('data-export') });
})();
