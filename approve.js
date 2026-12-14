'use strict';
const crypto = require('crypto');
const L = require('./_lib');
module.exports = async (req, res) => {
  const page = (code, msg) => { res.statusCode = code; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Atlas approval</title><body style="font:16px system-ui;max-width:32em;margin:15vh auto;padding:0 1em"><h2>${L.esc(msg)}</h2>`); };
  try {
    if (req.method !== 'GET' && req.method !== 'POST') return page(405, 'Method not allowed.');
    const u = new URL(req.url, 'http://x'); const e = (u.searchParams.get('e') || '').toLowerCase(), t = u.searchParams.get('t') || '';
    const good = L.approvalToken(e);
    if (!e || t.length !== good.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(good))) return page(400, 'This approval link is not valid.');
    if (req.method === 'GET') { res.statusCode = 200; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); return res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Atlas approval</title><body style="font:16px system-ui;max-width:32em;margin:15vh auto;padding:0 1em"><h2>Approve ${L.esc(e)}?</h2><form method="post" action="/api/approve?e=${encodeURIComponent(e)}&t=${encodeURIComponent(t)}"><button style="font:inherit;padding:.6em 1.2em">Approve this member</button></form>`); }
    const raw = await L.store.get('user:' + e); if (!raw) return page(404, 'Member not found.');
    const rec = JSON.parse(raw); rec.status = 'approved'; await L.store.set('user:' + e, JSON.stringify(rec));
    page(200, `Approved: ${rec.name} (${rec.email}). They can sign in now.`);
  } catch (err) { console.error(err); page(500, 'Server error.'); }
};
