'use strict';
const crypto = require('crypto');
const L = require('./_lib');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
module.exports = L.handler(async (req, res) => {
  const email = L.clean(req.body && req.body.email, 120).toLowerCase();
  await L.rateLimit('forgot:' + L.ipOf(req), 5, 3600, 'Too many requests. Try later.');
  const reply = () => L.send(res, 200, { ok: true });
  if (!email) return reply();
  await L.rateLimit('forgotid:' + email, 3, 3600, 'Too many requests. Try later.');
  const raw = await L.store.get('user:' + email);
  if (!raw) return reply(); // same answer whether or not the email exists
  const u = JSON.parse(raw);
  const token = crypto.randomBytes(32).toString('base64url');
  await L.store.setex('reset:' + sha(token), 3600, email);
  const base = L.env('BASE_URL').replace(/\/$/, '');
  const link = `${base}/?reset=${token}&e=${encodeURIComponent(email)}`;
  const toMember = L.mailToMembers();
  try {
    await L.sendMail({
      to: toMember ? email : undefined,
      subject: toMember ? 'Reset your Atlas password' : `Password reset requested by ${u.name} (${email})`,
      html: toMember
        ? `<p>Use this link within one hour to choose a new password:</p><p><a href="${link}">Reset password</a></p><p>If you did not ask for this, ignore this email.</p>`
        : `<p>${L.esc(u.name)} (${L.esc(email)}) asked to reset their password. If this is genuine, send them this one-hour link:</p><p><a href="${link}">${link}</a></p>`,
    });
  } catch (e) { console.error('[forgot mail]', e); }
  reply();
});
