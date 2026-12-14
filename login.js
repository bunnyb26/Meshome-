'use strict';
const crypto = require('crypto');
const L = require('./_lib');
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const DUMMY = 's1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

module.exports = L.handler(async (req, res) => {
  const id = L.clean(req.body && req.body.id, 120).toLowerCase();
  const pw = String((req.body && req.body.password) || '').slice(0, 100);
  if (!id || !pw) throw new L.HttpError(400, 'Enter your ID and password.');
  const ip = L.ipOf(req);
  await L.rateLimit('login:' + ip, 20, 900, 'Too many attempts. Wait 15 minutes.');
  await L.rateLimit('loginid:' + id, 8, 900, 'Too many attempts for this account. Wait 15 minutes.');

  // Owner account, configured in environment variables.
  const aid = L.env('ADMIN_ID').toLowerCase(), apw = L.env('ADMIN_PASSWORD');
  const aemail = L.env('OWNER_EMAIL', 'uttkarshanshuman@gmail.com').toLowerCase();
  if (aid && apw && (id === aid || id === aemail)) {
    if (L.IS_PROD && apw.length < 12 && L.env('ALLOW_WEAK_ADMIN') !== 'true') throw new L.HttpError(403, 'Owner sign-in is disabled: ADMIN_PASSWORD must be at least 12 characters.');
    if (!crypto.timingSafeEqual(sha(pw), sha(apw))) throw new L.HttpError(401, 'Incorrect ID or password.');
    const tsec = L.env('ADMIN_TOTP_SECRET');
    if (tsec) {
      const code = String((req.body && req.body.code) || '');
      if (!code) return L.send(res, 200, { need: 'code' });
      if (!L.totpOk(tsec, code)) throw new L.HttpError(401, 'Incorrect ID, password or code.');
    }
    return L.send(res, 200, { ok: true }, { 'Set-Cookie': L.sessionCookie({ email: aemail, name: L.env('ADMIN_NAME', 'Uttkarsh Verma'), role: 'admin' }) });
  }

  const raw = await L.store.get('user:' + id);
  const u = raw ? JSON.parse(raw) : null;
  const good = await L.verifyPw(pw, u ? u.pw : DUMMY);
  if (!u || !good) throw new L.HttpError(401, 'Incorrect ID or password.');
  if (u.status !== 'approved') throw new L.HttpError(403, 'Your account is waiting for approval.');
  u.last = new Date().toISOString(); u.logins = (u.logins || 0) + 1;
  await L.store.set('user:' + u.email, JSON.stringify(u));
  L.send(res, 200, { ok: true }, { 'Set-Cookie': L.sessionCookie({ email: u.email, name: u.name, role: 'member' }) });
});
