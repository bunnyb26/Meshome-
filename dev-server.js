'use strict';
// Local preview: serves public/ and the API with the in-memory store. Run: node test/dev-server.js
process.env.BASE_URL = 'http://localhost:3001'; process.env.ADMIN_ID = process.env.ADMIN_ID || 'kingarthur'; process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '*123';
const http = require('http'), fs = require('fs'), path = require('path');
const routes = {}; for (const f of fs.readdirSync(path.join(__dirname, '..', 'api'))) if (!f.startsWith('_')) routes['/api/' + f.replace('.js', '')] = require('../api/' + f);
http.createServer((req, res) => { const p = req.url.split('?')[0];
  if (p === '/__lastmail') { res.end(JSON.stringify(require('../api/_lib').mem.lastMail || null)); return; } // local testing only
  if (routes[p]) return routes[p](req, res);
  res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html')));
}).listen(3001, () => console.log('http://localhost:3001'));
