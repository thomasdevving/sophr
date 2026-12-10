// A fake Wallet Standard wallet + legacy provider, and a fake app that discovers wallets the standard way.
(() => {
  const log = (s) => { document.getElementById('log').textContent += s + '\n'; };
  const ADDR = 'FakeWa11etAddress1111111111111111111111111111';
  const bs58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const decode = (s) => { let n = 0n; for (const c of s) n = n * 58n + BigInt(bs58.indexOf(c)); const out = []; while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; } while (out.length < 32) out.unshift(0); return out.slice(-32); };
  // wire-format v0 transaction: 1 empty signature, prefix, header, static keys
  const tx = (keys) => new Uint8Array([1, ...new Array(64).fill(0), 0x80, 1, 0, 1, keys.length, ...keys.flatMap(decode), ...new Array(40).fill(0)]);
  const keysAddon = [ADDR, '11111111111111111111111111111111', window.__HELD_KEY, 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'];
  const keysFresh = [ADDR, '11111111111111111111111111111111', 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'];

  // --- wallet side (@wallet-standard/wallet registerWallet)
  class FakeWallet {
    #accounts = [{ address: ADDR, publicKey: new Uint8Array(32), chains: ['solana:mainnet'], features: [] }];
    get version() { return '1.0.0'; } get name() { return 'FakeWallet'; } get icon() { return 'data:image/svg+xml,<svg/>'; }
    get chains() { return ['solana:mainnet']; } get accounts() { return this.#accounts; }
    get features() {
      return {
        'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: this.#accounts }) },
        'solana:signAndSendTransaction': { version: '1.0.0', supportedTransactionVersions: ['legacy', 0], signAndSendTransaction: async (...inputs) => {
          // a page can set window.__walletPopup to draw the wallet's own approve dialog (site/try.html does)
          if (window.__walletPopup && !(await window.__walletPopup())) { const e = new Error('User rejected the request'); e.code = 4001; throw e; }
          return inputs.map(() => ({ signature: new Uint8Array(64).fill(7) }));
        } },
      };
    }
  }
  const wallet = new FakeWallet();
  const callback = ({ register }) => register(wallet);
  window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: callback }));
  window.addEventListener('wallet-standard:app-ready', ({ detail: api }) => callback(api));

  // --- legacy provider
  window.solana = { isPhantom: true, publicKey: { toBase58: () => ADDR }, signTransaction: async (t) => ({ signed: true, t }), on: () => {} };

  // --- app side (@wallet-standard/app getWallets)
  const wallets = [];
  const api = { register: (...ws) => { wallets.push(...ws); return () => {}; } };
  window.addEventListener('wallet-standard:register-wallet', ({ detail: cb }) => cb(api));
  window.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api }));
  log(`app discovered ${wallets.length} wallet(s): ${wallets.map((w) => w.name).join(', ')}`);

  async function wsBuy(keys, label) {
    const w = wallets.find((x) => x.name === 'FakeWallet');   // other wallets in the browser register too
    await w.features['standard:connect'].connect();
    try {
      const r = await w.features['solana:signAndSendTransaction'].signAndSendTransaction({ account: w.accounts[0], transaction: tx(keys), chain: 'solana:mainnet' });
      log(`${label}: SIGNED (${r.length} signature)`);
    } catch (e) { log(`${label}: REJECTED, ${e.message} (code ${e.code})`); }
  }
  document.getElementById('wsAddon').onclick = () => wsBuy(keysAddon, 'wallet-standard add-on');
  document.getElementById('wsFresh').onclick = () => wsBuy(keysFresh, 'wallet-standard fresh');
  document.getElementById('legacyAddon').onclick = async () => {
    await new Promise((r) => setTimeout(r, 300)); // give the legacy hook its poll tick
    const fake = { message: { staticAccountKeys: keysAddon.map((k) => ({ toBase58: () => k })) } };
    try { await window.solana.signTransaction(fake); log('legacy add-on: SIGNED'); } catch (e) { log(`legacy add-on: REJECTED, ${e.message}`); }
  };
})();
