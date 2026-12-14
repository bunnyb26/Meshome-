'use strict';
const crypto = require('crypto');
const L = require('./_lib');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
module.exports = L.handler(async (req, res) => {
  const b = req.body || {};
  const email = L.clean(b.email, 120).toLowerCase(), token = String(b.token || ''), pw = String(b.password || '');
  await L.rateLimit('reset:' + L.ipOf(req), 10, 3600, 'Too many attempts. Try later.');
  if (pw.length < 10 || pw.length > 100) throw new L.HttpError(400, 'Use a password of 10 to 100 characters.');
  const key = 'reset:' + sha(token);
  const owner = await L.store.get(key);
  if (!owner || owner !== email) throw new L.HttpError(400, 'This reset link is invalid or has expired.');
  const raw = await L.store.get('user:' + email);
  if (!raw) throw new L.HttpError(400, 'This reset link is invalid or has expired.');
  const u = JSON.parse(raw);
  u.pw = await L.hashPw(pw); u.sv = (u.sv || 0) + 1; // signs out every existing session
  await L.store.set('user:' + email, JSON.stringify(u));
  await L.store.del(key);
  L.send(res, 200, { ok: true });
});
