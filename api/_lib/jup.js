/* Jupiter's unsigned swap from SOL to a token, for the Sophr Blink (api/action.js) and buying from the bot
 * (api/wallet.js). Sophr only asks Jupiter to build it; the wallet signs. The keyed host when JUPITER_API_KEY is set,
 * the free one otherwise. */
const SOL = 'So11111111111111111111111111111111111111112';
const JUP = process.env.JUPITER_API_KEY ? 'https://api.jup.ag/swap/v1' : 'https://lite-api.jup.ag/swap/v1';
const HEADERS = process.env.JUPITER_API_KEY ? { 'x-api-key': process.env.JUPITER_API_KEY } : {};
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** { tx: base64 unsigned v0 transaction } or { error } */
async function swap(account, mint, amount) {
  const q = new URLSearchParams({ inputMint: SOL, outputMint: mint, amount: String(Math.round(amount * 1e9)), slippageBps: '500', restrictIntermediateTokens: 'true', maxAccounts: '54' });
  const qr = await fetch(`${JUP}/quote?${q}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  const quote = await qr.json().catch(() => ({}));
  if (!qr.ok || !quote.outAmount) return { error: quote.error ? `Jupiter: ${clean(quote.error, 120)}` : 'Jupiter found no route for this token.' };
  const sr = await fetch(`${JUP}/swap`, { method: 'POST', headers: { ...HEADERS, 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ quoteResponse: quote, userPublicKey: account, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true, dynamicSlippage: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 1000000, priorityLevel: 'high' } } }) });
  const s = await sr.json().catch(() => ({}));
  if (!sr.ok || !s.swapTransaction) return { error: 'Jupiter could not build the swap. Try again in a moment.' };
  return { tx: s.swapTransaction };
}

module.exports = { swap, clean, SOL };
