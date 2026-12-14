'use strict';
const L = require('./_lib');
module.exports = L.handler(async (req, res) => { L.send(res, 200, { ok: true }, { 'Set-Cookie': L.clearCookie() }); });
