// Kuch internet (aksar mobile data) "mongodb+srv" ka pata nahi dhoond pate: "queryTxt ETIMEOUT".
// Tab wahi sawal https ke zariye poochte hain (DNS over HTTPS) aur seedha pata bana lete hain.
const RESOLVERS = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'];

const isDnsError = (e) => /query(Srv|Txt|A|Aaaa)\b/i.test(`${e && e.message} ${e && e.syscall}`);

async function ask(name, type, fetchFn) {
  let last;
  for (const base of RESOLVERS) {
    try {
      const res = await fetchFn(`${base}?name=${encodeURIComponent(name)}&type=${type}`, { headers: { Accept: 'application/dns-json' }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      const code = { SRV: 33, TXT: 16 }[type];
      return (body.Answer || []).filter((a) => a.type === code).map((a) => String(a.data));
    } catch (e) { last = e; }
  }
  throw new Error(`The database address could not be looked up (${last.message}).`);
}

// mongodb+srv://USER:PASS@cluster.x.mongodb.net/db?a=b  →  mongodb://USER:PASS@host1:27017,host2:27017/db?...&tls=true
async function directUri(uri, fetchFn = fetch) {
  const m = /^mongodb\+srv:\/\/(?:([^@/]*)@)?([^/?]+)(?:\/([^?]*))?(?:\?(.*))?$/.exec(uri.trim());
  if (!m) throw new Error('MONGODB_URI does not look like a mongodb+srv address.');
  const [, login, host, db = '', query = ''] = m;
  const [srv, txt] = await Promise.all([ask(`_mongodb._tcp.${host}`, 'SRV', fetchFn), ask(host, 'TXT', fetchFn)]);
  const parent = host.toLowerCase().split('.').slice(1).join('.');
  const hosts = srv.map((d) => d.trim().split(/\s+/)).filter((p) => p.length === 4).map((p) => ({ name: p[3].replace(/\.$/, '').toLowerCase(), port: p[2] }))
    .filter((h) => h.name.endsWith('.' + parent));          // sirf isi cluster ke servers, kisi aur ka pata nahi
  if (!hosts.length) throw new Error('The database address was not found. Check the cluster name in MONGODB_URI.');
  const opts = new URLSearchParams({ tls: 'true' });
  for (const t of txt) for (const [k, v] of new URLSearchParams(t.replace(/"\s*"/g, '').replace(/"/g, ''))) if (['authSource', 'replicaSet'].includes(k)) opts.set(k, v);
  for (const [k, v] of new URLSearchParams(query)) opts.set(k, v);
  return { uri: `mongodb://${login ? login + '@' : ''}${hosts.map((h) => `${h.name}:${h.port}`).join(',')}/${db}?${opts}`, hosts };
}
module.exports = { directUri, isDnsError };
