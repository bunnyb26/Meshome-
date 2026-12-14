'use strict';
// Local end-to-end test of the API using the in-memory store. Run: node test/run.js
process.env.ADMIN_ID = 'kingarthur'; process.env.ADMIN_PASSWORD = '*123'; process.env.SESSION_SECRET = 'x'.repeat(40);
process.env.OWNER_EMAIL = 'owner@example.com'; process.env.BASE_URL = 'http://localhost:3999'; process.env.AUTO_APPROVE = 'true'; process.env.ADMIN_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';
const http = require('http'); const fs = require('fs'); const path = require('path');
const routes = {}; for (const f of fs.readdirSync(path.join(__dirname, '..', 'api'))) if (!f.startsWith('_')) routes['/api/' + f.replace('.js', '')] = require('../api/' + f);
const srv = http.createServer((req, res) => { const p = req.url.split('?')[0]; (routes[p] || ((q, r) => { r.statusCode = 404; r.end('no'); }))(req, res); });
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
async function call(method, p, body, cookie) {
  const r = await fetch('http://localhost:3999' + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const ct = r.headers.get('content-type') || ''; const txt = ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer());
  return { status: r.status, body: txt, cookie: (r.headers.get('set-cookie') || '').split(';')[0], headers: r.headers };
}
const good = { name: 'Asha Rao', email: 'Asha@Example.org', org: 'IISc', country: 'India', role: 'PhD scholar', purpose: 'AMR research', password: 'correct horse battery', agree: true };
srv.listen(3999, async () => {
  try {
    let r = await call('GET', '/api/data'); ok(r.status === 401, 'data blocked without session');
    r = await call('POST', '/api/signup', { ...good, password: 'short' }); ok(r.status === 400, 'weak password rejected');
    r = await call('POST', '/api/signup', { ...good, agree: false }); ok(r.status === 400, 'must accept notice');
    r = await call('POST', '/api/signup', good); ok(r.status === 200 && r.cookie.startsWith('session='), 'signup works and signs in'); const ck = r.cookie;
    r = await call('POST', '/api/signup', good); ok(r.status === 409, 'duplicate email rejected');
    r = await call('GET', '/api/data', null, ck); ok(r.status === 200 && Array.isArray(r.body.rows) && r.body.rows.length > 300 && r.body.user.email === 'asha@example.org', 'member loads data (' + (r.body.rows || []).length + ' rows)');
    r = await call('GET', '/api/export', null, ck); ok(r.status === 403, 'member cannot export');
    r = await call('POST', '/api/login', { id: 'asha@example.org', password: 'wrong password!!' }); ok(r.status === 401, 'wrong password rejected');
    r = await call('POST', '/api/login', { id: 'ASHA@example.org', password: good.password }); ok(r.status === 200, 'member login');
    r = await call('POST', '/api/login', { id: 'kingarthur', password: '*123' }); ok(r.status === 200 && r.body.need === 'code' && !r.cookie, 'owner needs two-step code');
    r = await call('POST', '/api/login', { id: 'kingarthur', password: '*123', code: '000000' }); ok(r.status === 401, 'wrong code rejected');
    const L0 = require('../api/_lib'); r = await call('POST', '/api/login', { id: 'kingarthur', password: '*123', code: L0.totpAt(process.env.ADMIN_TOTP_SECRET, Date.now()) }); ok(r.status === 200 && r.cookie, 'owner login with code'); const ak = r.cookie;
    r = await call('GET', '/api/data', null, ak); ok(r.body.members === 1 && r.body.user.role === 'admin', 'owner sees member count');
    r = await call('GET', '/api/export', null, ak); ok(r.status === 200 && r.body.slice(0, 2).toString() === 'PK', 'owner downloads xlsx');
    const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.body); const ws = wb.getWorksheet('Members');
    ok(ws.rowCount === 2 && ws.getRow(2).getCell(3).value === 'asha@example.org' && !JSON.stringify(ws.getRow(2).values).includes('s1$'), 'xlsx has the member and no password hash');
    r = await call('GET', '/api/data', null, ck.slice(0, -3) + 'abc'); ok(r.status === 401, 'tampered cookie rejected');
    r = await call('POST', '/api/signup', { ...good, email: 'bot@example.org', website: 'x' }); ok(r.body.pending === true && (await call('POST', '/api/login', { id: 'bot@example.org', password: good.password })).status === 401, 'honeypot creates nothing');
    for (let i = 0; i < 9; i++) r = await call('POST', '/api/login', { id: 'nobody2@example.org', password: 'x' + i });
    ok(r.status === 429, 'login rate limit');
    const bad = await fetch('http://localhost:3999/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: '{}' }); ok(bad.status === 403, 'cross-site origin blocked');
    r = await call('GET', '/api/me', null, ck); ok(r.status === 200, '/api/me');
    // forgot / reset
    r = await call('POST', '/api/forgot', { email: 'nobody@example.org' }); ok(r.status === 200 && r.body.ok, 'forgot gives same reply for unknown email');
    r = await call('POST', '/api/forgot', { email: 'asha@example.org' }); ok(r.status === 200, 'forgot ok');
    const m = /reset=([^&"<]+)&(?:amp;)?e=([^"<\s]+)/.exec(L0.mem.lastMail.html); ok(!!m, 'reset link was prepared');
    r = await call('POST', '/api/reset', { email: 'asha@example.org', token: m[1], password: 'a brand new password' }); ok(r.status === 200, 'reset works');
    r = await call('POST', '/api/reset', { email: 'asha@example.org', token: m[1], password: 'another new password' }); ok(r.status === 400, 'reset link is single use');
    r = await call('GET', '/api/data', null, ck); ok(r.status === 401, 'old session signed out after reset');
    r = await call('POST', '/api/login', { id: 'asha@example.org', password: 'a brand new password' }); ok(r.status === 200, 'login with new password');
  } catch (e) { fails++; console.log('ERR', e); }
  srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
});
