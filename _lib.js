'use strict';
const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);

const IS_PROD = !!process.env.VERCEL || process.env.NODE_ENV === 'production';
const env = (k, d = '') => (process.env[k] || d).trim();

/* ---------- storage: Upstash Redis over REST, in-memory only for local tests ---------- */
const mem = { kv: new Map(), sets: new Map(), exp: new Map() };
function redisCfg() {
  const url = env('UPSTASH_REDIS_REST_URL') || env('KV_REST_API_URL');
  const token = env('UPSTASH_REDIS_REST_TOKEN') || env('KV_REST_API_TOKEN');
  return url && token ? { url, token } : null;
}
async function cmd(args) {
  const cfg = redisCfg();
  if (!cfg) {
    if (IS_PROD) throw new HttpError(500, 'Storage is not configured.');
    return memCmd(args);
  }
  const r = await fetch(cfg.url, { method: 'POST', headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error('Storage error');
  return j.result;
}
function memCmd(a) {
  const [c, k, ...rest] = a; const now = Date.now();
  if (mem.exp.has(k) && mem.exp.get(k) < now) { mem.kv.delete(k); mem.sets.delete(k); mem.exp.delete(k); }
  switch (c.toUpperCase()) {
    case 'GET': return mem.kv.has(k) ? mem.kv.get(k) : null;
    case 'SET': mem.kv.set(k, rest[0]); return 'OK';
    case 'SETEX': mem.kv.set(k, rest[1]); mem.exp.set(k, now + Number(rest[0]) * 1000); return 'OK';
    case 'SETNX': if (mem.kv.has(k)) return 0; mem.kv.set(k, rest[0]); return 1;
    case 'INCR': { const v = Number(mem.kv.get(k) || 0) + 1; mem.kv.set(k, String(v)); return v; }
    case 'EXPIRE': mem.exp.set(k, now + Number(rest[0]) * 1000); return 1;
    case 'DEL': mem.kv.delete(k); mem.sets.delete(k); return 1;
    case 'SADD': { const s = mem.sets.get(k) || new Set(); s.add(rest[0]); mem.sets.set(k, s); return 1; }
    case 'SMEMBERS': return [...(mem.sets.get(k) || [])];
    case 'MGET': return a.slice(1).map(x => (mem.kv.has(x) ? mem.kv.get(x) : null));
    default: throw new Error('unsupported ' + c);
  }
}
const store = {
  get: k => cmd(['GET', k]), setex: (k, s, v) => cmd(['SETEX', k, String(s), v]), del: k => cmd(['DEL', k]), set: (k, v) => cmd(['SET', k, v]), setnx: (k, v) => cmd(['SETNX', k, v]),
  incr: k => cmd(['INCR', k]), expire: (k, s) => cmd(['EXPIRE', k, String(s)]),
  sadd: (k, v) => cmd(['SADD', k, v]), smembers: k => cmd(['SMEMBERS', k]),
  mget: ks => (ks.length ? cmd(['MGET', ...ks]) : Promise.resolve([])),
};

/* ---------- errors, request helpers ---------- */
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}
function handler(fn, { method = 'POST' } = {}) {
  return async (req, res) => {
    try {
      if (req.method !== method) { res.setHeader('Allow', method); throw new HttpError(405, 'Method not allowed.'); }
      if (method === 'POST') checkOrigin(req);
      req.body = method === 'POST' ? await readBody(req) : undefined;
      await fn(req, res);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      send(res, status, { error: status === 500 && !(e instanceof HttpError) ? 'Server error. Try again.' : e.message });
    }
  };
}
function checkOrigin(req) {
  const o = req.headers.origin; if (!o) return;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  let oh; try { oh = new URL(o).host; } catch (e) { throw new HttpError(403, 'Bad origin.'); }
  if (oh !== host) throw new HttpError(403, 'Bad origin.');
}
async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const ct = String(req.headers['content-type'] || '');
  if (!ct.includes('application/json')) throw new HttpError(415, 'Send JSON.');
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 20000) throw new HttpError(413, 'Request too large.'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { throw new HttpError(400, 'Bad JSON.'); }
}
const ipOf = req => String((req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')).split(',')[0].trim();

async function rateLimit(key, max, seconds, msg) {
  const n = await store.incr('rl:' + key);
  if (n === 1) await store.expire('rl:' + key, seconds);
  if (n > max) throw new HttpError(429, msg || 'Too many attempts. Wait and try again.');
}

/* ---------- passwords and sessions ---------- */
async function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return 's1$' + salt.toString('base64') + '$' + h.toString('base64');
}
async function verifyPw(pw, stored) {
  const [v, s, h] = String(stored || '').split('$');
  if (v !== 's1') return false;
  const calc = await scrypt(pw, Buffer.from(s, 'base64'), 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(h, 'base64');
  return want.length === calc.length && crypto.timingSafeEqual(calc, want);
}
function secret() {
  const s = env('SESSION_SECRET');
  if (s.length < 32) { if (IS_PROD) throw new HttpError(500, 'Server is not configured.'); return 'dev-only-secret-dev-only-secret-0000'; }
  return s;
}
const b64u = b => Buffer.from(b).toString('base64url');
function sign(payload) {
  const body = b64u(JSON.stringify(payload));
  return body + '.' + crypto.createHmac('sha256', secret()).update(body).digest('base64url');
}
function verifyToken(tok) {
  const [body, sig] = String(tok || '').split('.');
  if (!body || !sig) return null;
  const good = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return p; } catch (e) { return null; }
}
const SESSION_HOURS = 12;
function sessionCookie(user) {
  const tok = sign({ e: user.email, n: user.name, r: user.role, v: user.sv || 0, exp: Date.now() + SESSION_HOURS * 3600e3 });
  return `session=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_HOURS * 3600}${IS_PROD ? '; Secure' : ''}`;
}
const clearCookie = () => `session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${IS_PROD ? '; Secure' : ''}`;
function sessionOf(req) {
  const m = /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie || '');
  const p = m && verifyToken(m[1]);
  if (!p || !p.exp || p.exp < Date.now()) return null;
  return { email: p.e, name: p.n, role: p.r, v: p.v || 0 };
}
async function requireUser(req) {
  const s = sessionOf(req);
  if (!s) throw new HttpError(401, 'Please sign in.');
  if (s.role !== 'admin') {
    const raw = await store.get('user:' + s.email);
    const u = raw && JSON.parse(raw);
    if (!u || u.status !== 'approved' || (u.sv || 0) !== s.v) throw new HttpError(401, 'Please sign in.');
  }
  return s;
}
const approvalToken = email => crypto.createHmac('sha256', secret()).update('approve:' + email).digest('base64url');

/* ---------- members, Excel, email ---------- */
async function allUsers() {
  const emails = await store.smembers('users');
  const raws = await store.mget(emails.map(e => 'user:' + e));
  return raws.filter(Boolean).map(r => JSON.parse(r)).sort((a, b) => a.created.localeCompare(b.created));
}
const IST = iso => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }) + ' IST';
async function membersWorkbook(users) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook(); wb.creator = 'Meshome'; wb.created = new Date();
  const ws = wb.addWorksheet('Members', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: '#', key: 'n', width: 6 }, { header: 'Name', key: 'name', width: 26 }, { header: 'Email', key: 'email', width: 34 },
    { header: 'Organisation', key: 'org', width: 30 }, { header: 'Role', key: 'role', width: 22 }, { header: 'Country', key: 'country', width: 18 },
    { header: 'Purpose', key: 'purpose', width: 50 }, { header: 'Signed up', key: 'created', width: 26 }, { header: 'Status', key: 'status', width: 12 },
    { header: 'Last sign-in', key: 'last', width: 26 }, { header: 'Sign-ins', key: 'logins', width: 10 }, { header: 'Sign-up IP', key: 'ip', width: 18 },
  ];
  users.forEach((u, i) => ws.addRow({ n: i + 1, name: u.name, email: u.email, org: u.org, role: u.role, country: u.country, purpose: u.purpose, created: IST(u.created), status: u.status, last: u.last ? IST(u.last) : '', logins: u.logins || 0, ip: u.ip || '' }));
  const h = ws.getRow(1); h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00806B' } };
  ws.autoFilter = { from: 'A1', to: 'L1' };
  ws.eachRow((r, i) => { if (i > 1) r.alignment = { vertical: 'top', wrapText: true }; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
// Resend can only email the account owner until a domain is verified. Mail to members is on only when RESEND_FROM uses your own domain.
const mailToMembers = () => !!env('RESEND_FROM') && !/resend\.dev/i.test(env('RESEND_FROM'));
async function sendMail({ subject, html, attachments, to: toOverride }) {
  const key = env('RESEND_API_KEY'), to = toOverride || env('OWNER_EMAIL', 'uttkarshanshuman@gmail.com');
  if (!key) { console.warn('[mail] RESEND_API_KEY not set. Would send:', subject); mem.lastMail = { to, subject, html }; return { sent: false }; }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env('RESEND_FROM', 'Meshome <onboarding@resend.dev>'), to: [to], subject, html, attachments: (attachments || []).map(a => ({ filename: a.filename, content: a.content.toString('base64') })) }),
  });
  if (!r.ok) { console.error('[mail] failed', r.status, await r.text()); return { sent: false }; }
  return { sent: true };
}
/* ---------- owner two-step code (TOTP, RFC 6238) ---------- */
function b32(s) { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '', out = []; for (const c of s.toUpperCase().replace(/[^A-Z2-7]/g, '')) bits += A.indexOf(c).toString(2).padStart(5, '0'); for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); }
function totpAt(secretB32, t) {
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = crypto.createHmac('sha1', b32(secretB32)).update(ctr).digest(); const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
function totpOk(secretB32, code) {
  const c = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(c)) return false;
  return [-1, 0, 1].some(d => { const a = Buffer.from(totpAt(secretB32, Date.now() + d * 30000)), b = Buffer.from(c); return crypto.timingSafeEqual(a, b); });
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

module.exports = { env, IS_PROD, store, HttpError, send, handler, ipOf, rateLimit, hashPw, verifyPw, sign, verifyToken, sessionCookie, clearCookie, sessionOf, requireUser, approvalToken, allUsers, membersWorkbook, sendMail, mailToMembers, totpAt, totpOk, esc, clean, mem };
