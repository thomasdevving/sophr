// An in-memory stand-in for Upstash's REST API, for the tests: the commands Sophr uses, pipelines, and the three
// Lua scripts in api/_lib/kv.js (recognised by their first line, then done in JS the same way).
// usage: const kv = require('./fake-kv.js')(); then answer fetch() calls to https://kv.test with kv.answer(url, opt).
module.exports = function fakeKv() {
  const data = new Map(), sets = new Map(), exp = new Map();
  const alive = (k) => { if (exp.has(k) && exp.get(k) <= Date.now()) { data.delete(k); exp.delete(k); } return data.has(k); };
  const set = (k) => { if (!sets.has(k)) sets.set(k, new Set()); return sets.get(k); };
  function run(a) {
    const [c, k, ...rest] = a.map(String);
    switch (c.toUpperCase()) {
      case 'GET': return alive(k) ? data.get(k) : null;
      case 'EXISTS': return alive(k) ? 1 : 0;
      case 'SET': {
        const up = rest.map((x) => x.toUpperCase());
        if (up.includes('NX') && alive(k)) return null;
        data.set(k, rest[0]);
        const ex = up.indexOf('EX');
        if (ex >= 0) exp.set(k, Date.now() + Number(rest[ex + 1]) * 1000); else exp.delete(k);
        return 'OK';
      }
      case 'INCR': { const v = (alive(k) ? Number(data.get(k)) : 0) + 1; data.set(k, String(v)); return v; }
      case 'DEL': return data.delete(k) ? 1 : 0;
      case 'SADD': return set(k).add(rest[0]) && 1;
      case 'SREM': return set(k).delete(rest[0]) ? 1 : 0;
      case 'SMEMBERS': return [...set(k)];
      case 'SCARD': return set(k).size;
      case 'EVAL': return evalScript(a);
      default: throw new Error('fake kv: no ' + c);
    }
  }
  function evalScript(a) {
    const script = String(a[1]), n = Number(a[2]), keys = a.slice(3, 3 + n).map(String), argv = a.slice(3 + n).map(String);
    if (script.startsWith('-- sophr:setChat')) {
      if (!alive(keys[0]) && argv[1] !== '1') return 0;
      data.set(keys[0], argv[0]);
      if (argv[2] === '1') set(keys[1]).add(argv[3]); else set(keys[1]).delete(argv[3]);
      return 1;
    }
    if (script.startsWith('-- sophr:saveWatchState')) {
      if (!alive(keys[0])) return 0;
      const cur = JSON.parse(data.get(keys[0]));
      if (cur.watch !== true || cur.wallet !== argv[0]) return 0;
      data.set(keys[0], JSON.stringify({ ...cur, ...JSON.parse(argv[1]) }));
      return 1;
    }
    if (script.startsWith('-- sophr:forget')) { data.delete(keys[0]); set(keys[1]).delete(argv[0]); return 1; }
    throw new Error('fake kv: unknown script');
  }
  const answer = (url, opt) => {
    const body = JSON.parse(opt.body);
    const result = String(url).endsWith('/pipeline') ? body.map((a) => ({ result: run(a) })) : { result: run(body) };
    return { ok: true, status: 200, json: async () => result };
  };
  return { data, sets, run, answer };
};
