'use strict';
const L = require('./_lib');
module.exports = L.handler(async (req, res) => {
  const s = await L.requireUser(req);
  if (s.role !== 'admin') throw new L.HttpError(403, 'Owner only.');
  const buf = await L.membersWorkbook(await L.allUsers());
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="atlas-members.xlsx"');
  res.setHeader('Cache-Control', 'no-store');
  res.end(buf);
}, { method: 'GET' });
