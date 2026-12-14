'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./_lib');
let cache = null;
module.exports = L.handler(async (req, res) => {
  const s = await L.requireUser(req);
  if (!cache) cache = fs.readFileSync(path.join(__dirname, '..', 'data', 'rows.json'), 'utf8');
  const meta = { user: { name: s.name, email: s.email, role: s.role } };
  if (s.role === 'admin') meta.members = (await L.store.smembers('users')).length;
  // rows are inserted as raw JSON so the dataset is not parsed and re-serialised
  const head = JSON.stringify(meta).slice(0, -1) + ',';
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(head + '"rows":' + cache + '}');
}, { method: 'GET' });
