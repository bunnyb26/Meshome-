'use strict';
const L = require('./_lib');
module.exports = L.handler(async (req, res) => {
  const s = await L.requireUser(req);
  L.send(res, 200, { user: { name: s.name, email: s.email, role: s.role } });
}, { method: 'GET' });
