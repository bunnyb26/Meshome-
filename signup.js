'use strict';
const L = require('./_lib');
const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/;
const ROLES = ['Student', 'PhD scholar', 'Postdoc or researcher', 'Faculty', 'Industry professional', 'Other'];

module.exports = L.handler(async (req, res) => {
  const b = req.body || {};
  if (b.website) return L.send(res, 200, { ok: true, pending: true }); // honeypot: pretend success
  const ip = L.ipOf(req);
  await L.rateLimit('signup:' + ip, 6, 3600, 'Too many sign-ups from this network. Try later.');
  const u = {
    name: L.clean(b.name, 80), email: L.clean(b.email, 120).toLowerCase(), org: L.clean(b.org, 120),
    country: L.clean(b.country, 60), role: L.clean(b.role, 40), purpose: L.clean(b.purpose, 300),
  };
  const pw = String(b.password || '');
  if (u.name.length < 2) throw new L.HttpError(400, 'Enter your full name.');
  if (!EMAIL.test(u.email)) throw new L.HttpError(400, 'Enter a valid email address.');
  if (!u.org) throw new L.HttpError(400, 'Enter your organisation.');
  if (!u.country) throw new L.HttpError(400, 'Enter your country.');
  if (!ROLES.includes(u.role)) throw new L.HttpError(400, 'Choose your role.');
  if (u.purpose.length < 5) throw new L.HttpError(400, 'Say briefly why you want access.');
  if (pw.length < 10 || pw.length > 100) throw new L.HttpError(400, 'Use a password of 10 to 100 characters.');
  if (b.agree !== true) throw new L.HttpError(400, 'Accept the legal notice to continue.');
  const adminEmail = L.env('OWNER_EMAIL', 'uttkarshanshuman@gmail.com').toLowerCase();
  if (u.email === adminEmail) throw new L.HttpError(409, 'This email belongs to the owner. Sign in with the owner ID.');

  const status = L.env('AUTO_APPROVE', 'false') !== 'true' ? 'pending' : 'approved';
  const rec = { ...u, role: u.role, status, created: new Date().toISOString(), logins: 0, ip, pw: await L.hashPw(pw) };
  const ok = await L.store.setnx('user:' + u.email, JSON.stringify(rec));
  if (!ok) throw new L.HttpError(409, 'This email is already registered. Sign in instead.');
  await L.store.sadd('users', u.email);

  // Email the owner the up-to-date member list as an Excel file.
  try {
    const users = await L.allUsers();
    const xlsx = await L.membersWorkbook(users);
    const base = L.env('BASE_URL').replace(/\/$/, '');
    const link = status === 'pending' && base ? `${base}/api/approve?e=${encodeURIComponent(u.email)}&t=${L.approvalToken(u.email)}` : '';
    await L.sendMail({
      subject: `New member #${users.length}: ${u.name} (${status})`,
      html: `<p>A new person signed up to the Meshome.</p><table cellpadding="4"><tr><td><b>Name</b></td><td>${L.esc(u.name)}</td></tr><tr><td><b>Email</b></td><td>${L.esc(u.email)}</td></tr><tr><td><b>Organisation</b></td><td>${L.esc(u.org)}</td></tr><tr><td><b>Role</b></td><td>${L.esc(u.role)}</td></tr><tr><td><b>Country</b></td><td>${L.esc(u.country)}</td></tr><tr><td><b>Purpose</b></td><td>${L.esc(u.purpose)}</td></tr><tr><td><b>Status</b></td><td>${status}</td></tr></table>${link ? `<p><a href="${link}">Approve this member</a></p>` : ''}<p>The attached Excel file lists all ${users.length} members so far.</p>`,
      attachments: [{ filename: 'atlas-members.xlsx', content: xlsx }],
    });
  } catch (e) { console.error('[signup mail]', e); }

  if (status === 'pending') return L.send(res, 200, { ok: true, pending: true });
  L.send(res, 200, { ok: true }, { 'Set-Cookie': L.sessionCookie({ email: u.email, name: u.name, role: 'member' }) });
});
