// Minimal fake of the Stripe REST API for local webhook integration tests (never used in production).
import http from 'node:http';
import { randomBytes } from 'node:crypto';

const store = new Map();
export const log = [];
const PREFIX = { customers: 'cus', ephemeral_keys: 'ephkey', payment_intents: 'pi', refunds: 're', transfers: 'tr', accounts: 'acct', account_links: 'acctlink', payouts: 'po', setup_intents: 'seti', payment_methods: 'pm', login_links: 'll' };
const rid = (p) => `${p}_test_${randomBytes(8).toString('hex')}`;

// a[b][c]=1&a[d][0]=x -> nested object
function parseForm(body) {
  const out = {};
  for (const [k, v] of new URLSearchParams(body)) {
    const parts = k.replace(/\]/g, '').split('[');
    let cur = out;
    parts.forEach((p, i) => {
      if (i === parts.length - 1) cur[p] = v;
      else cur = cur[p] ??= /^\d+$/.test(parts[i + 1]) ? [] : {};
    });
  }
  return out;
}
const num = (o) => { for (const k of ['amount', 'application_fee_amount']) if (o[k] != null) o[k] = Number(o[k]); return o; };

export function start(port = 12111) {
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      const seg = url.pathname.replace(/^\/v1\//, '').split('/');
      const params = num(req.method === 'GET' ? Object.fromEntries(url.searchParams) : parseForm(body));
      const [resource, id, action] = seg;
      let obj;
      if (req.method === 'GET' && id && store.has(id)) obj = store.get(id);
      else if (req.method === 'GET' && resource === 'balance') obj = { object: 'balance', available: [{ amount: 0, currency: 'usd' }], pending: [] };
      else if (req.method === 'GET' && !id) obj = { object: 'list', data: [], has_more: false };
      else if (req.method === 'GET' && resource === 'accounts') obj = { id, object: 'account', charges_enabled: true, payouts_enabled: true, details_submitted: true, requirements: { currently_due: [] } };
      else if (id && action === 'cancel') { obj = { ...(store.get(id) ?? { id }), status: 'canceled' }; store.set(id, obj); }
      else if (id && store.has(id)) { obj = { ...store.get(id), ...params }; store.set(id, obj); }
      else {
        const p = PREFIX[resource] ?? resource.slice(0, 4);
        const newId = rid(p);
        obj = { id: newId, object: resource.replace(/s$/, ''), created: Math.floor(Date.now() / 1000), livemode: false, metadata: {}, ...params };
        if (resource === 'payment_intents') Object.assign(obj, { client_secret: `${newId}_secret_test`, status: 'requires_payment_method', currency: params.currency ?? 'usd' });
        if (resource === 'ephemeral_keys') Object.assign(obj, { secret: `ek_test_${randomBytes(6).toString('hex')}`, expires: Math.floor(Date.now() / 1000) + 3600 });
        if (resource === 'refunds') Object.assign(obj, { status: 'pending' });
        if (resource === 'account_links') Object.assign(obj, { url: 'https://connect.stripe.test/onboarding', expires_at: Math.floor(Date.now() / 1000) + 300 });
        if (resource === 'login_links') Object.assign(obj, { url: 'https://connect.stripe.test/express' });
        store.set(newId, obj);
      }
      log.push({ method: req.method, path: url.pathname, account: req.headers['stripe-account'], params, response: obj });
      res.writeHead(200, { 'content-type': 'application/json', 'request-id': rid('req') });
      res.end(JSON.stringify(obj));
    });
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r(srv)));
}
